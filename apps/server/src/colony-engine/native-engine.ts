import { randomUUID } from "node:crypto";
import type { ImageAttachment, PermissionDecision, SessionPermissionMode } from "@claude-gui/shared";
import type {
  EnginePermissionContext,
  PermissionResponder,
  SdkEngine,
  SdkEngineOptions,
} from "../sdk-engine.js";
import type { SafetyEvaluation } from "../safety-policy.js";
import { validateAndRepairToolCall } from "../tool-reliability.js";
import { buildColonySystemPrompt } from "./system-prompt.js";
import {
  trimMessagesToLastUserTurns,
  type ColonyTranscriptStore,
} from "./transcript-store.js";
import {
  ColonyLlmError,
  type ColonyContentBlock,
  type ColonyLlmProvider,
  type ColonyMessage,
  type ColonyToolCall,
  type ColonyToolExecutor,
  type ColonyUsage,
} from "./types.js";

export interface ColonyNativeEngineHooks {
  onMessage(message: unknown): void;
  onError(error: unknown): void;
  onDone(): void;
  onPermissionRequest(ctx: EnginePermissionContext, respond: PermissionResponder): void;
  preToolUseGuard?(
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<SafetyEvaluation>;
}

export interface ColonyNativeEngineDeps {
  provider: ColonyLlmProvider;
  tools?: ColonyToolExecutor;
  transcriptStore?: ColonyTranscriptStore;
  /** ID sesi publik Colony untuk persistensi transkrip SQLite lintas restart. */
  transcriptSessionId?: string;
  maxSteps?: number;
}

const EMPTY_TOOL_EXECUTOR: ColonyToolExecutor = {
  definitions: () => [],
  isReadOnly: () => false,
  async execute(call) {
    return {
      content: `Tool "${call.name}" belum tersedia pada konfigurasi engine saat ini.`,
      isError: true,
    };
  },
};

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

const FILE_EDIT_TOOLS = new Set([
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "TodoWrite",
]);

/**
 * Evaluasi apakah tool call memerlukan persetujuan eksplisit user:
 *  - Request Review (`manual` / `default`): minta izin untuk edit file maupun Bash/mutating tools.
 *  - Auto (`acceptEdits` / `auto`): otomatis izinkan edit file di workspace; Bash & tool mutasi lain tetap minta izin.
 *  - Turbo (`bypassPermissions` / `dontAsk`): otomatis izinkan edit file & Bash/mutating tools
 *    (tetap tunduk pada hard-deny secret/sandbox & forceAsk pola destruktif).
 */
export function shouldPromptUserForTool(
  permissionMode: SessionPermissionMode | undefined,
  toolName: string,
  isReadOnly: boolean,
  guardVerdict?: SafetyEvaluation,
): boolean {
  if (guardVerdict?.forceAsk) return true;
  if (guardVerdict?.decision === "ask") return true;
  if (guardVerdict?.decision === "allow") return false;
  if (isReadOnly) return false;
  switch (permissionMode) {
    case "bypassPermissions":
    case "dontAsk":
      return false;
    case "acceptEdits":
    case "auto":
      return !FILE_EDIT_TOOLS.has(toolName);
    case "manual":
    case "default":
    case "plan":
    default:
      return true;
  }
}

export function createColonyNativeEngine(
  options: SdkEngineOptions,
  hooks: ColonyNativeEngineHooks,
  deps: ColonyNativeEngineDeps,
): SdkEngine {
  const sessionId =
    options.resumeSessionId?.trim() || deps.transcriptSessionId?.trim() || randomUUID();
  const transcriptKey = deps.transcriptSessionId?.trim() || sessionId;
  const tools = deps.tools ?? EMPTY_TOOL_EXECUTOR;
  const maxSteps = Math.max(1, Math.min(80, Math.round(deps.maxSteps ?? 40)));
  let extraSystemPrompt = options.systemPrompt;
  const currentSystemPrompt = () =>
    buildColonySystemPrompt({
      cwd: options.cwd,
      ...(extraSystemPrompt !== undefined ? { extraSystemPrompt } : {}),
    });

  const messages: ColonyMessage[] = [];
  if (deps.transcriptStore !== undefined) {
    if (options.forkSession && options.resumeSessionId?.trim()) {
      const sourceId = options.resumeSessionId.trim();
      const loaded = deps.transcriptStore.loadActiveMessages(sourceId);
      for (const m of loaded) {
        messages.push(m);
        if (transcriptKey !== sourceId) {
          deps.transcriptStore.appendMessage(transcriptKey, m);
        }
      }
    } else {
      let loaded = deps.transcriptStore.loadActiveMessages(transcriptKey);
      if (loaded.length === 0 && options.resumeSessionId?.trim() && options.resumeSessionId.trim() !== transcriptKey) {
        loaded = deps.transcriptStore.loadActiveMessages(options.resumeSessionId.trim());
      }
      messages.push(...loaded);
    }
  }

  let toolsPreparePromise: Promise<void> | null = null;
  const ensureToolsPrepared = async (): Promise<void> => {
    if (!tools.prepare) return;
    toolsPreparePromise ??= tools.prepare().catch(() => undefined);
    await toolsPreparePromise;
  };
  const pendingTurns: Array<{ text: string; images?: ImageAttachment[] }> = [];
  let started = false;
  let stopped = false;
  let runningTurn = false;
  let currentTurnAbort: AbortController | null = null;
  let doneNotified = false;

  const notifyDoneOnce = () => {
    if (doneNotified) return;
    doneNotified = true;
    hooks.onDone();
  };

  const requestPermission = (
    call: ColonyToolCall,
    signal: AbortSignal,
    verdict?: SafetyEvaluation,
  ): Promise<PermissionDecision> => {
    return new Promise<PermissionDecision>((resolveDecision) => {
      let settled = false;
      const finish = (decision: PermissionDecision) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolveDecision(decision);
      };
      const onAbort = () => {
        finish({ behavior: "deny", message: "Dibatalkan oleh user." });
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      const ctx: EnginePermissionContext = {
        toolName: call.name,
        input: call.input,
        toolUseID: call.id,
        ...(verdict?.reason !== undefined ? { decisionReason: verdict.reason } : {}),
        ...(verdict?.suppressAlwaysAllow !== undefined
          ? { suppressAlwaysAllowRule: verdict.suppressAlwaysAllow }
          : {}),
        signal,
      };
      hooks.onPermissionRequest(ctx, (decision) => finish(decision));
    });
  };

  const evaluateAndPrepareCall = async (
    rawCall: ColonyToolCall,
    signal: AbortSignal,
  ): Promise<
    | { ok: true; call: ColonyToolCall; readOnly: boolean }
    | { ok: false; toolUseId: string; errorText: string }
  > => {
    const repaired = validateAndRepairToolCall(rawCall.name, rawCall.input);
    if (!repaired.ok) {
      return {
        ok: false,
        toolUseId: rawCall.id,
        errorText:
          repaired.error ??
          repaired.repairHint ??
          `Argumen tool ${rawCall.name} tidak valid.`,
      };
    }
    const call: ColonyToolCall = {
      id: rawCall.id,
      name: rawCall.name,
      input: repaired.input,
    };

    let verdict: SafetyEvaluation | undefined;
    if (hooks.preToolUseGuard !== undefined) {
      verdict = await hooks.preToolUseGuard(call.name, call.input);
      if (verdict.decision === "deny") {
        return {
          ok: false,
          toolUseId: call.id,
          errorText: verdict.reason ?? `Tool ${call.name} diblokir oleh kebijakan keamanan.`,
        };
      }
    }

    const readOnly = tools.isReadOnly(call.name);
    const needsUserApproval = shouldPromptUserForTool(
      options.permissionMode,
      call.name,
      readOnly,
      verdict,
    );
    if (needsUserApproval) {
      const decision = await requestPermission(call, signal, verdict);
      if (decision.behavior !== "allow") {
        return {
          ok: false,
          toolUseId: call.id,
          errorText: decision.message || "Ditolak oleh pengguna.",
        };
      }
      if (decision.updatedInput && typeof decision.updatedInput === "object") {
        call.input = decision.updatedInput as Record<string, unknown>;
      }
    }

    return { ok: true, call, readOnly };
  };

  const executeToolCalls = async (
    calls: ColonyToolCall[],
    signal: AbortSignal,
  ): Promise<Array<Extract<ColonyContentBlock, { type: "tool_result" }>>> => {
    const resultsById = new Map<string, Extract<ColonyContentBlock, { type: "tool_result" }>>();
    const approvedQueue: Array<{ call: ColonyToolCall; readOnly: boolean }> = [];

    for (const rawCall of calls) {
      if (signal.aborted) break;
      const prep = await evaluateAndPrepareCall(rawCall, signal);
      if (!prep.ok) {
        resultsById.set(prep.toolUseId, {
          type: "tool_result",
          tool_use_id: prep.toolUseId,
          content: prep.errorText,
          is_error: true,
        });
      } else {
        approvedQueue.push({ call: prep.call, readOnly: prep.readOnly });
      }
    }

    // Eksekusi batch read-only yang berurutan secara PARALEL (kecepatan OpenCode),
    // sedangkan tool mutating/shell dijalankan SEKUENSIAL (keamanan Claude Code).
    let i = 0;
    while (i < approvedQueue.length && !signal.aborted) {
      if (approvedQueue[i]!.readOnly) {
        const readBatch: ColonyToolCall[] = [];
        while (i < approvedQueue.length && approvedQueue[i]!.readOnly) {
          readBatch.push(approvedQueue[i]!.call);
          i += 1;
        }
        const batchOut = await Promise.all(
          readBatch.map(async (call) => {
            try {
              const res = await tools.execute(call, { cwd: options.cwd, sessionId, signal });
              return {
                type: "tool_result" as const,
                tool_use_id: call.id,
                content: res.content,
                ...(res.isError ? { is_error: true } : {}),
              };
            } catch (err) {
              return {
                type: "tool_result" as const,
                tool_use_id: call.id,
                content: err instanceof Error ? err.message : String(err),
                is_error: true,
              };
            }
          }),
        );
        for (const tr of batchOut) {
          resultsById.set(tr.tool_use_id, tr);
        }
      } else {
        const call = approvedQueue[i]!.call;
        i += 1;
        try {
          const res = await tools.execute(call, { cwd: options.cwd, sessionId, signal });
          resultsById.set(call.id, {
            type: "tool_result",
            tool_use_id: call.id,
            content: res.content,
            ...(res.isError ? { is_error: true } : {}),
          });
        } catch (err) {
          resultsById.set(call.id, {
            type: "tool_result",
            tool_use_id: call.id,
            content: err instanceof Error ? err.message : String(err),
            is_error: true,
          });
        }
      }
    }

    // Kembalikan dalam urutan persis pemanggilan tool oleh model.
    return calls
      .map((c) => resultsById.get(c.id))
      .filter((tr): tr is Extract<ColonyContentBlock, { type: "tool_result" }> => tr !== undefined);
  };

  const runSingleTurn = async (text: string, images?: ImageAttachment[]): Promise<void> => {
    const turnStartedAt = Date.now();
    const controller = new AbortController();
    currentTurnAbort = controller;

    const userBlocks: ColonyContentBlock[] = [];
    if (images && images.length > 0) {
      for (const img of images) {
        userBlocks.push({
          type: "image",
          source: { type: "base64", media_type: img.mediaType, data: img.dataBase64 },
        });
      }
    }
    userBlocks.push({ type: "text", text });
    const userMsg: ColonyMessage = { role: "user", content: userBlocks };
    messages.push(userMsg);
    deps.transcriptStore?.appendMessage(transcriptKey, userMsg);

    const totalUsage: ColonyUsage = { input_tokens: 0, output_tokens: 0 };
    let stepsExecuted = 0;
    let lastModel = options.model ?? "default";
    let lastStopReason = "end_turn";
    let finalAssistantText = "";

    try {
      await ensureToolsPrepared();
      if (stopped || controller.signal.aborted) return;

      while (stepsExecuted < maxSteps && !controller.signal.aborted && !stopped) {
        stepsExecuted += 1;
        let streamIdx = 0;

        const turnRes = await deps.provider.streamTurn(
          {
            ...(options.model !== undefined ? { model: options.model } : {}),
            system: currentSystemPrompt(),
            messages,
            tools: tools.definitions(),
            ...(options.effort !== undefined ? { effort: options.effort } : {}),
          },
          {
            onThinkingDelta: (delta) => {
              if (stopped || controller.signal.aborted) return;
              hooks.onMessage({
                type: "stream_event",
                event: {
                  type: "content_block_delta",
                  index: streamIdx,
                  delta: { type: "thinking_delta", thinking: delta },
                },
              });
            },
            onTextDelta: (delta) => {
              if (stopped || controller.signal.aborted) return;
              hooks.onMessage({
                type: "stream_event",
                event: {
                  type: "content_block_delta",
                  index: streamIdx + 1,
                  delta: { type: "text_delta", text: delta },
                },
              });
            },
          },
          controller.signal,
        );

        if (stopped || controller.signal.aborted) return;

        lastModel = turnRes.model || lastModel;
        lastStopReason = turnRes.stopReason;
        totalUsage.input_tokens = Math.max(totalUsage.input_tokens, turnRes.usage.input_tokens);
        totalUsage.output_tokens += turnRes.usage.output_tokens;
        if (turnRes.usage.cache_creation_input_tokens !== undefined) {
          totalUsage.cache_creation_input_tokens = turnRes.usage.cache_creation_input_tokens;
        }
        if (turnRes.usage.cache_read_input_tokens !== undefined) {
          totalUsage.cache_read_input_tokens = turnRes.usage.cache_read_input_tokens;
        }

        const assistantText = turnRes.contentBlocks
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map((b) => b.text)
          .join("");
        if (assistantText) finalAssistantText = assistantText;

        const assistantMsgId = `msg_${randomUUID().slice(0, 12)}`;
        const assistantMsg: ColonyMessage = { role: "assistant", content: turnRes.contentBlocks };
        messages.push(assistantMsg);
        deps.transcriptStore?.appendMessage(transcriptKey, assistantMsg, {
          id: assistantMsgId,
          model: lastModel,
        });
        hooks.onMessage({
          type: "assistant",
          message: {
            id: assistantMsgId,
            type: "message",
            role: "assistant",
            model: lastModel,
            content: turnRes.contentBlocks,
            stop_reason: turnRes.stopReason,
          },
        });

        if (turnRes.toolCalls.length === 0) {
          break;
        }

        const toolResults = await executeToolCalls(turnRes.toolCalls, controller.signal);
        if (stopped || controller.signal.aborted) return;

        const toolResultMsg: ColonyMessage = { role: "user", content: toolResults };
        messages.push(toolResultMsg);
        deps.transcriptStore?.appendMessage(transcriptKey, toolResultMsg);
        hooks.onMessage({
          type: "user",
          message: {
            role: "user",
            content: toolResults,
          },
        });
        streamIdx += 2;
      }

      if (stopped || controller.signal.aborted) return;

      hooks.onMessage({
        type: "result",
        subtype: "success",
        session_id: sessionId,
        duration_ms: Math.max(1, Date.now() - turnStartedAt),
        is_error: false,
        num_turns: stepsExecuted,
        result: finalAssistantText,
        stop_reason: lastStopReason,
        total_cost_usd: 0,
        permission_denials: [],
        usage: totalUsage,
        modelUsage: {
          [lastModel]: {
            canonicalModel: lastModel,
            inputTokens: totalUsage.input_tokens,
            outputTokens: totalUsage.output_tokens,
          },
        },
      });
    } catch (err) {
      if (stopped || controller.signal.aborted || isAbortError(err)) {
        return;
      }
      const status = err instanceof ColonyLlmError ? err.status : undefined;
      const msg = err instanceof Error ? err.message : String(err);
      hooks.onMessage({
        type: "result",
        subtype: "error_during_execution",
        session_id: sessionId,
        duration_ms: Math.max(1, Date.now() - turnStartedAt),
        is_error: true,
        ...(status !== undefined ? { api_error_status: status } : {}),
        num_turns: stepsExecuted,
        result: msg,
        usage: totalUsage,
      });
    } finally {
      if (currentTurnAbort === controller) {
        currentTurnAbort = null;
      }
    }
  };

  const drainQueue = async (): Promise<void> => {
    if (runningTurn || stopped) return;
    runningTurn = true;
    try {
      while (!stopped && pendingTurns.length > 0) {
        const next = pendingTurns.shift()!;
        await runSingleTurn(next.text, next.images);
      }
    } finally {
      runningTurn = false;
    }
  };

  return {
    start() {
      if (started || stopped) return;
      started = true;
      hooks.onMessage({
        type: "system",
        subtype: "init",
        session_id: sessionId,
        cwd: options.cwd,
        tools: tools.definitions().map((t) => t.name),
        model: options.model ?? "default",
      });
      if (pendingTurns.length > 0) {
        void drainQueue();
      }
    },
    pushUserText(text: string, images?: ImageAttachment[]) {
      if (stopped) return;
      pendingTurns.push({ text, ...(images !== undefined ? { images } : {}) });
      if (started) {
        void drainQueue();
      }
    },
    applyCompaction(summary: string, keepLastUserTurns: number) {
      extraSystemPrompt = summary.includes("COMPACTED SESSION CONTEXT")
        ? summary
        : `=== COMPACTED SESSION CONTEXT ===\n\n${summary}`;
      deps.transcriptStore?.compact(transcriptKey, keepLastUserTurns);
      const trimmed = trimMessagesToLastUserTurns(messages, keepLastUserTurns);
      messages.length = 0;
      messages.push(...trimmed);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      pendingTurns.length = 0;
      if (currentTurnAbort !== null) {
        currentTurnAbort.abort();
        currentTurnAbort = null;
      }
      if (tools.dispose) {
        void tools.dispose().catch(() => undefined);
      }
      notifyDoneOnce();
    },
  };
}
