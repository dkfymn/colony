import type { MiddlewareHandler } from "hono";
import { timingSafeEqual } from "node:crypto";
import type { ServerConfig } from "./config.js";
import { forbiddenOriginError, unauthorizedError } from "./errors.js";

export const TOKEN_HEADER = "x-claude-gui-token";

/**
 * Skema auth server lokal:
 *  - Token per-launch wajib pada SEMUA route (termasuk /v1/health) lewat
 *    header X-Claude-Gui-Token, dibandingkan timingSafeEqual.
 *  - Origin: bila header Origin ada, harus masuk allowlist konfigurasi
 *    (dev 5173 + origin server sendiri + env tambahan), selain itu 403.
 *    Request tanpa Origin (curl/SSE lokal bertoken) diizinkan hanya bila
 *    token valid — urutan cek: Origin dulu (403), baru token (401), sehingga
 *    halaman web asing mendapat 403 yang jelas meski tanpa token.
 * Token per-launch ini berbeda dari token 9Router di ~/.claude/settings.json:
 * token 9Router dibaca KHUSUS server (router-client.ts) dan hanya dipakai
 * sebagai header Authorization Bearer ke 9Router; ia tidak pernah dilog
 * atau dikirim ke klien (response status hanya membawa tokenConfigured).
 */
export function createAuthMiddleware(config: ServerConfig): MiddlewareHandler {
  const expected = Buffer.from(config.token, "utf8");
  const allowed = new Set(config.allowedOrigins);

  return async (c, next) => {
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== "" && !allowed.has(origin)) {
      throw forbiddenOriginError(`Origin ${origin} tidak diizinkan`);
    }

    const presentedRaw = c.req.header(TOKEN_HEADER);
    const presented = Buffer.from(presentedRaw ?? "", "utf8");
    const lengthOk = presented.length === expected.length;
    // timingSafeEqual butuh panjang sama; samakan dengan buffer harapan
    // agar perbandingan waktunya tetap tidak bocor panjang token.
    const candidate = lengthOk ? presented : Buffer.alloc(expected.length);
    const equal = timingSafeEqual(candidate, expected);
    if (!lengthOk || !equal) {
      throw unauthorizedError();
    }

    await next();
  };
}
