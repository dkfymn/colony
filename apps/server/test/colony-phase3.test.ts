import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ServerConfig } from "../src/config.js";
import {
  createAgentToolExecutor,
  createBuiltinToolsExecutor,
  createColonyNativeEngine,
  createCompositeToolExecutor,
  createMcpBridge,
  createSkillToolExecutor,
  createSqliteTranscriptStore,
  loadMcpServerConfigs,
  type ColonyLlmProvider,
  type ColonyLlmTurnRequest,
  type ColonyLlmTurnResult,
  type McpConnectedClient,
} from "../src/colony-engine/index.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";
import { SessionStore } from "../src/session-store.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeTestConfig(root: string): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    token: "test-token",
    tokenFile: join(root, "token"),
    allowedRoots: [root],
    allowedOrigins: [],
    settingsFile: join(root, "settings.json"),
    projectsDir: join(root, "empty-projects"),
    sessionDbFile: join(root, "colony.db"),
    webDistDir: join(root, "web-dist"),
    engineMode: "native",
    eventLogCap: 5000,
    liveSdk: false,
  };
}

function waitForIdle(mgr: SessionManager, sessionId: string, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsub();
      reject(new Error(`Timeout menunggu sesi ${sessionId} kembali idle`));
    }, timeoutMs);
    const unsub = mgr.subscribe(sessionId, (env) => {
      if (env.event.type === "result") {
        clearTimeout(timer);
        unsub();
        // Beri 1 tick agar handler async selesai memperbarui status/SQLite.
        setTimeout(resolve, 15);
      }
    });
  });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // abaikan
    }
  }
});

describe("Colony Engine Phase 3 — SQLite Transcript, Native Compaction, MCP & Agent/Skill", () => {
  it("persists transcript in SQLite (no JSONL needed), serves history, and resumes across restarts", async () => {
    const root = makeTempDir("colony-p3-resume-");
    const dbPath = join(root, "colony.db");
    const config = makeTestConfig(root);

    const seenRequests: ColonyLlmTurnRequest[] = [];
    const provider: ColonyLlmProvider = {
      async streamTurn(req): Promise<ColonyLlmTurnResult> {
        seenRequests.push({
          ...req,
          messages: req.messages.map((m) => ({ role: m.role, content: [...m.content] })),
        });
        const turnNo = seenRequests.length;
        const reply = `Balasan turn ${turnNo}`;
        return {
          model: "test-model",
          stopReason: "end_turn",
          contentBlocks: [{ type: "text", text: reply }],
          toolCalls: [],
          usage: { input_tokens: 100 * turnNo, output_tokens: 30 },
        };
      },
    };

    const store1 = new SessionStore(dbPath);
    const transcriptStore1 = createSqliteTranscriptStore(store1);
    const createEngine1: EngineFactory = (input, hooks, meta) =>
      createColonyNativeEngine(
        {
          cwd: input.cwd,
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
          ...(input.resumeSessionId !== undefined ? { resumeSessionId: input.resumeSessionId } : {}),
          ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
        },
        hooks,
        {
          provider,
          tools: createBuiltinToolsExecutor(),
          transcriptStore: transcriptStore1,
          ...(meta?.sessionId ? { transcriptSessionId: meta.sessionId } : {}),
        },
      );

    const mgr1 = new SessionManager({
      config,
      createEngine: createEngine1,
      sessionStore: store1,
      checkpoints: new CheckpointManager({ baseDir: join(root, "checkpoints") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      modelRouter: new ModelRouter(new UsageTracker(), join(root, "router.json")),
    });

    const created = await mgr1.startSession({ cwd: root, permissionMode: "bypassPermissions" });
    const done1 = waitForIdle(mgr1, created.sessionId);
    await mgr1.sendMessage(created.sessionId, "Halo, ingat angka rahasia 4281.");
    await done1;

    // Verifikasi history dibaca langsung dari SQLite (projectsDir kosong!)
    const hist1 = await mgr1.getSessionHistory(created.sessionId);
    expect(hist1.length).toBe(2);
    expect(hist1[0]?.kind).toBe("user");
    expect(hist1[1]?.kind).toBe("assistant");
    expect(JSON.stringify(hist1[0]?.message)).toContain("4281");
    expect(JSON.stringify(hist1[1]?.message)).toContain("Balasan turn 1");

    mgr1.stopAllSessions();
    store1.close();

    // Simulasikan restart server penuh dengan SessionStore baru ke file DB yang sama
    const store2 = new SessionStore(dbPath);
    const transcriptStore2 = createSqliteTranscriptStore(store2);
    const createEngine2: EngineFactory = (input, hooks, meta) =>
      createColonyNativeEngine(
        {
          cwd: input.cwd,
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
          ...(input.resumeSessionId !== undefined ? { resumeSessionId: input.resumeSessionId } : {}),
          ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
        },
        hooks,
        {
          provider,
          tools: createBuiltinToolsExecutor(),
          transcriptStore: transcriptStore2,
          ...(meta?.sessionId ? { transcriptSessionId: meta.sessionId } : {}),
        },
      );

    const mgr2 = new SessionManager({
      config,
      createEngine: createEngine2,
      sessionStore: store2,
      checkpoints: new CheckpointManager({ baseDir: join(root, "checkpoints") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      modelRouter: new ModelRouter(new UsageTracker(), join(root, "router.json")),
    });

    const done2 = waitForIdle(mgr2, created.sessionId);
    await mgr2.sendMessage(created.sessionId, "Apa angka yang kusebut tadi?");
    await done2;

    // Request ke-2 WAJIB membawa 3 pesan: turn 1 user, turn 1 assistant, dan turn 2 user!
    expect(seenRequests.length).toBe(2);
    expect(seenRequests[1]?.messages.length).toBe(3);
    expect(JSON.stringify(seenRequests[1]?.messages[0])).toContain("4281");
    expect(JSON.stringify(seenRequests[1]?.messages[1])).toContain("Balasan turn 1");
    expect(JSON.stringify(seenRequests[1]?.messages[2])).toContain("Apa angka");

    // Pastikan deleteSession ikut menghapus session_messages di SQLite
    mgr2.deleteSession(created.sessionId);
    expect(store2.listMessages(created.sessionId)).toEqual([]);

    mgr2.stopAllSessions();
    store2.close();
  });

  it("performs OpenCode-style native compaction in-place without engine restart while keeping full UI history", async () => {
    const root = makeTempDir("colony-p3-compact-");
    const dbPath = join(root, "colony.db");
    const config = makeTestConfig(root);

    let engineSpawnCount = 0;
    const seenRequests: ColonyLlmTurnRequest[] = [];
    const provider: ColonyLlmProvider = {
      async streamTurn(req): Promise<ColonyLlmTurnResult> {
        seenRequests.push({
          ...req,
          messages: req.messages.map((m) => ({ role: m.role, content: [...m.content] })),
        });
        const idx = seenRequests.length;
        return {
          model: "test-model",
          stopReason: "end_turn",
          contentBlocks: [{ type: "text", text: `Jawaban-${idx}` }],
          toolCalls: [],
          usage: { input_tokens: 400 * idx, output_tokens: 50 },
        };
      },
    };

    const store = new SessionStore(dbPath);
    const transcriptStore = createSqliteTranscriptStore(store);
    const modelRouter = new ModelRouter(new UsageTracker(), join(root, "router.json"));
    await modelRouter.updateConfig({ compactKeepLastTurns: 1 });

    const createEngine: EngineFactory = (input, hooks, meta) => {
      engineSpawnCount += 1;
      return createColonyNativeEngine(
        {
          cwd: input.cwd,
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
          ...(input.resumeSessionId !== undefined ? { resumeSessionId: input.resumeSessionId } : {}),
          ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
        },
        hooks,
        {
          provider,
          tools: createBuiltinToolsExecutor(),
          transcriptStore,
          ...(meta?.sessionId ? { transcriptSessionId: meta.sessionId } : {}),
        },
      );
    };

    const mgr = new SessionManager({
      config,
      createEngine,
      sessionStore: store,
      modelRouter,
      checkpoints: new CheckpointManager({ baseDir: join(root, "checkpoints") }),
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      compactionSummarizer: async () =>
        "## Objective\n- Uji native compaction\n\n## Key Findings\n- Turn 1 & 2 sudah diringkas rapi.",
    });

    const created = await mgr.startSession({ cwd: root, permissionMode: "bypassPermissions" });
    expect(engineSpawnCount).toBe(1);

    for (const msg of ["Prompt pertama (lama)", "Prompt kedua (lama)", "Prompt ketiga (terbaru)"]) {
      const done = waitForIdle(mgr, created.sessionId);
      await mgr.sendMessage(created.sessionId, msg);
      await done;
    }

    const compactRes = await mgr.compactSession(created.sessionId);
    expect(compactRes.ok).toBe(true);
    expect(compactRes.method).toBe("llm");
    expect(compactRes.summary).toContain("Turn 1 & 2 sudah diringkas rapi");
    // In-place compaction: engine TIDAK di-respawn!
    expect(engineSpawnCount).toBe(1);

    // Riwayat UI tetap menampilkan seluruh 6 pesan (3 turn utuh, nol bubble hilang)
    const fullHistory = await mgr.getSessionHistory(created.sessionId);
    expect(fullHistory.length).toBe(6);

    // Turn ke-4 hanya mengirim summary di system prompt + 1 turn terakhir (Prompt ketiga) + Prompt keempat
    const done4 = waitForIdle(mgr, created.sessionId);
    await mgr.sendMessage(created.sessionId, "Prompt keempat setelah compact");
    await done4;

    const req4 = seenRequests[3]!;
    expect(req4.system).toContain("COMPACTED SESSION CONTEXT");
    expect(req4.system).toContain("Turn 1 & 2 sudah diringkas rapi");
    // Hanya 3 pesan aktif: user(turn 3), assistant(turn 3), user(turn 4)
    expect(req4.messages.length).toBe(3);
    expect(JSON.stringify(req4.messages)).not.toContain("Prompt pertama");
    expect(JSON.stringify(req4.messages)).not.toContain("Prompt kedua");
    expect(JSON.stringify(req4.messages[0])).toContain("Prompt ketiga");
    expect(JSON.stringify(req4.messages[2])).toContain("Prompt keempat");

    mgr.stopAllSessions();
    store.close();
  });

  it("loads merged MCP configs, isolates failing servers, exposes mcp__ tools + resources, and redacts/truncates outputs", async () => {
    const root = makeTempDir("colony-p3-mcp-");
    const settingsFile = join(root, "settings.json");
    const claudeJsonFile = join(root, "claude.json");
    const projectMcpFile = join(root, ".mcp.json");
    const toolOutDir = join(root, "tool-output");

    writeFileSync(
      settingsFile,
      JSON.stringify({
        mcpServers: {
          docs: { command: "npx", args: ["-y", "fake-docs"] },
          disabledOne: { command: "npx", args: ["-y", "old"] },
        },
      }),
    );
    writeFileSync(
      claudeJsonFile,
      JSON.stringify({
        mcpServers: {
          globalOnly: { url: "https://example.invalid/mcp" },
        },
      }),
    );
    writeFileSync(
      projectMcpFile,
      JSON.stringify({
        mcpServers: {
          docs: { command: "node", args: ["local-docs.js"] },
          disabledOne: { disabled: true },
        },
      }),
    );

    const loaded = await loadMcpServerConfigs({
      cwd: root,
      settingsFile,
      claudeJsonFile,
    });
    expect(loaded.map((s) => s.name).sort()).toEqual(["docs", "globalOnly"]);
    expect(loaded.find((s) => s.name === "docs")?.command).toBe("node");

    let closedCount = 0;
    const bridge = createMcpBridge({
      cwd: root,
      toolOutputDir: toolOutDir,
      servers: [
        { name: "figma-dev", scope: "test", command: "fake" },
        { name: "offline-srv", scope: "test", command: "broken" },
      ],
      connectClient: async (srv): Promise<McpConnectedClient> => {
        if (srv.name === "offline-srv") {
          throw new Error("ECONNREFUSED sk-proj-SecretLeak1234567890ABCDEF");
        }
        return {
          async listTools() {
            return {
              tools: [
                {
                  name: "get-nodes",
                  description: "Ambil node Figma",
                  inputSchema: {
                    type: "object",
                    properties: { fileKey: { type: "string" } },
                    required: ["fileKey"],
                  },
                  annotations: { readOnlyHint: true },
                },
                {
                  name: "create_frame",
                  description: "Buat frame baru",
                  inputSchema: { type: "object", properties: { name: { type: "string" } } },
                },
              ],
            };
          },
          async callTool(params) {
            if (params.name === "get-nodes") {
              const big = Array.from(
                { length: 220 },
                (_, i) => `node-${i + 1} key=sk-proj-FakeSecretKey1234567890ABCDEF`,
              ).join("\n");
              return { content: [{ type: "text", text: big }] };
            }
            return { content: [{ type: "text", text: `created:${String(params.arguments?.["name"] ?? "")}` }] };
          },
          async listResources() {
            return {
              resources: [{ uri: "figma://file/abc", name: "Colony Design" }],
            };
          },
          async readResource(params) {
            return { contents: [{ text: `Resource body for ${params.uri}` }] };
          },
          async close() {
            closedCount += 1;
          },
        };
      },
    });

    await bridge.prepare?.();

    expect(bridge.connectedServers()).toEqual(["figma-dev"]);
    expect(bridge.failedServers().length).toBe(1);
    expect(bridge.failedServers()[0]?.name).toBe("offline-srv");
    // Error message sudah ter-redact
    expect(bridge.failedServers()[0]?.error).not.toContain("SecretLeak1234567890ABCDEF");

    const defNames = bridge.definitions().map((d) => d.name);
    expect(defNames).toContain("mcp__figma-dev__get-nodes");
    expect(defNames).toContain("mcp__figma-dev__create_frame");
    expect(defNames).toContain("ListMcpResourcesTool");
    expect(defNames).toContain("ReadMcpResourceTool");

    expect(bridge.isReadOnly("mcp__figma-dev__get-nodes")).toBe(true);
    expect(bridge.isReadOnly("mcp__figma-dev__create_frame")).toBe(false);
    expect(bridge.isReadOnly("ListMcpResourcesTool")).toBe(true);

    const ctx = { cwd: root, sessionId: "s1", signal: new AbortController().signal };
    const getRes = await bridge.execute(
      { id: "c1", name: "mcp__figma-dev__get-nodes", input: { fileKey: "abc" } },
      ctx,
    );
    expect(getRes.isError).toBeUndefined();
    expect(getRes.content).toContain("lines omitted; full output saved to");
    expect(getRes.content).toContain(toolOutDir);
    expect(getRes.content).not.toContain("FakeSecretKey1234567890ABCDEF");

    const listRes = await bridge.execute(
      { id: "c2", name: "ListMcpResourcesTool", input: {} },
      ctx,
    );
    expect(listRes.content).toContain("figma://file/abc");

    const readRes = await bridge.execute(
      { id: "c3", name: "ReadMcpResourceTool", input: { server: "figma-dev", uri: "figma://file/abc" } },
      ctx,
    );
    expect(readRes.content).toContain("Resource body for figma://file/abc");

    await bridge.dispose?.();
    expect(closedCount).toBe(1);
  });

  it("wires Skill and Agent tool bridges inside createCompositeToolExecutor", async () => {
    const root = makeTempDir("colony-p3-bridges-");
    const skillDir = join(root, "skills");
    mkdirSync(join(skillDir, "clean-arch"), { recursive: true });
    writeFileSync(
      join(skillDir, "clean-arch", "SKILL.md"),
      "# Clean Architecture\nGunakan pemisahan lapisan domain.\nToken contoh: sk-proj-SecretSkill1234567890ABCDEF",
    );

    const agentCalls: Array<{ agent: string; task: string }> = [];
    const composite = createCompositeToolExecutor([
      createBuiltinToolsExecutor(),
      createSkillToolExecutor({ skillDirs: [skillDir] }),
      createAgentToolExecutor({
        runAgent: async (input) => {
          agentCalls.push({ agent: input.agent, task: input.task });
          return {
            id: "sub-1",
            agent: input.agent,
            task: input.task,
            ok: true,
            summary: "Ringkasan padat dari explorer subagent.",
            turnsUsed: 2,
            depth: 1,
            durationMs: 45,
            blockedTools: [],
            transcriptLogId: "log-1",
            transcriptChars: 120,
          };
        },
      }),
    ]);

    const defs = composite.definitions().map((d) => d.name);
    expect(defs).toContain("Read");
    expect(defs).toContain("Skill");
    expect(defs).toContain("Agent");
    expect(composite.isReadOnly("Skill")).toBe(true);
    expect(composite.isReadOnly("Agent")).toBe(false);

    const ctx = { cwd: root, sessionId: "s1", signal: new AbortController().signal };

    // List skills
    const listSkills = await composite.execute({ id: "s1", name: "Skill", input: {} }, ctx);
    expect(listSkills.content).toContain("clean-arch");

    // Load specific skill & verify secret redaction
    const loadedSkill = await composite.execute(
      { id: "s2", name: "Skill", input: { skill: "clean-arch" } },
      ctx,
    );
    expect(loadedSkill.isError).toBeUndefined();
    expect(loadedSkill.content).toContain("Clean Architecture");
    expect(loadedSkill.content).not.toContain("SecretSkill1234567890ABCDEF");

    // Delegate via Agent tool (supporting subagent_type/prompt alias too)
    const agentRes = await composite.execute(
      {
        id: "a1",
        name: "Agent",
        input: { subagent_type: "explorer", prompt: "Cari semua file router" },
      },
      ctx,
    );
    expect(agentRes.isError).toBeUndefined();
    expect(agentRes.content).toContain("Ringkasan padat dari explorer subagent");
    expect(agentCalls).toEqual([{ agent: "explorer", task: "Cari semua file router" }]);
  });
});
