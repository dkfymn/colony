import { z } from "zod";
import { jsonObjectSchema, jsonValueSchema } from "./json.js";
import { apiMessageSchema, userMessageSchema } from "./message.js";
import { rawStreamEventSchema } from "./stream.js";
import { modelUsageSchema, subagentStatsSchema, tokenUsageSchema } from "./usage.js";

/** Field umum pada hampir semua event NDJSON. */
const baseFields = {
  session_id: z.string().optional(),
  uuid: z.string().optional(),
} as const;

/* ------------------------------------------------------------------ */
/* system/*                                                            */
/* ------------------------------------------------------------------ */

/** Server MCP pada system/init: {name, status, source}. Status toleran ("failed" sah). */
export const mcpServerInfoSchema = z.looseObject(
  {
    name: z.string(),
    status: z.string(),
    source: z.string().optional(),
  },
);
export type McpServerInfo = z.infer<typeof mcpServerInfoSchema>;

/** Item plugin pada system/init (bentuk longgar). */
export const pluginInfoSchema = z.looseObject(
  {
    name: z.string().optional(),
    path: z.string().optional(),
    source: z.string().optional(),
  },
);
export type PluginInfo = z.infer<typeof pluginInfoSchema>;

/**
 * system/init. PERHATIAN (temuan spike): `permissionMode` SELALU "default"
 * walau mode lain dipass saat spawn — UI tidak boleh bergantung padanya.
 * Sisanya dibiarkan longgar karena daftar field init berubah antar versi CLI.
 */
export const systemInitEventSchema = z.looseObject(
  {
    type: z.literal("system"),
    subtype: z.literal("init"),
    ...baseFields,
    cwd: z.string(),
    tools: z.array(z.string()),
    mcp_servers: z.array(mcpServerInfoSchema).optional(),
    model: z.string(),
    permissionMode: z.string().optional(),
    slash_commands: z.array(z.string()).optional(),
    agents: z.array(z.string()).optional(),
    skills: z.array(z.string()).optional(),
    claude_code_version: z.string().optional(),
    apiKeySource: z.string().optional(),
    original_cwd: z.string().optional(),
    additional_directories: z.array(z.string()).optional(),
  },
);
export type SystemInitEvent = z.infer<typeof systemInitEventSchema>;

export const systemStatusEventSchema = z.looseObject(
  {
    type: z.literal("system"),
    subtype: z.literal("status"),
    ...baseFields,
    status: z.string(),
    written_at: z.string().optional(),
  },
);
export type SystemStatusEvent = z.infer<typeof systemStatusEventSchema>;

/** Item perintah pada system/commands_changed. */
export const commandInfoSchema = z.looseObject(
  {
    name: z.string(),
    description: z.string().optional(),
    argumentHint: z.string().optional(),
    descriptionEnding: z.string().optional(),
  },
);
export type CommandInfo = z.infer<typeof commandInfoSchema>;

export const systemCommandsChangedEventSchema = z.looseObject(
  {
    type: z.literal("system"),
    subtype: z.literal("commands_changed"),
    ...baseFields,
    commands: z.array(commandInfoSchema),
    written_at: z.string().optional(),
  },
);
export type SystemCommandsChangedEvent = z.infer<
  typeof systemCommandsChangedEventSchema
>;

export const systemThinkingTokensEventSchema = z.looseObject(
  {
    type: z.literal("system"),
    subtype: z.literal("thinking_tokens"),
    ...baseFields,
    estimated_tokens: z.number().optional(),
    estimated_tokens_delta: z.number().optional(),
  },
);
export type SystemThinkingTokensEvent = z.infer<
  typeof systemThinkingTokensEventSchema
>;

/**
 * system/permission_denied: jalur raw CLI / permission-prompts none.
 * Pada jalur SDK final, penolakan berjalan sebagai tool_result error,
 * BUKAN event ini. Tetap dikontrakkan karena sampel spike4/spike5 memuatnya.
 */
export const systemPermissionDeniedEventSchema = z.looseObject(
  {
    type: z.literal("system"),
    subtype: z.literal("permission_denied"),
    ...baseFields,
    tool_name: z.string(),
    tool_use_id: z.string(),
    message: z.string().optional(),
  },
);
export type SystemPermissionDeniedEvent = z.infer<
  typeof systemPermissionDeniedEventSchema
>;

/* ------------------------------------------------------------------ */
/* stream_event / assistant / user / result                            */
/* ------------------------------------------------------------------ */

export const streamEventEventSchema = z.looseObject(
  {
    type: z.literal("stream_event"),
    ...baseFields,
    parent_tool_use_id: z.string().nullable().optional(),
    api_message_id: z.string().optional(),
    ttft_ms: z.number().optional(),
    thinking_display: z.string().optional(),
    event: rawStreamEventSchema,
  },
);
export type StreamEventEvent = z.infer<typeof streamEventEventSchema>;

export const assistantEventSchema = z.looseObject(
  {
    type: z.literal("assistant"),
    ...baseFields,
    parent_tool_use_id: z.string().nullable().optional(),
    timestamp: z.string().optional(),
    thinking_display: z.string().optional(),
    thinking_duration_ms: z.number().optional(),
    message: apiMessageSchema,
  },
);
export type AssistantEvent = z.infer<typeof assistantEventSchema>;

/**
 * Event user — dua varian terverifikasi:
 *  1. Replay prompt (`isReplay:true`, message.content berisi text) saat
 *     --replay-user-messages aktif.
 *  2. Hasil tool (message.content berisi tool_result) + `tool_use_result`
 *     (payload kaya per tool: Read->file{filePath,content,numLines}, Bash->
 *     stdout/stderr, Write->info create/update; bentuk bervariasi, frontend
 *     wajib defensif) + `tool_result_meta` (info keputusan izin).
 */
export const userEventSchema = z.looseObject(
  {
    type: z.literal("user"),
    ...baseFields,
    parent_tool_use_id: z.string().nullable().optional(),
    timestamp: z.string().optional(),
    isReplay: z.boolean().optional(),
    message: userMessageSchema,
    tool_use_result: jsonValueSchema.optional(),
    tool_result_meta: z.array(jsonObjectSchema).optional(),
  },
);
export type UserEvent = z.infer<typeof userEventSchema>;

/** Denial izin yang terlampir pada event result (dicatat CLI, bentuk longgar). */
export const permissionDenialSchema = z.looseObject(
  {
    tool_name: z.string().optional(),
    tool_use_id: z.string().optional(),
    toolUseId: z.string().optional(),
    message: z.string().optional(),
  },
);
export type PermissionDenial = z.infer<typeof permissionDenialSchema>;

/**
 * result/success. Catatan: `result` dapat berupa string ringkasan turn.
 * Subtype error_* dari CLI masuk fallback raw (bukan bagian union dikenal)
 * agar tidak pernah crash — lihat parser.
 */
export const resultEventSchema = z.looseObject(
  {
    type: z.literal("result"),
    subtype: z.literal("success"),
    ...baseFields,
    result: z.string().nullable().optional(),
    is_error: z.boolean(),
    stop_reason: z.string().nullable().optional(),
    duration_ms: z.number().optional(),
    duration_api_ms: z.number().optional(),
    total_cost_usd: z.number().optional(),
    num_turns: z.number().optional(),
    ttft_ms: z.number().optional(),
    usage: tokenUsageSchema.optional(),
    modelUsage: z.record(z.string(), modelUsageSchema).optional(),
    permission_denials: z.array(permissionDenialSchema).optional(),
    terminal_reason: z.string().optional(),
    api_error_status: z.union([z.string(), z.number()]).nullable().optional(),
    subagent_stats: subagentStatsSchema.optional(),
  },
);
export type ResultEvent = z.infer<typeof resultEventSchema>;

/* ------------------------------------------------------------------ */
/* Fallback raw & union utama                                          */
/* ------------------------------------------------------------------ */

/**
 * Event apa pun yang tidak dikenal (subtype system baru, control_response,
 * subtype result error, record spike, object JSON asing). `type`/`subtype`
 * dipertahankan bila berupa string; seluruh payload asli disimpan di `raw`
 * sebagai JsonValue agar tidak ada informasi hilang. Baris non-JSON dari
 * parser masuk di sini dengan raw berisi string barisnya.
 */
export const unknownCliEventSchema = z.looseObject(
  {
    type: z.literal("unknown"),
    type_raw: z.string().optional(),
    subtype_raw: z.string().optional(),
    raw: jsonValueSchema,
  },
);
export type UnknownCliEvent = z.infer<typeof unknownCliEventSchema>;

/**
 * Union event dikenal. Dipakai z.union biasa (bukan discriminatedUnion pada "type")
 * karena kelima anggota system/* berbagi diskriminator type:"system" yang sama dan
 * hanya berbeda pada subtype; zod menolak nilai diskriminator ganda saat runtime.
 * Parser memilih jalur berdasarkan subtype sebelum memvalidasi dengan skema ini.
 */
export const knownCliEventSchema = z.union([
  systemInitEventSchema,
  systemStatusEventSchema,
  systemCommandsChangedEventSchema,
  systemThinkingTokensEventSchema,
  systemPermissionDeniedEventSchema,
  streamEventEventSchema,
  assistantEventSchema,
  userEventSchema,
  resultEventSchema,
]);
export type KnownCliEvent = z.infer<typeof knownCliEventSchema>;

/**
 * Union utama event NDJSON dari CLI/SDK.
 * Urutan penting: unknownCliEventSchema terakhir tidak pernah diuji zod
 * untuk event mentah (parser memilihnya secara manual), inilah yang
 * memungkinkan event tak dikenal lolos tanpa crash.
 */
export const cliEventSchema: z.ZodType<CliEvent> = z.union([
  knownCliEventSchema,
  unknownCliEventSchema,
]);
export type CliEvent = KnownCliEvent | UnknownCliEvent;

export type CliEventType = CliEvent["type"];

/** Narrowing helper: apakah event adalah fallback raw. */
export function isUnknownCliEvent(event: CliEvent): event is UnknownCliEvent {
  return event.type === "unknown";
}
