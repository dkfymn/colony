import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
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
 * response, log, cache disk, atau pesan error. Response klien hanya membawa
 * boolean `tokenConfigured`. Semua pembacaan settings dibungkus agar
 * kegagalan parse tidak membocorkan isi file ke pesan error.
 *
 * Optimasi startup:
 *  - `getRouterStatus()` memeriksa `GET <root>/api/health` (~10ms di 9Router)
 *    alih-alih `GET /v1/models` (5–10s), dengan fallback ke `/v1/models`
 *    hanya bila endpoint `/api/health` mengembalikan 404/405.
 *  - `listModels()` memakai in-flight deduplication, TTL memori 5 menit,
 *    cache disk opsional (`models-cache.json`), dan stale-while-revalidate.
 *  - `generateGreeting()` memakai health-gated 1-slot pre-warmed buffer
 *    (`greeting-buffer.json`) saat `cacheDir` aktif: verifikasi 9Router
 *    hidup lewat `/api/health` (~10ms), sajikan 1 greeting segar sekali
 *    pakai, lalu isi ulang di background untuk pembukaan berikutnya.
 *
 * Dependensi injectable (fetchImpl/settingsFile/cacheDir/now) untuk test
 * tanpa jaringan dan tanpa menyentuh settings/cache asli.
 */

export const DEFAULT_ROUTER_BASE_URL = "http://127.0.0.1:20128/v1";
const MODELS_CACHE_MS = 300_000;
const MODELS_DISK_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const GREETING_BUFFER_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const HEALTH_TIMEOUT_MS = 3_000;
/** Fallback status ke /v1/models (router non-9Router) & daftar model: 15s. */
const STATUS_TIMEOUT_MS = 15_000;
const MODELS_TIMEOUT_MS = 15_000;
const GREETING_PRIMARY_TIMEOUT_MS = 8_000;
const GREETING_FALLBACK_TIMEOUT_MS = 6_000;
const MODELS_CACHE_FILENAME = "models-cache.json";
const GREETING_BUFFER_FILENAME = "greeting-buffer.json";
const STATIC_FALLBACK_GREETING: Record<"en" | "id", string> = {
  en: "What shall we build together today?",
  id: "Apa yang ingin kita bangun hari ini?",
};

export type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export interface RouterClientDeps {
  settingsFile: string;
  /**
   * Direktori cache persisten (mis. ~/.claude-gui) untuk models-cache.json
   * dan greeting-buffer.json. Bila undefined (default di unit test),
   * tidak ada pembacaan/penulisan disk maupun background refill.
   */
  cacheDir?: string;
  /** Override opsional nama model khusus untuk greeting (mis. model cepat via 9Router). */
  greetingModel?: string;
  fetchImpl?: FetchImpl;
  now?: () => number;
}

export interface RouterClient {
  getRouterStatus(): Promise<RouterStatus>;
  listModels(refresh?: boolean): Promise<ListModelsResult>;
  updateAliases(partial: UpdateRouterAliasesInput): Promise<UpdateRouterAliasesResult>;
  generateGreeting(options?: { locale?: "en" | "id" }): Promise<WelcomeGreetingResult>;
  /** Panggil LLM teks-saja via 9Router (mis. untuk compaction summary). */
  completePrompt?(options: {
    system?: string;
    prompt: string;
    model?: string;
    maxTokens?: number;
    timeoutMs?: number;
  }): Promise<string | null>;
  /** Pemanasan non-blocking saat server boot (hidrasi cache & siapkan buffer greeting). */
  warmup?(options?: { locale?: "en" | "id" }): void;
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

function healthUrlFromBase(baseUrl: string): string {
  const clean = stripTrailingSlash(baseUrl);
  const root = clean.endsWith("/v1") ? clean.slice(0, -3) : clean;
  return `${root}/api/health`;
}

interface DiskModelsCache {
  baseUrl: string;
  fetchedAtMs: number;
  fetchedAt: string;
  models: RouterModel[];
}

interface GreetingBufferSlot {
  greeting: string;
  model: string;
  generatedAtMs: number;
}

interface DiskGreetingBuffer {
  baseUrl: string;
  slots: Partial<Record<"en" | "id", GreetingBufferSlot>>;
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = join(
    dir,
    `.tmp.${String(process.pid)}.${String(Date.now())}.${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    await writeFile(tmpPath, `${JSON.stringify(value)}\n`, { mode: 0o600 });
    await rename(tmpPath, filePath);
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

function parseDiskModelsCache(raw: unknown): DiskModelsCache | undefined {
  if (!isRecord(raw)) return undefined;
  const baseUrl = stringOrUndefined(raw["baseUrl"]);
  const fetchedAt = stringOrUndefined(raw["fetchedAt"]);
  const fetchedAtMs = typeof raw["fetchedAtMs"] === "number" && Number.isFinite(raw["fetchedAtMs"])
    ? raw["fetchedAtMs"]
    : undefined;
  const modelsRaw = raw["models"];
  if (!baseUrl || !fetchedAt || fetchedAtMs === undefined || !Array.isArray(modelsRaw)) {
    return undefined;
  }
  const models: RouterModel[] = [];
  for (const item of modelsRaw) {
    if (!isRecord(item) || typeof item["id"] !== "string" || item["id"] === "") continue;
    const model: RouterModel = { id: item["id"] };
    if (typeof item["ownedBy"] === "string" && item["ownedBy"] !== "") {
      model.ownedBy = item["ownedBy"];
    }
    models.push(model);
  }
  if (models.length === 0) return undefined;
  return { baseUrl, fetchedAtMs, fetchedAt, models };
}

function parseGreetingSlot(raw: unknown): GreetingBufferSlot | undefined {
  if (!isRecord(raw)) return undefined;
  const greeting = stringOrUndefined(raw["greeting"]);
  const model = stringOrUndefined(raw["model"]);
  const generatedAtMs =
    typeof raw["generatedAtMs"] === "number" && Number.isFinite(raw["generatedAtMs"])
      ? raw["generatedAtMs"]
      : undefined;
  if (!greeting || !model || generatedAtMs === undefined) return undefined;
  return { greeting, model, generatedAtMs };
}

function parseDiskGreetingBuffer(raw: unknown): DiskGreetingBuffer | undefined {
  if (!isRecord(raw)) return undefined;
  const baseUrl = stringOrUndefined(raw["baseUrl"]);
  const slotsRaw = raw["slots"];
  if (!baseUrl || !isRecord(slotsRaw)) return undefined;
  const slots: Partial<Record<"en" | "id", GreetingBufferSlot>> = {};
  const en = parseGreetingSlot(slotsRaw["en"]);
  if (en) slots.en = en;
  const id = parseGreetingSlot(slotsRaw["id"]);
  if (id) slots.id = id;
  return { baseUrl, slots };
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
  const cacheDir = deps.cacheDir;
  const modelsCachePath = cacheDir !== undefined ? join(cacheDir, MODELS_CACHE_FILENAME) : undefined;
  const greetingBufferPath =
    cacheDir !== undefined ? join(cacheDir, GREETING_BUFFER_FILENAME) : undefined;
  const greetingModelOverride = stringOrUndefined(deps.greetingModel?.trim());

  let modelsCache: DiskModelsCache | undefined;
  let modelsDiskLoaded = false;
  let modelsInFlight: Promise<{ fetchedAt: string; models: RouterModel[] }> | undefined;

  let greetingBuffer: DiskGreetingBuffer | undefined;
  let greetingDiskLoaded = false;
  const greetingInFlight = new Map<"en" | "id", Promise<WelcomeGreetingResult>>();
  const refillInFlight = new Map<"en" | "id", Promise<boolean>>();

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

  async function probeRouterHealth(
    snapshot: SettingsSnapshot,
  ): Promise<{ online: true; latencyMs: number } | { online: false; error: string }> {
    const started = now();
    const headers = authHeaders(snapshot);
    try {
      const response = await fetchImpl(healthUrlFromBase(snapshot.baseUrl), {
        headers,
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      if (response.ok) {
        return { online: true, latencyMs: Math.max(0, Math.round(now() - started)) };
      }
      // Fallback ke /v1/models HANYA jika endpoint non-9Router tidak menyediakan /api/health.
      if (response.status === 404 || response.status === 405) {
        const fallback = await fetchImpl(`${normalizeV1Base(snapshot.baseUrl)}/models`, {
          headers,
          signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
        });
        if (fallback.ok) {
          return { online: true, latencyMs: Math.max(0, Math.round(now() - started)) };
        }
        return {
          online: false,
          error: `9Router merespons HTTP ${String(fallback.status)}`,
        };
      }
      return {
        online: false,
        error: `9Router merespons HTTP ${String(response.status)}`,
      };
    } catch {
      return {
        online: false,
        error: "9Router tidak dapat dijangkau",
      };
    }
  }

  async function hydrateModelsCacheFromDisk(expectedBaseUrl: string): Promise<void> {
    if (modelsDiskLoaded || modelsCachePath === undefined) return;
    modelsDiskLoaded = true;
    try {
      const text = await readFile(modelsCachePath, "utf8");
      const parsed = parseDiskModelsCache(JSON.parse(text) as unknown);
      if (
        parsed !== undefined &&
        parsed.baseUrl === expectedBaseUrl &&
        now() - parsed.fetchedAtMs <= MODELS_DISK_MAX_AGE_MS &&
        parsed.fetchedAtMs <= now() + 60_000
      ) {
        modelsCache = parsed;
      }
    } catch {
      // Cache disk opsional; hilang/rusak diabaikan dengan aman.
    }
  }

  function persistModelsCache(entry: DiskModelsCache): void {
    if (modelsCachePath === undefined) return;
    void writeJsonAtomic(modelsCachePath, entry).catch(() => undefined);
  }

  async function fetchModelsDeduped(
    snapshot: SettingsSnapshot,
  ): Promise<{ fetchedAt: string; models: RouterModel[] }> {
    if (modelsInFlight !== undefined) {
      return modelsInFlight;
    }
    const promise = (async (): Promise<{ fetchedAt: string; models: RouterModel[] }> => {
      try {
        const response = await fetchImpl(`${normalizeV1Base(snapshot.baseUrl)}/models`, {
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
          // boleh mengunci daftar kosong — panggilan berikut retry.
          if (modelsCache !== undefined && modelsCache.baseUrl === snapshot.baseUrl) {
            return { models: modelsCache.models, fetchedAt: modelsCache.fetchedAt };
          }
          return { models: [], fetchedAt: new Date(now()).toISOString() };
        }
        const fetchedAtMs = now();
        const entry: DiskModelsCache = {
          baseUrl: snapshot.baseUrl,
          fetchedAtMs,
          fetchedAt: new Date(fetchedAtMs).toISOString(),
          models,
        };
        modelsCache = entry;
        persistModelsCache(entry);
        return { models: entry.models, fetchedAt: entry.fetchedAt };
      } catch (error) {
        if (modelsCache !== undefined && modelsCache.baseUrl === snapshot.baseUrl) {
          return { models: modelsCache.models, fetchedAt: modelsCache.fetchedAt };
        }
        if (error instanceof Error && error.name === "ApiError") throw error;
        throw upstreamError();
      } finally {
        modelsInFlight = undefined;
      }
    })();
    modelsInFlight = promise;
    return promise;
  }

  async function hydrateGreetingBufferFromDisk(expectedBaseUrl: string): Promise<void> {
    if (greetingDiskLoaded || greetingBufferPath === undefined) return;
    greetingDiskLoaded = true;
    try {
      const text = await readFile(greetingBufferPath, "utf8");
      const parsed = parseDiskGreetingBuffer(JSON.parse(text) as unknown);
      if (parsed !== undefined && parsed.baseUrl === expectedBaseUrl) {
        greetingBuffer = parsed;
      }
    } catch {
      // Buffer greeting opsional; hilang/rusak diabaikan dengan aman.
    }
  }

  function persistGreetingBuffer(): void {
    if (greetingBufferPath === undefined) return;
    const current = greetingBuffer;
    const hasAny =
      current !== undefined && (current.slots.en !== undefined || current.slots.id !== undefined);
    if (!hasAny || current === undefined) {
      void unlink(greetingBufferPath).catch(() => undefined);
      return;
    }
    void writeJsonAtomic(greetingBufferPath, current).catch(() => undefined);
  }

  function peekFreshGreetingSlot(
    baseUrl: string,
    locale: "en" | "id",
  ): GreetingBufferSlot | undefined {
    if (greetingBuffer === undefined || greetingBuffer.baseUrl !== baseUrl) return undefined;
    const slot = greetingBuffer.slots[locale];
    if (slot === undefined) return undefined;
    if (now() - slot.generatedAtMs > GREETING_BUFFER_MAX_AGE_MS || slot.generatedAtMs > now() + 60_000) {
      delete greetingBuffer.slots[locale];
      persistGreetingBuffer();
      return undefined;
    }
    return slot;
  }

  function popFreshGreetingSlot(
    baseUrl: string,
    locale: "en" | "id",
  ): GreetingBufferSlot | undefined {
    const slot = peekFreshGreetingSlot(baseUrl, locale);
    if (slot === undefined || greetingBuffer === undefined) return undefined;
    delete greetingBuffer.slots[locale];
    persistGreetingBuffer();
    return slot;
  }

  function findFreshGreetingSlot(
    baseUrl: string,
    locale: "en" | "id",
  ): { slotLocale: "en" | "id"; slot: GreetingBufferSlot } | undefined {
    const exact = peekFreshGreetingSlot(baseUrl, locale);
    if (exact !== undefined) return { slotLocale: locale, slot: exact };
    const altLocale: "en" | "id" = locale === "id" ? "en" : "id";
    const alt = peekFreshGreetingSlot(baseUrl, altLocale);
    if (alt !== undefined) return { slotLocale: altLocale, slot: alt };
    return undefined;
  }

  function storeGreetingSlot(
    baseUrl: string,
    locale: "en" | "id",
    greeting: string,
    model: string,
  ): void {
    if (greetingBuffer === undefined || greetingBuffer.baseUrl !== baseUrl) {
      greetingBuffer = { baseUrl, slots: {} };
    }
    greetingBuffer.slots[locale] = {
      greeting,
      model,
      generatedAtMs: now(),
    };
    persistGreetingBuffer();
  }

  async function fetchLiveGreeting(
    snapshot: SettingsSnapshot,
    locale: "en" | "id",
  ): Promise<WelcomeGreetingResult> {
    const v1Base = normalizeV1Base(snapshot.baseUrl);
    const started = now();

    // Pilih model tercepat: override eksplisit -> alias tercepat -> cache model -> /v1/models.
    let modelId =
      greetingModelOverride ??
      snapshot.aliases.fable ??
      snapshot.aliases.haiku ??
      snapshot.aliases.sonnet ??
      snapshot.aliases.opus;

    if (!modelId && modelsCache !== undefined && modelsCache.baseUrl === snapshot.baseUrl) {
      modelId = modelsCache.models[0]?.id;
    }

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
          max_tokens: 160,
          temperature: 1.0,
          thinking: { type: "disabled" },
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
        signal: AbortSignal.timeout(GREETING_PRIMARY_TIMEOUT_MS),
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
          max_tokens: 160,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(GREETING_FALLBACK_TIMEOUT_MS),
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
  }

  function scheduleGreetingRefill(snapshot: SettingsSnapshot, locale: "en" | "id"): void {
    if (greetingBufferPath === undefined) return;
    if (refillInFlight.has(locale)) return;
    const task = (async (): Promise<boolean> => {
      try {
        const res = await fetchLiveGreeting(snapshot, locale);
        if (res.ok && res.greeting && res.model) {
          storeGreetingSlot(snapshot.baseUrl, locale, res.greeting, res.model);
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        refillInFlight.delete(locale);
      }
    })();
    refillInFlight.set(locale, task);
    void task;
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
      const health = await probeRouterHealth(snapshot);
      if (!health.online) {
        return {
          online: false,
          baseUrl: snapshot.baseUrl,
          latencyMs: null,
          tokenConfigured: snapshot.token !== undefined,
          aliases: snapshot.aliases,
          error: health.error,
        };
      }
      return {
        online: true,
        baseUrl: snapshot.baseUrl,
        latencyMs: health.latencyMs,
        tokenConfigured: snapshot.token !== undefined,
        aliases: snapshot.aliases,
      };
    },

    async listModels(refresh?: boolean): Promise<ListModelsResult> {
      // MINOR reviewer: snapshot gagal -> cache lama bila ada (aliases {}
      // karena settings tidak terbaca), selain itu 502 generik.
      let snapshot: SettingsSnapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        if (modelsCache !== undefined) {
          return { aliases: {}, models: modelsCache.models, fetchedAt: modelsCache.fetchedAt };
        }
        throw upstreamError();
      }

      if (modelsCache !== undefined && modelsCache.baseUrl !== snapshot.baseUrl) {
        modelsCache = undefined;
      }
      if (modelsCache === undefined) {
        await hydrateModelsCacheFromDisk(snapshot.baseUrl);
      }

      if (modelsCache !== undefined && refresh !== true) {
        const isFresh = now() - modelsCache.fetchedAtMs < MODELS_CACHE_MS;
        if (!isFresh) {
          // Stale-while-revalidate: sajikan cache instan, segarkan di background.
          void fetchModelsDeduped(snapshot).catch(() => undefined);
        }
        return {
          aliases: snapshot.aliases,
          models: modelsCache.models,
          fetchedAt: modelsCache.fetchedAt,
        };
      }

      const result = await fetchModelsDeduped(snapshot);
      return {
        aliases: snapshot.aliases,
        models: result.models,
        fetchedAt: result.fetchedAt,
      };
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
      const locale = options?.locale === "id" ? "id" : "en";
      const existing = greetingInFlight.get(locale);
      if (existing !== undefined) return existing;

      const task = (async (): Promise<WelcomeGreetingResult> => {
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

        if (greetingBufferPath !== undefined) {
          await hydrateGreetingBufferFromDisk(snapshot.baseUrl);
          const matched = findFreshGreetingSlot(snapshot.baseUrl, locale);
          if (matched !== undefined) {
            // Wajib verifikasi 9Router benar-benar hidup (~10ms) sebelum menyajikan buffer.
            const health = await probeRouterHealth(snapshot);
            if (!health.online) {
              return {
                ok: false,
                latencyMs: null,
                error: health.error,
              };
            }
            const consumed = popFreshGreetingSlot(snapshot.baseUrl, matched.slotLocale);
            if (consumed !== undefined) {
              scheduleGreetingRefill(snapshot, locale);
              return {
                ok: true,
                greeting: consumed.greeting,
                model: consumed.model,
                latencyMs: health.latencyMs,
              };
            }
          }

          // Jika warmup() saat boot sudah lebih dulu menjalankan generate di background,
          // tumpangi request yang sedang berjalan agar tidak dobel inferensi.
          const altLocale: "en" | "id" = locale === "id" ? "en" : "id";
          const pendingLocale: "en" | "id" | undefined = refillInFlight.has(locale)
            ? locale
            : refillInFlight.has(altLocale)
              ? altLocale
              : undefined;
          const pendingRefill =
            pendingLocale !== undefined ? refillInFlight.get(pendingLocale) : undefined;
          if (pendingRefill !== undefined && pendingLocale !== undefined) {
            const started = now();
            const filled = await pendingRefill;
            if (filled) {
              const consumed = popFreshGreetingSlot(snapshot.baseUrl, pendingLocale);
              if (consumed !== undefined) {
                scheduleGreetingRefill(snapshot, locale);
                return {
                  ok: true,
                  greeting: consumed.greeting,
                  model: consumed.model,
                  latencyMs: Math.max(0, Math.round(now() - started)),
                };
              }
            }
          }
        }

        const live = await fetchLiveGreeting(snapshot, locale);
        if (live.ok) {
          if (greetingBufferPath !== undefined) {
            scheduleGreetingRefill(snapshot, locale);
          }
          return live;
        }

        // Bila 9Router merespons secara HTTP (mis. 429/5xx/teks kosong), atau
        // /api/health membuktikan 9Router sehat meski inferensi LLM timeout,
        // sajikan fallback statis agar Welcome tidak terkunci. Bila 9Router
        // benar-benar offline, tetap kembalikan ok:false.
        if (live.latencyMs !== null) {
          return {
            ok: true,
            greeting: STATIC_FALLBACK_GREETING[locale],
            model: live.model ?? "fallback",
            latencyMs: live.latencyMs,
          };
        }
        const health = await probeRouterHealth(snapshot);
        if (health.online) {
          return {
            ok: true,
            greeting: STATIC_FALLBACK_GREETING[locale],
            model: live.model ?? "fallback",
            latencyMs: health.latencyMs,
          };
        }
        return live;
      })().finally(() => {
        greetingInFlight.delete(locale);
      });

      greetingInFlight.set(locale, task);
      return task;
    },

    async completePrompt(options: {
      system?: string;
      prompt: string;
      model?: string;
      maxTokens?: number;
      timeoutMs?: number;
    }): Promise<string | null> {
      let snapshot: SettingsSnapshot;
      try {
        snapshot = await readSnapshot();
      } catch {
        return null;
      }
      const modelId =
        (options.model && options.model.trim() !== "" ? options.model.trim() : undefined) ??
        snapshot.aliases.sonnet ??
        snapshot.aliases.haiku ??
        snapshot.aliases.opus ??
        snapshot.aliases.fable ??
        "claude-sonnet-4-5";
      const v1Base = snapshot.baseUrl.endsWith("/v1")
        ? snapshot.baseUrl
        : `${snapshot.baseUrl}/v1`;
      const maxTokens = Math.max(256, Math.min(4096, Math.round(options.maxTokens ?? 1800)));
      const timeoutMs = Math.max(2_000, Math.min(45_000, Math.round(options.timeoutMs ?? 20_000)));
      const system = options.system?.trim() || "You are a concise, precise technical summarizer.";

      try {
        const res = await fetchImpl(`${v1Base}/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "anthropic-version": "2023-06-01",
            ...(snapshot.token !== undefined ? { "x-api-key": snapshot.token } : {}),
            ...authHeaders(snapshot),
          },
          body: JSON.stringify({
            model: modelId,
            max_tokens: maxTokens,
            temperature: 0.2,
            thinking: { type: "disabled" },
            system,
            messages: [{ role: "user", content: options.prompt }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          const text = extractGreetingText(await res.text())?.trim();
          if (text) return text;
        }
      } catch {
        // Lanjut coba jalur OpenAI-compatible
      }

      try {
        const res = await fetchImpl(`${v1Base}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...authHeaders(snapshot),
          },
          body: JSON.stringify({
            model: modelId,
            temperature: 0.2,
            max_tokens: maxTokens,
            messages: [
              { role: "system", content: system },
              { role: "user", content: options.prompt },
            ],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          const text = extractGreetingText(await res.text())?.trim();
          if (text) return text;
        }
      } catch {
        // Fallback ke ringkasan lokal oleh pemanggil
      }
      return null;
    },

    warmup(options?: { locale?: "en" | "id" }): void {
      if (cacheDir === undefined) return;
      const locale = options?.locale === "id" ? "id" : "en";
      void (async () => {
        let snapshot: SettingsSnapshot;
        try {
          snapshot = await readSnapshot();
        } catch {
          return;
        }
        await Promise.all([
          hydrateModelsCacheFromDisk(snapshot.baseUrl),
          hydrateGreetingBufferFromDisk(snapshot.baseUrl),
        ]);
        if (peekFreshGreetingSlot(snapshot.baseUrl, locale) === undefined) {
          const health = await probeRouterHealth(snapshot);
          if (health.online) {
            scheduleGreetingRefill(snapshot, locale);
          }
        }
      })().catch(() => undefined);
    },
  };
}
