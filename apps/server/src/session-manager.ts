import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import {
  parseCliEvent,
  permissionRequestPayloadSchema,
  type ActiveSkillSelection,
  type CheckpointSummary,
  type CompactionRecord,
  type CompactSessionResult,
  type ImageAttachment,
  type ListSessionArtifactsResult,
  type ListTransparentLogsResult,
  type LoopAlert,
  type PermissionDecision,
  type PermissionRequestPayload,
  type RestoreCheckpointResult,
  type RewindMode,
  type RewindSessionResult,
  type RunSubagentInput,
  type RunSubagentResult,
  type SessionArtifact,
  type SessionArtifactContentResult,
  type SessionContextState,
  type SessionEventEnvelope,
  type SessionEventHandler,
  type SessionHistoryEntry,
  type SessionPermissionMode,
  type SessionSkillState,
  type SessionStatus,
  type SessionSummary,
  type SkillOverrideInput,
  type SpawnAgentInput,
  type SpawnAgentResult,
  type StartSessionInput,
  type TransparentLogEntry,
  type TransparentLogKind,
  type VerifyRunResult,
} from "@claude-gui/shared";
import {
  condenseSubagentSummary,
  DEFAULT_SUBAGENT_MAX_DEPTH,
  DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS,
  isToolAllowedByAllowlist,
  listAgentDefinitions,
  resolveAgentModel,
} from "./agent-manager.js";
import {
  selectSkillForTask,
  SkillFeedbackStore,
  type SmallModelSkillRanker,
} from "./skill-selector.js";
import { SwarmManager } from "./swarm-manager.js";
import {
  AutoLearnManager,
  isUserCorrectionMessage,
  type ReflectionModelCaller,
} from "./auto-learn-manager.js";
import {
  SkillSpectorGate,
  type SkillSpectorExecutor,
} from "./skillspector-gate.js";
import {
  SkillDiscoveryManager,
  type FetchLike,
} from "./skill-discovery-manager.js";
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
import { isPlanModeMutatingCall, QualityManager } from "./quality-manager.js";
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
  createAgentToolExecutor,
  createBuiltinToolsExecutor,
  createColonyNativeEngine,
  createCompositeToolExecutor,
  createMcpBridge,
  createRouterStreamProvider,
  createSkillToolExecutor,
  createSqliteTranscriptStore,
  extractTextFromColonyBlocks,
  persistedMessagesToHistoryEntries,
  type ColonyToolExecutor,
  type ColonyTranscriptStore,
} from "./colony-engine/index.js";
import { SessionStore } from "./session-store.js";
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
  createdAt?: string;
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
  /** True hanya sejak prompt user/retry dikirim sampai result/error/stop penutupnya. */
  hasActiveTurn: boolean;
  turnCount: number;
  activeCheckpointId?: string;
  turns: TurnMarker[];

  /* P1: Usage, Routing/Fallback, Context Compaction & Loop Detection */
  activeModel?: string;
  /** Budget konteks sesi yang dibekukan saat sesi dibuat (tidak ikut model kanonik SDK). */
  contextBudget?: number;
  /** Antrean serial pemrosesan pesan SDK per sesi agar urutan event tidak terbalik. */
  sdkQueue: Promise<void>;
  estimatedContextTokens: number;
  compactionCount: number;
  lastCompactedAt?: string;
  compactedSummary?: string;
  priorSdkSessionIds: string[];
  compactions: CompactionRecord[];
  modifiedFiles: Set<string>;
  turnDigests: TurnDigest[];
  lastTurnPrompt?: string;
  lastFallbackNotice?: string;
  triedFallbackModels: Set<string>;
  fallbackInProgress: boolean;
  pendingToolInputs: Map<string, { name: string; input: Record<string, unknown> }>;
  loopDetector: LoopDetector;
  loopAlert: LoopAlert | null;

  /* P2: Auto-Verify & Quality tracking */
  turnEditedFiles: Set<string>;
  verifyRetryCount: number;
  lastVerification: VerifyRunResult | null;

  /* P3: Transparent Logs & Timings */
  transparentLogs: TransparentLogEntry[];
  turnStartMs?: number;
  toolStartTimes: Map<string, number>;

  /* Intelligence Tahap 1 & 2: allowed-tools per turn, subagents aktif, auto skill selection */
  turnAllowedTools?: string[];
  activeSubagentEngines: Set<SdkEngine>;
  autoSelectSkills: boolean;
  activeSkillSelection: ActiveSkillSelection | null;
  forcedSkill: string | null;
  rejectedSkills: Set<string>;
  turnToolSequence: string[];

  /* Per-session Artifacts (Antigravity-style: dokumen .md/.mdx yang dibuat/diedit di sesi ini) */
  artifacts: Map<string, { path: string; title: string; updatedAt: string }>;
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
  meta?: {
    sessionId?: string;
    isSubagent?: boolean;
  },
) => SdkEngine;

export type CompactionSummarizer = (input: {
  system: string;
  prompt: string;
  model?: string;
  maxTokens?: number;
}) => Promise<string | null>;

export interface SessionManagerDeps {
  config: ServerConfig;
  createEngine?: EngineFactory;
  compactionSummarizer?: CompactionSummarizer;
  cwdExists?: (cwd: string) => Promise<boolean>;
  now?: () => string;
  checkpoints?: CheckpointManager;
  safetyPolicies?: SafetyPolicyStore;
  usageTracker?: UsageTracker;
  modelRouter?: ModelRouter;
  qualityManager?: QualityManager;
  skillFeedback?: SkillFeedbackStore;
  smallModelSkillRanker?: SmallModelSkillRanker;
  globalSkillDirs?: string[];
  swarmBackoffBaseMs?: number;
  autoLearn?: AutoLearnManager;
  autoLearnBaseDir?: string;
  reflectionModelCaller?: ReflectionModelCaller;
  autoLearnNow?: () => Date;
  skillSpector?: SkillSpectorGate;
  skillSpectorExecutor?: SkillSpectorExecutor;
  skillDiscovery?: SkillDiscoveryManager;
  skillDiscoveryBaseDir?: string;
  skillDiscoveryFetch?: FetchLike;
  /**
   * Registry sesi persisten. Bila diinjeksikan, selalu dipakai.
   * Bila absen: dibuat dari sessionDbFile/config HANYA untuk server nyata
   * (createEngine tidak diinjeksikan) agar unit test dengan fake engine
   * tetap murni in-memory dan tidak menyentuh database pengguna.
   */
  sessionStore?: SessionStore;
  sessionDbFile?: string;
}

interface DefaultEngineFactoryContext {
  getTranscriptStore: () => ColonyTranscriptStore | undefined;
  runSubagent?: (sessionId: string, input: SpawnAgentInput) => Promise<SpawnAgentResult>;
  globalSkillDirs?: string[];
}

const defaultEngineFactory = (
  config: ServerConfig,
  ctx?: DefaultEngineFactoryContext,
): EngineFactory => (input, hooks, meta) => {
  const engineOpts = {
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
  };
  const engineHooks = {
    onMessage: (message: unknown) => hooks.onMessage(message),
    onError: (error: unknown) => hooks.onError(error),
    onDone: () => hooks.onDone(),
    onPermissionRequest: (permCtx: EnginePermissionContext, respond: PermissionResponder) =>
      hooks.onPermissionRequest(permCtx, respond),
    ...(hooks.preToolUseGuard !== undefined
      ? { preToolUseGuard: hooks.preToolUseGuard }
      : {}),
  };
  if (config.engineMode === "native") {
    const toolExecutors: ColonyToolExecutor[] = [
      createBuiltinToolsExecutor(),
      createSkillToolExecutor(
        ctx?.globalSkillDirs !== undefined ? { skillDirs: ctx.globalSkillDirs } : {},
      ),
    ];
    if (meta?.sessionId && !meta.isSubagent && ctx?.runSubagent) {
      const parentSessionId = meta.sessionId;
      const runSub = ctx.runSubagent;
      toolExecutors.push(
        createAgentToolExecutor({
          runAgent: (req) => runSub(parentSessionId, req),
        }),
      );
    }
    toolExecutors.push(
      createMcpBridge({
        cwd: input.cwd,
        settingsFile: config.settingsFile,
      }),
    );
    const transcriptStore = !meta?.isSubagent ? ctx?.getTranscriptStore() : undefined;
    return createColonyNativeEngine(engineOpts, engineHooks, {
      provider: createRouterStreamProvider({ settingsFile: config.settingsFile }),
      tools: createCompositeToolExecutor(toolExecutors),
      ...(transcriptStore !== undefined ? { transcriptStore } : {}),
      ...(meta?.sessionId && !meta.isSubagent ? { transcriptSessionId: meta.sessionId } : {}),
    });
  }
  return createSdkEngine(engineOpts, engineHooks);
};

function formatCompactedSystemPrompt(summary: string): string {
  return summary.includes("COMPACTED SESSION CONTEXT")
    ? summary
    : `=== COMPACTED SESSION CONTEXT ===\n\n${summary}`;
}

function isoNow(): string {
  return new Date().toISOString();
}

function isArtifactMarkdownPath(filePath: string): boolean {
  return /\.mdx?$/i.test(filePath.trim());
}

function prettifyArtifactTitle(filePath: string): string {
  const base = basename(filePath).replace(/\.mdx?$/i, "");
  if (!base) return "Artifact";
  if (/^[A-Z0-9_-]+$/.test(base) && base.length <= 16) return base;
  return base
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

async function resolveArtifactTitle(absPath: string): Promise<string> {
  if (existsSync(absPath)) {
    try {
      const content = (await readFile(absPath, "utf8")).slice(0, 4096);
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const m = /^#{1,3}\s+(.+?)\s*#*$/.exec(line);
        if (m && m[1]?.trim()) {
          return m[1].trim().slice(0, 120);
        }
        break;
      }
    } catch {
      // abaikan: pakai fallback nama berkas
    }
  }
  return prettifyArtifactTitle(absPath);
}

function artifactRelativePath(cwd: string, absPath: string): string {
  const resolvedCwd = resolve(cwd);
  const rel = relative(resolvedCwd, absPath);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.replace(/\\/g, "/");
  }
  return basename(absPath);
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

const PLAN_MODE_SYSTEM_INSTRUCTION =
  "Plan Mode is active (strictly read-only). Explore the codebase, output a clear plan (steps, files, risks), and wait for user approval. Do NOT modify files or run mutating commands.";

export class SessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly globalListeners = new Set<SessionEventHandler>();
  private readonly backfilledContextSessions = new Set<string>();
  private readonly config: ServerConfig;
  private readonly createEngine: EngineFactory;
  private readonly cwdExists: (cwd: string) => Promise<boolean>;
  private readonly now: () => string;
  readonly checkpoints: CheckpointManager;
  readonly safetyPolicies: SafetyPolicyStore;
  readonly usageTracker: UsageTracker;
  readonly modelRouter: ModelRouter;
  readonly qualityManager: QualityManager;
  readonly skillFeedback: SkillFeedbackStore;
  readonly swarms: SwarmManager;
  readonly autoLearn: AutoLearnManager;
  readonly skillSpector: SkillSpectorGate;
  readonly skillDiscovery: SkillDiscoveryManager;
  private readonly smallModelSkillRanker?: SmallModelSkillRanker;
  private readonly globalSkillDirs?: string[];
  private readonly compactionSummarizer?: CompactionSummarizer;
  private readonly sessionStore: SessionStore | undefined;
  private readonly transcriptStore: ColonyTranscriptStore | undefined;
  private readonly lastPersistAt = new Map<string, number>();

  constructor(deps: SessionManagerDeps) {
    this.config = deps.config;
    this.now = deps.now ?? isoNow;
    this.sessionStore =
      deps.sessionStore ??
      (deps.sessionDbFile !== undefined
        ? new SessionStore(deps.sessionDbFile)
        : deps.createEngine
          ? undefined
          : new SessionStore(this.config.sessionDbFile));
    this.transcriptStore =
      this.sessionStore !== undefined
        ? createSqliteTranscriptStore(this.sessionStore, this.now)
        : undefined;
    this.createEngine =
      deps.createEngine ??
      defaultEngineFactory(deps.config, {
        getTranscriptStore: () => this.transcriptStore,
        runSubagent: (sid, req) => this.spawnAgent(sid, req),
        ...(deps.globalSkillDirs !== undefined ? { globalSkillDirs: deps.globalSkillDirs } : {}),
      });
    this.cwdExists =
      deps.cwdExists ??
      (async (cwd) => {
        try {
          return (await stat(cwd)).isDirectory();
        } catch {
          return false;
        }
      });
    this.checkpoints = deps.checkpoints ?? new CheckpointManager();
    this.safetyPolicies = deps.safetyPolicies ?? new SafetyPolicyStore();
    this.usageTracker = deps.usageTracker ?? new UsageTracker();
    this.modelRouter = deps.modelRouter ?? new ModelRouter(this.usageTracker);
    this.qualityManager = deps.qualityManager ?? new QualityManager();
    this.skillFeedback = deps.skillFeedback ?? new SkillFeedbackStore();
    this.swarms = new SwarmManager({
      config: this.config,
      createEngine: this.createEngine,
      checkpoints: this.checkpoints,
      safetyPolicies: this.safetyPolicies,
      usageTracker: this.usageTracker,
      modelRouter: this.modelRouter,
      qualityManager: this.qualityManager,
      ...(deps.swarmBackoffBaseMs !== undefined ? { backoffBaseMs: deps.swarmBackoffBaseMs } : {}),
    });
    // Saat test menyuntikkan mock createEngine tanpa reflectionModelCaller/autoLearn,
    // jangan membajak mock engine milik sesi utama untuk refleksi background.
    const effectiveReflectionCaller: ReflectionModelCaller | undefined =
      deps.reflectionModelCaller ?? (deps.createEngine ? async () => [] : undefined);
    this.autoLearn =
      deps.autoLearn ??
      new AutoLearnManager({
        ...(deps.autoLearnBaseDir !== undefined ? { baseDir: deps.autoLearnBaseDir } : {}),
        createEngine: this.createEngine,
        qualityManager: this.qualityManager,
        modelRouter: this.modelRouter,
        ...(effectiveReflectionCaller !== undefined
          ? { reflectionModelCaller: effectiveReflectionCaller }
          : {}),
        ...(deps.autoLearnNow !== undefined ? { now: deps.autoLearnNow } : {}),
      });
    this.skillSpector =
      deps.skillSpector ??
      new SkillSpectorGate({
        ...(deps.skillDiscoveryBaseDir !== undefined ? { baseDir: deps.skillDiscoveryBaseDir } : {}),
        ...(deps.skillSpectorExecutor !== undefined ? { executor: deps.skillSpectorExecutor } : {}),
        modelRouter: this.modelRouter,
      });
    this.skillDiscovery =
      deps.skillDiscovery ??
      new SkillDiscoveryManager({
        ...(deps.skillDiscoveryBaseDir !== undefined ? { baseDir: deps.skillDiscoveryBaseDir } : {}),
        skillSpector: this.skillSpector,
        ...(deps.skillDiscoveryFetch !== undefined ? { fetchFn: deps.skillDiscoveryFetch } : {}),
      });
    // Cek kesehatan SkillSpector secara non-blocking saat startup (hanya di server nyata)
    if (!deps.createEngine) {
      void this.skillSpector.checkHealth().catch(() => undefined);
    }
    if (deps.smallModelSkillRanker !== undefined) {
      this.smallModelSkillRanker = deps.smallModelSkillRanker;
    }
    if (deps.globalSkillDirs !== undefined) {
      this.globalSkillDirs = deps.globalSkillDirs;
    }
    if (deps.compactionSummarizer !== undefined) {
      this.compactionSummarizer = deps.compactionSummarizer;
    }
    if (this.sessionStore !== undefined) {
      this.restorePersistedSessions();
    }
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
    let engineRef: SdkEngine | undefined;
    const isStaleEngine = () => engineRef !== undefined && record.engine !== engineRef;
    const engine = this.createEngine(
      { ...baseInput, cwd: record.cwd },
      {
        onMessage: (message) => {
          if (isStaleEngine()) return;
          // Serial per sesi: handler async tidak boleh balapan (seq & status
          // bisa terbalik, mis. stream_event telat menghidupkan "running"
          // setelah result menyelesaikan turn).
          record.sdkQueue = record.sdkQueue
            .then(() => {
              if (isStaleEngine()) return;
              return this.handleSdkMessage(record, message);
            })
            .catch(() => undefined);
        },
        onError: (error) => {
          if (isStaleEngine()) return;
          void this.handleEngineError(record, error);
        },
        onDone: () => {
          if (isStaleEngine()) return;
          this.handleEngineDone(record);
        },
        onPermissionRequest: (ctx, respond) => {
          if (isStaleEngine()) return;
          void this.handlePermissionRequest(record, ctx, respond);
        },
        preToolUseGuard: async (toolName, input) => {
          // 1. Plan Mode read-only enforcement (nol aksi mutasi sebelum disetujui)
          if (record.permissionMode === "plan" && isPlanModeMutatingCall(toolName, input)) {
            const reason =
              "Mode Plan aktif (read-only): aksi pengubah file atau perintah shell mutating diblokir sampai rencana disetujui.";
            this.emit(record, {
              type: "system",
              subtype: "permission_denied",
              tool_name: toolName,
              tool_use_id: `plan-guard-${Date.now()}`,
              message: reason,
            });
            return { decision: "deny", actionClass: "write", reason, suppressAlwaysAllow: true };
          }

          // 1b. Pembatasan allowed-tools sementara (mis. dari custom slash command)
          if (
            record.turnAllowedTools &&
            record.turnAllowedTools.length > 0 &&
            !isToolAllowedByAllowlist(toolName, record.turnAllowedTools)
          ) {
            const reason = `Perintah ini hanya mengizinkan tool [${record.turnAllowedTools.join(", ")}]; "${toolName}" diblokir.`;
            this.emit(record, {
              type: "system",
              subtype: "permission_denied",
              tool_name: toolName,
              tool_use_id: `cmd-tools-${Date.now()}`,
              message: reason,
            });
            return { decision: "deny", actionClass: "write", reason, suppressAlwaysAllow: true };
          }

          // 2. Safety Guardrails (Sandbox, Secret Protection, Dangerous Patterns, Project Rules)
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
            return verdict;
          }

          // 3. User Hooks: before_tool (exit non-zero memblokir; stdout disuntikkan sebagai konteks)
          if (existsSync(record.cwd)) {
            const filePath =
              typeof input["file_path"] === "string"
                ? input["file_path"]
                : typeof input["path"] === "string"
                  ? input["path"]
                  : undefined;
            const hookRes = await this.qualityManager.runHooks("before_tool", {
              cwd: record.cwd,
              toolName,
              ...(filePath !== undefined ? { filePath } : {}),
            });
            if (hookRes.blocked) {
              const reason = hookRes.blockReason ?? "Diblokir oleh before_tool hook.";
              this.emit(record, {
                type: "system",
                subtype: "permission_denied",
                tool_name: toolName,
                tool_use_id: `hook-${Date.now()}`,
                message: reason,
              });
              return { ...verdict, decision: "deny", reason };
            }
            if (hookRes.injectedText) {
              return { ...verdict, additionalContext: hookRes.injectedText };
            }
          }

          return verdict;
        },
      },
      { sessionId: record.sessionId },
    );
    engineRef = engine;
    return engine;
  }

  /**
   * Hidupkan ulang engine untuk sesi berstatus stopped/error saat user mengirim
   * pesan baru. Memakai resumeSessionId bila ada agar riwayat percakapan tetap
   * terbawa tanpa meng-generate ulang jawaban lama.
   */
  private respawnEngineForRecord(record: SessionRecord): void {
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    const model = record.activeModel ?? record.model;
    const carryPrompt =
      record.sdkSessionId === undefined && record.turnDigests.length > 0
        ? this.buildCarryoverSystemPrompt(record)
        : record.compactedSummary !== undefined
          ? formatCompactedSystemPrompt(record.compactedSummary)
          : undefined;
    const nextInput: StartSessionInput = {
      ...record.startInput,
      ...(model !== undefined ? { model } : {}),
      ...(record.permissionMode !== undefined ? { permissionMode: record.permissionMode } : {}),
      resumeSessionId: record.sdkSessionId,
      ...(carryPrompt !== undefined ? { systemPrompt: carryPrompt } : {}),
    };
    record.startInput = nextInput;
    record.engine = this.spawnEngineForRecord(record, nextInput);
    record.running = true;
    record.hasActiveTurn = false;
    record.status = "idle";
    record.engine.start();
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
    this.persistRecord(record, true);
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

    // Komposisi systemPrompt: instruksi bawaan + CLAUDE.md/AGENTS.md + Cross-Session Memory + Lean Context + Plan Mode
    const promptParts: string[] = [];
    if (input.systemPrompt) promptParts.push(input.systemPrompt);

    if (input.permissionMode === "plan") {
      promptParts.push(PLAN_MODE_SYSTEM_INSTRUCTION);
    }

    if (existsSync(cwd)) {
      const [ctxBlock, memBlock, routingCfg] = await Promise.all([
        this.qualityManager.buildContextFilesPromptBlock(cwd).catch(() => ""),
        this.qualityManager.buildMemoryPromptBlock(cwd).catch(() => ""),
        this.modelRouter.getConfig(),
        this.autoLearn.markActiveLearningsUsed(cwd).catch(() => 0),
      ]);
      if (ctxBlock) promptParts.push(ctxBlock);
      if (memBlock) promptParts.push(memBlock);
      if (routingCfg.leanContextEnabled && !input.systemPrompt) {
        const repoMap = await buildCompactRepoMap(cwd, 45).catch(() => "");
        if (repoMap) {
          promptParts.push(
            "Be concise to save context. Read targeted file ranges instead of whole large files, and prefer small targeted edits.\nProject layout:\n" +
              repoMap,
          );
        }
      }
    }

    const effectiveSystemPrompt = promptParts.length > 0 ? promptParts.join("\n\n") : undefined;

    const startInput: StartSessionInput = {
      ...input,
      cwd,
      ...(effectiveSystemPrompt !== undefined ? { systemPrompt: effectiveSystemPrompt } : {}),
    };

    const record = this.createRecordShell({
      sessionId,
      cwd,
      startInput,
      status: "idle",
      model: input.model,
      permissionMode: input.permissionMode,
      title: input.name,
      estimatedContextTokens: effectiveSystemPrompt ? estimateTokens(effectiveSystemPrompt) : 0,
    });

    const engine = this.spawnEngineForRecord(record);
    record.engine = engine;
    this.sessions.set(sessionId, record);
    // Bekukan budget konteks sesi dari model awal sesi. Model kanonik SDK
    // per-turn (mis. top-models → meta/* via 9Router) tidak boleh mengubahnya.
    record.contextBudget = await this.modelRouter.getEffectiveContextBudget(input.model);
    this.persistRecord(record, true);
    engine.start();
    record.running = true;
    return { sessionId, cwd };
  }

  /**
   * Kerangka SessionRecord kosong (tanpa engine nyata). Engine placeholder
   * no-op dipakai untuk sesi stopped/error hasil restore; pemanggil yang
   * men-spawn engine menimpanya sebelum dipakai.
   */
  private createRecordShell(args: {
    sessionId: string;
    cwd: string;
    startInput: StartSessionInput;
    status: SessionStatus;
    lastActivityAt?: string;
    createdAt?: string;
    sdkSessionId?: string | undefined;
    title?: string | undefined;
    model?: string | undefined;
    permissionMode?: SessionSummary["permissionMode"] | undefined;
    estimatedContextTokens?: number | undefined;
    contextBudget?: number | undefined;
    compactionCount?: number | undefined;
    lastCompactedAt?: string | undefined;
    compactedSummary?: string | undefined;
    priorSdkSessionIds?: string[] | undefined;
    compactions?: CompactionRecord[] | undefined;
  }): SessionRecord {
    const ts = this.now();
    return {
      sessionId: args.sessionId,
      cwd: args.cwd,
      ...(args.sdkSessionId !== undefined ? { sdkSessionId: args.sdkSessionId } : {}),
      ...(args.model !== undefined ? { model: args.model, activeModel: args.model } : {}),
      ...(args.permissionMode !== undefined ? { permissionMode: args.permissionMode } : {}),
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.contextBudget !== undefined ? { contextBudget: args.contextBudget } : {}),
      sdkQueue: Promise.resolve(),
      createdAt: args.createdAt ?? ts,
      startInput: args.startInput,
      status: args.status,
      lastActivityAt: args.lastActivityAt ?? ts,
      seq: 0,
      log: [],
      listeners: new Set<SessionEventHandler>(),
      pending: new Map<string, pendingPermissionRecord>(),
      engine: {
        start() {},
        pushUserText() {},
        stop() {},
      },
      running: false,
      hasActiveTurn: false,
      turnCount: 0,
      turns: [],
      estimatedContextTokens: args.estimatedContextTokens ?? 0,
      compactionCount: args.compactionCount ?? 0,
      ...(args.lastCompactedAt !== undefined ? { lastCompactedAt: args.lastCompactedAt } : {}),
      ...(args.compactedSummary !== undefined ? { compactedSummary: args.compactedSummary } : {}),
      priorSdkSessionIds: args.priorSdkSessionIds ? [...args.priorSdkSessionIds] : [],
      compactions: args.compactions ? [...args.compactions] : [],
      modifiedFiles: new Set<string>(),
      turnDigests: [],
      triedFallbackModels: new Set<string>(),
      fallbackInProgress: false,
      pendingToolInputs: new Map(),
      loopDetector: new LoopDetector(),
      loopAlert: null,
      turnEditedFiles: new Set<string>(),
      verifyRetryCount: 0,
      lastVerification: null,
      transparentLogs: [],
      toolStartTimes: new Map<string, number>(),
      activeSubagentEngines: new Set<SdkEngine>(),
      autoSelectSkills: true,
      activeSkillSelection: null,
      forcedSkill: null,
      rejectedSkills: new Set<string>(),
      turnToolSequence: [],
      artifacts: new Map(),
    };
  }

  /** Tulis metadata sesi ke SQLite. Throttle 500ms kecuali force; kegagalan ditelan. */
  private persistRecord(record: SessionRecord, force = false): void {
    const store = this.sessionStore;
    if (store === undefined) return;
    const t = Date.now();
    if (!force) {
      const last = this.lastPersistAt.get(record.sessionId) ?? 0;
      if (t - last < 500) return;
    }
    this.lastPersistAt.set(record.sessionId, t);
    try {
      store.upsertSession({
        sessionId: record.sessionId,
        ...(record.sdkSessionId !== undefined ? { sdkSessionId: record.sdkSessionId } : {}),
        cwd: record.cwd,
        ...(record.title !== undefined ? { title: record.title } : {}),
        ...((record.activeModel ?? record.model) !== undefined
          ? { model: record.activeModel ?? record.model }
          : {}),
        ...(record.permissionMode !== undefined ? { permissionMode: record.permissionMode } : {}),
        ...(record.startInput.effort !== undefined ? { effort: record.startInput.effort } : {}),
        ...(record.contextBudget !== undefined ? { contextBudget: record.contextBudget } : {}),
        estimatedContextTokens: Math.max(0, Math.round(record.estimatedContextTokens)),
        compactionCount: Math.max(0, Math.round(record.compactionCount)),
        ...(record.lastCompactedAt !== undefined
          ? { lastCompactedAt: record.lastCompactedAt }
          : {}),
        ...(record.compactedSummary !== undefined
          ? { compactedSummary: record.compactedSummary }
          : {}),
        ...(record.priorSdkSessionIds.length > 0
          ? { priorSdkSessionIds: [...record.priorSdkSessionIds] }
          : {}),
        status: record.status,
        lastActivityAt: record.lastActivityAt,
        createdAt: record.createdAt ?? record.lastActivityAt,
      });
    } catch {
      // persistence best-effort: jangan pernah menggagalkan operasi sesi.
    }
  }

  /**
   * Muat registry sesi dari SQLite saat startup. Sesi yang sebelumnya
   * idle/running/waiting_approval di-respawn dengan resume ke
   * sdkSessionId (status dipulihkan sebagai idle karena proses lama mati);
   * sesi stopped/error dipulihkan tanpa engine agar history tetap terbaca.
   * Cwd yang sudah tidak ada tidak di-spawn dan diturunkan menjadi stopped.
   */
  private restorePersistedSessions(): void {
    const store = this.sessionStore;
    if (store === undefined) return;
    let rows;
    try {
      rows = store.listSessions();
    } catch {
      return;
    }
    const validStatuses = new Set<string>(["idle", "running", "waiting_approval", "stopped", "error"]);
    const validModes = new Set<string>([
      "manual", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions", "default",
    ]);
    const validEfforts = new Set<string>(["low", "medium", "high", "xhigh", "max"]);
    for (const row of rows) {
      if (typeof row.cwd !== "string" || row.cwd === "") continue;
      if (this.sessions.has(row.sessionId)) continue;
      const persistedStatus = validStatuses.has(row.status) ? row.status : "idle";
      const resumable =
        persistedStatus === "idle" || persistedStatus === "running" || persistedStatus === "waiting_approval";
      const mode =
        row.permissionMode !== undefined && validModes.has(row.permissionMode)
          ? row.permissionMode
          : undefined;
      const effort =
        row.effort !== undefined && validEfforts.has(row.effort) ? row.effort : undefined;
      const restoredModel =
        row.model !== undefined && row.model.trim() !== "" && row.model !== "<synthetic>"
          ? row.model
          : undefined;
      const startInput: StartSessionInput = {
        cwd: row.cwd,
        ...(restoredModel !== undefined ? { model: restoredModel } : {}),
        ...(effort !== undefined ? { effort } : {}),
        ...(mode !== undefined ? { permissionMode: mode } : {}),
        ...(row.sdkSessionId !== undefined ? { resumeSessionId: row.sdkSessionId } : {}),
        ...(row.title !== undefined ? { name: row.title } : {}),
        ...(row.compactedSummary !== undefined
          ? { systemPrompt: formatCompactedSystemPrompt(row.compactedSummary) }
          : {}),
      };
      const canRespawn = resumable && existsSync(row.cwd);
      const persistedCompactions = store.listCompactions(row.sessionId);
      const record = this.createRecordShell({
        sessionId: row.sessionId,
        cwd: row.cwd,
        startInput,
        status: canRespawn ? "idle" : resumable ? "stopped" : (persistedStatus as SessionStatus),
        lastActivityAt: row.lastActivityAt,
        createdAt: row.createdAt,
        sdkSessionId: row.sdkSessionId,
        title: row.title,
        model: restoredModel,
        permissionMode: mode,
        contextBudget: row.contextBudget,
        estimatedContextTokens: row.estimatedContextTokens,
        compactionCount: row.compactionCount,
        lastCompactedAt: row.lastCompactedAt,
        compactedSummary: row.compactedSummary,
        priorSdkSessionIds: row.priorSdkSessionIds,
        compactions: persistedCompactions,
      });
      this.sessions.set(row.sessionId, record);
      for (const art of store.listArtifacts(row.sessionId)) {
        record.artifacts.set(art.path, {
          path: art.path,
          title: art.title,
          updatedAt: art.updatedAt,
        });
      }
      if (canRespawn) {
        try {
          const engine = this.spawnEngineForRecord(record);
          record.engine = engine;
          engine.start();
          record.running = true;
        } catch {
          record.status = "error";
          record.running = false;
        }
      }
      this.persistRecord(record, true);
    }
  }

  /** Tutup store SQLite (dipanggil saat server ditutup). Idempoten. */
  close(): void {
    try {
      this.sessionStore?.close();
    } catch {
      // abaikan
    }
  }

  async sendMessage(
    sessionId: string,
    text: string,
    attachments?: string[],
    modelOverride?: string,
    images?: ImageAttachment[],
    allowedTools?: string[],
    explicitSkill?: string,
  ): Promise<{ accepted: boolean; queued?: boolean; checkpointId?: string; selectedModel?: string }> {
    const record = this.getRecord(sessionId);
    const needsRespawn =
      record.status === "stopped" || record.status === "error" || !record.running;
    if (needsRespawn && !(await this.cwdExists(record.cwd))) {
      throw conflictError(`Folder proyek sesi tidak lagi tersedia: ${record.cwd}`);
    }
    if (allowedTools && allowedTools.length > 0) {
      record.turnAllowedTools = [...allowedTools];
    } else {
      delete record.turnAllowedTools;
    }

    // Validasi lampiran gambar (maks 6 gambar, maks 10 MB per gambar)
    const cleanImages = (images ?? []).slice(0, 6);
    for (const img of cleanImages) {
      if (img.sizeBytes > 10 * 1024 * 1024) {
        throw validationError(`Gambar "${img.name}" melebihi batas ukuran 10 MB.`);
      }
    }

    // F06: Cek hard limit kuota harian sebelum kirim pesan.
    const usage = await this.usageTracker.getSummary();
    if (usage.hardLimitReached) {
      throw conflictError(
        "Hard limit kuota harian tercapai. Naikkan batas di Settings → Usage & Routing untuk melanjutkan.",
      );
    }

    const busy =
      !needsRespawn && (record.status === "running" || record.status === "waiting_approval");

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
          `Workspace Sandbox: lampiran "${attPath}" berada di luar folder proyek.`,
        );
      }
      if (!policy.allowSecretFiles && isSecretFilePath(attPath)) {
        throw validationError(
          `Secret Protection: file sensitif "${attPath}" tidak boleh dikirim ke model.`,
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
    const previousActiveSkill = record.activeSkillSelection?.skillName ?? undefined;
    record.turnToolSequence = [];

    // Trigger Auto-Learn bila user mengoreksi agent pada turn lanjutan (non-blocking)
    if (record.turnCount > 0 && isUserCorrectionMessage(safeText) && existsSync(record.cwd)) {
      this.autoLearn.scheduleReflection({
        sessionId,
        cwd: record.cwd,
        trigger: "user_correction",
        userCorrection: safeText,
        ...(record.lastTurnPrompt ? { summary: `Prior request: ${record.lastTurnPrompt}` } : {}),
        ...(record.activeCheckpointId ? { checkpointId: record.activeCheckpointId } : {}),
        ...(previousActiveSkill ? { activeSkillName: previousActiveSkill } : {}),
        onLog: (title, payload) => {
          this.appendLog(record, { kind: "hook", title, payload });
        },
      });
    }

    const parts: string[] = [];

    // Auto Skill Selection (progressive disclosure): explicit /skill:<name> selalu menang
    const inlineExplicitMatch = /<<<BEGIN @skill:([^>]+)>>>/.exec(safeText);
    if (inlineExplicitMatch && inlineExplicitMatch[1]) {
      const explicitName = inlineExplicitMatch[1].trim();
      record.activeSkillSelection = {
        skillName: explicitName,
        reason: `Dipanggil secara eksplisit (/skill:${explicitName})`,
        score: 1,
        method: "explicit",
        noMatch: false,
        suggestDiscovery: false,
        tokensLoaded: estimateTokens(safeText),
        tokenBudget: 3000,
        candidates: [{ name: explicitName, score: 1, reason: "Invokasi eksplisit", method: "explicit" }],
        taskQuery: safeText.slice(0, 200),
      };
    } else if (
      existsSync(record.cwd) &&
      (record.autoSelectSkills || explicitSkill || record.forcedSkill)
    ) {
      try {
        const outcome = await selectSkillForTask(
          {
            cwd: record.cwd,
            prompt: safeText,
            ...(explicitSkill !== undefined ? { explicitSkill } : {}),
            forcedSkill: record.forcedSkill,
            rejectedSkills: record.rejectedSkills,
          },
          {
            config: this.config,
            ...(this.globalSkillDirs !== undefined ? { globalSkillDirs: this.globalSkillDirs } : {}),
            ...(this.smallModelSkillRanker !== undefined
              ? { smallModelRanker: this.smallModelSkillRanker }
              : {}),
          },
        );
        record.activeSkillSelection = outcome.selection;
        if (outcome.promptBlock) {
          parts.push(outcome.promptBlock);
        }
      } catch {
        // Degradasi lembut bila pembacaan skill gagal
      }
    }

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
    // Budget sesi yang dibekukan dipakai agar denominator tidak melonjak antar-turn.
    const effectiveBudget =
      record.contextBudget ??
      (await this.modelRouter.getEffectiveContextBudget(chosen.modelId ?? record.activeModel));
    const nextEstimated = record.estimatedContextTokens + estimateTokens(promptText);
    const usagePct = Math.round((nextEstimated / effectiveBudget) * 100);
    let compacted = false;
    if (usagePct >= routingCfg.autoCompactThresholdPct && record.turnDigests.length >= 2) {
      await this.compactSession(sessionId);
      compacted = true;
    }

    if (shouldSwapModel && chosen.modelId) {
      this.swapEngineModel(record, chosen.modelId);
      record.running = true;
      record.hasActiveTurn = false;
      record.status = "idle";
    } else if (needsRespawn && !compacted) {
      this.respawnEngineForRecord(record);
    }
    // Pilihan model eksplisit user per pesan membekukan ulang budget sesi.
    if (modelOverride && chosen.modelId === modelOverride) {
      record.contextBudget = await this.modelRouter.getEffectiveContextBudget(chosen.modelId);
    }
    if (chosen.modelId && !record.activeModel) {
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

    record.turnStartMs = Date.now();
    this.appendLog(record, {
      kind: "request",
      title: `User prompt (${promptText.length} chars${cleanImages.length > 0 ? `, ${cleanImages.length} image(s)` : ""})`,
      ...(record.activeModel !== undefined ? { model: record.activeModel } : {}),
      payload: {
        prompt: promptText.slice(0, 4000),
        attachments: safeRefPaths,
        images: cleanImages.map((img) => ({
          name: img.name,
          mediaType: img.mediaType,
          sizeBytes: img.sizeBytes,
        })),
        permissionMode: record.permissionMode,
        systemPromptChars: record.startInput.systemPrompt?.length ?? 0,
        ...(record.activeSkillSelection?.skillName
          ? {
              selectedSkill: record.activeSkillSelection.skillName,
              skillMethod: record.activeSkillSelection.method,
              skillTokens: record.activeSkillSelection.tokensLoaded,
            }
          : {}),
      },
    });

    record.hasActiveTurn = true;
    if (record.status === "idle") record.status = "running";
    record.lastActivityAt = this.now();
    this.persistRecord(record, true);
    record.engine.pushUserText(promptText, cleanImages.length > 0 ? cleanImages : undefined);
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
    let dirty = false;
    if (record.contextBudget === undefined) {
      // Sesi lama (sebelum budget dibekukan): bekukan dari model sesi saat ini.
      record.contextBudget = await this.modelRouter.getEffectiveContextBudget(
        record.activeModel ?? record.model,
      );
      dirty = true;
    }
    if (
      record.estimatedContextTokens === 0 &&
      !this.backfilledContextSessions.has(sessionId)
    ) {
      this.backfilledContextSessions.add(sessionId);
      const nativeRows = this.sessionStore?.listMessages(record.sessionId, { activeOnly: true }) ?? [];
      if (nativeRows.length > 0) {
        const estimated = estimateTokens(JSON.stringify(nativeRows));
        if (estimated > 0) {
          record.estimatedContextTokens = estimated;
          dirty = true;
        }
      } else if (record.sdkSessionId !== undefined) {
        try {
          const entries = await readSessionHistory({
            projectsDir: this.config.projectsDir,
            cwd: record.cwd,
            sessionId: record.sessionId,
            sdkSessionId: record.sdkSessionId,
            priorSdkSessionIds: record.priorSdkSessionIds,
          });
          if (entries.length > 0) {
            const estimated = estimateTokens(JSON.stringify(entries));
            if (estimated > 0) {
              record.estimatedContextTokens = estimated;
              dirty = true;
            }
          }
        } catch {
          // Transkrip belum/tidak ada di disk: biarkan 0.
        }
      }
    }
    if (dirty) {
      this.persistRecord(record, true);
    }
    const contextBudget = record.contextBudget;
    const usagePct = Math.min(100, Math.round((record.estimatedContextTokens / contextBudget) * 100));
    return {
      sessionId: record.sessionId,
      estimatedTokens: record.estimatedContextTokens,
      contextBudget,
      usagePct,
      compactionCount: record.compactionCount,
      ...(record.lastCompactedAt !== undefined ? { lastCompactedAt: record.lastCompactedAt } : {}),
      ...(record.compactedSummary !== undefined
        ? { compactedSummary: record.compactedSummary }
        : {}),
      ...(record.compactions.length > 0 ? { compactions: [...record.compactions] } : {}),
      ...(record.activeModel !== undefined ? { activeModel: record.activeModel } : {}),
      ...(record.lastFallbackNotice !== undefined
        ? { lastFallbackNotice: record.lastFallbackNotice }
        : {}),
      loopAlert: record.loopAlert ? { ...record.loopAlert } : null,
      lastVerification: record.lastVerification ? { ...record.lastVerification } : null,
    };
  }

  /**
   * Plan Mode -> Execute transition: ubah mode izin sesi aktif secara bersih,
   * membawa ringkasan rencana yang sudah dibahas, dan opsional langsung jalankan prompt.
   */
  async setSessionPermissionMode(
    sessionId: string,
    permissionMode: SessionPermissionMode,
    executePrompt?: string,
  ): Promise<{ ok: boolean; permissionMode: SessionPermissionMode }> {
    const record = this.getRecord(sessionId);
    record.permissionMode = permissionMode;
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    const rawCarry = this.buildCarryoverSystemPrompt(record);
    const cleanedCarry = rawCarry
      ? rawCarry
          .split(PLAN_MODE_SYSTEM_INSTRUCTION)
          .join("")
          .replace(/\n{3,}/g, "\n\n")
          .trim()
      : "";
    const nextPromptParts: string[] = [];
    if (permissionMode === "plan") {
      nextPromptParts.push(PLAN_MODE_SYSTEM_INSTRUCTION);
    }
    if (cleanedCarry) {
      nextPromptParts.push(cleanedCarry);
    }
    const nextSystemPrompt = nextPromptParts.length > 0 ? nextPromptParts.join("\n\n") : undefined;

    const { systemPrompt: _prevPrompt, ...restStart } = record.startInput;
    const nextInput: StartSessionInput = {
      ...restStart,
      permissionMode,
      resumeSessionId: undefined,
      ...(nextSystemPrompt !== undefined ? { systemPrompt: nextSystemPrompt } : {}),
    };
    delete record.sdkSessionId;
    this.persistRecord(record, true);
    record.startInput = nextInput;
    record.engine = this.spawnEngineForRecord(record, nextInput);
    record.engine.start();
    record.hasActiveTurn = false;
    record.status = "idle";
    record.lastActivityAt = this.now();
    this.persistRecord(record, true);

    if (executePrompt && executePrompt.trim() !== "") {
      await this.sendMessage(sessionId, executePrompt.trim());
    }
    return { ok: true, permissionMode };
  }

  /**
   * Spawn satu Subagent terisolasi berdasarkan definisi markdown (.agent/agents/*.md,
   * ~/.agent/agents/*.md, atau built-in: explorer/planner/coder/reviewer/tester).
   * - Allowlist tool ketat (tools=[read] memblokir Write/Edit/Bash dan melaporkannya)
   * - Model routing (fast | strong | <model-id>) via ModelRouter
   * - Penegakan max_turns & batas kedalaman nesting (default maxDepth = 2)
   * - Hanya ringkasan singkat (<= maxSummaryTokens) yang masuk ke konteks induk;
   *   transkrip penuh disimpan ke Transparent Logs.
   * - Mewarisi aturan izin & sandbox proyek tanpa pernah eskalasi izin.
   */
  async spawnAgent(
    sessionId: string,
    input: SpawnAgentInput,
  ): Promise<SpawnAgentResult> {
    const record = this.getRecord(sessionId);
    const depth = input.depth ?? 0;
    const maxDepth = input.maxDepth ?? DEFAULT_SUBAGENT_MAX_DEPTH;
    if (depth >= maxDepth) {
      throw validationError(
        `Batas kedalaman subagent tercapai (depth=${depth}, maxDepth=${maxDepth}). Subagent tidak dapat membuat anak tanpa batas.`,
      );
    }

    const { agents } = await listAgentDefinitions(record.cwd, this.config);
    const def = agents.find((a) => a.name.toLowerCase() === input.agent.trim().toLowerCase());
    if (!def) {
      throw notFoundError(
        `Subagent "${input.agent}" tidak ditemukan. Tersedia: ${agents.map((a) => a.name).join(", ")}`,
      );
    }

    const resolvedModel =
      input.modelOverride ??
      (await resolveAgentModel(def.model, this.modelRouter)) ??
      record.activeModel;
    const maxSummaryTokens = input.maxSummaryTokens ?? DEFAULT_SUBAGENT_MAX_SUMMARY_TOKENS;
    const runId = randomUUID();
    const t0 = Date.now();
    const blockedTools: Array<{ toolName: string; reason: string }> = [];
    const transcriptParts: string[] = [];
    const subPrompt = [
      def.systemPrompt,
      `Allowed tools for this subagent: [${def.tools.join(", ")}]. Do NOT attempt tools outside this allowlist.`,
      `Keep your final response concise (target <= ${maxSummaryTokens} tokens).`,
    ].join("\n\n");

    const isReadOnlyAgent =
      !def.tools.some((t) =>
        ["edit", "write", "shell", "bash", "*", "all"].includes(t.trim().toLowerCase()),
      );

    const runResult = await new Promise<{
      ok: boolean;
      turnsUsed: number;
      fallbackMsg?: string;
    }>((resolveRun) => {
      let settled = false;
      let turnsUsed = 0;
      let subEngine: SdkEngine | null = null;
      let streamedTurnText = "";

      const finish = (ok: boolean, fallbackMsg?: string) => {
        if (settled) return;
        settled = true;
        if (streamedTurnText.trim()) {
          transcriptParts.push(streamedTurnText);
          streamedTurnText = "";
        }
        if (subEngine) {
          record.activeSubagentEngines.delete(subEngine);
          try {
            subEngine.stop();
          } catch {
            // abaikan
          }
        }
        resolveRun({
          ok,
          turnsUsed,
          ...(fallbackMsg !== undefined ? { fallbackMsg } : {}),
        });
      };

      const timer = setTimeout(() => finish(false, "Subagent timeout."), 60_000);

      subEngine = this.createEngine(
        {
          cwd: record.cwd,
          permissionMode: isReadOnlyAgent ? "plan" : "default",
          ...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
          systemPrompt: subPrompt,
        },
        {
          onMessage: (rawMsg) => {
            const ev = parseCliEvent(rawMsg);
            if (
              ev.type === "stream_event" &&
              ev.event.type === "content_block_delta" &&
              ev.event.delta.type === "text_delta"
            ) {
              streamedTurnText += ev.event.delta.text;
            } else if (ev.type === "assistant") {
              turnsUsed += 1;
              if (streamedTurnText.trim()) {
                transcriptParts.push(streamedTurnText);
                streamedTurnText = "";
              } else {
                const blocksText = ev.message.content
                  .filter((b): b is { type: "text"; text: string } => b.type === "text")
                  .map((b) => b.text)
                  .join("\n");
                if (blocksText.trim()) transcriptParts.push(blocksText);
              }
              if (turnsUsed >= def.maxTurns) {
                clearTimeout(timer);
                finish(true, `Mencapai batas max_turns (${def.maxTurns}).`);
              }
            } else if (ev.type === "result") {
              clearTimeout(timer);
              finish(!ev.is_error, ev.result ?? undefined);
            }
          },
          onError: (err) => {
            clearTimeout(timer);
            finish(false, err instanceof Error ? err.message : "Subagent error");
          },
          onDone: () => {
            clearTimeout(timer);
            finish(transcriptParts.length > 0 || streamedTurnText.trim().length > 0);
          },
          onPermissionRequest: (ctx, respond) => {
            if (!isToolAllowedByAllowlist(ctx.toolName, def.tools)) {
              const reason = `Subagent "${def.name}" hanya mengizinkan tool [${def.tools.join(", ")}]; "${ctx.toolName}" diblokir.`;
              blockedTools.push({ toolName: ctx.toolName, reason });
              respond({ behavior: "deny", message: reason });
              return;
            }
            if (isReadOnlyAgent && isPlanModeMutatingCall(ctx.toolName, ctx.input)) {
              const reason = `Subagent "${def.name}" bersifat read-only; "${ctx.toolName}" diblokir.`;
              blockedTools.push({ toolName: ctx.toolName, reason });
              respond({ behavior: "deny", message: reason });
              return;
            }
            void this.safetyPolicies
              .getPolicy(record.cwd)
              .then((policy) => {
                const verdict = evaluateToolSafety(record.cwd, ctx.toolName, ctx.input, policy);
                // Subagent TIDAK PERNAH boleh mengeskalasi izin (dangerous/deny/secret selalu diblokir)
                if (verdict.decision === "deny" || verdict.forceAsk) {
                  const reason =
                    verdict.reason ??
                    `Diblokir oleh kebijakan keamanan proyek (subagent tidak dapat eskalasi izin).`;
                  blockedTools.push({ toolName: ctx.toolName, reason });
                  respond({ behavior: "deny", message: reason });
                } else {
                  respond({ behavior: "allow" });
                }
              })
              .catch(() => {
                respond({ behavior: "deny", message: "Gagal mengevaluasi kebijakan keamanan." });
              });
          },
          preToolUseGuard: async (toolName, toolInput) => {
            if (!isToolAllowedByAllowlist(toolName, def.tools)) {
              const reason = `Subagent "${def.name}" hanya mengizinkan tool [${def.tools.join(", ")}]; "${toolName}" diblokir.`;
              blockedTools.push({ toolName, reason });
              return { decision: "deny", actionClass: "write", reason, suppressAlwaysAllow: true };
            }
            if (isReadOnlyAgent && isPlanModeMutatingCall(toolName, toolInput)) {
              const reason = `Subagent "${def.name}" bersifat read-only; "${toolName}" diblokir.`;
              blockedTools.push({ toolName, reason });
              return { decision: "deny", actionClass: "write", reason, suppressAlwaysAllow: true };
            }
            const policy = await this.safetyPolicies.getPolicy(record.cwd);
            const verdict = evaluateToolSafety(record.cwd, toolName, toolInput, policy);
            if (verdict.decision === "deny" || verdict.forceAsk) {
              const reason =
                verdict.reason ??
                `Diblokir oleh kebijakan keamanan proyek (subagent tidak dapat eskalasi izin).`;
              blockedTools.push({ toolName, reason });
              return { ...verdict, decision: "deny", reason, suppressAlwaysAllow: true };
            }
            return verdict;
          },
        },
        { sessionId: record.sessionId, isSubagent: true },
      );

      record.activeSubagentEngines.add(subEngine);
      subEngine.start();
      subEngine.pushUserText(redactSecrets(input.task));
    });

    const fullTranscript = redactSecrets(
      transcriptParts.join("\n").trim() || runResult.fallbackMsg || "",
    );
    const summary = condenseSubagentSummary(fullTranscript, maxSummaryTokens);
    const durationMs = Date.now() - t0;

    // Simpan transkrip PENUH ke Transparent Logs (BUKAN ke konteks induk!)
    const transcriptLogId = this.appendLog(record, {
      kind: "subagent",
      title: `Subagent "${def.name}" (${runResult.ok ? "ok" : "failed"}, ${runResult.turnsUsed} turn)`,
      ...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
      durationMs,
      isError: !runResult.ok,
      payload: {
        runId,
        agent: def.name,
        source: def.source,
        depth,
        allowedTools: def.tools,
        blockedTools,
        task: redactSecrets(input.task).slice(0, 1000),
        summary,
        transcriptChars: fullTranscript.length,
        fullTranscript:
          fullTranscript.length <= 512_000
            ? fullTranscript
            : `${fullTranscript.slice(0, 200_000)}\n... [truncated middle] ...\n${fullTranscript.slice(-300_000)}`,
      },
    });

    // Hanya ringkasan padat yang masuk ke estimasi konteks sesi induk!
    record.estimatedContextTokens += estimateTokens(summary);

    return {
      id: runId,
      agent: def.name,
      task: input.task,
      ok: runResult.ok,
      summary,
      ...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
      turnsUsed: runResult.turnsUsed,
      depth,
      durationMs,
      blockedTools,
      transcriptLogId,
      transcriptChars: fullTranscript.length,
      ...(!runResult.ok && runResult.fallbackMsg ? { error: runResult.fallbackMsg } : {}),
    };
  }

  /**
   * Kompatibilitas endpoint batch subagents (menjalankan beberapa subagent paralel
   * di atas `spawnAgent`).
   */
  async runSubagents(
    sessionId: string,
    tasks: RunSubagentInput[],
  ): Promise<{ results: RunSubagentResult[] }> {
    const spawned = await Promise.all(
      tasks.map((t) =>
        this.spawnAgent(sessionId, {
          agent: t.role,
          task: t.prompt,
          maxSummaryTokens: 300,
        }),
      ),
    );
    return {
      results: spawned.map((r, i) => ({
        role: tasks[i]?.role ?? "explorer",
        summary: r.summary,
        durationMs: r.durationMs,
        ok: r.ok,
      })),
    };
  }

  async compactSession(sessionId: string): Promise<CompactSessionResult> {
    const record = this.getRecord(sessionId);
    const cfg = await this.modelRouter.getConfig();
    const beforeTokens = record.estimatedContextTokens;
    const keepLast = Math.max(1, cfg.compactKeepLastTurns);

    // Bila turnDigests kosong (mis. sesi baru dipulihkan setelah restart),
    // baca transkrip SQLite native lebih dulu lalu fallback ke JSONL disk.
    let allDigests = [...record.turnDigests];
    if (allDigests.length === 0) {
      const nativeMessages = this.sessionStore?.listMessages(record.sessionId, { activeOnly: true }) ?? [];
      if (nativeMessages.length > 0) {
        let currentPrompt = "";
        let currentReply = "";
        for (const msg of nativeMessages) {
          const entryText = extractTextFromColonyBlocks(msg.content);
          if (msg.role === "user" && entryText) {
            if (currentPrompt) {
              allDigests.push({
                prompt: currentPrompt,
                assistantSnippet: currentReply.slice(0, 600),
                files: [],
              });
            }
            currentPrompt = entryText;
            currentReply = "";
          } else if (msg.role === "assistant" && entryText) {
            currentReply = `${currentReply} ${entryText}`.trim();
          }
        }
        if (currentPrompt) {
          allDigests.push({
            prompt: currentPrompt,
            assistantSnippet: currentReply.slice(0, 600),
            files: [],
          });
        }
      } else {
        try {
          const histEntries = await readSessionHistory({
            projectsDir: this.config.projectsDir,
            cwd: record.cwd,
            sessionId: record.sessionId,
            sdkSessionId: record.sdkSessionId,
            priorSdkSessionIds: record.priorSdkSessionIds,
          });
          let currentPrompt = "";
          let currentReply = "";
          for (const entry of histEntries) {
            const entryText = extractToolResultText(entry.message["content"]).trim();
            if (entry.kind === "user" && entryText) {
              if (currentPrompt) {
                allDigests.push({
                  prompt: currentPrompt,
                  assistantSnippet: currentReply.slice(0, 600),
                  files: [],
                });
              }
              currentPrompt = entryText;
              currentReply = "";
            } else if (entry.kind === "assistant" && entryText) {
              currentReply = `${currentReply} ${entryText}`.trim();
            }
          }
          if (currentPrompt) {
            allDigests.push({
              prompt: currentPrompt,
              assistantSnippet: currentReply.slice(0, 600),
              files: [],
            });
          }
        } catch {
          // transkrip belum tersedia di disk
        }
      }
    }

    const splitAt = Math.max(0, allDigests.length - keepLast);
    const older = allDigests.slice(0, splitAt);
    const kept = allDigests.slice(splitAt);

    const primaryGoal = allDigests[0]?.prompt.slice(0, 220) ?? record.title ?? "Continue session";
    const decisions = older
      .map((t, i) => `- Turn ${i + 1}: ${t.prompt.slice(0, 140)}${t.assistantSnippet ? ` → ${t.assistantSnippet.slice(0, 140)}` : ""}`)
      .slice(-10);
    const files = [...record.modifiedFiles].slice(0, 30);
    const todos = allDigests
      .flatMap((t) =>
        `${t.prompt}\n${t.assistantSnippet}`
          .split("\n")
          .filter((l) => /\b(todo|next|remaining|belum|lanjut)\b/i.test(l)),
      )
      .slice(-6)
      .map((l) => `- ${l.trim().slice(0, 140)}`);

    const verbatimBlock = kept
      .map(
        (t, idx) =>
          `### Turn ${splitAt + idx + 1}\n**User:** ${t.prompt.slice(0, 400)}\n**Assistant:** ${t.assistantSnippet.slice(0, 400)}`,
      )
      .join("\n\n");

    const fallbackSummary = [
      "## Objective",
      `- ${primaryGoal}`,
      decisions.length > 0 ? `## Progress & Decisions\n${decisions.join("\n")}` : "",
      files.length > 0 ? `## Files Touched\n${files.map((f) => `- \`${f}\``).join("\n")}` : "",
      todos.length > 0 ? `## Open TODOs & Next Steps\n${todos.join("\n")}` : "",
      verbatimBlock ? `## Recent Turns (${kept.length})\n${verbatimBlock}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    let summaryText = fallbackSummary;
    let method: "llm" | "fallback" = "fallback";

    if (this.compactionSummarizer !== undefined) {
      const transcriptInput = [
        record.compactedSummary
          ? `=== PREVIOUS COMPACTED SUMMARY ===\n${record.compactedSummary.slice(0, 4000)}`
          : "",
        `=== SESSION METADATA ===\nTitle: ${record.title ?? "Untitled"}\nWorkspace: ${record.cwd}\nFiles touched: ${files.join(", ") || "(none)"}`,
        `=== CONVERSATION TURNS (${allDigests.length}) ===\n${allDigests
          .slice(-24)
          .map(
            (t, idx) =>
              `[Turn ${idx + 1}]\nUser: ${t.prompt.slice(0, 800)}\nAssistant: ${t.assistantSnippet.slice(0, 800)}`,
          )
          .join("\n\n")}`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const systemPromptForSummarizer = [
        "You are a technical session compaction agent (like OpenCode compaction).",
        "Create a concise, high-signal, anchored Markdown summary so the coding agent can continue seamlessly without losing important context.",
        "Use exact sections: ## Objective, ## Progress, ## Key Findings, ## Files Touched, ## Errors & Fixes, ## Next Steps.",
        "Preserve exact file paths, symbol names, decisions, and constraints. Reply in the same language as the user's messages. Output ONLY the Markdown summary.",
      ].join(" ");

      try {
        const llmSummary = await this.compactionSummarizer({
          system: systemPromptForSummarizer,
          prompt: transcriptInput.slice(0, 24_000),
          ...(record.activeModel !== undefined ? { model: record.activeModel } : {}),
          maxTokens: 1800,
        });
        if (llmSummary && llmSummary.trim().length >= 20) {
          summaryText = llmSummary.trim();
          method = "llm";
        }
      } catch {
        // fallback ke ringkasan lokal
      }
    }

    const createdAt = this.now();
    const compactionId = `compact-${randomUUID().slice(0, 8)}`;
    const afterTokens = estimateTokens(summaryText);

    record.compactedSummary = summaryText;
    record.turnDigests = kept;
    record.compactionCount += 1;
    record.lastCompactedAt = createdAt;
    record.estimatedContextTokens = afterTokens;

    // Simpan sdkSessionId lama ke priorSdkSessionIds sebelum memulai sesi SDK baru
    // agar GET /v1/sessions/:id/history tetap menggabungkan chat sebelum & sesudah compact!
    if (record.sdkSessionId && !record.priorSdkSessionIds.includes(record.sdkSessionId)) {
      record.priorSdkSessionIds.push(record.sdkSessionId);
    }

    const compactionEntry: CompactionRecord = {
      id: compactionId,
      summary: summaryText,
      beforeTokens,
      afterTokens,
      keptTurns: kept.length,
      method,
      createdAt,
    };
    record.compactions.unshift(compactionEntry);
    if (record.compactions.length > 30) {
      record.compactions.splice(30);
    }
    this.sessionStore?.insertCompaction(record.sessionId, compactionEntry);

    const nextModel = record.activeModel ?? record.startInput.model;
    const compactedPrompt = formatCompactedSystemPrompt(summaryText);

    if (typeof record.engine.applyCompaction === "function") {
      // Colony Native Engine: compaction gaya OpenCode langsung in-place
      // (SQLite markMessagesCompacted + anchored summary, tanpa restart engine).
      const effectiveKeep = older.length > 0 ? keepLast : 0;
      record.engine.applyCompaction(compactedPrompt, effectiveKeep);
      record.startInput = {
        ...record.startInput,
        ...(nextModel !== undefined ? { model: nextModel } : {}),
        systemPrompt: compactedPrompt,
      };
      record.hasActiveTurn = false;
      if (record.status !== "stopped") record.status = "idle";
      this.persistRecord(record, true);
    } else {
      // Legacy Claude SDK: restart engine dengan systemPrompt ringkas agar konteks
      // window benar-benar bersih (hasil compact tampil khusus di panel Compact kanan).
      const baseInput: StartSessionInput = {
        ...record.startInput,
        resumeSessionId: undefined,
        ...(nextModel !== undefined ? { model: nextModel } : {}),
        systemPrompt: compactedPrompt,
      };
      try {
        record.engine.stop();
      } catch {
        // abaikan
      }
      delete record.sdkSessionId;
      this.persistRecord(record, true);
      record.startInput = baseInput;
      record.engine = this.spawnEngineForRecord(record, baseInput);
      record.engine.start();
      record.running = true;
      record.hasActiveTurn = false;
      if (record.status !== "stopped") record.status = "idle";
      this.persistRecord(record, true);
    }

    return {
      ok: true,
      sessionId: record.sessionId,
      beforeTokens,
      afterTokens,
      summaryPreview: summaryText.slice(0, 300),
      summary: summaryText,
      keptTurns: kept.length,
      method,
      compactionId,
      createdAt,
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
      this.persistRecord(record, true);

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
      record.hasActiveTurn = false;
      record.status = "idle";
      record.lastActivityAt = this.now();
      this.persistRecord(record, true);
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
    try {
      this.sessionStore?.deleteSession(sessionId);
    } catch {
      // abaikan
    }
    this.lastPersistAt.delete(sessionId);
    this.backfilledContextSessions.delete(sessionId);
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

  getTransparentLogs(sessionId: string): ListTransparentLogsResult {
    const record = this.getRecord(sessionId);
    return {
      sessionId: record.sessionId,
      entries: [...record.transparentLogs],
    };
  }

  async getSessionSkillState(sessionId: string): Promise<SessionSkillState> {
    const record = this.getRecord(sessionId);
    const allFeedback = await this.skillFeedback.list();
    return {
      sessionId: record.sessionId,
      autoSelectEnabled: record.autoSelectSkills,
      activeSelection: record.activeSkillSelection ? { ...record.activeSkillSelection } : null,
      forcedSkill: record.forcedSkill,
      rejectedSkills: [...record.rejectedSkills],
      feedbackCount: allFeedback.length,
    };
  }

  async selectSkillsForSession(
    sessionId: string,
    prompt: string,
    options: {
      explicitSkill?: string;
      maxIndexTokens?: number;
      maxSkillTokensPerTurn?: number;
      threshold?: number;
    } = {},
  ): Promise<ActiveSkillSelection> {
    const record = this.getRecord(sessionId);
    const outcome = await selectSkillForTask(
      {
        cwd: record.cwd,
        prompt,
        ...(options.explicitSkill !== undefined ? { explicitSkill: options.explicitSkill } : {}),
        forcedSkill: record.forcedSkill,
        rejectedSkills: record.rejectedSkills,
        ...(options.maxIndexTokens !== undefined ? { maxIndexTokens: options.maxIndexTokens } : {}),
        ...(options.maxSkillTokensPerTurn !== undefined
          ? { maxSkillTokensPerTurn: options.maxSkillTokensPerTurn }
          : {}),
        ...(options.threshold !== undefined ? { threshold: options.threshold } : {}),
      },
      {
        config: this.config,
        ...(this.globalSkillDirs !== undefined ? { globalSkillDirs: this.globalSkillDirs } : {}),
        ...(this.smallModelSkillRanker !== undefined
          ? { smallModelRanker: this.smallModelSkillRanker }
          : {}),
      },
    );
    record.activeSkillSelection = outcome.selection;
    return outcome.selection;
  }

  async overrideSessionSkill(
    sessionId: string,
    input: SkillOverrideInput,
  ): Promise<SessionSkillState> {
    const record = this.getRecord(sessionId);
    const taskQuery =
      input.taskQuery ?? record.activeSkillSelection?.taskQuery ?? record.lastTurnPrompt ?? "";

    if (input.action === "clear") {
      record.forcedSkill = null;
      record.rejectedSkills.clear();
      record.activeSkillSelection = null;
      return this.getSessionSkillState(sessionId);
    }

    if (input.action === "reject") {
      const target = (input.skillName ?? record.activeSkillSelection?.skillName ?? "").trim();
      if (target) {
        record.rejectedSkills.add(target.toLowerCase());
        if (record.forcedSkill?.toLowerCase() === target.toLowerCase()) {
          record.forcedSkill = null;
        }
        await this.skillFeedback.record({
          sessionId,
          cwd: record.cwd,
          action: "reject",
          rejectedSkill: target,
          selectedSkill: null,
          taskQuery,
        });
        if (existsSync(record.cwd)) {
          this.autoLearn.scheduleReflection({
            sessionId,
            cwd: record.cwd,
            trigger: "skill_rejected",
            userCorrection: `User rejected skill "${target}" for task: ${taskQuery.slice(0, 180)}`,
            activeSkillName: target,
            onLog: (title, payload) => {
              this.appendLog(record, { kind: "hook", title, payload });
            },
          });
        }
      }
      record.activeSkillSelection = record.activeSkillSelection
        ? {
            ...record.activeSkillSelection,
            skillName: null,
            noMatch: true,
            method: "none",
            reason: target
              ? `Skill "${target}" ditolak untuk sesi/tugas ini.`
              : "Skill ditolak untuk sesi ini.",
            tokensLoaded: 0,
          }
        : null;
      return this.getSessionSkillState(sessionId);
    }

    // action === "swap"
    const previous = record.activeSkillSelection?.skillName ?? undefined;
    const nextSkill = input.swapToSkill && input.swapToSkill.trim() !== "" ? input.swapToSkill.trim() : null;
    if (previous && previous.toLowerCase() !== nextSkill?.toLowerCase()) {
      record.rejectedSkills.add(previous.toLowerCase());
    }
    record.forcedSkill = nextSkill;
    if (nextSkill) {
      record.rejectedSkills.delete(nextSkill.toLowerCase());
      record.activeSkillSelection = {
        skillName: nextSkill,
        reason: "Dipilih manual oleh pengguna (Swap) untuk sesi ini",
        score: 1,
        method: "override",
        noMatch: false,
        suggestDiscovery: false,
        tokensLoaded: 0,
        tokenBudget: 3000,
        candidates: [{ name: nextSkill, score: 1, reason: "Override sesi", method: "override" }],
        taskQuery: taskQuery.slice(0, 200),
      };
    } else {
      record.activeSkillSelection = null;
    }
    await this.skillFeedback.record({
      sessionId,
      cwd: record.cwd,
      action: "swap",
      ...(previous !== undefined ? { rejectedSkill: previous } : {}),
      selectedSkill: nextSkill,
      taskQuery,
    });
    return this.getSessionSkillState(sessionId);
  }

  private appendLog(
    record: SessionRecord,
    input: {
      kind: TransparentLogKind;
      title: string;
      model?: string;
      toolName?: string;
      durationMs?: number;
      isError?: boolean;
      payload: unknown;
    },
  ): string {
    const entry: TransparentLogEntry = {
      id: randomUUID(),
      sessionId: record.sessionId,
      timestamp: this.now(),
      kind: input.kind,
      title: redactSecrets(input.title),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.toolName !== undefined ? { toolName: input.toolName } : {}),
      ...(input.durationMs !== undefined ? { durationMs: Math.max(0, Math.round(input.durationMs)) } : {}),
      ...(input.isError !== undefined ? { isError: input.isError } : {}),
      payload: redactDeep(input.payload),
    };
    record.transparentLogs.push(entry);
    if (record.transparentLogs.length > 500) {
      record.transparentLogs.splice(0, record.transparentLogs.length - 500);
    }
    return entry.id;
  }

  stopSession(sessionId: string): { stopped: boolean } {
    const record = this.sessions.get(sessionId);
    if (record === undefined) {
      throw notFoundError(`Sesi tidak ditemukan: ${sessionId}`);
    }
    if (record.status === "stopped") {
      return { stopped: true };
    }
    delete record.turnAllowedTools;
    for (const sub of [...record.activeSubagentEngines]) {
      try {
        sub.stop();
      } catch {
        // abaikan
      }
    }
    record.activeSubagentEngines.clear();
    if (record.activeCheckpointId !== undefined && existsSync(record.cwd)) {
      void this.checkpoints
        .refreshChangedFiles(record.cwd, record.activeCheckpointId)
        .catch(() => undefined);
    }
    const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, true);
    }
    this.swarms.stopSwarmsForSession(sessionId);
    this.qualityManager.killActiveProcesses(record.cwd);
    try {
      record.engine.stop();
    } catch {
      // abaikan
    }
    record.hasActiveTurn = false;
    record.running = false;
    record.status = "stopped";
    record.lastActivityAt = this.now();
    this.persistRecord(record, true);
    return { stopped: true };
  }

  /**
   * Always-Responsive Stop (< 1s):
   * Mematikan stream model + child processes seketika, lalu mengambil checkpoint konsistensi
   * dengan batas waktu 450ms agar UI tidak pernah menggantung dan state tetap undoable.
   */
  async stopSessionSafely(
    sessionId: string,
  ): Promise<{ stopped: boolean; checkpointId?: string; elapsedMs: number }> {
    const t0 = Date.now();
    const record = this.getRecord(sessionId);
    const wasRunning = record.status !== "stopped";
    this.stopSession(sessionId);

    let checkpointId: string | undefined;
    if (wasRunning && existsSync(record.cwd)) {
      try {
        const cpPromise = this.checkpoints
          .createCheckpoint({
            sessionId,
            cwd: record.cwd,
            turnIndex: record.turnCount,
            prompt: "[Stop snapshot]",
          })
          .then((cp) => cp.checkpointId)
          .catch(() => undefined);
        const timeoutPromise = new Promise<undefined>((res) =>
          setTimeout(() => res(undefined), 450),
        );
        checkpointId = await Promise.race([cpPromise, timeoutPromise]);
        if (checkpointId) {
          record.activeCheckpointId = checkpointId;
        }
      } catch {
        // abaikan bila repo tidak mendukung snapshot cepat
      }
    }

    const elapsedMs = Date.now() - t0;
    this.appendLog(record, {
      kind: "response",
      title: `Session stopped (${elapsedMs}ms)`,
      durationMs: elapsedMs,
      payload: { stopped: true, checkpointId, elapsedMs },
    });

    return {
      stopped: true,
      ...(checkpointId !== undefined ? { checkpointId } : {}),
      elapsedMs,
    };
  }

  stopAllSessions(): void {
    for (const record of this.sessions.values()) {
      if (record.status === "stopped") continue;
      const wasError = record.status === "error";
      const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
      for (const toolUseID of [...record.pending.keys()]) {
        this.settlePermission(record, toolUseID, deny, true);
      }
      try {
        record.engine.stop();
      } catch {
        // abaikan
      }
      // Shutdown server bukan stop oleh user: sesi tetap dapat dilanjutkan
      // setelah restart (engine di-respawn dengan resume). Hanya status
      // error yang dipertahankan apa adanya.
      record.hasActiveTurn = false;
      record.status = wasError ? "error" : "idle";
      record.running = false;
      record.lastActivityAt = this.now();
      this.persistRecord(record, true);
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

  /**
   * Langganan event seluruh sesi (eksisting maupun sesi baru yang dibuat
   * sesudahnya) lewat satu listener tunggal untuk endpoint `GET /v1/events`.
   */
  subscribeAll(handler: SessionEventHandler): () => void {
    this.globalListeners.add(handler);
    return () => {
      this.globalListeners.delete(handler);
    };
  }

  eventLog(sessionId: string): SessionEventEnvelope[] {
    return [...this.getRecord(sessionId).log];
  }

  async getSessionHistory(sessionId: string): Promise<SessionHistoryEntry[]> {
    const record = this.getRecord(sessionId);
    const nativeMessages = this.sessionStore?.listMessages(record.sessionId) ?? [];
    if (nativeMessages.length > 0) {
      return persistedMessagesToHistoryEntries(nativeMessages);
    }
    return readSessionHistory({
      projectsDir: this.config.projectsDir,
      cwd: record.cwd,
      sessionId: record.sessionId,
      sdkSessionId: record.sdkSessionId,
      priorSdkSessionIds: record.priorSdkSessionIds,
    });
  }

  private async recordSessionArtifact(record: SessionRecord, rawFilePath: string): Promise<void> {
    const trimmed = rawFilePath.trim();
    if (!trimmed || !isArtifactMarkdownPath(trimmed)) return;
    const absPath = isAbsolute(trimmed) ? resolve(trimmed) : resolve(record.cwd, trimmed);
    const title = await resolveArtifactTitle(absPath);
    const updatedAt = this.now();
    record.artifacts.set(absPath, { path: absPath, title, updatedAt });
    this.sessionStore?.upsertArtifact({
      sessionId: record.sessionId,
      path: absPath,
      title,
      updatedAt,
    });
  }

  private toSessionArtifact(
    record: SessionRecord,
    entry: { path: string; title: string; updatedAt: string },
  ): SessionArtifact {
    return {
      id: entry.path,
      sessionId: record.sessionId,
      path: entry.path,
      relativePath: artifactRelativePath(record.cwd, entry.path),
      title: entry.title,
      updatedAt: entry.updatedAt,
      exists: existsSync(entry.path),
    };
  }

  private resolveRegisteredArtifact(
    record: SessionRecord,
    targetPath: string,
  ): { path: string; title: string; updatedAt: string } | undefined {
    const trimmed = targetPath.trim();
    if (!trimmed) return undefined;
    const direct = record.artifacts.get(trimmed);
    if (direct) return direct;
    const abs = isAbsolute(trimmed) ? resolve(trimmed) : resolve(record.cwd, trimmed);
    return record.artifacts.get(abs);
  }

  listSessionArtifacts(sessionId: string): ListSessionArtifactsResult {
    const record = this.getRecord(sessionId);
    const artifacts = [...record.artifacts.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((entry) => this.toSessionArtifact(record, entry));
    return { sessionId: record.sessionId, artifacts };
  }

  async readSessionArtifact(
    sessionId: string,
    targetPath: string,
  ): Promise<SessionArtifactContentResult> {
    const record = this.getRecord(sessionId);
    const entry = this.resolveRegisteredArtifact(record, targetPath);
    if (!entry) {
      throw notFoundError(`Artifact tidak ditemukan pada sesi ini: ${targetPath}`);
    }
    if (!existsSync(entry.path)) {
      throw notFoundError(`Berkas artifact tidak lagi ada di disk: ${entry.path}`);
    }
    const st = await stat(entry.path);
    const maxBytes = 512 * 1024;
    const raw = await readFile(entry.path, "utf8");
    const content = raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
    return {
      sessionId: record.sessionId,
      path: entry.path,
      relativePath: artifactRelativePath(record.cwd, entry.path),
      title: entry.title,
      content,
      size: st.size,
    };
  }

  deleteSessionArtifact(sessionId: string, targetPath: string): ListSessionArtifactsResult {
    const record = this.getRecord(sessionId);
    const entry = this.resolveRegisteredArtifact(record, targetPath);
    if (entry) {
      record.artifacts.delete(entry.path);
      this.sessionStore?.deleteArtifact(record.sessionId, entry.path);
    }
    return this.listSessionArtifacts(sessionId);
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
    this.persistRecord(record);
    for (const listener of [...record.listeners]) {
      try {
        listener(envelope);
      } catch {
        // abaikan listener mati
      }
    }
    for (const listener of [...this.globalListeners]) {
      try {
        listener(envelope);
      } catch {
        // abaikan listener global mati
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
      record.hasActiveTurn = true;
      record.status = "running";
      this.persistRecord(record, true);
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
    record.hasActiveTurn = false;
    record.status = "idle";
    this.persistRecord(record, true);
    this.emit(record, {
      type: "system",
      subtype: "permission_denied",
      tool_name: "loop-detector",
      tool_use_id: `loop-${Date.now()}`,
      message: `Loop terdeteksi: ${alert.reason} ${alert.summary}`,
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
      const apiErrStatus =
        event.api_error_status !== undefined && event.api_error_status !== null
          ? String(event.api_error_status)
          : undefined;
      const errDetail = [apiErrStatus, event.result, event.terminal_reason]
        .filter((x): x is string => typeof x === "string" && x.trim() !== "")
        .join(" ");
      const switched = await this.tryAutomaticFallback(record, errDetail || "error");
      if (switched) {
        return;
      }
    }

    // Saat engine start/resume tanpa turn aktif, jangan teruskan status
    // requesting/compacting/running ke UI (normalisasi ke idle agar spinner
    // tidak menyala tanpa prompt user).
    if (
      !record.hasActiveTurn &&
      event.type === "system" &&
      event.subtype === "status" &&
      (event.status === "requesting" || event.status === "compacting" || event.status === "running")
    ) {
      event = { ...event, status: "idle" };
    }

    this.emit(record, event);

    if (
      event.type === "system" &&
      event.subtype === "init" &&
      typeof event.session_id === "string" &&
      event.session_id !== ""
    ) {
      record.sdkSessionId = event.session_id;
      if (
        typeof event.model === "string" &&
        event.model.trim() !== "" &&
        event.model !== "<synthetic>" &&
        !record.activeModel
      ) {
        record.activeModel = event.model;
        record.model = event.model;
      }
      this.persistRecord(record, true);
    }

    if (event.type === "assistant") {
      // JANGAN timpa record.model / record.activeModel dengan event.message.model:
      // 9Router mengembalikan model upstream kanonik per-turn (mis. meta/muse-ember-1.1:free)
      // dan Claude CLI memancarkan "<synthetic>" saat error — menimpa alias pilihan user
      // (mis. top-models[1m]) membuat turn berikutnya atau sesi restore gagal 404 di 9Router.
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
          record.toolStartTimes.set(block.id, Date.now());
          record.loopDetector.recordToolUse(block.name, inp);
          this.appendLog(record, {
            kind: "tool_call",
            title: `Tool: ${block.name}`,
            toolName: block.name,
            ...(record.activeModel !== undefined ? { model: record.activeModel } : {}),
            payload: { toolUseId: block.id, input: inp },
          });
          if (
            (block.name === "Edit" ||
              block.name === "Write" ||
              block.name === "MultiEdit" ||
              block.name === "NotebookEdit") &&
            typeof inp["file_path"] === "string"
          ) {
            record.modifiedFiles.add(inp["file_path"]);
            record.turnEditedFiles.add(inp["file_path"]);
            lastDigest?.files.push(inp["file_path"]);
          }
          if (record.turnToolSequence.length < 10) {
            const targetHint =
              typeof inp["file_path"] === "string"
                ? inp["file_path"].split("/").slice(-2).join("/")
                : typeof inp["command"] === "string"
                  ? inp["command"].trim().split(/\s+/).slice(0, 3).join(" ")
                  : "";
            record.turnToolSequence.push(targetHint ? `${block.name}:${targetHint}` : block.name);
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
        const startedAt = record.toolStartTimes.get(block.tool_use_id);
        record.toolStartTimes.delete(block.tool_use_id);
        const toolDurationMs = startedAt !== undefined ? Date.now() - startedAt : undefined;
        this.appendLog(record, {
          kind: "tool_result",
          title: `Tool Result: ${toolMeta?.name ?? block.tool_use_id}`,
          ...(toolMeta?.name !== undefined ? { toolName: toolMeta.name } : {}),
          ...(toolDurationMs !== undefined ? { durationMs: toolDurationMs } : {}),
          isError: Boolean(block.is_error),
          payload: {
            toolUseId: block.tool_use_id,
            isError: Boolean(block.is_error),
            outputPreview: text.slice(0, 2000),
            outputChars: text.length,
          },
        });
        if (toolMeta) {
          // User Hooks: after_edit dijalankan setiap kali edit/write file berhasil
          if (
            !block.is_error &&
            (toolMeta.name === "Edit" ||
              toolMeta.name === "Write" ||
              toolMeta.name === "MultiEdit" ||
              toolMeta.name === "NotebookEdit")
          ) {
            const fp =
              typeof toolMeta.input["file_path"] === "string"
                ? toolMeta.input["file_path"]
                : typeof toolMeta.input["path"] === "string"
                  ? toolMeta.input["path"]
                  : undefined;
            if (fp) {
              record.turnEditedFiles.add(fp);
              await this.recordSessionArtifact(record, fp).catch(() => undefined);
            }
            if (existsSync(record.cwd)) {
              await this.qualityManager
                .runHooks("after_edit", {
                  cwd: record.cwd,
                  toolName: toolMeta.name,
                  ...(fp !== undefined ? { filePath: fp } : {}),
                })
                .catch(() => undefined);
            }
          }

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

      const turnDurationMs =
        record.turnStartMs !== undefined ? Date.now() - record.turnStartMs : event.duration_ms;
      delete record.turnStartMs;
      this.appendLog(record, {
        kind: "response",
        title: event.is_error
          ? `Turn failed (${observedModel})`
          : `Turn completed (${observedModel})`,
        model: observedModel,
        ...(turnDurationMs !== undefined ? { durationMs: turnDurationMs } : {}),
        isError: Boolean(event.is_error),
        payload: {
          subtype: event.subtype,
          isError: Boolean(event.is_error),
          inputTokens: inTokens,
          outputTokens: outTokens,
          resultPreview: typeof event.result === "string" ? event.result.slice(0, 1000) : undefined,
        },
      });

      // F10: Deteksi tidak ada progres file setelah N turn tool berturut-turut.
      const noProgressAlert = record.loopDetector.recordTurnFinished(
        routingCfg.loopMaxNoProgressTurns,
      );
      if (noProgressAlert) {
        this.pauseOnLoop(record, noProgressAlert);
        return;
      }

      // User Hooks: on_finish / on_error
      if (existsSync(record.cwd)) {
        if (event.is_error) {
          const apiErrText =
            event.api_error_status !== undefined && event.api_error_status !== null
              ? String(event.api_error_status)
              : undefined;
          await this.qualityManager
            .runHooks("on_error", {
              cwd: record.cwd,
              errorMessage: event.result ?? apiErrText ?? "Turn error",
            })
            .catch(() => undefined);
        } else {
          await this.qualityManager
            .runHooks("on_finish", { cwd: record.cwd })
            .catch(() => undefined);
        }
      }

      // Auto-Verify setelah edit file (hanya bila aktif, bukan plan mode, dan ada edit di turn ini)
      if (!event.is_error && record.permissionMode !== "plan" && record.turnEditedFiles.size > 0 && existsSync(record.cwd)) {
        const verifyCfg = await this.qualityManager.getVerifyConfig(record.cwd);
        record.turnEditedFiles.clear();
        if (verifyCfg.enabled && verifyCfg.commands.length > 0) {
          const verifyRes = await this.qualityManager.runVerification(
            record.cwd,
            verifyCfg.commands,
          );
          record.lastVerification = verifyRes;
          this.appendLog(record, {
            kind: "verify",
            title: verifyRes.passed ? "Auto-Verify PASSED" : "Auto-Verify FAILED",
            isError: !verifyRes.passed,
            payload: verifyRes,
          });
          if (!verifyRes.passed) {
            const failedSummary = verifyRes.checks
              .filter((c) => !c.ok)
              .map((c) => `• ${c.command} (exit ${c.exitCode ?? 1}):\n${c.output.slice(0, 800)}`)
              .join("\n\n");
            if (record.verifyRetryCount < verifyCfg.maxRetries) {
              record.verifyRetryCount += 1;
              record.hasActiveTurn = true;
              record.status = "running";
              this.persistRecord(record, true);
              record.engine.pushUserText(
                `Auto-Verify gagal (percobaan ${record.verifyRetryCount}/${verifyCfg.maxRetries}). Perbaiki error berikut dan jangan laporkan selesai sebelum semua check lulus:\n\n${failedSummary}`,
              );
              return;
            }
            this.emit(record, {
              type: "system",
              subtype: "permission_denied",
              tool_name: "auto-verify",
              tool_use_id: `verify-fail-${Date.now()}`,
              message: `Verifikasi proyek GAGAL setelah ${verifyCfg.maxRetries} percobaan perbaikan:\n${failedSummary.slice(0, 500)}`,
            });
            // Auto-Learn trigger: post-mortem setelah gagal melewati batas retry
            this.autoLearn.scheduleReflection({
              sessionId: record.sessionId,
              cwd: record.cwd,
              trigger: "post_mortem",
              failedReason: failedSummary.slice(0, 400),
              ...(record.lastTurnPrompt ? { summary: record.lastTurnPrompt } : {}),
              ...(record.activeCheckpointId ? { checkpointId: record.activeCheckpointId } : {}),
              onLog: (title, payload) => {
                this.appendLog(record, { kind: "hook", title, payload });
              },
            });
          } else {
            record.verifyRetryCount = 0;
            // Auto-Learn trigger: refleksi background setelah tugas selesai & verifikasi LULUS!
            const activeSkill = record.activeSkillSelection?.skillName ?? undefined;
            if (activeSkill) {
              void this.autoLearn
                .recordLearnedSkillUsage(activeSkill, record.cwd, true)
                .catch(() => undefined);
            }
            this.autoLearn.scheduleReflection({
              sessionId: record.sessionId,
              cwd: record.cwd,
              trigger: "verified_task",
              summary: [
                record.lastTurnPrompt ? `Task: ${record.lastTurnPrompt}` : "",
                verifyRes.checks.length > 0
                  ? `Verified checks passed: ${verifyRes.checks.map((c) => c.command).join(", ")}`
                  : "",
              ]
                .filter(Boolean)
                .join(" | "),
              verifiedCommands: verifyRes.checks.map((c) => c.command),
              ...(record.activeCheckpointId ? { checkpointId: record.activeCheckpointId } : {}),
              ...(activeSkill ? { activeSkillName: activeSkill } : {}),
              onLog: (title, payload) => {
                this.appendLog(record, { kind: "hook", title, payload });
              },
            });
          }
        }
      }

      // Auto-Learn trigger: deteksi multi-step workflow berulang (>= 2x) -> kandidat skill baru
      if (!event.is_error && record.turnToolSequence.length >= 2 && existsSync(record.cwd)) {
        void this.autoLearn
          .recordWorkflowExecution(record.cwd, record.turnToolSequence, record.sessionId)
          .catch(() => undefined);
      }

      record.hasActiveTurn = false;
      if (record.pending.size === 0 && record.status !== "stopped") {
        record.status = "idle";
      }
      delete record.turnAllowedTools;
      this.persistRecord(record, true);
    } else if (event.type === "unknown" && event.type_raw === "result") {
      // Penjaga defensif: subtype result error tak dikenal tetap menutup turn
      // agar sesi tidak pernah nyangkut di status "running" / Thinking selamanya.
      record.hasActiveTurn = false;
      if (record.pending.size === 0 && record.status !== "stopped") {
        record.status = "idle";
      }
      delete record.turnAllowedTools;
      this.persistRecord(record, true);
    } else if (
      record.hasActiveTurn &&
      record.status === "idle" &&
      (event.type === "assistant" || event.type === "user" || event.type === "system")
    ) {
      // Hanya turn aktif (ada prompt user / retry yang sedang diproses) yang
      // sah menyalakan "running"; event system (init / status requesting /
      // compacting) saat engine start/resume tanpa prompt tidak boleh membalik
      // idle -> running.
      record.status = "running";
      this.persistRecord(record, true);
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

    record.hasActiveTurn = false;
    record.running = false;
    record.status = "error";
    record.lastActivityAt = this.now();
    this.persistRecord(record, true);
    const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, true);
    }
    const safeMsg = redactSecrets(rawMsg).slice(0, 400);
    this.appendLog(record, {
      kind: "error",
      title: `Engine Error: ${safeMsg.slice(0, 100)}`,
      isError: true,
      payload: { message: safeMsg },
    });
    if (existsSync(record.cwd)) {
      await this.qualityManager
        .runHooks("on_error", { cwd: record.cwd, errorMessage: safeMsg })
        .catch(() => undefined);
    }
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
    record.hasActiveTurn = false;
    if (record.pending.size === 0 && record.status === "running") {
      record.status = "idle";
    }
    record.lastActivityAt = this.now();
    this.persistRecord(record, true);
  }

  private async handlePermissionRequest(
    record: SessionRecord,
    ctx: EnginePermissionContext,
    respond: PermissionResponder,
  ): Promise<void> {
    if (record.permissionMode === "plan" && isPlanModeMutatingCall(ctx.toolName, ctx.input)) {
      const reason =
        "Mode Plan aktif (read-only): aksi pengubah file atau perintah shell mutating diblokir sampai rencana disetujui.";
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

    if (
      record.turnAllowedTools &&
      record.turnAllowedTools.length > 0 &&
      !isToolAllowedByAllowlist(ctx.toolName, record.turnAllowedTools)
    ) {
      const reason = `Perintah ini hanya mengizinkan tool [${record.turnAllowedTools.join(", ")}]; "${ctx.toolName}" diblokir.`;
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

    // Mode Bypass tetap menjaga blokir file rahasia & batas sandbox (sudah dievaluasi di atas),
    // namun mengizinkan tool di dalam workspace tanpa prompt konfirmasi interaktif.
    if (record.permissionMode === "bypassPermissions" && !verdict.forceAsk) {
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

  recordDiffRejected(cwd: string, filePath: string): void {
    const resolvedCwd = resolve(cwd);
    const matching = [...this.sessions.values()]
      .filter((r) => resolve(r.cwd) === resolvedCwd)
      .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))[0];
    const activeSkill = matching?.activeSkillSelection?.skillName ?? undefined;
    this.autoLearn.scheduleReflection({
      cwd: resolvedCwd,
      trigger: "diff_rejected",
      userCorrection: `User rejected a diff hunk in file ${filePath}. Avoid that edit style in ${filePath}.`,
      ...(matching ? { sessionId: matching.sessionId } : {}),
      ...(matching?.activeCheckpointId ? { checkpointId: matching.activeCheckpointId } : {}),
      ...(activeSkill ? { activeSkillName: activeSkill } : {}),
    });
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
