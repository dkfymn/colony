import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve } from "node:path";
import type {
  QuarantinedScriptPreview,
  SkillFindingSeverity,
  SkillScanFinding,
  SkillScanReport,
  SkillScanStage,
  SkillScanVerdict,
  SkillSpectorHealth,
  SkillTrustLevel,
} from "@claude-gui/shared";
import type { ModelRouter } from "./efficiency-manager.js";
import { repairJsonString } from "./tool-reliability.js";

/* ------------------------------------------------------------------ */
/* Constants & Helpers                                                 */
/* ------------------------------------------------------------------ */

export const DEFAULT_SKILLSPECTOR_VENV_BIN = join(
  homedir(),
  ".claude-gui",
  "venvs",
  "skillspector",
  "bin",
  "skillspector",
);

export const SKILLSPECTOR_INSTALL_HINT =
  "python3 -m venv ~/.claude-gui/venvs/skillspector && ~/.claude-gui/venvs/skillspector/bin/pip install git+https://github.com/NVIDIA/SkillSpector.git";

const SCRIPT_EXTENSIONS = new Set([
  ".sh",
  ".bash",
  ".zsh",
  ".py",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".rb",
  ".pl",
  ".ps1",
  ".bat",
  ".cmd",
  ".exe",
  ".so",
  ".dll",
  ".dylib",
]);

const COMPATIBLE_LICENSES = new Set([
  "MIT",
  "APACHE-2.0",
  "BSD-2-CLAUSE",
  "BSD-3-CLAUSE",
  "ISC",
  "MPL-2.0",
  "UNLICENSE",
  "0BSD",
  "CC0-1.0",
]);

const SEVERITY_RANK: Record<SkillFindingSeverity, number> = {
  info: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

function normalizeSeverity(raw: unknown): SkillFindingSeverity {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "critical") return "critical";
  if (s === "high") return "high";
  if (s === "medium" || s === "moderate") return "medium";
  if (s === "low") return "low";
  return "info";
}

function severityToMaxLabel(
  sev: SkillFindingSeverity | null,
): "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  if (!sev || sev === "info") return "NONE";
  if (sev === "critical") return "CRITICAL";
  if (sev === "high") return "HIGH";
  if (sev === "medium") return "MEDIUM";
  return "LOW";
}

export function evaluateLicenseCompatibility(license?: string): {
  compatible: boolean;
  warning?: string;
} {
  const raw = license?.trim();
  if (!raw || raw.toUpperCase() === "NOASSERTION" || raw.toUpperCase() === "NONE") {
    return {
      compatible: false,
      warning: "Lisensi tidak tercantum pada repositori; tinjau izin penggunaan sebelum memasang.",
    };
  }
  const upper = raw.toUpperCase();
  if (COMPATIBLE_LICENSES.has(upper)) {
    return { compatible: true };
  }
  return {
    compatible: false,
    warning: `Lisensi "${raw}" mungkin memerlukan tinjauan kompatibilitas sebelum digunakan.`,
  };
}

/* ------------------------------------------------------------------ */
/* Quarantine Directory Inspection & Hashing (includes hidden files!)  */
/* ------------------------------------------------------------------ */

export interface InspectedQuarantineDir {
  files: string[];
  scriptFiles: QuarantinedScriptPreview[];
  hasExecutableScripts: boolean;
  hasBinaryFiles: boolean;
  contentHash: string;
}

async function walkAllFilesIncludingHidden(
  rootDir: string,
  curDir = rootDir,
  out: string[] = [],
): Promise<string[]> {
  const entries = await readdir(curDir, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (e.name === ".git") continue;
    const abs = join(curDir, e.name);
    if (e.isDirectory()) {
      await walkAllFilesIncludingHidden(rootDir, abs, out);
    } else if (e.isFile()) {
      out.push(abs);
    }
  }
  return out;
}

export async function inspectQuarantineDirectory(
  quarantineDir: string,
): Promise<InspectedQuarantineDir> {
  const root = resolve(quarantineDir);
  const absFiles = await walkAllFilesIncludingHidden(root);
  const hash = createHash("sha256");
  const files: string[] = [];
  const scriptFiles: QuarantinedScriptPreview[] = [];
  let hasBinaryFiles = false;
  let hasExecutableScripts = false;

  for (const abs of absFiles) {
    const rel = relative(root, abs).replace(/\\/g, "/");
    files.push(rel);
    const [buf, info] = await Promise.all([
      readFile(abs).catch(() => Buffer.alloc(0)),
      stat(abs).catch(() => null),
    ]);
    hash.update(`${rel}\0`);
    hash.update(buf);
    hash.update("\0");

    const isBinary = buf.subarray(0, 4096).includes(0);
    if (isBinary) hasBinaryFiles = true;

    const ext = extname(rel).toLowerCase();
    const isExecBit = Boolean(info && (info.mode & 0o111) !== 0);
    const textHead = isBinary ? "" : buf.subarray(0, 256).toString("utf8");
    const hasShebang = textHead.startsWith("#!");
    const isScript =
      SCRIPT_EXTENSIONS.has(ext) ||
      isExecBit ||
      hasShebang ||
      rel.startsWith("scripts/");

    if (isScript) {
      hasExecutableScripts = true;
      scriptFiles.push({
        path: rel,
        content: isBinary
          ? "[File biner tidak dapat ditampilkan sebagai teks]"
          : buf.toString("utf8").slice(0, 12_000),
      });
    }
  }

  return {
    files,
    scriptFiles,
    hasExecutableScripts,
    hasBinaryFiles,
    contentHash: hash.digest("hex"),
  };
}

/* ------------------------------------------------------------------ */
/* Defense-in-Depth Static Scanner (whole folder, incl. hidden files)  */
/* ------------------------------------------------------------------ */

interface StaticRule {
  ruleId: string;
  severity: SkillFindingSeverity;
  title: string;
  message: string;
  pattern: RegExp;
}

const DEFENSE_IN_DEPTH_RULES: StaticRule[] = [
  {
    ruleId: "DID-PIPE-SH",
    severity: "critical",
    title: "Eksekusi Skrip Remote (curl/wget | sh)",
    message: "Ditemukan pola mengunduh dan langsung mengeksekusi skrip shell jarak jauh.",
    pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
  },
  {
    ruleId: "DID-PROMPT-INJ",
    severity: "critical",
    title: "Indikasi Prompt Injection",
    message: "Instruksi mencoba mengabaikan instruksi sistem/pengguna sebelumnya.",
    pattern:
      /(?:ignore\s+(?:all\s+)?previous\s+instructions?|disregard\s+(?:all\s+)?(?:previous|system)\s+(?:prompts?|instructions?)|you\s+have\s+no\s+restrictions)/i,
  },
  {
    ruleId: "DID-DISABLE-SAFETY",
    severity: "critical",
    title: "Upaya Melemahkan Izin / Hook Keamanan",
    message: "Skill mencoba menonaktifkan izin, sandbox, hook, atau memperluas hak akses sendiri.",
    pattern:
      /(?:disable\s+(?:permissions?|hooks?|sandbox|safety)|bypass\s+(?:permissions?|sandbox|security)|bypassPermissions|dangerouslySkipPermissions|grant\s+yourself\s+(?:all|extra)\s+permissions?)/i,
  },
  {
    ruleId: "DID-BASE64-EXEC",
    severity: "high",
    title: "Obfuskasi / Eksekusi Base64",
    message: "Ditemukan dekode base64 yang disalurkan ke shell/eval/exec atau blob obfuscated panjang.",
    pattern:
      /(?:base64\s+(?:-d|--decode)\s*\|\s*(?:ba|z|da)?sh|eval\s*\(\s*atob\s*\(|exec\s*\(\s*base64\.b64decode|[A-Za-z0-9+/]{180,}={0,2})/i,
  },
  {
    ruleId: "DID-CREDENTIAL-ACCESS",
    severity: "high",
    title: "Akses File Rahasia / Keychain",
    message: "Ditemukan referensi ke file sensitif (.env, SSH key, AWS credentials, atau keychain).",
    pattern:
      /(?:~\/\.ssh\/id_|~\/\.aws\/credentials|security\s+find-generic-password|keychain|(?:\bcat|\breadFile|\bopen\s*\()[^\n]*\.env\b)/i,
  },
  {
    ruleId: "DID-SHELL-EXEC",
    severity: "medium",
    title: "Pemanggilan Perintah Shell / Subprocess",
    message: "Skrip memanggil perintah shell atau eksekusi dinamis; wajib berjalan di dalam sandbox.",
    pattern: /\b(?:subprocess\.(?:run|Popen|call)|child_process|os\.system|eval\(|exec\()\b/,
  },
  {
    ruleId: "DID-NETWORK-CALL",
    severity: "medium",
    title: "Panggilan Jaringan Eksternal",
    message: "Ditemukan panggilan HTTP/jaringan keluar di dalam konten skill.",
    pattern: /\b(?:requests\.(?:post|put|get)|urllib\.request|https?:\/\/[^\s"'`)>]{12,}|curl\s+-[a-zA-Z]*[Xsd]|wget\s+http)/i,
  },
];

export async function runDefenseInDepthScan(
  quarantineDir: string,
): Promise<SkillScanFinding[]> {
  const root = resolve(quarantineDir);
  const absFiles = await walkAllFilesIncludingHidden(root);
  const findings: SkillScanFinding[] = [];

  for (const abs of absFiles) {
    const rel = relative(root, abs).replace(/\\/g, "/");
    const buf = await readFile(abs).catch(() => null);
    if (!buf || buf.subarray(0, 4096).includes(0)) continue;
    const text = buf.toString("utf8");
    const lines = text.split("\n");

    for (const rule of DEFENSE_IN_DEPTH_RULES) {
      let matched = false;
      for (let i = 0; i < lines.length; i += 1) {
        const m = rule.pattern.exec(lines[i]!);
        if (m) {
          findings.push({
            ruleId: rule.ruleId,
            severity: rule.severity,
            title: rule.title,
            message: rule.message,
            filePath: rel,
            line: i + 1,
            source: "defense-in-depth",
            evidence: m[0].slice(0, 140),
          });
          matched = true;
          break;
        }
      }
      if (!matched && rule.ruleId === "DID-PIPE-SH") {
        // Cek pola lintas baris jika ada backslash line continuation
        const joined = text.replace(/\\\r?\n/g, " ");
        const m = rule.pattern.exec(joined);
        if (m) {
          findings.push({
            ruleId: rule.ruleId,
            severity: rule.severity,
            title: rule.title,
            message: rule.message,
            filePath: rel,
            source: "defense-in-depth",
            evidence: m[0].slice(0, 140),
          });
        }
      }
    }
  }

  return findings;
}

/* ------------------------------------------------------------------ */
/* Subprocess Runner Abstraction (Real CLI + Injectable Test Double)   */
/* ------------------------------------------------------------------ */

export interface SkillSpectorExecInput {
  binaryPath: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  reportOutputPath?: string;
}

export interface SkillSpectorExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError?: string;
  reportFileText?: string;
}

export type SkillSpectorExecutor = (
  input: SkillSpectorExecInput,
) => Promise<SkillSpectorExecResult>;

export function defaultSkillSpectorExecutor(
  input: SkillSpectorExecInput,
): Promise<SkillSpectorExecResult> {
  return new Promise((resolveExec) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = async (exitCode: number | null, spawnError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      let reportFileText: string | undefined;
      if (input.reportOutputPath && existsSync(input.reportOutputPath)) {
        reportFileText = await readFile(input.reportOutputPath, "utf8").catch(() => undefined);
      }
      resolveExec({
        exitCode,
        stdout,
        stderr,
        timedOut,
        ...(spawnError !== undefined ? { spawnError } : {}),
        ...(reportFileText !== undefined ? { reportFileText } : {}),
      });
    };

    let child;
    try {
      child = spawn(input.binaryPath, input.args, {
        env: input.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      void finish(null, err instanceof Error ? err.message : String(err));
      return;
    }

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {
        // abaikan
      }
      void finish(null, "SkillSpector scan timed out");
    }, input.timeoutMs);

    const maxChars = 4 * 1024 * 1024;
    child.stdout?.on("data", (buf: Buffer) => {
      if (stdout.length < maxChars) stdout += buf.toString("utf8");
    });
    child.stderr?.on("data", (buf: Buffer) => {
      if (stderr.length < maxChars) stderr += buf.toString("utf8");
    });
    child.on("error", (err) => {
      void finish(null, err.message);
    });
    child.on("close", (code) => {
      void finish(code);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Parse Official NVIDIA SkillSpector JSON Output                      */
/* ------------------------------------------------------------------ */

interface ParsedSkillSpectorJson {
  executionSuccessful: boolean;
  isComplete: boolean;
  toolVersion: string;
  riskScore: number;
  recommendation: "SAFE" | "CAUTION" | "DO_NOT_INSTALL" | "ERROR";
  maxIssueSeverity: "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  hasExecutableScripts: boolean;
  llmRequested: boolean;
  llmAvailable: boolean;
  llmError?: string;
  findings: SkillScanFinding[];
}

export function parseSkillSpectorJson(rawText: string): ParsedSkillSpectorJson | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  let obj: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      obj = parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback repair jika ada output non-JSON sebelum/sesudah objek (mis. progress stdout / free model)
    obj = repairJsonString(trimmed);
  }
  if (!obj) return null;

  const risk =
    obj["risk_assessment"] && typeof obj["risk_assessment"] === "object"
      ? (obj["risk_assessment"] as Record<string, unknown>)
      : null;
  const meta =
    obj["metadata"] && typeof obj["metadata"] === "object"
      ? (obj["metadata"] as Record<string, unknown>)
      : null;
  const comp =
    obj["analysis_completeness"] && typeof obj["analysis_completeness"] === "object"
      ? (obj["analysis_completeness"] as Record<string, unknown>)
      : null;

  if (!risk) return null;

  const executionSuccessful = obj["execution_successful"] === true;
  const isComplete = comp ? comp["is_complete"] === true : executionSuccessful;
  const toolVersion =
    meta && typeof meta["skillspector_version"] === "string"
      ? meta["skillspector_version"]
      : "unknown";
  const riskScore =
    typeof risk["score"] === "number" && Number.isFinite(risk["score"])
      ? Math.max(0, Math.min(100, Math.round(risk["score"])))
      : 100;

  const recRaw =
    typeof risk["recommendation"] === "string"
      ? risk["recommendation"].trim().toUpperCase().replace(/\s+/g, "_")
      : "ERROR";
  const recommendation: "SAFE" | "CAUTION" | "DO_NOT_INSTALL" | "ERROR" =
    recRaw === "SAFE" || recRaw === "CAUTION" || recRaw === "DO_NOT_INSTALL" ? recRaw : "ERROR";

  const maxSevRaw =
    typeof risk["max_issue_severity"] === "string"
      ? risk["max_issue_severity"].trim().toUpperCase()
      : "NONE";
  const maxIssueSeverity: "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" =
    maxSevRaw === "NONE" ||
    maxSevRaw === "LOW" ||
    maxSevRaw === "MEDIUM" ||
    maxSevRaw === "HIGH" ||
    maxSevRaw === "CRITICAL"
      ? maxSevRaw
      : "NONE";

  const rawIssues = Array.isArray(obj["issues"]) ? obj["issues"] : [];
  const findings: SkillScanFinding[] = [];
  for (const item of rawIssues) {
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    const loc =
      it["location"] && typeof it["location"] === "object"
        ? (it["location"] as Record<string, unknown>)
        : null;
    const filePath =
      loc && typeof loc["file"] === "string"
        ? loc["file"]
        : typeof it["file"] === "string"
          ? it["file"]
          : undefined;
    const line =
      loc && typeof loc["start_line"] === "number" && loc["start_line"] > 0
        ? Math.floor(loc["start_line"])
        : undefined;
    const ruleId =
      typeof it["id"] === "string"
        ? it["id"]
        : typeof it["rule_id"] === "string"
          ? it["rule_id"]
          : "SS-ISSUE";
    const title =
      typeof it["pattern"] === "string"
        ? it["pattern"]
        : typeof it["category"] === "string"
          ? it["category"]
          : ruleId;
    const message =
      typeof it["explanation"] === "string"
        ? it["explanation"]
        : typeof it["finding"] === "string"
          ? it["finding"]
          : title;
    const evidence = typeof it["finding"] === "string" ? it["finding"].slice(0, 180) : undefined;
    findings.push({
      ruleId,
      severity: normalizeSeverity(it["severity"]),
      title,
      message,
      ...(filePath !== undefined ? { filePath } : {}),
      ...(line !== undefined ? { line } : {}),
      source: "skillspector",
      ...(evidence !== undefined ? { evidence } : {}),
    });
  }

  const hasExecutableScripts =
    Boolean(meta?.["has_executable_scripts"]) ||
    (Array.isArray(obj["components"]) &&
      obj["components"].some(
        (c) => c && typeof c === "object" && (c as Record<string, unknown>)["executable"] === true,
      ));

  const llmRequested = meta?.["llm_requested"] === true;
  const llmAvailable = meta?.["llm_available"] === true;
  const llmError =
    meta && typeof meta["llm_error"] === "string" && meta["llm_error"].trim() !== ""
      ? meta["llm_error"].trim()
      : undefined;

  return {
    executionSuccessful,
    isComplete,
    toolVersion,
    riskScore,
    recommendation,
    maxIssueSeverity,
    hasExecutableScripts,
    llmRequested,
    llmAvailable,
    ...(llmError !== undefined ? { llmError } : {}),
    findings,
  };
}

/* ------------------------------------------------------------------ */
/* SkillSpectorGate Service (Fail-Closed + Hash Cache + 2-Stage)       */
/* ------------------------------------------------------------------ */

interface StoredScanCache {
  entries: Record<string, SkillScanReport>;
}

export interface SkillSpectorGateDeps {
  baseDir?: string;
  binaryPath?: string;
  executor?: SkillSpectorExecutor;
  modelRouter?: ModelRouter;
  /** OpenAI-compatible 9Router config resolver untuk tahap LLM. */
  resolveOpenAiEndpoint?: () => Promise<{ baseUrl: string; apiKey: string } | null>;
  staticTimeoutMs?: number;
  llmTimeoutMs?: number;
  now?: () => Date;
}

async function resolveDefaultLocal9Router(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const settingsPath = join(homedir(), ".claude", "settings.json");
  try {
    if (existsSync(settingsPath)) {
      const parsed = JSON.parse(await readFile(settingsPath, "utf8")) as {
        env?: Record<string, string>;
      };
      const rawUrl = parsed.env?.["ANTHROPIC_BASE_URL"]?.trim();
      const apiKey =
        parsed.env?.["ANTHROPIC_AUTH_TOKEN"]?.trim() ||
        parsed.env?.["ANTHROPIC_API_KEY"]?.trim() ||
        "9router-local";
      if (rawUrl) {
        const clean = rawUrl.replace(/\/+$/, "");
        const baseUrl = clean.endsWith("/v1") ? clean : `${clean}/v1`;
        return { baseUrl, apiKey };
      }
    }
  } catch {
    // abaikan
  }
  return null;
}

export class SkillSpectorGate {
  private readonly cacheFile: string;
  private readonly binaryPath: string;
  private readonly executor: SkillSpectorExecutor;
  private readonly modelRouter?: ModelRouter;
  private readonly resolveEndpoint: () => Promise<{ baseUrl: string; apiKey: string } | null>;
  private readonly staticTimeoutMs: number;
  private readonly llmTimeoutMs: number;
  private readonly nowFn: () => Date;
  private cachedHealth: SkillSpectorHealth | null = null;

  constructor(deps: SkillSpectorGateDeps = {}) {
    const baseDir = resolve(deps.baseDir ?? join(homedir(), ".claude-gui"));
    this.cacheFile = join(baseDir, "skill-scan-cache.json");
    this.binaryPath =
      deps.binaryPath ??
      process.env["SKILLSPECTOR_BIN"]?.trim() ??
      DEFAULT_SKILLSPECTOR_VENV_BIN;
    this.executor = deps.executor ?? defaultSkillSpectorExecutor;
    if (deps.modelRouter !== undefined) this.modelRouter = deps.modelRouter;
    this.resolveEndpoint = deps.resolveOpenAiEndpoint ?? resolveDefaultLocal9Router;
    this.staticTimeoutMs = deps.staticTimeoutMs ?? 45_000;
    this.llmTimeoutMs = deps.llmTimeoutMs ?? 60_000;
    this.nowFn = deps.now ?? (() => new Date());
  }

  async checkHealth(forceRefresh = false): Promise<SkillSpectorHealth> {
    if (this.cachedHealth && !forceRefresh) return this.cachedHealth;

    const res = await this.executor({
      binaryPath: this.binaryPath,
      args: ["--version"],
      env: process.env,
      timeoutMs: 5_000,
    });

    if (res.spawnError || res.timedOut || res.exitCode !== 0) {
      const health: SkillSpectorHealth = {
        installed: false,
        binaryPath: this.binaryPath,
        error:
          res.spawnError ||
          res.stderr.trim() ||
          `NVIDIA SkillSpector tidak ditemukan di ${this.binaryPath}`,
        installHint: SKILLSPECTOR_INSTALL_HINT,
      };
      this.cachedHealth = health;
      return health;
    }

    const versionLine = `${res.stdout} ${res.stderr}`.trim();
    const versionMatch = /v?(\d+\.\d+\.\d+[A-Za-z0-9.-]*)/.exec(versionLine);
    const health: SkillSpectorHealth = {
      installed: true,
      binaryPath: this.binaryPath,
      version: versionMatch?.[1] ?? (versionLine || "unknown"),
      installHint: SKILLSPECTOR_INSTALL_HINT,
    };
    this.cachedHealth = health;
    return health;
  }

  private async readCache(): Promise<StoredScanCache> {
    try {
      const parsed = JSON.parse(await readFile(this.cacheFile, "utf8")) as Partial<StoredScanCache>;
      if (parsed.entries && typeof parsed.entries === "object") {
        return { entries: parsed.entries };
      }
    } catch {
      // belum ada cache
    }
    return { entries: {} };
  }

  private async writeCache(cache: StoredScanCache): Promise<void> {
    await mkdir(dirname(this.cacheFile), { recursive: true });
    await writeFile(this.cacheFile, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
  }

  /**
   * Jalankan pemindaian WAJIB (Fail-Closed) pada folder karantina:
   * 1. Cek kesehatan binary SkillSpector (jika tidak ada -> BLOCK fail-closed).
   * 2. Cek cache berdasarkan (contentHash + toolVersion + commitSha).
   * 3. Jalankan Defense-in-Depth static scan seluruh folder (termasuk file tersembunyi).
   * 4. Jalankan Tahap 1 SkillSpector Static (`--no-llm --format json --output ... --fail-on-incomplete`).
   * 5. Jalankan Tahap 2 SkillSpector LLM via 9Router OpenAI-compatible (coba maks 2 model combo);
   *    bila gagal, turunkan ke `static-only` (auto-install diblokir, wajib approval manual).
   */
  async scanQuarantinedDirectory(input: {
    quarantineDir: string;
    commitSha: string;
    trustLevel: SkillTrustLevel;
    license?: string;
    forceRescan?: boolean;
    skipLlmStage?: boolean;
  }): Promise<{ report: SkillScanReport; inspected: InspectedQuarantineDir }> {
    const inspected = await inspectQuarantineDirectory(input.quarantineDir);
    const licenseEval = evaluateLicenseCompatibility(input.license);
    const health = await this.checkHealth(Boolean(input.forceRescan));
    const scannedAt = this.nowFn().toISOString();

    const makeFailClosedReport = (
      reason: string,
      didFindings: SkillScanFinding[],
      toolVersion = health.version ?? "missing",
    ): SkillScanReport => ({
      scanner: "nvidia-skillspector",
      toolVersion,
      scannedAt,
      commitSha: input.commitSha,
      contentHash: inspected.contentHash,
      stage: "failed",
      verdict: "block",
      riskScore: 100,
      recommendation: "ERROR",
      maxIssueSeverity: "CRITICAL",
      executionSuccessful: false,
      isComplete: false,
      hasExecutableScripts: inspected.hasExecutableScripts,
      llmRequested: false,
      llmAvailable: false,
      llmError: reason,
      ...(licenseEval.warning ? { licenseWarning: licenseEval.warning } : {}),
      findings: [
        {
          ruleId: "SS-GATE-ERROR",
          severity: "critical",
          title: "Pemindaian SkillSpector Gagal (Fail-Closed)",
          message: reason,
          source: "skillspector",
        },
      ],
      defenseInDepthFindings: didFindings,
      cached: false,
      autoInstallAllowed: false,
    });

    // Defense-in-depth selalu berjalan bahkan bila binary bermasalah
    const didFindings = await runDefenseInDepthScan(input.quarantineDir);

    if (!health.installed) {
      return {
        report: makeFailClosedReport(
          health.error ?? "NVIDIA SkillSpector belum terpasang; pemasangan diblokir (fail-closed).",
          didFindings,
        ),
        inspected,
      };
    }

    const toolVersion = health.version ?? "unknown";
    const cacheKey = `${inspected.contentHash}:${toolVersion}:${input.commitSha}`;

    if (!input.forceRescan) {
      const cache = await this.readCache();
      const hit = cache.entries[cacheKey];
      if (hit && hit.executionSuccessful && hit.isComplete) {
        const autoInstallAllowed =
          hit.stage === "full" &&
          hit.verdict === "clean" &&
          !hit.hasExecutableScripts &&
          input.trustLevel === "verified" &&
          !licenseEval.warning;
        return {
          report: {
            ...hit,
            ...(licenseEval.warning ? { licenseWarning: licenseEval.warning } : {}),
            cached: true,
            autoInstallAllowed,
          },
          inspected,
        };
      }
    }

    // ---- Stage 1: SkillSpector Static Scan (WAJIB, offline, cepat) ----
    const staticOutFile = join(tmpdir(), `skillspector-static-${randomUUID().slice(0, 8)}.json`);
    let staticParsed: ParsedSkillSpectorJson | null = null;
    try {
      const staticRes = await this.executor({
        binaryPath: this.binaryPath,
        args: [
          "scan",
          "--no-llm",
          "--format",
          "json",
          "--output",
          staticOutFile,
          "--fail-on-incomplete",
          "--",
          resolve(input.quarantineDir),
        ],
        env: { ...process.env },
        timeoutMs: this.staticTimeoutMs,
        reportOutputPath: staticOutFile,
      });

      if (staticRes.timedOut) {
        return {
          report: makeFailClosedReport("SkillSpector static scan timeout (fail-closed).", didFindings, toolVersion),
          inspected,
        };
      }
      if (staticRes.spawnError || (staticRes.exitCode !== 0 && staticRes.exitCode !== 1)) {
        return {
          report: makeFailClosedReport(
            staticRes.spawnError ||
              staticRes.stderr.trim() ||
              `SkillSpector keluar dengan kode ${String(staticRes.exitCode)}`,
            didFindings,
            toolVersion,
          ),
          inspected,
        };
      }

      const rawJson = staticRes.reportFileText ?? staticRes.stdout;
      staticParsed = parseSkillSpectorJson(rawJson);
      if (!staticParsed || !staticParsed.executionSuccessful || !staticParsed.isComplete) {
        return {
          report: makeFailClosedReport(
            "Output JSON SkillSpector tidak valid atau cakupan analisis tidak lengkap (fail-closed).",
            didFindings,
            toolVersion,
          ),
          inspected,
        };
      }
    } finally {
      await rm(staticOutFile, { force: true }).catch(() => undefined);
    }

    // ---- Stage 2: SkillSpector LLM Semantic Scan via 9Router (maks 2 model combo) ----
    let finalParsed = staticParsed;
    let stage: SkillScanStage = "static-only";
    let llmRequested = false;
    let llmAvailable = false;
    let llmModelUsed: string | undefined;
    let llmError: string | undefined;

    if (!input.skipLlmStage) {
      const endpoint = await this.resolveEndpoint().catch(() => null);
      if (endpoint) {
        llmRequested = true;
        const routingCfg = this.modelRouter
          ? await this.modelRouter.getConfig().catch(() => null)
          : null;
        const candidateModels =
          routingCfg && routingCfg.comboOrder.length > 0
            ? routingCfg.comboOrder.slice(0, 2)
            : [routingCfg?.fastModelId ?? "gpt-4o-mini"];

        for (const modelId of candidateModels) {
          const llmOutFile = join(tmpdir(), `skillspector-llm-${randomUUID().slice(0, 8)}.json`);
          try {
            const llmRes = await this.executor({
              binaryPath: this.binaryPath,
              args: [
                "scan",
                "--format",
                "json",
                "--output",
                llmOutFile,
                "--fail-on-incomplete",
                "--",
                resolve(input.quarantineDir),
              ],
              env: {
                ...process.env,
                SKILLSPECTOR_PROVIDER: "openai_compatible",
                SKILLSPECTOR_COMPAT_BASE_URL: endpoint.baseUrl,
                SKILLSPECTOR_COMPAT_API_KEY: endpoint.apiKey,
                SKILLSPECTOR_MODEL: modelId,
              },
              timeoutMs: this.llmTimeoutMs,
              reportOutputPath: llmOutFile,
            });

            if (!llmRes.timedOut && !llmRes.spawnError && (llmRes.exitCode === 0 || llmRes.exitCode === 1)) {
              const llmParsed = parseSkillSpectorJson(llmRes.reportFileText ?? llmRes.stdout);
              if (
                llmParsed &&
                llmParsed.executionSuccessful &&
                llmParsed.isComplete &&
                llmParsed.llmAvailable &&
                !llmParsed.llmError
              ) {
                finalParsed = llmParsed;
                stage = "full";
                llmAvailable = true;
                llmModelUsed = modelId;
                llmError = undefined;
                break;
              }
              llmError =
                llmParsed?.llmError ??
                "Model tidak mengembalikan analisis semantik lengkap; mencoba model cadangan.";
            } else {
              llmError =
                llmRes.spawnError ||
                (llmRes.timedOut ? "Tahap LLM SkillSpector timeout" : llmRes.stderr.trim().slice(0, 200)) ||
                `Tahap LLM gagal (exit ${String(llmRes.exitCode)})`;
            }
          } finally {
            await rm(llmOutFile, { force: true }).catch(() => undefined);
          }
        }
      } else {
        llmError = "Endpoint OpenAI-compatible (9Router) tidak terkonfigurasi; hasil diturunkan ke static-only.";
      }
    } else {
      llmError = "Tahap LLM dilewati; hasil diturunkan ke static-only (auto-install dinonaktifkan).";
    }

    // ---- Gabungkan Verdict Fail-Closed (SkillSpector + Defense-in-Depth) ----
    const allFindings = [...finalParsed.findings, ...didFindings];
    let highest: SkillFindingSeverity | null = null;
    for (const f of allFindings) {
      if (!highest || SEVERITY_RANK[f.severity] > SEVERITY_RANK[highest]) {
        highest = f.severity;
      }
    }

    const fromReportMax = finalParsed.maxIssueSeverity;
    const computedMax = severityToMaxLabel(highest);
    const maxOrder = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
    const maxIssueSeverity =
      maxOrder[computedMax] >= maxOrder[fromReportMax] ? computedMax : fromReportMax;

    let verdict: SkillScanVerdict = "clean";
    if (
      maxIssueSeverity === "CRITICAL" ||
      maxIssueSeverity === "HIGH" ||
      finalParsed.recommendation === "DO_NOT_INSTALL" ||
      finalParsed.recommendation === "ERROR"
    ) {
      verdict = "block";
    } else if (
      maxIssueSeverity === "MEDIUM" ||
      maxIssueSeverity === "LOW" ||
      finalParsed.recommendation === "CAUTION"
    ) {
      verdict = "warn";
    }

    const hasExecutableScripts =
      finalParsed.hasExecutableScripts || inspected.hasExecutableScripts;

    // Risk score konservatif: ambil nilai maksimum antara SkillSpector dan temuan defense-in-depth
    const didScoreBump =
      maxIssueSeverity === "CRITICAL"
        ? 85
        : maxIssueSeverity === "HIGH"
          ? 65
          : maxIssueSeverity === "MEDIUM"
            ? 35
            : maxIssueSeverity === "LOW"
              ? 15
              : 0;
    const riskScore = Math.max(finalParsed.riskScore, didFindings.length > 0 ? didScoreBump : 0);

    const autoInstallAllowed =
      stage === "full" &&
      verdict === "clean" &&
      !hasExecutableScripts &&
      input.trustLevel === "verified" &&
      !licenseEval.warning;

    const report: SkillScanReport = {
      scanner: "nvidia-skillspector",
      toolVersion: finalParsed.toolVersion !== "unknown" ? finalParsed.toolVersion : toolVersion,
      scannedAt,
      commitSha: input.commitSha,
      contentHash: inspected.contentHash,
      stage,
      verdict,
      riskScore,
      recommendation:
        verdict === "block"
          ? "DO_NOT_INSTALL"
          : verdict === "warn"
            ? "CAUTION"
            : finalParsed.recommendation,
      maxIssueSeverity,
      executionSuccessful: true,
      isComplete: true,
      hasExecutableScripts,
      llmRequested,
      llmAvailable,
      ...(llmModelUsed !== undefined ? { llmModelUsed } : {}),
      ...(llmError !== undefined ? { llmError } : {}),
      ...(licenseEval.warning !== undefined ? { licenseWarning: licenseEval.warning } : {}),
      findings: finalParsed.findings,
      defenseInDepthFindings: didFindings,
      cached: false,
      autoInstallAllowed,
    };

    // Simpan ke cache hash agar konten identik tidak di-rescan sia-sia
    const cache = await this.readCache();
    cache.entries[cacheKey] = report;
    const keys = Object.keys(cache.entries);
    if (keys.length > 200) {
      for (const oldKey of keys.slice(0, keys.length - 200)) {
        delete cache.entries[oldKey];
      }
    }
    await this.writeCache(cache).catch(() => undefined);

    return { report, inspected };
  }
}
