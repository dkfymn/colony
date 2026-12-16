/**
 * @claude-gui/shared — kontrak bersama Fase 1 (dikunci dari spike Fase 0).
 *
 * Isi:
 *  - json.ts      : JsonValue / JsonObject + narrowing defensif
 *  - content.ts   : ContentBlock (text/thinking/tool_use) + delta types
 *  - usage.ts     : TokenUsage / ModelUsage (longgar per sampel)
 *  - message.ts   : ApiMessage / UserMessage
 *  - stream.ts    : RawStreamEvent (6 tipe mentah API)
 *  - events.ts    : CliEvent union + fallback unknown (tidak pernah crash)
 *  - permission.ts: PermissionRequestPayload / Suggestion / Decision (jalur SDK)
 *  - parser.ts    : parseCliEvent / parseCliEventLine (tidak pernah throw)
 *  - client.ts    : BackendClient (batas FE; JSON polos, tanpa transport)
 *  - router.ts    : status & model 9Router (alias, daftar model; tanpa token)
 *
 * Setiap tipe TS ter-infer dari zod schema pasangannya (`*Schema`).
 * Paket ini bebas dari dependensi framework/transport apa pun selain zod.
 */

export * from "./json.js";
export * from "./content.js";
export * from "./usage.js";
export * from "./message.js";
export * from "./stream.js";
export * from "./events.js";
export * from "./permission.js";
export * from "./parser.js";
export * from "./client.js";
export * from "./router.js";
export * from "./workspace.js";
export * from "./safety.js";
export * from "./efficiency.js";
export * from "./quality.js";
export * from "./productivity.js";
export * from "./intelligence.js";
export * from "./swarm.js";
export * from "./learning.js";
export * from "./skill-discovery.js";
export * from "./artifacts.js";
