import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { encodeCwdForProjects } from "../src/history.js";
import { SessionManager } from "../src/session-manager.js";
import { SessionStore } from "../src/session-store.js";
import { createFakeHarness, FAKE_SESSION_ID } from "./fake-engine.js";

/**
 * Persistence registry sesi Colony (SQLite via node:sqlite).
 * Sesi tidak boleh hilang saat proses server mati: metadata sesi ditulis
 * ke SQLite, dimuat ulang saat startup, engine di-respawn dengan resume
 * terhadap sdkSessionId, dan transkrip tetap dibaca dari JSONL Claude.
 */

const TOKEN = "session-store-test-token-0123456789abcdef";

function fixtureLines(): string {
  return [
    JSON.stringify({
      type: "user",
      uuid: "u-store-1",
      timestamp: "2026-12-12T00:00:00.000Z",
      message: { role: "user", content: [{ type: "text", text: "halo tersimpan" }] },
    }),
    JSON.stringify({
      type: "assistant",
      uuid: "a-store-1",
      timestamp: "2026-12-12T00:00:01.000Z",
      message: {
        role: "assistant",
        model: "fake-model",
        content: [{ type: "text", text: "balasan tersimpan" }],
      },
    }),
  ].join("\n");
}

async function flushInit(): Promise<void> {
  await vi.waitFor(() => {
    // init message fake dikirim sinkron dari start(), adopsi sdkSessionId async.
  });
  await new Promise((r) => setTimeout(r, 10));
}

describe("SessionStore (SQLite)", () => {
  it("upsert lalu reopen membaca baris yang sama persis satu kali", async () => {
    const dir = await mkdtemp(join(tmpdir(), "claude-gui-store-"));
    const dbPath = join(dir, "colony.db");
    const store = new SessionStore(dbPath);
    store.upsertSession({
      sessionId: "sesi-1",
      sdkSessionId: "sdk-1",
      cwd: "/fixture/project",
      title: "Judul",
      model: "m1",
      permissionMode: "manual",
      contextBudget: 64_000,
      status: "idle",
      lastActivityAt: "2026-12-12T00:00:00.000Z",
      createdAt: "2026-12-12T00:00:00.000Z",
    });
    store.upsertSession({
      sessionId: "sesi-1",
      sdkSessionId: "sdk-1",
      cwd: "/fixture/project",
      title: "Judul Baru",
      model: "m2",
      permissionMode: "plan",
      contextBudget: 64_000,
      status: "running",
      lastActivityAt: "2026-12-12T01:00:00.000Z",
      createdAt: "2026-12-12T01:00:00.000Z",
    });
    store.close();

    const reopened = new SessionStore(dbPath);
    const rows = reopened.listSessions();
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({
      sessionId: "sesi-1",
      sdkSessionId: "sdk-1",
      title: "Judul Baru",
      model: "m2",
      permissionMode: "plan",
      contextBudget: 64_000,
      status: "running",
      lastActivityAt: "2026-12-12T01:00:00.000Z",
      createdAt: "2026-12-12T00:00:00.000Z",
    });
    reopened.deleteSession("sesi-1");
    expect(reopened.listSessions()).toHaveLength(0);
    reopened.close();
  });
});

describe("SessionManager persistence: sesi pulih setelah restart", () => {
  async function setup() {
    const root = await mkdtemp(join(tmpdir(), "claude-gui-persist-"));
    const cwd = join(root, "project");
    await mkdir(cwd, { recursive: true });
    const projectsDir = join(root, "projects");
    await mkdir(projectsDir, { recursive: true });
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: tmpdir(),
      CLAUDE_PROJECTS_DIR: projectsDir,
    } as NodeJS.ProcessEnv);
    const dbPath = join(root, "colony.db");
    return { cwd, projectsDir, config, dbPath };
  }

  it("sesi aktif: registry pulih, engine respawn dengan resume sdkSessionId, history dari JSONL", async () => {
    const { cwd, projectsDir, config, dbPath } = await setup();
    const fake1 = createFakeHarness();
    const store1 = new SessionStore(dbPath);
    const mgr1 = new SessionManager({ config, createEngine: fake1.factory, sessionStore: store1 });

    const { sessionId } = await mgr1.startSession({
      cwd,
      model: "model-asal",
      permissionMode: "manual",
      name: "Sesi Persisten",
    });
    await flushInit();
    await vi.waitFor(() => {
      expect(store1.listSessions()[0]?.sdkSessionId).toBe(FAKE_SESSION_ID);
    });

    const projDir = join(projectsDir, encodeCwdForProjects(cwd));
    await mkdir(projDir, { recursive: true });
    await writeFile(join(projDir, `${FAKE_SESSION_ID}.jsonl`), fixtureLines(), "utf8");

    // Simulasi crash/kill: store ditutup tanpa stopAllSessions.
    store1.close();

    const fake2 = createFakeHarness();
    const capturedInputs: unknown[] = [];
    const capturingFactory = (input: never, hooks: never) => {
      capturedInputs.push(input);
      return fake2.factory(input, hooks);
    };
    const mgr2 = new SessionManager({
      config,
      createEngine: capturingFactory as never,
      sessionStore: new SessionStore(dbPath),
    });
    await vi.waitFor(() => {
      expect(mgr2.listSessions().length).toBe(1);
    });

    const summary = mgr2.listSessions()[0];
    expect(summary?.sessionId).toBe(sessionId);
    expect(summary?.title).toBe("Sesi Persisten");
    expect(summary?.status).toBe("idle");

    expect(fake2.instances.length).toBe(1);
    const resumeInput = capturedInputs[0] as { resumeSessionId?: string; cwd?: string };
    expect(resumeInput?.resumeSessionId).toBe(FAKE_SESSION_ID);
    expect(resumeInput?.cwd).toBe(cwd);

    const entries = await mgr2.getSessionHistory(sessionId);
    expect(entries.length).toBe(2);
    expect(entries[0]?.kind).toBe("user");
    expect(entries[1]?.kind).toBe("assistant");
  });

  it("shutdown graceful (stopAllSessions) tetap bisa dilanjutkan: respawn saat restart", async () => {
    const { cwd, config, dbPath } = await setup();
    const fake1 = createFakeHarness();
    const store1 = new SessionStore(dbPath);
    const mgr1 = new SessionManager({ config, createEngine: fake1.factory, sessionStore: store1 });
    const { sessionId } = await mgr1.startSession({ cwd });
    await flushInit();
    // Jalur keluar aplikasi normal: server close() memanggil stopAllSessions.
    mgr1.stopAllSessions();
    store1.close();

    const fake2 = createFakeHarness();
    const mgr2 = new SessionManager({
      config,
      createEngine: fake2.factory,
      sessionStore: new SessionStore(dbPath),
    });
    await vi.waitFor(() => {
      expect(mgr2.listSessions().length).toBe(1);
    });
    expect(mgr2.listSessions()[0]?.sessionId).toBe(sessionId);
    expect(mgr2.listSessions()[0]?.status).toBe("idle");
    expect(fake2.instances.length).toBe(1);
  });

  it("sesi stopped pulih tanpa respawn engine, history tetap terbaca", async () => {
    const { cwd, projectsDir, config, dbPath } = await setup();
    const fake1 = createFakeHarness();
    const store1 = new SessionStore(dbPath);
    const mgr1 = new SessionManager({ config, createEngine: fake1.factory, sessionStore: store1 });
    const { sessionId } = await mgr1.startSession({ cwd });
    await flushInit();
    mgr1.stopSession(sessionId);
    store1.close();

    const projDir = join(projectsDir, encodeCwdForProjects(cwd));
    await mkdir(projDir, { recursive: true });
    await writeFile(join(projDir, `${FAKE_SESSION_ID}.jsonl`), fixtureLines(), "utf8");

    const fake2 = createFakeHarness();
    const mgr2 = new SessionManager({
      config,
      createEngine: fake2.factory,
      sessionStore: new SessionStore(dbPath),
    });
    await vi.waitFor(() => {
      expect(mgr2.listSessions().length).toBe(1);
    });
    expect(fake2.instances.length).toBe(0);
    expect(mgr2.listSessions()[0]?.status).toBe("stopped");
    const entries = await mgr2.getSessionHistory(sessionId);
    expect(entries.length).toBe(2);
  });

  it("sesi yang dihapus tidak pulih setelah restart", async () => {
    const { cwd, config, dbPath } = await setup();
    const fake1 = createFakeHarness();
    const store1 = new SessionStore(dbPath);
    const mgr1 = new SessionManager({ config, createEngine: fake1.factory, sessionStore: store1 });
    const { sessionId } = await mgr1.startSession({ cwd });
    await flushInit();
    mgr1.deleteSession(sessionId);
    store1.close();

    const fake2 = createFakeHarness();
    const mgr2 = new SessionManager({
      config,
      createEngine: fake2.factory,
      sessionStore: new SessionStore(dbPath),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(mgr2.listSessions()).toHaveLength(0);
    expect(fake2.instances.length).toBe(0);
  });

  it("sesi hasil restore tetap idle saat engine emit system/init & system/status requesting/compacting tanpa prompt, dan konsisten dengan SQLite", async () => {
    const { cwd, config, dbPath } = await setup();
    const store1 = new SessionStore(dbPath);
    const fake1 = createFakeHarness();
    const mgr1 = new SessionManager({ config, createEngine: fake1.factory, sessionStore: store1 });
    const { sessionId } = await mgr1.startSession({ cwd, name: "Sesi Restore Idle" });
    await flushInit();
    mgr1.stopAllSessions();
    store1.close();

    // Simulasi SDK nyata saat restore/resume: memancarkan init + status requesting/compacting
    // tepat setelah start() TANPA prompt user yang dikirim.
    const emittedOnRestore: unknown[] = [];
    const restoreStore = new SessionStore(dbPath);
    const mgr2 = new SessionManager({
      config,
      sessionStore: restoreStore,
      createEngine: (_input, hooks) => ({
        start() {
          hooks.onMessage({
            type: "system",
            subtype: "init",
            session_id: FAKE_SESSION_ID,
            cwd,
            tools: ["Bash", "Read"],
            model: "fake-model",
          });
          hooks.onMessage({
            type: "system",
            subtype: "status",
            status: "requesting",
          });
          hooks.onMessage({
            type: "system",
            subtype: "status",
            status: "compacting",
          });
        },
        pushUserText() {},
        stop() {},
      }),
    });

    // Tunggu seluruh 3 event startup (init + requesting + compacting) benar-benar selesai diproses sdkQueue
    await vi.waitFor(() => {
      expect(mgr2.eventLog(sessionId).length).toBeGreaterThanOrEqual(3);
    });
    await new Promise((r) => setTimeout(r, 20));

    const summary = mgr2.listSessions().find((s) => s.sessionId === sessionId);
    const persisted = restoreStore.listSessions().find((s) => s.sessionId === sessionId);
    expect(summary?.status).toBe("idle");
    expect(persisted?.status).toBe("idle");

    for (const env of mgr2.eventLog(sessionId)) {
      if (env.event.type === "system" && env.event.subtype === "status") {
        emittedOnRestore.push(env.event.status);
      }
    }
    expect(emittedOnRestore).not.toContain("requesting");
    expect(emittedOnRestore).not.toContain("compacting");
    mgr2.close();
  });

  it("turn nyata: prompt user -> running (in-memory & SQLite) -> result -> idle", async () => {
    const { cwd, config, dbPath } = await setup();
    const store = new SessionStore(dbPath);
    let emitMsg!: (msg: unknown) => void;
    const mgr = new SessionManager({
      config,
      sessionStore: store,
      createEngine: (_input, hooks) => {
        emitMsg = hooks.onMessage;
        return {
          start() {
            hooks.onMessage({
              type: "system",
              subtype: "init",
              session_id: FAKE_SESSION_ID,
              cwd,
              tools: ["Read"],
              model: "fake-model",
            });
          },
          pushUserText() {},
          stop() {},
        };
      },
    });

    const { sessionId } = await mgr.startSession({ cwd });
    await vi.waitFor(() => {
      expect(mgr.eventLog(sessionId).length).toBeGreaterThanOrEqual(1);
    });
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");

    // Kirim prompt user nyata -> harus menjadi running di memori dan SQLite
    await mgr.sendMessage(sessionId, "tolong cek file ini");
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");

    // Result penutup turn -> kembali idle di memori dan SQLite
    emitMsg({
      type: "result",
      subtype: "success",
      session_id: FAKE_SESSION_ID,
      duration_ms: 10,
      duration_api_ms: 10,
      is_error: false,
      num_turns: 1,
      result: "selesai",
      stop_reason: "end_turn",
      total_cost_usd: 0,
      permission_denials: [],
      usage: { input_tokens: 10, output_tokens: 5 },
      modelUsage: {},
    });
    await vi.waitFor(() => {
      expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    mgr.close();
  });

  it("jalur fallback otomatis tetap running selama retry lalu kembali idle setelah result sukses", async () => {
    const { cwd, config, dbPath } = await setup();
    const store = new SessionStore(dbPath);
    const usageTracker = new UsageTracker(join(cwd, "..", "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(cwd, "..", "routing.json"));
    await modelRouter.updateConfig({
      comboOrder: ["alpha/primary:free", "beta/backup:free"],
      autoFallbackOnError: true,
      autoRouteByTask: false,
    });

    const engineHooks: Array<(msg: unknown) => void> = [];
    const pushedByEngine: string[][] = [];

    const mgr = new SessionManager({
      config,
      sessionStore: store,
      usageTracker,
      modelRouter,
      createEngine: (_input, hooks) => {
        const idx = engineHooks.length;
        engineHooks.push(hooks.onMessage);
        pushedByEngine.push([]);
        return {
          start() {
            hooks.onMessage({
              type: "system",
              subtype: "init",
              session_id: `${FAKE_SESSION_ID}-${String(idx)}`,
              cwd,
              tools: ["Read"],
              model: idx === 0 ? "alpha/primary:free" : "beta/backup:free",
            });
          },
          pushUserText(text: string) {
            pushedByEngine[idx]!.push(text);
          },
          stop() {},
        };
      },
    });

    const { sessionId } = await mgr.startSession({ cwd, model: "alpha/primary:free" });
    await vi.waitFor(() => {
      expect(mgr.eventLog(sessionId).length).toBeGreaterThanOrEqual(1);
    });
    await mgr.sendMessage(sessionId, "kerjakan tugas penting");
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");

    // Engine #0 gagal 429 -> memicu tryAutomaticFallback ke engine #1 (beta/backup:free)
    engineHooks[0]!({
      type: "result",
      subtype: "success",
      session_id: `${FAKE_SESSION_ID}-0`,
      duration_ms: 5,
      is_error: true,
      result: "429 Too Many Requests rate limit",
      api_error_status: "429 Too Many Requests",
    });
    await vi.waitFor(() => {
      expect(engineHooks.length).toBe(2);
      expect(pushedByEngine[1]?.length).toBe(1);
    });

    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");
    expect(
      mgr
        .eventLog(sessionId)
        .some((e) => e.event.type === "system" && e.event.subtype === "status" && e.event.status === "running"),
    ).toBe(true);

    // Retry di engine #1 sukses -> kembali idle
    engineHooks[1]!({
      type: "result",
      subtype: "success",
      session_id: `${FAKE_SESSION_ID}-1`,
      duration_ms: 15,
      duration_api_ms: 15,
      is_error: false,
      num_turns: 1,
      result: "berhasil lewat fallback",
      stop_reason: "end_turn",
      total_cost_usd: 0,
      permission_denials: [],
      usage: { input_tokens: 10, output_tokens: 10 },
      modelUsage: {},
    });
    await vi.waitFor(() => {
      expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    mgr.close();
  });

  it("event assistant dari 9Router tidak menimpa alias/model sesi di memori maupun SQLite, dan result api_error_status numerik (404) tetap menutup turn menjadi idle", async () => {
    const { cwd, config, dbPath } = await setup();
    const store = new SessionStore(dbPath);
    let emitMsg!: (msg: unknown) => void;
    const mgr = new SessionManager({
      config,
      sessionStore: store,
      createEngine: (_input, hooks) => {
        emitMsg = hooks.onMessage;
        return {
          start() {
            hooks.onMessage({
              type: "system",
              subtype: "init",
              session_id: FAKE_SESSION_ID,
              cwd,
              tools: ["Read"],
              model: "top-models[1m]",
            });
          },
          pushUserText() {},
          stop() {},
        };
      },
    });

    const { sessionId } = await mgr.startSession({ cwd, model: "top-models[1m]" });
    await vi.waitFor(() => {
      expect(mgr.eventLog(sessionId).length).toBeGreaterThanOrEqual(1);
    });

    // Turn 1: 9Router mengembalikan model upstream kanonik "meta/muse-ember-1.1:free" pada assistant
    await mgr.sendMessage(sessionId, "halo");
    emitMsg({
      type: "assistant",
      message: {
        id: "msg-1",
        type: "message",
        role: "assistant",
        model: "meta/muse-ember-1.1:free",
        content: [{ type: "text", text: "OK" }],
        stop_reason: "end_turn",
      },
    });
    emitMsg({
      type: "result",
      subtype: "success",
      session_id: FAKE_SESSION_ID,
      duration_ms: 10,
      is_error: false,
      result: "OK",
    });
    await vi.waitFor(() => {
      expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });

    // Model sesi di memori & SQLite WAJIB tetap "top-models[1m]", BUKAN "meta/muse-ember-1.1:free"!
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.model).toBe("top-models[1m]");
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.model).toBe("top-models[1m]");

    // Turn 2: Claude CLI mengembalikan assistant "<synthetic>" + result is_error:true dengan api_error_status numerik 404
    await mgr.sendMessage(sessionId, "tes error 404");
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("running");
    emitMsg({
      type: "assistant",
      message: {
        id: "msg-2",
        type: "message",
        role: "assistant",
        model: "<synthetic>",
        content: [{ type: "text", text: "There's an issue with the selected model." }],
        stop_reason: "stop_sequence",
      },
    });
    emitMsg({
      type: "result",
      subtype: "success",
      session_id: FAKE_SESSION_ID,
      duration_ms: 63,
      is_error: true,
      api_error_status: 404,
      terminal_reason: "api_error",
      result: "There's an issue with the selected model.",
    });

    // Turn WAJIB tertutup menjadi idle (tidak nyangkut running/Thinking selamanya),
    // event result terekam (bukan unknown), dan model tidak tertimpa "<synthetic>".
    await vi.waitFor(() => {
      expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });
    expect(store.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    expect(mgr.listSessions().find((s) => s.sessionId === sessionId)?.model).toBe("top-models[1m]");
    expect(
      mgr
        .eventLog(sessionId)
        .some((e) => e.event.type === "result" && e.event.is_error === true && e.event.api_error_status === 404),
    ).toBe(true);
    mgr.close();
  });

  it("estimatedContextTokens, compactionCount, dan lastCompactedAt bertahan di SQLite setelah restart (tidak reset ke 0)", async () => {
    const { cwd, config, dbPath } = await setup();
    const store1 = new SessionStore(dbPath);
    let emitMsg!: (msg: unknown) => void;
    const mgr1 = new SessionManager({
      config,
      sessionStore: store1,
      createEngine: (_input, hooks) => {
        emitMsg = hooks.onMessage;
        return {
          start() {
            hooks.onMessage({
              type: "system",
              subtype: "init",
              session_id: FAKE_SESSION_ID,
              cwd,
              tools: ["Read"],
              model: "top-models[1m]",
            });
          },
          pushUserText() {},
          stop() {},
        };
      },
    });

    const { sessionId } = await mgr1.startSession({ cwd, model: "top-models[1m]" });
    await mgr1.sendMessage(sessionId, "Analisis kode backend");
    emitMsg({
      type: "assistant",
      message: {
        id: "msg-ctx-1",
        type: "message",
        role: "assistant",
        model: "top-models[1m]",
        content: [{ type: "text", text: "Analisis selesai." }],
        stop_reason: "end_turn",
      },
    });
    emitMsg({
      type: "result",
      subtype: "success",
      session_id: FAKE_SESSION_ID,
      duration_ms: 40,
      is_error: false,
      result: "Analisis selesai.",
      usage: { input_tokens: 18500, output_tokens: 1200 },
    });
    await vi.waitFor(() => {
      expect(mgr1.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });

    const beforeRestart = await mgr1.getSessionContextState(sessionId);
    expect(beforeRestart.estimatedTokens).toBeGreaterThanOrEqual(19_700);

    // Tutup Colony lalu buka ulang dari DB yang sama
    mgr1.stopAllSessions();
    mgr1.close();

    const store2 = new SessionStore(dbPath);
    const mgr2 = new SessionManager({
      config,
      sessionStore: store2,
      createEngine: () => ({ start() {}, pushUserText() {}, stop() {} }),
    });

    const afterRestart = await mgr2.getSessionContextState(sessionId);
    expect(afterRestart.estimatedTokens).toBe(beforeRestart.estimatedTokens);
    expect(afterRestart.contextBudget).toBe(beforeRestart.contextBudget);

    // Compact lalu restart lagi: compactionCount & lastCompactedAt juga harus bertahan
    const compacted = await mgr2.compactSession(sessionId);
    expect(compacted.ok).toBe(true);
    const afterCompact = await mgr2.getSessionContextState(sessionId);
    expect(afterCompact.compactionCount).toBe(1);
    expect(afterCompact.lastCompactedAt).toBeTruthy();

    mgr2.stopAllSessions();
    mgr2.close();

    const store3 = new SessionStore(dbPath);
    const mgr3 = new SessionManager({
      config,
      sessionStore: store3,
      createEngine: () => ({ start() {}, pushUserText() {}, stop() {} }),
    });
    const afterSecondRestart = await mgr3.getSessionContextState(sessionId);
    expect(afterSecondRestart.compactionCount).toBe(1);
    expect(afterSecondRestart.lastCompactedAt).toBe(afterCompact.lastCompactedAt);
    expect(afterSecondRestart.estimatedTokens).toBe(afterCompact.estimatedTokens);
    mgr3.close();
  });

  it("compact pakai LLM summarizer, bertahan di SQLite setelah restart (masuk systemPrompt lagi), tidak spam chat, dan history tetap utuh lintas compact", async () => {
    const { cwd, config, dbPath } = await setup();
    const store1 = new SessionStore(dbPath);
    const sdkBefore = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const sdkAfter = "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    let spawnCount = 0;
    let emitMsg!: (msg: unknown) => void;

    const llmMarkdown = [
      "## Objective",
      "- Upgrade mekanisme compact di Colony agar seperti OpenCode.",
      "",
      "## Progress",
      "- Menambahkan tabel session_compactions di SQLite.",
      "",
      "## Next Steps",
      "- Sambungkan tab Compact di Right Side Panel.",
    ].join("\n");

    const mgr1 = new SessionManager({
      config,
      sessionStore: store1,
      compactionSummarizer: async () => llmMarkdown,
      createEngine: (_input, hooks) => {
        spawnCount += 1;
        const currentSdkId = spawnCount === 1 ? sdkBefore : sdkAfter;
        emitMsg = hooks.onMessage;
        return {
          start() {
            hooks.onMessage({
              type: "system",
              subtype: "init",
              session_id: currentSdkId,
              cwd,
              tools: ["Read"],
              model: "top-models[1m]",
            });
          },
          pushUserText() {},
          stop() {},
        };
      },
    });

    const { sessionId } = await mgr1.startSession({ cwd, model: "top-models[1m]" });
    await mgr1.sendMessage(sessionId, "Pesan sebelum compact");
    emitMsg({
      type: "assistant",
      message: {
        id: "m-before",
        type: "message",
        role: "assistant",
        model: "top-models[1m]",
        content: [{ type: "text", text: "Jawaban sebelum compact" }],
        stop_reason: "end_turn",
      },
    });
    emitMsg({
      type: "result",
      subtype: "success",
      session_id: sdkBefore,
      duration_ms: 20,
      is_error: false,
      result: "Jawaban sebelum compact",
      usage: { input_tokens: 42_000, output_tokens: 1_500 },
    });
    await vi.waitFor(() => {
      expect(mgr1.listSessions().find((s) => s.sessionId === sessionId)?.status).toBe("idle");
    });

    // Tulis file transkrip JSONL untuk sesi sebelum compact
    const projDir = join(config.projectsDir, encodeCwdForProjects(cwd));
    await mkdir(projDir, { recursive: true });
    await writeFile(
      join(projDir, `${sdkBefore}.jsonl`),
      [
        JSON.stringify({ type: "user", message: { role: "user", content: "Pesan sebelum compact" } }),
        JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Jawaban sebelum compact" }] } }),
      ].join("\n") + "\n",
      "utf8",
    );

    const logLenBeforeCompact = mgr1.eventLog(sessionId).length;
    const compacted = await mgr1.compactSession(sessionId);
    expect(compacted.ok).toBe(true);
    expect(compacted.method).toBe("llm");
    expect(compacted.summary).toContain("Upgrade mekanisme compact di Colony");
    expect(compacted.compactionId).toBeTruthy();

    // Tidak boleh menyuntikkan bubble assistant hasil compact ke chat timeline!
    const addedEvents = mgr1.eventLog(sessionId).slice(logLenBeforeCompact);
    expect(addedEvents.some((e) => e.event.type === "assistant")).toBe(false);

    // Tulis file transkrip JSONL untuk sesi sesudah compact
    await writeFile(
      join(projDir, `${sdkAfter}.jsonl`),
      [
        JSON.stringify({ type: "user", message: { role: "user", content: "Pesan sesudah compact" } }),
        JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Jawaban sesudah compact" }] } }),
      ].join("\n") + "\n",
      "utf8",
    );

    await vi.waitFor(() => {
      expect(store1.listSessions().find((s) => s.sessionId === sessionId)?.sdkSessionId).toBe(sdkAfter);
    });

    mgr1.stopAllSessions();
    mgr1.close();

    // Restart server: compactedSummary & riwayat compactions bertahan, systemPrompt otomatis terisi lagi,
    // dan getSessionHistory menggabungkan transkrip sebelum + sesudah compact!
    let restoredSystemPrompt = "";
    const store2 = new SessionStore(dbPath);
    const mgr2 = new SessionManager({
      config,
      sessionStore: store2,
      compactionSummarizer: async () => null, // uji jalur fallback pada compact kedua
      createEngine: (input) => {
        restoredSystemPrompt = input.systemPrompt ?? "";
        return { start() {}, pushUserText() {}, stop() {} };
      },
    });

    expect(restoredSystemPrompt).toContain("Upgrade mekanisme compact di Colony");

    const ctxAfterRestart = await mgr2.getSessionContextState(sessionId);
    expect(ctxAfterRestart.compactedSummary).toContain("Upgrade mekanisme compact di Colony");
    expect(ctxAfterRestart.compactions?.length).toBe(1);
    expect(ctxAfterRestart.compactions?.[0]?.method).toBe("llm");
    expect(ctxAfterRestart.compactions?.[0]?.beforeTokens).toBeGreaterThanOrEqual(43_500);

    const history = await mgr2.getSessionHistory(sessionId);
    const historyText = JSON.stringify(history);
    expect(historyText).toContain("Pesan sebelum compact");
    expect(historyText).toContain("Pesan sesudah compact");

    // Compact kedua saat LLM mengembalikan null -> fallback lokal tetap sukses & menambah riwayat ke 2
    const secondCompact = await mgr2.compactSession(sessionId);
    expect(secondCompact.ok).toBe(true);
    expect(secondCompact.method).toBe("fallback");
    const ctxAfterSecond = await mgr2.getSessionContextState(sessionId);
    expect(ctxAfterSecond.compactions?.length).toBe(2);
    expect(ctxAfterSecond.compactions?.[0]?.method).toBe("fallback");

    mgr2.close();
  });
});
