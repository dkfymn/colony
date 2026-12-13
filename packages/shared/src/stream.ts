import { z } from "zod";
import { contentBlockSchema, contentDeltaSchema } from "./content.js";
import { apiMessageSchema } from "./message.js";
import { tokenUsageSchema } from "./usage.js";

/**
 * Event mentah API di dalam wrapper stream_event.
 * Terverifikasi dari spike1/spike2/spike8: keenam tipe di bawah.
 * Catatan penting: pada message_delta, `delta` hanya berisi {stop_reason}
 * TANPA field `type` (berbeda dari content_block_delta).
 */
export const rawStreamEventSchema = z.discriminatedUnion("type", [
  z.looseObject(
    { type: z.literal("message_start"), message: apiMessageSchema },
  ),
  z.looseObject(
    {
      type: z.literal("content_block_start"),
      index: z.number(),
      content_block: contentBlockSchema,
    },
  ),
  z.looseObject(
    {
      type: z.literal("content_block_delta"),
      index: z.number(),
      delta: contentDeltaSchema,
    },
  ),
  z.looseObject(
    { type: z.literal("content_block_stop"), index: z.number() },
  ),
  z.looseObject(
    {
      type: z.literal("message_delta"),
      delta: z.looseObject(
        { stop_reason: z.string().nullable().optional() },
      ),
      usage: tokenUsageSchema.optional(),
    },
  ),
  z.looseObject({ type: z.literal("message_stop") }),
]);
export type RawStreamEvent = z.infer<typeof rawStreamEventSchema>;
export type RawStreamEventType = RawStreamEvent["type"];
