import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { FetchImpl } from "../router-client.js";
import { applySmartEdit } from "./edit-matcher.js";
import { truncateAndPersistOutput } from "./output-truncator.js";
import type {
  ColonyToolCall,
  ColonyToolDefinition,
  ColonyToolExecutionContext,
  ColonyToolExecutionResult,
  ColonyToolExecutor,
} from "./types.js";

/**
 * 10 Built-in Coding Tools untuk Colony Engine (100% MIT).
 * Nama tool mengikuti konvensi kanonik Colony agar 100% kompatibel dengan
 * SafetyPolicy (F03–F05), Plan Mode, Checkpoints, Auto-Verify, Hooks, dan Artifacts.
 */

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "release",
  ".next",
  ".nuxt",
  "target",
  ".turbo",
  ".cache",
  "__pycache__",
  ".venv",
]);

export interface BuiltinToolsOptions {
  toolOutputDir?: string;
  fetchImpl?: FetchImpl;
}

interface TodoItem {
  id?: string;
  content: string;
  status: "pending" | "in_progress" | "completed" | "cancelled";
  priority?: "low" | "medium" | "high";
}

function resolveTargetPath(cwd: string, rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return resolve(cwd);
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(cwd, trimmed);
}

function toPosixRel(cwd: string, absPath: string): string {
  const rel = relative(resolve(cwd), absPath).replace(/\\/g, "/");
  return rel || ".";
}

async function isBinaryFile(absPath: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(absPath, "r");
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buf, 0, 4096, 0);
    for (let i = 0; i < bytesRead; i += 1) {
      if (buf[i] === 0) return true;
    }
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function globToRegExp(glob: string): RegExp {
  const clean = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  let re = "^";
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i]!;
    if (ch === "*") {
      if (clean[i + 1] === "*") {
        if (clean[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 3;
        } else {
          re += ".*";
          i += 2;
        }
      } else {
        re += "[^/]*";
        i += 1;
      }
      continue;
    }
    if (ch === "?") {
      re += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "{") {
      const end = clean.indexOf("}", i + 1);
      if (end > i) {
        const parts = clean
          .slice(i + 1, end)
          .split(",")
          .map((p) => p.replace(/[.+^$()|[\]\\]/g, "\\$&"));
        re += `(?:${parts.join("|")})`;
        i = end + 1;
        continue;
      }
    }
    if (/[.+^$()|[\]\\]/.test(ch)) {
      re += `\\${ch}`;
    } else {
      re += ch;
    }
    i += 1;
  }
  re += "$";
  return new RegExp(re);
}

async function walkFiles(
  baseDir: string,
  maxFiles: number,
  signal: AbortSignal,
): Promise<Array<{ abs: string; rel: string; mtimeMs: number }>> {
  const out: Array<{ abs: string; rel: string; mtimeMs: number }> = [];
  const queue: string[] = [resolve(baseDir)];

  while (queue.length > 0 && out.length < maxFiles && !signal.aborted) {
    const dir = queue.shift()!;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (signal.aborted || out.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        queue.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        const abs = join(dir, entry.name);
        let mtimeMs = 0;
        try {
          mtimeMs = (await stat(abs)).mtimeMs;
        } catch {
          // abaikan
        }
        out.push({ abs, rel: toPosixRel(baseDir, abs), mtimeMs });
      }
    }
  }
  return out;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(?:p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function runCommandWithAbort(
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; signal: AbortSignal },
): Promise<{ ok: boolean; exitCode: number; stdout: string; stderr: string; aborted?: boolean; timedOut?: boolean; spawnErrCode?: string }> {
  return new Promise((resolveExec) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    const maxBuf = 1024 * 1024;
    let settled = false;
    let aborted = false;
    let timedOut = false;

    const killTree = () => {
      try {
        if (child.pid) {
          try {
            process.kill(-child.pid, "SIGTERM");
          } catch {
            child.kill("SIGTERM");
          }
          const pid = child.pid;
          setTimeout(() => {
            try {
              process.kill(-pid, "SIGKILL");
            } catch {
              try {
                child.kill("SIGKILL");
              } catch {
                // sudah berhenti
              }
            }
          }, 200).unref();
        } else {
          child.kill("SIGKILL");
        }
      } catch {
        // abaikan
      }
    };

    const finish = (exitCode: number, spawnErrCode?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      resolveExec({
        ok: exitCode === 0 && !aborted && !timedOut,
        exitCode,
        stdout,
        stderr,
        ...(aborted ? { aborted: true } : {}),
        ...(timedOut ? { timedOut: true } : {}),
        ...(spawnErrCode !== undefined ? { spawnErrCode } : {}),
      });
    };

    const onAbort = () => {
      aborted = true;
      killTree();
      setTimeout(() => finish(130), 250).unref();
    };

    if (options.signal.aborted) {
      onAbort();
      return;
    }
    options.signal.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
      stderr += `\nCommand timed out after ${String(options.timeoutMs)}ms`;
      setTimeout(() => finish(124), 250).unref();
    }, options.timeoutMs);

    child.stdout?.on("data", (buf: Buffer) => {
      if (stdout.length < maxBuf) stdout += buf.toString("utf8");
    });
    child.stderr?.on("data", (buf: Buffer) => {
      if (stderr.length < maxBuf) stderr += buf.toString("utf8");
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      stderr += `\n${err.message}`;
      finish(1, err.code);
    });
    child.on("close", (code, sig) => {
      const exitCode = typeof code === "number" ? code : sig ? 130 : 1;
      finish(exitCode);
    });
  });
}

const TOOL_DEFINITIONS: ColonyToolDefinition[] = [
  {
    name: "Read",
    description:
      "Read a text file with line numbers. Use offset (1-based line) and limit (default 200) for large files.",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Relative or absolute path to file" },
        offset: { type: "number", description: "1-based starting line number" },
        limit: { type: "number", description: "Maximum number of lines to read (default 200)" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "LS",
    description: "List files and directories inside a folder (skips .git and node_modules).",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Folder path (defaults to workspace root)" },
        max_depth: { type: "number", description: "Directory traversal depth (default 2, max 5)" },
      },
    },
  },
  {
    name: "Glob",
    description: "Find files matching a glob pattern (e.g. '**/*.ts', 'src/**/*.{ts,tsx}'), sorted newest first.",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern" },
        path: { type: "string", description: "Optional base directory" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "Grep",
    description: "Search text or regex across files in the workspace (uses ripgrep when available).",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Regex or plain text search pattern" },
        path: { type: "string", description: "Optional file or directory to search" },
        glob: { type: "string", description: "Optional file glob filter (e.g. '*.ts')" },
        case_insensitive: { type: "boolean", description: "Case-insensitive search" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "Write",
    description: "Create a new file or overwrite an existing file with UTF-8 content.",
    readOnly: false,
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Target file path" },
        content: { type: "string", description: "Complete file content" },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "Edit",
    description:
      "Replace a specific block of text in an existing file. Must match uniquely unless replace_all is true.",
    readOnly: false,
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Target file path" },
        old_string: { type: "string", description: "Existing text to replace" },
        new_string: { type: "string", description: "Replacement text" },
        replace_all: { type: "boolean", description: "Replace all occurrences" },
      },
      required: ["file_path", "old_string", "new_string"],
    },
  },
  {
    name: "MultiEdit",
    description: "Atomically apply multiple sequential edits to a single file (all succeed or none written).",
    readOnly: false,
    input_schema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "Target file path" },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              old_string: { type: "string" },
              new_string: { type: "string" },
              replace_all: { type: "boolean" },
            },
            required: ["old_string", "new_string"],
          },
        },
      },
      required: ["file_path", "edits"],
    },
  },
  {
    name: "Bash",
    description:
      "Execute a shell command in the workspace directory with timeout and automatic output truncation.",
    readOnly: false,
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to run" },
        timeout_ms: { type: "number", description: "Timeout in ms (default 60000, max 300000)" },
        workdir: { type: "string", description: "Optional working directory" },
      },
      required: ["command"],
    },
  },
  {
    name: "WebFetch",
    description: "Fetch an HTTP/HTTPS URL and extract readable plain text.",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "HTTP or HTTPS URL" },
        max_chars: { type: "number", description: "Maximum characters to return (default 12000)" },
      },
      required: ["url"],
    },
  },
  {
    name: "TodoWrite",
    description: "Record or update the structured task checklist for the current session.",
    readOnly: true,
    input_schema: {
      type: "object",
      properties: {
        todos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              content: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed", "cancelled"] },
              priority: { type: "string", enum: ["low", "medium", "high"] },
            },
            required: ["content", "status"],
          },
        },
      },
      required: ["todos"],
    },
  },
];

const READONLY_SET = new Set(TOOL_DEFINITIONS.filter((t) => t.readOnly).map((t) => t.name));

export function createBuiltinToolsExecutor(options: BuiltinToolsOptions = {}): ColonyToolExecutor {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const todosBySession = new Map<string, TodoItem[]>();

  async function execRead(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawPath = typeof input["file_path"] === "string" ? input["file_path"] : "";
    if (!rawPath.trim()) return { content: "file_path wajib diisi.", isError: true };
    const abs = resolveTargetPath(ctx.cwd, rawPath);
    if (!existsSync(abs)) return { content: `File tidak ditemukan: ${rawPath}`, isError: true };
    const st = await stat(abs);
    if (st.isDirectory()) {
      return { content: `${rawPath} adalah direktori. Gunakan tool LS.`, isError: true };
    }
    if (await isBinaryFile(abs)) {
      return {
        content: `File biner tidak dapat dibaca sebagai teks: ${rawPath} (${String(st.size)} bytes).`,
        isError: true,
      };
    }
    const raw = await readFile(abs, "utf8");
    const lines = raw.split(/\r?\n/);
    const offset =
      typeof input["offset"] === "number" && Number.isFinite(input["offset"])
        ? Math.max(1, Math.floor(input["offset"]))
        : 1;
    const limit =
      typeof input["limit"] === "number" && Number.isFinite(input["limit"])
        ? Math.max(1, Math.min(1000, Math.floor(input["limit"])))
        : 200;
    const startIdx = Math.min(lines.length, offset - 1);
    const endIdx = Math.min(lines.length, startIdx + limit);
    const numbered = lines
      .slice(startIdx, endIdx)
      .map((line, i) => `${String(startIdx + i + 1).padStart(4, " ")} | ${line}`)
      .join("\n");
    const footer =
      endIdx < lines.length
        ? `\n\n[Menampilkan baris ${String(offset)}–${String(endIdx)} dari total ${String(lines.length)} baris. Gunakan offset=${String(endIdx + 1)} untuk melanjutkan.]`
        : `\n\n[Total ${String(lines.length)} baris]`;
    return { content: `${numbered}${footer}` };
  }

  async function execLs(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawPath = typeof input["path"] === "string" ? input["path"] : "";
    const abs = resolveTargetPath(ctx.cwd, rawPath);
    if (!existsSync(abs)) return { content: `Folder tidak ditemukan: ${rawPath || "."}`, isError: true };
    const maxDepth =
      typeof input["max_depth"] === "number"
        ? Math.max(1, Math.min(5, Math.floor(input["max_depth"])))
        : 2;
    const lines: string[] = [];

    const visit = async (dir: string, depth: number, indent: string): Promise<void> => {
      if (depth > maxDepth || lines.length >= 400 || ctx.signal.aborted) return;
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      for (const entry of entries) {
        if (lines.length >= 400 || ctx.signal.aborted) break;
        if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
        if (entry.isDirectory()) {
          lines.push(`${indent}${entry.name}/`);
          if (depth < maxDepth) {
            await visit(join(dir, entry.name), depth + 1, `${indent}  `);
          }
        } else {
          lines.push(`${indent}${entry.name}`);
        }
      }
    };

    await visit(abs, 1, "");
    return { content: lines.length > 0 ? lines.join("\n") : "(direktori kosong)" };
  }

  async function execGlob(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const pattern = typeof input["pattern"] === "string" ? input["pattern"].trim() : "";
    if (!pattern) return { content: "pattern wajib diisi.", isError: true };
    const baseDir =
      typeof input["path"] === "string" && input["path"].trim()
        ? resolveTargetPath(ctx.cwd, input["path"])
        : resolve(ctx.cwd);
    if (!existsSync(baseDir)) return { content: `Folder tidak ditemukan: ${baseDir}`, isError: true };
    const regex = globToRegExp(pattern);
    const files = await walkFiles(baseDir, 5000, ctx.signal);
    const matched = files
      .filter((f) => regex.test(f.rel) || regex.test(f.rel.split("/").pop() ?? ""))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 200);
    if (matched.length === 0) return { content: `Tidak ada file yang cocok dengan pola "${pattern}".` };
    return { content: matched.map((m) => m.rel).join("\n") };
  }

  async function execGrep(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const pattern = typeof input["pattern"] === "string" ? input["pattern"] : "";
    if (!pattern.trim()) return { content: "pattern wajib diisi.", isError: true };
    const searchPath =
      typeof input["path"] === "string" && input["path"].trim()
        ? resolveTargetPath(ctx.cwd, input["path"])
        : resolve(ctx.cwd);
    const globFilter = typeof input["glob"] === "string" ? input["glob"].trim() : "";
    const ignoreCase = Boolean(input["case_insensitive"]);

    // 1. Coba ripgrep (rg) dulu untuk kecepatan maksimal ala OpenCode
    const rgArgs = ["--no-heading", "--line-number", "--color=never", "--max-count=50"];
    if (ignoreCase) rgArgs.push("-i");
    if (globFilter) rgArgs.push("-g", globFilter);
    for (const ignored of IGNORED_DIRS) {
      rgArgs.push("-g", `!${ignored}/**`);
    }
    rgArgs.push("--", pattern, searchPath);

    const rgRes = await runCommandWithAbort("rg", rgArgs, {
      cwd: ctx.cwd,
      timeoutMs: 15_000,
      signal: ctx.signal,
    });
    if (rgRes.spawnErrCode !== "ENOENT") {
      if (rgRes.exitCode === 1 && !rgRes.stdout.trim()) {
        return { content: `Tidak ada kecocokan untuk "${pattern}".` };
      }
      if (rgRes.ok || rgRes.stdout.trim()) {
        const cleaned = rgRes.stdout
          .split("\n")
          .map((line) => (line.startsWith(`${resolve(ctx.cwd)}/`) ? line.slice(resolve(ctx.cwd).length + 1) : line))
          .join("\n")
          .trim();
        const trunc = await truncateAndPersistOutput(cleaned || `Tidak ada kecocokan untuk "${pattern}".`, {
          ...(options.toolOutputDir !== undefined ? { toolOutputDir: options.toolOutputDir } : {}),
          prefix: "grep",
          maxLines: 120,
          maxChars: 12_000,
        });
        return { content: trunc.text };
      }
    }

    // 2. Fallback murni Node.js bila rg tidak terpasang
    let re: RegExp;
    try {
      re = new RegExp(pattern, ignoreCase ? "i" : "");
    } catch {
      re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ignoreCase ? "i" : "");
    }
    const globRe = globFilter ? globToRegExp(globFilter) : null;
    const files = await walkFiles(searchPath, 2000, ctx.signal);
    const hits: string[] = [];
    for (const file of files) {
      if (ctx.signal.aborted || hits.length >= 200) break;
      if (globRe && !globRe.test(file.rel) && !globRe.test(file.rel.split("/").pop() ?? "")) continue;
      try {
        const st = await stat(file.abs);
        if (st.size > 512 * 1024) continue;
        if (await isBinaryFile(file.abs)) continue;
        const lines = (await readFile(file.abs, "utf8")).split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          if (re.test(lines[i]!)) {
            hits.push(`${toPosixRel(ctx.cwd, file.abs)}:${String(i + 1)}:${lines[i]!}`);
            if (hits.length >= 200) break;
          }
        }
      } catch {
        // abaikan file tak terbaca
      }
    }
    if (hits.length === 0) return { content: `Tidak ada kecocokan untuk "${pattern}".` };
    const trunc = await truncateAndPersistOutput(hits.join("\n"), {
      ...(options.toolOutputDir !== undefined ? { toolOutputDir: options.toolOutputDir } : {}),
      prefix: "grep",
      maxLines: 120,
      maxChars: 12_000,
    });
    return { content: trunc.text };
  }

  async function execWrite(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawPath = typeof input["file_path"] === "string" ? input["file_path"] : "";
    const content = typeof input["content"] === "string" ? input["content"] : "";
    if (!rawPath.trim()) return { content: "file_path wajib diisi.", isError: true };
    const abs = resolveTargetPath(ctx.cwd, rawPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
    const lineCount = content.split(/\r?\n/).length;
    return {
      content: `Berhasil menulis ${toPosixRel(ctx.cwd, abs)} (${String(Buffer.byteLength(content, "utf8"))} bytes, ${String(lineCount)} baris).`,
    };
  }

  async function execEdit(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawPath = typeof input["file_path"] === "string" ? input["file_path"] : "";
    const oldStr = typeof input["old_string"] === "string" ? input["old_string"] : "";
    const newStr = typeof input["new_string"] === "string" ? input["new_string"] : "";
    const replaceAll = Boolean(input["replace_all"]);
    if (!rawPath.trim()) return { content: "file_path wajib diisi.", isError: true };
    const abs = resolveTargetPath(ctx.cwd, rawPath);
    if (!existsSync(abs)) return { content: `File tidak ditemukan: ${rawPath}`, isError: true };
    const original = await readFile(abs, "utf8");
    const res = applySmartEdit(original, oldStr, newStr, replaceAll);
    if (!res.ok) return { content: res.error, isError: true };
    await writeFile(abs, res.content, "utf8");
    return {
      content: `Berhasil mengedit ${toPosixRel(ctx.cwd, abs)} (${String(res.replacements)} penggantian, strategi=${res.strategy}).`,
    };
  }

  async function execMultiEdit(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawPath = typeof input["file_path"] === "string" ? input["file_path"] : "";
    const edits = Array.isArray(input["edits"]) ? input["edits"] : [];
    if (!rawPath.trim()) return { content: "file_path wajib diisi.", isError: true };
    if (edits.length === 0) return { content: "Daftar edits tidak boleh kosong.", isError: true };
    const abs = resolveTargetPath(ctx.cwd, rawPath);
    if (!existsSync(abs)) return { content: `File tidak ditemukan: ${rawPath}`, isError: true };

    // Terapkan semua edit di memori terlebih dahulu -> 100% atomik!
    let working = await readFile(abs, "utf8");
    let totalReplacements = 0;
    for (let i = 0; i < edits.length; i += 1) {
      const item = edits[i] as Record<string, unknown>;
      const oldStr = typeof item?.["old_string"] === "string" ? item["old_string"] : "";
      const newStr = typeof item?.["new_string"] === "string" ? item["new_string"] : "";
      const replaceAll = Boolean(item?.["replace_all"]);
      const res = applySmartEdit(working, oldStr, newStr, replaceAll);
      if (!res.ok) {
        return {
          content: `MultiEdit dibatalkan (atomik, file tidak berubah) — edit #${String(i + 1)} gagal: ${res.error}`,
          isError: true,
        };
      }
      working = res.content;
      totalReplacements += res.replacements;
    }

    await writeFile(abs, working, "utf8");
    return {
      content: `Berhasil menerapkan ${String(edits.length)} edit (${String(totalReplacements)} penggantian) pada ${toPosixRel(ctx.cwd, abs)}.`,
    };
  }

  async function execBash(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const command = typeof input["command"] === "string" ? input["command"].trim() : "";
    if (!command) return { content: "command wajib diisi.", isError: true };
    const timeoutMs =
      typeof input["timeout_ms"] === "number" && Number.isFinite(input["timeout_ms"])
        ? Math.max(1_000, Math.min(300_000, Math.floor(input["timeout_ms"])))
        : 60_000;
    const workdir =
      typeof input["workdir"] === "string" && input["workdir"].trim()
        ? resolveTargetPath(ctx.cwd, input["workdir"])
        : resolve(ctx.cwd);
    if (!existsSync(workdir)) {
      return { content: `Direktori kerja tidak ditemukan: ${workdir}`, isError: true };
    }

    const res = await runCommandWithAbort("/bin/sh", ["-lc", command], {
      cwd: workdir,
      timeoutMs,
      signal: ctx.signal,
    });
    const combined = [
      res.stdout.trim(),
      res.stderr.trim() ? `[stderr]\n${res.stderr.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const truncated = await truncateAndPersistOutput(
      combined || `(command exited with code ${String(res.exitCode)}, no output)`,
      {
        ...(options.toolOutputDir !== undefined ? { toolOutputDir: options.toolOutputDir } : {}),
        prefix: "bash",
        maxLines: 120,
        maxChars: 12_000,
      },
    );

    if (res.aborted) {
      return { content: `Perintah dibatalkan oleh pengguna.\n${truncated.text}`, isError: true };
    }
    if (!res.ok) {
      return {
        content: `Exit code ${String(res.exitCode)}\n${truncated.text}`,
        isError: true,
      };
    }
    return { content: truncated.text };
  }

  async function execWebFetch(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> {
    const rawUrl = typeof input["url"] === "string" ? input["url"].trim() : "";
    if (!rawUrl) return { content: "url wajib diisi.", isError: true };
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { content: `URL tidak valid: ${rawUrl}`, isError: true };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { content: `Skema URL ditolak (${parsed.protocol}). Hanya http/https diizinkan.`, isError: true };
    }
    if (parsed.hostname === "169.254.169.254") {
      return { content: "Akses ke metadata endpoint diblokir.", isError: true };
    }
    const maxChars =
      typeof input["max_chars"] === "number" && Number.isFinite(input["max_chars"])
        ? Math.max(500, Math.min(30_000, Math.floor(input["max_chars"])))
        : 12_000;

    const timeoutSignal = AbortSignal.timeout(15_000);
    const combinedSignal = AbortSignal.any([ctx.signal, timeoutSignal]);
    try {
      const response = await fetchImpl(parsed.toString(), {
        method: "GET",
        headers: { "user-agent": "Colony/1.0" },
        signal: combinedSignal,
      });
      if (!response.ok) {
        return { content: `WebFetch gagal: HTTP ${String(response.status)}`, isError: true };
      }
      const ct = (response.headers.get("content-type") ?? "").toLowerCase();
      const raw = await response.text();
      const text = ct.includes("html") ? stripHtmlToText(raw) : raw.trim();
      const clipped = text.length > maxChars ? `${text.slice(0, maxChars)}\n\n[... terpotong]` : text;
      return { content: clipped || "(konten kosong)" };
    } catch (err) {
      return {
        content: `WebFetch gagal: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      };
    }
  }

  function execTodoWrite(
    input: Record<string, unknown>,
    ctx: ColonyToolExecutionContext,
  ): ColonyToolExecutionResult {
    const rawTodos = Array.isArray(input["todos"]) ? input["todos"] : [];
    const items: TodoItem[] = rawTodos
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
      .map((t, idx): TodoItem => {
        const status: TodoItem["status"] =
          t["status"] === "in_progress" ||
          t["status"] === "completed" ||
          t["status"] === "cancelled"
            ? t["status"]
            : "pending";
        const priority: TodoItem["priority"] =
          t["priority"] === "low" || t["priority"] === "medium" || t["priority"] === "high"
            ? t["priority"]
            : undefined;
        return {
          id: typeof t["id"] === "string" && t["id"].trim() ? t["id"].trim() : `todo-${String(idx + 1)}`,
          content: typeof t["content"] === "string" ? t["content"].trim() : "",
          status,
          ...(priority !== undefined ? { priority } : {}),
        };
      })
      .filter((t) => t.content !== "");
    todosBySession.set(ctx.sessionId, items);
    const done = items.filter((t) => t.status === "completed").length;
    const summary = items
      .map((t) => {
        const box =
          t.status === "completed"
            ? "[x]"
            : t.status === "in_progress"
              ? "[~]"
              : t.status === "cancelled"
                ? "[-]"
                : "[ ]";
        return `${box} ${t.content}`;
      })
      .join("\n");
    return { content: `Checklist diperbarui (${String(done)}/${String(items.length)} selesai):\n${summary}` };
  }

  return {
    definitions: () => TOOL_DEFINITIONS,
    isReadOnly: (toolName) => READONLY_SET.has(toolName),
    async execute(call: ColonyToolCall, ctx: ColonyToolExecutionContext): Promise<ColonyToolExecutionResult> {
      switch (call.name) {
        case "Read":
          return execRead(call.input, ctx);
        case "LS":
          return execLs(call.input, ctx);
        case "Glob":
          return execGlob(call.input, ctx);
        case "Grep":
          return execGrep(call.input, ctx);
        case "Write":
          return execWrite(call.input, ctx);
        case "Edit":
          return execEdit(call.input, ctx);
        case "MultiEdit":
          return execMultiEdit(call.input, ctx);
        case "Bash":
          return execBash(call.input, ctx);
        case "WebFetch":
          return execWebFetch(call.input, ctx);
        case "TodoWrite":
          return execTodoWrite(call.input, ctx);
        default:
          return { content: `Tool tidak dikenal: ${call.name}`, isError: true };
      }
    },
  };
}
