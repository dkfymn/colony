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

/* ---- Auto Skill Selection (Progressive Disclosure) ---- */

export const skillIndexEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  tags: z.array(z.string()),
  scope: z.enum(["project", "global"]),
  dirPath: z.string(),
  skillFile: z.string(),
  scripts: z.array(z.string()),
  references: z.array(z.string()),
});
export type SkillIndexEntry = z.infer<typeof skillIndexEntrySchema>;

export const skillIndexResultSchema = z.object({
  skills: z.array(skillIndexEntrySchema),
  compactIndexText: z.string(),
  indexTokens: z.number().int().nonnegative(),
  indexBudgetTokens: z.number().int().positive(),
  truncatedCount: z.number().int().nonnegative(),
});
export type SkillIndexResult = z.infer<typeof skillIndexResultSchema>;

export const skillMatchCandidateSchema = z.object({
  name: z.string(),
  score: z.number().min(0).max(1),
  reason: z.string(),
  method: z.enum(["explicit", "keyword", "model", "override"]),
});
export type SkillMatchCandidate = z.infer<typeof skillMatchCandidateSchema>;

export const activeSkillSelectionSchema = z.object({
  skillName: z.string().nullable(),
  reason: z.string(),
  score: z.number().min(0).max(1),
  method: z.enum(["explicit", "keyword", "model", "override", "none"]),
  noMatch: z.boolean(),
  suggestDiscovery: z.boolean(),
  tokensLoaded: z.number().int().nonnegative(),
  tokenBudget: z.number().int().positive(),
  candidates: z.array(skillMatchCandidateSchema),
  taskQuery: z.string().optional(),
});
export type ActiveSkillSelection = z.infer<typeof activeSkillSelectionSchema>;

export const skillSelectionFeedbackSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  sessionId: z.string(),
  cwd: z.string(),
  action: z.enum(["reject", "swap"]),
  rejectedSkill: z.string().optional(),
  selectedSkill: z.string().nullable().optional(),
  taskQuery: z.string(),
});
export type SkillSelectionFeedback = z.infer<typeof skillSelectionFeedbackSchema>;

export const selectSkillsInputSchema = z.object({
  cwd: z.string().min(1),
  prompt: z.string().min(1),
  sessionId: z.string().optional(),
  explicitSkill: z.string().optional(),
  maxIndexTokens: z.number().int().min(200).max(16_000).optional(),
  maxSkillTokensPerTurn: z.number().int().min(200).max(16_000).optional(),
  threshold: z.number().min(0).max(1).optional(),
});
export type SelectSkillsInput = z.infer<typeof selectSkillsInputSchema>;

export const skillOverrideInputSchema = z.object({
  action: z.enum(["reject", "swap", "clear"]),
  skillName: z.string().optional(),
  swapToSkill: z.string().nullable().optional(),
  taskQuery: z.string().optional(),
});
export type SkillOverrideInput = z.infer<typeof skillOverrideInputSchema>;

export const sessionSkillStateSchema = z.object({
  sessionId: z.string(),
  autoSelectEnabled: z.boolean(),
  activeSelection: activeSkillSelectionSchema.nullable(),
  forcedSkill: z.string().nullable(),
  rejectedSkills: z.array(z.string()),
  feedbackCount: z.number().int().nonnegative(),
});
export type SessionSkillState = z.infer<typeof sessionSkillStateSchema>;
