import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Naikkan patch version di apps/desktop/package.json secara otomatis
 * setiap kali AppImage di-build ulang (0.1.0 -> 0.1.1 -> 0.1.2 -> ...).
 * Set SKIP_VERSION_BUMP=1 bila ingin menonaktifkan kenaikan untuk build tertentu.
 */
export function nextPatchVersion(current) {
  const match = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(String(current).trim());
  if (!match) {
    throw new Error(`Format versi semver tidak valid: "${current}"`);
  }
  const major = Number.parseInt(match[1] ?? "0", 10);
  const minor = Number.parseInt(match[2] ?? "0", 10);
  const patch = Number.parseInt(match[3] ?? "0", 10) + 1;
  return `${major}.${minor}.${patch}`;
}

export function bumpPackageJsonPatch(pkgPath) {
  const raw = readFileSync(pkgPath, "utf8");
  const parsed = JSON.parse(raw);
  if (typeof parsed.version !== "string") {
    throw new Error(`Field "version" tidak ditemukan di ${pkgPath}`);
  }
  const previous = parsed.version;
  const next = nextPatchVersion(previous);
  const updated = raw.replace(
    /("version"\s*:\s*")([^"]+)(")/,
    `$1${next}$3`,
  );
  if (updated === raw) {
    throw new Error(`Gagal memperbarui field "version" di ${pkgPath}`);
  }
  writeFileSync(pkgPath, updated, "utf8");
  return { previous, next };
}

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  if (process.env["SKIP_VERSION_BUMP"] === "1") {
    console.log("SKIP_VERSION_BUMP=1: versi tidak dinaikkan.");
  } else {
    const scriptDir = dirname(fileURLToPath(import.meta.url));
    const pkgPath = join(scriptDir, "..", "package.json");
    const { previous, next } = bumpPackageJsonPatch(pkgPath);
    console.log(`Colony desktop version bumped: ${previous} -> ${next}`);
  }
}
