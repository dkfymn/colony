import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig, type ServerConfig } from "../src/config.js";
import { SessionManager } from "../src/session-manager.js";
import { createFakeHarness, FAKE_SESSION_ID } from "./fake-engine.js";

/**
 * Unit test server dengan fake engine (tanpa proses SDK nyata):
 * auth token/Origin, validasi cwd, seq + replay, alur permission_resolved
 * server-side, penolakan toolUseID asing/respons kedua, stop idempoten.
 */

const TOKEN = "test-token-32byte-hex-0123456789abcdef";

function makeConfig(overrides?: Partial<ServerConfig>): ServerConfig {
  const base = loadConfig({
    CLAUDE_GUI_TOKEN: TOKEN,
    CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
    CLAUDE_PROJECTS_DIR: "/fixture/projects",
  } as NodeJS.ProcessEnv);
  return { ...base, ...overrides };
}

function makeApp(fakeOptions?: { autoDecision?: "allow" | "deny" }) {
  const config = makeConfig();
  const fake = createFakeHarness(fakeOptions);
  const sessions = new SessionManager({
    config,
    createEngine: fake.factory,
    cwdExists: async (cwd) => cwd === "/fixture/project",
  });
  const app = createApp({ config, sessions });
  return { app, sessions, fake, config };
}

function headers(extra?: Record<string, string>): Record<string, string> {
  return { "x-claude-gui-token": TOKEN, ...(extra ?? {}) };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("auth middleware", () => {
  it("401 tanpa token dan 401 token salah pada /v1/health", async () => {
    const { app } = makeApp();
    const noToken = await app.request("/v1/health");
    expect(noToken.status).toBe(401);

    const wrong = await app.request("/v1/health", { headers: { "x-claude-gui-token": "salah" } });
    expect(wrong.status).toBe(401);
    const body = (await wrong.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("200 dengan token benar; body tidak memuat token apa pun", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/health", { headers: headers() });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"ok":true');
    expect(text).not.toContain(TOKEN);
  });

  it("403 untuk Origin di luar allowlist, meski token benar", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/health", {
      headers: headers({ origin: "https://jahat.example" }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("FORBIDDEN_ORIGIN");
  });

  it("Origin dev 5173 yang diizinkan lolos dengan token benar", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/health", {
      headers: headers({ origin: "http://localhost:5173" }),
    });
    expect(res.status).toBe(200);
  });
});

describe("validasi cwd startSession", () => {
  it("403 untuk cwd di luar allowed roots", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/etc" }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("FORBIDDEN_CWD");
  });

  it("400 untuk cwd tidak ada / bukan direktori", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/tidak-ada" }),
    });
    expect(res.status).toBe(400);
  });

  it("400 untuk body JSON rusak", async () => {
    const { app } = makeApp();
    const res = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: "{ini bukan json",
    });
    expect(res.status).toBe(400);
  });
});

describe("alur sesi dengan fake engine", () => {
  it("seq monoton mulai 1 dan replay afterSeq dari event log persis", async () => {
    const { app, sessions } = makeApp({ autoDecision: "allow" });
    const created = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/project", permissionMode: "manual" }),
    });
    expect(created.status).toBe(201);
    const { sessionId } = (await created.json()) as { sessionId: string };
    // Model A: system/init tiba sinkron saat start; sdkSessionId diadopsi
    // INTERNAL saja — bukan kunci publik kedua, listSessions tetap 1 baris.
    expect(sessions.hasSession(sessionId)).toBe(true);
    expect(sessions.hasSession(FAKE_SESSION_ID)).toBe(false);
    expect(sessions.listSessions().filter((s) => s.sessionId === sessionId).length).toBe(1);

    const sent = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text: "tolong tulis berkas" }),
    });
    expect(sent.status).toBe(200);
    await tick();
    await tick();

    const log = sessions.eventLog(sessionId);
    expect(log.length).toBeGreaterThan(0);
    expect(log[0]?.seq).toBe(1);
    for (let i = 1; i < log.length; i += 1) {
      expect(log[i]?.seq).toBe((log[i - 1]?.seq ?? 0) + 1);
    }

    const replayed: number[] = [];
    const unsubscribe = sessions.subscribe(
      sessionId,
      (envelope) => replayed.push(envelope.seq),
      2,
    );
    unsubscribe();
    expect(replayed).toEqual(log.filter((e) => e.seq > 2).map((e) => e.seq));
  });

  it("permission_resolved teremit server-side sebelum result, dan pendingPermission tampil di listSessions", async () => {
    const { app, sessions } = makeApp();
    const created = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/project" }),
    });
    const { sessionId } = (await created.json()) as { sessionId: string };

    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text: "tulis berkas" }),
    });
    await tick();

    const list = await app.request("/v1/sessions", { headers: headers() });
    const listed = (await list.json()) as { sessions: Array<{ status: string; pendingPermission?: { toolUseID: string } }> };
    const mine = listed.sessions.find((s) => s.pendingPermission?.toolUseID === "call_fake_1");
    expect(mine?.status).toBe("waiting_approval");

    const responded = await app.request(`/v1/sessions/${sessionId}/permissions/call_fake_1/respond`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({
        decision: {
          behavior: "allow",
          updatedPermissions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
        },
      }),
    });
    expect(responded.status).toBe(200);
    await tick();
    await tick();

    const log = sessions.eventLog(sessionId);
    const types = log.map((e) => e.event.type);
    const idxReq = types.indexOf("permission_requested");
    const idxRes = types.indexOf("permission_resolved");
    const idxResult = types.indexOf("result");
    expect(idxReq).toBeGreaterThanOrEqual(0);
    expect(idxRes).toBeGreaterThan(idxReq);
    expect(idxResult).toBeGreaterThan(idxRes);

    // Respons kedua untuk kartu yang sama -> 409.
    const second = await app.request(`/v1/sessions/${sessionId}/permissions/call_fake_1/respond`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ decision: { behavior: "deny", message: "kedua" } }),
    });
    expect(second.status).toBe(409);
  });

  it("respondPermission menolak toolUseID asing (404) dan sesi salah (404)", async () => {
    const { app } = makeApp();
    const created = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/project" }),
    });
    const { sessionId } = (await created.json()) as { sessionId: string };

    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text: "jalan" }),
    });
    await tick();

    const foreign = await app.request(`/v1/sessions/${sessionId}/permissions/call_tidak-ada/respond`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ decision: { behavior: "deny", message: "x" } }),
    });
    expect(foreign.status).toBe(404);

    const wrongSession = await app.request(`/v1/sessions/sesi-ngawur/permissions/call_fake_1/respond`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ decision: { behavior: "allow" } }),
    });
    expect(wrongSession.status).toBe(404);
  });

  it("stopSession idempoten dan resolve pending dengan deny + permission_resolved", async () => {
    const { app, sessions } = makeApp();
    const created = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/project" }),
    });
    const { sessionId } = (await created.json()) as { sessionId: string };

    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text: "jalan" }),
    });
    await tick();

    // Abort saat menunggu izin: pending harus resolve deny segera.
    const first = await app.request(`/v1/sessions/${sessionId}/stop`, {
      method: "POST",
      headers: headers(),
    });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { stopped: boolean }).stopped).toBe(true);

    const log = sessions.eventLog(sessionId);
    const resolved = log.find((e) => e.event.type === "permission_resolved");
    expect(resolved?.event.type).toBe("permission_resolved");
    if (resolved?.event.type === "permission_resolved") {
      expect(resolved.event.decision.behavior).toBe("deny");
    }

    const summary = sessions.listSessions().find((s) => s.sessionId === sessionId);
    expect(summary?.status).toBe("stopped");
    expect(summary?.pendingPermission).toBeUndefined();

    const second = await app.request(`/v1/sessions/${sessionId}/stop`, {
      method: "POST",
      headers: headers(),
    });
    expect(second.status).toBe(200);
    expect(((await second.json()) as { stopped: boolean }).stopped).toBe(true);

    const missing = await app.request(`/v1/sessions/tidak-ada/stop`, {
      method: "POST",
      headers: headers(),
    });
    expect(missing.status).toBe(404);
  });

  it("hasil permission_requested memuat toolUseID persis dan suggestions dari context", async () => {
    const { app, sessions } = makeApp();
    const created = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ cwd: "/fixture/project" }),
    });
    const { sessionId } = (await created.json()) as { sessionId: string };
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text: "jalan" }),
    });
    await tick();

    const requested = sessions.eventLog(sessionId).find((e) => e.event.type === "permission_requested");
    expect(requested?.event.type).toBe("permission_requested");
    if (requested?.event.type === "permission_requested") {
      expect(requested.event.payload.toolUseID).toBe("call_fake_1");
      expect(requested.event.payload.toolName).toBe("Write");
      expect(requested.event.payload.suggestions[0]?.type).toBe("setMode");
    }
  });
});
