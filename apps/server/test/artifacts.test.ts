import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { SessionManager } from "../src/session-manager.js";
import { SessionStore } from "../src/session-store.js";

const TOKEN = "artifacts-test-token-0123456789abcdef";

function headers(extra?: Record<string, string>): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
    ...(extra ?? {}),
  };
}

describe("Per-Session Artifacts (Antigravity-style)", () => {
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

  it("mulai dari 0 artifact walau repo punya banyak .md, melacak hanya .md yang ditulis/diedit di sesi itu, terisolasi per sesi, dan bertahan setelah restart", async () => {
    const root = await makeTempDir("colony-artifacts-");
    const project = join(root, "proj");
    const dbPath = join(root, "colony.db");
    await mkdir(join(project, "docs"), { recursive: true });

    // File markdown yang SUDAH ada di proyek sebelum sesi dimulai -> TIDAK boleh otomatis jadi artifact!
    await writeFile(join(project, "README.md"), "# Existing Repo Readme\n", "utf8");
    await writeFile(join(project, "docs", "old.md"), "# Old Doc\n", "utf8");

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const emitBySession = new Map<string, (msg: unknown) => void>();
    const makeManager = (store: SessionStore) => {
      let counter = 0;
      return new SessionManager({
        config,
        sessionStore: store,
        createEngine: (_input, hooks) => {
          counter += 1;
          const slot = `eng-${counter}`;
          emitBySession.set(slot, hooks.onMessage);
          return {
            start() {
              hooks.onMessage({
                type: "system",
                subtype: "init",
                session_id: `sdk-${slot}`,
                cwd: project,
                tools: ["Write", "Edit", "Read"],
                model: "fake-model",
              });
            },
            pushUserText() {},
            stop() {},
          };
        },
      });
    };

    const store1 = new SessionStore(dbPath);
    const sessions1 = makeManager(store1);
    const app1 = createApp({ config, sessions: sessions1 });

    // Buat Sesi A dan Sesi B di folder proyek yang SAMA.
    const resA = await app1.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, name: "Sesi A" }),
    });
    const { sessionId: sessionA } = (await resA.json()) as { sessionId: string };
    const emitA = emitBySession.get("eng-1")!;

    const resB = await app1.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, name: "Sesi B" }),
    });
    const { sessionId: sessionB } = (await resB.json()) as { sessionId: string };

    // 1. Sesi baru WAJIB mulai dengan 0 artifacts (tidak memindai README.md / docs/old.md).
    const initialA = await app1.request(`/v1/sessions/${sessionA}/artifacts`, { headers: headers() });
    expect(initialA.status).toBe(200);
    const initialBodyA = (await initialA.json()) as { artifacts: unknown[] };
    expect(initialBodyA.artifacts).toEqual([]);

    // 2. Di Sesi A, agent menulis 1 markdown artifact, 1 file kode .ts, dan 1 markdown gagal (is_error:true).
    const planPath = join(project, "docs", "plan.md");
    await writeFile(planPath, "# Rencana Implementasi Fitur\n\nDetail langkah.\n", "utf8");

    await app1.request(`/v1/sessions/${sessionA}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Buatkan rencana" }),
    });

    emitA({
      type: "assistant",
      message: {
        id: "m1",
        type: "message",
        role: "assistant",
        model: "fake-model",
        content: [
          { type: "tool_use", id: "tu-plan", name: "Write", input: { file_path: planPath, content: "# Rencana Implementasi Fitur\n" } },
          { type: "tool_use", id: "tu-code", name: "Write", input: { file_path: join(project, "index.ts"), content: "export const x = 1;" } },
          { type: "tool_use", id: "tu-fail", name: "Write", input: { file_path: join(project, "docs", "failed.md"), content: "# Failed" } },
        ],
      },
    });
    emitA({
      type: "user",
      message: {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "tu-plan", is_error: false, content: "ok" },
          { type: "tool_result", tool_use_id: "tu-code", is_error: false, content: "ok" },
          { type: "tool_result", tool_use_id: "tu-fail", is_error: true, content: "denied" },
        ],
      },
    });
    emitA({
      type: "result",
      subtype: "success",
      session_id: "sdk-eng-1",
      duration_ms: 15,
      is_error: false,
      result: "Selesai",
    });

    await vi.waitFor(async () => {
      const r = await app1.request(`/v1/sessions/${sessionA}/artifacts`, { headers: headers() });
      const body = (await r.json()) as { artifacts: Array<{ path: string; relativePath: string; title: string }> };
      expect(body.artifacts.length).toBe(1);
    });

    const listA = (await (
      await app1.request(`/v1/sessions/${sessionA}/artifacts`, { headers: headers() })
    ).json()) as {
      artifacts: Array<{ path: string; relativePath: string; title: string; exists: boolean }>;
    };
    expect(listA.artifacts.length).toBe(1);
    expect(listA.artifacts[0]?.path).toBe(planPath);
    expect(listA.artifacts[0]?.relativePath).toBe("docs/plan.md");
    expect(listA.artifacts[0]?.title).toBe("Rencana Implementasi Fitur");
    expect(listA.artifacts[0]?.exists).toBe(true);

    // Sesi B di proyek yang sama tetap 0 artifacts (terisolasi per sesi!)
    const listB = (await (
      await app1.request(`/v1/sessions/${sessionB}/artifacts`, { headers: headers() })
    ).json()) as { artifacts: unknown[] };
    expect(listB.artifacts).toEqual([]);

    // 3. Baca konten artifact sah -> 200; file tak terdaftar (README.md) atau sesi salah -> 404!
    const contentOk = await app1.request(
      `/v1/sessions/${sessionA}/artifacts/content?path=${encodeURIComponent(planPath)}`,
      { headers: headers() },
    );
    expect(contentOk.status).toBe(200);
    const contentBody = (await contentOk.json()) as { title: string; content: string };
    expect(contentBody.title).toBe("Rencana Implementasi Fitur");
    expect(contentBody.content).toContain("Detail langkah.");

    const contentUnregistered = await app1.request(
      `/v1/sessions/${sessionA}/artifacts/content?path=${encodeURIComponent(join(project, "README.md"))}`,
      { headers: headers() },
    );
    expect(contentUnregistered.status).toBe(404);

    const contentOtherSession = await app1.request(
      `/v1/sessions/${sessionB}/artifacts/content?path=${encodeURIComponent(planPath)}`,
      { headers: headers() },
    );
    expect(contentOtherSession.status).toBe(404);

    // 4. Restart server -> artifact Sesi A tetap bertahan di SQLite, Sesi B tetap 0!
    sessions1.stopAllSessions();
    sessions1.close();

    const store2 = new SessionStore(dbPath);
    const sessions2 = makeManager(store2);
    const app2 = createApp({ config, sessions: sessions2 });

    const afterRestartA = (await (
      await app2.request(`/v1/sessions/${sessionA}/artifacts`, { headers: headers() })
    ).json()) as { artifacts: Array<{ path: string; title: string }> };
    expect(afterRestartA.artifacts.length).toBe(1);
    expect(afterRestartA.artifacts[0]?.path).toBe(planPath);
    expect(afterRestartA.artifacts[0]?.title).toBe("Rencana Implementasi Fitur");

    const afterRestartB = (await (
      await app2.request(`/v1/sessions/${sessionB}/artifacts`, { headers: headers() })
    ).json()) as { artifacts: unknown[] };
    expect(afterRestartB.artifacts).toEqual([]);

    // 5. Hapus dari daftar artifact -> daftar jadi 0, file asli di workspace tidak ikut terhapus!
    const delRes = await app2.request(
      `/v1/sessions/${sessionA}/artifacts?path=${encodeURIComponent(planPath)}`,
      { method: "DELETE", headers: headers() },
    );
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as { artifacts: unknown[] };
    expect(delBody.artifacts).toEqual([]);
    expect(existsSync(planPath)).toBe(true);

    sessions2.close();
  });
});
