import { z } from "zod";

export const workspaceFolderSchema = z.object({
  path: z.string(),
  name: z.string(),
  isGit: z.boolean(),
  branch: z.string().optional(),
});
export type WorkspaceFolder = z.infer<typeof workspaceFolderSchema>;

export const listWorkspacesResultSchema = z.object({
  workspaces: z.array(workspaceFolderSchema),
  allowedRoots: z.array(z.string()),
});
export type ListWorkspacesResult = z.infer<typeof listWorkspacesResultSchema>;

export const gitChangedFileSchema = z.object({
  path: z.string(),
  status: z.enum(["M", "A", "D", "R", "?"]),
  staged: z.boolean(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
});
export type GitChangedFile = z.infer<typeof gitChangedFileSchema>;

export const gitStatusResultSchema = z.object({
  isGit: z.boolean(),
  branch: z.string().optional(),
  files: z.array(gitChangedFileSchema),
});
export type GitStatusResult = z.infer<typeof gitStatusResultSchema>;

export const gitDiffResultSchema = z.object({
  path: z.string(),
  diff: z.string(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  isBinary: z.boolean().optional(),
});
export type GitDiffResult = z.infer<typeof gitDiffResultSchema>;

export interface FileTreeNode {
  name: string;
  path: string;
  kind: "file" | "dir";
  gitStatus?: "M" | "A" | "D" | "R" | "?" | undefined;
  children?: FileTreeNode[] | undefined;
}

export const fileTreeNodeSchema: z.ZodType<FileTreeNode> = z.lazy(() =>
  z.object({
    name: z.string(),
    path: z.string(),
    kind: z.enum(["file", "dir"]),
    gitStatus: z.enum(["M", "A", "D", "R", "?"]).optional(),
    children: z.array(fileTreeNodeSchema).optional(),
  }),
);

export const fileTreeResultSchema = z.object({
  cwd: z.string(),
  entries: z.array(fileTreeNodeSchema),
  truncated: z.boolean().optional(),
});
export type FileTreeResult = z.infer<typeof fileTreeResultSchema>;

export const fileContentResultSchema = z.object({
  path: z.string(),
  content: z.string(),
  size: z.number().int().nonnegative(),
  truncated: z.boolean().optional(),
  isBinary: z.boolean().optional(),
});
export type FileContentResult = z.infer<typeof fileContentResultSchema>;

export const claudeConfigSummarySchema = z.object({
  permissions: z.object({
    defaultMode: z.string().optional(),
    allow: z.array(z.string()),
    deny: z.array(z.string()),
  }),
  mcpServers: z.array(
    z.object({
      name: z.string(),
      command: z.string().optional(),
      url: z.string().optional(),
      scope: z.string(),
    }),
  ),
  skills: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      scope: z.string(),
    }),
  ),
  claudeMdFiles: z.array(z.string()),
  language: z.string().optional(),
});
export type ClaudeConfigSummary = z.infer<typeof claudeConfigSummarySchema>;

export const userProfileSchema = z.object({
  username: z.string(),
});
export type UserProfile = z.infer<typeof userProfileSchema>;

export const terminalCreateResultSchema = z.object({
  terminalId: z.string(),
  cwd: z.string(),
  shell: z.string(),
});
export type TerminalCreateResult = z.infer<typeof terminalCreateResultSchema>;

export const terminalEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("data"), data: z.string() }),
  z.object({ type: z.literal("exit"), code: z.number().int().nullable() }),
]);
export type TerminalEvent = z.infer<typeof terminalEventSchema>;
