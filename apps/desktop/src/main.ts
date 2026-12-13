import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from "electron";
import type { StartedServer } from "@claude-gui/server";
import {
  defaultDesktopPaths,
  isAllowedNavigation,
  isExternalHttpUrl,
  type DesktopPaths,
} from "./paths.js";

/**
 * Electron main (Fase 2B): satu instance, server in-process via
 * startServer() dari @claude-gui/server, window tanpa token di URL.
 *
 * Jalur utama: dynamic import "@claude-gui/server" -> startServer({port:0,
 * token digenerate di sini, webDistDir, allowedRoots default launcher}).
 * Fallback HANYA bila import gagal (workspace belum ter-build saat dev):
 * spawn `node apps/server/dist/index.js` dengan port eksplisit 4317 dan
 * token yang sama di env child, lalu tunggu /v1/health 200 (maks 15s).
 * Token tidak pernah masuk argv/URL/log.
 */

const SERVER_INFO_CHANNEL = "claude-gui:server-info";
const SERVER_INFO_SYNC_CHANNEL = "claude-gui:server-info-sync";
const PICK_FOLDER_CHANNEL = "claude-gui:pick-folder";
const PICK_FILES_CHANNEL = "claude-gui:pick-files";
const NOTIFY_CHANNEL = "claude-gui:notify";

/**
 * Pastikan PATH menyertakan ~/.local/bin dan binari Node (NVM) saat
 * diluncurkan dari ikon taskbar GNOME (non-login shell).
 */
function augmentDesktopPath(): void {
  const home = homedir();
  const extra: string[] = [join(home, ".local", "bin"), "/usr/local/bin"];
  const nvmDir = join(home, ".nvm", "versions", "node");
  try {
    if (existsSync(nvmDir)) {
      const versions = readdirSync(nvmDir).sort().reverse();
      for (const ver of versions) {
        const binDir = join(nvmDir, ver, "bin");
        if (existsSync(binDir)) {
          extra.push(binDir);
          break;
        }
      }
    }
  } catch {
    // abaikan
  }
  const current = (process.env["PATH"] ?? "").split(":").filter(Boolean);
  const merged = [...new Set([...extra.filter((d) => existsSync(d)), ...current])];
  process.env["PATH"] = merged.join(":");
}

let started: StartedServer | undefined;
let fallbackChild: ChildProcess | undefined;
let mainWindow: BrowserWindow | undefined;
let quitting = false;

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

function defaultAllowedRoots(): string[] | undefined {
  // Env operator selalu dihormati: hanya isi default launcher bila absen.
  const fromEnv = process.env["CLAUDE_GUI_ALLOWED_ROOTS"];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return undefined;
  return [resolve(homedir(), "Documents", "Code")];
}

async function waitForHealth(port: number, token: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${String(port)}/v1/health`, {
        headers: { "x-claude-gui-token": token },
      });
      if (res.ok) return;
    } catch {
      // server belum listen; coba lagi sampai deadline
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error("Server fallback tidak sehat dalam 15s");
}

interface BootResult {
  port: number;
  token: string;
}

async function bootInProcess(paths: DesktopPaths, token: string): Promise<BootResult> {
  const serverModule = await import("@claude-gui/server");
  const allowedRoots = defaultAllowedRoots();
  started = await serverModule.startServer({
    port: 0,
    token,
    webDistDir: paths.webDistDir,
    ...(allowedRoots !== undefined ? { allowedRoots } : {}),
    ...(paths.claudeExecutable !== undefined
      ? { claudeExecutable: paths.claudeExecutable }
      : {}),
  });
  return { port: started.port, token };
}

async function bootFallbackSpawn(paths: DesktopPaths, token: string): Promise<BootResult> {
  void paths;
  const port = 4317;
  const repoRoot = resolve(join(import.meta.dirname ?? "", "..", "..", ".."));
  const entry = join(repoRoot, "apps", "server", "dist", "index.js");
  if (!existsSync(entry)) {
    throw new Error("Fallback server tidak ditemukan (build dulu: npm run build)");
  }
  // Token baru per-launch hanya lewat env child (bukan argv). Saring token
  // lama dari env dasar agar tidak ada dua sumber kebenaran (MINOR reviewer).
  const baseEnv = { ...process.env };
  delete baseEnv["CLAUDE_GUI_TOKEN"];
  fallbackChild = spawn(process.execPath, [entry], {
    env: {
      ...baseEnv,
      CLAUDE_GUI_PORT: String(port),
      CLAUDE_GUI_TOKEN: token,
    },
    stdio: "ignore",
  });
  await waitForHealth(port, token);
  return { port, token };
}

async function bootServer(paths: DesktopPaths): Promise<BootResult> {
  const token = generateToken();
  try {
    return await bootInProcess(paths, token);
  } catch {
    // Fallback spawn hanya bila jalur in-process gagal total (import/boot).
    return bootFallbackSpawn(paths, token);
  }
}

/**
 * Nilai awal preload untuk satu window. Token hanya dikirim lewat IPC
 * (sync saat preload dieksekusi + push async cadangan), tidak pernah
 * lewat URL/argv/env renderer/log. Payload { token, apiBaseUrl } —
 * sama nama dengan field yang dikonsumsi FE.
 */
function serverInfoPayload(port: number, token: string): { token: string; apiBaseUrl: string } {
  return { token, apiBaseUrl: `http://127.0.0.1:${String(port)}` };
}

function sendServerInfo(port: number, token: string): void {
  if (mainWindow === undefined || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(SERVER_INFO_CHANNEL, serverInfoPayload(port, token));
}

function createWindow(paths: DesktopPaths, port: number, token: string): BrowserWindow {
  const serverOrigin = `http://127.0.0.1:${String(port)}`;
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: "Claude GUI",
    backgroundColor: "#141413",
    autoHideMenuBar: true,
    icon: paths.iconPath,
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url) && !isAllowedNavigation(url, serverOrigin)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (isAllowedNavigation(url, serverOrigin)) return;
    event.preventDefault();
    if (isExternalHttpUrl(url)) void shell.openExternal(url);
  });

  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  // Anti-race (perbaikan jendela hitam): preload mengambil nilai awal
  // secara sinkron lewat sendSync SAAT dieksekusi — sebelum script halaman
  // pertama jalan. Push did-finish-load di bawah hanya cadangan (reload).
  ipcMain.removeAllListeners(SERVER_INFO_SYNC_CHANNEL);
  ipcMain.on(SERVER_INFO_SYNC_CHANNEL, (event) => {
    event.returnValue = serverInfoPayload(port, token);
  });

  ipcMain.removeHandler(PICK_FOLDER_CHANNEL);
  ipcMain.handle(PICK_FOLDER_CHANNEL, async (_event, defaultPath?: string) => {
    const res = await dialog.showOpenDialog(win, {
      title: "Open Project Folder",
      defaultPath:
        typeof defaultPath === "string" && defaultPath.trim() !== ""
          ? defaultPath
          : resolve(homedir(), "Documents", "Code"),
      properties: ["openDirectory"],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
  });

  ipcMain.removeHandler(PICK_FILES_CHANNEL);
  ipcMain.handle(PICK_FILES_CHANNEL, async (_event, defaultPath?: string) => {
    const res = await dialog.showOpenDialog(win, {
      title: "Attach Files",
      defaultPath:
        typeof defaultPath === "string" && defaultPath.trim() !== ""
          ? defaultPath
          : resolve(homedir(), "Documents", "Code"),
      properties: ["openFile", "multiSelections"],
    });
    if (res.canceled) return [];
    return res.filePaths;
  });

  ipcMain.removeHandler(NOTIFY_CHANNEL);
  ipcMain.handle(
    NOTIFY_CHANNEL,
    (
      _event,
      payload?: { title?: string; body?: string; silent?: boolean },
    ): { shown: boolean } => {
      if (!Notification.isSupported()) return { shown: false };
      const title =
        typeof payload?.title === "string" && payload.title.trim() !== ""
          ? payload.title.trim().slice(0, 120)
          : "Claude GUI";
      const body =
        typeof payload?.body === "string" ? payload.body.trim().slice(0, 300) : "";
      const n = new Notification({
        title,
        body,
        silent: Boolean(payload?.silent),
        ...(paths.iconPath ? { icon: paths.iconPath } : {}),
      });
      n.on("click", () => {
        if (!win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.focus();
        }
      });
      n.show();
      return { shown: true };
    },
  );

  win.webContents.once("did-finish-load", () => {
    sendServerInfo(port, token);
  });

  void win.loadURL(serverOrigin);
  return win;
}

async function closeServer(): Promise<void> {
  if (started !== undefined) {
    const current = started;
    started = undefined;
    try {
      await current.close();
    } catch {
      // close best-effort saat quit
    }
  }
  if (fallbackChild !== undefined) {
    const child = fallbackChild;
    fallbackChild = undefined;
    try {
      child.kill("SIGTERM");
    } catch {
      // abaikan
    }
  }
}

async function bootstrap(): Promise<void> {
  augmentDesktopPath();
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  app.on("second-instance", () => {
    if (mainWindow !== undefined) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on("window-all-closed", () => {
    void closeServer().finally(() => app.quit());
  });

  app.on("before-quit", (event) => {
    if (quitting) return;
    if (started === undefined && fallbackChild === undefined) return;
    event.preventDefault();
    quitting = true;
    const force = setTimeout(() => app.quit(), 5000);
    void closeServer().finally(() => {
      clearTimeout(force);
      app.quit();
    });
  });

  const onSignal = () => {
    void closeServer().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  let port: number;
  let token: string;
  try {
    const paths = defaultDesktopPaths({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
    });
    const booted = await bootServer(paths);
    port = booted.port;
    token = booted.token;
  } catch {
    dialog.showErrorBox(
      "Claude GUI gagal start",
      "Server lokal tidak dapat dimulai. Periksa log terminal / jalankan npm run build dari root repo.",
    );
    app.quit();
    return;
  }

  mainWindow = createWindow(
    defaultDesktopPaths({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
    }),
    port,
    token,
  );
  mainWindow.on("closed", () => {
    mainWindow = undefined;
  });
}

void app.whenReady().then(() => {
  void bootstrap();
});
