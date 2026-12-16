import { z } from "zod";
import { verifyRunResultSchema } from "./quality.js";

/**
 * Kontrak P1 — Cost & Token Efficiency (F06, F07, F07b, F08, F09, F10).
 * Khusus untuk pengguna model gratis 9Router: semua metrik adalah kuota/token/request,
 * BUKAN biaya uang.
 */

/* ---- F06: Usage & Quota Meter ---- */

export const providerHealthStateSchema = z.enum(["healthy", "rate_limited", "exhausted"]);
export type ProviderHealthState = z.infer<typeof providerHealthStateSchema>;

export const providerStatusEntrySchema = z.object({
  provider: z.string(),
  state: providerHealthStateSchema,
  requestsToday: z.number().int().nonnegative(),
  inputTokensToday: z.number().int().nonnegative(),
  outputTokensToday: z.number().int().nonnegative(),
  consecutiveFailures: z.number().int().nonnegative(),
  resetAt: z.string().optional(),
  lastError: z.string().optional(),
});
export type ProviderStatusEntry = z.infer<typeof providerStatusEntrySchema>;

export const tokenCounterSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  requests: z.number().int().nonnegative(),
});
export type TokenCounter = z.infer<typeof tokenCounterSchema>;

export const usageLimitsSchema = z.object({
  dailySoftTokenLimit: z.number().int().nonnegative(),
  dailyHardTokenLimit: z.number().int().nonnegative(),
  dailySoftRequestLimit: z.number().int().nonnegative(),
  dailyHardRequestLimit: z.number().int().nonnegative(),
});
export type UsageLimits = z.infer<typeof usageLimitsSchema>;

export const usageSummarySchema = z.object({
  date: z.string(),
  today: tokenCounterSchema,
  bySession: z.record(z.string(), tokenCounterSchema),
  byModel: z.record(z.string(), tokenCounterSchema),
  byProvider: z.record(z.string(), providerStatusEntrySchema),
  limits: usageLimitsSchema,
  softLimitReached: z.boolean(),
  hardLimitReached: z.boolean(),
});
export type UsageSummary = z.infer<typeof usageSummarySchema>;

/* ---- F07 / F07b: Combo Routing, Model Profiles & Reliability ---- */

export const taskRouteKindSchema = z.enum(["fast", "strong", "general"]);
export type TaskRouteKind = z.infer<typeof taskRouteKindSchema>;

export const modelProfileSchema = z.object({
  modelId: z.string(),
  provider: z.string(),
  contextWindow: z.number().int().positive(),
  supportsTools: z.boolean(),
  supportsVision: z.boolean(),
  reliabilityScore: z.number().min(0).max(100),
  cooldownUntil: z.string().optional(),
  totalCalls: z.number().int().nonnegative(),
  failures: z.number().int().nonnegative(),
});
export type ModelProfile = z.infer<typeof modelProfileSchema>;

export const routingConfigSchema = z.object({
  /** Urutan combo fallback 9Router (model pertama = terkuat/utama, akhir = cadangan/cepat). */
  comboOrder: z.array(z.string()),
  fastModelId: z.string().optional(),
  strongModelId: z.string().optional(),
  autoRouteByTask: z.boolean().default(true),
  autoFallbackOnError: z.boolean().default(true),
  cooldownSeconds: z.number().int().min(5).max(3600).default(60),
  /** F08: threshold auto-compaction (persen, default 80). */
  autoCompactThresholdPct: z.number().int().min(50).max(95).default(80),
  /** F08: jumlah turn terakhir yang dipertahankan verbatim saat compact. */
  compactKeepLastTurns: z.number().int().min(1).max(10).default(4),
  /** F09: aktifkan lean context (budget = context terkecil di combo + truncate output). */
  leanContextEnabled: z.boolean().default(true),
  /** F10: jumlah kegagalan tool identik sebelum auto-pause loop detection. */
  loopMaxRepeatErrors: z.number().int().min(2).max(10).default(3),
  loopMaxNoProgressTurns: z.number().int().min(3).max(20).default(8),
});
export type RoutingConfig = z.infer<typeof routingConfigSchema>;

export const routingStateSchema = z.object({
  config: routingConfigSchema,
  profiles: z.array(modelProfileSchema),
  effectiveContextBudget: z.number().int().positive(),
});
export type RoutingState = z.infer<typeof routingStateSchema>;

/* ---- F08 / F09 / F10: Session Context, Compaction & Loop State ---- */

export const loopAlertSchema = z.object({
  triggeredAt: z.string(),
  reason: z.string(),
  toolName: z.string().optional(),
  repeatCount: z.number().int().nonnegative(),
  summary: z.string(),
});
export type LoopAlert = z.infer<typeof loopAlertSchema>;

export const compactionRecordSchema = z.object({
  id: z.string(),
  summary: z.string(),
  beforeTokens: z.number().int().nonnegative(),
  afterTokens: z.number().int().nonnegative(),
  keptTurns: z.number().int().nonnegative(),
  method: z.enum(["llm", "fallback"]),
  createdAt: z.string(),
});
export type CompactionRecord = z.infer<typeof compactionRecordSchema>;

export const sessionContextStateSchema = z.object({
  sessionId: z.string(),
  estimatedTokens: z.number().int().nonnegative(),
  contextBudget: z.number().int().positive(),
  usagePct: z.number().min(0).max(100),
  compactionCount: z.number().int().nonnegative(),
  lastCompactedAt: z.string().optional(),
  compactedSummary: z.string().optional(),
  compactions: z.array(compactionRecordSchema).optional(),
  activeModel: z.string().optional(),
  lastFallbackNotice: z.string().optional(),
  loopAlert: loopAlertSchema.nullable(),
  lastVerification: verifyRunResultSchema.nullable().optional(),
});
export type SessionContextState = z.infer<typeof sessionContextStateSchema>;

export const compactSessionResultSchema = z.object({
  ok: z.boolean(),
  sessionId: z.string(),
  beforeTokens: z.number().int().nonnegative(),
  afterTokens: z.number().int().nonnegative(),
  summaryPreview: z.string(),
  summary: z.string().optional(),
  keptTurns: z.number().int().nonnegative(),
  method: z.enum(["llm", "fallback"]).optional(),
  compactionId: z.string().optional(),
  createdAt: z.string().optional(),
});
export type CompactSessionResult = z.infer<typeof compactSessionResultSchema>;
