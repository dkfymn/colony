import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import {
  parseCliEvent,
  permissionRequestPayloadSchema,
  type CheckpointSummary,
  type PermissionDecision,
  type PermissionRequestPayload,
  type RestoreCheckpointResult,
  type RewindMode,
  type RewindSessionResult,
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

/**
 * Registry sesi: satu proses SDK per sesi, seq monoton per sesi (mulai 1),
 * event log in-memory untuk replay afterSeq (dicap config.eventLogCap,
 * buang dari depan — FE yang tertinggal lebih dari cap harus memuat ulang
 * dari history/stat harness, bukan replay), dan pending permissions.
 *
 * Tidak ada state global antar-sesi: setiap SessionRecord membawa seq,
 * log, listener, pending, checkpoint turn, dan engine sendiri.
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
  /** Panjang record.log tepat sebelum turn ini dimulai (untuk rewind chat). */
  logStartLength: number;
}

export interface SessionRecord {
  sessionId: string;
  /** ID sesi versi SDK (dari system/init), bila sudah teramati. Internal saja. */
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
  /** true setelah first message dari engine selesai dihubungkan. */
  running: boolean;
  /** Jumlah turn yang sudah dikirim pada sesi ini (untuk F01/F02). */
  turnCount: number;
  activeCheckpointId?: string;
  turns: TurnMarker[];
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
  /** Resolver direktori untuk validasi cwd (stat). Default fs nyata. */
  cwdExists?: (cwd: string) => Promise<boolean>;
  now?: () => string;
  checkpoints?: CheckpointManager;
  safetyPolicies?: SafetyPolicyStore;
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

export class SessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly config: ServerConfig;
  private readonly createEngine: EngineFactory;
  private readonly cwdExists: (cwd: string) => Promise<boolean>;
  private readonly now: () => string;
  readonly checkpoints: CheckpointManager;
  readonly safetyPolicies: SafetyPolicyStore;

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
        onMessage: (message) => this.handleSdkMessage(record, message),
        onError: (error) => this.handleEngineError(record, error),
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

  async startSession(input: StartSessionInput): Promise<{ sessionId: string; cwd: string }> {
    const cwd = await this.assertCwdAllowed(input.cwd);
    const sessionId = input.resumeSessionId ?? randomUUID();

    const record: SessionRecord = {
      sessionId,
      cwd,
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
      ...(input.name !== undefined ? { title: input.name } : {}),
      startInput: { ...input, cwd },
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
  ): Promise<{ accepted: boolean; queued?: boolean; checkpointId?: string }> {
    const record = this.getRecord(sessionId);
    if (record.status === "stopped" || record.status === "error") {
      throw conflictError(`Sesi tidak aktif (status=${record.status})`);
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
      // Jika file nyata ada dan mengandung pola API key, inline versi yang sudah direduksi
      // agar key tidak ikut terkirim mentah saat agent membacanya.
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
    record.turnCount += 1;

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
    };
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

  /**
   * F02 Rewind: mundur ke titik sebelum turnIndex dengan mode
   * `chat` (riwayat percakapan saja), `code` (file kerja saja), atau `both`.
   */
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
      // Hentikan engine lama dan bersihkan pending permissions.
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
      record.turnCount = keptTurns.length;
      const lastCp = keptTurns[keptTurns.length - 1]?.checkpointId;
      if (lastCp !== undefined) record.activeCheckpointId = lastCp;
      else delete record.activeCheckpointId;
      delete record.sdkSessionId;

      // Bangun ulang engine bersih; bila ada turn sebelumnya, sertakan ringkasan konteksnya.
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
      // engine.stop() tidak boleh menggagalkan stop; status tetap stopped.
    }
    record.status = "stopped";
    record.lastActivityAt = this.now();
    return { stopped: true };
  }

  /** Hentikan semua sesi yang belum stopped (dipakai close() startServer). Aman dipanggil ulang. */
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
        // engine.stop() tidak boleh menggagalkan shutdown massal.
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
        ...(record.model !== undefined ? { model: record.model } : {}),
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

  /** Snapshot log untuk replay/test (salinan array; envelope tidak dimutasi). */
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
    // F04: pastikan tidak ada API key / secret tertulis di event log maupun SSE stream.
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
        // Listener SSE yang mati tidak boleh menghentikan sesi SDK.
      }
    }
    return envelope;
  }

  private handleSdkMessage(record: SessionRecord, message: unknown): void {
    const event = parseCliEvent(message);
    this.emit(record, event);
    if (
      event.type === "system" &&
      event.subtype === "init" &&
      typeof event.session_id === "string" &&
      event.session_id !== ""
    ) {
      record.sdkSessionId = event.session_id;
    }
    if (event.type === "result") {
      if (record.activeCheckpointId !== undefined && existsSync(record.cwd)) {
        void this.checkpoints
          .refreshChangedFiles(record.cwd, record.activeCheckpointId)
          .catch(() => undefined);
      }
      if (record.pending.size === 0 && record.status !== "stopped") {
        record.status = "idle";
      }
    } else if (record.status === "idle") {
      record.status = "running";
    }
  }

  private handleEngineError(record: SessionRecord, error?: unknown): void {
    if (record.status === "stopped") return;
    record.status = "error";
    record.lastActivityAt = this.now();
    const deny: PermissionDecision = { behavior: "deny", message: "Session stopped" };
    for (const toolUseID of [...record.pending.keys()]) {
      this.settlePermission(record, toolUseID, deny, true);
    }
    const rawMsg =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Proses Claude SDK berhenti dengan error";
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
    if (record.status === "stopped" || record.status === "error") return;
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
    // Defense-in-depth F03/F04/F05 di canUseTool:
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

/**
 * Bangun PermissionRequestPayload dari context callback SDK + metadata safety P0.
 */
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
