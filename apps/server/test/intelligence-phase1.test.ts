import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listAgentDefinitions } from "../src/agent-manager.js";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { QualityManager } from "../src/quality-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";

const TOKEN = "intel-phase1-test-token-0123456789abcdef";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

describe("Intelligence Phase 1 (Subagents & Unified Slash Command System)", () => {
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
    return { app, sessions, config, modelRouter };
  }

  it("Subagents: 5000-line output does not pollute parent context; summary returned & full transcript stored in Logs", async () => {
    const root = await makeTempDir("intel-sub-5k-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let engineCount = 0;
    const { app } = makeEnv(root, (_input, hooks) => {
      engineCount += 1;
      const isSub = engineCount > 1;
      return {
        start() {},
        pushUserText() {
          if (!isSub) return;
          const bigOutput = Array.from(
            { length: 5000 },
            (_, i) => `Line ${i + 1}: verbose codebase trace detail item_${i + 1}`,
          ).join("\n");
          setTimeout(() => {
            hooks.onMessage({
              type: "assistant",
              message: {
                id: "sub-m1",
                type: "message",
                role: "assistant",
                model: "fast-model",
                content: [{ type: "text", text: bigOutput }],
              },
            });
            hooks.onMessage({
              type: "result",
              subtype: "success",
              is_error: false,
              result: "done",
            });
          }, 15);
        },
        stop() {},
      };
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    const ctxBefore = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { estimatedTokens: number };

    const spawnRes = await app.request(`/v1/sessions/${sessionId}/agents/spawn`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        agent: "explorer",
        task: "Pindai semua modul proyek",
        maxSummaryTokens: 300,
      }),
    });
    expect(spawnRes.status).toBe(200);
    const body = (await spawnRes.json()) as {
      ok: boolean;
      summary: string;
      transcriptLogId?: string;
      transcriptChars: number;
    };
    expect(body.ok).toBe(true);
    expect(body.transcriptChars).toBeGreaterThan(150_000);
    expect(body.summary.length).toBeLessThan(1800);
    expect(body.transcriptLogId).toBeTruthy();

    const ctxAfter = (await (
      await app.request(`/v1/sessions/${sessionId}/context`, { headers: headers() })
    ).json()) as { estimatedTokens: number };
    const addedTokens = ctxAfter.estimatedTokens - ctxBefore.estimatedTokens;
    // Output 5000 baris (~50k token) TIDAK boleh masuk ke parent — hanya ringkasan (< 600 token)!
    expect(addedTokens).toBeLessThan(600);

    // Transkrip penuh tersimpan di Transparent Logs
    const logsBody = (await (
      await app.request(`/v1/sessions/${sessionId}/logs`, { headers: headers() })
    ).json()) as {
      entries: Array<{ id: string; kind: string; payload: { fullTranscript?: string } }>;
    };
    const subLog = logsBody.entries.find((e) => e.id === body.transcriptLogId);
    expect(subLog?.kind).toBe("subagent");
    expect(subLog?.payload.fullTranscript).toContain("Line 5000:");
  });

  it("Subagents: project .agent/agents/*.md overrides global, tools=[read] blocks Write and reports it, max_turns enforced", async () => {
    const root = await makeTempDir("intel-sub-allow-");
    const project = join(root, "proj");
    const globalAgents = join(root, "global-agents");
    await mkdir(join(project, ".agent", "agents"), { recursive: true });
    await mkdir(globalAgents, { recursive: true });

    await writeFile(
      join(globalAgents, "strict-reader.md"),
      "---\nname: strict-reader\ndescription: Global reader\ntools: [read, write]\nmodel: fast\nmax_turns: 10\n---\nGlobal prompt.\n",
      "utf8",
    );
    await writeFile(
      join(project, ".agent", "agents", "strict-reader.md"),
      "---\nname: strict-reader\ndescription: Project strict reader\ntools: [read]\nmodel: fast\nmax_turns: 2\n---\nOnly read files.\n",
      "utf8",
    );

    let subCount = 0;
    let writeDecision = "";
    let readDecision = "";
    const { app, config } = makeEnv(root, (_input, hooks) => {
      subCount += 1;
      const isSub = subCount > 1;
      return {
        start() {},
        pushUserText() {
          if (!isSub) return;
          void (async () => {
            const w = await hooks.preToolUseGuard!("Write", { file_path: "evil.ts", content: "x" });
            writeDecision = w.decision;
            const r = await hooks.preToolUseGuard!("Read", { file_path: "ok.ts" });
            readDecision = r.decision;
            // Simulasikan 2 turn (mencapai max_turns: 2 => otomatis berhenti!)
            hooks.onMessage({
              type: "assistant",
              message: { id: "t1", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: "Turn 1" }] },
            });
            hooks.onMessage({
              type: "assistant",
              message: { id: "t2", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: "Turn 2 final" }] },
            });
          })();
        },
        stop() {},
      };
    });

    // Pastikan project override global + 5 built-in tersedia
    const defs = await listAgentDefinitions(project, config, { globalDirs: [globalAgents] });
    const names = defs.agents.map((a) => a.name);
    for (const builtin of ["explorer", "planner", "coder", "reviewer", "tester"]) {
      expect(names).toContain(builtin);
    }
    const strict = defs.agents.find((a) => a.name === "strict-reader");
    expect(strict?.source).toBe("project");
    expect(strict?.tools).toEqual(["read"]);
    expect(strict?.maxTurns).toBe(2);

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    const res = await app.request(`/v1/sessions/${sessionId}/agents/spawn`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ agent: "strict-reader", task: "Coba baca dan tulis" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      turnsUsed: number;
      blockedTools: Array<{ toolName: string; reason: string }>;
    };
    expect(writeDecision).toBe("deny");
    expect(readDecision).toBe("passthrough");
    expect(body.turnsUsed).toBe(2);
    expect(body.blockedTools.some((b) => b.toolName === "Write")).toBe(true);
  });

  it("Subagents: enforces max nesting depth (default maxDepth = 2)", async () => {
    const root = await makeTempDir("intel-sub-depth-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let calls = 0;
    const { app } = makeEnv(root, (_input, hooks) => {
      calls += 1;
      const isSub = calls > 1;
      return {
        start() {},
        pushUserText() {
          if (!isSub) return;
          setTimeout(() => {
            hooks.onMessage({ type: "result", subtype: "success", is_error: false, result: "ok" });
          }, 5);
        },
        stop() {},
      };
    });

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    // depth 1 masih boleh (maxDepth = 2)
    const okRes = await app.request(`/v1/sessions/${sessionId}/agents/spawn`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ agent: "explorer", task: "Nested level 1", depth: 1 }),
    });
    expect(okRes.status).toBe(200);

    // depth 2 WAJIB ditolak!
    const blockedRes = await app.request(`/v1/sessions/${sessionId}/agents/spawn`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ agent: "explorer", task: "Nested level 2", depth: 2 }),
    });
    expect(blockedRes.status).toBe(400);
  });

  it("Slash Commands: .agent/commands/review.md appears without restart, supports frontmatter & @file, /swarm no args shows usage, unknown suggests closest", async () => {
    const root = await makeTempDir("intel-slash-");
    const project = join(root, "proj");
    await mkdir(join(project, "src"), { recursive: true });
    await writeFile(join(project, "src", "auth.ts"), "export const authVersion = 2;\n", "utf8");

    const { app, modelRouter } = makeEnv(root, () => ({
      start() {},
      pushUserText() {},
      stop() {},
    }));
    await modelRouter.updateConfig({ strongModelId: "combo/strong-model" });

    // 1. Sebelum file dibuat: 15 built-in ada, /review belum ada
    const beforeRes = await app.request(
      `/v1/workspace/slash-commands?cwd=${encodeURIComponent(project)}`,
      { headers: headers() },
    );
    expect(beforeRes.status).toBe(200);
    const before = (await beforeRes.json()) as {
      commands: Array<{ name: string; trigger: string; source: string }>;
    };
    for (const bi of [
      "swarm",
      "agents",
      "skills",
      "plan",
      "worktree",
      "compact",
      "rewind",
      "undo",
      "memory",
      "learn",
      "model",
      "usage",
      "init",
      "help",
      "clear",
      "stop",
    ]) {
      expect(before.commands.some((c) => c.name === bi && c.source === "built-in")).toBe(true);
    }
    expect(before.commands.some((c) => c.name === "review")).toBe(false);

    // 2. Buat .agent/commands/review.md TANPA restart server => langsung muncul!
    await mkdir(join(project, ".agent", "commands"), { recursive: true });
    await writeFile(
      join(project, ".agent", "commands", "review.md"),
      [
        "---",
        "description: Audit keamanan perubahan",
        "argument-hint: [issue-number]",
        "allowed-tools: [read, grep]",
        "model: strong",
        "---",
        "Periksa isu $ARGUMENTS pada @src/auth.ts dengan teliti.",
      ].join("\n"),
      "utf8",
    );

    const afterRes = await app.request(
      `/v1/workspace/slash-commands?cwd=${encodeURIComponent(project)}`,
      { headers: headers() },
    );
    const after = (await afterRes.json()) as {
      commands: Array<{
        name: string;
        source: string;
        argumentHint?: string;
        allowedTools?: string[];
        model?: string;
      }>;
    };
    const reviewCmd = after.commands.find((c) => c.name === "review");
    expect(reviewCmd?.source).toBe("project");
    expect(reviewCmd?.argumentHint).toBe("[issue-number]");
    expect(reviewCmd?.allowedTools).toEqual(["read", "grep"]);
    expect(reviewCmd?.model).toBe("strong");

    // 3. Resolve /review #42 => expands $ARGUMENTS, inlines @src/auth.ts, resolves model: strong
    const resolvedReview = (await (
      await app.request("/v1/workspace/slash-commands/resolve", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, rawInput: "/review #42" }),
      })
    ).json()) as {
      status: string;
      prompt?: string;
      allowedTools?: string[];
      model?: string;
    };
    expect(resolvedReview.status).toBe("prompt");
    expect(resolvedReview.prompt).toContain("Periksa isu #42");
    expect(resolvedReview.prompt).toContain("authVersion = 2");
    expect(resolvedReview.allowedTools).toEqual(["read", "grep"]);
    expect(resolvedReview.model).toBe("combo/strong-model");

    // 4. /swarm tanpa argumen => status "usage" (BUKAN error!)
    const swarmRes = await app.request("/v1/workspace/slash-commands/resolve", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project, rawInput: "/swarm" }),
    });
    expect(swarmRes.status).toBe(200);
    const swarmBody = (await swarmRes.json()) as { status: string; usage?: string };
    expect(swarmBody.status).toBe("usage");
    expect(swarmBody.usage).toContain("/swarm <tujuan>");

    // 5. Unknown command => saran terdekat, tidak pernah dikirim sebagai teks polos
    const unknownBody = (await (
      await app.request("/v1/workspace/slash-commands/resolve", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project, rawInput: "/compct" }),
      })
    ).json()) as { status: string; suggestions?: string[] };
    expect(unknownBody.status).toBe("unknown");
    expect(unknownBody.suggestions).toContain("/compact");
  });
});
