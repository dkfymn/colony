import { randomUUID } from "node:crypto";
import type { JsonObject, JsonValue, SessionHistoryEntry } from "@claude-gui/shared";
import type { PersistedSessionMessage, SessionStore } from "../session-store.js";
import type { ColonyContentBlock, ColonyMessage } from "./types.js";

/**
 * Kontrak penyimpanan transkrip native Colony Engine (100% MIT, SQLite-backed).
 * Menggantikan ketergantungan pada ~/.claude/projects/*.jsonl milik Claude CLI.
 */
export interface ColonyTranscriptStore {
  loadActiveMessages(sessionId: string): ColonyMessage[];
  loadAllMessages(sessionId: string): PersistedSessionMessage[];
  appendMessage(
    sessionId: string,
    message: ColonyMessage,
    meta?: { model?: string; createdAt?: string; id?: string },
  ): PersistedSessionMessage;
  compact(
    sessionId: string,
    keepLastUserTurns: number,
  ): { compactedCount: number; keptCount: number };
}

export function isRealUserPromptMessage(msg: Pick<ColonyMessage, "role" | "content">): boolean {
  if (msg.role !== "user" || msg.content.length === 0) return false;
  return msg.content.some((b) => b.type !== "tool_result");
}

/**
 * Potong array pesan di memori agar hanya menyisakan paling banyak
 * `keepLastUserTurns` giliran user nyata terakhir, tanpa pernah memotong di
 * tengah pasangan tool_use/tool_result.
 */
export function trimMessagesToLastUserTurns(
  messages: readonly ColonyMessage[],
  keepLastUserTurns: number,
): ColonyMessage[] {
  const keep = Math.max(0, Math.floor(keepLastUserTurns));
  if (keep === 0 || messages.length === 0) return [];

  const userTurnStarts: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (isRealUserPromptMessage(messages[i]!)) {
      userTurnStarts.push(i);
    }
  }
  if (userTurnStarts.length === 0) return [];
  const startIdx =
    userTurnStarts.length <= keep
      ? userTurnStarts[0]!
      : userTurnStarts[userTurnStarts.length - keep]!;
  return messages.slice(startIdx).map((m) => ({
    role: m.role,
    content: [...m.content],
  }));
}

/**
 * Buang pesan tool_result yatim di awal daftar (mis. bila suatu crash/resume
 * memotong pesan assistant sebelumnya) agar Anthropic/OpenAI API tidak menolak request.
 */
export function sanitizeActiveMessages(messages: readonly ColonyMessage[]): ColonyMessage[] {
  let start = 0;
  while (start < messages.length && !isRealUserPromptMessage(messages[start]!)) {
    start += 1;
  }
  return messages.slice(start).map((m) => ({
    role: m.role,
    content: [...m.content],
  }));
}

function toJsonSafe(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map((v) => toJsonSafe(v));
  }
  if (typeof value === "object") {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = toJsonSafe(v);
    }
    return out;
  }
  return null;
}

/**
 * Konversi baris `session_messages` SQLite menjadi `SessionHistoryEntry[]` yang
 * 100% kompatibel dengan kontrak `GET /v1/sessions/:id/history` (Frontend tidak
 * perlu diubah sedikit pun).
 */
export function persistedMessagesToHistoryEntries(
  rows: readonly PersistedSessionMessage[],
): SessionHistoryEntry[] {
  return rows.map((row) => {
    const contentJson = row.content.map((b) => toJsonSafe(b));
    const message: JsonObject = {
      role: row.role,
      content: contentJson,
      ...(row.model !== undefined ? { model: row.model } : {}),
    };
    const raw: JsonObject = {
      type: row.role,
      uuid: row.id,
      timestamp: row.createdAt,
      message,
      ...(row.compacted ? { compacted: true } : {}),
    };
    return {
      kind: row.role,
      uuid: row.id,
      timestamp: row.createdAt,
      message,
      raw,
    };
  });
}

/**
 * Ekstrak ringkasan teks sederhana dari satu blok konten pesan untuk
 * membangun `turnDigests` saat sesi dipulihkan dari SQLite.
 */
export function extractTextFromColonyBlocks(blocks: readonly ColonyContentBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === "text" && b.text.trim()) {
      parts.push(b.text.trim());
    }
  }
  return parts.join("\n").trim();
}

export function createSqliteTranscriptStore(
  store: SessionStore,
  now: () => string = () => new Date().toISOString(),
): ColonyTranscriptStore {
  return {
    loadActiveMessages(sessionId: string): ColonyMessage[] {
      const rows = store.listMessages(sessionId, { activeOnly: true });
      const rawMessages: ColonyMessage[] = rows.map((r) => ({
        role: r.role,
        content: r.content,
      }));
      return sanitizeActiveMessages(rawMessages);
    },
    loadAllMessages(sessionId: string): PersistedSessionMessage[] {
      return store.listMessages(sessionId, { activeOnly: false });
    },
    appendMessage(sessionId, message, meta) {
      return store.appendMessage({
        id: meta?.id ?? `msg_${randomUUID().slice(0, 12)}`,
        sessionId,
        role: message.role,
        content: message.content,
        ...(meta?.model !== undefined ? { model: meta.model } : {}),
        createdAt: meta?.createdAt ?? now(),
      });
    },
    compact(sessionId, keepLastUserTurns) {
      return store.markMessagesCompacted(sessionId, keepLastUserTurns);
    },
  };
}
