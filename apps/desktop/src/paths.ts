import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolusi path aset desktop (Fase 2B). Murni & dapat diuji tanpa Electron:
 * semua input datang dari-argumen/fixture, bukan dari modul electron.
 */

export interface DesktopPaths {
  webDistDir: string;
  iconPath: string;
  preloadPath: string;
  claudeExecutable: string | undefined;
}

/**
 * Dev: modul ini di-build ke apps/desktop/dist/paths.js sejajar main.js,
 * sehingga ../../web/dist dari dist/ adalah apps/web/dist repo.
 * Packaged: resourcesPath/web-dist (extraResources electron-builder).
 */
export function resolveWebDistDir(args: {
  isPackaged: boolean;
  resourcesPath: string;
  moduleDir: string;
}): string {
  if (args.isPackaged) return join(args.resourcesPath, "web-dist");
  return resolve(args.moduleDir, "..", "..", "web", "dist");
}

export function resolveIconPath(args: {
  isPackaged: boolean;
  resourcesPath: string;
  moduleDir: string;
}): string {
  if (args.isPackaged) return join(args.resourcesPath, "icon.png");
  // dist/ -> ../build/icon.png (apps/desktop/build/icon.png)
  return resolve(args.moduleDir, "..", "build", "icon.png");
}

/** Preload sandboxed selalu hidup di samping main.js hasil build. */
export function resolvePreloadPath(moduleDir: string): string {
  return join(moduleDir, "preload.cjs");
}

/**
 * Binary claude instalasi pengguna untuk SDK di dalam AppImage
 * (PATH tidak dapat diandalkan di sana). Hanya packaged yang mengisinya;
 * dev membiarkan undefined (SDK default PATH). File absen -> undefined.
 */
export function resolveClaudeExecutable(args: {
  isPackaged: boolean;
  homeDir: string;
  exists?: (path: string) => boolean;
}): string | undefined {
  if (!args.isPackaged) return undefined;
  const candidate = join(
    args.homeDir,
    ".local/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe",
  );
  const exists = args.exists ?? existsSync;
  return exists(candidate) ? candidate : undefined;
}

export function defaultDesktopPaths(args: {
  isPackaged: boolean;
  resourcesPath: string;
}): DesktopPaths {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  return {
    webDistDir: resolveWebDistDir({
      isPackaged: args.isPackaged,
      resourcesPath: args.resourcesPath,
      moduleDir,
    }),
    iconPath: resolveIconPath({
      isPackaged: args.isPackaged,
      resourcesPath: args.resourcesPath,
      moduleDir,
    }),
    preloadPath: resolvePreloadPath(moduleDir),
    claudeExecutable: resolveClaudeExecutable({
      isPackaged: args.isPackaged,
      homeDir: homedir(),
    }),
  };
}

/** Apakah URL navigasi masih di origin server sendiri. */
export function isAllowedNavigation(url: string, serverOrigin: string): boolean {
  try {
    return new URL(url).origin === serverOrigin;
  } catch {
    return false;
  }
}

export function isExternalHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
