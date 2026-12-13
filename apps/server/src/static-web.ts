import type { MiddlewareHandler } from "hono";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { isPathUnderRoots } from "./config.js";
import { notFoundError } from "./errors.js";

/**
 * Penyajian statis hasil build web (apps/web/dist) dari origin server yang
 * sama — halaman Electron dimuat tanpa token. Hanya GET/HEAD non-/v1 yang
 * dilayani di sini; /v1/* tetap di belakang auth dan router JSON.
 * Traversal dicegah dengan resolve + cek prefix root; di luar root -> 404.
 * SPA fallback ke index.html bila file tidak cocok (dan index.html ada).
 * webDistDir tidak ada -> 404 JSON seperti sebelumnya, tidak crash boot.
 */

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

function cacheControlFor(webDistDir: string, filePath: string): string {
  const rel = filePath.slice(resolve(webDistDir).length);
  if (rel.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  return "no-cache";
}

async function readFileIfExists(path: string): Promise<Buffer | undefined> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return undefined;
    return await readFile(path);
  } catch {
    return undefined;
  }
}

export function createStaticWebMiddleware(webDistDir: string): MiddlewareHandler {
  const root = resolve(webDistDir);

  return async (c, next) => {
    const method = c.req.method;
    if (method !== "GET" && method !== "HEAD") {
      await next();
      return;
    }

    const url = new URL(c.req.url);
    const pathname = url.pathname;
    if (pathname.startsWith("/v1/") || pathname === "/v1") {
      await next();
      return;
    }

    const decoded = safeDecode(pathname);
    const requested = decoded === "/" ? "/index.html" : decoded;
    const candidate = resolve(join(root, `.${requested}`));

    if (!isPathUnderRoots(candidate, [root])) {
      throw notFoundError("File tidak ditemukan");
    }

    const bytes = await readFileIfExists(candidate);
    if (bytes !== undefined) {
      return serveBytes(c, bytes, candidate, cacheControlFor(root, candidate), method === "HEAD");
    }

    // SPA fallback: rute tanpa file cocok -> index.html bila ada.
    const indexPath = join(root, "index.html");
    const indexBytes = await readFileIfExists(indexPath);
    if (indexBytes !== undefined) {
      return serveBytes(c, indexBytes, indexPath, "no-cache", method === "HEAD");
    }

    throw notFoundError("File tidak ditemukan");
  };
}

function safeDecode(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

function serveBytes(
  c: { body(data: ArrayBuffer | Uint8Array | string, status?: number, headers?: Record<string, string>): Response;
    header(name: string, value: string): void },
  bytes: Buffer,
  filePath: string,
  cacheControl: string,
  headOnly: boolean,
): Response {
  c.header("content-type", contentTypeFor(filePath));
  c.header("cache-control", cacheControl);
  c.header("content-length", String(bytes.byteLength));
  if (headOnly) return c.body(new Uint8Array(0), 200);
  return c.body(new Uint8Array(bytes), 200);
}
