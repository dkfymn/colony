import { serve } from "@hono/node-server";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { isTokenFromEnv, loadConfig, persistToken, type LoadConfigOverrides, type ServerConfig } from "./config.js";
import { createRouterClient } from "./router-client.js";
import { SessionManager } from "./session-manager.js";
import { TerminalManager } from "./terminal-manager.js";

/**
 * Entry server lokal. Bind eksklusif 127.0.0.1; token per-launch ditulis
 * ke file 0600 untuk dibaca FE lokal (lihat README.md).
 *
 * Fase 2A: `startServer()` reusable untuk Electron (port 0 = pilih OS,
 * token/allowedRoots/settingsFile/webDistDir dapat di-override). Import
 * modul ini TIDAK menjalankan main()/listen diam-diam: auto-run hanya
 * bila file ini modul utama proses.
 */

export interface StartServerOptions extends LoadConfigOverrides {
  /** Direktori cache persisten router (default: dirname(config.tokenFile) di luar test). */
  cacheDir?: string;
  /** Override opsional nama model cepat khusus untuk welcome greeting. */
  greetingModel?: string;
  /** Lewati warmup background router saat boot (default true di env test). */
  skipRouterWarmup?: boolean;
}

export interface StartedServer {
  /** Port aktual (dari server.address() bila port 0 diminta). */
  port: number;
  config: ServerConfig;
  sessions: SessionManager;
  /** Hentikan semua sesi lalu tutup HTTP server. Idempoten. */
  close(): Promise<void>;
}

export async function startServer(options?: StartServerOptions): Promise<StartedServer> {
  const config = loadConfig(process.env, options);

  // Token hanya ditulis ke file bila digenerate server (bukan override
  // options.token dan bukan dari env CLAUDE_GUI_TOKEN).
  const tokenGeneratedByServer = options?.token === undefined && !isTokenFromEnv();
  if (tokenGeneratedByServer) {
    await persistToken(config);
  }

  const isTestEnv = process.env["VITEST"] !== undefined || process.env["NODE_ENV"] === "test";
  const cacheDir = options?.cacheDir ?? (isTestEnv ? undefined : dirname(config.tokenFile));
  const greetingModel =
    options?.greetingModel ?? process.env["CLAUDE_GUI_GREETING_MODEL"]?.trim() ?? undefined;
  const router = createRouterClient({
    settingsFile: config.settingsFile,
    ...(cacheDir !== undefined ? { cacheDir } : {}),
    ...(greetingModel !== undefined && greetingModel !== "" ? { greetingModel } : {}),
  });

  const sessions = new SessionManager({
    config,
    compactionSummarizer: (args) =>
      router.completePrompt ? router.completePrompt(args) : Promise.resolve(null),
  });
  const terminals = new TerminalManager(config);
  const app = createApp({ config, sessions, terminals, router });

  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port });

  // address() masih null tepat setelah serve() (listen asinkron): tunggu
  // event listening agar port aktual (terutama port 0) benar-benar terbaca.
  await new Promise<void>((resolveListening, rejectListening) => {
    server.once("listening", () => resolveListening());
    server.once("error", (err: Error) => rejectListening(err));
  });

  const address = server.address();
  const actualPort =
    typeof address === "object" && address !== null ? address.port : config.port;

  // CRITICAL: saat port: 0 dipakai (Electron desktop), loadConfig() hanya
  // mendaftarkan http://127.0.0.1:0. Daftarkan origin port aktual sekarang
  // agar semua request POST/PUT/DELETE dari BrowserWindow tidak kena 403!
  for (const origin of [
    `http://127.0.0.1:${String(actualPort)}`,
    `http://localhost:${String(actualPort)}`,
  ]) {
    if (!config.allowedOrigins.includes(origin)) {
      config.allowedOrigins.push(origin);
    }
  }

  // Pemanasan non-blocking di background: hidrasi cache model & siapkan
  // buffer greeting selagi BrowserWindow masih memuat bundle UI.
  if (options?.skipRouterWarmup !== true && !isTestEnv) {
    router.warmup?.();
  }

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    sessions.stopAllSessions();
    sessions.close();
    terminals.closeAll();
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
    });
  };

  return { port: actualPort, config, sessions, close };
}

export async function main(): Promise<void> {
  const started = await startServer();
  console.log(
    `claude-gui server listening on http://${started.config.host}:${String(started.port)}/`,
  );
  console.log(`token file: ${started.config.tokenFile}`);

  let exiting = false;
  const shutdown = () => {
    if (exiting) return;
    exiting = true;
    void started
      .close()
      .catch(() => undefined)
      .finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return resolve(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  void main().catch((error: unknown) => {
    console.error("server gagal start:", error instanceof Error ? error.message : "unknown");
    process.exit(1);
  });
}
