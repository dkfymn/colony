import { z } from "zod";
import { contentBlockSchema, userContentBlockSchema } from "./content.js";
import { tokenUsageSchema } from "./usage.js";

/**
 * Pesan API mentah di dalam event assistant / stream_event message_start.
 * `stop_reason` dan `stop_sequence` null selama streaming dan terisi pada
 * pesan final. `content` kosong pada message_start.
 */
export const apiMessageSchema = z.looseObject(
  {
    id: z.string(),
    type: z.literal("message"),
    role: z.string(),
    model: z.string(),
    content: z.array(contentBlockSchema),
    stop_reason: z.string().nullable().optional(),
    stop_sequence: z.string().nullable().optional(),
    usage: tokenUsageSchema.optional(),
  },
);
export type ApiMessage = z.infer<typeof apiMessageSchema>;

/** Pesan user di dalam event user (replay maupun tool_result). */
export const userMessageSchema = z.looseObject(
  {
    role: z.literal("user"),
    content: z.array(userContentBlockSchema),
  },
);
export type UserMessage = z.infer<typeof userMessageSchema>;
