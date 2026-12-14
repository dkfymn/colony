import { z } from "zod";

/**
 * Kontrak status & model 9Router (Fase 2A).
 *
 * Seluruh bentuk JSON polos. Token 9Router TIDAK PERNAH menjadi field di
 * sini: klien hanya menerima `tokenConfigured: boolean`. Base URL dan
 * alias model dibaca server dari ~/.claude/settings.json (blok env).
 */

/** Mapping alias model -> ID model router. Field absen = alias tak dikonfigurasi. */
export const routerAliasesSchema = z.object({
  opus: z.string().optional(),
  sonnet: z.string().optional(),
  haiku: z.string().optional(),
  fable: z.string().optional(),
});
export type RouterAliases = z.infer<typeof routerAliasesSchema>;

/** Input pembaruan alias sebagian: hanya field yang ada diubah; string wajib non-kosong. */
export const updateRouterAliasesInputSchema = z.object({
  opus: z.string().min(1).optional(),
  sonnet: z.string().min(1).optional(),
  haiku: z.string().min(1).optional(),
  fable: z.string().min(1).optional(),
});
export type UpdateRouterAliasesInput = z.infer<typeof updateRouterAliasesInputSchema>;

/**
 * Status koneksi 9Router. `online:false` selalu disertai `latencyMs:null`
 * dan `error` generik aman (tanpa token, tanpa header). `aliases` selalu
 * dibaca segar dari file settings, online maupun offline.
 */
export const routerStatusSchema = z.object({
  online: z.boolean(),
  baseUrl: z.string(),
  latencyMs: z.number().nullable(),
  tokenConfigured: z.boolean(),
  aliases: routerAliasesSchema,
  error: z.string().optional(),
});
export type RouterStatus = z.infer<typeof routerStatusSchema>;

/** Satu model dari GET /v1/models router (owned_by -> ownedBy). */
export const routerModelSchema = z.object({
  id: z.string(),
  ownedBy: z.string().optional(),
});
export type RouterModel = z.infer<typeof routerModelSchema>;

/** Hasil daftar model: alias segar + daftar model (hasil cache 30s di server) + waktu fetch. */
export const listModelsResultSchema = z.object({
  aliases: routerAliasesSchema,
  models: z.array(routerModelSchema),
  fetchedAt: z.string(),
});
export type ListModelsResult = z.infer<typeof listModelsResultSchema>;

/** Hasil akhir alias setelah pembaruan parsial ditulis ke settings.json. */
export const updateRouterAliasesResultSchema = z.object({
  aliases: routerAliasesSchema,
});
export type UpdateRouterAliasesResult = z.infer<typeof updateRouterAliasesResultSchema>;

/**
 * Hasil greeting dinamis dari 9Router saat aplikasi dibuka.
 * Tidak pernah memakai teks hardcode acak: bila 9Router offline/error,
 * `ok: false` + `error` dikembalikan agar langsung menjadi penanda status.
 */
export const welcomeGreetingResultSchema = z.object({
  ok: z.boolean(),
  greeting: z.string().optional(),
  model: z.string().optional(),
  latencyMs: z.number().nullable().optional(),
  error: z.string().optional(),
});
export type WelcomeGreetingResult = z.infer<typeof welcomeGreetingResultSchema>;
