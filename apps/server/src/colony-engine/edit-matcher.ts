/**
 * Multi-strategy Edit Matcher (100% MIT).
 * Menggabungkan fleksibilitas bertingkat ala OpenCode (exact -> crlf-normalized ->
 * indent-flexible -> line-trimmed) dengan keamanan ketat ala Claude Code (menolak
 * kecocokan ambigu bila replaceAll tidak aktif agar tidak salah menimpa baris).
 */

export type EditStrategy = "exact" | "crlf-normalized" | "indent-flexible" | "line-trimmed";

export type SmartEditResult =
  | {
      ok: true;
      content: string;
      strategy: EditStrategy;
      replacements: number;
    }
  | {
      ok: false;
      error: string;
    };

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function commonIndent(lines: string[]): string {
  let minLen = Number.POSITIVE_INFINITY;
  let sample = "";
  for (const line of lines) {
    if (line.trim() === "") continue;
    const m = /^([ \t]*)/.exec(line);
    const indent = m?.[1] ?? "";
    if (indent.length < minLen) {
      minLen = indent.length;
      sample = indent;
    }
  }
  return minLen === Number.POSITIVE_INFINITY ? "" : sample;
}

function dedentLines(lines: string[]): { indent: string; dedented: string[] } {
  const indent = commonIndent(lines);
  if (!indent) return { indent: "", dedented: [...lines] };
  return {
    indent,
    dedented: lines.map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart())),
  };
}

function reindentLines(lines: string[], targetIndent: string): string[] {
  const { dedented } = dedentLines(lines);
  return dedented.map((l) => (l.trim() === "" ? "" : `${targetIndent}${l}`));
}

export function applySmartEdit(
  originalContent: string,
  oldString: string,
  newString: string,
  replaceAll = false,
): SmartEditResult {
  if (!oldString) {
    return { ok: false, error: "old_string tidak boleh kosong." };
  }
  if (oldString === newString) {
    return { ok: false, error: "old_string dan new_string identik (tidak ada perubahan)." };
  }

  // 1. Exact match
  const exactCount = countOccurrences(originalContent, oldString);
  if (exactCount > 0) {
    if (exactCount > 1 && !replaceAll) {
      return {
        ok: false,
        error: `old_string ditemukan ${String(exactCount)} kali (ambigu). Sertakan baris konteks lebih banyak atau set replace_all: true.`,
      };
    }
    const content = replaceAll
      ? originalContent.split(oldString).join(newString)
      : originalContent.replace(oldString, () => newString);
    return {
      ok: true,
      content,
      strategy: "exact",
      replacements: replaceAll ? exactCount : 1,
    };
  }

  // 2. CRLF/LF normalized match
  const usesCrlf = originalContent.includes("\r\n");
  const normContent = originalContent.replace(/\r\n/g, "\n");
  const normOld = oldString.replace(/\r\n/g, "\n");
  const normNew = newString.replace(/\r\n/g, "\n");

  const normCount = countOccurrences(normContent, normOld);
  if (normCount > 0) {
    if (normCount > 1 && !replaceAll) {
      return {
        ok: false,
        error: `old_string ditemukan ${String(normCount)} kali setelah normalisasi newline (ambigu). Sertakan konteks tambahan atau set replace_all: true.`,
      };
    }
    const updated = replaceAll
      ? normContent.split(normOld).join(normNew)
      : normContent.replace(normOld, () => normNew);
    return {
      ok: true,
      content: usesCrlf ? updated.replace(/\n/g, "\r\n") : updated,
      strategy: "crlf-normalized",
      replacements: replaceAll ? normCount : 1,
    };
  }

  // 3. Indent-flexible line block match (cocok walau beda jumlah spasi/tab, mempertahankan indent asli file!)
  const contentLines = normContent.split("\n");
  const oldLines = normOld.split("\n");
  const newLines = normNew.split("\n");
  const windowSize = oldLines.length;

  if (windowSize > 0 && windowSize <= contentLines.length) {
    const oldDedented = dedentLines(oldLines).dedented;
    const indentMatches: Array<{ start: number; fileIndent: string }> = [];

    for (let i = 0; i <= contentLines.length - windowSize; i += 1) {
      const slice = contentLines.slice(i, i + windowSize);
      const { indent: fileIndent, dedented: sliceDedented } = dedentLines(slice);
      let same = true;
      for (let j = 0; j < windowSize; j += 1) {
        if (sliceDedented[j]?.trimEnd() !== oldDedented[j]?.trimEnd()) {
          same = false;
          break;
        }
      }
      if (same) {
        indentMatches.push({ start: i, fileIndent });
      }
    }

    if (indentMatches.length > 0) {
      if (indentMatches.length > 1 && !replaceAll) {
        return {
          ok: false,
          error: `Blok old_string ditemukan ${String(indentMatches.length)} kali (indent-flexible ambigu). Sertakan konteks tambahan atau set replace_all: true.`,
        };
      }
      const nextLines = [...contentLines];
      const targets = replaceAll ? [...indentMatches].reverse() : [indentMatches[0]!];
      for (const match of targets) {
        const replacementLines = reindentLines(newLines, match.fileIndent);
        nextLines.splice(match.start, windowSize, ...replacementLines);
      }
      const updated = nextLines.join("\n");
      return {
        ok: true,
        content: usesCrlf ? updated.replace(/\n/g, "\r\n") : updated,
        strategy: "indent-flexible",
        replacements: targets.length,
      };
    }

    // 4. Line-trimmed match (toleransi whitespace depan/belakang per baris)
    const trimmedOld = oldLines.map((l) => l.trim());
    const trimMatches: Array<{ start: number; fileIndent: string }> = [];
    for (let i = 0; i <= contentLines.length - windowSize; i += 1) {
      const slice = contentLines.slice(i, i + windowSize);
      let same = true;
      for (let j = 0; j < windowSize; j += 1) {
        if (slice[j]?.trim() !== trimmedOld[j]) {
          same = false;
          break;
        }
      }
      if (same) {
        trimMatches.push({ start: i, fileIndent: commonIndent(slice) });
      }
    }

    if (trimMatches.length > 0) {
      if (trimMatches.length > 1 && !replaceAll) {
        return {
          ok: false,
          error: `Blok old_string ditemukan ${String(trimMatches.length)} kali (line-trimmed ambigu). Sertakan konteks tambahan atau set replace_all: true.`,
        };
      }
      const nextLines = [...contentLines];
      const targets = replaceAll ? [...trimMatches].reverse() : [trimMatches[0]!];
      for (const match of targets) {
        const replacementLines = reindentLines(newLines, match.fileIndent);
        nextLines.splice(match.start, windowSize, ...replacementLines);
      }
      const updated = nextLines.join("\n");
      return {
        ok: true,
        content: usesCrlf ? updated.replace(/\n/g, "\r\n") : updated,
        strategy: "line-trimmed",
        replacements: targets.length,
      };
    }
  }

  return {
    ok: false,
    error: "old_string tidak ditemukan di file. Baca ulang file dengan Read sebelum mengedit.",
  };
}
