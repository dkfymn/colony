import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  isAllowedNavigation,
  isExternalHttpUrl,
  resolveClaudeExecutable,
  resolveIconPath,
  resolvePreloadPath,
  resolveWebDistDir,
} from "../src/paths.js";

/**
 * Smoke test desktop TANPA display & tanpa meluncurkan Electron:
 * resolusi path (dev vs packaged dari fixture), template .desktop,
 * dan kontrak preload (tanpa fs/argv).
 */

const testDir = dirname(fileURLToPath(import.meta.url));
const desktopRoot = join(testDir, "..");

describe("paths: dev vs packaged (fixture)", () => {
  const moduleDir = "/repo/apps/desktop/dist";
  const resourcesPath = "/opt/Claude GUI/resources";

  it("dev: webDistDir = apps/web/dist relatif modul; packaged: resources/web-dist", () => {
    expect(
      resolveWebDistDir({ isPackaged: false, resourcesPath, moduleDir }),
    ).toBe("/repo/apps/web/dist");
    expect(
      resolveWebDistDir({ isPackaged: true, resourcesPath, moduleDir }),
    ).toBe("/opt/Claude GUI/resources/web-dist");
  });

  it("icon & preload mengikuti layout yang sama", () => {
    expect(resolveIconPath({ isPackaged: false, resourcesPath, moduleDir })).toBe(
      "/repo/apps/desktop/build/icon.png",
    );
    expect(resolveIconPath({ isPackaged: true, resourcesPath, moduleDir })).toBe(
      "/opt/Claude GUI/resources/icon.png",
    );
    expect(resolvePreloadPath(moduleDir)).toBe("/repo/apps/desktop/dist/preload.cjs");
  });

  it("claudeExecutable hanya packaged dan hanya bila file ada", () => {
    expect(
      resolveClaudeExecutable({ isPackaged: false, homeDir: "/home/u" }),
    ).toBeUndefined();
    expect(
      resolveClaudeExecutable({ isPackaged: true, homeDir: "/home/u", exists: () => false }),
    ).toBeUndefined();
    expect(
      resolveClaudeExecutable({ isPackaged: true, homeDir: "/home/u", exists: () => true }),
    ).toBe("/home/u/.local/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe");
  });

  it("navigasi: origin sendiri diizinkan, eksternal http ditandai", () => {
    expect(isAllowedNavigation("http://127.0.0.1:4317/sesi", "http://127.0.0.1:4317")).toBe(true);
    expect(isAllowedNavigation("https://example.com/x", "http://127.0.0.1:4317")).toBe(false);
    expect(isExternalHttpUrl("https://example.com/x")).toBe(true);
    expect(isExternalHttpUrl("about:blank")).toBe(false);
  });
});

describe("template .desktop installer", () => {
  it("script installer memuat field wajib dan ikon tanpa path absolut", () => {
    const scriptPath = join(desktopRoot, "scripts", "install-desktop-entry.sh");
    expect(existsSync(scriptPath)).toBe(true);
    const script = readFileSync(scriptPath, "utf8");
    expect(script).toContain("set -euo pipefail");
    expect(script).toContain("claude-code-gui.desktop");
    expect(script).toContain("Icon=$ICON_NAME");
    expect(script).toContain("Categories=Development;");
    expect(script).toContain("Terminal=false");
    expect(script).toContain("StartupWMClass=$APP_ID");
    expect(script).toContain("ai.claudecode.gui");
    // Ikon dirujuk dengan nama tema (bukan path absolut /home/...).
    expect(script).not.toContain("Icon=/");
  });
});

describe("kontrak preload sandboxed (bentuk FE final)", () => {
  it("preload.cjs ada, tanpa fs/argv, mengekspos token:/apiBaseUrl: getter sinkron", () => {
    const preloadPath = join(desktopRoot, "src", "preload.cjs");
    expect(existsSync(preloadPath)).toBe(true);
    const source = readFileSync(preloadPath, "utf8");
    expect(source).not.toContain("require('fs')");
    expect(source).not.toContain('require("fs")');
    expect(source).not.toContain("process.argv");
    expect(source).not.toContain("require('child_process')");
    expect(source).toContain("claudeGuiDesktop");
    // Bentuk wajib FE: field token & apiBaseUrl berupa getter sinkron.
    expect(source).toContain("token: () => cachedToken ?? undefined");
    expect(source).toContain("apiBaseUrl: () => cachedServerUrl ?? undefined");
    // Alias lama dihapus: tidak ada getToken/getServerUrl di preload aktif.
    expect(source).not.toContain("getToken:");
    expect(source).not.toContain("getServerUrl:");
    expect(source).toContain("claude-gui:server-info");
    expect(source).toContain("contextBridge.exposeInMainWorld");
    expect(source).toContain("payload.apiBaseUrl");
  });

  it("anti-race: nilai awal diambil sinkron (sendSync) sebelum script halaman; did-finish-load bukan satu-satunya pengirim", () => {
    const preloadSource = readFileSync(join(desktopRoot, "src", "preload.cjs"), "utf8");
    // Preload mengambil nilai awal sinkron saat dieksekusi (sebelum bundle FE).
    expect(preloadSource).toContain('ipcRenderer.sendSync("claude-gui:server-info-sync")');
    // Pengambilan sinkron terjadi SEBELUM exposeInMainWorld di file.
    const syncIdx = preloadSource.indexOf("sendSync");
    const exposeIdx = preloadSource.indexOf("exposeInMainWorld");
    expect(syncIdx).toBeGreaterThanOrEqual(0);
    expect(exposeIdx).toBeGreaterThan(syncIdx);

    const mainSource = readFileSync(join(desktopRoot, "src", "main.ts"), "utf8");
    // Main menjawab kanal sync dengan returnValue; push async hanya cadangan.
    expect(mainSource).toContain("claude-gui:server-info-sync");
    expect(mainSource).toContain("event.returnValue");
    expect(mainSource).toContain("ipcMain.on");
  });

  it("main.ts mengirim { token, apiBaseUrl } lewat IPC dan tidak menaruh token di URL/argv", () => {
    const mainSource = readFileSync(join(desktopRoot, "src", "main.ts"), "utf8");
    expect(mainSource).toContain("loadURL(serverOrigin)");
    expect(mainSource).not.toContain("?token=");
    expect(mainSource).toContain("claude-gui:server-info");
    expect(mainSource).toContain("apiBaseUrl:");
    expect(mainSource).not.toContain("serverUrl:");
    // Fallback spawn: token lama disaring dari env dasar child.
    expect(mainSource).toContain('delete baseEnv["CLAUDE_GUI_TOKEN"]');
  });
});

describe("auto bump versi AppImage saat dist", () => {
  it("bump-patch-version menaikkan 0.1.0 -> 0.1.1 -> 0.1.2 tanpa merusak JSON", async () => {
    const scriptUrl = pathToFileURL(join(desktopRoot, "scripts", "bump-patch-version.mjs")).href;
    const mod = (await import(scriptUrl)) as {
      bumpPackageJsonPatch: (p: string) => { previous: string; next: string };
    };
    const dir = mkdtempSync(join(tmpdir(), "colony-ver-"));
    const pkgFile = join(dir, "package.json");
    try {
      writeFileSync(pkgFile, '{\n  "name": "@claude-gui/desktop",\n  "version": "0.1.0"\n}\n', "utf8");
      const first = mod.bumpPackageJsonPatch(pkgFile);
      expect(first).toEqual({ previous: "0.1.0", next: "0.1.1" });
      const second = mod.bumpPackageJsonPatch(pkgFile);
      expect(second).toEqual({ previous: "0.1.1", next: "0.1.2" });
      const parsed = JSON.parse(readFileSync(pkgFile, "utf8")) as { version: string };
      expect(parsed.version).toBe("0.1.2");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
