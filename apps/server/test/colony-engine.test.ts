import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager } from "../src/session-manager.js";
import {
  createColonyNativeEngine,
  createRouterStreamProvider,
  ColonyLlmError,
  type ColonyLlmProvider,
  type ColonyToolExecutor,
} from "../src/colony-engine/index.js";

function sseResponse(frames: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("Colony Engine Tahap 1 (100% MIT)", () => {
  const tempDirs: string[] = [];

  async function makeSettingsFile(token = "sk-secret-do-not-leak-999"): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "colony-engine-"));
    tempDirs.push(dir);
    const file = join(dir, "settings.json");
    await writeFile(
      file,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: "http://127.0.0.1:20128/v1",
          ANTHROPIC_AUTH_TOKEN: token,
          ANTHROPIC_DEFAULT_SONNET_MODEL: "top-models[1m]",
        },
      }),
      "utf8",
    );
    return file;
  }

  afterEach(async () => {
    for (const d of tempDirs.splice(0)) {
      await rm(d, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("loadConfig membaca COLONY_ENGINE=native dan default tetap claude-sdk selama transisi", () => {
    const def = loadConfig({} as NodeJS.ProcessEnv);
    expect(def.engineMode).toBe("claude-sdk");

    const nativeCfg = loadConfig({ COLONY_ENGINE: "native" } as NodeJS.ProcessEnv);
    expect(nativeCfg.engineMode).toBe("native");
  });

  it("RouterStreamProvider mem-parse Anthropic SSE (thinking_delta, text_delta, tool_use terpecah, usage) dan fallback ke OpenAI SSE pada 404", async () => {
    const secret = "sk-secret-9router-xyz";
    const settingsFile = await makeSettingsFile(secret);

    let capturedAuth = "";
    const provider = createRouterStreamProvider({
      settingsFile,
      fetchImpl: async (_url, init) => {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        capturedAuth = hdrs["authorization"] ?? hdrs["Authorization"] ?? "";
        return sseResponse([
          `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { model: "top-models[1m]", usage: { input_tokens: 120, cache_read_input_tokens: 30 } } })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Cek file dulu." } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Halo " } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Colony!" } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 1 })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "call_1", name: "Read", input: {} } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"file_path":' } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"src/index.ts"}' } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 2 })}\n\n`,
          `event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 45 } })}\n\n`,
          `event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`,
        ]);
      },
    });

    const thinkingChunks: string[] = [];
    const textChunks: string[] = [];
    const res = await provider.streamTurn(
      {
        system: "sys",
        messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
        tools: [],
      },
      {
        onThinkingDelta: (d) => thinkingChunks.push(d),
        onTextDelta: (d) => textChunks.push(d),
      },
      new AbortController().signal,
    );

    expect(capturedAuth).toBe(`Bearer ${secret}`);
    expect(thinkingChunks.join("")).toBe("Cek file dulu.");
    expect(textChunks.join("")).toBe("Halo Colony!");
    expect(res.stopReason).toBe("tool_use");
    expect(res.toolCalls).toEqual([{ id: "call_1", name: "Read", input: { file_path: "src/index.ts" } }]);
    expect(res.usage.input_tokens).toBe(120);
    expect(res.usage.output_tokens).toBe(45);

    // Uji fallback OpenAI SSE ketika /v1/messages mengembalikan 404
    const seenUrls: string[] = [];
    const openAiFallback = createRouterStreamProvider({
      settingsFile,
      fetchImpl: async (url) => {
        seenUrls.push(url);
        if (url.endsWith("/messages")) {
          return new Response("Not Found", { status: 404 });
        }
        return sseResponse([
          `data: ${JSON.stringify({ model: "openai-compat", choices: [{ delta: { reasoning_content: "pikir ", content: "ok " }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ model: "openai-compat", choices: [{ delta: { content: "beres" }, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 12 } })}\n\n`,
          `data: [DONE]\n\n`,
        ]);
      },
    });
    const oaiText: string[] = [];
    const oaiRes = await openAiFallback.streamTurn(
      {
        system: "sys",
        messages: [{ role: "user", content: [{ type: "text", text: "tes" }] }],
        tools: [],
      },
      { onTextDelta: (d) => oaiText.push(d) },
      new AbortController().signal,
    );
    expect(seenUrls.some((u) => u.endsWith("/messages"))).toBe(true);
    expect(seenUrls.some((u) => u.endsWith("/chat/completions"))).toBe(true);
    expect(oaiText.join("")).toBe("ok beres");
    expect(oaiRes.usage.input_tokens).toBe(50);
    expect(oaiRes.usage.output_tokens).toBe(12);
  });

  it("Native Engine: 0ms init, parallel read-only tools, safety/permission gate untuk mutating tool, dan terintegrasi penuh dengan SessionManager", async () => {
    const root = await mkdtemp(join(tmpdir(), "colony-native-loop-"));
    tempDirs.push(root);
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let llmCalls = 0;
    let activeReadCount = 0;
    let maxConcurrentReads = 0;
    const executedWrites: string[] = [];

    const mockProvider: ColonyLlmProvider = {
      async streamTurn(req, callbacks) {
        llmCalls += 1;
        if (llmCalls === 1) {
          callbacks.onThinkingDelta?.("Baca dua file secara paralel.");
          return {
            model: "top-models[1m]",
            stopReason: "tool_use",
            contentBlocks: [
              { type: "thinking", thinking: "Baca dua file secara paralel." },
              { type: "tool_use", id: "tu-r1", name: "Read", input: { file_path: "a.ts" } },
              { type: "tool_use", id: "tu-r2", name: "Read", input: { file_path: "b.ts" } },
            ],
            toolCalls: [
              { id: "tu-r1", name: "Read", input: { file_path: "a.ts" } },
              { id: "tu-r2", name: "Read", input: { file_path: "b.ts" } },
            ],
            usage: { input_tokens: 100, output_tokens: 30 },
          };
        }
        if (llmCalls === 2) {
          // Pastikan tool_result dari kedua Read masuk ke riwayat pesan!
          const lastMsg = req.messages[req.messages.length - 1];
          const toolResults = (lastMsg?.content ?? []).filter((b) => b.type === "tool_result");
          expect(toolResults.length).toBe(2);
          return {
            model: "top-models[1m]",
            stopReason: "tool_use",
            contentBlocks: [
              { type: "tool_use", id: "tu-w1", name: "Write", input: { file_path: "out.ts", content: "ok" } },
            ],
            toolCalls: [
              { id: "tu-w1", name: "Write", input: { file_path: "out.ts", content: "ok" } },
            ],
            usage: { input_tokens: 180, output_tokens: 25 },
          };
        }
        callbacks.onTextDelta?.("Semua beres!");
        return {
          model: "top-models[1m]",
          stopReason: "end_turn",
          contentBlocks: [{ type: "text", text: "Semua beres!" }],
          toolCalls: [],
          usage: { input_tokens: 240, output_tokens: 15 },
        };
      },
    };

    const mockTools: ColonyToolExecutor = {
      definitions: () => [
        { name: "Read", description: "Read file", input_schema: { type: "object", properties: {} }, readOnly: true },
        { name: "Write", description: "Write file", input_schema: { type: "object", properties: {} }, readOnly: false },
      ],
      isReadOnly: (name) => name === "Read",
      async execute(call) {
        if (call.name === "Read") {
          activeReadCount += 1;
          maxConcurrentReads = Math.max(maxConcurrentReads, activeReadCount);
          await new Promise((r) => setTimeout(r, 35));
          activeReadCount -= 1;
          return { content: `isi ${String(call.input["file_path"])}` };
        }
        if (call.name === "Write") {
          executedWrites.push(String(call.input["file_path"]));
          return { content: "written" };
        }
        return { content: "unknown", isError: true };
      },
    };

    const config = loadConfig({
      CLAUDE_GUI_TOKEN: "test-token-native-123456",
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);

    const sessions = new SessionManager({
      config,
      safetyPolicies: new SafetyPolicyStore(join(root, "rules.json")),
      createEngine: (input, hooks) =>
        createColonyNativeEngine(
          {
            cwd: input.cwd,
            ...(input.model !== undefined ? { model: input.model } : {}),
            ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
            ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
          },
          hooks,
          { provider: mockProvider, tools: mockTools },
        ),
    });

    const { sessionId } = await sessions.startSession({
      cwd: project,
      model: "top-models[1m]",
      permissionMode: "manual",
    });

    await sessions.sendMessage(sessionId, "Baca a.ts dan b.ts lalu tulis out.ts");

    // Tunggu sampai permission_requested muncul untuk Write (Read paralel jalan otomatis tanpa prompt)
    await vi.waitFor(
      () => {
        const s = sessions.listSessions().find((x) => x.sessionId === sessionId);
        expect(s?.status).toBe("waiting_approval");
        expect(s?.pendingPermission?.toolName).toBe("Write");
      },
      { timeout: 2000 },
    );

    // Dua Read WAJIB telah dijalankan secara paralel (maxConcurrentReads === 2)!
    expect(maxConcurrentReads).toBe(2);
    expect(executedWrites).toEqual([]);

    // Setujui Write -> loop lanjut dan selesai dengan result sukses + status idle!
    sessions.respondPermission(sessionId, "tu-w1", { behavior: "allow" });

    await vi.waitFor(
      () => {
        const s = sessions.listSessions().find((x) => x.sessionId === sessionId);
        expect(s?.status).toBe("idle");
      },
      { timeout: 2000 },
    );

    expect(executedWrites).toEqual(["out.ts"]);
    const log = sessions.eventLog(sessionId);
    expect(log.some((e) => e.event.type === "system" && e.event.subtype === "init")).toBe(true);
    expect(log.some((e) => e.event.type === "stream_event")).toBe(true);
    expect(log.some((e) => e.event.type === "result" && e.event.is_error === false)).toBe(true);

    const ctx = await sessions.getSessionContextState(sessionId);
    expect(ctx.estimatedTokens).toBeGreaterThanOrEqual(255);
  });

  it("Native Engine: stop() membatalkan stream in-flight seketika dan HTTP 429 memancarkan result is_error dengan api_error_status", async () => {
    const events: unknown[] = [];
    let aborted = false;

    const hangingProvider: ColonyLlmProvider = {
      streamTurn(_req, _cb, signal) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      },
    };

    const onError = vi.fn();
    const eng = createColonyNativeEngine(
      { cwd: "/tmp" },
      {
        onMessage: (m) => events.push(m),
        onError,
        onDone: () => {},
        onPermissionRequest: (_ctx, respond) => respond({ behavior: "allow" }),
      },
      { provider: hangingProvider },
    );
    eng.start();
    eng.pushUserText("tunggu lama");
    await new Promise((r) => setTimeout(r, 15));
    eng.stop();
    await new Promise((r) => setTimeout(r, 15));
    expect(aborted).toBe(true);
    expect(onError).not.toHaveBeenCalled();

    // Error HTTP 429 -> result is_error:true + api_error_status: 429
    const errEvents: Array<Record<string, unknown>> = [];
    const errorProvider: ColonyLlmProvider = {
      async streamTurn() {
        throw new ColonyLlmError("Rate limit exceeded", 429);
      },
    };
    const engErr = createColonyNativeEngine(
      { cwd: "/tmp" },
      {
        onMessage: (m) => errEvents.push(m as Record<string, unknown>),
        onError: () => {},
        onDone: () => {},
        onPermissionRequest: (_ctx, respond) => respond({ behavior: "allow" }),
      },
      { provider: errorProvider },
    );
    engErr.start();
    engErr.pushUserText("kena 429");
    await vi.waitFor(() => {
      expect(errEvents.some((e) => e["type"] === "result" && e["is_error"] === true)).toBe(true);
    });
    const resEv = errEvents.find((e) => e["type"] === "result");
    expect(resEv?.["api_error_status"]).toBe(429);
  });
});
