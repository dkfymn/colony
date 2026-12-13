import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeCwdForProjects, readSessionHistory } from "../src/history.js";
import { loadConfig } from "../src/config.js";
import { SessionManager } from "../src/session-manager.js";
import { createFakeHarness, FAKE_SESSION_ID } from "./fake-engine.js";

/**
 * Bug 2 probe: sesi hidup memiliki sessionId registry != sdkSessionId;
 * file JSONL nyata bernama <sdkSessionId>.jsonl. History harus menemukannya
 * lewat sdkSessionId, bukan gagal 404 pada ID registry.
 */

const TOKEN = "hist-test-token-0123456789abcdef0123456789";

function fixtureLines(): string {
  return [
    JSON.stringify({
      type: "user",
      uuid: "u-hist-1",
      timestamp: "2026-12-12T00:00:00.000Z",
      message: { role: "user", content: [{ type: "text", text: "probe allowed" }] },
    }),
    JSON.stringify({
      type: "assistant",
      uuid: "a-hist-1",
      timestamp: "2026-12-12T00:00:01.000Z",
      message: {
        role: "assistant",
        model: "fake-model",
        content: [{ type: "text", text: "TURN_TWO_OK" }],
      },
    }),
  ].join("\n");
}

describe("readSessionHistory: sdkSessionId menang atas ID registry", () => {
  it("record dengan sdkSessionId berbeda menemukan <sdkSessionId>.jsonl", async () => {
    const projectsDir = await mkdtemp(join(tmpdir(), "claude-gui-projects-"));
    const cwd = "/fixture/project";
    const dir = join(projectsDir, encodeCwdForProjects(cwd));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${FAKE_SESSION_ID}.jsonl`), fixtureLines(), "utf8");

    const entries = await readSessionHistory({
      projectsDir,
      cwd,
      sessionId: "registry-id-berbeda",
      sdkSessionId: FAKE_SESSION_ID,
    });
    expect(entries.length).toBe(2);
    expect(entries[0]?.kind).toBe("user");
    expect(entries[1]?.kind).toBe("assistant");
  });

  it("fallback ke sessionId registry bila sdkSessionId absen", async () => {
    const projectsDir = await mkdtemp(join(tmpdir(), "claude-gui-projects-"));
    const cwd = "/fixture/project";
    const dir = join(projectsDir, encodeCwdForProjects(cwd));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "registry-id.jsonl"), fixtureLines(), "utf8");

    const entries = await readSessionHistory({
      projectsDir,
      cwd,
      sessionId: "registry-id",
    });
    expect(entries.length).toBe(2);
  });

  it("404 menyebut kedua ID bila tidak ada file", async () => {
    const projectsDir = await mkdtemp(join(tmpdir(), "claude-gui-projects-"));
    await expect(
      readSessionHistory({
        projectsDir,
        cwd: "/fixture/project",
        sessionId: "reg-404",
        sdkSessionId: "sdk-404",
      }),
    ).rejects.toThrow(/reg-404/);
    await expect(
      readSessionHistory({
        projectsDir,
        cwd: "/fixture/project",
        sessionId: "reg-404",
        sdkSessionId: "sdk-404",
      }),
    ).rejects.toThrow(/sdk-404/);
  });
});

describe("SessionManager + fake engine: adopsi sdkSessionId (Bug 1 & 2)", () => {
  it("listSessions satu baris per sesi fisik, tanpa sessionId dobel (Model A)", async () => {
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
      CLAUDE_PROJECTS_DIR: "/fixture/projects",
    } as NodeJS.ProcessEnv);
    const fake = createFakeHarness();
    const sessions = new SessionManager({
      config,
      createEngine: fake.factory,
      cwdExists: async (cwd) => cwd === "/fixture/project",
    });

    const { sessionId } = await sessions.startSession({ cwd: "/fixture/project" });
    // start() fake mengirim system/init dengan session_id SDK berbeda.
    const summaries = sessions.listSessions();
    expect(summaries.length).toBe(1);
    expect(summaries[0]?.sessionId).toBe(sessionId);
    expect(new Set(summaries.map((s) => s.sessionId)).size).toBe(1);
    // ID publik stabil adalah kunci lookup; sdkSessionId bukan kunci publik:
    expect(sessions.hasSession(sessionId)).toBe(true);
  });

  it("getSessionHistory sesi runtime menemukan file sdkSessionId di projectsDir", async () => {
    const projectsDir = await mkdtemp(join(tmpdir(), "claude-gui-projects-"));
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: "/fixture",
      CLAUDE_PROJECTS_DIR: projectsDir,
    } as NodeJS.ProcessEnv);
    const fake = createFakeHarness();
    const sessions = new SessionManager({
      config,
      createEngine: fake.factory,
      cwdExists: async (cwd) => cwd === "/fixture/project",
    });

    const { sessionId } = await sessions.startSession({ cwd: "/fixture/project" });
    const dir = join(projectsDir, encodeCwdForProjects("/fixture/project"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${FAKE_SESSION_ID}.jsonl`), fixtureLines(), "utf8");

    const entries = await sessions.getSessionHistory(sessionId);
    expect(entries.length).toBe(2);
    expect(entries[0]?.kind).toBe("user");

    // Sesi tidak dikenal sama sekali -> 404 sesi (bukan file).
    await expect(sessions.getSessionHistory("tidak-ada")).rejects.toThrow(/tidak ditemukan/);
  });
});
