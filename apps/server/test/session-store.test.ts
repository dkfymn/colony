import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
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
});
