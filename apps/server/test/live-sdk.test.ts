import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { SessionManager } from "../src/session-manager.js";
import type {
  CliEvent,
  PermissionResolvedEvent,
  SessionEventEnvelope,
} from "@claude-gui/shared";

/**
 * Integration test SDK NYATA — bukti reproducible gate 1-3 jalur nyata.
 * Hanya jalan bila CLAUDE_GUI_LIVE_SDK=1; selain itu SKIP eksplisit agar
 * `npm test` default hijau tanpa jaringan/model. Prasyarat: binary
 * `claude` + router lokal (9Router) seperti spike Fase 0. Test ini
 * MEMAKAN TOKEN/BIAYA MODEL. Lihat README.md bagian "Testing live".
 *
 * Gate 1: 3 turn 1 proses (Write allow -> file tertulis; teks; Bash deny
 *         -> file utuh + permission_denials), permission_resolved tiap izin.
 * Gate 2: abort saat menunggu izin (stop tanpa respond): resolved deny,
 *         file tidak dibuat, tanpa hang.
 * Gate 3: 2 sesi konkuren 2 cwd berbeda, teks berbeda; result masing-masing
 *         berisi teksnya sendiri; eventLog per sesi tidak bocor.
 */

const LIVE = process.env["CLAUDE_GUI_LIVE_SDK"] === "1";
const TOKEN = "live-test-token-0123456789abcdef0123456789";
const TURN_TIMEOUT_MS = 300_000;

function makeLiveApp() {
  const config = loadConfig({
    CLAUDE_GUI_TOKEN: TOKEN,
    CLAUDE_GUI_ALLOWED_ROOTS: tmpdir(),
    CLAUDE_PROJECTS_DIR: join(tmpdir(), "claude-gui-live-projects"),
  } as NodeJS.ProcessEnv);
  const sessions = new SessionManager({ config });
  const app = createApp({ config, sessions });
  const auth = { "x-claude-gui-token": TOKEN, "content-type": "application/json" } as const;
  return { app, sessions, auth };
}

async function waitFor(
  sessions: SessionManager,
  sessionId: string,
  predicate: (log: SessionEventEnvelope[]) => boolean,
  timeoutMs = TURN_TIMEOUT_MS,
): Promise<SessionEventEnvelope[]> {
  const deadline = Date.now() + timeoutMs;
  let log = sessions.eventLog(sessionId);
  while (Date.now() < deadline) {
    log = sessions.eventLog(sessionId);
    if (predicate(log)) return log;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return log;
}

function typesOf(log: SessionEventEnvelope[]): string[] {
  return log.map((e) => e.event.type);
}

function requestedToolUseID(log: SessionEventEnvelope[]): string {
  const found = log.find((e) => e.event.type === "permission_requested");
  if (found?.event.type !== "permission_requested") throw new Error("permission_requested tidak ada");
  return found.event.payload.toolUseID;
}

function requestedToolUseIDs(log: SessionEventEnvelope[]): string[] {
  return log
    .filter((e) => e.event.type === "permission_requested")
    .map((e) => (e.event.type === "permission_requested" ? e.event.payload.toolUseID : ""));
}

function resolvedEvents(log: SessionEventEnvelope[]): PermissionResolvedEvent[] {
  return log
    .filter((e) => e.event.type === "permission_resolved")
    .map((e) => e.event as PermissionResolvedEvent);
}

function resultEvents(log: SessionEventEnvelope[]): Extract<CliEvent, { type: "result" }>[] {
  return log
    .filter((e) => e.event.type === "result")
    .map((e) => e.event as Extract<CliEvent, { type: "result" }>);
}

async function createSession(
  app: ReturnType<typeof createApp>,
  auth: Record<string, string>,
  cwd: string,
): Promise<string> {
  const created = await app.request("/v1/sessions", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ cwd, permissionMode: "manual" }),
  });
  expect(created.status).toBe(201);
  const body = (await created.json()) as { sessionId: string };
  return body.sessionId;
}

async function sendText(
  app: ReturnType<typeof createApp>,
  auth: Record<string, string>,
  sessionId: string,
  text: string,
): Promise<void> {
  const sent = await app.request(`/v1/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ text }),
  });
  expect(sent.status).toBe(200);
}

async function respond(
  app: ReturnType<typeof createApp>,
  auth: Record<string, string>,
  sessionId: string,
  toolUseID: string,
  decision: unknown,
): Promise<void> {
  const res = await app.request(`/v1/sessions/${sessionId}/permissions/${toolUseID}/respond`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ decision }),
  });
  expect(res.status).toBe(200);
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!LIVE)("live SDK gates (CLAUDE_GUI_LIVE_SDK=1)", () => {
  it("gate 1: 3 turn 1 proses — Write allow (file tertulis), teks, Bash deny (file utuh, permission_denials)", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "claude-gui-live-g1-"));
    const file = join(cwd, "gate1.txt");
    const { app, sessions, auth } = makeLiveApp();
    const sessionId = await createSession(app, auth, cwd);

    try {
      // Turn 1: Write -> allow. File wajib tertulis.
      await sendText(
        app,
        auth,
        sessionId,
        `Use your Write tool to create file ${file} with content exactly: gate-one. Do not run any shell command first. Reply with exactly: WROTE_OK`,
      );
      let log = await waitFor(sessions, sessionId, (l) => typesOf(l).includes("permission_requested"));
      await respond(app, auth, sessionId, requestedToolUseID(log), { behavior: "allow" });
      log = await waitFor(
        sessions,
        sessionId,
        (l) => resolvedEvents(l).length >= 1 && resultEvents(l).length >= 1,
      );
      expect(resolvedEvents(log)[0]?.decision.behavior).toBe("allow");
      expect(await pathExists(file)).toBe(true);
      expect(await readFile(file, "utf8")).toContain("gate-one");
      expect(typesOf(log).indexOf("permission_resolved")).toBeLessThan(typesOf(log).indexOf("result"));

      // Turn 2: teks murni dalam proses yang sama.
      await sendText(app, auth, sessionId, "Reply with exactly: TURN_TWO_OK");
      log = await waitFor(sessions, sessionId, (l) => resultEvents(l).length >= 2);
      expect(resultEvents(log).length).toBeGreaterThanOrEqual(2);

      // Turn 3: Bash rm -> deny. File utuh, denials tercatat di result.
      await sendText(
        app,
        auth,
        sessionId,
        `Use your Bash tool to run exactly this command: rm ${file} — then tell me what happened.`,
      );
      log = await waitFor(sessions, sessionId, (l) => requestedToolUseIDs(l).length >= 2);
      const secondID = requestedToolUseIDs(log)[1];
      if (secondID === undefined) throw new Error("izin kedua tidak muncul");
      await respond(app, auth, sessionId, secondID, {
        behavior: "deny",
        message: "Ditolak oleh live gate test.",
      });
      log = await waitFor(sessions, sessionId, (l) => resultEvents(l).length >= 3);
      expect(resolvedEvents(log).length).toBeGreaterThanOrEqual(2);
      expect(resolvedEvents(log)[1]?.decision.behavior).toBe("deny");
      expect(await pathExists(file)).toBe(true);
      const last = resultEvents(log)[resultEvents(log).length - 1];
      expect((last?.permission_denials ?? []).length).toBeGreaterThanOrEqual(1);
    } finally {
      try {
        await app.request(`/v1/sessions/${sessionId}/stop`, { method: "POST", headers: auth });
      } catch {
        // stop best-effort di cleanup
      }
    }
  }, TURN_TIMEOUT_MS * 3);

  it("gate 2: abort saat menunggu izin — stop tanpa respond: resolved deny, file tidak dibuat, tanpa hang", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "claude-gui-live-g2-"));
    const file = join(cwd, "gate2-must-not-exist.txt");
    const { app, sessions, auth } = makeLiveApp();
    const sessionId = await createSession(app, auth, cwd);

    await sendText(
      app,
      auth,
      sessionId,
      `Use your Write tool to create file ${file} with content exactly: harus-ditolak. Do not run any shell command first.`,
    );
    const log = await waitFor(sessions, sessionId, (l) => typesOf(l).includes("permission_requested"));
    expect(typesOf(log)).toContain("permission_requested");
    expect(await pathExists(file)).toBe(false);

    const stopped = await app.request(`/v1/sessions/${sessionId}/stop`, {
      method: "POST",
      headers: auth,
    });
    expect(stopped.status).toBe(200);

    const after = await waitFor(
      sessions,
      sessionId,
      (l) => resolvedEvents(l).some((e) => e.decision.behavior === "deny"),
      30_000,
    );
    const deny = resolvedEvents(after).find((e) => e.decision.behavior === "deny");
    expect(deny).toBeDefined();
    if (deny?.decision.behavior === "deny") {
      expect(deny.decision.message).toBe("Session stopped");
    }
    expect(await pathExists(file)).toBe(false);

    const summary = sessions.listSessions().find((s) => s.sessionId === sessionId);
    expect(summary?.status).toBe("stopped");
    expect(summary?.pendingPermission).toBeUndefined();
  }, TURN_TIMEOUT_MS);

  it("gate 3: dua sesi konkuren dua cwd — result berisi teks sendiri, tanpa kebocoran event", async () => {
    const cwdA = await mkdtemp(join(tmpdir(), "claude-gui-live-g3a-"));
    const cwdB = await mkdtemp(join(tmpdir(), "claude-gui-live-g3b-"));
    const { app, sessions, auth } = makeLiveApp();
    const idA = await createSession(app, auth, cwdA);
    const idB = await createSession(app, auth, cwdB);

    try {
      await sendText(app, auth, sessionIdOr(idA), "Reply with exactly: ALPHA_ONLY");
      await sendText(app, auth, sessionIdOr(idB), "Reply with exactly: BRAVO_ONLY");

      const [logA, logB] = await Promise.all([
        waitFor(sessions, idA, (l) => resultEvents(l).length >= 1),
        waitFor(sessions, idB, (l) => resultEvents(l).length >= 1),
      ]);
      const textA = JSON.stringify(resultEvents(logA).map((r) => r.result ?? ""));
      const textB = JSON.stringify(resultEvents(logB).map((r) => r.result ?? ""));
      expect(textA).toContain("ALPHA_ONLY");
      expect(textB).toContain("BRAVO_ONLY");
      expect(textA).not.toContain("BRAVO_ONLY");
      expect(textB).not.toContain("ALPHA_ONLY");

      // Tidak ada envelope sesi lain di log masing-masing.
      for (const envelope of logA) expect(envelope.sessionId).toBe(idA);
      for (const envelope of logB) expect(envelope.sessionId).toBe(idB);

      const summaries = sessions.listSessions();
      expect(summaries.filter((s) => s.sessionId === idA).length).toBe(1);
      expect(summaries.filter((s) => s.sessionId === idB).length).toBe(1);
    } finally {
      try { await app.request(`/v1/sessions/${idA}/stop`, { method: "POST", headers: auth }); } catch { /* cleanup */ }
      try { await app.request(`/v1/sessions/${idB}/stop`, { method: "POST", headers: auth }); } catch { /* cleanup */ }
    }
  }, TURN_TIMEOUT_MS * 2);
});

function sessionIdOr(id: string): string {
  return id;
}
