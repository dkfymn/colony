import { z } from "zod";

/**
 * Kontrak Auto-Learn: refleksi background terstruktur, memori terverifikasi,
 * draft skill otomatis (.agent/skills-learned/), decay, dan patch perbaikan skill.
 */

export const learningTypeSchema = z.enum(["fact", "preference", "procedure", "pitfall"]);
export type LearningType = z.infer<typeof learningTypeSchema>;

export const learningScopeSchema = z.enum(["project", "global"]);
export type LearningScope = z.infer<typeof learningScopeSchema>;

export const learningStatusSchema = z.enum(["pending", "approved", "rejected", "superseded"]);
export type LearningStatus = z.infer<typeof learningStatusSchema>;

export const learningTriggerSchema = z.enum([
  "verified_task",
  "user_correction",
  "diff_rejected",
  "skill_rejected",
  "repeated_workflow",
  "post_mortem",
  "manual",
]);
export type LearningTrigger = z.infer<typeof learningTriggerSchema>;

export const learningReviewModeSchema = z.enum(["always_ask", "auto_accept"]);
export type LearningReviewMode = z.infer<typeof learningReviewModeSchema>;

export const learningSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  reviewMode: learningReviewModeSchema.default("always_ask"),
  autoAcceptConfidenceThreshold: z.number().min(0.5).max(1).default(0.85),
  decayDays: z.number().int().min(1).max(365).default(30),
  promoteDraftAfterUses: z.number().int().min(1).max(20).default(3),
});
export type LearningSettings = z.infer<typeof learningSettingsSchema>;

export const updateLearningSettingsInputSchema = learningSettingsSchema.partial();
export type UpdateLearningSettingsInput = z.infer<typeof updateLearningSettingsInputSchema>;

export const learningEvidenceSchema = z.object({
  sessionId: z.string().optional(),
  checkpointId: z.string().optional(),
  trigger: learningTriggerSchema,
  note: z.string().optional(),
});
export type LearningEvidence = z.infer<typeof learningEvidenceSchema>;

export const learningEntrySchema = z.object({
  id: z.string(),
  type: learningTypeSchema,
  scope: learningScopeSchema,
  cwd: z.string().optional(),
  title: z.string(),
  content: z.string(),
  confidence: z.number().min(0).max(1),
  status: learningStatusSchema,
  evidence: learningEvidenceSchema,
  createdAt: z.string(),
  lastUsedAt: z.string(),
  usageCount: z.number().int().nonnegative(),
  memoryId: z.string().optional(),
  skillName: z.string().optional(),
  skillPath: z.string().optional(),
  skillStatus: z.enum(["draft", "active"]).optional(),
  contradictsId: z.string().optional(),
  contradictsContent: z.string().optional(),
  decayProposed: z.boolean().optional(),
  fingerprint: z.string(),
});
export type LearningEntry = z.infer<typeof learningEntrySchema>;

export const skillPatchProposalSchema = z.object({
  id: z.string(),
  skillName: z.string(),
  skillPath: z.string(),
  cwd: z.string(),
  reason: z.string(),
  diff: z.string(),
  originalContent: z.string(),
  proposedContent: z.string(),
  status: z.enum(["pending", "approved", "rejected"]),
  createdAt: z.string(),
  sessionId: z.string().optional(),
});
export type SkillPatchProposal = z.infer<typeof skillPatchProposalSchema>;

export const autoLearnStateSchema = z.object({
  settings: learningSettingsSchema,
  pending: z.array(learningEntrySchema),
  active: z.array(learningEntrySchema),
  decayCandidates: z.array(learningEntrySchema),
  skillDrafts: z.array(learningEntrySchema),
  skillPatches: z.array(skillPatchProposalSchema),
  rejectedCount: z.number().int().nonnegative(),
});
export type AutoLearnState = z.infer<typeof autoLearnStateSchema>;

export const reviewLearningInputSchema = z.object({
  action: z.enum([
    "approve",
    "reject",
    "edit",
    "resolve_contradiction",
    "forget",
    "promote_skill",
  ]),
  title: z.string().min(1).max(160).optional(),
  content: z.string().min(1).max(1200).optional(),
  scope: learningScopeSchema.optional(),
  keep: z.enum(["new", "existing"]).optional(),
});
export type ReviewLearningInput = z.infer<typeof reviewLearningInputSchema>;

export const reviewSkillPatchInputSchema = z.object({
  action: z.enum(["approve", "reject"]),
});
export type ReviewSkillPatchInput = z.infer<typeof reviewSkillPatchInputSchema>;

export const triggerReflectionInputSchema = z.object({
  sessionId: z.string().optional(),
  cwd: z.string().min(1),
  trigger: learningTriggerSchema.default("manual"),
  summary: z.string().optional(),
  userCorrection: z.string().optional(),
  checkpointId: z.string().optional(),
  failedReason: z.string().optional(),
  fixedBy: z.string().optional(),
  activeSkillName: z.string().optional(),
  waitForResult: z.boolean().optional(),
});
export type TriggerReflectionInput = z.infer<typeof triggerReflectionInputSchema>;
