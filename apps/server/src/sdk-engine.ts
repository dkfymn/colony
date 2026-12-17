import {
  query,
  type CanUseTool,
  type HookCallback,
  type Options,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  ImageAttachment,
  JsonObject,
  PermissionDecision,
  SessionEffort,
  SessionPermissionMode,
} from "@claude-gui/shared";
import type { SafetyEvaluation } from "./safety-policy.js";
import { validateAndRepairToolCall } from "./tool-reliability.js";

/**
 * Mesin satu sesi di atas Agent SDK query().
 *
 * Pola runner final Fase 0 (spike/spike8-sdk.js):
 *  - prompt berupa PushStream yang ditahan terbuka antar-turn (satu proses
 *    SDK stabil untuk multi-turn; tanpa ini stdin ditutup setelah result
 *    pertama — workaround SDK issue #438),
 *  - dummy PreToolUse hook WAJIB: tanpa hook terdaftar, canUseTool tidak
 *    pernah terpanggil (terbukti spike6).
 *
 * Mapping permissionMode kontrak -> SDK 0.3.346 (bukti tipe sdk.d.ts):
 * PermissionMode SDK = 'default'|'acceptEdits'|'bypassPermissions'|'plan'|
 * 'dontAsk'|'auto'. Kontrak shared memakai 'manual' (istilah UI) yang TIDAK
 * valid untuk SDK, jadi dipetakan ke 'default' (manual approvals lewat
 * canUseTool). 'default' kontrak juga 'default'. 'bypassPermissions' tidak
 * pernah dikirim server (mode kontrak tidak mengenalnya; bypass berbahaya
 * dilarang default). permissionMode pada system/init SDK selalu "default"
 * (temuan spike) sehingga mode sesi disimpan dari input startSession.
 * effort diteruskan apa adanya (SDK EffortLevel sama persis).
 */

export type SdkEngineEvent =
  | { kind: "message"; message: SDKMessage }
  | { kind: "error"; error: unknown }
  | { kind: "done" };

export interface EnginePermissionContext {
  toolName: string;
  input: Record<string, unknown>;
  toolUseID: string;
  suggestions?: unknown;
  title?: string;
  displayName?: string;
  description?: string;
  blockedPath?: string;
  defaultToNo?: boolean;
  suppressAlwaysAllowRule?: boolean;
  decisionReason?: string;
  agentID?: string;
  requestId?: string;
  signal: AbortSignal;
}

export type PermissionResponder = (decision: PermissionDecision) => void;

export interface SdkEngineOptions {
  cwd: string;
  model?: string;
  effort?: SessionEffort;
  permissionMode?: SessionPermissionMode;
  resumeSessionId?: string;
  forkSession?: boolean;
  systemPrompt?: string;
  worktree?: string;
  /** Path binary claude eksplisit (desktop/AppImage); absen = SDK default PATH. */
  claudeExecutable?: string;
}

export interface SdkEngine {
  /** Mulai proses SDK; setiap pesan diteruskan ke onEvent dan hooks.onMessage. */
  start(): void;
  /** Masukkan satu pesan user (teks + gambar opsional) ke stream sesi yang sama (multi-turn). */
  pushUserText(text: string, images?: ImageAttachment[]): void;
  /** Abort proses + matikan child process + tutup stream (< 1s). Idempoten di sisi engine. */
  stop(): void;
  /** Opsional (Colony Native Engine): terapkan hasil compaction langsung di memori & SQLite tanpa restart proses. */
  applyCompaction?(summary: string, keepLastUserTurns: number): void;
}

/** Async iterable push-stream: pesan diantre, generator menunggu saat kosong. */
export class PushStream<T> implements AsyncIterable<T> {
  private queue: T[] = [];
  private waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(value: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter !== undefined) waiter({ value, done: false });
    else this.queue.push(value);
  }

  close(): void {
    this.closed = true;
    const pending = this.waiters.splice(0);
    for (const waiter of pending) waiter({ value: undefined, done: true });
  }

  get isClosed(): boolean {
    return this.closed;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        const queued = this.queue.shift();
        if (queued !== undefined) return Promise.resolve({ value: queued, done: false });
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise<IteratorResult<T>>((resolve) => {
          this.waiters.push(resolve);
        });
      },
      return: (): Promise<IteratorResult<T>> => {
        this.close();
        return Promise.resolve({ value: undefined, done: true });
      },
    };
  }
}

export function toSdkPermissionMode(
  mode: SessionPermissionMode | undefined,
): NonNullable<Options["permissionMode"]> {
  switch (mode) {
    case "acceptEdits":
    case "plan":
    case "auto":
    case "dontAsk":
      return mode;
    case "manual":
    case "bypassPermissions":
    case "default":
    case undefined:
      return "default";
  }
}

export function toSdkUserMessage(text: string, images?: ImageAttachment[]): SDKUserMessage {
  const blocks: Array<Record<string, unknown>> = [];
  if (images && images.length > 0) {
    for (const img of images) {
      blocks.push({
        type: "image",
        source: {
          type: "base64",
          media_type: img.mediaType,
          data: img.dataBase64,
        },
      });
    }
  }
  if (text.trim() !== "" || blocks.length === 0) {
    blocks.push({ type: "text", text });
  }
  return {
    type: "user",
    message: { role: "user", content: blocks },
    parent_tool_use_id: null,
  } as unknown as SDKUserMessage;
}


/**
 * Bentuk suggestion SDK (PermissionUpdate varian setMode/addRules/
 * addDirectories) dan kontrak shared identik di tiga anggota terverifikasi
 * itu, jadi payload izin meneruskan suggestions apa adanya lewat
 * jsonObjectSchema di session-manager (validasi + fallback [] bila asing).
 */
export function toJsonObject(input: Record<string, unknown>): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(input)) {
    out[key] = toJsonValue(value);
  }
  return out;
}

function toJsonValue(value: unknown): JsonObject[string] {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map((item) => toJsonValue(item));
  if (typeof value === "object") return toJsonObject(value as Record<string, unknown>);
  return null;
}

/**
 * Konversi PermissionDecision kontrak menjadi PermissionResult SDK.
 * updatedPermissions kontrak adalah himpunan suggestion terverifikasi
 * (setMode/addRules/addDirectories) — ketiganya valid PermissionUpdate SDK,
 * jadi diteruskan langsung; cast terisolasi di sini karena tipe SDK lebih
 * lebar dari kontrak shared.
 */
export function toSdkPermissionResult(decision: PermissionDecision): PermissionResult {
  if (decision.behavior === "allow") {
    const result: PermissionResult = { behavior: "allow" };
    if (decision.updatedInput !== undefined) {
      result.updatedInput = decision.updatedInput as Record<string, unknown>;
    }
    if (decision.updatedPermissions !== undefined) {
      result.updatedPermissions = decision.updatedPermissions as NonNullable<
        Extract<PermissionResult, { behavior: "allow" }>["updatedPermissions"]
      >;
    }
    return result;
  }
  return { behavior: "deny", message: decision.message };
}

export interface EngineHooks {
  onMessage(message: SDKMessage): void;
  onError(error: unknown): void;
  onDone(): void;
  onPermissionRequest(ctx: EnginePermissionContext, respond: PermissionResponder): void;
  /** F03/F04/F05 PreToolUse guard (opsional). */
  preToolUseGuard?(
    toolName: string,
    input: Record<string, unknown>,
  ): Promise<SafetyEvaluation>;
}

/**
 * Buat engine satu sesi. `onPermissionRequest` wajib men-resolve tepat satu
 * kali (respond) atau abort membawa deny lewat signal di ctx.
 */
export function createSdkEngine(options: SdkEngineOptions, hooks: EngineHooks): SdkEngine {
  const stream = new PushStream<SDKUserMessage>();
  const abortController = new AbortController();
  let started = false;
  let activeQuery: Query | undefined;

  const canUseTool: CanUseTool = async (toolName, input, ctx) => {
    return await new Promise<PermissionResult | null>((resolve) => {
      let settled = false;
      const respond: PermissionResponder = (decision) => {
        if (settled) return;
        settled = true;
        resolve(toSdkPermissionResult(decision));
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        resolve({ behavior: "deny", message: "Session stopped" });
      };
      if (ctx.signal.aborted) {
        onAbort();
        return;
      }
      ctx.signal.addEventListener("abort", onAbort, { once: true });
      hooks.onPermissionRequest(
        {
          toolName,
          input,
          toolUseID: ctx.toolUseID,
          signal: ctx.signal,
          ...(ctx.suggestions !== undefined ? { suggestions: ctx.suggestions } : {}),
          ...(ctx.title !== undefined ? { title: ctx.title } : {}),
          ...(ctx.displayName !== undefined ? { displayName: ctx.displayName } : {}),
          ...(ctx.description !== undefined ? { description: ctx.description } : {}),
          ...(ctx.blockedPath !== undefined ? { blockedPath: ctx.blockedPath } : {}),
          ...(ctx.defaultToNo !== undefined ? { defaultToNo: ctx.defaultToNo } : {}),
          ...(ctx.suppressAlwaysAllowRule !== undefined
            ? { suppressAlwaysAllowRule: ctx.suppressAlwaysAllowRule }
            : {}),
          ...(ctx.decisionReason !== undefined ? { decisionReason: ctx.decisionReason } : {}),
          ...(ctx.agentID !== undefined ? { agentID: ctx.agentID } : {}),
          ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
        },
        respond,
      );
    });
  };

  const preToolUseHook: HookCallback = async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return { continue: true };
    // F07b: validasi & auto-repair input tool rusak dari model gratis sebelum dieksekusi.
    const validation = validateAndRepairToolCall(hookInput.tool_name, hookInput.tool_input);
    if (!validation.ok) {
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason:
            validation.repairHint ?? validation.error ?? "Input tool tidak valid",
        },
      };
    }

    const effectiveInput = validation.input;
    const updatedPatch = validation.repaired ? { updatedInput: effectiveInput } : {};

    if (!hooks.preToolUseGuard) {
      return validation.repaired
        ? {
            continue: true,
            hookSpecificOutput: {
              hookEventName: "PreToolUse",
              ...updatedPatch,
            },
          }
        : { continue: true };
    }

    const verdict = await hooks.preToolUseGuard(hookInput.tool_name, effectiveInput);
    const contextPatch = verdict.additionalContext
      ? { additionalContext: verdict.additionalContext }
      : {};
    if (verdict.decision === "deny") {
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: verdict.reason ?? "Blocked by safety policy",
        },
      };
    }
    if (verdict.decision === "ask") {
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "ask",
          permissionDecisionReason: verdict.reason ?? "Explicit confirmation required",
          ...updatedPatch,
          ...contextPatch,
        },
      };
    }
    if (verdict.decision === "allow") {
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          permissionDecisionReason: verdict.reason ?? "Allowed by project rule",
          ...updatedPatch,
          ...contextPatch,
        },
      };
    }
    return validation.repaired || verdict.additionalContext
      ? {
          continue: true,
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            ...updatedPatch,
            ...contextPatch,
          },
        }
      : { continue: true };
  };

  return {
    start() {
      if (started) return;
      started = true;
      const q = query({
        prompt: stream,
        options: {
          cwd: options.cwd,
          canUseTool,
          hooks: { PreToolUse: [{ hooks: [preToolUseHook] }] },
          includePartialMessages: true,
          permissionMode: toSdkPermissionMode(options.permissionMode),
          abortController,
          ...(options.model !== undefined ? { model: options.model } : {}),
          ...(options.claudeExecutable !== undefined
            ? { pathToClaudeCodeExecutable: options.claudeExecutable }
            : {}),
          ...(options.effort !== undefined ? { effort: options.effort } : {}),
          ...(options.resumeSessionId !== undefined ? { resume: options.resumeSessionId } : {}),
          ...(options.forkSession !== undefined ? { forkSession: options.forkSession } : {}),
          ...(options.systemPrompt !== undefined ? { systemPrompt: options.systemPrompt } : {}),
        },
      });
      activeQuery = q;
      void (async () => {
        try {
          for await (const message of q) {
            hooks.onMessage(message);
          }
          hooks.onDone();
        } catch (error) {
          hooks.onError(error);
        } finally {
          if (activeQuery === q) activeQuery = undefined;
        }
      })();
    },
    pushUserText(text, images) {
      stream.push(toSdkUserMessage(text, images));
    },
    stop() {
      abortController.abort();
      stream.close();
      const q = activeQuery;
      activeQuery = undefined;
      if (q) {
        try {
          void q.interrupt().catch(() => undefined);
        } catch {
          // abaikan
        }
        try {
          q.close();
        } catch {
          // abaikan
        }
      }
    },
  };
}
