import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  ListModelsResult,
  RouterAliases,
  RouterModel,
  RouterStatus,
  UpdateRouterAliasesInput,
  UpdateRouterAliasesResult,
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
/** Status harus cepat (FE polling): 5s. Daftar model boleh lambat (router lokal ±2,7-4,9s): 15s. */
const STATUS_TIMEOUT_MS = 5000;
const MODELS_TIMEOUT_MS = 15000;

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
  };
}
