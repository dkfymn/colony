import { z } from "zod";

/**
 * Kontrak Artifact per-sesi (gaya Antigravity): hanya dokumen (.md / .mdx)
 * yang benar-benar dibuat atau diedit oleh agent di dalam sesi tersebut.
 */

export const sessionArtifactSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  /** Path absolut berkas artifact di disk. */
  path: z.string(),
  /** Path relatif terhadap cwd sesi (atau basename bila di luar cwd). */
  relativePath: z.string(),
  /** Judul tampilan (dari heading `# ...` pertama atau nama berkas). */
  title: z.string(),
  updatedAt: z.string(),
  exists: z.boolean(),
});
export type SessionArtifact = z.infer<typeof sessionArtifactSchema>;

export const listSessionArtifactsResultSchema = z.object({
  sessionId: z.string(),
  artifacts: z.array(sessionArtifactSchema),
});
export type ListSessionArtifactsResult = z.infer<typeof listSessionArtifactsResultSchema>;

export const sessionArtifactContentResultSchema = z.object({
  sessionId: z.string(),
  path: z.string(),
  relativePath: z.string(),
  title: z.string(),
  content: z.string(),
  size: z.number().int().nonnegative(),
});
export type SessionArtifactContentResult = z.infer<typeof sessionArtifactContentResultSchema>;
