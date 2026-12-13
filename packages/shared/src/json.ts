import { z } from "zod";

/**
 * Kontrak JSON murni bersama (Fase 1).
 *
 * Seluruh tipe di paket ini hanya memakai bentuk JSON polos (string, number,
 * boolean, null, array, record) agar mudah dimirror ke struct serde di Rust
 * bila nanti dibungkus Tauri. Tidak ada tipe yang bergantung pada transport.
 */

/** Nilai JSON apa pun (hasil parsing JSON.parse). */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

/** Objek JSON bebas: input tool, payload tool_result mentah, dsb. */
export type JsonObject = { [key: string]: JsonValue };

export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(
  z.string(),
  jsonValueSchema,
);

/**
 * Konversi unknown hasil JSON.parse menjadi JsonValue secara defensif.
 * Mengembalikan undefined bila nilai bukan JSON murni (function, symbol, dll).
 */
export function toJsonValue(value: unknown): JsonValue | undefined {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    const out: JsonValue[] = [];
    for (const item of value) {
      const converted = toJsonValue(item);
      if (converted === undefined) return undefined;
      out.push(converted);
    }
    return out;
  }
  if (typeof value === "object") {
    const out: JsonObject = {};
    for (const [key, entry] of Object.entries(value)) {
      const converted = toJsonValue(entry);
      if (converted === undefined) return undefined;
      out[key] = converted;
    }
    return out;
  }
  return undefined;
}

/**
 * Bungkus nilai mentah yang tidak cocok dengan skema mana pun sebagai
 * JsonValue. Nilai yang bukan JSON murni (hanya mungkin terjadi bila parser
 * dipanggil dengan nilai non-JSON dari kode pemanggil) diperlakukan sebagai
 * null agar envelope selalu valid.
 */
export function toJsonValueOrNull(value: unknown): JsonValue {
  return toJsonValue(value) ?? null;
}

/** Narrowing: apakah nilai adalah objek JSON polos (non-null, non-array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrowing: apakah nilai adalah JsonValue. */
export function isJsonValue(value: unknown): value is JsonValue {
  return toJsonValue(value) !== undefined;
}
