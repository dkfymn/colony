import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { redactSecrets } from "../safety-policy.js";

/**
 * Smart Tool Output Truncator (100% MIT, terinspirasi tool-output/ OpenCode).
 * Memotong output panjang sebelum dikirim ke model agar context window tetap
 * ringan dan respons cepat, sambil menyimpan output lengkap (sudah diredaksi
 * secret-nya) ke disk agar agent dapat membaca bagian tertentu dengan Read.
 */

export interface TruncateOutputOptions {
  toolOutputDir?: string;
  maxLines?: number;
  maxChars?: number;
  prefix?: string;
}

export interface TruncatedOutputResult {
  text: string;
  truncated: boolean;
  savedPath?: string;
}

export async function truncateAndPersistOutput(
  rawText: string,
  options: TruncateOutputOptions = {},
): Promise<TruncatedOutputResult> {
  const safeText = redactSecrets(rawText);
  const maxLines = Math.max(20, options.maxLines ?? 120);
  const maxChars = Math.max(1000, options.maxChars ?? 12_000);
  const lines = safeText.split("\n");

  if (lines.length <= maxLines && safeText.length <= maxChars) {
    return { text: safeText, truncated: false };
  }

  const outDir = resolve(options.toolOutputDir ?? join(homedir(), ".claude-gui", "tool-output"));
  const prefix = (options.prefix ?? "tool").replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "tool";
  const filePath = join(outDir, `${prefix}-${Date.now()}-${randomUUID().slice(0, 8)}.txt`);

  let savedPath: string | undefined;
  try {
    await mkdir(outDir, { recursive: true });
    await writeFile(filePath, safeText, { encoding: "utf8", mode: 0o600 });
    savedPath = filePath;
  } catch {
    // Tetap potong output meski gagal menulis ke disk.
  }

  const headLines = Math.max(15, Math.floor(maxLines * 0.6));
  const tailLines = Math.max(10, maxLines - headLines);
  let excerpt: string;
  let omittedInfo: string;

  if (lines.length > maxLines) {
    const omitted = lines.length - headLines - tailLines;
    omittedInfo = `${String(omitted)} lines omitted`;
    excerpt = [
      ...lines.slice(0, headLines),
      "",
      `... [${omittedInfo}${savedPath ? `; full output saved to ${savedPath}` : ""}] ...`,
      "",
      ...lines.slice(lines.length - tailLines),
    ].join("\n");
  } else {
    omittedInfo = `${String(safeText.length - maxChars)} chars omitted`;
    const half = Math.floor(maxChars * 0.45);
    excerpt = [
      safeText.slice(0, half),
      `\n... [${omittedInfo}${savedPath ? `; full output saved to ${savedPath}` : ""}] ...\n`,
      safeText.slice(safeText.length - half),
    ].join("");
  }

  if (excerpt.length > maxChars + 512) {
    const half = Math.floor(maxChars * 0.45);
    excerpt = [
      safeText.slice(0, half),
      `\n... [output truncated (${String(lines.length)} lines, ${String(safeText.length)} chars)${savedPath ? `; full output saved to ${savedPath}` : ""}] ...\n`,
      safeText.slice(safeText.length - half),
    ].join("");
  }

  return {
    text: excerpt,
    truncated: true,
    ...(savedPath !== undefined ? { savedPath } : {}),
  };
}
