import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { isPlanModeMutatingCall, QualityManager } from "../src/quality-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";

const TOKEN = "p2-quality-test-token-0123456789abcdef";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

describe("P2 Quality of Results (Plan Mode, Auto-Verify, Context Files, Memory, Hooks, Subagents)", () => {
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

  function makeEnv(root: string, factory: EngineFactory) {
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);
    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    const qualityManager = new QualityManager({ baseDir: join(root, "quality") });
    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      usageTracker,
      modelRouter,
      qualityManager,
    });
    const app = createApp({ config, sessions });
    return { app, sessions, qualityManager };
  }

  it("Plan Mode: blocks all write and mutating shell calls while in plan mode, allows after approving", async () => {
    const root = await makeTempDir("p2-plan-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    expect(isPlanModeMutatingCall("Read", { file_path: "a.ts" })).toBe(false);
    expect(isPlanModeMutatingCall("Bash", { command: "git status" })).toBe(false);
    expect(isPlanModeMutatingCall("Write", { file_path: "a.ts", content: "x" })).toBe(true);
    expect(isPlanModeMutatingCall("Bash", { command: "echo hi > a.txt" })).toBe(true);
    expect(isPlanModeMutatingCall("Bash", { command: "rm -f a.txt" })).toBe(true);

    let lastGuard: Parameters<EngineFactory>[1]["preToolUseGuard"];
    const pushed: string[] = [];
    const seenPrompts: Array<string | undefined> = [];
    const { app } = makeEnv(root, (input, hooks) => {
      lastGuard = hooks.preToolUseGuard;
      seenPrompts.push(input.systemPrompt);
      return {
        start() {},
        pushUserText(t) {
          pushed.push(t);
        },
        stop() {},
      };
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, permissionMode: "plan" }),
      })
    ).json()) as { sessionId: string };

    expect(seenPrompts[0]).toContain("Plan Mode is active (strictly read-only)");

    // Saat plan mode: Write & Bash mutating WAJIB deny; Read lolos
    expect((await lastGuard!("Write", { file_path: "src/a.ts", content: "x" })).decision).toBe("deny");
    expect((await lastGuard!("Bash", { command: "touch evil.txt" })).decision).toBe("deny");
    expect((await lastGuard!("Read", { file_path: "src/a.ts" })).decision).toBe("passthrough");

    // Setujui rencana & pindah ke acceptEdits
    const approveRes = await app.request(`/v1/sessions/${sessionId}/mode`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        permissionMode: "acceptEdits",
        executePrompt: "Jalankan rencana sekarang",
      }),
    });
    expect(approveRes.status).toBe(200);
    expect(seenPrompts[1] ?? "").not.toContain("Plan Mode is active (strictly read-only)");
    expect((await lastGuard!("Write", { file_path: "src/a.ts", content: "x" })).decision).toBe("passthrough");
    expect(pushed.some((p) => p.includes("Jalankan rencana sekarang"))).toBe(true);
  });

  it("Auto-Verify: detects failing check after edits, triggers auto-fix retry, and reports honestly when still failing", async () => {
    const root = await makeTempDir("p2-verify-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });
    await writeFile(
      join(project, "package.json"),
      JSON.stringify({ name: "demo", scripts: { test: "node -e 'process.exit(1)'" } }),
      "utf8",
    );

    const pushedPrompts: string[] = [];
    const { app, sessions } = makeEnv(root, (_input, hooks) => ({
      start() {},
      pushUserText(text) {
        pushedPrompts.push(text);
        const tuId = `tu-edit-${pushedPrompts.length}`;
        hooks.onMessage({
          type: "assistant",
          message: {
            id: `m-${pushedPrompts.length}`,
            type: "message",
            role: "assistant",
            model: "demo",
            content: [{ type: "tool_use", id: tuId, name: "Edit", input: { file_path: "index.ts", old_string: "a", new_string: "b" } }],
          },
        });
        hooks.onMessage({
          type: "user",
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: tuId, is_error: false, content: "ok" }],
          },
        });
        hooks.onMessage({
          type: "result",
          subtype: "success",
          is_error: false,
          duration_ms: 10,
        });
      },
      stop() {},
    }));

    // Aktifkan auto-verify dengan perintah yang pasti gagal (maxRetries: 1)
    const cfgRes = await app.request("/v1/workspace/verify/config", {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        cwd: project,
        enabled: true,
        commands: ["node -e \"console.error('TEST_FAIL_MARKER'); process.exit(1)\""],
        maxRetries: 1,
      }),
    });
    expect(cfgRes.status).toBe(200);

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
      body: JSON.stringify({ text: "Ubah index.ts" }),
    });
    await vi.waitFor(
      () => {
        expect(
          sessions
            .eventLog(sessionId)
            .some(
              (e) =>
                e.event.type === "system" &&
                e.event.subtype === "permission_denied" &&
                e.event.tool_name === "auto-verify",
            ),
        ).toBe(true);
      },
      { timeout: 3000 },
    );

    // Harus sudah memicu 1 retry otomatis membawa pesan error verifikasi!
    expect(pushedPrompts.length).toBe(2);
    expect(pushedPrompts[1]).toContain("TEST_FAIL_MARKER");

    // Setelah retry tetap gagal -> lastVerification.passed === false & event gagal dipancarkan
    const ctx = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { lastVerification: { passed: boolean } | null };
    expect(ctx.lastVerification?.passed).toBe(false);
  });

  it("Project Context File (CLAUDE.md / AGENTS.md): auto-loads parent + root rules into next session and generates starter draft", async () => {
    const root = await makeTempDir("p2-ctx-");
    const project = join(root, "child-repo");
    await mkdir(project, { recursive: true });
    await writeFile(join(root, "CLAUDE.md"), "PARENT_RULE_ALWAYS_USE_STRICT_TS\n", "utf8");
    await writeFile(join(project, "AGENTS.md"), "PROJECT_RULE_NO_CONSOLE_LOG\n", "utf8");

    let capturedSystemPrompt = "";
    const { app } = makeEnv(root, (input) => {
      capturedSystemPrompt = input.systemPrompt ?? "";
      return { start() {}, pushUserText() {}, stop() {} };
    });

    await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });

    expect(capturedSystemPrompt).toContain("PARENT_RULE_ALWAYS_USE_STRICT_TS");
    expect(capturedSystemPrompt).toContain("PROJECT_RULE_NO_CONSOLE_LOG");

    // Generate CLAUDE.md draft pada project
    const genRes = await app.request("/v1/workspace/context-files/generate", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, fileName: "CLAUDE.md" }),
    });
    expect(genRes.status).toBe(200);
    expect(existsSync(join(project, "CLAUDE.md"))).toBe(true);
  });

  it("Cross-Session Memory: persists preference across sessions and removes completely on delete", async () => {
    const root = await makeTempDir("p2-mem-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const seenPrompts: string[] = [];
    const { app } = makeEnv(root, (input) => {
      seenPrompts.push(input.systemPrompt ?? "");
      return { start() {}, pushUserText() {}, stop() {} };
    });

    // Simpan preferensi di sesi 1
    const saveRes = await app.request("/v1/memory", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        scope: "project",
        cwd: project,
        title: "Code Style Preference",
        content: "PREF_ALWAYS_USE_EARLY_RETURNS",
      }),
    });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as { id: string; filePath: string };
    expect(existsSync(saved.filePath)).toBe(true);

    // Sesi berikutnya menerima preferensi secara otomatis
    await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    expect(seenPrompts[0]).toContain("PREF_ALWAYS_USE_EARLY_RETURNS");

    // Hapus memory -> file hilang & sesi baru tidak memuatnya lagi
    const delRes = await app.request(
      `/v1/memory/${encodeURIComponent(saved.id)}?scope=project&cwd=${encodeURIComponent(project)}`,
      { method: "DELETE", headers: headers() },
    );
    expect(delRes.status).toBe(200);
    expect(existsSync(saved.filePath)).toBe(false);

    await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    expect(seenPrompts[1]).not.toContain("PREF_ALWAYS_USE_EARLY_RETURNS");
  });

  it("Hooks: after_edit formatter hook runs on every edit and before_tool non-zero blocks action", async () => {
    const root = await makeTempDir("p2-hooks-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });
    const markerFile = join(project, "hook-ran.log");

    let lastGuard: Parameters<EngineFactory>[1]["preToolUseGuard"];
    const { app } = makeEnv(root, (_input, hooks) => {
      lastGuard = hooks.preToolUseGuard;
      return {
        start() {},
        pushUserText() {
          hooks.onMessage({
            type: "assistant",
            message: {
              id: "m-h1",
              type: "message",
              role: "assistant",
              model: "demo",
              content: [{ type: "tool_use", id: "tu-ed", name: "Edit", input: { file_path: "src/app.ts", old_string: "a", new_string: "b" } }],
            },
          });
          hooks.onMessage({
            type: "user",
            message: {
              role: "user",
              content: [{ type: "tool_result", tool_use_id: "tu-ed", is_error: false, content: "edited" }],
            },
          });
          hooks.onMessage({ type: "result", subtype: "success", is_error: false, duration_ms: 5 });
        },
        stop() {},
      };
    });

    // 1. Daftarkan after_edit hook (simulasi formatter berjalan pada tiap edit)
    await app.request("/v1/hooks", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Auto Formatter",
        event: "after_edit",
        cwd: project,
        matcher: "*.ts",
        command: `echo "FORMATTED:$CLAUDE_HOOK_FILE" >> "${markerFile}"`,
        enabled: true,
      }),
    });

    // 2. Daftarkan before_tool hook yang memblokir Bash jika exit non-zero
    await app.request("/v1/hooks", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Block Bash Policy",
        event: "before_tool",
        cwd: project,
        matcher: "Bash",
        command: "echo 'BLOCKED_BY_CUSTOM_HOOK' >&2; exit 2",
        enabled: true,
      }),
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    // Cek before_tool hook memblokir Bash
    const bashVerdict = await lastGuard!("Bash", { command: "ls" });
    expect(bashVerdict.decision).toBe("deny");
    expect(bashVerdict.reason).toContain("BLOCKED_BY_CUSTOM_HOOK");

    // Jalankan pesan yang memicu Edit -> after_edit hook harus menulis ke markerFile
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Edit app.ts" }),
    });
    await new Promise((r) => setTimeout(r, 250));

    expect(existsSync(markerFile)).toBe(true);
    expect(await readFile(markerFile, "utf8")).toContain("FORMATTED:src/app.ts");
  });

  it("Isolated Subagents: runs parallel read-only subagents and returns only concise summary to main context", async () => {
    const root = await makeTempDir("p2-sub-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const hugeOutput = "RAW_NOISE_".repeat(500);
    const { app, sessions } = makeEnv(root, (input, hooks) => ({
      start() {},
      pushUserText() {
        // Subagent menghasilkan output panjang; hanya ringkasan terbatas yang dikembalikan
        hooks.onMessage({
          type: "assistant",
          message: {
            id: "sub-m",
            type: "message",
            role: "assistant",
            model: "demo",
            content: [{ type: "text", text: `Summary(${input.systemPrompt?.includes("reviewer") ? "reviewer" : "explorer"}): ${hugeOutput}` }],
          },
        });
        hooks.onMessage({ type: "result", subtype: "success", is_error: false, duration_ms: 10 });
      },
      stop() {},
    }));

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    const mainLogBefore = sessions.eventLog(sessionId).length;
    const subRes = await app.request(`/v1/sessions/${sessionId}/subagents`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        tasks: [
          { role: "explorer", prompt: "Petakan struktur router" },
          { role: "reviewer", prompt: "Review keamanan auth" },
        ],
      }),
    });
    expect(subRes.status).toBe(200);
    const body = (await subRes.json()) as {
      results: Array<{ role: string; summary: string; ok: boolean }>;
    };
    expect(body.results.length).toBe(2);
    expect(body.results[0]?.ok).toBe(true);
    expect(body.results[1]?.ok).toBe(true);
    // Ringkasan dibatasi (<= 1200 char) & output mentah subagent tidak masuk event log sesi utama!
    expect(body.results[0]!.summary.length).toBeLessThanOrEqual(1200);
    expect(sessions.eventLog(sessionId).length).toBe(mainLogBefore);
  });

  it("Global Verify & Hooks Settings: perubahan auto-verify dan hook berlaku global ke semua proyek dan bisa tanpa cwd", async () => {
    const root = await makeTempDir("p2-global-");
    const projectA = join(root, "proj-a");
    const projectB = join(root, "proj-b");
    await mkdir(projectA, { recursive: true });
    await mkdir(projectB, { recursive: true });

    const { app, qualityManager } = makeEnv(root, () => ({
      start() {},
      pushUserText() {},
      stop() {},
    }));

    // Ubah Auto-Verify TANPA cwd (global) -> harus langsung berlaku di projectA dan projectB
    const patchVerify = await app.request("/v1/workspace/verify/config", {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({
        enabled: true,
        commands: ["echo GLOBAL_VERIFY_OK"],
        maxRetries: 4,
      }),
    });
    expect(patchVerify.status).toBe(200);

    const cfgBRes = await app.request(
      `/v1/workspace/verify/config?cwd=${encodeURIComponent(projectB)}`,
      { headers: headers() },
    );
    expect(cfgBRes.status).toBe(200);
    const cfgB = (await cfgBRes.json()) as {
      enabled: boolean;
      commands: string[];
      maxRetries: number;
    };
    expect(cfgB.enabled).toBe(true);
    expect(cfgB.commands).toEqual(["echo GLOBAL_VERIFY_OK"]);
    expect(cfgB.maxRetries).toBe(4);

    // GET tanpa cwd juga harus berhasil (200)
    const cfgGlobalRes = await app.request("/v1/workspace/verify/config", { headers: headers() });
    expect(cfgGlobalRes.status).toBe(200);

    // Simpan hook walau caller mengirim cwd=projectA -> tetap disimpan global dan berjalan di projectB!
    const hookRes = await app.request("/v1/hooks", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: "Global Echo Hook",
        event: "on_finish",
        command: "echo HOOK_RAN_GLOBALLY",
        enabled: true,
        cwd: projectA,
      }),
    });
    expect(hookRes.status).toBe(200);

    const listB = (await (
      await app.request(`/v1/hooks?cwd=${encodeURIComponent(projectB)}`, { headers: headers() })
    ).json()) as { hooks: Array<{ name: string; cwd?: string }> };
    expect(listB.hooks.some((h) => h.name === "Global Echo Hook" && h.cwd === undefined)).toBe(true);

    const runInB = await qualityManager.runHooks("on_finish", { cwd: projectB });
    expect(runInB.injectedText).toContain("HOOK_RAN_GLOBALLY");
  });
});
