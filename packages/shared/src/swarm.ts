import { z } from "zod";
import { verifyRunResultSchema } from "./quality.js";

/**
 * Kontrak Swarm (Parallel Agents + Live Board UI):
 * - Task DAG (nodes, dependencies, agent role, expected files, acceptance check)
 * - Adaptive concurrency (default 3, backoff on 429, spread across providers)
 * - Isolated git worktree / scratch copy per editing worker + conflict detection
 * - Per-agent controls (pause, stop, retry, reassign model) & global controls (pause/resume/stop all/undo)
 */

export const swarmStatusSchema = z.enum([
  "planning",
  "awaiting_approval",
  "running",
  "paused",
  "integrating",
  "completed",
  "failed",
  "cancelled",
]);
export type SwarmStatus = z.infer<typeof swarmStatusSchema>;

export const swarmWorkerStatusSchema = z.enum([
  "queued",
  "running",
  "waiting",
  "paused",
  "done",
  "failed",
  "blocked",
  "cancelled",
]);
export type SwarmWorkerStatus = z.infer<typeof swarmWorkerStatusSchema>;

export const swarmApprovalModeSchema = z.enum(["confirm", "auto-approve"]);
export type SwarmApprovalMode = z.infer<typeof swarmApprovalModeSchema>;

export const swarmTaskSpecSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  agent: z.string().min(1),
  dependsOn: z.array(z.string()),
  expectedFiles: z.array(z.string()),
  acceptanceCheck: z.string().optional(),
});
export type SwarmTaskSpec = z.infer<typeof swarmTaskSpecSchema>;

export const swarmWorkerStateSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  description: z.string(),
  agent: z.string(),
  dependsOn: z.array(z.string()),
  expectedFiles: z.array(z.string()),
  acceptanceCheck: z.string().optional(),
  status: swarmWorkerStatusSchema,
  model: z.string().optional(),
  provider: z.string().optional(),
  currentAction: z.string().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  elapsedMs: z.number().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  requests: z.number().int().nonnegative(),
  retries: z.number().int().nonnegative(),
  filesTouched: z.array(z.string()),
  summary: z.string().optional(),
  error: z.string().optional(),
  diff: z.string().optional(),
  logs: z.array(z.string()),
});
export type SwarmWorkerState = z.infer<typeof swarmWorkerStateSchema>;

export const swarmMergeConflictSchema = z.object({
  filePath: z.string(),
  workerIds: z.array(z.string()),
  reason: z.string(),
  patchPreview: z.string().optional(),
});
export type SwarmMergeConflict = z.infer<typeof swarmMergeConflictSchema>;

export const swarmBudgetSchema = z.object({
  maxRequests: z.number().int().min(1).max(500),
  maxTokens: z.number().int().min(1000).max(5_000_000),
  maxDurationMs: z.number().int().min(5_000).max(3_600_000),
});
export type SwarmBudget = z.infer<typeof swarmBudgetSchema>;

export const swarmRunStateSchema = z.object({
  swarmId: z.string(),
  sessionId: z.string(),
  cwd: z.string(),
  goal: z.string(),
  status: swarmStatusSchema,
  approvalMode: swarmApprovalModeSchema,
  createdAt: z.string(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  elapsedMs: z.number().nonnegative(),
  maxConcurrency: z.number().int().min(1).max(8),
  currentConcurrency: z.number().int().min(1).max(8),
  rateLimitHits: z.number().int().nonnegative(),
  preSwarmCheckpointId: z.string().optional(),
  budget: swarmBudgetSchema,
  budgetUsed: z.object({
    requests: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
  }),
  budgetPausedReason: z.string().optional(),
  fileConflictWarnings: z.array(z.string()),
  mergeConflicts: z.array(swarmMergeConflictSchema),
  workers: z.array(swarmWorkerStateSchema),
  combinedDiff: z.string(),
  finalSummary: z.string().optional(),
  verification: verifyRunResultSchema.nullable().optional(),
});
export type SwarmRunState = z.infer<typeof swarmRunStateSchema>;

export const startSwarmInputSchema = z.object({
  sessionId: z.string().min(1),
  goal: z.string().min(1),
  approvalMode: swarmApprovalModeSchema.optional(),
  maxConcurrency: z.number().int().min(1).max(8).optional(),
  budget: swarmBudgetSchema.partial().optional(),
  /** Tugas DAG eksplisit (opsional; bila absen, orchestrator menyusun otomatis). */
  tasks: z.array(swarmTaskSpecSchema).optional(),
});
export type StartSwarmInput = z.infer<typeof startSwarmInputSchema>;

export const approveSwarmInputSchema = z.object({
  tasks: z.array(swarmTaskSpecSchema).optional(),
  maxConcurrency: z.number().int().min(1).max(8).optional(),
});
export type ApproveSwarmInput = z.infer<typeof approveSwarmInputSchema>;

export const swarmWorkerActionInputSchema = z.object({
  action: z.enum(["pause", "resume", "stop", "retry", "reassign"]),
  model: z.string().optional(),
});
export type SwarmWorkerActionInput = z.infer<typeof swarmWorkerActionInputSchema>;

export const listSwarmsResultSchema = z.object({
  swarms: z.array(swarmRunStateSchema),
});
export type ListSwarmsResult = z.infer<typeof listSwarmsResultSchema>;
