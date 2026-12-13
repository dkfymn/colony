import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import type {
  ExpandCommandInput,
  ExpandCommandResult,
  GitHunkActionInput,
  GitHunkActionResult,
  ListCommandsAndSkillsResult,
  LoadSkillInput,
  LoadSkillResult,
  OnDemandSkillItem,
  ResolveReferenceInput,
  ResolveReferenceResult,
  SlashCommandItem,
} from "@claude-gui/shared";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import { forbiddenCwdError, notFoundError, validationError } from "./errors.js";
import {
  isPathInsideWorkspace,
  isSecretFilePath,
  redactSecrets,
  type SafetyPolicyStore,
} from "./safety-policy.js";
import type { TerminalManager } from "./terminal-manager.js";

const execFileAsync = promisify(execFile);

const DEFAULT_MAX_REF_BYTES = 24 * 1024;
const IGNORED_REF_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  "release",
  "coverage",
]);

function assertAllowedDir(cwd: string, config: ServerConfig): string {
  const resolved = resolve(cwd);
  if (!isPathUnderRoots(resolved, config.allowedRoots)) {
    throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
  }
  return resolved;
}

function capTextWithBoundary(
  kind: ResolveReferenceResult["kind"],
  label: string,
  rawText: string,
  maxBytes: number,
  extraWarning?: string,
): ResolveReferenceResult {
  const safe = redactSecrets(rawText);
  const fullBytes = Buffer.byteLength(safe, "utf8");
  const boundaryStart = `<<<BEGIN @${label}>>>`;
  const boundaryEnd = `<<<END @${label}>>>`;

  let body = safe;
  let truncated = false;
  const warnings: string[] = [];
  if (extraWarning) warnings.push(extraWarning);

  if (fullBytes > maxBytes) {
    truncated = true;
    const sliced = Buffer.from(safe, "utf8").subarray(0, maxBytes).toString("utf8");
    const omittedBytes = fullBytes - maxBytes;
    body = `${sliced}\n... [${omittedBytes} byte dipotong untuk menghemat konteks]`;
    warnings.push(
      `Ukuran konten (${Math.round(fullBytes / 1024)} KB) melebihi batas ${Math.round(maxBytes / 1024)} KB dan dipotong otomatis.`,
    );
  }

  return {
    kind,
    label,
    boundaryStart,
    boundaryEnd,
    content: `${boundaryStart}\n${body}\n${boundaryEnd}`,
    sizeBytes: fullBytes,
    truncated,
    ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}),
  };
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function resolveAtReference(
  input: ResolveReferenceInput,
  deps: {
    config: ServerConfig;
    safetyPolicies: SafetyPolicyStore;
    terminals?: TerminalManager;
    fetchFn?: typeof fetch;
  },
): Promise<ResolveReferenceResult> {
  const cwd = assertAllowedDir(input.cwd, deps.config);
  const maxBytes = input.maxBytes ?? DEFAULT_MAX_REF_BYTES;

  if (input.kind === "file") {
    const target = (input.target ?? "").replace(/^@/, "").trim();
    if (!target) throw validationError("Path file untuk @file wajib diisi.");
    const policy = await deps.safetyPolicies.getPolicy(cwd);
    if (!policy.allowOutsideWorkspace && !isPathInsideWorkspace(cwd, target)) {
      throw forbiddenCwdError(`Workspace Sandbox: file "${target}" berada di luar folder proyek.`);
    }
    if (!policy.allowSecretFiles && isSecretFilePath(target)) {
      throw validationError(`Secret Protection: file sensitif "${target}" diblokir dari @file.`);
    }
    const full = resolve(cwd, target);
    const info = await stat(full).catch(() => null);
    if (!info || !info.isFile()) throw notFoundError(`File tidak ditemukan: ${target}`);

    const buf = await readFile(full);
    if (buf.subarray(0, 8192).includes(0)) {
      throw validationError(`File "${target}" adalah file biner dan tidak dapat dilampirkan sebagai teks.`);
    }
    const rel = relative(cwd, full) || basename(full);
    return capTextWithBoundary("file", `file:${rel}`, buf.toString("utf8"), maxBytes);
  }

  if (input.kind === "folder") {
    const rawTarget = (input.target ?? ".").replace(/^@/, "").trim() || ".";
    const policy = await deps.safetyPolicies.getPolicy(cwd);
    if (!policy.allowOutsideWorkspace && !isPathInsideWorkspace(cwd, rawTarget)) {
      throw forbiddenCwdError(`Workspace Sandbox: folder "${rawTarget}" berada di luar folder proyek.`);
    }
    const fullDir = resolve(cwd, rawTarget);
    const info = await stat(fullDir).catch(() => null);
    if (!info || !info.isDirectory()) throw notFoundError(`Folder tidak ditemukan: ${rawTarget}`);

    const lines: string[] = [];
    const maxEntries = 200;
    let truncatedDir = false;

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 3 || lines.length >= maxEntries) {
        if (lines.length >= maxEntries) truncatedDir = true;
        return;
      }
      const dirents = await readdir(dir, { withFileTypes: true }).catch(() => []);
      dirents.sort((a, b) => a.name.localeCompare(b.name));
      for (const d of dirents) {
        if (lines.length >= maxEntries) {
          truncatedDir = true;
          break;
        }
        if (IGNORED_REF_DIRS.has(d.name)) continue;
        const abs = join(dir, d.name);
        const rel = relative(cwd, abs);
        if (!policy.allowSecretFiles && isSecretFilePath(rel)) continue;
        lines.push(`${d.isDirectory() ? "[dir] " : "      "}${rel}`);
        if (d.isDirectory()) {
          await walk(abs, depth + 1);
        }
      }
    };
    await walk(fullDir, 0);
    const relFolder = relative(cwd, fullDir) || ".";
    return capTextWithBoundary(
      "folder",
      `folder:${relFolder}`,
      lines.length > 0 ? lines.join("\n") : "(folder kosong)",
      maxBytes,
      truncatedDir ? `Daftar folder dibatasi hingga ${maxEntries} entri pertama.` : undefined,
    );
  }

  if (input.kind === "git-diff") {
    let diffOut = "";
    try {
      const res = await execFileAsync("git", ["diff", "HEAD"], {
        cwd,
        timeout: 12_000,
        maxBuffer: 4 * 1024 * 1024,
      });
      diffOut = res.stdout;
    } catch {
      try {
        const res = await execFileAsync("git", ["diff"], {
          cwd,
          timeout: 12_000,
          maxBuffer: 4 * 1024 * 1024,
        });
        diffOut = res.stdout;
      } catch {
        diffOut = "";
      }
    }
    const statusRes = await execFileAsync("git", ["status", "--short"], {
      cwd,
      timeout: 8_000,
    }).catch(() => ({ stdout: "" }));
    const combined = [
      statusRes.stdout.trim() ? `# git status --short\n${statusRes.stdout.trim()}` : "",
      diffOut.trim() ? `# git diff\n${diffOut.trim()}` : "(tidak ada perubahan git diff saat ini)",
    ]
      .filter(Boolean)
      .join("\n\n");
    return capTextWithBoundary("git-diff", "git-diff", combined, maxBytes);
  }

  if (input.kind === "terminal-last") {
    const snap = deps.terminals?.getLastOutput(cwd, maxBytes) ?? {
      output: "",
      truncated: false,
    };
    const body = snap.output.trim() || "(belum ada output terminal pada sesi ini)";
    return capTextWithBoundary(
      "terminal-last",
      "terminal-last",
      body,
      maxBytes,
      snap.truncated ? "Output terminal panjang dipotong ke bagian terbaru." : undefined,
    );
  }

  // kind === "url"
  const rawUrl = (input.target ?? "").trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw validationError(`URL tidak valid untuk @url: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw validationError("Hanya protokol http:// dan https:// yang diizinkan untuk @url.");
  }

  const doFetch = deps.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await doFetch(parsed.toString(), {
      signal: controller.signal,
      headers: { "User-Agent": "Claude-GUI/0.1" },
    });
    if (!res.ok) {
      throw validationError(`Gagal mengambil URL (HTTP ${res.status}): ${parsed.toString()}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const cleaned = contentType.includes("text/html") ? stripHtmlToText(text) : text;
    return capTextWithBoundary("url", `url:${parsed.toString()}`, cleaned, maxBytes);
  } catch (err) {
    if (err instanceof Error && err.name === "ApiError") throw err;
    const msg = err instanceof Error ? err.message : "Gagal mengakses URL";
    throw validationError(`Gagal mengambil @url (${parsed.toString()}): ${msg}`);
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Custom Slash Commands (.agent/commands/*.md) & On-Demand Skills     */
/* ------------------------------------------------------------------ */

function parseFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(md);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of (m[1] ?? "").split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(line.trim());
    if (kv && kv[1] && kv[2]) {
      meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body: m[2] ?? "" };
}

function summarizeMarkdownDescription(md: string, fallback: string): string {
  const { meta, body } = parseFrontmatter(md);
  if (meta["description"]) return meta["description"].slice(0, 160);
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/^#+\s*/, "").trim();
    if (line) return line.slice(0, 160);
  }
  return fallback;
}

export async function listCommandsAndSkills(
  cwd: string,
  config: ServerConfig,
): Promise<ListCommandsAndSkillsResult> {
  const resolved = assertAllowedDir(cwd, config);
  const home = resolve(homedir());
  const commands: SlashCommandItem[] = [];
  const seenCommands = new Set<string>();

  const commandDirs: Array<{ dir: string; scope: "project" | "global" }> = [
    { dir: join(resolved, ".agent", "commands"), scope: "project" },
    { dir: join(resolved, ".claude", "commands"), scope: "project" },
    { dir: join(home, ".agent", "commands"), scope: "global" },
    { dir: join(home, ".claude", "commands"), scope: "global" },
  ];

  for (const src of commandDirs) {
    if (!existsSync(src.dir)) continue;
    const entries = await readdir(src.dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".md")) continue;
      const name = e.name.replace(/\.md$/i, "").trim();
      if (!name || seenCommands.has(name.toLowerCase())) continue;
      const filePath = join(src.dir, e.name);
      const content = await readFile(filePath, "utf8").catch(() => "");
      seenCommands.add(name.toLowerCase());
      commands.push({
        name,
        description: summarizeMarkdownDescription(content, `Custom command /${name}`),
        filePath,
        scope: src.scope,
        hasArguments: /\$ARGUMENTS|\$[1-9]\b/.test(content),
      });
    }
  }

  const skills: OnDemandSkillItem[] = [];
  const seenSkills = new Set<string>();
  const skillDirs: Array<{ dir: string; scope: "project" | "global" }> = [
    { dir: join(resolved, ".agent", "skills"), scope: "project" },
    { dir: join(resolved, ".claude", "skills"), scope: "project" },
    { dir: join(home, ".agent", "skills"), scope: "global" },
    { dir: join(home, ".claude", "skills"), scope: "global" },
  ];

  for (const src of skillDirs) {
    if (!existsSync(src.dir)) continue;
    const entries = await readdir(src.dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.name.startsWith(".") || (!e.isDirectory() && !e.isSymbolicLink())) continue;
      const dirPath = join(src.dir, e.name);
      const skillFile = join(dirPath, "SKILL.md");
      if (!existsSync(skillFile)) continue;
      if (seenSkills.has(e.name.toLowerCase())) continue;
      seenSkills.add(e.name.toLowerCase());
      const content = await readFile(skillFile, "utf8").catch(() => "");
      const scriptsDir = join(dirPath, "scripts");
      const scripts: string[] = [];
      if (existsSync(scriptsDir)) {
        const sEntries = await readdir(scriptsDir, { withFileTypes: true }).catch(() => []);
        for (const se of sEntries) {
          if (se.isFile() && !se.name.startsWith(".")) {
            scripts.push(join("scripts", se.name));
          }
        }
      }
      skills.push({
        name: e.name,
        description: summarizeMarkdownDescription(content, `On-demand skill: ${e.name}`),
        dirPath,
        skillFile,
        scope: src.scope,
        scripts: scripts.sort(),
      });
    }
  }

  commands.sort((a, b) => a.name.localeCompare(b.name));
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { commands, skills };
}

export async function expandSlashCommand(
  input: ExpandCommandInput,
  config: ServerConfig,
): Promise<ExpandCommandResult> {
  const cleanName = input.commandName.replace(/^\//, "").trim();
  const { commands } = await listCommandsAndSkills(input.cwd, config);
  const found = commands.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
  if (!found) {
    throw notFoundError(`Slash command "/${cleanName}" tidak ditemukan di .agent/commands/ atau .claude/commands/.`);
  }
  const raw = await readFile(found.filePath, "utf8");
  const { body } = parseFrontmatter(raw);
  const rawArgs = (input.args ?? "").trim();
  const positional = rawArgs ? rawArgs.split(/\s+/) : [];

  let expanded = body;
  const hadPlaceholder = /\$ARGUMENTS|\$[1-9]\b/.test(expanded);
  expanded = expanded.replace(/\$ARGUMENTS/g, rawArgs);
  expanded = expanded.replace(/\$([1-9])\b/g, (_match, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10) - 1;
    return positional[idx] ?? "";
  });
  if (rawArgs && !hadPlaceholder) {
    expanded = `${expanded.trim()}\n\nArguments: ${rawArgs}`;
  }

  return {
    name: found.name,
    prompt: expanded.trim(),
    filePath: found.filePath,
  };
}

export async function loadOnDemandSkill(
  input: LoadSkillInput,
  config: ServerConfig,
): Promise<LoadSkillResult> {
  const cleanName = input.skillName.replace(/^skill:/i, "").trim();
  const { skills } = await listCommandsAndSkills(input.cwd, config);
  const found = skills.find((s) => s.name.toLowerCase() === cleanName.toLowerCase());
  if (!found) {
    throw notFoundError(`Skill "${cleanName}" tidak ditemukan.`);
  }
  const raw = await readFile(found.skillFile, "utf8");
  const { body } = parseFrontmatter(raw);
  return {
    name: found.name,
    instructions: body.trim(),
    scripts: found.scripts,
    dirPath: found.dirPath,
  };
}

/* ------------------------------------------------------------------ */
/* Per-Hunk Git Diff Accept / Reject                                   */
/* ------------------------------------------------------------------ */

function splitDiffIntoHunks(diffText: string): { header: string[]; hunks: string[][] } {
  const lines = diffText.replace(/\r\n/g, "\n").split("\n");
  // Hapus trailing empty element jika diff berakhiran newline
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();

  const header: string[] = [];
  const hunks: string[][] = [];
  let current: string[] | null = null;

  for (const line of lines) {
    if (line.startsWith("@@ ")) {
      if (current) hunks.push(current);
      current = [line];
    } else if (current) {
      current.push(line);
    } else {
      header.push(line);
    }
  }
  if (current) hunks.push(current);
  return { header, hunks };
}

function runGitWithStdin(
  cwd: string,
  args: string[],
  stdinData: string,
): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolveRun) => {
    const child = spawn("git", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (buf: Buffer) => {
      stderr += buf.toString("utf8");
    });
    child.on("error", (err) => resolveRun({ ok: false, stderr: err.message }));
    child.on("close", (code) => resolveRun({ ok: code === 0, stderr }));
    child.stdin?.write(stdinData, "utf8");
    child.stdin?.end();
  });
}

export async function applyGitHunkAction(
  config: ServerConfig,
  input: GitHunkActionInput,
): Promise<GitHunkActionResult> {
  const cwd = assertAllowedDir(input.cwd, config);
  const relPath = input.path.replace(/^@/, "").trim();
  if (!isPathInsideWorkspace(cwd, relPath)) {
    throw forbiddenCwdError(`Path file keluar dari workspace: ${relPath}`);
  }

  // Cek apakah file untracked
  const stRes = await execFileAsync("git", ["status", "--porcelain=v1", "--", relPath], { cwd }).catch(
    () => ({ stdout: "" }),
  );
  const isUntracked = stRes.stdout.trimStart().startsWith("??");
  if (isUntracked) {
    if (input.action === "accept") {
      await execFileAsync("git", ["add", "--", relPath], { cwd });
      return { ok: true, path: relPath, hunkIndex: input.hunkIndex, action: input.action };
    }
    throw validationError(
      "File untracked tidak memiliki hunk git untuk di-reject; hapus atau gunakan Discard file.",
    );
  }

  // Ambil diff yang SAMA PERSIS dengan yang dirender oleh UI (git diff HEAD, fallback unstaged/cached)
  const headDiff = await execFileAsync("git", ["diff", "HEAD", "--", relPath], {
    cwd,
    maxBuffer: 8 * 1024 * 1024,
  }).catch(() => ({ stdout: "" }));
  let diffSource = headDiff.stdout;
  if (!diffSource.trim()) {
    diffSource = (
      await execFileAsync("git", ["diff", "--", relPath], {
        cwd,
        maxBuffer: 8 * 1024 * 1024,
      }).catch(() => ({ stdout: "" }))
    ).stdout;
  }
  if (!diffSource.trim()) {
    diffSource = (
      await execFileAsync("git", ["diff", "--cached", "--", relPath], {
        cwd,
        maxBuffer: 8 * 1024 * 1024,
      }).catch(() => ({ stdout: "" }))
    ).stdout;
  }

  const parsed = splitDiffIntoHunks(diffSource);
  const chosen = parsed.hunks[input.hunkIndex];
  if (!chosen) {
    throw validationError(`Hunk #${input.hunkIndex + 1} tidak ditemukan pada diff "${relPath}".`);
  }
  const patch = `${[...parsed.header, ...chosen].join("\n")}\n`;

  if (input.action === "accept") {
    // Jika hunk ini sudah ada di index (staged), kembalikan ok tanpa error
    const alreadyStaged = await runGitWithStdin(
      cwd,
      ["apply", "--cached", "--reverse", "--check", "--unidiff-zero", "-"],
      patch,
    );
    if (alreadyStaged.ok) {
      return { ok: true, path: relPath, hunkIndex: input.hunkIndex, action: "accept" };
    }
    const applied = await runGitWithStdin(cwd, ["apply", "--cached", "--unidiff-zero", "-"], patch);
    if (!applied.ok) {
      // Fallback bila hunk bertumpuk dengan perubahan staged sebelumnya
      const unstaged = await execFileAsync("git", ["diff", "--", relPath], {
        cwd,
        maxBuffer: 8 * 1024 * 1024,
      }).catch(() => ({ stdout: "" }));
      const uParsed = splitDiffIntoHunks(unstaged.stdout);
      const uChosen = uParsed.hunks[input.hunkIndex] ?? uParsed.hunks[0];
      if (uChosen) {
        const uPatch = `${[...uParsed.header, ...uChosen].join("\n")}\n`;
        const retry = await runGitWithStdin(cwd, ["apply", "--cached", "--unidiff-zero", "-"], uPatch);
        if (retry.ok) {
          return { ok: true, path: relPath, hunkIndex: input.hunkIndex, action: "accept" };
        }
      }
      throw validationError(`Gagal accept/stage hunk: ${applied.stderr.trim() || "git apply gagal"}`);
    }
    return { ok: true, path: relPath, hunkIndex: input.hunkIndex, action: "accept" };
  }

  // action === "reject": bila hunk sudah di-stage, revert dari index & working tree (--index); selain itu revert working tree saja
  const inIndex = await runGitWithStdin(
    cwd,
    ["apply", "--cached", "--reverse", "--check", "--unidiff-zero", "-"],
    patch,
  );
  const applyArgs = inIndex.ok
    ? ["apply", "-R", "--index", "--unidiff-zero", "-"]
    : ["apply", "-R", "--unidiff-zero", "-"];
  const applied = await runGitWithStdin(cwd, applyArgs, patch);
  if (!applied.ok) {
    throw validationError(`Gagal reject hunk: ${applied.stderr.trim() || "git apply -R gagal"}`);
  }
  return { ok: true, path: relPath, hunkIndex: input.hunkIndex, action: "reject" };
}

/* ------------------------------------------------------------------ */
/* Live Preview Localhost Proxy (Console Error Capture Bridge)         */
/* ------------------------------------------------------------------ */

const PREVIEW_CONSOLE_BRIDGE_SCRIPT = `<script>
(function(){
  if (window.__claudePreviewBridgeInstalled) return;
  window.__claudePreviewBridgeInstalled = true;
  function send(level, message, stack) {
    try {
      window.parent.postMessage({
        type: "claude-gui-preview-console",
        level: level,
        message: String(message || "").slice(0, 2000),
        stack: stack ? String(stack).slice(0, 2000) : undefined,
        url: window.location.href,
        timestamp: new Date().toISOString()
      }, "*");
    } catch (e) {}
  }
  var origErr = console.error;
  console.error = function() {
    var msg = Array.prototype.slice.call(arguments).map(function(a){
      if (a instanceof Error) return a.stack || a.message;
      if (typeof a === "object" && a !== null) { try { return JSON.stringify(a); } catch { return String(a); } }
      return String(a);
    }).join(" ");
    send("error", msg);
    return origErr.apply(console, arguments);
  };
  var origWarn = console.warn;
  console.warn = function() {
    var msg = Array.prototype.slice.call(arguments).map(function(a){ return String(a); }).join(" ");
    send("warn", msg);
    return origWarn.apply(console, arguments);
  };
  window.addEventListener("error", function(ev) {
    send("error", ev.message || "Uncaught error", (ev.error && ev.error.stack) || (ev.filename ? ev.filename + ":" + ev.lineno + ":" + ev.colno : undefined));
  });
  window.addEventListener("unhandledrejection", function(ev) {
    var r = ev.reason;
    send("error", "Unhandled Promise Rejection: " + (r && r.message ? r.message : String(r)), r && r.stack);
  });
})();
</script>`;

export function isAllowedLocalPreviewUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw validationError(`URL Live Preview tidak valid: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw validationError("Live Preview hanya mendukung http:// atau https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "[::1]") {
    throw forbiddenCwdError(
      "Demi keamanan, Live Preview Bridge hanya mengizinkan server lokal (localhost / 127.0.0.1).",
    );
  }
  return parsed;
}

export async function fetchPreviewHtmlWithBridge(
  rawUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ html: string; finalUrl: string; status: number }> {
  const parsed = isAllowedLocalPreviewUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(parsed.toString(), { signal: controller.signal });
    const rawHtml = await res.text();
    const baseHref = `${parsed.origin}${parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname.replace(/\/[^/]*$/, "/")}`}`;
    const injection = `<base href="${baseHref}">${PREVIEW_CONSOLE_BRIDGE_SCRIPT}`;
    let html: string;
    if (/<head[^>]*>/i.test(rawHtml)) {
      html = rawHtml.replace(/<head([^>]*)>/i, `<head$1>${injection}`);
    } else if (/<html[^>]*>/i.test(rawHtml)) {
      html = rawHtml.replace(/<html([^>]*)>/i, `<html$1><head>${injection}</head>`);
    } else {
      html = `<!doctype html><html><head>${injection}</head><body>${rawHtml}</body></html>`;
    }
    return { html, finalUrl: parsed.toString(), status: res.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal terhubung ke dev server lokal";
    throw validationError(`Live Preview gagal memuat ${parsed.toString()}: ${msg}`);
  } finally {
    clearTimeout(timer);
  }
}
