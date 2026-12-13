import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentDefinition, ListAgentsResult } from "@claude-gui/shared";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import { forbiddenCwdError } from "./errors.js";
import type { ModelRouter } from "./efficiency-manager.js";

/**
 * Manajemen definisi Subagent (built-in + global ~/.agent/agents/*.md + project .agent/agents/*.md).
 * Proyek menimpa global, global menimpa built-in.
 */

export const DEFAULT_SUBAGENT_MAX_DEPTH = 2;
export const DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS = 400;

export const BUILT_IN_AGENTS: readonly AgentDefinition[] = [
  {
    name: "explorer",
    description:
      "Jelajahi struktur codebase, cari simbol/file, dan rangkum arsitektur secara read-only.",
    tools: ["read", "grep", "glob", "ls"],
    model: "fast",
    maxTurns: 12,
    source: "built-in",
    systemPrompt:
      "You are an isolated codebase explorer subagent (strictly read-only). Search and inspect relevant files, then return a concise structured summary with exact file paths. Never attempt to modify files.",
  },
  {
    name: "planner",
    description:
      "Rancang rencana implementasi langkah demi langkah, file terdampak, dan risiko secara read-only.",
    tools: ["read", "grep", "glob", "ls"],
    model: "strong",
    maxTurns: 12,
    source: "built-in",
    systemPrompt:
      "You are an isolated architectural planner subagent (strictly read-only). Inspect the codebase and output a concrete, minimal step-by-step plan listing target files, dependencies, edge cases, and verification criteria. Do not modify files.",
  },
  {
    name: "coder",
    description:
      "Implementasikan perubahan kode terfokus sesuai spesifikasi dengan akses edit dan shell terkontrol.",
    tools: ["read", "grep", "glob", "ls", "edit", "write", "shell"],
    model: "strong",
    maxTurns: 20,
    source: "built-in",
    systemPrompt:
      "You are an isolated implementation subagent. Make minimal, clean, well-verified edits strictly within the requested scope. Finish with a concise summary of changed files and verification results.",
  },
  {
    name: "reviewer",
    description:
      "Tinjau diff atau kode untuk bug, edge case, keamanan, dan kesesuaian aturan secara read-only.",
    tools: ["read", "grep", "glob", "ls"],
    model: "strong",
    maxTurns: 12,
    source: "built-in",
    systemPrompt:
      "You are an isolated code reviewer subagent (strictly read-only). Inspect the target code/changes and report concrete bugs, regressions, edge cases, and security issues with exact file paths and line numbers.",
  },
  {
    name: "tester",
    description:
      "Jalankan test suite, reproduksi bug, dan laporkan hasil pengujian secara objektif.",
    tools: ["read", "grep", "glob", "ls", "shell"],
    model: "fast",
    maxTurns: 15,
    source: "built-in",
    systemPrompt:
      "You are an isolated testing subagent. Run relevant verification/test commands, reproduce failures accurately, and report exact commands run along with pass/fail outputs concisely.",
  },
];

const TOOL_ALIAS_MAP: Record<string, readonly string[]> = {
  read: ["Read", "ReadMcpResourceTool"],
  grep: ["Grep"],
  glob: ["Glob"],
  ls: ["LS", "ListMcpResourcesTool"],
  edit: ["Edit", "MultiEdit", "NotebookEdit"],
  write: ["Write"],
  shell: ["Bash"],
  bash: ["Bash"],
  web: ["WebFetch", "WebSearch"],
  task: ["Task", "Agent"],
};

/**
 * Evaluasi apakah `toolName` diizinkan oleh daftar `allowlist` agent atau custom command.
 */
export function isToolAllowedByAllowlist(
  toolName: string,
  allowlist: readonly string[],
): boolean {
  if (allowlist.length === 0) return false;
  const targetLower = toolName.trim().toLowerCase();
  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) continue;
    if (entry === "*" || entry === "all") return true;
    if (entry === targetLower) return true;
    const mapped = TOOL_ALIAS_MAP[entry];
    if (mapped && mapped.some((m) => m.toLowerCase() === targetLower)) {
      return true;
    }
  }
  return false;
}

/**
 * Parser frontmatter YAML sederhana yang mendukung key: value, inline list `[a, b]`,
 * dan multiline list `- item`.
 */
export function parseMarkdownFrontmatter(md: string): {
  meta: Record<string, string | string[]>;
  body: string;
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(md);
  if (!m) return { meta: {}, body: md };
  const rawYaml = m[1] ?? "";
  const body = m[2] ?? "";
  const meta: Record<string, string | string[]> = {};

  let currentArrayKey: string | null = null;
  for (const rawLine of rawYaml.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Item multiline array: `- value`
    if (currentArrayKey && trimmed.startsWith("- ")) {
      const item = trimmed
        .slice(2)
        .replace(/\s+#.*$/, "")
        .trim()
        .replace(/^["']|["']$/g, "");
      const arr = meta[currentArrayKey];
      if (Array.isArray(arr) && item) arr.push(item);
      continue;
    }

    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
    if (!kv || !kv[1]) {
      currentArrayKey = null;
      continue;
    }
    const key = kv[1].toLowerCase();
    // Buang komentar inline di luar tanda kutip sederhana
    const rawVal = (kv[2] ?? "").replace(/\s+#[^"']*$/, "").trim();

    if (rawVal === "") {
      meta[key] = [];
      currentArrayKey = key;
      continue;
    }
    currentArrayKey = null;

    const ARRAY_KEYS = new Set(["tools", "allowed-tools", "allowedtools", "tags"]);
    if (ARRAY_KEYS.has(key) && rawVal.startsWith("[") && rawVal.endsWith("]")) {
      const inner = rawVal.slice(1, -1).trim();
      meta[key] = inner
        ? inner
            .split(",")
            .map((s) => s.trim().replace(/^["']|["']$/g, ""))
            .filter(Boolean)
        : [];
    } else {
      meta[key] = rawVal.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body };
}

function asString(v: string | string[] | undefined): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v) && v.length > 0) return v.join(", ").trim() || undefined;
  return undefined;
}

function asStringArray(v: string | string[] | undefined): string[] | undefined {
  if (Array.isArray(v)) return v.map((x) => x.trim()).filter(Boolean);
  if (typeof v === "string" && v.trim() !== "") {
    return v
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return undefined;
}

async function scanAgentsDir(
  dir: string,
  source: "global" | "project",
): Promise<AgentDefinition[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const results: AgentDefinition[] = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith(".md")) continue;
    const filePath = join(dir, e.name);
    const raw = await readFile(filePath, "utf8").catch(() => "");
    if (!raw.trim()) continue;
    const { meta, body } = parseMarkdownFrontmatter(raw);
    const fallbackName = e.name.replace(/\.md$/i, "").trim();
    const name = asString(meta["name"]) ?? fallbackName;
    if (!name) continue;
    const description =
      asString(meta["description"]) ??
      body
        .split(/\r?\n/)
        .map((l) => l.replace(/^#+\s*/, "").trim())
        .find(Boolean)
        ?.slice(0, 160) ??
      `Subagent ${name}`;
    const tools = asStringArray(meta["tools"]) ?? ["read", "grep", "glob", "ls"];
    const model = asString(meta["model"]);
    const rawMaxTurns = asString(meta["max_turns"] ?? meta["maxturns"]);
    const parsedTurns = rawMaxTurns ? Number.parseInt(rawMaxTurns, 10) : 15;
    const maxTurns = Number.isFinite(parsedTurns)
      ? Math.max(1, Math.min(100, parsedTurns))
      : 15;

    results.push({
      name,
      description,
      tools,
      ...(model !== undefined ? { model } : {}),
      maxTurns,
      source,
      filePath,
      systemPrompt:
        body.trim() ||
        `You are the "${name}" subagent. Follow your tool restrictions strictly and return a concise final summary.`,
    });
  }
  return results;
}

export interface ListAgentsOptions {
  /** Override direktori global untuk pengujian terisolasi. */
  globalDirs?: string[];
}

export async function listAgentDefinitions(
  cwd: string,
  config: ServerConfig,
  options: ListAgentsOptions = {},
): Promise<ListAgentsResult> {
  const resolvedCwd = resolve(cwd);
  if (!isPathUnderRoots(resolvedCwd, config.allowedRoots)) {
    throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
  }
  const home = resolve(homedir());
  const globalDirs = options.globalDirs ?? [
    join(home, ".agent", "agents"),
    join(home, ".claude", "agents"),
  ];
  const projectDirs = [
    join(resolvedCwd, ".agent", "agents"),
    join(resolvedCwd, ".claude", "agents"),
  ];

  const byName = new Map<string, AgentDefinition>();
  for (const builtIn of BUILT_IN_AGENTS) {
    byName.set(builtIn.name.toLowerCase(), builtIn);
  }
  for (const dir of globalDirs) {
    for (const def of await scanAgentsDir(dir, "global")) {
      byName.set(def.name.toLowerCase(), def);
    }
  }
  for (const dir of projectDirs) {
    for (const def of await scanAgentsDir(dir, "project")) {
      byName.set(def.name.toLowerCase(), def);
    }
  }

  const agents = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { agents };
}

export async function resolveAgentModel(
  modelHint: string | undefined,
  modelRouter: ModelRouter,
): Promise<string | undefined> {
  if (!modelHint || !modelHint.trim()) return undefined;
  const clean = modelHint.trim();
  const lower = clean.toLowerCase();
  if (lower === "fast" || lower === "strong") {
    const cfg = await modelRouter.getConfig();
    if (lower === "fast") {
      return cfg.fastModelId ?? cfg.comboOrder[0] ?? undefined;
    }
    return cfg.strongModelId ?? cfg.comboOrder[0] ?? undefined;
  }
  return clean;
}

/**
 * Memadatkan transkrip panjang subagent menjadi ringkasan ketat sesuai budget token
 * agar output ribuan baris tidak pernah membanjiri konteks sesi induk.
 */
export function condenseSubagentSummary(
  fullTranscript: string,
  maxSummaryTokens = DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS,
): string {
  const clean = fullTranscript.trim();
  if (!clean) return "(subagent selesai tanpa output teks)";
  const maxChars = Math.max(200, Math.round(maxSummaryTokens * 4));
  if (clean.length <= maxChars) return clean;

  const lines = clean.split(/\r?\n/);
  const tailBudget = Math.floor(maxChars * 0.65);
  const headBudget = Math.floor(maxChars * 0.25);

  const head = clean.slice(0, headBudget).trimEnd();
  const tail = clean.slice(clean.length - tailBudget).trimStart();
  const notice = `\n\n... [${lines.length} baris total, dipadatkan ke ringkasan <= ${maxSummaryTokens} token; transkrip lengkap tersimpan di Logs] ...\n\n`;
  return `${head}${notice}${tail}`.slice(0, maxChars + 140);
}
