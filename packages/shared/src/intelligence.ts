import { z } from "zod";

/**
 * Kontrak Tahap 1 Intelligence:
 * - Subagents dengan definisi markdown (.agent/agents/*.md & ~/.agent/agents/*.md),
 *   allowlist tool ketat, model routing (fast | strong | <model-id>), max_turns,
 *   batas kedalaman nesting (maxDepth = 2), dan penyimpanan transkrip penuh ke Logs.
 * - Unified Slash Command System (built-in, project, global, skill, agent) dengan
 *   argument-hint, allowed-tools, model override, usage guide, dan saran command tak dikenal.
 */

/* ---- Subagents ---- */

export const agentSourceSchema = z.enum(["built-in", "global", "project"]);
export type AgentSource = z.infer<typeof agentSourceSchema>;

export const agentDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  tools: z.array(z.string()),
  model: z.string().optional(),
  maxTurns: z.number().int().min(1).max(100),
  source: agentSourceSchema,
  filePath: z.string().optional(),
  systemPrompt: z.string(),
});
export type AgentDefinition = z.infer<typeof agentDefinitionSchema>;

export const listAgentsResultSchema = z.object({
  agents: z.array(agentDefinitionSchema),
});
export type ListAgentsResult = z.infer<typeof listAgentsResultSchema>;

export const spawnAgentInputSchema = z.object({
  agent: z.string().min(1),
  task: z.string().min(1),
  depth: z.number().int().nonnegative().optional(),
  maxDepth: z.number().int().min(1).max(5).optional(),
  maxSummaryTokens: z.number().int().min(50).max(4000).optional(),
  modelOverride: z.string().optional(),
});
export type SpawnAgentInput = z.infer<typeof spawnAgentInputSchema>;

export const spawnAgentResultSchema = z.object({
  id: z.string(),
  agent: z.string(),
  task: z.string(),
  ok: z.boolean(),
  summary: z.string(),
  model: z.string().optional(),
  turnsUsed: z.number().int().nonnegative(),
  depth: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
  blockedTools: z.array(
    z.object({
      toolName: z.string(),
      reason: z.string(),
    }),
  ),
  transcriptLogId: z.string().optional(),
  transcriptChars: z.number().int().nonnegative(),
  error: z.string().optional(),
});
export type SpawnAgentResult = z.infer<typeof spawnAgentResultSchema>;

/* ---- Unified Slash Command System ---- */

export const slashCommandSourceSchema = z.enum([
  "built-in",
  "project",
  "global",
  "skill",
  "agent",
]);
export type SlashCommandSource = z.infer<typeof slashCommandSourceSchema>;

export const unifiedSlashCommandSchema = z.object({
  name: z.string().min(1),
  trigger: z.string().min(1),
  description: z.string(),
  source: slashCommandSourceSchema,
  argumentHint: z.string().optional(),
  allowedTools: z.array(z.string()).optional(),
  model: z.string().optional(),
  filePath: z.string().optional(),
  usage: z.string().optional(),
});
export type UnifiedSlashCommand = z.infer<typeof unifiedSlashCommandSchema>;

export const listUnifiedCommandsResultSchema = z.object({
  commands: z.array(unifiedSlashCommandSchema),
});
export type ListUnifiedCommandsResult = z.infer<typeof listUnifiedCommandsResultSchema>;

export const resolveSlashCommandInputSchema = z.object({
  cwd: z.string().min(1),
  rawInput: z.string().min(1),
});
export type ResolveSlashCommandInput = z.infer<typeof resolveSlashCommandInputSchema>;

export const resolveSlashCommandResultSchema = z.object({
  status: z.enum(["builtin", "prompt", "skill", "agent", "usage", "unknown"]),
  commandName: z.string(),
  args: z.string(),
  source: slashCommandSourceSchema.optional(),
  prompt: z.string().optional(),
  allowedTools: z.array(z.string()).optional(),
  model: z.string().optional(),
  agentName: z.string().optional(),
  skillName: z.string().optional(),
  usage: z.string().optional(),
  message: z.string().optional(),
  suggestions: z.array(z.string()).optional(),
});
export type ResolveSlashCommandResult = z.infer<typeof resolveSlashCommandResultSchema>;
