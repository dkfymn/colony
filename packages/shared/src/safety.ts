import { z } from "zod";

/**
 * Kontrak P0 — Safety & Recovery (F01–F05).
 */

export const actionClassSchema = z.enum(["read", "write", "shell", "network", "delete"]);
export type ActionClass = z.infer<typeof actionClassSchema>;

export const safetyRiskSchema = z.enum(["dangerous", "secret", "outside_workspace"]);
export type SafetyRisk = z.infer<typeof safetyRiskSchema>;

export const projectPermissionBehaviorSchema = z.enum(["always_allow", "deny"]);
export type ProjectPermissionBehavior = z.infer<typeof projectPermissionBehaviorSchema>;

export const projectPermissionRuleSchema = z.object({
  id: z.string(),
  actionClass: actionClassSchema,
  /** Nama tool atau pola perintah (mis. "Bash:npm test", "Edit", "*"). */
  pattern: z.string(),
  behavior: projectPermissionBehaviorSchema,
  createdAt: z.string(),
});
export type ProjectPermissionRule = z.infer<typeof projectPermissionRuleSchema>;

export const projectSafetyPolicySchema = z.object({
  cwd: z.string(),
  rules: z.array(projectPermissionRuleSchema),
  allowSecretFiles: z.boolean().default(false),
  allowOutsideWorkspace: z.boolean().default(false),
});
export type ProjectSafetyPolicy = z.infer<typeof projectSafetyPolicySchema>;

export const saveProjectRuleInputSchema = z.object({
  /** Opsional: aturan kini global, cwd hanya label proyek aktif. */
  cwd: z.string().optional(),
  actionClass: actionClassSchema,
  pattern: z.string().min(1),
  behavior: projectPermissionBehaviorSchema,
});
export type SaveProjectRuleInput = z.infer<typeof saveProjectRuleInputSchema>;

export const checkpointSummarySchema = z.object({
  checkpointId: z.string(),
  sessionId: z.string(),
  turnIndex: z.number().int().nonnegative(),
  timestamp: z.string(),
  prompt: z.string(),
  changedFiles: z.array(z.string()),
  restoredFrom: z.string().optional(),
});
export type CheckpointSummary = z.infer<typeof checkpointSummarySchema>;

export const listCheckpointsResultSchema = z.object({
  checkpoints: z.array(checkpointSummarySchema),
});
export type ListCheckpointsResult = z.infer<typeof listCheckpointsResultSchema>;

export const restoreCheckpointResultSchema = z.object({
  ok: z.boolean(),
  checkpointId: z.string(),
  restoredFiles: z.array(z.string()),
});
export type RestoreCheckpointResult = z.infer<typeof restoreCheckpointResultSchema>;

export const rewindModeSchema = z.enum(["chat", "code", "both"]);
export type RewindMode = z.infer<typeof rewindModeSchema>;

export const rewindSessionInputSchema = z.object({
  sessionId: z.string(),
  turnIndex: z.number().int().nonnegative(),
  mode: rewindModeSchema,
  checkpointId: z.string().optional(),
});
export type RewindSessionInput = z.infer<typeof rewindSessionInputSchema>;

export const rewindSessionResultSchema = z.object({
  ok: z.boolean(),
  mode: rewindModeSchema,
  turnIndex: z.number().int().nonnegative(),
  checkpointId: z.string().optional(),
  restoredFiles: z.array(z.string()),
});
export type RewindSessionResult = z.infer<typeof rewindSessionResultSchema>;
