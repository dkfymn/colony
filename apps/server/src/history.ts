import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSessionHistoryLines, type SessionHistoryEntry } from "@claude-gui/shared";
import { notFoundError } from "./errors.js";

/**
 * Baca transkrip JSONL satu sesi dari ~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl.
 * Encoding nama direktori sama seperti CLI (terverifikasi dari nama direktori
 * nyata di ~/.claude/projects): cwd absolut dengan "/" -> "-" dan "." -> "-"
 * (contoh: /home/dkaary/Documents/Code/claude-GUI/spike menjadi
 * -home-dkaary-Documents-Code-claude-GUI-spike). Urutan entri mengikuti
 * urutan baris file; baris rusak dibuang oleh parser shared.
 */
export function encodeCwdForProjects(cwd: string): string {
  return cwd.replace(/[/.]/g, "-");
}

export function sessionHistoryPath(
  projectsDir: string,
  cwd: string,
  sessionId: string,
): string {
  return join(projectsDir, encodeCwdForProjects(cwd), `${sessionId}.jsonl`);
}

/**
 * Baca riwayat dengan prioritas nama file: sdkSessionId (identitas CLI,
 * nama file JSONL nyata) lebih dulu, lalu sessionId publik registry.
 * Sesi hidup yang sudah mengadopsi sdkSessionId selalu ditemukan lewat
 * file SDK-nya (Bug 2 probe). Bila keduanya tidak ada -> 404 yang menyebut
 * kedua ID yang dicoba.
 */
export async function readSessionHistory(args: {
  projectsDir: string;
  cwd: string;
  sessionId: string;
  sdkSessionId?: string | undefined;
  priorSdkSessionIds?: readonly string[] | undefined;
}): Promise<SessionHistoryEntry[]> {
  const prior = (args.priorSdkSessionIds ?? []).filter((id) => id && id.trim() !== "");
  if (prior.length > 0) {
    const orderedIds: string[] = [];
    for (const id of prior) {
      if (!orderedIds.includes(id)) orderedIds.push(id);
    }
    if (args.sdkSessionId && !orderedIds.includes(args.sdkSessionId)) {
      orderedIds.push(args.sdkSessionId);
    }
    if (!orderedIds.includes(args.sessionId)) {
      orderedIds.push(args.sessionId);
    }
    const merged: SessionHistoryEntry[] = [];
    let foundAny = false;
    for (const id of orderedIds) {
      const path = sessionHistoryPath(args.projectsDir, args.cwd, id);
      try {
        const text = await readFile(path, "utf8");
        foundAny = true;
        merged.push(...parseSessionHistoryLines(text));
      } catch {
        // file sesi tertentu mungkin belum ditulis; lanjutkan ke segmen berikutnya
      }
    }
    if (foundAny) return merged;
    throw notFoundError(
      `Riwayat sesi tidak ditemukan (dicoba: ${orderedIds.join(", ")})`,
    );
  }

  const candidates: string[] = [];
  if (args.sdkSessionId !== undefined && args.sdkSessionId !== "") {
    candidates.push(args.sdkSessionId);
  }
  if (!candidates.includes(args.sessionId)) candidates.push(args.sessionId);

  for (const candidate of candidates) {
    const path = sessionHistoryPath(args.projectsDir, args.cwd, candidate);
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch {
      continue;
    }
    return parseSessionHistoryLines(text);
  }
  throw notFoundError(
    `Riwayat sesi tidak ditemukan (dicoba: ${candidates.join(", ")})`,
  );
}
