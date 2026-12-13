import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  parseSessionHistoryLine,
  parseSessionHistoryLines,
  sessionHistoryEntrySchema,
  type SessionHistoryEntry,
} from "@claude-gui/shared";

/**
 * Test SessionHistoryEntry terhadap fixture repo (gate 5): potongan kecil
 * baris JSONL nyata dari sesi spike Fase 0b, dianonimkan path home-nya.
 * Test membaca fixture di repo — BUKAN homedir — sehingga lulus di mesin
 * mana pun. File test terpisah dari spike-contract.test.ts karena sumber
 * data (transkrip JSONL CLI) berbeda dari kontrak NDJSON.
 */

const testDir = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(testDir, "fixtures", "spike-session.jsonl");

export function jsonlFiles(): string[] {
  expect(existsSync(fixturePath), `fixture tidak ada: ${fixturePath}`).toBe(true);
  return [fixturePath];
}

function allEntries(): SessionHistoryEntry[] {
  return parseSessionHistoryLines(readFileSync(fixturePath, "utf8"));
}

describe("riwayat JSONL fixture repo (potongan nyata sesi spike)", () => {
  const entries = allEntries();

  it("memuat file nyata dan mengklasifikasikan setiap baris valid", () => {
    expect(jsonlFiles().length).toBeGreaterThan(0);
    expect(entries.length).toBeGreaterThan(0);
    const kinds = new Set(entries.map((e) => e.kind));
    expect(kinds).toContain("user");
    expect(kinds).toContain("assistant");
    expect(kinds).toContain("system");
    expect(kinds).toContain("summary");
    expect(kinds).toContain("other");
  });

  it("setiap entri lolos sessionHistoryEntrySchema", () => {
    for (const entry of entries) {
      expect(sessionHistoryEntrySchema.safeParse(entry).success).toBe(true);
    }
  });

  it('ada baris kind "user" dengan text mengandung "edit-sdk2" (sesi spike7)', () => {
    const found = entries.some((entry) => {
      if (entry.kind !== "user") return false;
      const content = entry.message["content"];
      if (!Array.isArray(content)) return false;
      return content.some(
        (block) =>
          typeof block === "object" &&
          block !== null &&
          !Array.isArray(block) &&
          block["type"] === "text" &&
          typeof block["text"] === "string" &&
          block["text"].includes("edit-sdk2"),
      );
    });
    expect(found).toBe(true);
  });

  it('ada baris kind "assistant" dengan message.model string non-kosong', () => {
    const found = entries.some(
      (entry) =>
        entry.kind === "assistant" &&
        typeof entry.message["model"] === "string" &&
        (entry.message["model"] as string).trim() !== "",
    );
    expect(found).toBe(true);
  });

  it('ada baris kind "summary" dari ai-title dengan raw.aiTitle string', () => {
    const found = entries.some(
      (entry) =>
        entry.kind === "summary" &&
        entry.raw["type"] === "ai-title" &&
        typeof entry.raw["aiTitle"] === "string" &&
        (entry.raw["aiTitle"] as string).trim() !== "",
    );
    expect(found).toBe(true);
  });

  it('baris type "user" tool-result (toolUseResult) terpetakan kind "user"', () => {
    const found = entries.some(
      (entry) =>
        entry.kind === "user" && entry.raw["toolUseResult"] !== undefined,
    );
    expect(found).toBe(true);
  });

  it("message untuk kind non-user/assistant adalah {} dan raw memuat baris penuh", () => {
    const others = entries.filter((e) => e.kind !== "user" && e.kind !== "assistant");
    expect(others.length).toBeGreaterThan(0);
    for (const entry of others) {
      expect(Object.keys(entry.message)).toEqual([]);
      expect(typeof entry.raw["type"]).toBe("string");
    }
  });
});

describe("parser riwayat toleran baris rusak", () => {
  it("baris bukan JSON di antara baris valid tidak throw dan baris valid tetap terbaca", () => {
    const validUser = JSON.stringify({
      type: "user",
      uuid: "u-1",
      timestamp: "2026-12-12T00:00:00.000Z",
      message: { role: "user", content: [{ type: "text", text: "halo" }] },
    });
    const validTitle = JSON.stringify({
      type: "ai-title",
      aiTitle: "Judul uji",
      sessionId: "s-1",
    });
    const text = [validUser, "INI BUKAN JSON {{{", validTitle, ""].join("\n");

    let entries: SessionHistoryEntry[] = [];
    expect(() => {
      entries = parseSessionHistoryLines(text);
    }).not.toThrow();
    expect(entries.length).toBe(2);
    expect(entries[0]?.kind).toBe("user");
    expect(entries[0]?.uuid).toBe("u-1");
    expect(entries[1]?.kind).toBe("summary");
    expect(entries[1]?.raw["aiTitle"]).toBe("Judul uji");
  });

  it("parseSessionHistoryLine mengembalikan null untuk baris rusak/kosong/non-objek", () => {
    expect(parseSessionHistoryLine("")).toBeNull();
    expect(parseSessionHistoryLine("   ")).toBeNull();
    expect(parseSessionHistoryLine("bukan json")).toBeNull();
    expect(parseSessionHistoryLine("42")).toBeNull();
    expect(parseSessionHistoryLine('["array"]')).toBeNull();
    expect(parseSessionHistoryLine("null")).toBeNull();
  });

  it("pemetaan kind mengikuti type + message.role; role tak cocok menjadi other", () => {
    const mismatched = parseSessionHistoryLine(
      JSON.stringify({
        type: "user",
        message: { role: "assistant", content: [] },
      }),
    );
    expect(mismatched?.kind).toBe("other");
    expect(mismatched?.message).toEqual({});

    const systemLine = parseSessionHistoryLine(
      JSON.stringify({ type: "system", subtype: "stop_hook_summary", uuid: "x-1" }),
    );
    expect(systemLine?.kind).toBe("system");
    expect(systemLine?.uuid).toBe("x-1");
  });
});
