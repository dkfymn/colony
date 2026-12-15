import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  ListModelsResult,
  RouterAliases,
  RouterModel,
  RouterStatus,
  UpdateRouterAliasesInput,
  UpdateRouterAliasesResult,
  WelcomeGreetingResult,
} from "@claude-gui/shared";
import { internalError, upstreamError } from "./errors.js";

/**
 * Klien 9Router + pembaca/pengubah ~/.claude/settings.json (server-only).
 *
 * Batas token (gate keamanan Fase 2A): token dari blok env settings HANYA
 * dipakai sebagai header Authorization ke 9Router; ia tidak pernah masuk
 * response, log, atau pesan error. Response klien hanya membawa boolean
 * `tokenConfigured`. Semua pembacaan settings dibungkus agar kegagalan
 * parse tidak membocorkan isi file ke pesan error.
 *
 * Dependensi injectable (fetchImpl/settingsFile/now) untuk test tanpa
 * jaringan dan tanpa menyentuh settings asli.
 */

export const DEFAULT_ROUTER_BASE_URL = "http://127.0.0.1:20128/v1";
const MODELS_CACHE_MS = 30_000;
/** Status & daftar model ke router lokal (±2,7-7s saat dingin): 15s. */
const STATUS_TIMEOUT_MS = 15000;
const MODELS_TIMEOUT_MS = 15000;
const GREETING_TIMEOUT_MS = 12000;

export type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export interface RouterClientDeps {
  settingsFile: string;
  fetchImpl?: FetchImpl;
  now?: () => number;
}

export interface RouterClient {
  getRouterStatus(): Promise<RouterStatus>;
  listModels(refresh?: boolean): Promise<ListModelsResult>;
  updateAliases(partial: UpdateRouterAliasesInput): Promise<UpdateRouterAliasesResult>;
  generateGreeting(options?: { locale?: "en" | "id" }): Promise<WelcomeGreetingResult>;
}

interface SettingsSnapshot {
  baseUrl: string;
  token: string | undefined;
  aliases: RouterAliases;
}

const ALIAS_KEYS = [
  ["opus", "ANTHROPIC_DEFAULT_OPUS_MODEL"],
  ["sonnet", "ANTHROPIC_DEFAULT_SONNET_MODEL"],
  ["haiku", "ANTHROPIC_DEFAULT_HAIKU_MODEL"],
  ["fable", "ANTHROPIC_DEFAULT_FABLE_MODEL"],
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function normalizeV1Base(baseUrl: string): string {
  const clean = stripTrailingSlash(baseUrl);
  return clean.endsWith("/v1") ? clean : `${clean}/v1`;
}

function sanitizeGreetingText(raw: string): string | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const firstLine = withoutThink
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, "")
        .replace(/^[-*•]\s*/, "")
        .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, "")
        .replace(/\*\*|__/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .find((line) => line.length >= 3);
  if (!firstLine) return null;
  return firstLine.length > 72 ? `${firstLine.slice(0, 69).trimEnd()}…` : firstLine;
}

function extractOpenAiContent(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body["choices"])) return "";
  const first = body["choices"][0];
  if (!isRecord(first)) return "";
  const msg = first["message"];
  if (isRecord(msg) && typeof msg["content"] === "string") return msg["content"];
  if (typeof first["text"] === "string") return first["text"];
  return "";
}

function extractAnthropicContent(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body["content"])) return "";
  return (body["content"] as unknown[])
    .filter((b): b is { type: "text"; text: string } => isRecord(b) && b["type"] === "text" && typeof b["text"] === "string")
    .map((b) => b.text)
    .join("\n");
}

/**
 * Ekstrak teks greeting dari body respons router dalam bentuk apa pun:
 * JSON Anthropic/OpenAI, SSE Anthropic (delta `text_delta` diakumulasi),
 * atau SSE OpenAI (`choices[].delta.content`, diakhiri `[DONE]`).
 * 9Router menjawab `/v1/messages` sebagai SSE (`text/event-stream`)
 * meskipun `stream` tidak diminta, jadi `.json()` langsung akan throw
 * dan greeting yang sebenarnya berhasil ikut gagal.
 */
function extractGreetingText(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return extractAnthropicContent(parsed) || extractOpenAiContent(parsed);
    } catch {
      return "";
    }
  }
  let text = "";
  for (const line of bodyText.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith("data:")) continue;
    const payload = trimmedLine.slice("data:".length).trim();
    if (!payload || payload === "[DONE]") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const delta = parsed["delta"];
    if (
      parsed["type"] === "content_block_delta" &&
      isRecord(delta) &&
      delta["type"] === "text_delta" &&
      typeof delta["text"] === "string"
    ) {
      text += delta["text"];
      continue;
    }
    const choices = parsed["choices"];
    if (Array.isArray(choices)) {
      const first = choices[0] as unknown;
      if (isRecord(first)) {
        const choiceDelta = first["delta"];
        if (isRecord(choiceDelta) && typeof choiceDelta["content"] === "string") {
          text += choiceDelta["content"];
        } else if (typeof first["text"] === "string") {
          text += first["text"];
        }
      }
    }
  }
  return text;
}

function timeContextLabel(ms: number): { period: string; weekday: string } {
  const d = new Date(ms);
  const hour = d.getHours();
  const period =
    hour >= 5 && hour < 12
      ? "morning"
      : hour >= 12 && hour < 17
        ? "afternoon"
        : hour >= 17 && hour < 22
          ? "evening"
          : "late night";
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return { period, weekday: days[d.getDay()] ?? "today" };
}

function aliasesFromEnv(env: Record<string, unknown>): RouterAliases {
  const aliases: RouterAliases = {};
  for (const [field, envKey] of ALIAS_KEYS) {
    const value = stringOrUndefined(env[envKey]);
    if (value !== undefined) aliases[field] = value;
  }
  return aliases;
}

interface ModelsResponseItem {
  id?: unknown;
  owned_by?: unknown;
}

function parseModelsBody(body: unknown): RouterModel[] {
  if (!isRecord(body) || !Array.isArray(body["data"])) return [];
  const models: RouterModel[] = [];
  for (const item of body["data"] as ModelsResponseItem[]) {
    if (!isRecord(item) || typeof item["id"] !== "string") continue;
    const model: RouterModel = { id: item["id"] };
    if (typeof item["owned_by"] === "string") model.ownedBy = item["owned_by"];
    models.push(model);
  }
  return models;
}

export function createRouterClient(deps: RouterClientDeps): RouterClient {
  const fetchImpl: FetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init));
  const now = deps.now ?? (() => Date.now());
  let cache: { fetchedAtMs: number; fetchedAt: string; models: RouterModel[] } | undefined;

  async function readSettingsJson(): Promise<Record<string, unknown>> {
    let text: string;
    try {
      text = await readFile(deps.settingsFile, "utf8");
    } catch {
      throw internalError("Settings CLI tidak dapat dibaca");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      throw internalError("Settings CLI bukan JSON valid");
    }
    if (!isRecord(parsed)) {
      throw internalError("Settings CLI bukan JSON valid");
    }
    return parsed;
  }

  async function readSnapshot(): Promise<SettingsSnapshot> {
    const settings = await readSettingsJson();
    const envRaw = settings["env"];
    const env: Record<string, unknown> = isRecord(envRaw) ? envRaw : {};
    const baseUrlRaw = stringOrUndefined(env["ANTHROPIC_BASE_URL"]);
    return {
      baseUrl: stripTrailingSlash(baseUrlRaw ?? DEFAULT_ROUTER_BASE_URL),
      token: stringOrUndefined(env["ANTHROPIC_AUTH_TOKEN"]),
      aliases: aliasesFromEnv(env),
    };
  }

  function authHeaders(snapshot: SettingsSnapshot): Record<string, string> {
    return snapshot.token !== undefined
      ? { authorization: `Bearer ${snapshot.token}` }
      : {};
  }

  return {
    async getRouterStatus(): Promise<RouterStatus> {
      // MINOR reviewer: snapshot gagal (settings hilang/rusak) TIDAK boleh
      // melempar dari endpoint status — kembalikan offline generik.
      let snapshot: SettingsSnapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        return {
          online: false,
          baseUrl: DEFAULT_ROUTER_BASE_URL,
          latencyMs: null,
          tokenConfigured: false,
          aliases: {},
          error: "Settings CLI tidak dapat dibaca",
        };
      }
      const started = now();
      try {
        const response = await fetchImpl(`${snapshot.baseUrl}/models`, {
          headers: authHeaders(snapshot),
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        if (!response.ok) {
          return {
            online: false,
            baseUrl: snapshot.baseUrl,
            latencyMs: null,
            tokenConfigured: snapshot.token !== undefined,
            aliases: snapshot.aliases,
            error: `9Router merespons HTTP ${String(response.status)}`,
          };
        }
        return {
          online: true,
          baseUrl: snapshot.baseUrl,
          latencyMs: Math.max(0, Math.round(now() - started)),
          tokenConfigured: snapshot.token !== undefined,
          aliases: snapshot.aliases,
        };
      } catch {
        return {
          online: false,
          baseUrl: snapshot.baseUrl,
          latencyMs: null,
          tokenConfigured: snapshot.token !== undefined,
          aliases: snapshot.aliases,
          error: "9Router tidak dapat dijangkau",
        };
      }
    },

    async listModels(refresh?: boolean): Promise<ListModelsResult> {
      // MINOR reviewer: snapshot gagal -> cache lama bila ada (aliases {}
      // karena settings tidak terbaca), selain itu 502 generik.
      let snapshot: SettingsSnapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        if (cache !== undefined) {
          return { aliases: {}, models: cache.models, fetchedAt: cache.fetchedAt };
        }
        throw upstreamError();
      }
      const fresh = cache !== undefined && now() - cache.fetchedAtMs < MODELS_CACHE_MS;
      if (fresh && refresh !== true && cache !== undefined) {
        return { aliases: snapshot.aliases, models: cache.models, fetchedAt: cache.fetchedAt };
      }

      try {
        const response = await fetchImpl(`${snapshot.baseUrl}/models`, {
          headers: authHeaders(snapshot),
          signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
        });
        if (!response.ok) throw upstreamError();
        let body: unknown;
        try {
          body = (await response.json()) as unknown;
        } catch {
          body = undefined;
        }
        const models = parseModelsBody(body);
        if (models.length === 0) {
          // Parse kosong JANGAN masuk cache: body kosong/rusak sesaat tidak
          // boleh mengunci daftar kosong selama 30s — panggilan berikut
          // retry. Upstream yang benar-benar kosong pun tidak di-cache
          // (perilaku sama, didokumentasikan di sini). Cache lama tetap
          // disajikan apa adanya bila ada.
          if (cache !== undefined) {
            return { aliases: snapshot.aliases, models: cache.models, fetchedAt: cache.fetchedAt };
          }
          return { aliases: snapshot.aliases, models: [], fetchedAt: new Date(now()).toISOString() };
        }
        cache = { fetchedAtMs: now(), fetchedAt: new Date(now()).toISOString(), models };
        return { aliases: snapshot.aliases, models, fetchedAt: cache.fetchedAt };
      } catch (error) {
        if (cache !== undefined) {
          return { aliases: snapshot.aliases, models: cache.models, fetchedAt: cache.fetchedAt };
        }
        if (error instanceof Error && error.name === "ApiError") throw error;
        throw upstreamError();
      }
    },

    async updateAliases(partial: UpdateRouterAliasesInput): Promise<UpdateRouterAliasesResult> {
      const settings = await readSettingsJson();
      const envRaw = settings["env"];
      const env: Record<string, unknown> = isRecord(envRaw) ? envRaw : {};
      settings["env"] = env;

      for (const [field, envKey] of ALIAS_KEYS) {
        const value = partial[field];
        if (value !== undefined) env[envKey] = value;
      }

      const tmpPath = join(
        dirname(deps.settingsFile),
        `settings.json.tmp.${String(process.pid)}.${String(Date.now())}.${Math.random().toString(36).slice(2, 8)}`,
      );
      try {
        await writeFile(tmpPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
        await rename(tmpPath, deps.settingsFile);
      } catch {
        throw internalError("Gagal menulis settings CLI");
      }
      return { aliases: aliasesFromEnv(env) };
    },

    async generateGreeting(options?: { locale?: "en" | "id" }): Promise<WelcomeGreetingResult> {
      let snapshot: SettingsSnapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        return {
          ok: false,
          latencyMs: null,
          error: "Settings CLI tidak dapat dibaca",
        };
      }

      const v1Base = normalizeV1Base(snapshot.baseUrl);
      const started = now();

      // Pilih model tercepat dari alias; jika belum dikonfigurasi, ambil model pertama dari /models.
      let modelId =
        snapshot.aliases.fable ??
        snapshot.aliases.haiku ??
        snapshot.aliases.sonnet ??
        snapshot.aliases.opus;

      if (!modelId) {
        try {
          const modelsRes = await fetchImpl(`${v1Base}/models`, {
            headers: authHeaders(snapshot),
            signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
          });
          if (!modelsRes.ok) {
            return {
              ok: false,
              latencyMs: null,
              error: `9Router merespons HTTP ${String(modelsRes.status)}`,
            };
          }
          const parsed = parseModelsBody((await modelsRes.json()) as unknown);
          modelId = parsed[0]?.id;
        } catch {
          return {
            ok: false,
            latencyMs: null,
            error: "9Router tidak dapat dijangkau",
          };
        }
      }

      if (!modelId) {
        return {
          ok: false,
          latencyMs: null,
          error: "Tidak ada model tersedia di 9Router",
        };
      }

      const locale = options?.locale === "id" ? "id" : "en";
      const { period, weekday } = timeContextLabel(now());
      const nonce = randomUUID().slice(0, 8);
      const langInstruction =
        locale === "id"
          ? "Write in natural, warm Indonesian."
          : "Write in natural, warm English.";

      const systemPrompt =
        "You write the single short welcome headline on the home screen of Colony, a calm local AI coding workshop. " +
        "Produce ONE fresh, original, inviting question or short thought for a software builder (3 to 7 words). " +
        "Vary the angle creatively every time (crafting, shipping, refactoring, debugging, exploring ideas, calm focus). " +
        "Avoid clichés like 'What are we building today?' or 'How can I help?'. " +
        "Output ONLY the plain headline text — no quotes, no emojis, no markdown, no explanation.";

      const userPrompt = `${langInstruction} Local context: ${weekday} ${period}. Fresh variation seed: ${nonce}.`;

      // Dua transport dicoba berurutan; kegagalan satu transport
      // (throw/timeout, HTTP non-ok, atau teks kosong) tidak langsung
      // menyerah — transport berikutnya tetap dicoba. Urutan Anthropic
      // dulu karena konfigurasi router berbentuk Anthropic
      // (ANTHROPIC_BASE_URL/token/alias ANTHROPIC_DEFAULT_*_MODEL) dan
      // 9Router menjawab /v1/messages dengan SSE yang berhasil untuk
      // model terpilih, sedangkan /chat/completions pada model yang sama
      // dapat gagal HTTP setelah jauh melampaui timeout greeting.
      type AttemptOutcome =
        | { kind: "text"; text: string }
        | { kind: "http"; status: number }
        | { kind: "threw" };
      const attempt = async (call: () => Promise<Response>): Promise<AttemptOutcome> => {
        try {
          const response = await call();
          if (!response.ok) return { kind: "http", status: response.status };
          return { kind: "text", text: extractGreetingText(await response.text()) };
        } catch {
          return { kind: "threw" };
        }
      };
      const latencyNow = (): number => Math.max(0, Math.round(now() - started));

      // 1. Jalur utama: Anthropic POST /v1/messages (JSON atau SSE)
      const anthropic = await attempt(() =>
        fetchImpl(`${v1Base}/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "anthropic-version": "2023-06-01",
            ...(snapshot.token !== undefined ? { "x-api-key": snapshot.token } : {}),
            ...authHeaders(snapshot),
          },
          body: JSON.stringify({
            model: modelId,
            max_tokens: 96,
            temperature: 1.0,
            system: systemPrompt,
            messages: [{ role: "user", content: userPrompt }],
          }),
          signal: AbortSignal.timeout(GREETING_TIMEOUT_MS),
        }),
      );
      if (anthropic.kind === "text") {
        const greeting = sanitizeGreetingText(anthropic.text);
        if (greeting) {
          return { ok: true, greeting, model: modelId, latencyMs: latencyNow() };
        }
      }

      // 2. Fallback: OpenAI-compatible POST /v1/chat/completions (JSON atau SSE)
      const openAi = await attempt(() =>
        fetchImpl(`${v1Base}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...authHeaders(snapshot),
          },
          body: JSON.stringify({
            model: modelId,
            temperature: 1.05,
            max_tokens: 96,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(GREETING_TIMEOUT_MS),
        }),
      );
      if (openAi.kind === "text") {
        const greeting = sanitizeGreetingText(openAi.text);
        if (greeting) {
          return { ok: true, greeting, model: modelId, latencyMs: latencyNow() };
        }
      }

      const httpStatus =
        openAi.kind === "http" ? openAi.status : anthropic.kind === "http" ? anthropic.status : undefined;
      if (httpStatus !== undefined) {
        return {
          ok: false,
          model: modelId,
          latencyMs: latencyNow(),
          error: `9Router merespons HTTP ${String(httpStatus)}`,
        };
      }
      if (anthropic.kind === "text" || openAi.kind === "text") {
        return {
          ok: false,
          model: modelId,
          latencyMs: latencyNow(),
          error: "9Router mengembalikan teks greeting kosong",
        };
      }
      return {
        ok: false,
        model: modelId,
        latencyMs: null,
        error: "9Router tidak dapat dijangkau",
      };
    },
  };
}
