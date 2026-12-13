import { z } from "zod";

/**
 * Kontrak kualitas hasil kerja agent:
 * - Plan Mode approve-to-execute
 * - Auto-Verify (deteksi & jalankan test/lint/build/typecheck)
 * - Project Context Files (CLAUDE.md & AGENTS.md)
 * - Cross-Session Memory (markdown per proyek & global)
 * - User Hooks (before_tool, after_edit, on_finish, on_error)
 * - Isolated Subagent runner (explorer, planner, reviewer)
 */

/* ---- Auto-Verify ---- */

export const verifyCheckResultSchema = z.object({
  command: z.string(),
  ok: z.boolean(),
  exitCode: z.number().int().nullable(),
  output: z.string(),
  durationMs: z.number().int().nonnegative(),
});
export type VerifyCheckResult = z.infer<typeof verifyCheckResultSchema>;

export const verifyRunResultSchema = z.object({
  cwd: z.string(),
  passed: z.boolean(),
  ranAt: z.string(),
  checks: z.array(verifyCheckResultSchema),
});
export type VerifyRunResult = z.infer<typeof verifyRunResultSchema>;

export const projectVerifyConfigSchema = z.object({
  cwd: z.string(),
  enabled: z.boolean().default(false),
  commands: z.array(z.string()),
  detectedCommands: z.array(z.string()),
  maxRetries: z.number().int().min(0).max(5).default(2),
});
export type ProjectVerifyConfig = z.infer<typeof projectVerifyConfigSchema>;

/* ---- Project Context Files (CLAUDE.md / AGENTS.md) ---- */

export const contextFileEntrySchema = z.object({
  path: z.string(),
  name: z.enum(["CLAUDE.md", "AGENTS.md"]),
  scope: z.enum(["project", "parent", "user"]),
  content: z.string(),
});
export type ContextFileEntry = z.infer<typeof contextFileEntrySchema>;

export const projectContextFilesResultSchema = z.object({
  cwd: z.string(),
  files: z.array(contextFileEntrySchema),
});
export type ProjectContextFilesResult = z.infer<typeof projectContextFilesResultSchema>;

/* ---- Cross-Session Memory ---- */

export const memoryScopeSchema = z.enum(["global", "project"]);
export type MemoryScope = z.infer<typeof memoryScopeSchema>;

export const memoryEntrySchema = z.object({
  id: z.string(),
  scope: memoryScopeSchema,
  title: z.string(),
  content: z.string(),
  filePath: z.string(),
  updatedAt: z.string(),
});
export type MemoryEntry = z.infer<typeof memoryEntrySchema>;

export const listMemoriesResultSchema = z.object({
  memories: z.array(memoryEntrySchema),
});
export type ListMemoriesResult = z.infer<typeof listMemoriesResultSchema>;

export const saveMemoryInputSchema = z.object({
  id: z.string().optional(),
  scope: memoryScopeSchema,
  cwd: z.string().optional(),
  title: z.string().min(1).max(120),
  content: z.string().min(1),
});
export type SaveMemoryInput = z.infer<typeof saveMemoryInputSchema>;

/* ---- User Hooks ---- */

export const hookEventTypeSchema = z.enum([
  "before_tool",
  "after_edit",
  "on_finish",
  "on_error",
]);
export type HookEventType = z.infer<typeof hookEventTypeSchema>;

export const userHookSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(80),
  event: hookEventTypeSchema,
  command: z.string().min(1),
  matcher: z.string().optional(),
  enabled: z.boolean().default(true),
  cwd: z.string().optional(),
});
export type UserHook = z.infer<typeof userHookSchema>;

export const saveUserHookInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(80),
  event: hookEventTypeSchema,
  command: z.string().min(1),
  matcher: z.string().optional(),
  enabled: z.boolean().default(true),
  cwd: z.string().optional(),
});
export type SaveUserHookInput = z.infer<typeof saveUserHookInputSchema>;

export const hookExecutionLogSchema = z.object({
  hookId: z.string(),
  hookName: z.string(),
  event: hookEventTypeSchema,
  ok: z.boolean(),
  blocked: z.boolean(),
  exitCode: z.number().int().nullable(),
  output: z.string(),
  ranAt: z.string(),
});
export type HookExecutionLog = z.infer<typeof hookExecutionLogSchema>;

export const listHooksResultSchema = z.object({
  hooks: z.array(userHookSchema),
  recentRuns: z.array(hookExecutionLogSchema),
});
export type ListHooksResult = z.infer<typeof listHooksResultSchema>;

/* ---- Isolated Subagents ---- */

export const subagentRoleSchema = z.enum(["explorer", "planner", "reviewer"]);
export type SubagentRole = z.infer<typeof subagentRoleSchema>;

export const runSubagentInputSchema = z.object({
  role: subagentRoleSchema,
  prompt: z.string().min(1),
});
export type RunSubagentInput = z.infer<typeof runSubagentInputSchema>;

export const runSubagentResultSchema = z.object({
  role: subagentRoleSchema,
  summary: z.string(),
  durationMs: z.number().int().nonnegative(),
  ok: z.boolean(),
});
export type RunSubagentResult = z.infer<typeof runSubagentResultSchema>;
