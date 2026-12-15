import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { inferDefaultContextWindow, ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { shouldSuggestSkillDiscovery } from "../src/skill-selector.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";
import type { SdkEngine } from "../src/sdk-engine.js";
import {
  parseTextToolCalls,
  truncateToolOutput,
  validateAndRepairToolCall,
} from "../src/tool-reliability.js";

const TOKEN = "p1-efficiency-test-token-0123456789abcdef";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

describe("P1 Cost & Token Efficiency (F06–F10)", () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    for (const d of tempDirs.splice(0)) {
      await rm(d, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("F06 Usage & Quota Meter: tracks exact token/request usage, skips exhausted provider, enforces soft/hard limits", async () => {
    const root = await makeTempDir("p1-f06-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    await modelRouter.updateConfig({
      comboOrder: ["groq/llama-3.3:free", "google/gemini-2.5-flash:free"],
      autoRouteByTask: false,
    });

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const factory: EngineFactory = (input, hooks) => {
      const m = input.model ?? "google/gemini-2.5-flash:free";
      return {
        start() {},
        pushUserText() {
          hooks.onMessage({
            type: "assistant",
            message: { id: "m1", type: "message", role: "assistant", model: m, content: [{ type: "text", text: "ok" }] },
          });
          hooks.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            duration_ms: 42,
            usage: { input_tokens: 1200, output_tokens: 300 },
            modelUsage: { [m]: { inputTokens: 1200, outputTokens: 300, contextWindow: 64000 } },
          });
        },
        stop() {},
      };
    };

    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
    });
    const app = createApp({ config, sessions });

    // Tandai provider groq exhausted -> harus terlihat di /v1/usage dan dilewati oleh router!
    await usageTracker.markProviderStatus({
      provider: "groq",
      state: "exhausted",
      resetSeconds: 3600,
      error: "daily quota exhausted",
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    // Kirim pesan -> groq exhausted dilewati, memilih google/gemini-2.5-flash:free
    const msg1 = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Halo" }),
    });
    expect(msg1.status).toBe(200);
    const msg1Body = (await msg1.json()) as { selectedModel?: string };
    expect(msg1Body.selectedModel).toBe("google/gemini-2.5-flash:free");

    // Tunggu async handler result selesai mencatat usage
    await new Promise((r) => setTimeout(r, 30));

    // Set soft limit 1000 & hard limit 2000 token
    const limRes = await app.request("/v1/usage/limits", {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ dailySoftTokenLimit: 1000, dailyHardTokenLimit: 1400 }),
    });
    expect(limRes.status).toBe(200);
    const summary = (await limRes.json()) as {
      today: { inputTokens: number; outputTokens: number; requests: number };
      byProvider: Record<string, { state: string }>;
      softLimitReached: boolean;
      hardLimitReached: boolean;
    };
    expect(summary.today).toEqual({ inputTokens: 1200, outputTokens: 300, requests: 1 });
    expect(summary.byProvider["groq"]?.state).toBe("exhausted");
    expect(summary.byProvider["google"]?.state).toBe("healthy");
    expect(summary.softLimitReached).toBe(true);
    expect(summary.hardLimitReached).toBe(true);

    // Pesan berikutnya ditolak karena hard limit tercapai (409)
    const blocked = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Harus diblokir hard limit" }),
    });
    expect(blocked.status).toBe(409);
  });

  it("F07 Combo Routing & Fallback: simulated 429 falls back within 2s and task completes on healthy backup model", async () => {
    const root = await makeTempDir("p1-f07-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    await modelRouter.updateConfig({
      comboOrder: ["alpha/primary:free", "beta/backup:free"],
      autoFallbackOnError: true,
      autoRouteByTask: false,
    });

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const modelsTried: string[] = [];
    const factory: EngineFactory = (input, hooks) => {
      const m = input.model ?? "alpha/primary:free";
      const engine: SdkEngine = {
        start() {},
        pushUserText() {
          modelsTried.push(m);
          if (m === "alpha/primary:free") {
            // Simulasikan 429 rate-limit dari provider pertama
            hooks.onMessage({
              type: "result",
              subtype: "success",
              is_error: true,
              api_error_status: "429 Too Many Requests",
              result: "Rate limit exceeded on alpha",
              duration_ms: 5,
            });
            return;
          }
          hooks.onMessage({
            type: "assistant",
            message: {
              id: "m-backup",
              type: "message",
              role: "assistant",
              model: m,
              content: [{ type: "text", text: "Berhasil dijawab oleh beta backup" }],
            },
          });
          hooks.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            duration_ms: 15,
            usage: { input_tokens: 200, output_tokens: 50 },
          });
        },
        stop() {},
      };
      return engine;
    };

    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
    });
    const app = createApp({ config, sessions });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, model: "alpha/primary:free" }),
      })
    ).json()) as { sessionId: string };

    const t0 = Date.now();
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Jelaskan fungsi ini" }),
    });

    // Tunggu sampai fallback selesai (< 2000ms)
    let ctxState: { activeModel?: string; lastFallbackNotice?: string } = {};
    while (Date.now() - t0 < 2000) {
      const r = await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() });
      ctxState = (await r.json()) as { activeModel?: string; lastFallbackNotice?: string };
      if (ctxState.activeModel === "beta/backup:free") break;
      await new Promise((res) => setTimeout(res, 15));
    }
    const elapsedMs = Date.now() - t0;

    expect(elapsedMs).toBeLessThan(2000);
    expect(modelsTried).toEqual(["alpha/primary:free", "beta/backup:free"]);
    expect(ctxState.activeModel).toBe("beta/backup:free");
    expect(ctxState.lastFallbackNotice).toContain("beta/backup:free");

    // Pastikan provider alpha kini bertanda rate_limited
    const usage = await usageTracker.getSummary();
    expect(usage.byProvider["alpha"]?.state).toBe("rate_limited");
  });

  it("F07b Tool-Call Reliability: auto-repairs malformed JSON, wrong field aliases, and text fallback tool blocks", () => {
    // 1. JSON rusak (single quotes, trailing comma, pagar markdown, alias `filepath`)
    const malformed = "```json\n{'filepath': 'src/app.ts',}\n```";
    const repaired = validateAndRepairToolCall("Read", malformed);
    expect(repaired.ok).toBe(true);
    expect(repaired.repaired).toBe(true);
    expect(repaired.input).toEqual({ file_path: "src/app.ts" });

    // 2. Alias salah pada Edit (path/old_str/new_str)
    const editRepaired = validateAndRepairToolCall("Edit", {
      path: "src/a.ts",
      old_str: "foo",
      new_str: "bar",
    });
    expect(editRepaired.ok).toBe(true);
    expect(editRepaired.repaired).toBe(true);
    expect(editRepaired.input).toEqual({
      file_path: "src/a.ts",
      old_string: "foo",
      new_string: "bar",
    });

    // 3. Field wajib hilang -> error terstruktur tanpa crash + repairHint
    const missing = validateAndRepairToolCall("Bash", {});
    expect(missing.ok).toBe(false);
    expect(missing.repairHint).toContain("command");

    // 4. Fallback protokol berbasis teks untuk model tanpa native tool calling
    const textReply =
      "Saya akan mengecek file ini dulu:\n<tool_call>{'name': 'Bash', 'input': {'cmd': 'npm test',}}</tool_call>";
    const calls = parseTextToolCalls(textReply);
    expect(calls).toEqual([
      { name: "Bash", input: { command: "npm test" }, repaired: true },
    ]);
  });

  it("F08 & F09 Auto Context Compaction + Lean Context: runs 35 turns on smallest combo model without overflow", async () => {
    const root = await makeTempDir("p1-f08-f09-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    await modelRouter.updateConfig({
      comboOrder: ["big/model:free", "tiny/model:free"],
      leanContextEnabled: true,
      autoCompactThresholdPct: 75,
      compactKeepLastTurns: 3,
      autoRouteByTask: false,
    });
    await modelRouter.setModelProfile("big/model:free", { contextWindow: 128_000 });
    await modelRouter.setModelProfile("tiny/model:free", { contextWindow: 2_000 });

    // F09: budget efektif wajib mengikuti model context window TERKECIL di combo (2000)!
    expect(await modelRouter.getEffectiveContextBudget()).toBe(2_000);

    // F09: output tool panjang otomatis dipangkas dengan penanda omitted lines
    const bigOut = Array.from({ length: 150 }, (_, i) => `line-${i + 1}: output panjang`).join("\n");
    const trunc = truncateToolOutput(bigOut, 40, 4000);
    expect(trunc.truncated).toBe(true);
    expect(trunc.text).toContain("lines omitted to save context");

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    let lastSystemPrompt = "";
    const factory: EngineFactory = (input, hooks) => {
      if (input.systemPrompt) lastSystemPrompt = input.systemPrompt;
      return {
        start() {},
        pushUserText(text) {
          hooks.onMessage({
            type: "assistant",
            message: {
              id: `msg-${Math.random()}`,
              type: "message",
              role: "assistant",
              model: "tiny/model:free",
              content: [{ type: "text", text: `Done: ${text.slice(0, 60)}. TODO: lanjut langkah berikut.`.repeat(6) }],
            },
          });
          hooks.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            duration_ms: 5,
          });
        },
        stop() {},
      };
    };

    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
    });
    const app = createApp({ config, sessions });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, model: "tiny/model:free" }),
      })
    ).json()) as { sessionId: string };

    // Jalankan 35 turn berturut-turut di model budget kecil (2000 token) tanpa error overflow!
    for (let i = 0; i < 35; i += 1) {
      const res = await app.request(`/v1/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          text: `Turn ${i + 1}: Kerjakan modul #${i + 1} dengan penjelasan singkat dan detail implementasi.`,
        }),
      });
      expect(res.status).toBe(200);
    }

    const ctxRes = await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() });
    const ctx = (await ctxRes.json()) as {
      estimatedTokens: number;
      contextBudget: number;
      compactionCount: number;
    };
    expect(ctx.contextBudget).toBe(2_000);
    expect(ctx.compactionCount).toBeGreaterThan(0);
    expect(ctx.estimatedTokens).toBeLessThan(ctx.contextBudget);
    expect(lastSystemPrompt).toContain("COMPACTED SESSION CONTEXT");

    // Manual compact + lanjutkan tugas tetap bekerja bersih
    const manual = await app.request(`/v1/sessions/${sessionId}/compact`, {
      method: "POST",
      headers: headers(),
    });
    expect(manual.status).toBe(200);
    const afterManual = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Lanjutkan setelah manual compact" }),
    });
    expect(afterManual.status).toBe(200);
  });

  it("F10 Loop Detection: simulated repeating tool failure 3x triggers automatic pause and alert", async () => {
    const root = await makeTempDir("p1-f10-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    await modelRouter.updateConfig({ loopMaxRepeatErrors: 3 });

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    let stopCalled = 0;
    const factory: EngineFactory = (_input, hooks) => ({
      start() {},
      pushUserText() {
        // Simulasikan agent memanggil Bash("npm test") yang gagal identik 3x
        for (let k = 1; k <= 3; k += 1) {
          const id = `tu-${k}`;
          hooks.onMessage({
            type: "assistant",
            message: {
              id: `m-${k}`,
              type: "message",
              role: "assistant",
              model: "tiny/free",
              content: [{ type: "tool_use", id, name: "Bash", input: { command: "npm test" } }],
            },
          });
          hooks.onMessage({
            type: "user",
            message: {
              role: "user",
              content: [
                {
                  type: "tool_result",
                  tool_use_id: id,
                  is_error: true,
                  content: "Error: Cannot find module './missing-dep'",
                },
              ],
            },
          });
        }
      },
      stop() {
        stopCalled += 1;
      },
    });

    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
    });
    const app = createApp({ config, sessions });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Perbaiki test" }),
    });
    await new Promise((r) => setTimeout(r, 40));

    expect(stopCalled).toBeGreaterThanOrEqual(1);
    const ctxRes = await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() });
    const ctx = (await ctxRes.json()) as {
      loopAlert: { toolName?: string; repeatCount: number; summary: string } | null;
    };
    expect(ctx.loopAlert).not.toBeNull();
    expect(ctx.loopAlert?.toolName).toBe("Bash");
    expect(ctx.loopAlert?.repeatCount).toBe(3);
    expect(ctx.loopAlert?.summary).toContain("npm test");

    // Clear loop alert bekerja
    const cleared = await app.request(`/v1/sessions/${sessionId}/loop/clear`, {
      method: "POST",
      headers: headers(),
    });
    expect(cleared.status).toBe(200);
    const ctxAfter = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { loopAlert: unknown };
    expect(ctxAfter.loopAlert).toBeNull();
  });

  it("context budget per sesi beku: model kanonik dari SDK (64k→1m) tidak mengubah budget sesi, stream_event telat tidak menghidupkan running", async () => {
    const root = await makeTempDir("p1-ctxfreeze-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    await modelRouter.updateConfig({ comboOrder: [], autoRouteByTask: false });
    await modelRouter.setModelProfile("alpha/model", { contextWindow: 64_000 });
    await modelRouter.setModelProfile("beta/model[1m]", { contextWindow: 1_000_000 });

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const factory: EngineFactory = (_input, hooks) => ({
      start() {},
      pushUserText() {
        // Model kanonik SDK berbeda dari model sesi (seperti top-models→meta/* via 9Router).
        hooks.onMessage({
          type: "assistant",
          message: { id: "m1", type: "message", role: "assistant", model: "beta/model[1m]", content: [{ type: "text", text: "ok" }] },
        });
        hooks.onMessage({
          type: "result",
          subtype: "success",
          is_error: false,
          duration_ms: 5,
          usage: { input_tokens: 10, output_tokens: 2 },
          modelUsage: { "beta/model[1m]": { inputTokens: 10, outputTokens: 2, contextWindow: 1_000_000 } },
        });
        // Event parsial yang tiba TERLAMBAT setelah result (urutan nyata CLI).
        setTimeout(() => {
          hooks.onMessage({ type: "stream_event", event: { type: "message_stop" } });
        }, 15);
      },
      stop() {},
    });

    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
    });
    const app = createApp({ config, sessions });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, model: "alpha/model" }),
      })
    ).json()) as { sessionId: string };

    const before = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { contextBudget: number };
    expect(before.contextBudget).toBe(64_000);

    const sent = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Halo" }),
    });
    expect(sent.status).toBe(200);
    await new Promise((r) => setTimeout(r, 120));

    const after = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { contextBudget: number };
    // Budget tidak boleh melonjak ke 1m hanya karena model kanonik SDK berbeda.
    expect(after.contextBudget).toBe(64_000);

    const list = (await (await app.request("/v1/sessions", { headers: headers() })).json()) as {
      sessions: Array<{ sessionId: string; status: string }>;
    };
    const mine = list.sessions.find((s) => s.sessionId === sessionId);
    // Spinner loading tidak boleh hidup lagi setelah result selesai.
    expect(mine?.status).toBe("idle");
  });

  it("inferDefaultContextWindow mengenali suffix [1m]/[200k] dan shouldSuggestSkillDiscovery memfilter prompt singkat", () => {
    expect(inferDefaultContextWindow("top-models[1m]")).toBe(1_000_000);
    expect(inferDefaultContextWindow("claude-opus-4-6[1m]")).toBe(1_000_000);
    expect(inferDefaultContextWindow("custom-combo[200k]")).toBe(200_000);
    expect(inferDefaultContextWindow("gpt-4o")).toBe(128_000);

    expect(shouldSuggestSkillDiscovery("tes")).toBe(false);
    expect(shouldSuggestSkillDiscovery("hapus top bar nya")).toBe(false);
    expect(shouldSuggestSkillDiscovery("/skills find docker")).toBe(false);
    expect(
      shouldSuggestSkillDiscovery("Write a short haiku about autumn clouds over Kyoto"),
    ).toBe(true);
  });
});
