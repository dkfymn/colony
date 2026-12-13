import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import {
  parseCliEvent,
  permissionRequestPayloadSchema,
  type CheckpointSummary,
  type CompactSessionResult,
  type LoopAlert,
  type PermissionDecision,
  type PermissionRequestPayload,
  type RestoreCheckpointResult,
  type RewindMode,
  type RewindSessionResult,
  type SessionContextState,
  type SessionEventEnvelope,
  type SessionEventHandler,
  type SessionHistoryEntry,
  type SessionStatus,
  type SessionSummary,
  type StartSessionInput,
} from "@claude-gui/shared";
import { CheckpointManager } from "./checkpoint-manager.js";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import {
  isRecoverableFallbackError,
  ModelRouter,
  UsageTracker,
} from "./efficiency-manager.js";
import { conflictError, forbiddenCwdError, notFoundError, validationError } from "./errors.js";
import { readSessionHistory } from "./history.js";
import {
  evaluateToolSafety,
  isPathInsideWorkspace,
  isSecretFilePath,
  redactDeep,
  redactSecrets,
  SafetyPolicyStore,
  type SafetyEvaluation,
} from "./safety-policy.js";
import {
  createSdkEngine,
  toJsonObject,
  type EnginePermissionContext,
  type PermissionResponder,
  type SdkEngine,
} from "./sdk-engine.js";
import {
  buildCompactRepoMap,
  estimateTokens,
  LoopDetector,
  truncateToolOutput,
} from "./tool-reliability.js";

/**
 * Registry sesi: satu proses SDK per sesi, seq monoton per sesi (mulai 1),
 * event log in-memory untuk replay afterSeq, pending permissions, P0
 * checkpoints/safety, dan P1 efficiency (usage, fallback routing, compaction,
 * lean context, loop detection).
 */

export interface pendingPermissionRecord {
  payload: PermissionRequestPayload;
  respond: PermissionResponder;
  settled: boolean;
}

interface TurnMarker {
  turnIndex: number;
  prompt: string;
  checkpointId?: string;
  logStartLength: number;
}

interface TurnDigest {
  prompt: string;
  assistantSnippet: string;
  files: string[];
}

export interface SessionRecord {
  sessionId: string;
  sdkSessionId?: string;
  cwd: string;
  title?: string;
  model?: string;
  permissionMode?: SessionSummary["permissionMode"];
  startInput: StartSessionInput;
  status: SessionStatus;
  lastActivityAt: string;
  seq: number;
  log: SessionEventEnvelope[];
  listeners: Set<SessionEventHandler>;
  pending: Map<string, pendingPermissionRecord>;
  engine: SdkEngine;
  running: boolean;
  turnCount: number;
  activeCheckpointId?: string;
  turns: TurnMarker[];

  /* P1: Usage, Routing/Fallback, Context Compaction & Loop Detection */
  activeModel?: string;
  estimatedContextTokens: number;
  compactionCount: number;
  lastCompactedAt?: string;
  compactedSummary?: string;
  modifiedFiles: Set<string>;
  turnDigests: TurnDigest[];
  lastTurnPrompt?: string;
  lastFallbackNotice?: string;
  triedFallbackModels: Set<string>;
  fallbackInProgress: boolean;
  pendingToolInputs: Map<string, { name: string; input: Record<string, unknown> }>;
  loopDetector: LoopDetector;
  loopAlert: LoopAlert | null;
}

export type EngineFactory = (
  input: StartSessionInput & { cwd: string },
  hooks: {
    onMessage(message: unknown): void;
    onError(error: unknown): void;
    onDone(): void;
    onPermissionRequest(ctx: EnginePermissionContext, respond: PermissionResponder): void;
    preToolUseGuard?(
      toolName: string,
      input: Record<string, unknown>,
    ): Promise<SafetyEvaluation>;
  },
) => SdkEngine;

export interface SessionManagerDeps {
  config: ServerConfig;
  createEngine?: EngineFactory;
  cwdExists?: (cwd: string) => Promise<boolean>;
  now?: () => string;
  checkpoints?: CheckpointManager;
  safetyPolicies?: SafetyPolicyStore;
  usageTracker?: UsageTracker;
  modelRouter?: ModelRouter;
}

const defaultEngineFactory = (
  config: ServerConfig,
): EngineFactory => (input, hooks) =>
  createSdkEngine(
    {
      cwd: input.cwd,
      ...(config.claudeExecutable !== undefined
        ? { claudeExecutable: config.claudeExecutable }
        : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.effort !== undefined ? { effort: input.effort } : {}),
      ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
      ...(input.resumeSessionId !== undefined ? { resumeSessionId: input.resumeSessionId } : {}),
      ...(input.forkSession !== undefined ? { forkSession: input.forkSession } : {}),
      ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
      ...(input.worktree !== undefined ? { worktree: input.worktree } : {}),
    },
    {
      onMessage: (message) => hooks.onMessage(message),
      onError: (error) => hooks.onError(error),
      onDone: () => hooks.onDone(),
      onPermissionRequest: (ctx, respond) => hooks.onPermissionRequest(ctx, respond),
      ...(hooks.preToolUseGuard !== undefined
        ? { preToolUseGuard: hooks.preToolUseGuard }
        : {}),
    },
  );

function isoNow(): string {
  return new Date().toISOString();
}

function extractToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const t = (part as { text?: unknown }).text;
          return typeof t === "string" ? t : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return content === undefined || content === null ? "" : JSON.stringify(content);
}

export class SessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly config: ServerConfig;
  private readonly createEngine: EngineFactory;
  private readonly cwdExists: (cwd: string) => Promise<boolean>;
  private readonly now: () => string;
  readonly checkpoints: CheckpointManager;
  readonly safetyPolicies: SafetyPolicyStore;
  readonly usageTracker: UsageTracker;
  readonly modelRouter: ModelRouter;

  constructor(deps: SessionManagerDeps) {
    this.config = deps.config;
    this.createEngine = deps.createEngine ?? defaultEngineFactory(deps.config);
    this.cwdExists =
      deps.cwdExists ??
      (async (cwd) => {
        try {
          return (await stat(cwd)).isDirectory();
        } catch {
          return false;
        }
      });
    this.now = deps.now ?? isoNow;
    this.checkpoints = deps.checkpoints ?? new CheckpointManager();
    this.safetyPolicies = deps.safetyPolicies ?? new SafetyPolicyStore();
    this.usageTracker = deps.usageTracker ?? new UsageTracker();
    this.modelRouter = deps.modelRouter ?? new ModelRouter(this.usageTracker);
  }

  /** Validasi cwd startSession: wajib ada, direktori, di dalam allowed roots. */
  async assertCwdAllowed(cwd: string): Promise<string> {
    const absolute = cwd.startsWith("/") ? cwd : `${process.cwd()}/${cwd}`;
    const normalized = absolute.split("/").reduce<string[]>((parts, seg) => {
      if (seg === "" || seg === ".") return parts;
      if (seg === "..") parts.pop();
      else parts.push(seg);
      return parts;
    }, []);
    const resolved = `/${normalized.join("/")}`;
    if (!isPathUnderRoots(resolved, this.config.allowedRoots)) {
      throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
    }
    if (!(await this.cwdExists(resolved))) {
      throw validationError(`cwd tidak ditemukan atau bukan direktori: ${cwd}`);
    }
    return resolved;
  }

  private spawnEngineForRecord(
    record: SessionRecord,
    inputOverride?: StartSessionInput,
  ): SdkEngine {
    const baseInput = inputOverride ?? record.startInput;
    const engine = this.createEngine(
      { ...baseInput, cwd: record.cwd },
      {
        onMessage: (message) => {
          void this.handleSdkMessage(record, message);
        },
        onError: (error) => {
          void this.handleEngineError(record, error);
        },
        onDone: () => this.handleEngineDone(record),
        onPermissionRequest: (ctx, respond) => {
          void this.handlePermissionRequest(record, ctx, respond);
        },
        preToolUseGuard: async (toolName, input) => {
          const policy = await this.safetyPolicies.getPolicy(record.cwd);
          const verdict = evaluateToolSafety(record.cwd, toolName, input, policy);
          if (verdict.decision === "deny") {
            this.emit(record, {
              type: "system",
              subtype: "permission_denied",
              tool_name: toolName,
              tool_use_id: `guard-${Date.now()}`,
              message: verdict.reason ?? "Diblokir oleh kebijakan keamanan proyek.",
            });
          }
          return verdict;
        },
      },
    );
    return engine;
  }

  private buildCarryoverSystemPrompt(record: SessionRecord): string | undefined {
    const sections: string[] = [];
    if (record.startInput.systemPrompt) sections.push(record.startInput.systemPrompt);
    if (record.compactedSummary) {
      sections.push(record.compactedSummary);
    } else if (record.turnDigests.length > 0) {
      const recent = record.turnDigests.slice(-4);
      sections.push(
        "Prior conversation context:\n" +
          recent
            .map(
              (t, i) =>
                `Turn ${i + 1} User: ${t.prompt.slice(0, 260)}\nAssistant: ${t.assistantSnippet.slice(0, 260)}`,
            )
            .join("\n---\n"),
      );
    }
    return sections.length > 0 ? sections.join("\n\n") : undefined;
  }

  private swapEngineModel(record: SessionRecord, nextModel: string, systemPrompt?: string): void {
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    const carryPrompt = systemPrompt ?? this.buildCarryoverSystemPrompt(record);
    record.activeModel = nextModel;
    record.model = nextModel;
    delete record.sdkSessionId;
    const nextInput: StartSessionInput = {
      ...record.startInput,
      model: nextModel,
      resumeSessionId: undefined,
      ...(carryPrompt !== undefined ? { systemPrompt: carryPrompt } : {}),
    };
    record.startInput = nextInput;
    record.engine = this.spawnEngineForRecord(record, nextInput);
    record.engine.start();
  }

  async startSession(input: StartSessionInput): Promise<{ sessionId: string; cwd: string }> {
    const cwd = await this.assertCwdAllowed(input.cwd);
    const sessionId = input.resumeSessionId ?? randomUUID();

    // F09 Lean Context: tambahkan panduan singkat (baca range, edit tertarget) bila aktif
    const routingCfg = await this.modelRouter.getConfig();
    let effectiveSystemPrompt = input.systemPrompt;
    if (routingCfg.leanContextEnabled && !effectiveSystemPrompt && existsSync(cwd)) {
      const repoMap = await buildCompactRepoMap(cwd, 45).catch(() => "");
      if (repoMap) {
        effectiveSystemPrompt =
          "Be concise to save context. Read targeted file ranges instead of whole large files, and prefer small targeted edits.\nProject layout:\n" +
          repoMap;
      }
    }

    const startInput: StartSessionInput = {
      ...input,
      cwd,
      ...(effectiveSystemPrompt !== undefined ? { systemPrompt: effectiveSystemPrompt } : {}),
    };

    const record: SessionRecord = {
      sessionId,
      cwd,
      ...(input.model !== undefined ? { model: input.model, activeModel: input.model } : {}),
      ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
      ...(input.name !== undefined ? { title: input.name } : {}),
      startInput,
      status: "idle",
      lastActivityAt: this.now(),
      seq: 0,
      log: [],
      listeners: new Set<SessionEventHandler>(),
      pending: new Map<string, pendingPermissionRecord>(),
      engine: undefined as unknown as SdkEngine,
      running: false,
      turnCount: 0,
      turns: [],
      estimatedContextTokens: effectiveSystemPrompt ? estimateTokens(effectiveSystemPrompt) : 0,
      compactionCount: 0,
      modifiedFiles: new Set<string>(),
      turnDigests: [],
      triedFallbackModels: new Set<string>(),
      fallbackInProgress: false,
      pendingToolInputs: new Map(),
      loopDetector: new LoopDetector(),
      loopAlert: null,
    };

    const engine = this.spawnEngineForRecord(record);
    record.engine = engine;
    this.sessions.set(sessionId, record);
    engine.start();
    record.running = true;
    return { sessionId, cwd };
  }

  async sendMessage(
    sessionId: string,
    text: string,
    attachments?: string[],
    modelOverride?: string,
  ): Promise<{ accepted: boolean; queued?: boolean; checkpointId?: string; selectedModel?: string }> {
    const record = this.getRecord(sessionId);
    if (record.status === "stopped" || record.status === "error") {
      throw conflictError(`Sesi tidak aktif (status=${record.status})`);
    }

    // F06: Cek hard limit kuota harian sebelum kirim pesan.
    const usage = await this.usageTracker.getSummary();
    if (usage.hardLimitReached) {
      throw conflictError(
        "Hard limit kuota harian tercapai (F06). Naikkan batas di Settings → Usage & Quota untuk melanjutkan.",
      );
    }

    const busy = record.status === "running" || record.status === "waiting_approval";

    // F04/F05: validasi lampiran & redaksi secret sebelum payload keluar ke model/SDK.
    const policy = await this.safetyPolicies.getPolicy(record.cwd);
    const cleanAttachments = (attachments ?? []).map((a) => a.trim()).filter(Boolean);
    const safeRefPaths: string[] = [];
    const redactedInlineBlocks: string[] = [];

    for (const rawAtt of cleanAttachments) {
      const attPath = rawAtt.startsWith("@") ? rawAtt.slice(1).trim() : rawAtt;
      if (!attPath) continue;
      if (!policy.allowOutsideWorkspace && !isPathInsideWorkspace(record.cwd, attPath)) {
        throw validationError(
          `Workspace Sandbox (F05): lampiran "${attPath}" berada di luar folder proyek.`,
        );
      }
      if (!policy.allowSecretFiles && isSecretFilePath(attPath)) {
        throw validationError(
          `Secret Protection (F04): file sensitif "${attPath}" tidak boleh dikirim ke model.`,
        );
      }
      const absPath = isAbsolute(attPath) ? resolve(attPath) : resolve(record.cwd, attPath);
      let inlinedRedacted = false;
      if (existsSync(absPath)) {
        try {
          const st = await stat(absPath);
          if (st.isFile() && st.size <= 131_072) {
            const rawContent = await readFile(absPath, "utf8");
            const scrubbed = redactSecrets(rawContent);
            if (scrubbed !== rawContent) {
              redactedInlineBlocks.push(
                `[Attached file (secrets redacted): ${attPath}]\n${scrubbed}`,
              );
              inlinedRedacted = true;
            }
          }
        } catch {
          // fallback ke referensi path biasa bila gagal baca
        }
      }
      if (!inlinedRedacted) {
        safeRefPaths.push(rawAtt);
      }
    }

    const safeText = redactSecrets(text);
    const parts: string[] = [];
    if (safeRefPaths.length > 0) {
      parts.push(`[Referenced files: ${safeRefPaths.join(", ")}]`);
    }
    if (redactedInlineBlocks.length > 0) {
      parts.push(...redactedInlineBlocks);
    }
    parts.push(safeText);
    const promptText = parts.join("\n\n");

    // Reset loop alert saat user mengirim instruksi baru.
    record.loopAlert = null;
    record.loopDetector.reset();
    record.triedFallbackModels.clear();
    delete record.lastFallbackNotice;

    // F07: Pilih model terbaik (override manual per pesan / combo task routing).
    const routingCfg = await this.modelRouter.getConfig();
    const chosen = await this.modelRouter.selectModel({
      ...(modelOverride ? { requestedModel: modelOverride } : {}),
      prompt: safeText,
    });
    const shouldSwapModel =
      chosen.modelId !== undefined &&
      chosen.modelId !== record.activeModel &&
      (modelOverride !== undefined || routingCfg.comboOrder.length > 0);

    // F08 / F09: Auto-compaction sebelum turn baru jika konteks mencapai threshold (default 80%).
    const effectiveBudget = await this.modelRouter.getEffectiveContextBudget(
      chosen.modelId ?? record.activeModel,
    );
    const nextEstimated = record.estimatedContextTokens + estimateTokens(promptText);
    const usagePct = Math.round((nextEstimated / effectiveBudget) * 100);
    if (usagePct >= routingCfg.autoCompactThresholdPct && record.turnDigests.length >= 2) {
      await this.compactSession(sessionId);
    }

    if (shouldSwapModel && chosen.modelId) {
      this.swapEngineModel(record, chosen.modelId);
    } else if (chosen.modelId && !record.activeModel) {
      record.activeModel = chosen.modelId;
      record.model = chosen.modelId;
    }

    // F01: finalisasi changedFiles turn sebelumnya, lalu ambil snapshot sebelum turn baru.
    if (record.activeCheckpointId !== undefined && existsSync(record.cwd)) {
      await this.checkpoints
        .refreshChangedFiles(record.cwd, record.activeCheckpointId)
        .catch(() => undefined);
    }

    const turnIndex = record.turnCount;
    let checkpointId: string | undefined;
    if (existsSync(record.cwd)) {
      try {
        const cp = await this.checkpoints.createCheckpoint({
          sessionId,
          cwd: record.cwd,
          turnIndex,
          prompt: safeText,
        });
        checkpointId = cp.checkpointId;
        record.activeCheckpointId = checkpointId;
      } catch {
        // Jangan gagalkan chat bila folder tidak mendukung git snapshot
      }
    }

    record.turns.push({
      turnIndex,
      prompt: safeText,
      ...(checkpointId !== undefined ? { checkpointId } : {}),
      logStartLength: record.log.length,
    });
    record.turnDigests.push({ prompt: safeText, assistantSnippet: "", files: [] });
    record.turnCount += 1;
    record.lastTurnPrompt = promptText;
    record.estimatedContextTokens += estimateTokens(promptText);

    if (record.title === undefined || record.title === "New session") {
      const compact = safeText.replace(/\s+/g, " ").trim();
      if (compact.length > 0) {
        record.title = compact.length > 52 ? `${compact.slice(0, 51)}…` : compact;
      }
    }

    record.engine.pushUserText(promptText);
    if (record.status === "idle") record.status = "running";
    record.lastActivityAt = this.now();
    return {
      accepted: true,
      ...(busy ? { queued: true } : {}),
      ...(checkpointId !== undefined ? { checkpointId } : {}),
      ...(record.activeModel !== undefined ? { selectedModel: record.activeModel } : {}),
    };
  }

  /* ---- F08: Context Compaction ---- */

  async getSessionContextState(sessionId: string): Promise<SessionContextState> {
    const record = this.getRecord(sessionId);
    const contextBudget = await this.modelRouter.getEffectiveContextBudget(record.activeModel);
    const usagePct = Math.min(100, Math.round((record.estimatedContextTokens / contextBudget) * 100));
    return {
      sessionId: record.sessionId,
      estimatedTokens: record.estimatedContextTokens,
      contextBudget,
      usagePct,
      compactionCount: record.compactionCount,
      ...(record.lastCompactedAt !== undefined ? { lastCompactedAt: record.lastCompactedAt } : {}),
      ...(record.activeModel !== undefined ? { activeModel: record.activeModel } : {}),
      ...(record.lastFallbackNotice !== undefined
        ? { lastFallbackNotice: record.lastFallbackNotice }
        : {}),
      loopAlert: record.loopAlert ? { ...record.loopAlert } : null,
    };
  }

  async compactSession(sessionId: string): Promise<CompactSessionResult> {
    const record = this.getRecord(sessionId);
    const cfg = await this.modelRouter.getConfig();
    const beforeTokens = record.estimatedContextTokens;
    const keepLast = Math.max(1, cfg.compactKeepLastTurns);

    const allDigests = record.turnDigests;
    const splitAt = Math.max(0, allDigests.length - keepLast);
    const older = allDigests.slice(0, splitAt);
    const kept = allDigests.slice(splitAt);

    const primaryGoal = allDigests[0]?.prompt.slice(0, 220) ?? record.title ?? "Continue session";
    const decisions = older
      .map((t, i) => `- Turn ${i + 1}: ${t.prompt.slice(0, 110)}${t.assistantSnippet ? ` → ${t.assistantSnippet.slice(0, 110)}` : ""}`)
      .slice(-8);
    const files = [...record.modifiedFiles].slice(0, 30);
    const todos = allDigests
      .flatMap((t) =>
        `${t.prompt}\n${t.assistantSnippet}`
          .split("\n")
          .filter((l) => /\b(todo|next|remaining|belum|lanjut)\b/i.test(l)),
      )
      .slice(-6)
      .map((l) => `- ${l.trim().slice(0, 120)}`);

    const verbatimBlock = kept
      .map(
        (t, idx) =>
          `[Recent Turn ${splitAt + idx + 1}]\nUser: ${t.prompt.slice(0, 350)}\nAssistant: ${t.assistantSnippet.slice(0, 350)}`,
      )
      .join("\n\n");

    const summaryLines = [
      "=== COMPACTED SESSION CONTEXT ===",
      `Goal: ${primaryGoal}`,
      decisions.length > 0 ? `Older Decisions & Progress:\n${decisions.join("\n")}` : "",
      files.length > 0 ? `Files Touched: ${files.join(", ")}` : "",
      todos.length > 0 ? `Open TODOs:\n${todos.join("\n")}` : "",
      verbatimBlock ? `Last ${kept.length} Turns (Verbatim):\n${verbatimBlock}` : "",
    ].filter(Boolean);

    const summaryText = summaryLines.join("\n\n");
    record.compactedSummary = summaryText;
    record.turnDigests = kept;
    record.compactionCount += 1;
    record.lastCompactedAt = this.now();
    record.estimatedContextTokens = estimateTokens(summaryText);

    // Restart engine dengan systemPrompt ringkas agar konteks window benar-benar bersih!
    const nextModel = record.activeModel ?? record.startInput.model;
    const baseInput: StartSessionInput = {
      ...record.startInput,
      resumeSessionId: undefined,
      ...(nextModel !== undefined ? { model: nextModel } : {}),
      systemPrompt: summaryText,
    };
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    delete record.sdkSessionId;
    record.startInput = baseInput;
    record.engine = this.spawnEngineForRecord(record, baseInput);
    record.engine.start();
    if (record.status !== "stopped") record.status = "idle";

    return {
      ok: true,
      sessionId: record.sessionId,
      beforeTokens,
      afterTokens: record.estimatedContextTokens,
      summaryPreview: summaryText.slice(0, 300),
      keptTurns: kept.length,
    };
  }

  clearLoopAlert(sessionId: string): { ok: boolean } {
    const record = this.getRecord(sessionId);
    record.loopAlert = null;
    record.loopDetector.reset();
    return { ok: true };
  }

  async listCheckpoints(sessionId: string): Promise<CheckpointSummary[]> {
    const record = this.getRecord(sessionId);
    if (!existsSync(record.cwd)) return [];
    return this.checkpoints.listCheckpoints(sessionId, record.cwd);
  }

  async restoreCheckpoint(
    sessionId: string,
    checkpointId: string,
  ): Promise<RestoreCheckpointResult> {
    const record = this.getRecord(sessionId);
    return this.checkpoints.restoreCheckpoint({
      sessionId,
      cwd: record.cwd,
      checkpointId,
    });
  }

  async rewindSession(input: {
    sessionId: string;
    turnIndex: number;
    mode: RewindMode;
    checkpointId?: string;
  }): Promise<RewindSessionResult> {
    const record = this.getRecord(input.sessionId);
    const mode = input.mode;
    let restoredFiles: string[] = [];
    let usedCheckpointId = input.checkpointId;

    if (mode === "code" || mode === "both") {
      if (!usedCheckpointId) {
        const matchedTurn = record.turns.find((t) => t.turnIndex === input.turnIndex);
        usedCheckpointId = matchedTurn?.checkpointId;
      }
      if (!usedCheckpointId && existsSync(record.cwd)) {
        const found = await this.checkpoints.findCheckpointForTurn(
          input.sessionId,
          record.cwd,
          input.turnIndex,
        );
        usedCheckpointId = found?.checkpointId;
      }
      if (!usedCheckpointId) {
        throw notFoundError(`Checkpoint untuk turn #${input.turnIndex} tidak ditemukan`);
      }
      const res = await this.checkpoints.restoreCheckpoint({
        sessionId: input.sessionId,
        cwd: record.cwd,
        checkpointId: usedCheckpointId,
      });
      restoredFiles = res.restoredFiles;
    }

    if (mode === "chat" || mode === "both") {
      const deny: PermissionDecision = { behavior: "deny", message: "Session rewound" };
      for (const toolUseID of [...record.pending.keys()]) {
        this.settlePermission(record, toolUseID, deny, false);
      }
      try {
        record.engine.stop();
      } catch {
        // abaikan
      }

      const targetTurn = record.turns.find((t) => t.turnIndex === input.turnIndex);
      if (targetTurn) {
        record.log = record.log.slice(0, targetTurn.logStartLength);
      } else if (input.turnIndex === 0) {
        record.log = [];
      }
      const keptTurns = record.turns.filter((t) => t.turnIndex < input.turnIndex);
      record.turns = keptTurns;
      record.turnDigests = record.turnDigests.slice(0, keptTurns.length);
      record.turnCount = keptTurns.length;
      const lastCp = keptTurns[keptTurns.length - 1]?.checkpointId;
      if (lastCp !== undefined) record.activeCheckpointId = lastCp;
      else delete record.activeCheckpointId;
      delete record.sdkSessionId;

      const priorSummary =
        keptTurns.length > 0
          ? [
              record.startInput.systemPrompt,
              `Conversation was rewound to right after turn ${keptTurns.length}. Prior user prompts kept in context:\n` +
                keptTurns.map((t, i) => `${i + 1}. ${t.prompt}`).join("\n"),
            ]
              .filter(Boolean)
              .join("\n\n")
          : record.startInput.systemPrompt;

      const freshInput: StartSessionInput = {
        ...record.startInput,
        resumeSessionId: undefined,
        ...(priorSummary !== undefined ? { systemPrompt: priorSummary } : {}),
      };
      record.engine = this.spawnEngineForRecord(record, freshInput);
      record.engine.start();
      record.status = "idle";
      record.lastActivityAt = this.now();
    }

    return {
      ok: true,
      mode,
      turnIndex: input.turnIndex,
      ...(usedCheckpointId !== undefined ? { checkpointId: usedCheckpointId } : {}),
      restoredFiles,
    };
  }

  renameSession(sessionId: string, title: string): { sessionId: string; title: string } {
    const record = this.getRecord(sessionId);
    const clean = title.trim();
    if (clean === "") throw validationError("Judul sesi tidak boleh kosong");
    record.title = clean;
    record.lastActivityAt = this.now();
    return { sessionId, title: clean };
  }

  deleteSession(sessionId: string): { deleted: boolean } {
    const record = this.sessions.get(sessionId);
    if (record === undefined) {
      throw notFoundError(`Sesi tidak ditemukan: ${sessionId}`);
    }
    if (record.status !== "stopped") {
      this.stopSession(sessionId);
    }
    record.listeners.clear();
    this.sessions.delete(sessionId);
    return { deleted: true };
  }

  getSessionCwd(sessionId: string): string {
    return this.getRecord(sessionId).cwd;
  }

  respondPermission(sessionId: string, toolUseID: string, decision: PermissionDecision): { accepted: boolean } {
    const record = this.getRecord(sessionId);
    const pending = record.pending.get(toolUseID);
    if (pending === undefined) {
      const wasRequested = record.log.some(
        (env) =>
          env.event.type === "permission_requested" &&
          env.event.payload.toolUseID === toolUseID,
      );
      const wasResolved = record.log.some(
        (env) => env.event.type === "permission_resolved" && env.event.toolUseID === toolUseID,
      );
      if (wasResolved) {
        throw conflictError(`toolUseID ${toolUseID} sudah resolved (respons kedua ditolak)`);
      }
      if (wasRequested) {
        throw conflictError(`toolUseID ${toolUseID} tidak lagi pending`);
      }
      throw notFoundError(`toolUseID tidak ditemukan pada sesi ini: ${toolUseID}`);
    }
    this.settlePermission(record, toolUseID, decision, false);
    return { accepted: true };
  }

  stopSession(sessionId: string): { stopped: boolean } {
    const record = this.sessions.get(sessionId);
    if (record === undefined) {
      throw notFoundError(`Sesi tidak ditemukan: ${sessionId}`);
    }
    if (record.status === "stopped") {
      return { stopped: true };
    }
    if (record.activeCheckpointId !== undefined && existsSync(record.cwd)) {
      void this.checkpoints
        .refreshChangedFiles(record.cwd, record.activeCheckpointId)
        .catch(() => undefined);
    }
    const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, true);
    }
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    record.status = "stopped";
    record.lastActivityAt = this.now();
    return { stopped: true };
  }

  stopAllSessions(): void {
    for (const record of this.sessions.values()) {
      if (record.status === "stopped") continue;
      const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
      for (const toolUseID of [...record.pending.keys()]) {
        this.settlePermission(record, toolUseID, deny, true);
      }
      try {
        record.engine.stop();
      } catch {
        // abaikan
      }
      record.status = "stopped";
      record.lastActivityAt = this.now();
    }
  }

  listSessions(): SessionSummary[] {
    const summaries: SessionSummary[] = [];
    for (const record of this.sessions.values()) {
      const firstPending = record.pending.values().next().value as pendingPermissionRecord | undefined;
      const summary: SessionSummary = {
        sessionId: record.sessionId,
        cwd: record.cwd,
        status: record.status,
        lastActivityAt: record.lastActivityAt,
        ...(record.title !== undefined ? { title: record.title } : {}),
        ...(record.activeModel !== undefined
          ? { model: record.activeModel }
          : record.model !== undefined
            ? { model: record.model }
            : {}),
        ...(record.permissionMode !== undefined ? { permissionMode: record.permissionMode } : {}),
        ...(firstPending !== undefined ? { pendingPermission: firstPending.payload } : {}),
      };
      summaries.push(summary);
    }
    summaries.sort((a, b) => (a.lastActivityAt ?? "").localeCompare(b.lastActivityAt ?? ""));
    return summaries;
  }

  subscribe(sessionId: string, handler: SessionEventHandler, afterSeq?: number): () => void {
    const record = this.getRecord(sessionId);
    record.listeners.add(handler);
    if (afterSeq !== undefined) {
      for (const envelope of record.log) {
        if (envelope.seq > afterSeq) handler(envelope);
      }
    }
    return () => {
      record.listeners.delete(handler);
    };
  }

  eventLog(sessionId: string): SessionEventEnvelope[] {
    return [...this.getRecord(sessionId).log];
  }

  async getSessionHistory(sessionId: string): Promise<SessionHistoryEntry[]> {
    const record = this.getRecord(sessionId);
    return readSessionHistory({
      projectsDir: this.config.projectsDir,
      cwd: record.cwd,
      sessionId: record.sessionId,
      sdkSessionId: record.sdkSessionId,
    });
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  private getRecord(sessionId: string): SessionRecord {
    const record = this.sessions.get(sessionId);
    if (record === undefined) throw notFoundError(`Sesi tidak ditemukan: ${sessionId}`);
    return record;
  }

  private emit(record: SessionRecord, event: SessionEventEnvelope["event"]): SessionEventEnvelope {
    record.seq += 1;
    const safeEvent = redactDeep(event);
    const envelope: SessionEventEnvelope = {
      sessionId: record.sessionId,
      seq: record.seq,
      event: safeEvent,
    };
    record.log.push(envelope);
    if (record.log.length > this.config.eventLogCap) {
      record.log.splice(0, record.log.length - this.config.eventLogCap);
    }
    record.lastActivityAt = this.now();
    for (const listener of [...record.listeners]) {
      try {
        listener(envelope);
      } catch {
        // abaikan listener mati
      }
    }
    return envelope;
  }

  /**
   * F07 Automatic Fallback: bila model saat ini terkena 429/5xx/timeout/empty,
   * catat kegagalan, pindahkan sesi ke model sehat berikutnya dalam comboOrder,
   * dan kirim ulang prompt terakhir (< 2 detik).
   */
  private async tryAutomaticFallback(
    record: SessionRecord,
    errorMessage: string,
  ): Promise<boolean> {
    if (record.fallbackInProgress || !record.lastTurnPrompt) return false;
    const cls = isRecoverableFallbackError(errorMessage);
    if (!cls.recoverable) return false;

    const failedModel = record.activeModel ?? record.model ?? "default";
    record.triedFallbackModels.add(failedModel);
    await this.modelRouter.recordFailure({
      modelId: failedModel,
      error: errorMessage,
      isRateLimit: cls.isRateLimit,
      isExhausted: cls.isExhausted,
    });

    const nextModel = await this.modelRouter.pickFallbackModel(
      failedModel,
      record.triedFallbackModels,
    );
    if (!nextModel) return false;

    record.fallbackInProgress = true;
    try {
      const notice = `Fallback otomatis: ${failedModel} gagal (${cls.isRateLimit ? "429/rate-limit" : "error"}) → beralih ke ${nextModel}.`;
      record.lastFallbackNotice = notice;
      this.swapEngineModel(record, nextModel);
      record.status = "running";
      this.emit(record, {
        type: "system",
        subtype: "status",
        status: "running",
      });
      record.engine.pushUserText(record.lastTurnPrompt);
      return true;
    } finally {
      record.fallbackInProgress = false;
    }
  }

  private pauseOnLoop(record: SessionRecord, alert: LoopAlert): void {
    record.loopAlert = alert;
    const deny: PermissionDecision = { behavior: "deny", message: "Loop detected — paused" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, false);
    }
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    // Siapkan engine idle segar agar user bisa langsung klik Continue / Switch Model.
    const carry = this.buildCarryoverSystemPrompt(record);
    const freshInput: StartSessionInput = {
      ...record.startInput,
      resumeSessionId: undefined,
      ...(carry !== undefined ? { systemPrompt: carry } : {}),
    };
    record.engine = this.spawnEngineForRecord(record, freshInput);
    record.engine.start();
    record.status = "idle";
    this.emit(record, {
      type: "system",
      subtype: "permission_denied",
      tool_name: "loop-detector",
      tool_use_id: `loop-${Date.now()}`,
      message: `Loop terdeteksi (F10): ${alert.reason} ${alert.summary}`,
    });
  }

  private async handleSdkMessage(record: SessionRecord, message: unknown): Promise<void> {
    let event = parseCliEvent(message);
    const routingCfg = await this.modelRouter.getConfig();

    // F09 Lean Context: pangkas output tool super panjang sebelum di-emit & dihitung konteksnya.
    if (event.type === "user" && routingCfg.leanContextEnabled) {
      let modified = false;
      const newContent = event.message.content.map((block) => {
        if (block.type !== "tool_result") return block;
        const rawText = extractToolResultText(block.content);
        const trunc = truncateToolOutput(rawText);
        if (!trunc.truncated) return block;
        modified = true;
        return { ...block, content: trunc.text };
      });
      if (modified) {
        event = { ...event, message: { ...event.message, content: newContent } };
      }
    }

    // F07: Cek result error yang bisa di-fallback SEBELUM melempar result error terminal.
    if (event.type === "result" && event.is_error) {
      const errDetail = [event.api_error_status, event.result, event.terminal_reason]
        .filter((x): x is string => typeof x === "string" && x.trim() !== "")
        .join(" ");
      const switched = await this.tryAutomaticFallback(record, errDetail || "error");
      if (switched) {
        return;
      }
    }

    this.emit(record, event);

    if (
      event.type === "system" &&
      event.subtype === "init" &&
      typeof event.session_id === "string" &&
      event.session_id !== ""
    ) {
      record.sdkSessionId = event.session_id;
      if (typeof event.model === "string" && event.model.trim() !== "" && !record.activeModel) {
        record.activeModel = event.model;
        record.model = event.model;
      }
    }

    if (event.type === "assistant") {
      if (typeof event.message.model === "string" && event.message.model.trim() !== "") {
        record.activeModel = event.message.model;
        record.model = event.message.model;
      }
      const lastDigest = record.turnDigests[record.turnDigests.length - 1];
      for (const block of event.message.content) {
        if (block.type === "text") {
          record.estimatedContextTokens += estimateTokens(block.text);
          if (lastDigest && lastDigest.assistantSnippet.length < 600) {
            lastDigest.assistantSnippet = `${lastDigest.assistantSnippet} ${block.text}`.trim().slice(0, 600);
          }
        } else if (block.type === "tool_use") {
          const inp = block.input as Record<string, unknown>;
          record.pendingToolInputs.set(block.id, { name: block.name, input: inp });
          record.loopDetector.recordToolUse(block.name, inp);
          if (
            (block.name === "Edit" || block.name === "Write" || block.name === "MultiEdit") &&
            typeof inp["file_path"] === "string"
          ) {
            record.modifiedFiles.add(inp["file_path"]);
            lastDigest?.files.push(inp["file_path"]);
          }
        }
      }
    }

    if (event.type === "user") {
      for (const block of event.message.content) {
        if (block.type !== "tool_result") continue;
        const text = extractToolResultText(block.content);
        record.estimatedContextTokens += estimateTokens(text);
        const toolMeta = record.pendingToolInputs.get(block.tool_use_id);
        record.pendingToolInputs.delete(block.tool_use_id);
        if (toolMeta) {
          const alert = record.loopDetector.recordToolResult({
            toolName: toolMeta.name,
            toolInput: toolMeta.input,
            isError: Boolean(block.is_error),
            resultText: text,
            maxRepeatErrors: routingCfg.loopMaxRepeatErrors,
          });
          if (alert) {
            this.pauseOnLoop(record, alert);
            return;
          }
        }
      }
    }

    if (event.type === "result") {
      if (record.activeCheckpointId !== undefined && existsSync(record.cwd)) {
        void this.checkpoints
          .refreshChangedFiles(record.cwd, record.activeCheckpointId)
          .catch(() => undefined);
      }

      // F06: Rekam pemakaian token & request (per turn/sesi/model/provider/hari)
      const inTokens = event.usage?.input_tokens ?? 0;
      const outTokens = event.usage?.output_tokens ?? 0;
      let observedModel = record.activeModel ?? record.model ?? "default";
      let observedContextWindow: number | undefined;
      let observedProvider: string | undefined;

      if (event.modelUsage) {
        const entries = Object.entries(event.modelUsage);
        if (entries.length > 0) {
          const [mKey, mVal] = entries[0]!;
          observedModel = mVal.canonicalModel ?? mKey ?? observedModel;
          observedContextWindow = mVal.contextWindow;
          observedProvider = mVal.provider;
        }
      }

      if (!event.is_error) {
        record.triedFallbackModels.clear();
        if (inTokens > 0 || outTokens > 0) {
          record.estimatedContextTokens = Math.max(
            inTokens + outTokens,
            record.estimatedContextTokens,
          );
          await this.usageTracker.recordUsage({
            sessionId: record.sessionId,
            modelId: observedModel,
            ...(observedProvider !== undefined ? { provider: observedProvider } : {}),
            inputTokens: inTokens,
            outputTokens: outTokens,
            requests: 1,
          });
        }
        await this.modelRouter.recordSuccess(observedModel, observedContextWindow);
      }

      // F10: Deteksi tidak ada progres file setelah N turn tool berturut-turut.
      const noProgressAlert = record.loopDetector.recordTurnFinished(
        routingCfg.loopMaxNoProgressTurns,
      );
      if (noProgressAlert) {
        this.pauseOnLoop(record, noProgressAlert);
        return;
      }

      if (record.pending.size === 0 && record.status !== "stopped") {
        record.status = "idle";
      }
    } else if (record.status === "idle") {
      record.status = "running";
    }
  }

  private async handleEngineError(record: SessionRecord, error?: unknown): Promise<void> {
    if (record.status === "stopped") return;
    const rawMsg =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Proses Claude SDK berhenti dengan error";

    // F07: Coba fallback otomatis dulu bila 429 / 5xx / timeout!
    const switched = await this.tryAutomaticFallback(record, rawMsg);
    if (switched) return;

    record.status = "error";
    record.lastActivityAt = this.now();
    const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, true);
    }
    const safeMsg = redactSecrets(rawMsg).slice(0, 400);
    this.emit(record, {
      type: "system",
      subtype: "permission_denied",
      tool_name: "claude-sdk",
      tool_use_id: "engine-error",
      message: safeMsg,
    });
  }

  private handleEngineDone(record: SessionRecord): void {
    if (record.status === "stopped" || record.status === "error" || record.fallbackInProgress) {
      return;
    }
    if (record.pending.size === 0 && record.status === "running") {
      record.status = "idle";
    }
    record.lastActivityAt = this.now();
  }

  private async handlePermissionRequest(
    record: SessionRecord,
    ctx: EnginePermissionContext,
    respond: PermissionResponder,
  ): Promise<void> {
    const policy = await this.safetyPolicies.getPolicy(record.cwd);
    const verdict = evaluateToolSafety(record.cwd, ctx.toolName, ctx.input, policy);

    if (verdict.decision === "deny") {
      const reason = verdict.reason ?? "Diblokir oleh kebijakan keamanan proyek.";
      this.emit(record, {
        type: "system",
        subtype: "permission_denied",
        tool_name: ctx.toolName,
        tool_use_id: ctx.toolUseID,
        message: reason,
      });
      respond({ behavior: "deny", message: reason });
      return;
    }

    if (verdict.decision === "allow" && !verdict.forceAsk) {
      respond({ behavior: "allow" });
      return;
    }

    const payload = buildPermissionPayload(ctx, verdict);
    const pendingRecord: pendingPermissionRecord = { payload, respond, settled: false };
    record.pending.set(ctx.toolUseID, pendingRecord);
    record.status = "waiting_approval";
    this.emit(record, { type: "permission_requested", payload });

    const onAbort = () => {
      if (!pendingRecord.settled) {
        this.settlePermission(
          record,
          ctx.toolUseID,
          { behavior: "deny", message: "Session stopped" },
          true,
        );
      }
    };
    if (ctx.signal.aborted) onAbort();
    else ctx.signal.addEventListener("abort", onAbort, { once: true });
  }

  private settlePermission(
    record: SessionRecord,
    toolUseID: string,
    decision: PermissionDecision,
    fromStop: boolean,
  ): void {
    const pending = record.pending.get(toolUseID);
    if (pending === undefined || pending.settled) return;
    pending.settled = true;
    record.pending.delete(toolUseID);
    this.emit(record, { type: "permission_resolved", toolUseID, decision });
    pending.respond(decision);
    if (record.pending.size === 0 && record.status === "waiting_approval") {
      record.status = fromStop ? "stopped" : "running";
    }
    record.lastActivityAt = this.now();
  }
}

export function buildPermissionPayload(
  ctx: EnginePermissionContext,
  verdict?: SafetyEvaluation,
): PermissionRequestPayload {
  const candidate: Record<string, unknown> = {
    toolName: ctx.toolName,
    input: toJsonObject(ctx.input),
    toolUseID: ctx.toolUseID,
    suggestions: verdict?.suppressAlwaysAllow ? [] : (ctx.suggestions ?? []),
    ...(ctx.title !== undefined ? { title: ctx.title } : {}),
    ...(ctx.displayName !== undefined ? { displayName: ctx.displayName } : {}),
    ...(ctx.description !== undefined ? { description: ctx.description } : {}),
    ...(ctx.blockedPath !== undefined ? { blockedPath: ctx.blockedPath } : {}),
    ...(ctx.defaultToNo !== undefined || verdict?.forceAsk
      ? { defaultToNo: verdict?.forceAsk ? true : ctx.defaultToNo }
      : {}),
    ...(ctx.suppressAlwaysAllowRule !== undefined || verdict?.suppressAlwaysAllow
      ? {
          suppressAlwaysAllowRule: verdict?.suppressAlwaysAllow
            ? true
            : ctx.suppressAlwaysAllowRule,
        }
      : {}),
    ...(ctx.decisionReason !== undefined ? { decisionReason: ctx.decisionReason } : {}),
    ...(ctx.agentID !== undefined ? { agentID: ctx.agentID } : {}),
    ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
    ...(verdict?.actionClass !== undefined ? { actionClass: verdict.actionClass } : {}),
    ...(verdict?.risk !== undefined ? { safetyRisk: verdict.risk } : {}),
    ...(verdict?.reason !== undefined ? { safetyReason: verdict.reason } : {}),
  };
  const parsed = permissionRequestPayloadSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  const fallback = permissionRequestPayloadSchema.safeParse({
    toolName: ctx.toolName,
    input: toJsonObject(ctx.input),
    toolUseID: ctx.toolUseID,
    suggestions: [],
  });
  if (!fallback.success) {
    throw validationError("Payload permission tidak valid");
  }
  return fallback.data;
}
