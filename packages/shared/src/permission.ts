import { z } from "zod";
import { jsonObjectSchema } from "./json.js";
import { actionClassSchema, safetyRiskSchema } from "./safety.js";

/**
 * Permission — hanya jalur SDK (query() + callback canUseTool), BUKAN
 * stdout CLI. Record spike `__spike_can_use_tool` pada spike7-sdk.out /
 * spike8-sdk.out adalah bukti bentuk payload ini.
 *
 * Bentuk suggestion terverifikasi persis dari sampel:
 *  - Write -> {"type":"setMode","mode":"acceptEdits","destination":"session"}
 *  - Bash  -> addRules + addDirectories + setMode (lihat spike8-sdk.out)
 */

/** Mode izin yang dapat diset lewat suggestion setMode (string longgar: nilai baru CLI tetap diterima). */
export type PermissionMode = string;

export const permissionRuleSchema = z.looseObject(
  {
    toolName: z.string(),
    ruleContent: z.string(),
  },
);
export type PermissionRule = z.infer<typeof permissionRuleSchema>;

export const setModeSuggestionSchema = z.looseObject(
  {
    type: z.literal("setMode"),
    mode: z.string(),
    destination: z.string(),
  },
);
export type SetModeSuggestion = z.infer<typeof setModeSuggestionSchema>;

export const addRulesSuggestionSchema = z.looseObject(
  {
    type: z.literal("addRules"),
    rules: z.array(permissionRuleSchema),
    behavior: z.string(),
    destination: z.string(),
  },
);
export type AddRulesSuggestion = z.infer<typeof addRulesSuggestionSchema>;

export const addDirectoriesSuggestionSchema = z.looseObject(
  {
    type: z.literal("addDirectories"),
    directories: z.array(z.string()),
    destination: z.string(),
  },
);
export type AddDirectoriesSuggestion = z.infer<
  typeof addDirectoriesSuggestionSchema
>;

/** Union persis tiga anggota yang terverifikasi dari sampel. */
export const permissionSuggestionSchema = z.discriminatedUnion("type", [
  setModeSuggestionSchema,
  addRulesSuggestionSchema,
  addDirectoriesSuggestionSchema,
]);
export type PermissionSuggestion = z.infer<typeof permissionSuggestionSchema>;

/**
 * Payload permintaan izin yang diturunkan dari context callback SDK:
 * { signal, suggestions, blockedPath, decisionReason, title, displayName,
 *   description, defaultToNo, suppressAlwaysAllowRule, toolUseID,
 *   agentID, requestId }
 *
 * signal/decisionReason/agentID/requestId TIDAK diekspos ke FE: signal adalah
 * objek AbortSignal (bukan JSON), sisanya metadata internal backend.
 * `suggestions` default [] agar kartu izin selalu valid walau CLI tidak
 * memberi saran.
 */
export const permissionRequestPayloadSchema = z.looseObject(
  {
    toolName: z.string(),
    input: jsonObjectSchema,
    toolUseID: z.string(),
    suggestions: z.array(permissionSuggestionSchema).default([]),
    title: z.string().optional(),
    displayName: z.string().optional(),
    description: z.string().optional(),
    blockedPath: z.string().optional(),
    defaultToNo: z.boolean().optional(),
    suppressAlwaysAllowRule: z.boolean().optional(),
    decisionReason: z.string().optional(),
    agentID: z.string().optional(),
    requestId: z.string().optional(),
    actionClass: actionClassSchema.optional(),
    safetyRisk: safetyRiskSchema.optional(),
    safetyReason: z.string().optional(),
  },
);
export type PermissionRequestPayload = z.infer<
  typeof permissionRequestPayloadSchema
>;

/**
 * Keputusan izin dari user. `allow` dapat membawa:
 *  - updatedInput: input tool yang dimodifikasi (mis. suntingan user)
 *  - updatedPermissions: echo satu suggestion terpilih untuk
 *    "Allow for Session" / persist permanen
 * `deny` wajib membawa message yang menjadi alasan penolakan.
 */
export const permissionDecisionSchema = z.discriminatedUnion("behavior", [
  z.looseObject(
    {
      behavior: z.literal("allow"),
      updatedInput: jsonObjectSchema.optional(),
      updatedPermissions: z.array(permissionSuggestionSchema).optional(),
    },
  ),
  z.looseObject(
    {
      behavior: z.literal("deny"),
      message: z.string(),
    },
  ),
]);
export type PermissionDecision = z.infer<typeof permissionDecisionSchema>;

/**
 * Event live permintaan izin di kanal subscribeEvents (BackendClient).
 * Diskriminator `permission_requested` tidak bertabrakan dengan CliEvent
 * mana pun (type CLI terverifikasi: system/stream_event/assistant/user/result),
 * sehingga FE dapat membedakan kartu izin live dari event NDJSON hanya
 * dengan memeriksa `event.type`, dalam seq yang sama.
 *
 * Event ini TIDAK PERNAH berasal dari stdout CLI: backend menurunkannya
 * dari callback canUseTool SDK dan mengantarkannya sebagai event sesi
 * ber-seq agar replay/reconnect (afterSeq) ikut mencakup kartu izin yang
 * terlewat — FE tidak perlu bergantung pada pendingPermission di listSessions.
 */
export const permissionRequestedEventSchema = z.looseObject({
  type: z.literal("permission_requested"),
  payload: permissionRequestPayloadSchema,
});
export type PermissionRequestedEvent = z.infer<
  typeof permissionRequestedEventSchema
>;

/**
 * Event terminal penutup sebuah kartu izin di kanal subscribeEvents.
 * `toolUseID` sama dengan milik PermissionRequestPayload pada
 * permission_requested pasangannya; `decision` memakai permissionDecisionSchema
 * yang sama dengan respondPermission (allow: updatedInput?/updatedPermissions?,
 * deny: message wajib).
 *
 * Event ini membuat penutupan kartu kanonis di sisi FE: setiap klien yang
 * berlangganan sesi yang sama (termasuk sesi/perangkat lain yang menjawab
 * lewat respondPermission) menerima resolusi yang sama sebagai event
 * ber-seq, bukan hanya klien yang menekan tombol. Backend memancarkannya
 * setelah keputusan diterapkan; replay afterSeq ikut membawanya.
 */
export const permissionResolvedEventSchema = z.looseObject({
  type: z.literal("permission_resolved"),
  toolUseID: z.string(),
  decision: permissionDecisionSchema,
});
export type PermissionResolvedEvent = z.infer<
  typeof permissionResolvedEventSchema
>;
