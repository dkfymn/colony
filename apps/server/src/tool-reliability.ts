import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { LoopAlert } from "@claude-gui/shared";

/* ------------------------------------------------------------------ */
/* F07b: Tool-Call Reliability Layer (JSON repair, schema, fallback)   */
/* ------------------------------------------------------------------ */

export interface ToolValidationResult {
  ok: boolean;
  repaired: boolean;
  input: Record<string, unknown>;
  error?: string;
  repairHint?: string;
}

/**
 * Perbaiki string JSON rusak yang umum dihasilkan model gratis:
 * - pagar markdown ```json ... ```
 * - trailing comma sebelum } atau ]
 * - single quotes pada key/string sederhana
 * - newline mentah di dalam string
 */
export function repairJsonString(raw: string): Record<string, unknown> | null {
  let candidate = raw.trim();
  if (!candidate) return null;

  // Buang pagar markdown bila ada
  const fence = /^```(?:json|tool_call)?\s*\n?([\s\S]*?)\n?```$/i.exec(candidate);
  if (fence && fence[1]) candidate = fence[1].trim();

  // Coba parse langsung dulu
  try {
    const direct = JSON.parse(candidate) as unknown;
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // lanjut perbaikan
  }

  // Ambil blok objek terluar { ... }
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidate = candidate.slice(firstBrace, lastBrace + 1);
  }

  // Perbaiki trailing comma & unquoted keys sederhana & single-quoted JSON
  let fixed = candidate
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/([{,]\s*)'([^']+?)'\s*:/g, '$1"$2":')
    .replace(/:\s*'([^'\\]*?)'(\s*[,}])/g, ': "$1"$2')
    .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');

  try {
    const parsed = JSON.parse(fixed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Coba escape newline mentah di dalam nilai string
    fixed = fixed.replace(/\r?\n/g, "\\n");
    try {
      const parsed2 = JSON.parse(fixed) as unknown;
      if (parsed2 && typeof parsed2 === "object" && !Array.isArray(parsed2)) {
        return parsed2 as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

const TOOL_FIELD_ALIASES: Record<string, Record<string, string>> = {
  Read: { path: "file_path", filepath: "file_path", file: "file_path", filename: "file_path" },
  Write: { path: "file_path", filepath: "file_path", file: "file_path", text: "content", data: "content" },
  Edit: {
    path: "file_path",
    filepath: "file_path",
    file: "file_path",
    old_str: "old_string",
    oldText: "old_string",
    search: "old_string",
    new_str: "new_string",
    newText: "new_string",
    replace: "new_string",
  },
  Bash: { cmd: "command", script: "command", shell_command: "command" },
  Grep: { query: "pattern", regex: "pattern", search: "pattern" },
  Glob: { glob: "pattern" },
};

const REQUIRED_FIELDS: Record<string, string[]> = {
  Read: ["file_path"],
  Write: ["file_path", "content"],
  Edit: ["file_path", "old_string", "new_string"],
  Bash: ["command"],
  Glob: ["pattern"],
  Grep: ["pattern"],
};

export function validateAndRepairToolCall(
  toolName: string,
  rawInput: unknown,
): ToolValidationResult {
  let repaired = false;
  let obj: Record<string, unknown> | null = null;

  if (typeof rawInput === "string") {
    obj = repairJsonString(rawInput);
    if (obj) repaired = true;
  } else if (rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)) {
    obj = { ...(rawInput as Record<string, unknown>) };
    // Beberapa model membungkus argumen JSON string di key `arguments` / `raw` / `input`
    for (const wrapKey of ["arguments", "raw", "json"]) {
      if (typeof obj[wrapKey] === "string" && Object.keys(obj).length === 1) {
        const unwrapped = repairJsonString(obj[wrapKey] as string);
        if (unwrapped) {
          obj = unwrapped;
          repaired = true;
          break;
        }
      }
    }
  }

  if (!obj) {
    return {
      ok: false,
      repaired: false,
      input: {},
      error: `Input tool ${toolName} bukan objek JSON yang valid.`,
      repairHint: `Kirim objek JSON valid untuk tool ${toolName} dengan field wajib: ${(REQUIRED_FIELDS[toolName] ?? []).join(", ") || "(sesuai skema)"}.`,
    };
  }

  // Normalisasi alias field yang sering salah ketik oleh model kecil
  const aliases = TOOL_FIELD_ALIASES[toolName];
  if (aliases) {
    for (const [wrongKey, rightKey] of Object.entries(aliases)) {
      if (obj[rightKey] === undefined && obj[wrongKey] !== undefined) {
        obj[rightKey] = obj[wrongKey];
        delete obj[wrongKey];
        repaired = true;
      }
    }
  }

  // Cek field wajib
  const required = REQUIRED_FIELDS[toolName] ?? [];
  const missing = required.filter((field) => {
    const val = obj![field];
    if (val === undefined || val === null) return true;
    if (typeof val === "string" && field !== "new_string" && val.trim() === "") return true;
    return false;
  });

  if (missing.length > 0) {
    return {
      ok: false,
      repaired,
      input: obj,
      error: `Tool ${toolName} kekurangan field wajib: ${missing.join(", ")}.`,
      repairHint: `Ulangi panggilan tool ${toolName} dengan menyertakan field wajib: ${missing.join(", ")}.`,
    };
  }

  return { ok: true, repaired, input: obj };
}

export interface ParsedTextToolCall {
  name: string;
  input: Record<string, unknown>;
  repaired: boolean;
}

/**
 * Fallback protokol berbasis teks untuk model gratis tanpa native tool calling:
 * mendeteksi blok `<tool_call>{...}</tool_call>` atau ```tool_call ... ```.
 */
export function parseTextToolCalls(text: string): ParsedTextToolCall[] {
  const results: ParsedTextToolCall[] = [];
  const patterns = [
    /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi,
    /```tool_call\s*\n([\s\S]*?)\n```/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const body = m[1]?.trim();
      if (!body) continue;
      const parsed = repairJsonString(body);
      if (!parsed || typeof parsed["name"] !== "string") continue;
      const name = parsed["name"].trim();
      const rawArgs = parsed["input"] ?? parsed["arguments"] ?? parsed["params"] ?? {};
      const validated = validateAndRepairToolCall(name, rawArgs);
      if (validated.ok) {
        results.push({ name, input: validated.input, repaired: validated.repaired });
      }
    }
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* F09: Lean Context Helpers (output truncation, repo map, tokens)     */
/* ------------------------------------------------------------------ */

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function truncateToolOutput(
  text: string,
  maxLines = 80,
  maxChars = 8000,
): { text: string; truncated: boolean; omittedLines: number } {
  const lines = text.split("\n");
  if (lines.length <= maxLines && text.length <= maxChars) {
    return { text, truncated: false, omittedLines: 0 };
  }

  if (lines.length > maxLines) {
    const headCount = Math.max(10, Math.floor(maxLines * 0.6));
    const tailCount = Math.max(5, maxLines - headCount);
    const omitted = lines.length - headCount - tailCount;
    const joined = [
      ...lines.slice(0, headCount),
      `\n... [${omitted} lines omitted to save context] ...\n`,
      ...lines.slice(lines.length - tailCount),
    ].join("\n");
    if (joined.length <= maxChars) {
      return { text: joined, truncated: true, omittedLines: omitted };
    }
    const half = Math.floor(maxChars * 0.45);
    return {
      text: `${joined.slice(0, half)}\n... [truncated ${joined.length - maxChars} chars to save context] ...\n${joined.slice(joined.length - half)}`,
      truncated: true,
      omittedLines: omitted,
    };
  }

  const half = Math.floor(maxChars * 0.45);
  return {
    text: `${text.slice(0, half)}\n... [truncated ${text.length - maxChars} chars to save context] ...\n${text.slice(text.length - half)}`,
    truncated: true,
    omittedLines: 0,
  };
}

const REPO_MAP_IGNORE = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".turbo",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  "release",
  ".cache",
]);

export async function buildCompactRepoMap(cwd: string, maxEntries = 50): Promise<string> {
  const out: string[] = [];
  const walk = async (dir: string, relPrefix: string, depth: number): Promise<void> => {
    if (depth > 2 || out.length >= maxEntries) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (out.length >= maxEntries) break;
      if (REPO_MAP_IGNORE.has(item.name) || item.name.startsWith(".")) continue;
      const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
      if (item.isDirectory()) {
        out.push(`${rel}/`);
        await walk(join(dir, item.name), rel, depth + 1);
      } else {
        out.push(rel);
      }
    }
  };
  await walk(cwd, "", 0);
  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* F10: Loop Detection                                                 */
/* ------------------------------------------------------------------ */

const PROGRESS_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

export class LoopDetector {
  private readonly repeatCounts = new Map<string, number>();
  private readonly recentAttempts: string[] = [];
  private consecutiveNoProgressToolTurns = 0;
  private hadFileEditThisTurn = false;
  private hadToolCallThisTurn = false;

  recordToolUse(toolName: string, input: Record<string, unknown>): void {
    this.hadToolCallThisTurn = true;
    if (PROGRESS_TOOLS.has(toolName)) {
      this.hadFileEditThisTurn = true;
    }
    const target =
      typeof input["command"] === "string"
        ? input["command"].slice(0, 80)
        : typeof input["file_path"] === "string"
          ? input["file_path"]
          : "";
    this.recentAttempts.push(`${toolName}${target ? `(${target})` : ""}`);
    if (this.recentAttempts.length > 12) this.recentAttempts.shift();
  }

  recordToolResult(input: {
    toolName: string;
    toolInput: Record<string, unknown>;
    isError: boolean;
    resultText: string;
    maxRepeatErrors: number;
  }): LoopAlert | null {
    if (!input.isError) {
      // Sukses mereset streak error untuk tool ini
      for (const key of [...this.repeatCounts.keys()]) {
        if (key.startsWith(`${input.toolName}::`)) this.repeatCounts.delete(key);
      }
      return null;
    }

    const firstLine = input.resultText
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean)
      ?.slice(0, 120) ?? "error";
    const keyTarget =
      typeof input.toolInput["command"] === "string"
        ? input.toolInput["command"].trim().slice(0, 80)
        : typeof input.toolInput["file_path"] === "string"
          ? input.toolInput["file_path"].trim()
          : JSON.stringify(input.toolInput).slice(0, 80);

    const sig = `${input.toolName}::${keyTarget}::${firstLine}`;
    const count = (this.repeatCounts.get(sig) ?? 0) + 1;
    this.repeatCounts.set(sig, count);

    if (count >= input.maxRepeatErrors) {
      return {
        triggeredAt: new Date().toISOString(),
        reason: `Tool ${input.toolName} gagal dengan error yang sama ${count}× berturut-turut.`,
        toolName: input.toolName,
        repeatCount: count,
        summary: `Dicoba berulang: ${input.toolName}${keyTarget ? ` (${keyTarget})` : ""} → "${firstLine}". Riwayat terbaru: ${this.recentAttempts.slice(-5).join(" → ")}`,
      };
    }
    return null;
  }

  recordTurnFinished(maxNoProgressTurns: number): LoopAlert | null {
    let alert: LoopAlert | null = null;
    if (this.hadToolCallThisTurn) {
      if (this.hadFileEditThisTurn) {
        this.consecutiveNoProgressToolTurns = 0;
      } else {
        this.consecutiveNoProgressToolTurns += 1;
        if (this.consecutiveNoProgressToolTurns >= maxNoProgressTurns) {
          alert = {
            triggeredAt: new Date().toISOString(),
            reason: `Tidak ada progres perubahan file selama ${this.consecutiveNoProgressToolTurns} turn berturut-turut.`,
            repeatCount: this.consecutiveNoProgressToolTurns,
            summary: `Aktivitas terakhir tanpa edit file: ${this.recentAttempts.slice(-6).join(" → ")}`,
          };
        }
      }
    }
    this.hadFileEditThisTurn = false;
    this.hadToolCallThisTurn = false;
    return alert;
  }

  reset(): void {
    this.repeatCounts.clear();
    this.recentAttempts.length = 0;
    this.consecutiveNoProgressToolTurns = 0;
    this.hadFileEditThisTurn = false;
    this.hadToolCallThisTurn = false;
  }
}
