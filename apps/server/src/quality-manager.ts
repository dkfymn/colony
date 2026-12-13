import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import type {
  ContextFileEntry,
  HookEventType,
  HookExecutionLog,
  ListHooksResult,
  MemoryEntry,
  MemoryScope,
  ProjectContextFilesResult,
  ProjectVerifyConfig,
  SaveMemoryInput,
  SaveUserHookInput,
  UserHook,
  VerifyCheckResult,
  VerifyRunResult,
} from "@claude-gui/shared";
import { conflictError, notFoundError, validationError } from "./errors.js";
import { redactSecrets } from "./safety-policy.js";
import { buildCompactRepoMap } from "./tool-reliability.js";

const execFileAsync = promisify(execFile);

/* ------------------------------------------------------------------ */
/* Plan Mode Read-Only Enforcement                                     */
/* ------------------------------------------------------------------ */

const PLAN_READONLY_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
  "WebFetch",
  "WebSearch",
  "Task",
  "Agent",
  "ListAgents",
]);

const READONLY_SHELL_HEADS = new Set([
  "ls",
  "cat",
  "head",
  "tail",
  "find",
  "rg",
  "grep",
  "pwd",
  "wc",
  "tree",
  "stat",
  "file",
  "which",
  "echo",
  "printf",
]);

const READONLY_GIT_SUBS = new Set(["status", "log", "diff", "branch", "show", "rev-parse"]);

/**
 * Mengembalikan true bila tool call berpotensi memodifikasi file atau state shell
 * sehingga HARUS diblokir saat sesi berada dalam Plan Mode (read-only).
 */
export function isPlanModeMutatingCall(
  toolName: string,
  input: Record<string, unknown>,
): boolean {
  if (PLAN_READONLY_TOOLS.has(toolName)) return false;
  if (toolName !== "Bash") return true;

  const cmd = typeof input["command"] === "string" ? input["command"].trim() : "";
  if (!cmd) return true;
  // Blokir redirection, command substitution, subshell, atau mutating pipes
  if (/[><`]|\$\(|;\s*\S|\|\s*(?:tee|sh|bash|zsh|xargs)\b/.test(cmd)) return true;

  // Cek tiap segmen pipeline/&& agar semuanya read-only
  const segments = cmd
    .split(/\s*(?:\|\||&&|\|)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return true;

  for (const seg of segments) {
    const parts = seg.split(/\s+/);
    const head = parts[0] ?? "";
    if (head === "git") {
      const sub = parts[1] ?? "";
      if (!READONLY_GIT_SUBS.has(sub)) return true;
      continue;
    }
    if (!READONLY_SHELL_HEADS.has(head)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Auto-Verify Detection & Execution                                   */
/* ------------------------------------------------------------------ */

export async function detectProjectVerifyCommands(cwd: string): Promise<string[]> {
  const detected: string[] = [];
  const pkgPath = join(cwd, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(await readFile(pkgPath, "utf8")) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts ?? {};
      for (const key of ["typecheck", "lint", "test", "build"]) {
        if (typeof scripts[key] === "string" && scripts[key]!.trim() !== "") {
          detected.push(`npm run ${key}`);
        }
      }
    } catch {
      // abaikan package.json tidak valid
    }
  }
  if (existsSync(join(cwd, "Cargo.toml"))) {
    detected.push("cargo check", "cargo test");
  }
  if (existsSync(join(cwd, "go.mod"))) {
    detected.push("go test ./...");
  }
  if (existsSync(join(cwd, "pyproject.toml")) || existsSync(join(cwd, "pytest.ini"))) {
    detected.push("pytest");
  }
  return detected;
}

/* ------------------------------------------------------------------ */
/* QualityManager                                                      */
/* ------------------------------------------------------------------ */

export interface QualityManagerOptions {
  baseDir?: string;
}

interface StoredVerifyFile {
  projects: Record<string, { enabled: boolean; commands: string[]; maxRetries: number }>;
}

interface StoredHooksFile {
  hooks: UserHook[];
}

function cwdHash(cwd: string): string {
  return createHash("sha256").update(resolve(cwd)).digest("hex").slice(0, 16);
}

function slugify(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || `mem-${randomUUID().slice(0, 6)}`;
}

function hookMatches(hook: UserHook, toolName?: string, filePath?: string): boolean {
  const m = hook.matcher?.trim();
  if (!m || m === "*") return true;
  if (toolName && toolName.toLowerCase() === m.toLowerCase()) return true;
  if (filePath) {
    if (m.startsWith("*.")) {
      const ext = m.slice(1).toLowerCase();
      if (filePath.toLowerCase().endsWith(ext)) return true;
    } else if (filePath.includes(m)) {
      return true;
    }
  }
  return false;
}

export class QualityManager {
  private readonly baseDir: string;
  private readonly verifyFile: string;
  private readonly hooksFile: string;
  private readonly memoryDir: string;
  private readonly recentHookRuns: HookExecutionLog[] = [];

  constructor(options: QualityManagerOptions = {}) {
    this.baseDir = resolve(options.baseDir ?? join(homedir(), ".claude-gui"));
    this.verifyFile = join(this.baseDir, "verify-config.json");
    this.hooksFile = join(this.baseDir, "hooks.json");
    this.memoryDir = join(this.baseDir, "memory");
  }

  /* ---- Auto-Verify Config & Runner ---- */

  private async readVerifyStore(): Promise<StoredVerifyFile> {
    try {
      const parsed = JSON.parse(await readFile(this.verifyFile, "utf8")) as Partial<StoredVerifyFile>;
      if (parsed.projects && typeof parsed.projects === "object") {
        return { projects: parsed.projects };
      }
    } catch {
      // belum ada
    }
    return { projects: {} };
  }

  private async writeVerifyStore(data: StoredVerifyFile): Promise<void> {
    await mkdir(dirname(this.verifyFile), { recursive: true });
    await writeFile(this.verifyFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }

  async getVerifyConfig(cwd: string): Promise<ProjectVerifyConfig> {
    const key = resolve(cwd);
    const detectedCommands = await detectProjectVerifyCommands(key);
    const store = await this.readVerifyStore();
    const existing = store.projects[key];
    return {
      cwd: key,
      enabled: existing?.enabled ?? false,
      commands: existing ? [...existing.commands] : [...detectedCommands],
      detectedCommands,
      maxRetries: existing?.maxRetries ?? 2,
    };
  }

  async updateVerifyConfig(input: {
    cwd: string;
    enabled?: boolean;
    commands?: string[];
    maxRetries?: number;
  }): Promise<ProjectVerifyConfig> {
    const key = resolve(input.cwd);
    const current = await this.getVerifyConfig(key);
    const store = await this.readVerifyStore();
    const next = {
      enabled: input.enabled ?? current.enabled,
      commands:
        input.commands !== undefined
          ? input.commands.map((c) => c.trim()).filter(Boolean)
          : current.commands,
      maxRetries:
        input.maxRetries !== undefined
          ? Math.max(0, Math.min(5, Math.round(input.maxRetries)))
          : current.maxRetries,
    };
    store.projects[key] = next;
    await this.writeVerifyStore(store);
    return {
      cwd: key,
      ...next,
      detectedCommands: current.detectedCommands,
    };
  }

  async runVerification(cwd: string, explicitCommands?: string[]): Promise<VerifyRunResult> {
    const key = resolve(cwd);
    const cfg = await this.getVerifyConfig(key);
    const commands =
      explicitCommands && explicitCommands.length > 0
        ? explicitCommands
        : cfg.commands.length > 0
          ? cfg.commands
          : cfg.detectedCommands;

    const checks: VerifyCheckResult[] = [];
    for (const command of commands) {
      const t0 = Date.now();
      try {
        const { stdout, stderr } = await execFileAsync("/bin/sh", ["-lc", command], {
          cwd: key,
          timeout: 60_000,
          maxBuffer: 4 * 1024 * 1024,
        });
        const combined = redactSecrets(`${stdout}${stderr ? `\n${stderr}` : ""}`).trim().slice(-4000);
        checks.push({
          command,
          ok: true,
          exitCode: 0,
          output: combined,
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
        const exitCode = typeof e.code === "number" ? e.code : 1;
        const rawOut = `${e.stdout ?? ""}\n${e.stderr ?? ""}`.trim() || e.message || "Command failed";
        checks.push({
          command,
          ok: false,
          exitCode,
          output: redactSecrets(rawOut).slice(-4000),
          durationMs: Date.now() - t0,
        });
      }
    }

    return {
      cwd: key,
      passed: checks.every((c) => c.ok),
      ranAt: new Date().toISOString(),
      checks,
    };
  }

  /* ---- Project Context Files (CLAUDE.md & AGENTS.md) ---- */

  async loadProjectContextFiles(cwd: string): Promise<ProjectContextFilesResult> {
    const resolved = resolve(cwd);
    const home = resolve(homedir());
    const files: ContextFileEntry[] = [];
    const seen = new Set<string>();

    // Walk ke atas dari cwd menuju parent (maks 6 level)
    let cursor = resolved;
    for (let depth = 0; depth < 6; depth += 1) {
      for (const fileName of ["CLAUDE.md", "AGENTS.md"] as const) {
        const candidate = join(cursor, fileName);
        if (seen.has(candidate)) continue;
        if (existsSync(candidate)) {
          try {
            const st = await stat(candidate);
            if (st.isFile() && st.size <= 131_072) {
              const content = await readFile(candidate, "utf8");
              seen.add(candidate);
              files.push({
                path: candidate,
                name: fileName,
                scope: depth === 0 ? "project" : "parent",
                content,
              });
            }
          } catch {
            // abaikan
          }
        }
      }
      const parent = dirname(cursor);
      if (parent === cursor || cursor === home || parent === "/") break;
      cursor = parent;
    }

    // Cek ~/.claude/CLAUDE.md & ~/.claude/AGENTS.md
    for (const fileName of ["CLAUDE.md", "AGENTS.md"] as const) {
      const candidate = join(home, ".claude", fileName);
      if (seen.has(candidate)) continue;
      if (existsSync(candidate)) {
        try {
          const st = await stat(candidate);
          if (st.isFile() && st.size <= 131_072) {
            const content = await readFile(candidate, "utf8");
            seen.add(candidate);
            files.push({ path: candidate, name: fileName, scope: "user", content });
          }
        } catch {
          // abaikan
        }
      }
    }

    return { cwd: resolved, files };
  }

  async generateProjectContextFile(input: {
    cwd: string;
    fileName?: "CLAUDE.md" | "AGENTS.md";
    overwrite?: boolean;
  }): Promise<ContextFileEntry> {
    const resolved = resolve(input.cwd);
    const fileName = input.fileName ?? "CLAUDE.md";
    const targetPath = join(resolved, fileName);
    if (existsSync(targetPath) && !input.overwrite) {
      throw conflictError(`${fileName} sudah ada di ${resolved}. Gunakan overwrite untuk menimpa.`);
    }

    const projectName = basename(resolved);
    const verifyCommands = await detectProjectVerifyCommands(resolved);
    const repoMap = await buildCompactRepoMap(resolved, 40);

    let stackHint = "Project workspace";
    const pkgPath = join(resolved, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(await readFile(pkgPath, "utf8")) as {
          name?: string;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const deps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
        stackHint = `Node.js / TypeScript (${deps.slice(0, 8).join(", ") || "standard"})`;
      } catch {
        // abaikan
      }
    } else if (existsSync(join(resolved, "Cargo.toml"))) {
      stackHint = "Rust (Cargo)";
    } else if (existsSync(join(resolved, "go.mod"))) {
      stackHint = "Go";
    } else if (existsSync(join(resolved, "pyproject.toml"))) {
      stackHint = "Python";
    }

    const content = [
      `# ${projectName} — Panduan Agent (${fileName})`,
      "",
      `## Ringkasan Proyek`,
      `- Nama: \`${projectName}\``,
      `- Stack terdeteksi: ${stackHint}`,
      "",
      `## Perintah Verifikasi`,
      ...(verifyCommands.length > 0
        ? verifyCommands.map((c) => `- \`${c}\``)
        : ["- (Tambahkan perintah test / lint / build proyek di sini)"]),
      "",
      `## Aturan Kerja`,
      "- Baca file seperlunya secara tertarget sebelum mengedit.",
      "- Jalankan perintah verifikasi setelah perubahan kode dan laporkan hasilnya secara jujur.",
      "- Jangan pernah menyentuh file rahasia (`.env`, kredensial) atau keluar dari folder proyek.",
      "",
      `## Struktur Proyek`,
      "```",
      repoMap || "(kosong)",
      "```",
      "",
    ].join("\n");

    await writeFile(targetPath, content, "utf8");
    return { path: targetPath, name: fileName, scope: "project", content };
  }

  async saveProjectContextFile(input: {
    cwd: string;
    fileName: "CLAUDE.md" | "AGENTS.md";
    content: string;
  }): Promise<ContextFileEntry> {
    const resolved = resolve(input.cwd);
    const targetPath = join(resolved, input.fileName);
    await writeFile(targetPath, input.content, "utf8");
    return {
      path: targetPath,
      name: input.fileName,
      scope: "project",
      content: input.content,
    };
  }

  async buildContextFilesPromptBlock(cwd: string): Promise<string> {
    const res = await this.loadProjectContextFiles(cwd);
    if (res.files.length === 0) return "";
    const sections = res.files.map(
      (f) => `[${f.name} (${f.scope}: ${f.path})]\n${f.content.trim().slice(0, 4000)}`,
    );
    return `=== PROJECT CONTEXT INSTRUCTIONS ===\n${sections.join("\n\n---\n\n")}`;
  }

  /* ---- Cross-Session Memory (Small Markdown Files) ---- */

  private memoryFolderFor(scope: MemoryScope, cwd?: string): string {
    if (scope === "global") return join(this.memoryDir, "global");
    if (!cwd || !cwd.trim()) {
      throw validationError("cwd wajib diisi untuk memory scope 'project'");
    }
    return join(this.memoryDir, "projects", cwdHash(cwd));
  }

  private async readMemoryFolder(dir: string, scope: MemoryScope): Promise<MemoryEntry[]> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: MemoryEntry[] = [];
    for (const item of entries) {
      if (!item.isFile() || !item.name.endsWith(".md")) continue;
      const filePath = join(dir, item.name);
      try {
        const [raw, st] = await Promise.all([readFile(filePath, "utf8"), stat(filePath)]);
        const id = item.name.slice(0, -3);
        const firstLine = raw.split("\n")[0] ?? "";
        const title = firstLine.startsWith("# ") ? firstLine.slice(2).trim() : id;
        const body = firstLine.startsWith("# ") ? raw.slice(firstLine.length).trim() : raw.trim();
        out.push({
          id,
          scope,
          title,
          content: body,
          filePath,
          updatedAt: st.mtime.toISOString(),
        });
      } catch {
        // abaikan file korup
      }
    }
    out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return out;
  }

  async listMemories(cwd?: string): Promise<MemoryEntry[]> {
    const globalList = await this.readMemoryFolder(this.memoryFolderFor("global"), "global");
    const projectList = cwd
      ? await this.readMemoryFolder(this.memoryFolderFor("project", cwd), "project")
      : [];
    return [...projectList, ...globalList];
  }

  async saveMemory(input: SaveMemoryInput): Promise<MemoryEntry> {
    const dir = this.memoryFolderFor(input.scope, input.cwd);
    await mkdir(dir, { recursive: true });
    const id = input.id ? slugify(input.id) : slugify(input.title);
    const filePath = join(dir, `${id}.md`);
    const markdown = `# ${input.title.trim()}\n\n${input.content.trim()}\n`;
    await writeFile(filePath, markdown, "utf8");
    const st = await stat(filePath);
    return {
      id,
      scope: input.scope,
      title: input.title.trim(),
      content: input.content.trim(),
      filePath,
      updatedAt: st.mtime.toISOString(),
    };
  }

  async deleteMemory(input: {
    id: string;
    scope: MemoryScope;
    cwd?: string;
  }): Promise<{ deleted: boolean }> {
    const dir = this.memoryFolderFor(input.scope, input.cwd);
    const safeId = slugify(input.id);
    const filePath = join(dir, `${safeId}.md`);
    if (!existsSync(filePath)) {
      throw notFoundError(`Memory tidak ditemukan: ${safeId}`);
    }
    await unlink(filePath);
    return { deleted: true };
  }

  async buildMemoryPromptBlock(cwd: string): Promise<string> {
    const memories = await this.listMemories(cwd);
    if (memories.length === 0) return "";
    const lines = memories.slice(0, 15).map(
      (m) => `- [${m.scope}] ${m.title}: ${m.content.replace(/\s+/g, " ").slice(0, 400)}`,
    );
    return `=== CROSS-SESSION MEMORY ===\n${lines.join("\n")}`;
  }

  /* ---- User Hooks (before_tool, after_edit, on_finish, on_error) ---- */

  private async readHooksStore(): Promise<StoredHooksFile> {
    try {
      const parsed = JSON.parse(await readFile(this.hooksFile, "utf8")) as Partial<StoredHooksFile>;
      if (Array.isArray(parsed.hooks)) return { hooks: parsed.hooks };
    } catch {
      // belum ada
    }
    return { hooks: [] };
  }

  private async writeHooksStore(data: StoredHooksFile): Promise<void> {
    await mkdir(dirname(this.hooksFile), { recursive: true });
    await writeFile(this.hooksFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }

  async listHooks(cwd?: string): Promise<ListHooksResult> {
    const store = await this.readHooksStore();
    const resolvedCwd = cwd ? resolve(cwd) : undefined;
    const hooks = resolvedCwd
      ? store.hooks.filter((h) => !h.cwd || resolve(h.cwd) === resolvedCwd)
      : store.hooks;
    return {
      hooks,
      recentRuns: [...this.recentHookRuns].reverse().slice(0, 20),
    };
  }

  async saveHook(input: SaveUserHookInput): Promise<ListHooksResult> {
    const store = await this.readHooksStore();
    const id = input.id?.trim() || `hook-${randomUUID().slice(0, 8)}`;
    const nextHook: UserHook = {
      id,
      name: input.name.trim(),
      event: input.event,
      command: input.command.trim(),
      enabled: input.enabled,
      ...(input.matcher?.trim() ? { matcher: input.matcher.trim() } : {}),
      ...(input.cwd?.trim() ? { cwd: resolve(input.cwd.trim()) } : {}),
    };
    const idx = store.hooks.findIndex((h) => h.id === id);
    if (idx >= 0) store.hooks[idx] = nextHook;
    else store.hooks.push(nextHook);
    await this.writeHooksStore(store);
    return this.listHooks(nextHook.cwd);
  }

  async deleteHook(hookId: string): Promise<ListHooksResult> {
    const store = await this.readHooksStore();
    store.hooks = store.hooks.filter((h) => h.id !== hookId);
    await this.writeHooksStore(store);
    return this.listHooks();
  }

  async runHooks(
    event: HookEventType,
    ctx: { cwd: string; toolName?: string; filePath?: string; errorMessage?: string },
  ): Promise<{
    blocked: boolean;
    blockReason?: string;
    injectedText: string;
    logs: HookExecutionLog[];
  }> {
    const resolvedCwd = resolve(ctx.cwd);
    const store = await this.readHooksStore();
    const matching = store.hooks.filter(
      (h) =>
        h.enabled &&
        h.event === event &&
        (!h.cwd || resolve(h.cwd) === resolvedCwd) &&
        hookMatches(h, ctx.toolName, ctx.filePath),
    );

    const logs: HookExecutionLog[] = [];
    const injectedParts: string[] = [];
    let blocked = false;
    let blockReason: string | undefined;

    for (const hook of matching) {
      const env: Record<string, string | undefined> = {
        ...process.env,
        CLAUDE_HOOK_EVENT: event,
        CLAUDE_HOOK_CWD: resolvedCwd,
        ...(ctx.toolName ? { CLAUDE_HOOK_TOOL: ctx.toolName } : {}),
        ...(ctx.filePath ? { CLAUDE_HOOK_FILE: ctx.filePath } : {}),
        ...(ctx.errorMessage ? { CLAUDE_HOOK_ERROR: ctx.errorMessage.slice(0, 500) } : {}),
      };

      try {
        const { stdout, stderr } = await execFileAsync("/bin/sh", ["-lc", hook.command], {
          cwd: resolvedCwd,
          env,
          timeout: 15_000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const cleanOut = redactSecrets(`${stdout}${stderr ? `\n${stderr}` : ""}`).trim();
        const entry: HookExecutionLog = {
          hookId: hook.id,
          hookName: hook.name,
          event,
          ok: true,
          blocked: false,
          exitCode: 0,
          output: cleanOut.slice(0, 1000),
          ranAt: new Date().toISOString(),
        };
        logs.push(entry);
        this.pushHookLog(entry);
        if (stdout.trim()) injectedParts.push(`[Hook ${hook.name}]: ${redactSecrets(stdout.trim()).slice(0, 600)}`);
      } catch (err) {
        const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
        const exitCode = typeof e.code === "number" ? e.code : 1;
        const cleanOut = redactSecrets(
          `${e.stderr ?? ""}\n${e.stdout ?? ""}`.trim() || e.message || "Hook exited non-zero",
        ).trim();
        const entry: HookExecutionLog = {
          hookId: hook.id,
          hookName: hook.name,
          event,
          ok: false,
          blocked: true,
          exitCode,
          output: cleanOut.slice(0, 1000),
          ranAt: new Date().toISOString(),
        };
        logs.push(entry);
        this.pushHookLog(entry);
        blocked = true;
        blockReason = `Hook "${hook.name}" memblokir aksi (exit ${exitCode}): ${cleanOut.slice(0, 260)}`;
        break;
      }
    }

    return {
      blocked,
      ...(blockReason !== undefined ? { blockReason } : {}),
      injectedText: injectedParts.join("\n"),
      logs,
    };
  }

  private pushHookLog(log: HookExecutionLog): void {
    this.recentHookRuns.push(log);
    if (this.recentHookRuns.length > 50) {
      this.recentHookRuns.splice(0, this.recentHookRuns.length - 50);
    }
  }
}
