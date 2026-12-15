import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createRouterClient, type FetchImpl } from "../src/router-client.js";
import { SessionManager } from "../src/session-manager.js";
import { createFakeHarness } from "./fake-engine.js";

/**
 * Test router 9Router (Fase 2A) dengan fetch dan settingsFile injectable.
 * Token settings selalu FAKE ("fake-token-jangan-bocor") dan test
 * mengassert string itu TIDAK PERNAH muncul di body respons mana pun.
 */

const FAKE_TOKEN = "fake-token-jangan-bocor";
const HTTP_TOKEN = "http-token-uji-0123456789abcdef";

interface SettingsFixture {
  dir: string;
  settingsFile: string;
  initial: Record<string, unknown>;
}

async function writeSettings(base: Record<string, unknown>): Promise<SettingsFixture> {
  const dir = await mkdtemp(join(tmpdir(), "claude-gui-router-settings-"));
  const settingsFile = join(dir, "settings.json");
  await writeFile(settingsFile, `${JSON.stringify(base, null, 2)}\n`, "utf8");
  return { dir, settingsFile, initial: base };
}

function baseSettings(): Record<string, unknown> {
  return {
    env: {
      ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1/",
      ANTHROPIC_AUTH_TOKEN: FAKE_TOKEN,
      ANTHROPIC_DEFAULT_OPUS_MODEL: "opus-lama",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "haiku-lama",
      CUSTOM_ANOTHER_KEY: "nilai-asing",
    },
    permissions: { allow: ["Read"] },
    customTop: 42,
  };
}

function okModelsFetch(counter: { calls: number }, seenHeaders?: Record<string, string>[]): FetchImpl {
  return async (_url, init) => {
    counter.calls += 1;
    if (seenHeaders !== undefined) {
      const raw = (init?.headers ?? {}) as Record<string, string>;
      seenHeaders.push(raw);
    }
    return new Response(
      JSON.stringify({
        data: [
          { id: "top-models[1m]", owned_by: "9router" },
          { id: "model-kedua" },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
}

describe("router client: status", () => {
  it("online: latency number, tokenConfigured true, token tidak bocor, Bearer terkirim ke router", async () => {
    const fixture = await writeSettings(baseSettings());
    const seen: Record<string, string>[] = [];
    let nowMs = 1000;
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url, init) => {
        seen.push((init?.headers ?? {}) as Record<string, string>);
        nowMs += 25;
        return okModelsFetch({ calls: 0 })(url, init);
      },
      now: () => nowMs,
    });

    const status = await client.getRouterStatus();
    expect(status.online).toBe(true);
    expect(status.baseUrl).toBe("http://127.0.0.1:20128/v1");
    expect(typeof status.latencyMs).toBe("number");
    expect(status.tokenConfigured).toBe(true);
    expect(status.aliases.opus).toBe("opus-lama");
    expect(status.error).toBeUndefined();
    expect(JSON.stringify(status)).not.toContain(FAKE_TOKEN);
    expect(seen[0]?.["authorization"]).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  it("offline (fetch throw): online false, latencyMs null, error ada, tokenConfigured benar, tanpa token", async () => {
    const fixture = await writeSettings(baseSettings());
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED 127.0.0.1:20128");
      },
    });

    const status = await client.getRouterStatus();
    expect(status.online).toBe(false);
    expect(status.latencyMs).toBeNull();
    expect(typeof status.error).toBe("string");
    expect(status.tokenConfigured).toBe(true);
    expect(JSON.stringify(status)).not.toContain(FAKE_TOKEN);
  });

  it("offline (HTTP non-2xx): online false dengan error generik", async () => {
    const fixture = await writeSettings(baseSettings());
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async () => new Response("no", { status: 503 }),
    });
    const status = await client.getRouterStatus();
    expect(status.online).toBe(false);
    expect(status.error).toContain("503");
    expect(JSON.stringify(status)).not.toContain(FAKE_TOKEN);
  });
});

describe("router client: models + cache 30s", () => {
  it("mapping owned_by->ownedBy; dua panggilan dalam 30s = fetch sekali; refresh:true = fetch kedua; fetchedAt terisi", async () => {
    const fixture = await writeSettings(baseSettings());
    const counter = { calls: 0 };
    let nowMs = 5000;
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: okModelsFetch(counter),
      now: () => nowMs,
    });

    const first = await client.listModels();
    expect(counter.calls).toBe(1);
    expect(first.models).toEqual([
      { id: "top-models[1m]", ownedBy: "9router" },
      { id: "model-kedua" },
    ]);
    expect(first.fetchedAt).toBeTruthy();
    expect(first.aliases.opus).toBe("opus-lama");
    expect(JSON.stringify(first)).not.toContain(FAKE_TOKEN);

    nowMs += 10_000;
    const second = await client.listModels(false);
    expect(counter.calls).toBe(1);
    expect(second.fetchedAt).toBe(first.fetchedAt);

    const third = await client.listModels(true);
    expect(counter.calls).toBe(2);
    expect(third.fetchedAt).toBeTruthy();
  });

  it("upstream gagal tanpa cache -> ApiError 502 UPSTREAM_ERROR", async () => {
    const fixture = await writeSettings(baseSettings());
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async () => {
        throw new Error("down");
      },
    });
    await expect(client.listModels()).rejects.toMatchObject({ status: 502, code: "UPSTREAM_ERROR" });
  });

  it("upstream gagal dengan cache lama -> kembalikan cache", async () => {
    const fixture = await writeSettings(baseSettings());
    const counter = { calls: 0 };
    let nowMs = 9000;
    let fail = false;
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url, init) => {
        if (fail) throw new Error("down sesaat");
        return okModelsFetch(counter)(url, init);
      },
      now: () => nowMs,
    });
    const first = await client.listModels();
    fail = true;
    nowMs += 120_000;
    const second = await client.listModels(true);
    expect(second.models).toEqual(first.models);
    expect(second.fetchedAt).toBe(first.fetchedAt);
  });
});

describe("router client: updateAliases atomic + preserve", () => {
  it("hanya key yang diberikan berubah; token dan key asing utuh; tidak ada .tmp tersisa", async () => {
    const fixture = await writeSettings(baseSettings());
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async () => new Response("{}", { status: 200 }),
    });

    const result = await client.updateAliases({ sonnet: "sonnet-baru", fable: "fable-baru" });
    expect(result.aliases.sonnet).toBe("sonnet-baru");
    expect(result.aliases.fable).toBe("fable-baru");
    expect(result.aliases.opus).toBe("opus-lama");

    const after = JSON.parse(await readFile(fixture.settingsFile, "utf8")) as Record<string, unknown>;
    const env = after["env"] as Record<string, unknown>;
    expect(env["ANTHROPIC_AUTH_TOKEN"]).toBe(FAKE_TOKEN);
    expect(env["CUSTOM_ANOTHER_KEY"]).toBe("nilai-asing");
    expect(env["ANTHROPIC_DEFAULT_OPUS_MODEL"]).toBe("opus-lama");
    expect(env["ANTHROPIC_DEFAULT_SONNET_MODEL"]).toBe("sonnet-baru");
    expect(env["ANTHROPIC_DEFAULT_HAIKU_MODEL"]).toBe("haiku-lama");
    expect(after["customTop"]).toBe(42);
    expect((after["permissions"] as Record<string, unknown>)["allow"]).toEqual(["Read"]);

    const names = await readdir(fixture.dir);
    expect(names.filter((n) => n.includes(".tmp"))).toEqual([]);
  });
});

describe("endpoint router lewat app + auth boundary", () => {
  async function makeRouterApp() {
    const fixture = await writeSettings(baseSettings());
    const counter = { calls: 0 };
    const router = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: okModelsFetch(counter),
    });
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: HTTP_TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
    } as NodeJS.ProcessEnv);
    const fake = createFakeHarness();
    const sessions = new SessionManager({
      config,
      createEngine: fake.factory,
      cwdExists: async () => true,
    });
    const app = createApp({ config, sessions, router });
    return { app, fixture, counter };
  }

  const auth = { "x-claude-gui-token": HTTP_TOKEN };

  it("ketiga endpoint tanpa token -> 401; dengan token -> 200 tanpa token settings di body", async () => {
    const { app } = await makeRouterApp();

    for (const path of ["/v1/router/status", "/v1/models"]) {
      const noToken = await app.request(path);
      expect(noToken.status).toBe(401);
    }
    const putNoToken = await app.request("/v1/router/aliases", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ opus: "x" }),
    });
    expect(putNoToken.status).toBe(401);

    const status = await app.request("/v1/router/status", { headers: auth });
    expect(status.status).toBe(200);
    const statusText = await status.text();
    expect(statusText).not.toContain(FAKE_TOKEN);
    expect(JSON.parse(statusText)).toMatchObject({ online: true, tokenConfigured: true });

    const models = await app.request("/v1/models", { headers: auth });
    expect(models.status).toBe(200);
    expect(await models.text()).not.toContain(FAKE_TOKEN);

    const put = await app.request("/v1/router/aliases", {
      method: "PUT",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ opus: "opus-http-baru" }),
    });
    expect(put.status).toBe(200);
    expect(await put.text()).not.toContain(FAKE_TOKEN);
  });

  it("PUT hanya mengubah key yang diberikan; GET status setelahnya mencerminkan alias baru; body kosong -> 400", async () => {
    const { app, fixture } = await makeRouterApp();

    const empty = await app.request("/v1/router/aliases", {
      method: "PUT",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(empty.status).toBe(400);

    const put = await app.request("/v1/router/aliases", {
      method: "PUT",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ haiku: "haiku-http-baru" }),
    });
    expect(put.status).toBe(200);

    const after = JSON.parse(await readFile(fixture.settingsFile, "utf8")) as Record<string, unknown>;
    const env = after["env"] as Record<string, unknown>;
    expect(env["ANTHROPIC_AUTH_TOKEN"]).toBe(FAKE_TOKEN);
    expect(env["ANTHROPIC_DEFAULT_OPUS_MODEL"]).toBe("opus-lama");
    expect(env["ANTHROPIC_DEFAULT_HAIKU_MODEL"]).toBe("haiku-http-baru");

    const status = await app.request("/v1/router/status", { headers: auth });
    const parsed = (await status.json()) as { aliases: Record<string, string> };
    expect(parsed.aliases.haiku).toBe("haiku-http-baru");
    expect(parsed.aliases.opus).toBe("opus-lama");

    const names = await readdir(fixture.dir);
    expect(names.filter((n) => n.includes(".tmp"))).toEqual([]);
    void vi;
  });

  it("GET /v1/router/greeting mengambil greeting dinamis dari 9Router (membersihkan <think>/kutip) dan gagal eksplisit saat offline tanpa fallback teks acak", async () => {
    const fixture = await writeSettings(baseSettings());
    let callUrl = "";
    const routerOnline = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url) => {
        callUrl = url;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '<think>picking a warm workshop line</think>\n"Which module gets sharper tonight?"',
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: HTTP_TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
    } as NodeJS.ProcessEnv);
    const fake = createFakeHarness();
    const sessions = new SessionManager({
      config,
      createEngine: fake.factory,
      cwdExists: async () => true,
    });
    const appOnline = createApp({ config, sessions, router: routerOnline });

    const resOk = await appOnline.request("/v1/router/greeting?locale=en", { headers: auth });
    expect(resOk.status).toBe(200);
    const okText = await resOk.text();
    expect(okText).not.toContain(FAKE_TOKEN);
    expect(callUrl).toBe("http://127.0.0.1:20128/v1/messages");
    expect(JSON.parse(okText)).toMatchObject({
      ok: true,
      greeting: "Which module gets sharper tonight?",
      model: "haiku-lama",
    });

    const routerOffline = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async () => {
        throw new Error(`connect ECONNREFUSED ${FAKE_TOKEN}`);
      },
    });
    const appOffline = createApp({ config, sessions, router: routerOffline });
    const resErr = await appOffline.request("/v1/router/greeting?locale=id", { headers: auth });
    expect(resErr.status).toBe(200);
    const errText = await resErr.text();
    expect(errText).not.toContain(FAKE_TOKEN);
    const parsedErr = JSON.parse(errText) as { ok: boolean; greeting?: string; error?: string };
    expect(parsedErr.ok).toBe(false);
    expect(parsedErr.greeting).toBeUndefined();
    expect(parsedErr.error).toBeTruthy();
  });

  it("greeting: respons Anthropic SSE di /messages diurai menjadi teks (jalur utama)", async () => {
    const fixture = await writeSettings(baseSettings());
    const urls: string[] = [];
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url) => {
        urls.push(url);
        const sse = [
          "event: message_start",
          'data: {"type":"message_start","message":{"content":[]}}',
          "",
          "event: content_block_delta",
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Which module "}}',
          "",
          "event: content_block_delta",
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"gets sharper tonight?"}}',
          "",
          "event: message_stop",
          'data: {"type":"message_stop"}',
          "",
        ].join("\n");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      },
    });

    const res = await client.generateGreeting({ locale: "en" });

    expect(urls[0]).toBe("http://127.0.0.1:20128/v1/messages");
    expect(res.ok).toBe(true);
    expect(res.greeting).toBe("Which module gets sharper tonight?");
    expect(res.model).toBe("haiku-lama");
  });

  it("greeting: /messages gagal (HTTP 500) lalu fallback /chat/completions JSON berhasil", async () => {
    const fixture = await writeSettings(baseSettings());
    const urls: string[] = [];
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url) => {
        urls.push(url);
        if (url.endsWith("/v1/messages")) {
          return new Response(JSON.stringify({ error: "boom" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "Fallback headline works" } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const res = await client.generateGreeting({ locale: "en" });

    expect(urls).toEqual([
      "http://127.0.0.1:20128/v1/messages",
      "http://127.0.0.1:20128/v1/chat/completions",
    ]);
    expect(res.ok).toBe(true);
    expect(res.greeting).toBe("Fallback headline works");
  });

  it("greeting: SSE OpenAI di /chat/completions (setelah /messages throw) diurai dari delta", async () => {
    const fixture = await writeSettings(baseSettings());
    const client = createRouterClient({
      settingsFile: fixture.settingsFile,
      fetchImpl: async (url) => {
        if (url.endsWith("/v1/messages")) throw new Error("messages down");
        const sse = [
          'data: {"choices":[{"delta":{"content":"Streamed "}}]}',
          "",
          'data: {"choices":[{"delta":{"content":"headline here"}}]}',
          "",
          "data: [DONE]",
          "",
        ].join("\n");
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      },
    });

    const res = await client.generateGreeting({ locale: "en" });

    expect(res.ok).toBe(true);
    expect(res.greeting).toBe("Streamed headline here");
  });
});
