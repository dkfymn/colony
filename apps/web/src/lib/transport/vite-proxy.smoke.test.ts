/**
 * Smoke test jalur token lewat Vite dev proxy — dua lapis, tanpa server
 * nyata dan tanpa Claude SDK:
 *
 * 1. Assertion config nyata `apps/web/vite.config.ts`: proxy `/v1`
 *    menunjuk `http://127.0.0.1:4317` dan TIDAK menyuntik header/token
 *    apa pun (proxy entry tanpa `headers`, tanpa kredensial).
 * 2. Ephemeral: upstream HTTP kecil lokal (stub, port acak) + Vite dev
 *    server ephemeral dengan bentuk proxy yang sama persis (target
 *    diganti ke stub). `HttpBackendClient` dengan token uji sintetis
 *    memanggil `GET /v1/sessions` dan subscribe SSE lewat proxy; stub
 *    hanya menjawab 200 bila header `X-Claude-Gui-Token` cocok.
 *
 * Batas: lapis 2 tidak membuktikan target 4317 milik config nyata sedang
 * berjalan — itu dibuktikan lapis 1. Bersama-sama keduanya membuktikan
 * bentuk proxy + penerusan header token untuk token sah, tanpa
 * bergantung pada `apps/server` yang sedang jalan. Semua server/port
 * dibersihkan di `finally`.
 */
import { createServer as createUpstream } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "vite";
import type { ViteDevServer } from "vite";
import type { Server as HttpServer } from "node:http";
import type { SessionEventEnvelope } from "@claude-gui/shared";
import viteConfig from "../../../vite.config";
import { HttpBackendClient } from "./HttpBackendClient";

// Token uji sintetis khusus fixture ini; bukan kredensial nyata.
const SMOKE_TOKEN = "smoke-token";

type ProxyEntry = { target?: string; headers?: Record<string, string> };

function realProxyEntry(): ProxyEntry {
  const proxy = (viteConfig as { server?: { proxy?: unknown } }).server?.proxy;
  const entry = (proxy as Record<string, ProxyEntry> | undefined)?.["/v1"];
  if (!entry) throw new Error("vite.config.ts tidak punya proxy /v1");
  return entry;
}

describe("vite.config.ts proxy /v1 (assertion config)", () => {
  it("target http://127.0.0.1:4317, tanpa header/token hardcoded", () => {
    const entry = realProxyEntry();
    expect(entry.target).toBe("http://127.0.0.1:4317");
    expect(entry.headers).toBeUndefined();
    for (const key of Object.keys(entry)) {
      expect(key.toLowerCase()).not.toContain("token");
    }
    expect(JSON.stringify(entry).toLowerCase()).not.toContain("authorization");
  });
});

describe("smoke: HttpBackendClient lewat Vite proxy ephemeral ke upstream stub", () => {
  let viteServer: ViteDevServer | undefined;
  let upstream: HttpServer | undefined;
  const seen: { token?: string; urls: string[] } = { urls: [] };

  afterEach(async () => {
    await viteServer?.close();
    viteServer = undefined;
    if (upstream) {
      upstream.closeAllConnections?.();
      await new Promise<void>((resolve) => upstream?.close(() => resolve()));
      upstream = undefined;
    }
  });

  it("token sah diteruskan proxy: listSessions sukses dan SSE satu frame diterima", async () => {
    const envelope: SessionEventEnvelope = {
      sessionId: "s-1",
      seq: 1,
      event: {
        type: "permission_resolved",
        toolUseID: "toolu_smoke",
        decision: { behavior: "allow" },
      },
    } as SessionEventEnvelope;

    upstream = createUpstream((req, res) => {
      const token = req.headers["x-claude-gui-token"];
      seen.token = Array.isArray(token) ? token[0] : token;
      seen.urls.push(req.url ?? "");
      if (token !== SMOKE_TOKEN) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "UNAUTHORIZED", message: "token tidak sah" } }));
        return;
      }
      if (req.method === "GET" && req.url === "/v1/sessions") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ sessions: [] }));
        return;
      }
      if (req.method === "GET" && req.url?.startsWith("/v1/sessions/s-1/events")) {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        });
        res.end(`: connected\n\ndata: ${JSON.stringify(envelope)}\n\n`);
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "route stub tidak ada" } }));
    });
    await new Promise<void>((resolve) => upstream?.listen(0, "127.0.0.1", resolve));
    const upstreamPort = (upstream.address() as AddressInfo).port;
    const upstreamOrigin = `http://127.0.0.1:${upstreamPort}`;

    // Bentuk proxy sama dengan config nyata; hanya target diganti stub.
    const entry = realProxyEntry();
    viteServer = await createServer({
      root: fileURLToPath(new URL("../../../", import.meta.url)),
      configFile: false,
      logLevel: "silent",
      plugins: [],
      server: {
        host: "127.0.0.1",
        port: 0,
        strictPort: false,
        proxy: {
          "/v1": {
            target: upstreamOrigin,
            changeOrigin: entry.target !== undefined && entry.target !== upstreamOrigin,
          },
        },
      },
    });
    await viteServer!.listen();
    const vitePort = (viteServer!.httpServer!.address() as AddressInfo).port;
    const proxyBase = `http://127.0.0.1:${vitePort}`;

    const client = new HttpBackendClient({ baseUrl: proxyBase, token: SMOKE_TOKEN });

    const listed = await client.listSessions();
    expect(listed).toEqual({ sessions: [] });
    expect(seen.token).toBe(SMOKE_TOKEN);
    expect(seen.urls).toContain("/v1/sessions");

    const received: SessionEventEnvelope[] = [];
    const unsub = client.subscribeEvents("s-1", (e) => received.push(e));
    try {
      await vi.waitFor(() => expect(received).toHaveLength(1), { timeout: 10_000 });
      expect(received[0]?.event.type).toBe("permission_resolved");
    } finally {
      unsub();
    }
  }, 30_000);
});
