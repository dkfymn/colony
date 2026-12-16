import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir, hostname, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type {
  ActionClass,
  ProjectPermissionBehavior,
  ProjectPermissionRule,
  ProjectSafetyPolicy,
  SafetyRisk,
} from "@claude-gui/shared";

/* ------------------------------------------------------------------ */
/* F04: Secret file patterns & API-key redaction                       */
/* ------------------------------------------------------------------ */

const SECRET_FILE_BASENAME_PATTERNS: RegExp[] = [
  /^\.env(?:\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?$/i,
  /(?:^|[._-])credentials?(?:[._-]|$)/i,
  /^secrets?\.(?:json|ya?ml|toml|env|txt)$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pypirc$/i,
  /^service[-_]?account.*\.json$/i,
];

const SECRET_PATH_SEGMENT_PATTERNS: RegExp[] = [
  /(?:^|\/)\.aws\/credentials$/i,
  /(?:^|\/)\.ssh\/id_[^/]+$/i,
  /(?:^|\/)\.gnupg\//i,
  /(?:^|\/)\.claude\/settings\.json$/i,
];

export function isSecretFilePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").trim();
  if (!normalized) return false;
  const base = basename(normalized);
  if (SECRET_FILE_BASENAME_PATTERNS.some((re) => re.test(base))) return true;
  if (SECRET_PATH_SEGMENT_PATTERNS.some((re) => re.test(normalized))) return true;
  return false;
}

const SECRET_VALUE_PATTERNS: Array<{ re: RegExp; replace: string }> = [
  {
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: "[REDACTED_PRIVATE_KEY]",
  },
  { re: /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\bAIza[0-9A-Za-z_-]{28,}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, replace: "[REDACTED_SECRET]" },
  { re: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}\b/gi, replace: "$1[REDACTED_SECRET]" },
  {
    re: /\b([A-Z0-9_]*(?:API_KEY|API_SECRET|AUTH_TOKEN|ACCESS_TOKEN|PRIVATE_KEY|SECRET_KEY|CLIENT_SECRET|DB_PASSWORD|PASSWORD)\s*[:=]\s*["']?)([^\s"'`,;]{8,})(["']?)/g,
    replace: "$1[REDACTED_SECRET]$3",
  },
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const { re, replace } of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, replace);
  }
  return out;
}

export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactDeep(v);
    }
    return out as T;
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* F03: Action classification & dangerous command detection            */
/* ------------------------------------------------------------------ */

const READ_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
]);

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const NETWORK_TOOLS = new Set(["WebFetch", "WebSearch"]);

const DANGEROUS_SHELL_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive|-r\s+-f|-f\s+-r)\b/, label: "rm -rf (hapus rekursif paksa)" },
  { re: /\bgit\s+push\b[^\n]*(?:\s--force\b|\s-f\b|\s--force-with-lease\b)/, label: "git push --force" },
  { re: /\bgit\s+reset\s+--hard\b/, label: "git reset --hard" },
  { re: /\bgit\s+clean\s+-[a-zA-Z]*f/, label: "git clean -f" },
  { re: /\b(?:drop\s+table|drop\s+database|truncate\s+table)\b/i, label: "SQL destructive DDL (DROP/TRUNCATE)" },
  { re: /\b(?:curl|wget)\b[^\n]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/, label: "pipe remote script ke shell (curl/wget | sh)" },
  { re: /\b(?:mkfs(?:\.[a-z0-9]+)?|dd\s+if=|wipefs|fdisk|parted)\b/, label: "perintah disk/filesystem destruktif" },
  { re: /\bchmod\s+(?:-R\s+)?777\b/, label: "chmod 777" },
  { re: /\bsudo\s+/, label: "eksekusi dengan sudo" },
];

export function classifyToolAction(toolName: string, input: Record<string, unknown>): ActionClass {
  if (READ_TOOLS.has(toolName)) return "read";
  if (WRITE_TOOLS.has(toolName)) return "write";
  if (NETWORK_TOOLS.has(toolName)) return "network";
  if (toolName === "Bash") {
    const cmd = typeof input["command"] === "string" ? input["command"] : "";
    if (/\b(?:rm|unlink|rmdir|shred)\b/.test(cmd) || /\bgit\s+(?:clean|reset\s+--hard)\b/.test(cmd)) {
      return "delete";
    }
    if (/\b(?:curl|wget|ssh|scp|rsync|nc|ncat|git\s+(?:push|pull|fetch|clone)|npm\s+publish)\b/.test(cmd)) {
      return "network";
    }
    return "shell";
  }
  return "shell";
}

export function detectDangerousPattern(
  toolName: string,
  input: Record<string, unknown>,
): string | null {
  if (toolName !== "Bash") return null;
  const cmd = typeof input["command"] === "string" ? input["command"] : "";
  if (!cmd) return null;
  for (const { re, label } of DANGEROUS_SHELL_PATTERNS) {
    if (re.test(cmd)) return label;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* F05: Symlink-safe Workspace Sandbox                                 */
/* ------------------------------------------------------------------ */

function resolveRealWithMissingTail(absPath: string): string {
  let cursor = resolve(absPath);
  const tail: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) break;
    tail.unshift(basename(cursor));
    cursor = parent;
  }
  let realBase = cursor;
  try {
    realBase = realpathSync(cursor);
  } catch {
    realBase = cursor;
  }
  return tail.length > 0 ? join(realBase, ...tail) : realBase;
}

export function isPathInsideWorkspace(workspaceCwd: string, candidatePath: string): boolean {
  const realRoot = resolveRealWithMissingTail(workspaceCwd);
  const absCandidate = isAbsolute(candidatePath)
    ? resolve(candidatePath)
    : resolve(workspaceCwd, candidatePath);
  const realTarget = resolveRealWithMissingTail(absCandidate);
  const rel = relative(realRoot, realTarget);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function extractToolTargetPaths(toolName: string, input: Record<string, unknown>): string[] {
  const paths: string[] = [];
  for (const key of ["file_path", "path", "notebook_path", "target_file", "directory"]) {
    const v = input[key];
    if (typeof v === "string" && v.trim() !== "") paths.push(v.trim());
  }
  if (toolName === "Bash" && typeof input["command"] === "string") {
    const cmd = input["command"];
    // Tangkap target redirection / operasi file keluar workspace (mis. > ../x, cat .env, rm /etc/...)
    const tokens = cmd.match(/(?:[^\s"'`|;&]+|"[^"]*"|'[^']*')/g) ?? [];
    for (const rawTok of tokens) {
      const tok = rawTok.replace(/^["']|["']$/g, "");
      if (!tok || tok.startsWith("-")) continue;
      if (tok.startsWith("../") || tok.includes("/../") || tok === "..") {
        paths.push(tok);
      } else if (isSecretFilePath(tok)) {
        paths.push(tok);
      } else if (
        tok.startsWith("/") &&
        !tok.startsWith("/dev/null") &&
        !tok.startsWith("/usr/") &&
        !tok.startsWith("/bin/")
      ) {
        paths.push(tok);
      }
    }
  }
  return paths;
}

/* ------------------------------------------------------------------ */
/* Unified Safety Evaluation (F03 + F04 + F05)                         */
/* ------------------------------------------------------------------ */

export interface SafetyEvaluation {
  decision: "deny" | "ask" | "allow" | "passthrough";
  actionClass: ActionClass;
  risk?: SafetyRisk;
  reason?: string;
  forceAsk?: boolean;
  suppressAlwaysAllow?: boolean;
  additionalContext?: string;
}

function ruleMatches(
  rule: ProjectPermissionRule,
  toolName: string,
  actionClass: ActionClass,
  input: Record<string, unknown>,
): boolean {
  if (rule.actionClass !== actionClass && rule.pattern !== "*") return false;
  const pat = rule.pattern.trim();
  if (pat === "*" || pat === toolName || pat === actionClass) return true;
  if (toolName === "Bash" && pat.startsWith("Bash:")) {
    const prefix = pat.slice("Bash:".length).trim();
    const cmd = typeof input["command"] === "string" ? input["command"].trim() : "";
    return prefix.length > 0 && (cmd === prefix || cmd.startsWith(`${prefix} `));
  }
  return false;
}

export function evaluateToolSafety(
  workspaceCwd: string,
  toolName: string,
  input: Record<string, unknown>,
  policy: ProjectSafetyPolicy,
): SafetyEvaluation {
  const actionClass = classifyToolAction(toolName, input);
  const paths = extractToolTargetPaths(toolName, input);

  // 1. F05 Workspace Sandbox — tolak path traversal / symlink escape / path di luar proyek.
  if (!policy.allowOutsideWorkspace) {
    const isMutatingOrRead = WRITE_TOOLS.has(toolName) || READ_TOOLS.has(toolName) || toolName === "Bash";
    if (isMutatingOrRead) {
      for (const p of paths) {
        // Untuk Bash, cek apakah ini benar-benar mengakses/menulis di luar workspace
        const isOutside = !isPathInsideWorkspace(workspaceCwd, p);
        if (!isOutside) continue;
        // Izinkan perintah shell read-only yang tidak menyentuh path traversal `..` dan bukan write
        if (toolName === "Bash") {
          const cmd = typeof input["command"] === "string" ? input["command"] : "";
          const looksTraversal = p.includes("..") || /(?:>|>>|\b(?:tee|rm|mv|cp|chmod|chown|touch|mkdir|sed\s+-i)\b)/.test(cmd);
          if (!looksTraversal) continue;
        }
        return {
          decision: "deny",
          actionClass,
          risk: "outside_workspace",
          reason: `Workspace Sandbox: akses ke "${p}" di luar folder proyek "${workspaceCwd}" diblokir.`,
          suppressAlwaysAllow: true,
        };
      }
    }
  }

  // 2. F04 Secret Protection — default-deny baca/tulis file rahasia (.env*, *.pem, id_rsa*, credentials).
  if (!policy.allowSecretFiles) {
    for (const p of paths) {
      if (isSecretFilePath(p)) {
        return {
          decision: "deny",
          actionClass,
          risk: "secret",
          reason: `Secret Protection: akses ke file sensitif "${p}" diblokir secara default.`,
          suppressAlwaysAllow: true,
        };
      }
    }
  }

  // 3. F03 Dangerous Patterns — WAJIB konfirmasi eksplisit walau di mode auto / always_allow.
  const dangerLabel = detectDangerousPattern(toolName, input);
  if (dangerLabel !== null) {
    return {
      decision: "ask",
      actionClass,
      risk: "dangerous",
      reason: `Perintah berbahaya terdeteksi (${dangerLabel}) — konfirmasi eksplisit wajib.`,
      forceAsk: true,
      suppressAlwaysAllow: true,
    };
  }

  // 4. F03 Persisted project rules (deny lebih kuat dari always_allow).
  for (const rule of policy.rules) {
    if (rule.behavior === "deny" && ruleMatches(rule, toolName, actionClass, input)) {
      return {
        decision: "deny",
        actionClass,
        reason: `Ditolak oleh aturan proyek (${rule.actionClass}: ${rule.pattern}).`,
      };
    }
  }
  for (const rule of policy.rules) {
    if (rule.behavior === "always_allow" && ruleMatches(rule, toolName, actionClass, input)) {
      return {
        decision: "allow",
        actionClass,
        reason: `Diizinkan oleh aturan proyek (${rule.actionClass}: ${rule.pattern}).`,
      };
    }
  }

  return { decision: "passthrough", actionClass };
}

/* ------------------------------------------------------------------ */
/* Persisted Global Safety Policy Store (F03)                          */
/* ------------------------------------------------------------------ */

interface StoredGlobalPolicy {
  rules: ProjectPermissionRule[];
  allowSecretFiles: boolean;
  allowOutsideWorkspace: boolean;
}

interface StoredPoliciesFile {
  global: StoredGlobalPolicy;
}

interface LegacyPoliciesFile {
  global?: Partial<StoredGlobalPolicy>;
  projects?: Record<string, Partial<ProjectSafetyPolicy>>;
}

function emptyGlobalPolicy(): StoredGlobalPolicy {
  return {
    rules: [],
    allowSecretFiles: false,
    allowOutsideWorkspace: false,
  };
}

function normalizeGlobalPolicy(raw: Partial<StoredGlobalPolicy> | undefined): StoredGlobalPolicy {
  return {
    rules: Array.isArray(raw?.rules) ? [...raw.rules] : [],
    allowSecretFiles: Boolean(raw?.allowSecretFiles),
    allowOutsideWorkspace: Boolean(raw?.allowOutsideWorkspace),
  };
}

export class SafetyPolicyStore {
  private readonly filePath: string;
  private cache: StoredPoliciesFile | null = null;

  constructor(filePath?: string) {
    this.filePath = resolve(filePath ?? join(homedir(), ".claude-gui", "project-rules.json"));
  }

  private async load(): Promise<StoredPoliciesFile> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as LegacyPoliciesFile;
      if (parsed.global && typeof parsed.global === "object") {
        this.cache = { global: normalizeGlobalPolicy(parsed.global) };
        return this.cache;
      }
      // Migrasi otomatis dari format lama per-proyek ke satu kebijakan global.
      if (parsed.projects && typeof parsed.projects === "object") {
        const merged = emptyGlobalPolicy();
        const ruleMap = new Map<string, ProjectPermissionRule>();
        for (const entry of Object.values(parsed.projects)) {
          if (!entry || typeof entry !== "object") continue;
          if (entry.allowSecretFiles) merged.allowSecretFiles = true;
          if (entry.allowOutsideWorkspace) merged.allowOutsideWorkspace = true;
          if (Array.isArray(entry.rules)) {
            for (const rule of entry.rules) {
              ruleMap.set(`${rule.actionClass}::${rule.pattern}`, rule);
            }
          }
        }
        merged.rules = [...ruleMap.values()];
        this.cache = { global: merged };
        return this.cache;
      }
    } catch {
      // file belum ada
    }
    this.cache = { global: emptyGlobalPolicy() };
    return this.cache;
  }

  private async save(data: StoredPoliciesFile): Promise<void> {
    this.cache = data;
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  }

  private toPolicyResponse(globalPolicy: StoredGlobalPolicy, cwd?: string): ProjectSafetyPolicy {
    const label = cwd && cwd.trim() !== "" && cwd.trim() !== "*" ? resolve(cwd) : "*";
    return {
      cwd: label,
      rules: [...globalPolicy.rules],
      allowSecretFiles: Boolean(globalPolicy.allowSecretFiles),
      allowOutsideWorkspace: Boolean(globalPolicy.allowOutsideWorkspace),
    };
  }

  async getPolicy(cwd?: string): Promise<ProjectSafetyPolicy> {
    const data = await this.load();
    return this.toPolicyResponse(data.global, cwd);
  }

  async addRule(input: {
    cwd?: string;
    actionClass: ActionClass;
    pattern: string;
    behavior: ProjectPermissionBehavior;
  }): Promise<ProjectSafetyPolicy> {
    const data = await this.load();
    const trimmed = input.pattern.trim();
    // Dedup aturan identik (replace behavior jika actionClass + pattern sama).
    const filtered = data.global.rules.filter(
      (r) => !(r.actionClass === input.actionClass && r.pattern === trimmed),
    );
    const rule: ProjectPermissionRule = {
      id: `rule-${randomUUID().slice(0, 8)}`,
      actionClass: input.actionClass,
      pattern: trimmed,
      behavior: input.behavior,
      createdAt: new Date().toISOString(),
    };
    const nextGlobal: StoredGlobalPolicy = {
      ...data.global,
      rules: [...filtered, rule],
    };
    await this.save({ global: nextGlobal });
    return this.toPolicyResponse(nextGlobal, input.cwd);
  }

  async deleteRule(cwd: string | undefined, ruleId: string): Promise<ProjectSafetyPolicy> {
    const data = await this.load();
    const nextGlobal: StoredGlobalPolicy = {
      ...data.global,
      rules: data.global.rules.filter((r) => r.id !== ruleId),
    };
    await this.save({ global: nextGlobal });
    return this.toPolicyResponse(nextGlobal, cwd);
  }

  async updateFlags(input: {
    cwd?: string;
    allowSecretFiles?: boolean;
    allowOutsideWorkspace?: boolean;
  }): Promise<ProjectSafetyPolicy> {
    const data = await this.load();
    const nextGlobal: StoredGlobalPolicy = {
      ...data.global,
      ...(input.allowSecretFiles !== undefined ? { allowSecretFiles: input.allowSecretFiles } : {}),
      ...(input.allowOutsideWorkspace !== undefined
        ? { allowOutsideWorkspace: input.allowOutsideWorkspace }
        : {}),
    };
    await this.save({ global: nextGlobal });
    return this.toPolicyResponse(nextGlobal, input.cwd);
  }
}

/* ------------------------------------------------------------------ */
/* F04: Encrypted local secret store (AES-256-GCM, never plain text)   */
/* ------------------------------------------------------------------ */

interface EncryptedEnvelope {
  v: 1;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

function machineKeyMaterial(): string {
  let machineId = "";
  try {
    machineId = readFileSync("/etc/machine-id", "utf8").trim();
  } catch {
    machineId = "local-fallback";
  }
  const user = (() => {
    try {
      return userInfo().username;
    } catch {
      return "user";
    }
  })();
  return `claude-gui:v1:${machineId}:${hostname()}:${user}`;
}

export class EncryptedSecretStore {
  private readonly filePath: string;

  constructor(filePath?: string) {
    this.filePath = resolve(filePath ?? join(homedir(), ".claude-gui", "secrets.enc"));
  }

  private async readAll(): Promise<Record<string, string>> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const env = JSON.parse(raw) as EncryptedEnvelope;
      if (env.v !== 1) return {};
      const key = scryptSync(machineKeyMaterial(), Buffer.from(env.salt, "hex"), 32);
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "hex"));
      decipher.setAuthTag(Buffer.from(env.tag, "hex"));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(env.ciphertext, "hex")),
        decipher.final(),
      ]).toString("utf8");
      return JSON.parse(plain) as Record<string, string>;
    } catch {
      return {};
    }
  }

  private async writeAll(map: Record<string, string>): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = scryptSync(machineKeyMaterial(), salt, 32);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(map), "utf8"),
      cipher.final(),
    ]);
    const envelope: EncryptedEnvelope = {
      v: 1,
      salt: salt.toString("hex"),
      iv: iv.toString("hex"),
      tag: cipher.getAuthTag().toString("hex"),
      ciphertext: encrypted.toString("hex"),
    };
    await writeFile(this.filePath, `${JSON.stringify(envelope)}\n`, { mode: 0o600 });
    await chmod(this.filePath, 0o600).catch(() => undefined);
  }

  async set(name: string, secretValue: string): Promise<void> {
    const map = await this.readAll();
    map[name] = secretValue;
    await this.writeAll(map);
  }

  async get(name: string): Promise<string | undefined> {
    const map = await this.readAll();
    return map[name];
  }

  async delete(name: string): Promise<void> {
    const map = await this.readAll();
    delete map[name];
    await this.writeAll(map);
  }
}
