import { z } from "zod";

/**
 * Kontrak GitHub Skill Discovery + Gerbang Keamanan Wajib NVIDIA SkillSpector.
 */

export const skillTrustLevelSchema = z.enum(["local", "verified", "community", "unknown"]);
export type SkillTrustLevel = z.infer<typeof skillTrustLevelSchema>;

export const skillScanVerdictSchema = z.enum(["clean", "warn", "block"]);
export type SkillScanVerdict = z.infer<typeof skillScanVerdictSchema>;

export const skillScanStageSchema = z.enum(["full", "static-only", "failed"]);
export type SkillScanStage = z.infer<typeof skillScanStageSchema>;

export const skillFindingSeveritySchema = z.enum(["critical", "high", "medium", "low", "info"]);
export type SkillFindingSeverity = z.infer<typeof skillFindingSeveritySchema>;

export const skillScanFindingSchema = z.object({
  ruleId: z.string(),
  severity: skillFindingSeveritySchema,
  title: z.string(),
  message: z.string(),
  filePath: z.string().optional(),
  line: z.number().int().positive().optional(),
  source: z.enum(["skillspector", "defense-in-depth"]),
  evidence: z.string().optional(),
});
export type SkillScanFinding = z.infer<typeof skillScanFindingSchema>;

export const skillScanReportSchema = z.object({
  scanner: z.literal("nvidia-skillspector"),
  toolVersion: z.string(),
  scannedAt: z.string(),
  commitSha: z.string(),
  contentHash: z.string(),
  stage: skillScanStageSchema,
  verdict: skillScanVerdictSchema,
  riskScore: z.number().min(0).max(100),
  recommendation: z.enum(["SAFE", "CAUTION", "DO_NOT_INSTALL", "ERROR"]),
  maxIssueSeverity: z.enum(["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  executionSuccessful: z.boolean(),
  isComplete: z.boolean(),
  hasExecutableScripts: z.boolean(),
  llmRequested: z.boolean(),
  llmAvailable: z.boolean(),
  llmModelUsed: z.string().optional(),
  llmError: z.string().optional(),
  licenseWarning: z.string().optional(),
  findings: z.array(skillScanFindingSchema),
  defenseInDepthFindings: z.array(skillScanFindingSchema),
  cached: z.boolean().default(false),
  autoInstallAllowed: z.boolean(),
});
export type SkillScanReport = z.infer<typeof skillScanReportSchema>;

export const skillSpectorHealthSchema = z.object({
  installed: z.boolean(),
  binaryPath: z.string(),
  version: z.string().optional(),
  pythonVersion: z.string().optional(),
  error: z.string().optional(),
  installHint: z.string(),
});
export type SkillSpectorHealth = z.infer<typeof skillSpectorHealthSchema>;

export const githubSkillCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  repoFullName: z.string(),
  repoUrl: z.string(),
  commitSha: z.string(),
  skillSubpath: z.string(),
  description: z.string(),
  license: z.string().optional(),
  licenseCompatible: z.boolean(),
  stars: z.number().int().nonnegative(),
  lastCommitAt: z.string(),
  hasReadme: z.boolean(),
  sizeKb: z.number().nonnegative(),
  hasBinaryFiles: z.boolean(),
  files: z.array(z.string()),
  matchReason: z.string(),
  rankScore: z.number(),
  trustLevel: skillTrustLevelSchema,
  riskScore: z.number().min(0).max(100).optional(),
  quarantineId: z.string().optional(),
  scanReport: skillScanReportSchema.optional(),
});
export type GitHubSkillCandidate = z.infer<typeof githubSkillCandidateSchema>;

export const quarantinedScriptPreviewSchema = z.object({
  path: z.string(),
  content: z.string(),
});
export type QuarantinedScriptPreview = z.infer<typeof quarantinedScriptPreviewSchema>;

export const quarantinedSkillRecordSchema = z.object({
  quarantineId: z.string(),
  name: z.string(),
  repoFullName: z.string(),
  repoUrl: z.string(),
  commitSha: z.string(),
  contentHash: z.string(),
  quarantineDir: z.string(),
  files: z.array(z.string()),
  scriptFiles: z.array(quarantinedScriptPreviewSchema),
  license: z.string().optional(),
  trustLevel: skillTrustLevelSchema,
  scanned: z.boolean(),
  scanReport: skillScanReportSchema.optional(),
  fetchedAt: z.string(),
});
export type QuarantinedSkillRecord = z.infer<typeof quarantinedSkillRecordSchema>;

export const installedExternalSkillSchema = z.object({
  id: z.string(),
  name: z.string(),
  scope: z.enum(["project", "global"]),
  cwd: z.string().optional(),
  installDir: z.string(),
  repoFullName: z.string(),
  repoUrl: z.string(),
  commitSha: z.string(),
  contentHash: z.string(),
  license: z.string().optional(),
  trustLevel: skillTrustLevelSchema,
  enabled: z.boolean(),
  installedAt: z.string(),
  updatedAt: z.string(),
  overriddenBlock: z.boolean(),
  scanReport: skillScanReportSchema,
});
export type InstalledExternalSkill = z.infer<typeof installedExternalSkillSchema>;

export const skillAuditLogEntrySchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  action: z.enum([
    "quarantine",
    "scan",
    "install",
    "override_install",
    "update",
    "disable",
    "enable",
    "uninstall",
    "reject",
  ]),
  skillName: z.string(),
  repoUrl: z.string().optional(),
  commitSha: z.string().optional(),
  contentHash: z.string().optional(),
  verdict: skillScanVerdictSchema.optional(),
  note: z.string().optional(),
});
export type SkillAuditLogEntry = z.infer<typeof skillAuditLogEntrySchema>;

export const skillDiscoverySettingsSchema = z.object({
  installMode: z.enum(["ask", "auto_verified"]).default("ask"),
  verifiedRepos: z.array(z.string()).default(["NVIDIA/skills", "anthropics/skills"]),
  hasGitHubToken: z.boolean().default(false),
});
export type SkillDiscoverySettings = z.infer<typeof skillDiscoverySettingsSchema>;

export const updateSkillDiscoverySettingsInputSchema = z.object({
  installMode: z.enum(["ask", "auto_verified"]).optional(),
  verifiedRepos: z.array(z.string()).optional(),
  githubToken: z.string().nullable().optional(),
});
export type UpdateSkillDiscoverySettingsInput = z.infer<
  typeof updateSkillDiscoverySettingsInputSchema
>;

export const skillRateLimitInfoSchema = z.object({
  remaining: z.number().int().nonnegative(),
  resetAt: z.string().optional(),
  backedOffUntil: z.string().optional(),
});
export type SkillRateLimitInfo = z.infer<typeof skillRateLimitInfoSchema>;

export const skillDiscoveryStateSchema = z.object({
  health: skillSpectorHealthSchema,
  settings: skillDiscoverySettingsSchema,
  quarantined: z.array(quarantinedSkillRecordSchema),
  installed: z.array(installedExternalSkillSchema),
  auditLog: z.array(skillAuditLogEntrySchema),
  rateLimit: skillRateLimitInfoSchema.optional(),
});
export type SkillDiscoveryState = z.infer<typeof skillDiscoveryStateSchema>;

export const discoverGitHubSkillsInputSchema = z.object({
  query: z.string().min(1).max(300),
  cwd: z.string().optional(),
  limit: z.number().int().min(1).max(10).default(3),
});
export type DiscoverGitHubSkillsInput = z.infer<typeof discoverGitHubSkillsInputSchema>;

export const discoverGitHubSkillsResultSchema = z.object({
  query: z.string(),
  queryVariants: z.array(z.string()),
  candidates: z.array(githubSkillCandidateSchema),
  cached: z.boolean(),
  offline: z.boolean(),
  rateLimited: z.boolean(),
  notice: z.string().optional(),
});
export type DiscoverGitHubSkillsResult = z.infer<typeof discoverGitHubSkillsResultSchema>;

export const quarantineSkillInputSchema = z.object({
  repoFullName: z.string().min(3),
  repoUrl: z.string().url().optional(),
  commitSha: z.string().min(7).max(64).optional(),
  skillSubpath: z.string().default(""),
  name: z.string().min(1).max(80).optional(),
  license: z.string().optional(),
  runScan: z.boolean().default(true),
});
export type QuarantineSkillInput = z.infer<typeof quarantineSkillInputSchema>;

export const activateQuarantinedSkillInputSchema = z.object({
  quarantineId: z.string().min(1),
  scope: z.enum(["project", "global"]).default("project"),
  cwd: z.string().optional(),
  approvedScripts: z.boolean().default(false),
  overrideBlock: z.boolean().default(false),
  overrideReason: z.string().max(400).optional(),
  autoInstall: z.boolean().default(false),
});
export type ActivateQuarantinedSkillInput = z.infer<typeof activateQuarantinedSkillInputSchema>;
