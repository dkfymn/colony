import {
  knownCliEventSchema,
  type CliEvent,
  type UnknownCliEvent,
} from "./events.js";
import {
  isRecord,
  toJsonValue,
  toJsonValueOrNull,
  type JsonObject,
  type JsonValue,
} from "./json.js";
import type { SessionHistoryEntry } from "./client.js";
import {
  permissionRequestPayloadSchema,
  type PermissionRequestPayload,
} from "./permission.js";

/**
 * Parser defensif NDJSON. TIDAK PERNAH throw:
 *  - baris/objek yang cocok dengan skema dikenal -> event terstruktur
 *  - sisanya (event tak dikenal, subtype baru, baris rusak) -> unknown raw
 * Pola ini sesuai mitigasi risiko PRD §8: perubahan format CLI hanya
 * menurunkan kualitas render, tidak pernah crash.
 */

function rawString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function toUnknownEvent(rawValue: unknown): UnknownCliEvent {
  let typeRaw: string | undefined;
  let subtypeRaw: string | undefined;
  if (isRecord(rawValue)) {
    typeRaw = rawString(rawValue["type"]);
    subtypeRaw = rawString(rawValue["subtype"]);
  }
  const event: UnknownCliEvent = {
    type: "unknown",
    raw: toJsonValueOrNull(rawValue),
  };
  if (typeRaw !== undefined) event.type_raw = typeRaw;
  if (subtypeRaw !== undefined) event.subtype_raw = subtypeRaw;
  return event;
}

/** Apakah objek mentah terlihat seperti event dikenal (type/subtype cocok)? */
function looksLikeKnownEvent(value: Record<string, unknown>): boolean {
  const type = rawString(value["type"]);
  if (type === undefined) return false;
  switch (type) {
    case "system": {
      switch (rawString(value["subtype"])) {
        case "init":
        case "status":
        case "commands_changed":
        case "thinking_tokens":
        case "permission_denied":
          return true;
        default:
          return false;
      }
    }
    case "stream_event":
    case "assistant":
    case "user":
      return true;
    case "result":
      return rawString(value["subtype"]) === "success";
    default:
      return false;
  }
}

/**
 * Parse satu nilai yang sudah ter-parse JSON menjadi CliEvent.
 * Nilai non-objek dan objek tak dikenal menjadi fallback raw.
 */
export function parseCliEvent(raw: unknown): CliEvent {
  if (isRecord(raw) && looksLikeKnownEvent(raw)) {
    const result = knownCliEventSchema.safeParse(raw);
    if (result.success) return result.data;
  }
  return toUnknownEvent(raw);
}

/** Parse satu baris NDJSON. Baris kosong / JSON rusak -> unknown raw. */
export function parseCliEventLine(line: string): CliEvent {
  const trimmed = line.trim();
  if (trimmed === "") return toUnknownEvent("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    return toUnknownEvent(trimmed);
  }
  return parseCliEvent(parsed);
}

/** Parse banyak baris NDJSON sekaligus (abaikan baris yang sepenuhnya kosong). */
export function parseCliEventLines(
  text: string,
  options?: { skipBlankLines?: boolean },
): CliEvent[] {
  const skipBlank = options?.skipBlankLines ?? true;
  const lines = text.split(/\r?\n/);
  const events: CliEvent[] = [];
  for (const line of lines) {
    if (skipBlank && line.trim() === "") continue;
    events.push(parseCliEventLine(line));
  }
  return events;
}

/**
 * Ubah record bukti spike (`__spike_can_use_tool`, lihat spike7/spike8)
 * menjadi PermissionRequestPayload. Record spike hanya memuat
 * {kind, toolName, input, toolUseID, suggestions}; field opsional lain
 * terisi dari context callback SDK pada implementasi backend nyata.
 * Mengembalikan undefined bila record tidak valid sebagai payload izin.
 */
export function parsePermissionRequestPayload(
  raw: unknown,
): PermissionRequestPayload | undefined {
  if (!isRecord(raw)) return undefined;
  const result = permissionRequestPayloadSchema.safeParse(raw);
  return result.success ? result.data : undefined;
}

/**
 * Apakah nilai JSON adalah record bukti spike can_use_tool?
 * Dipakai test Fase 1 untuk memvalidasi kontrak permission terhadap
 * spike7-sdk.out / spike8-sdk.out. BUKAN bagian CliEvent.
 */
export function isSpikeCanUseToolRecord(value: unknown): boolean {
  return isRecord(value) && value["type"] === "__spike_can_use_tool";
}

/** Tipe bantu: JsonValue mentah dari sebuah event (berguna untuk logging). */
export function eventRawJson(event: CliEvent): JsonValue {
  return event.type === "unknown" ? event.raw : toJsonValueOrNull(event);
}

/* ------------------------------------------------------------------ */
/* Riwayat sesi JSONL (~/.claude/projects/<encoded-cwd>/*.jsonl)       */
/* ------------------------------------------------------------------ */

/**
 * Petakan satu objek baris JSONL menjadi SessionHistoryEntry.
 * Mapping kind terverifikasi dari spike JSONL nyata (spike/SPIKE-JSONL.md):
 *  - user      : type "user" DAN message.role === "user" (tool results ikut:
 *                type "user" + toolUseResult; message = field message mentah)
 *  - assistant : type "assistant" DAN message.role === "assistant"
 *  - system    : type "system" (punya subtype, tanpa message)
 *  - summary   : type "ai-title" (aiTitle) — sampel nyata tidak punya
 *                type "summary"
 *  - other     : sisanya (attachment, api-request*, atis-latch,
 *                last-prompt, queue-operation, tools-used, cost-state)
 * Untuk kind selain user/assistant, message = {} dan isi lengkap baris
 * tetap tersedia di raw. timestamp/uuid hanya diisi bila berupa string.
 * Mengembalikan undefined bila nilai bukan objek JSON murni.
 */
export function sessionHistoryEntryFromRaw(
  raw: unknown,
): SessionHistoryEntry | undefined {
  if (!isRecord(raw)) return undefined;
  const rawJson = toJsonValue(raw);
  if (rawJson === undefined || typeof rawJson !== "object" || rawJson === null || Array.isArray(rawJson)) {
    return undefined;
  }
  const messageRaw = rawJson["message"];
  const messageObject: JsonObject =
    typeof messageRaw === "object" && messageRaw !== null && !Array.isArray(messageRaw)
      ? messageRaw
      : {};
  const role = messageObject["role"];
  const type = rawJson["type"];

  let kind: SessionHistoryEntry["kind"];
  let message: JsonObject;
  if (type === "user" && role === "user") {
    kind = "user";
    message = messageObject;
  } else if (type === "assistant" && role === "assistant") {
    kind = "assistant";
    message = messageObject;
  } else if (type === "system") {
    kind = "system";
    message = {};
  } else if (type === "ai-title" || type === "summary") {
    kind = "summary";
    message = {};
  } else {
    kind = "other";
    message = {};
  }

  const entry: SessionHistoryEntry = { kind, message, raw: rawJson };
  const timestamp = rawJson["timestamp"];
  if (typeof timestamp === "string") entry.timestamp = timestamp;
  const uuid = rawJson["uuid"];
  if (typeof uuid === "string") entry.uuid = uuid;
  return entry;
}

/**
 * Parse satu baris JSONL riwayat sesi. Baris kosong, bukan JSON, atau
 * bukan objek JSON -> null. Tidak pernah throw.
 */
export function parseSessionHistoryLine(line: string): SessionHistoryEntry | null {
  const trimmed = line.trim();
  if (trimmed === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
  return sessionHistoryEntryFromRaw(parsed) ?? null;
}

/**
 * Parse banyak baris JSONL sekaligus. Baris kosong dan baris rusak
 * (bukan JSON / bukan objek) dibuang sebagai null dan TIDAK menggagalkan
 * baris valid lain; urutan entri mengikuti urutan baris file.
 */
export function parseSessionHistoryLines(text: string): SessionHistoryEntry[] {
  const entries: SessionHistoryEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const entry = parseSessionHistoryLine(line);
    if (entry !== null) entries.push(entry);
  }
  return entries;
}
