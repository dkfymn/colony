import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { modelSupportsVision, type ImageAttachment } from "@claude-gui/shared";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { fetchPreviewHtmlWithBridge, resolveAtReference } from "../src/productivity-manager.js";
import { QualityManager } from "../src/quality-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";

const execFileAsync = promisify(execFile);
const TOKEN = "p3-productivity-test-token-0123456789abcd";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

describe("P3 Productivity & GUI (@ References, Images, Slash Commands/Skills, Per-Hunk Diff, Preview Bridge, Stop <1s, Transparent Logs)", () => {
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
    const safetyPolicies = new SafetyPolicyStore(join(root, "rules.json"));
    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies,
      usageTracker,
      modelRouter,
      qualityManager,
    });
    const app = createApp({ config, sessions });
    return { app, sessions, config, safetyPolicies, qualityManager };
  }

  it("@ References: resolves @file, @folder, @url with clear boundaries, size-limit warnings, and secret blocking", async () => {
    const root = await makeTempDir("p3-refs-");
    const project = join(root, "proj");
    await mkdir(join(project, "src"), { recursive: true });
    await writeFile(join(project, "src", "big.ts"), `export const data = "${"x".repeat(4000)}";\n`, "utf8");
    await writeFile(join(project, ".env"), "OPENAI_API_KEY=sk-secret999999999999999999\n", "utf8");

    const { app, config, safetyPolicies } = makeEnv(root, () => ({
      start() {},
      pushUserText() {},
      stop() {},
    }));

    // 1. @file melebihi maxBytes => boundary jelas + truncated + warning
    const fileRes = await app.request("/v1/workspace/resolve-reference", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, kind: "file", target: "src/big.ts", maxBytes: 1024 }),
    });
    expect(fileRes.status).toBe(200);
    const fileBody = (await fileRes.json()) as {
      boundaryStart: string;
      boundaryEnd: string;
      content: string;
      truncated: boolean;
      warning?: string;
    };
    expect(fileBody.boundaryStart).toBe("<<<BEGIN @file:src/big.ts>>>");
    expect(fileBody.boundaryEnd).toBe("<<<END @file:src/big.ts>>>");
    expect(fileBody.content).toContain(fileBody.boundaryStart);
    expect(fileBody.content).toContain(fileBody.boundaryEnd);
    expect(fileBody.truncated).toBe(true);
    expect(fileBody.warning).toBeTruthy();

    // 2. @file ke .env WAJIB ditolak oleh Secret Protection
    const envRes = await app.request("/v1/workspace/resolve-reference", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, kind: "file", target: ".env" }),
    });
    expect(envRes.status).toBe(400);

    // 3. @folder mengembalikan daftar file terstruktur
    const folderRes = await app.request("/v1/workspace/resolve-reference", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, kind: "folder", target: "src" }),
    });
    expect(folderRes.status).toBe(200);
    const folderBody = (await folderRes.json()) as { content: string };
    expect(folderBody.content).toContain("src/big.ts");

    // 4. @url (mock fetch) mengonversi HTML menjadi teks dengan boundary
    const urlRes = await resolveAtReference(
      { cwd: project, kind: "url", target: "https://example.test/docs" },
      {
        config,
        safetyPolicies,
        fetchFn: (async () =>
          new Response("<html><body><h1>Docs</h1><p>Hello Reference</p></body></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          })) as unknown as typeof fetch,
      },
    );
    expect(urlRes.content).toContain("<<<BEGIN @url:https://example.test/docs>>>");
    expect(urlRes.content).toContain("Hello Reference");
  });

  it("Image Input & Vision Check: detects non-vision models and forwards base64 images cleanly", async () => {
    expect(modelSupportsVision("claude-sonnet-4-5")).toBe(true);
    expect(modelSupportsVision("gpt-4o")).toBe(true);
    expect(modelSupportsVision("gemini-2.5-pro")).toBe(true);
    expect(modelSupportsVision("qwen2.5-vl-72b")).toBe(true);
    expect(modelSupportsVision("deepseek-chat")).toBe(false);
    expect(modelSupportsVision("qwen2.5-coder-32b")).toBe(false);
    expect(modelSupportsVision("codestral-latest")).toBe(false);

    const root = await makeTempDir("p3-img-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let receivedImages: ImageAttachment[] | undefined;
    const { app } = makeEnv(root, () => ({
      start() {},
      pushUserText(_text, images) {
        receivedImages = images;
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

    const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const sendRes = await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        text: "Periksa layout screenshot ini",
        images: [
          {
            name: "screen.png",
            mediaType: "image/png",
            dataBase64: tinyPng,
            sizeBytes: 68,
          },
        ],
      }),
    });
    expect(sendRes.status).toBe(200);
    expect(receivedImages).toHaveLength(1);
    expect(receivedImages?.[0]?.name).toBe("screen.png");
    expect(receivedImages?.[0]?.mediaType).toBe("image/png");
  });

  it("Custom Slash Commands & On-Demand Skills: expands .agent/commands/*.md and loads skills only on demand", async () => {
    const root = await makeTempDir("p3-cmds-");
    const project = join(root, "proj");
    await mkdir(join(project, ".agent", "commands"), { recursive: true });
    await mkdir(join(project, ".agent", "skills", "perf-audit", "scripts"), { recursive: true });

    await writeFile(
      join(project, ".agent", "commands", "review.md"),
      "---\ndescription: Review perubahan dengan ketat\n---\nAudit file $ARGUMENTS untuk bug dan edge case.\n",
      "utf8",
    );
    await writeFile(
      join(project, ".agent", "skills", "perf-audit", "SKILL.md"),
      "---\ndescription: Audit performa bundle\n---\nSKILL_MARKER_ON_DEMAND_ONLY: Jalankan profiling bundle.\n",
      "utf8",
    );
    await writeFile(join(project, ".agent", "skills", "perf-audit", "scripts", "bench.sh"), "#!/bin/sh\necho ok\n", "utf8");

    let initialSystemPrompt = "";
    const { app } = makeEnv(root, (input) => {
      initialSystemPrompt = input.systemPrompt ?? "";
      return { start() {}, pushUserText() {}, stop() {} };
    });

    // Pastikan skill TIDAK otomatis masuk ke systemPrompt sesi baru!
    await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    expect(initialSystemPrompt).not.toContain("SKILL_MARKER_ON_DEMAND_ONLY");

    // List commands & skills
    const listRes = await app.request(`/v1/workspace/commands?cwd=${encodeURIComponent(project)}`, {
      headers: headers(),
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      commands: Array<{ name: string; hasArguments: boolean }>;
      skills: Array<{ name: string; scripts: string[] }>;
    };
    expect(listBody.commands.some((c) => c.name === "review" && c.hasArguments)).toBe(true);
    expect(
      listBody.skills.some((s) => s.name === "perf-audit" && s.scripts.includes("scripts/bench.sh")),
    ).toBe(true);

    // Expand command dengan argumen
    const expRes = await app.request("/v1/workspace/commands/expand", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, commandName: "review", args: "src/app.ts" }),
    });
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as { prompt: string };
    expect(expBody.prompt).toContain("Audit file src/app.ts untuk bug dan edge case.");

    // Load skill on demand
    const skillRes = await app.request("/v1/workspace/skills/load", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, skillName: "perf-audit" }),
    });
    expect(skillRes.status).toBe(200);
    const skillBody = (await skillRes.json()) as { instructions: string; scripts: string[] };
    expect(skillBody.instructions).toContain("SKILL_MARKER_ON_DEMAND_ONLY");
    expect(skillBody.scripts).toContain("scripts/bench.sh");
  });

  it("Visual Diff Per-Hunk: accepts hunk 0 (stages only hunk 0) and rejects hunk 1 (reverts only hunk 1)", async () => {
    const root = await makeTempDir("p3-hunk-");
    const project = join(root, "repo");
    await mkdir(project, { recursive: true });
    await execFileAsync("git", ["init", "-b", "main"], { cwd: project });
    await execFileAsync("git", ["config", "user.name", "Test"], { cwd: project });
    await execFileAsync("git", ["config", "user.email", "test@local"], { cwd: project });

    const baseLines = Array.from({ length: 30 }, (_, i) => `line-${i + 1}`);
    const filePath = join(project, "demo.txt");
    await writeFile(filePath, `${baseLines.join("\n")}\n`, "utf8");
    await execFileAsync("git", ["add", "demo.txt"], { cwd: project });
    await execFileAsync("git", ["commit", "-m", "init"], { cwd: project });

    // Buat 2 hunk terpisah (baris 2 dan baris 28)
    const edited = [...baseLines];
    edited[1] = "line-2-ACCEPTED";
    edited[27] = "line-28-REJECTED";
    await writeFile(filePath, `${edited.join("\n")}\n`, "utf8");

    const { app } = makeEnv(root, () => ({ start() {}, pushUserText() {}, stop() {} }));

    // Accept (stage) hunk 0 saja
    const acceptRes = await app.request("/v1/workspace/git/hunk", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, path: "demo.txt", hunkIndex: 0, action: "accept" }),
    });
    expect(acceptRes.status).toBe(200);

    const stagedDiff = (await execFileAsync("git", ["diff", "--cached"], { cwd: project })).stdout;
    expect(stagedDiff).toContain("line-2-ACCEPTED");
    expect(stagedDiff).not.toContain("line-28-REJECTED");

    // Reject hunk 1 (sesuai indeks pada tampilan `git diff HEAD` di Inspector!)
    const rejectRes = await app.request("/v1/workspace/git/hunk", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, path: "demo.txt", hunkIndex: 1, action: "reject" }),
    });
    expect(rejectRes.status).toBe(200);

    const finalContent = await readFile(filePath, "utf8");
    expect(finalContent).toContain("line-2-ACCEPTED");
    expect(finalContent).toContain("line-28");
    expect(finalContent).not.toContain("line-28-REJECTED");
  });

  it("Live Preview Bridge: injects console capture script on localhost and blocks non-localhost SSRF", async () => {
    const root = await makeTempDir("p3-prev-");
    const { app } = makeEnv(root, () => ({ start() {}, pushUserText() {}, stop() {} }));

    // SSRF guard: host eksternal WAJIB ditolak 403
    const blocked = await app.request(
      `/v1/preview/proxy?url=${encodeURIComponent("https://example.com/")}`,
      { headers: headers() },
    );
    expect(blocked.status).toBe(403);

    // Localhost HTML menerima <base> dan bridge script console error
    const bridged = await fetchPreviewHtmlWithBridge(
      "http://127.0.0.1:5173/app",
      (async () => new Response("<html><head></head><body><h1>Hi</h1></body></html>", { status: 200 })) as unknown as typeof fetch,
    );
    expect(bridged.html).toContain("<base href=\"http://127.0.0.1:5173/\">");
    expect(bridged.html).toContain("claude-gui-preview-console");
  });

  it("Always-Responsive Stop (<1s): cancels engine, kills child processes, and captures checkpoint", async () => {
    const root = await makeTempDir("p3-stop-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });
    await writeFile(join(project, "app.ts"), "export const v = 1;\n", "utf8");

    let engineStopped = false;
    const { app, qualityManager } = makeEnv(root, () => ({
      start() {},
      pushUserText() {},
      stop() {
        engineStopped = true;
      },
    }));

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    // Jalankan proses anak lambat (sleep 20) secara paralel
    const slowVerifyPromise = qualityManager.runVerification(project, ["sleep 20"]);
    await new Promise((r) => setTimeout(r, 80));

    const t0 = Date.now();
    const stopRes = await app.request(`/v1/sessions/${sessionId}/stop`, {
      method: "POST",
      headers: headers(),
    });
    const elapsed = Date.now() - t0;

    expect(stopRes.status).toBe(200);
    const body = (await stopRes.json()) as {
      stopped: boolean;
      checkpointId?: string;
      elapsedMs: number;
    };
    expect(body.stopped).toBe(true);
    expect(engineStopped).toBe(true);
    expect(elapsed).toBeLessThan(1000);
    expect(body.checkpointId).toBeTruthy();

    // Pastikan proses anak `sleep 20` benar-benar berhenti cepat (< 1s setelah stop)
    const verifyRes = await slowVerifyPromise;
    expect(verifyRes.passed).toBe(false);
    expect(verifyRes.checks[0]?.durationMs ?? 99999).toBeLessThan(2000);
  });

  it("Transparent Logs: records redacted requests, tool timings, and exports valid JSON", async () => {
    const root = await makeTempDir("p3-logs-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let emitMsg: ((m: unknown) => void) | undefined;
    const { app } = makeEnv(root, (_input, hooks) => {
      emitMsg = hooks.onMessage;
      return { start() {}, pushUserText() {}, stop() {} };
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, model: "claude-sonnet-4-5" }),
      })
    ).json()) as { sessionId: string };

    const rawSecret = "sk-ant-api03-SUPERSECRETKEY999999999999999";
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: `Gunakan key ${rawSecret} untuk test redaksi` }),
    });

    emitMsg!({
      type: "assistant",
      message: {
        id: "m1",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-4-5",
        content: [{ type: "tool_use", id: "tu-log-1", name: "Read", input: { file_path: "a.ts" } }],
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    emitMsg!({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "tu-log-1", content: `Token=${rawSecret}`, is_error: false }],
      },
    });
    emitMsg!({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "ok",
      usage: { input_tokens: 100, output_tokens: 40 },
    });
    await new Promise((r) => setTimeout(r, 30));

    const logsRes = await app.request(`/v1/sessions/${sessionId}/logs`, { headers: headers() });
    expect(logsRes.status).toBe(200);
    const logsBody = (await logsRes.json()) as {
      entries: Array<{ kind: string; durationMs?: number }>;
    };
    expect(logsBody.entries.some((e) => e.kind === "request")).toBe(true);
    expect(logsBody.entries.some((e) => e.kind === "tool_call")).toBe(true);
    expect(logsBody.entries.some((e) => e.kind === "tool_result" && typeof e.durationMs === "number")).toBe(true);
    expect(logsBody.entries.some((e) => e.kind === "response" && typeof e.durationMs === "number")).toBe(true);

    const exportRes = await app.request(`/v1/sessions/${sessionId}/logs/export`, { headers: headers() });
    expect(exportRes.status).toBe(200);
    const exportedText = await exportRes.text();
    expect(exportedText).not.toContain(rawSecret);
    expect(exportedText).toContain("[REDACTED_SECRET]");
    expect(() => JSON.parse(exportedText)).not.toThrow();
  });
});
