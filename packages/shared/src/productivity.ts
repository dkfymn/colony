import { z } from "zod";

/**
 * Kontrak P3: Productivity & GUI
 * - @ References (file, folder, url, git-diff, terminal-last)
 * - Image Input & deteksi kapabilitas vision model
 * - Custom Slash Commands (.agent/commands/*.md) & On-Demand Skills
 * - Per-Hunk Git Diff Accept / Reject
 * - Transparent Logs (redacted requests, tool calls, outputs, timings, export JSON)
 */

/* ---- Image Input & Vision Capability ---- */

export const imageMediaTypeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
export type ImageMediaType = z.infer<typeof imageMediaTypeSchema>;

export const imageAttachmentSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  mediaType: imageMediaTypeSchema,
  dataBase64: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
});
export type ImageAttachment = z.infer<typeof imageAttachmentSchema>;

/**
 * Heuristik ringan apakah ID model mendukung input gambar (vision).
 * Mengembalikan false untuk model teks-saja yang umum di combo gratis agar UI
 * bisa memberi peringatan jelas sebelum pengguna mengirim screenshot.
 */
export function modelSupportsVision(modelId: string | undefined): boolean {
  if (!modelId || !modelId.trim()) return true;
  const m = modelId.toLowerCase();
  if (
    /(-vl\b|vision|claude-|gpt-4o|gpt-4\.1|gpt-5|gemini-|pixtral|llava|grok-2-vision|o3|o4-mini|sonnet|opus|haiku)/i.test(
      m,
    )
  ) {
    // Pastikan bukan varian text-only eksplisit
    if (/(deepseek|codestral|coder|starcoder|qwen2\.5-coder|qwen3-coder)/i.test(m)) {
      return false;
    }
    return true;
  }
  if (
    /(deepseek|qwen.*coder|codestral|llama-3\.1|llama-3\.2-1b|llama-3\.2-3b|llama-3\.3|mistral-nemo|mixtral|glm-4|kimi|minimax|r1\b|nemotron|gemma-2)/i.test(
      m,
    )
  ) {
    return false;
  }
  return true;
}

/* ---- @ References ---- */

export const atReferenceKindSchema = z.enum([
  "file",
  "folder",
  "url",
  "git-diff",
  "terminal-last",
]);
export type AtReferenceKind = z.infer<typeof atReferenceKindSchema>;

export const resolveReferenceInputSchema = z.object({
  cwd: z.string().min(1),
  kind: atReferenceKindSchema,
  target: z.string().optional(),
  maxBytes: z.number().int().min(1024).max(128_000).optional(),
});
export type ResolveReferenceInput = z.infer<typeof resolveReferenceInputSchema>;

export const resolveReferenceResultSchema = z.object({
  kind: atReferenceKindSchema,
  label: z.string(),
  boundaryStart: z.string(),
  boundaryEnd: z.string(),
  content: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  truncated: z.boolean(),
  warning: z.string().optional(),
});
export type ResolveReferenceResult = z.infer<typeof resolveReferenceResultSchema>;

/* ---- Custom Slash Commands & On-Demand Skills ---- */

export const slashCommandItemSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  filePath: z.string(),
  scope: z.enum(["project", "global"]),
  hasArguments: z.boolean(),
});
export type SlashCommandItem = z.infer<typeof slashCommandItemSchema>;

export const onDemandSkillItemSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  dirPath: z.string(),
  skillFile: z.string(),
  scope: z.enum(["project", "global"]),
  scripts: z.array(z.string()),
});
export type OnDemandSkillItem = z.infer<typeof onDemandSkillItemSchema>;

export const listCommandsAndSkillsResultSchema = z.object({
  commands: z.array(slashCommandItemSchema),
  skills: z.array(onDemandSkillItemSchema),
});
export type ListCommandsAndSkillsResult = z.infer<typeof listCommandsAndSkillsResultSchema>;

export const expandCommandInputSchema = z.object({
  cwd: z.string().min(1),
  commandName: z.string().min(1),
  args: z.string().optional(),
});
export type ExpandCommandInput = z.infer<typeof expandCommandInputSchema>;

export const expandCommandResultSchema = z.object({
  name: z.string(),
  prompt: z.string(),
  filePath: z.string(),
});
export type ExpandCommandResult = z.infer<typeof expandCommandResultSchema>;

export const loadSkillInputSchema = z.object({
  cwd: z.string().min(1),
  skillName: z.string().min(1),
});
export type LoadSkillInput = z.infer<typeof loadSkillInputSchema>;

export const loadSkillResultSchema = z.object({
  name: z.string(),
  instructions: z.string(),
  scripts: z.array(z.string()),
  dirPath: z.string(),
});
export type LoadSkillResult = z.infer<typeof loadSkillResultSchema>;

/* ---- Per-Hunk Git Diff Action ---- */

export const gitHunkActionInputSchema = z.object({
  cwd: z.string().min(1),
  path: z.string().min(1),
  hunkIndex: z.number().int().nonnegative(),
  action: z.enum(["accept", "reject"]),
});
export type GitHunkActionInput = z.infer<typeof gitHunkActionInputSchema>;

export const gitHunkActionResultSchema = z.object({
  ok: z.boolean(),
  path: z.string(),
  hunkIndex: z.number().int().nonnegative(),
  action: z.enum(["accept", "reject"]),
});
export type GitHunkActionResult = z.infer<typeof gitHunkActionResultSchema>;

/* ---- Transparent Logs ---- */

export const transparentLogKindSchema = z.enum([
  "request",
  "response",
  "tool_call",
  "tool_result",
  "subagent",
  "fallback",
  "verify",
  "hook",
  "error",
]);
export type TransparentLogKind = z.infer<typeof transparentLogKindSchema>;

export const transparentLogEntrySchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  timestamp: z.string(),
  kind: transparentLogKindSchema,
  title: z.string(),
  model: z.string().optional(),
  toolName: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  isError: z.boolean().optional(),
  payload: z.unknown(),
});
export type TransparentLogEntry = z.infer<typeof transparentLogEntrySchema>;

export const listTransparentLogsResultSchema = z.object({
  sessionId: z.string(),
  entries: z.array(transparentLogEntrySchema),
});
export type ListTransparentLogsResult = z.infer<typeof listTransparentLogsResultSchema>;
