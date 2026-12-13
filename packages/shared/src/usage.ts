import { z } from "zod";
import { jsonValueSchema } from "./json.js";

/**
 * Usage token API. Sampel Fase 0 (spike1/spike2/spike8) memperlihatkan field
 * yang sangat bervariasi antar konteks:
 *  - message_start / assistant: hanya {input_tokens, output_tokens}
 *  - message_delta: + cache_read_input_tokens?, estimated?
 *  - result: cache_creation_*, output_tokens_details, server_tool_use,
 *    service_tier, iterations, speed, ...
 * Karena itu hanya dua field inti yang wajib; sisanya dibiarkan sebagai
 * passthrough longgar dan tetap dapat diakses lewat index signature.
 */
export const tokenUsageSchema = z.looseObject(
  {
    input_tokens: z.number(),
    output_tokens: z.number(),
    cache_creation_input_tokens: z.number().optional(),
    cache_read_input_tokens: z.number().optional(),
  },
);
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

/**
 * Per-model usage pada event result (`modelUsage`). Bentuk contoh:
 * {inputTokens, outputTokens, cacheReadInputTokens, costUSD, contextWindow,
 *  canonicalModel, provider, costBasis, ...}. Sangat longgar per desain.
 */
export const modelUsageSchema = z.looseObject(
  {
    inputTokens: z.number().optional(),
    outputTokens: z.number().optional(),
    cacheReadInputTokens: z.number().optional(),
    cacheCreationInputTokens: z.number().optional(),
    costUSD: z.number().optional(),
    contextWindow: z.number().optional(),
    maxOutputTokens: z.number().optional(),
    canonicalModel: z.string().optional(),
    provider: z.string().optional(),
  },
);
export type ModelUsage = z.infer<typeof modelUsageSchema>;

/** Kerja subagent yang terlampir pada event result (bentuk bervariasi). */
export const subagentStatsSchema = z.record(z.string(), jsonValueSchema);
export type SubagentStats = z.infer<typeof subagentStatsSchema>;
