import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { defaultSessionDbFile } from "./session-store.js";

/**
 * Konfigurasi server dari environment.
 *
 * Keputusan yang dikunci:
 *  - Bind SELALU 127.0.0.1 (tidak dapat dioverride env) agar API lokal
 *    tidak pernah terekspos ke jaringan. Port: CLAUDE_GUI_PORT, default 4317.
 *  - Token per-launch (header X-Claude-Gui-Token) wajib di semua route
 *    termasuk /v1/health. Bila CLAUDE_GUI_TOKEN tidak diset, token digenerate
 *    acak (32 byte hex) dan ditulis ke CLAUDE_GUI_TOKEN_FILE
 *    (default ~/.claude-gui/server-token, mode 0600) untuk dibaca proses
 *    lokal (FE dev / curl). Token 9Router dari ~/.claude/settings.json
 *    dibaca khusus server (router-client) sebagai header Authorization
 *    ke 9Router; tidak pernah dilog atau dikirim ke klien.
 *  - Allowed roots untuk cwd sesi: CLAUDE_GUI_ALLOWED_ROOTS (sep. ":" di
 *    POSIX / ";" bila titik koma dipakai operator); default
 *    ~/Documents/Code (Fase 2A — bukan lagi cwd server).
 *  - Settings CLI: CLAUDE_GUI_SETTINGS_FILE, default ~/.claude/settings.json
 *    (dibaca server untuk baseUrl/alias/token 9Router; token tidak pernah
 *    dikirim ke klien — lihat router-client.ts).
 *  - Web dist statis: CLAUDE_GUI_WEB_DIST, default ../../web/dist relatif
 *    ke modul ini (kedalaman src dan dist sama).
 *  - Allowed origins: bawaan dev (127.0.0.1:5173, localhost:5173) + server
 *    sendiri (127.0.0.1:<port>) + CLAUDE_GUI_ALLOWED_ORIGINS tambahan.
 *  - Event log per sesi in-memory, dicap 5000 envelope (buang dari depan).
 *  - Registry sesi persisten SQLite: CLAUDE_GUI_SESSION_DB_FILE, default
 *    ~/.claude-gui/colony.db (metadata sesi saja; transkrip tetap JSONL
 *    Claude). Diaktifkan SessionManager hanya untuk server nyata
 *    (tanpa createEngine suntikan) atau bila store/path diinjeksikan eksplisit.
 */

export interface ServerConfig {
  host: "127.0.0.1";
  port: number;
  token: string;
  tokenFile: string;
  allowedRoots: string[];
  allowedOrigins: string[];
  projectsDir: string;
  sessionDbFile: string;
  settingsFile: string;
  webDistDir: string;
  /**
   * Path binary `claude` untuk SDK (Fase 2B: di dalam AppImage PATH tidak
   * dapat diandalkan; launcher desktop mengisinya dari lokasi instalasi
   * pengguna). Bila undefined, SDK memakai default (PATH).
   */
  claudeExecutable?: string;
  /** Mode engine: "claude-sdk" (default selama transisi) atau "native" (Colony Engine 100% MIT). */
  engineMode: "claude-sdk" | "native";
  eventLogCap: number;
  liveSdk: boolean;
}

/** Override terprogramatis untuk startServer() (Electron); env tetap default. */
export interface LoadConfigOverrides {
  port?: number;
  token?: string;
  allowedRoots?: string[];
  allowedOrigins?: string[];
  webDistDir?: string;
  settingsFile?: string;
  tokenFile?: string;
  sessionDbFile?: string;
  claudeExecutable?: string;
  engineMode?: "claude-sdk" | "native";
}

export function isTokenFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const fromEnv = env["CLAUDE_GUI_TOKEN"];
  return fromEnv !== undefined && fromEnv.trim() !== "";
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return 4317;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return 4317;
  return parsed;
}

function splitList(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  const sep = raw.includes(";") ? ";" : ":";
  return raw
    .split(sep)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function defaultTokenFile(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env["CLAUDE_GUI_TOKEN_FILE"];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return resolve(fromEnv);
  return resolve(homedir(), ".claude-gui", "server-token");
}

/** Direktori web hasil build Vite default: ../../web/dist relatif ke modul ini (src/ dan dist/ sejajar). */
export function defaultWebDistDir(): string {
  return resolve(new URL("../../web/dist", import.meta.url).pathname);
}

export function defaultSettingsFile(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env["CLAUDE_GUI_SETTINGS_FILE"];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return resolve(fromEnv);
  return resolve(homedir(), ".claude", "settings.json");
}

/**
 * Baca konfigurasi murni dari env (tanpa efek samping; lihat persistToken).
 * `overrides` (dipakai startServer) menimpa field env untuk field yang
 * diberikan; perilaku pemanggil lama tanpa overrides tidak berubah.
 */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: LoadConfigOverrides,
): ServerConfig {
  const port = overrides?.port ?? parsePort(env["CLAUDE_GUI_PORT"]);
  const fromEnvToken = env["CLAUDE_GUI_TOKEN"];
  const envTokenValid = fromEnvToken !== undefined && fromEnvToken.trim() !== "";
  const token =
    overrides?.token ??
    (envTokenValid ? (fromEnvToken as string) : randomBytes(32).toString("hex"));

  const rootsRaw = splitList(env["CLAUDE_GUI_ALLOWED_ROOTS"]);
  const allowedRoots = (
    overrides?.allowedRoots ??
    (rootsRaw.length > 0 ? rootsRaw : [resolve(homedir(), "Documents", "Code")])
  ).map((r) => resolve(r));

  const extraOrigins = splitList(env["CLAUDE_GUI_ALLOWED_ORIGINS"]);
  const allowedOrigins = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    `http://127.0.0.1:${String(port)}`,
    ...extraOrigins,
    ...(overrides?.allowedOrigins ?? []),
  ];

  const projectsDirRaw = env["CLAUDE_PROJECTS_DIR"];
  const projectsDir =
    projectsDirRaw !== undefined && projectsDirRaw.trim() !== ""
      ? resolve(projectsDirRaw)
      : resolve(homedir(), ".claude", "projects");

  const webDistRaw = env["CLAUDE_GUI_WEB_DIST"];
  const webDistDir = resolve(
    overrides?.webDistDir ??
      (webDistRaw !== undefined && webDistRaw.trim() !== ""
        ? webDistRaw
        : defaultWebDistDir()),
  );

  const envEngineMode = env["COLONY_ENGINE"]?.trim().toLowerCase();
  const engineMode: "claude-sdk" | "native" =
    overrides?.engineMode ?? (envEngineMode === "native" ? "native" : "claude-sdk");

  return {
    host: "127.0.0.1",
    port,
    token,
    tokenFile: resolve(overrides?.tokenFile ?? defaultTokenFile(env)),
    allowedRoots,
    allowedOrigins,
    projectsDir,
    sessionDbFile: resolve(overrides?.sessionDbFile ?? defaultSessionDbFile(env)),
    settingsFile: resolve(overrides?.settingsFile ?? defaultSettingsFile(env)),
    webDistDir,
    ...(overrides?.claudeExecutable !== undefined
      ? { claudeExecutable: overrides.claudeExecutable }
      : {}),
    engineMode,
    eventLogCap: 5000,
    liveSdk: env["CLAUDE_GUI_LIVE_SDK"] === "1",
  };
}

/** Tulis token per-launch ke file mode 0600 (hanya bila token digenerate). */
export async function persistToken(config: ServerConfig, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const fromEnv = env["CLAUDE_GUI_TOKEN"];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return;
  await mkdir(dirname(config.tokenFile), { recursive: true });
  await writeFile(config.tokenFile, `${config.token}\n`, { mode: 0o600 });
}

/**
 * Apakah `target` (path absolut) berada di dalam salah satu allowed roots.
 * Normalisasi path.resolve + batas direktori (prefix root + separator)
 * menolak traversal ".." dan sibling-prefix (mis. /srv/app-evil vs /srv/app).
 */
export function isPathUnderRoots(targetAbsolute: string, roots: readonly string[]): boolean {
  const target = resolve(targetAbsolute);
  return roots.some((root) => {
    const base = resolve(root);
    return target === base || target.startsWith(`${base}/`);
  });
}
