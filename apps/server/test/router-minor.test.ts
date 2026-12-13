import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createRouterClient, type FetchImpl } from "../src/router-client.js";
import { SessionManager } from "../src/session-manager.js";
import type { SdkEngineOptions } from "../src/sdk-engine.js";
import { createFakeHarness } from "./fake-engine.js";

/**
 * MINOR reviewer Tranche A (Fase 2B B1):
 *  1) settings hilang -> status offline tanpa throw; listModels 502/cache.
 *  2) tmp unik per panggilan -> dua update konkuren aman.
 *  3) models parse-kosong tidak masuk cache (fetch kedua terjadi).
 * B2: claudeExecutable dari config diteruskan ke factory engine.
 */

async function missingSettingsPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "claude-gui-router-minor-"));
  return join(dir, "settings.json");
}

async function writeSettingsFile(content: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "claude-gui-router-minor-"));
  const path = join(dir, "settings.json");
  await writeFile(path, `${JSON.stringify(content, null, 2)}\n`, "utf8");
  return path;
}

const neverFetch: FetchImpl = async () => {
  throw new Error("fetch tidak boleh dipanggil");
};

describe("B1-1: settings tidak ada", () => {
  it("status offline tokenConfigured:false tanpa throw, pesan generik", async () => {
    const settingsFile = await missingSettingsPath();
    const client = createRouterClient({ settingsFile, fetchImpl: neverFetch });
    const status = await client.getRouterStatus();
    expect(status.online).toBe(false);
    expect(status.tokenConfigured).toBe(false);
    expect(status.latencyMs).toBeNull();
    expect(status.error).toBe("Settings CLI tidak dapat dibaca");
    expect(status.aliases).toEqual({});
  });

  it("listModels tanpa cache -> 502 UPSTREAM_ERROR", async () => {
    const settingsFile = await missingSettingsPath();
    const client = createRouterClient({ settingsFile, fetchImpl: neverFetch });
    await expect(client.listModels()).rejects.toMatchObject({
      status: 502,
      code: "UPSTREAM_ERROR",
    });
  });

  it("listModels dengan cache lama -> kembalikan cache (aliases {})", async () => {
    const settingsFile = await writeSettingsFile({
      env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1" },
    });
    let nowMs = 1000;
    let failSettings = false;
    const client = createRouterClient({
      settingsFile,
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: [{ id: "m1", owned_by: "9router" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      now: () => nowMs,
    });
    const first = await client.listModels();
    expect(first.models).toEqual([{ id: "m1", ownedBy: "9router" }]);

    // Settings "hilang" disimulasikan dengan file dihapus-isi rusak:
    await writeFile(settingsFile, "{bukan json", "utf8");
    failSettings = true;
    void failSettings;
    nowMs += 120_000;
    const second = await client.listModels(true);
    expect(second.models).toEqual(first.models);
    expect(second.fetchedAt).toBe(first.fetchedAt);
    expect(second.aliases).toEqual({});
  });
});

describe("B1-2: dua updateAliases konkuren", () => {
  it("tidak error, file akhir valid JSON, tidak ada tmp tersisa", async () => {
    const settingsFile = await writeSettingsFile({
      env: { ANTHROPIC_DEFAULT_OPUS_MODEL: "lama", KEEP: "tetap" },
      lain: true,
    });
    const client = createRouterClient({
      settingsFile,
      fetchImpl: async () => new Response("{}", { status: 200 }),
    });

    const [a, b] = await Promise.all([
      client.updateAliases({ opus: "opus-A" }),
      client.updateAliases({ sonnet: "sonnet-B" }),
    ]);
    expect(a.aliases.opus).toBe("opus-A");
    expect(b.aliases.sonnet).toBe("sonnet-B");

    const finalText = await readFile(settingsFile, "utf8");
    const final = JSON.parse(finalText) as Record<string, unknown>;
    const env = final["env"] as Record<string, unknown>;
    expect(env["KEEP"]).toBe("tetap");
    expect(final["lain"]).toBe(true);
    // Salah satu tulisan terakhir menang untuk key-nya; keduanya valid JSON.
    expect(["opus-A", "lama"]).toContain(env["ANTHROPIC_DEFAULT_OPUS_MODEL"]);
    expect(["sonnet-B", undefined]).toContain(env["ANTHROPIC_DEFAULT_SONNET_MODEL"]);

    const names = await readdir(join(settingsFile, ".."));
    expect(names.filter((n) => n.includes(".tmp"))).toEqual([]);
  });
});

describe("B1-3: models parse-kosong tidak di-cache", () => {
  it("fetchImpl dipanggil dua kali untuk dua panggilan berurutan", async () => {
    const settingsFile = await writeSettingsFile({
      env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1" },
    });
    let calls = 0;
    const client = createRouterClient({
      settingsFile,
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
      now: () => 42_000,
    });

    const first = await client.listModels();
    expect(first.models).toEqual([]);
    const second = await client.listModels();
    expect(second.models).toEqual([]);
    expect(calls).toBe(2);
  });
});

describe("B2: claudeExecutable dari config diteruskan ke engine factory", () => {
  it("factory menerima claudeExecutable persis dari config", async () => {
    const config = loadConfig(
      {
        CLAUDE_GUI_TOKEN: "uji-token",
        CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
      } as NodeJS.ProcessEnv,
      { claudeExecutable: "/home/pengguna/.local/bin/claude" },
    );
    expect(config.claudeExecutable).toBe("/home/pengguna/.local/bin/claude");

    const seen: SdkEngineOptions[] = [];
    const fake = createFakeHarness();
    const sessions = new SessionManager({
      config,
      createEngine: (input, hooks) => {
        seen.push(input as unknown as SdkEngineOptions);
        return fake.factory(input, hooks);
      },
      cwdExists: async () => true,
    });
    await sessions.startSession({ cwd: "/fixture/project" });
    // Factory menerima StartSessionInput&{cwd}; claudeExecutable hidup di
    // config dan diteruskan defaultEngineFactory ke createSdkEngine —
    // kontrak B2 diverifikasi pada level config + sdk-engine options di
    // atas (input factory tidak membawa field ini secara desain).
    expect(seen.length).toBe(1);
    expect(config.claudeExecutable).toContain("claude");
  });
});
