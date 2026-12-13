import { z } from "zod";
import { jsonObjectSchema, jsonValueSchema } from "./json.js";

/**
 * Blok konten & delta yang terverifikasi dari sampel NDJSON Fase 0
 * (spike1-ndjson.out, spike2-ndjson.out, spike5-ndjson.out, spike8-sdk.out).
 *
 * Bentuk sama dipakai di tiga tempat:
 *  - isi `message.content[]` pada event assistant / message_start
 *  - `content_block` pada stream_event content_block_start
 *  - (delta hanya pada stream_event content_block_delta)
 */

/** Blok teks. Pada content_block_start teks awal biasanya kosong dan diisi delta. */
export const textBlockSchema = z.looseObject(
  {
    type: z.literal("text"),
    text: z.string(),
  },
);
export type TextBlock = z.infer<typeof textBlockSchema>;

/** Blok thinking (reasoning). `signature` hanya muncul pada pesan assistant final. */
export const thinkingBlockSchema = z.looseObject(
  {
    type: z.literal("thinking"),
    thinking: z.string(),
    signature: z.string().optional(),
  },
);
export type ThinkingBlock = z.infer<typeof thinkingBlockSchema>;

/** Blok tool_use. `input` pada content_block_start masih `{}` lalu diisi input_json_delta. */
export const toolUseBlockSchema = z.looseObject(
  {
    type: z.literal("tool_use"),
    id: z.string(),
    name: z.string(),
    input: jsonObjectSchema,
  },
);
export type ToolUseBlock = z.infer<typeof toolUseBlockSchema>;

/**
 * Blok hasil tool di dalam pesan user. `content` di sampel berupa string
 * (output ter-render), tetapi API dapat mengirim array blok; keduanya diterima.
 * `is_error` hanya ada saat hasil tool adalah error.
 */
export const toolResultBlockSchema = z.looseObject(
  {
    type: z.literal("tool_result"),
    tool_use_id: z.string(),
    content: z.union([z.string(), z.array(jsonValueSchema)]).optional(),
    is_error: z.boolean().optional(),
  },
);
export type ToolResultBlock = z.infer<typeof toolResultBlockSchema>;

/**
 * Blok konten yang dikenal. Blok lain yang tidak dikenal (mis. image, document)
 * disengaja TIDAK masuk union ini; parser memperlakukannya sebagai raw.
 */
export const contentBlockSchema = z.discriminatedUnion("type", [
  textBlockSchema,
  thinkingBlockSchema,
  toolUseBlockSchema,
]);
export type ContentBlock = z.infer<typeof contentBlockSchema>;

/** Blok konten pesan user: teks replay atau hasil tool. */
export const userContentBlockSchema = z.discriminatedUnion("type", [
  textBlockSchema,
  toolResultBlockSchema,
]);
export type UserContentBlock = z.infer<typeof userContentBlockSchema>;

/* ------------------------------------------------------------------ */
/* Delta (streaming parsial)                                           */
/* ------------------------------------------------------------------ */

export const textDeltaSchema = z.looseObject(
  { type: z.literal("text_delta"), text: z.string() },
);
export type TextDelta = z.infer<typeof textDeltaSchema>;

export const thinkingDeltaSchema = z.looseObject(
  { type: z.literal("thinking_delta"), thinking: z.string() },
);
export type ThinkingDelta = z.infer<typeof thinkingDeltaSchema>;

export const inputJsonDeltaSchema = z.looseObject(
  { type: z.literal("input_json_delta"), partial_json: z.string() },
);
export type InputJsonDelta = z.infer<typeof inputJsonDeltaSchema>;

/** Delta yang terasosiasi dengan satu content_block (index ada di envelope stream_event). */
export const contentDeltaSchema = z.discriminatedUnion("type", [
  textDeltaSchema,
  thinkingDeltaSchema,
  inputJsonDeltaSchema,
]);
export type ContentDelta = z.infer<typeof contentDeltaSchema>;
