import { randomUUID } from "node:crypto";
import {
  parseCliEvent,
  permissionRequestPayloadSchema,
  type PermissionDecision,
  type PermissionRequestPayload,
  type SessionEventEnvelope,
  type SessionEventHandler,
  type SessionHistoryEntry,
  type SessionStatus,
  type SessionSummary,
  type StartSessionInput,
} from "@claude-gui/shared";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import { conflictError, forbiddenCwdError, notFoundError, validationError } from "./errors.js";
import { readSessionHistory } from "./history.js";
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
 * log, listener, pending, dan engine sendiri.
 */

export interface pendingPermissionRecord {
  payload: PermissionRequestPayload;
  respond: PermissionResponder;
  settled: boolean;
}

/**
 * Model A (gate perbaikan probe): `sessionId` adalah ID PUBLIK stabil —
 * UUID lokal sejak start (atau resumeSessionId bila diminta resume) — dan
 * tidak pernah berubah. `sdkSessionId` dari system/init SDK hanya INTERNAL:
 * nama file JSONL history dan identitas sesi di sisi CLI. Satu record per
 * sesi fisik; listSessions tidak pernah menampilkan dua baris untuk sesi
 * yang sama. FE memakai sessionId publik dari StartSessionResult.
 */
export interface SessionRecord {
  sessionId: string;
  /** ID sesi versi SDK (dari system/init), bila sudah teramati. Internal saja. */
  sdkSessionId?: string;
  cwd: string;
  title?: string;
  model?: string;
  permissionMode?: SessionSummary["permissionMode"];
  status: SessionStatus;
  lastActivityAt: string;
  seq: number;
  log: SessionEventEnvelope[];
  listeners: Set<SessionEventHandler>;
  pending: Map<string, pendingPermissionRecord>;
  engine: SdkEngine;
  /** true setelah first message dari engine selesai dihubungkan. */
  running: boolean;
}

export type EngineFactory = (
  input: StartSessionInput & { cwd: string },
  hooks: {
    onMessage(message: unknown): void;
    onError(error: unknown): void;
    onDone(): void;
    onPermissionRequest(ctx: EnginePermissionContext, respond: PermissionResponder): void;
  },
) => SdkEngine;

export interface SessionManagerDeps {
  config: ServerConfig;
  createEngine?: EngineFactory;
  /** Resolver direktori untuk validasi cwd (stat). Default fs nyata. */
  cwdExists?: (cwd: string) => Promise<boolean>;
  now?: () => string;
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

  constructor(deps: SessionManagerDeps) {
    this.config = deps.config;
    this.createEngine = deps.createEngine ?? defaultEngineFactory(deps.config);
    this.cwdExists =
      deps.cwdExists ??
      (async (cwd) => {
        const { stat } = await import("node:fs/promises");
        try {
          return (await stat(cwd)).isDirectory();
        } catch {
          return false;
        }
      });
    this.now = deps.now ?? isoNow;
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
    // Urutan: traversal/keluar root ditolak 403 SEBELUM cek keberadaan,
    // sehingga path di luar root tidak membocorkan info fs (ada/tidak).
    if (!isPathUnderRoots(resolved, this.config.allowedRoots)) {
      throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
    }
    if (!(await this.cwdExists(resolved))) {
      throw validationError(`cwd tidak ditemukan atau bukan direktori: ${cwd}`);
    }
    return resolved;
  }

  async startSession(input: StartSessionInput): Promise<{ sessionId: string; cwd: string }> {
    const cwd = await this.assertCwdAllowed(input.cwd);

    // Model A: sessionId publik = UUID lokal stabil sejak start (resume
    // memakai resumeSessionId apa adanya). sdkSessionId SDK disimpan
    // terpisah di record.sdkSessionId saat system/init tiba — tidak pernah
    // menjadi kunci registry kedua.
    const sessionId = input.resumeSessionId ?? randomUUID();

    const record: SessionRecord = {
      sessionId,
      cwd,
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
      ...(input.name !== undefined ? { title: input.name } : {}),
      status: "idle",
      lastActivityAt: this.now(),
      seq: 0,
      log: [],
      listeners: new Set<SessionEventHandler>(),
      pending: new Map<string, pendingPermissionRecord>(),
      engine: undefined as unknown as SdkEngine,
      running: false,
    };

    const engine = this.createEngine(
      { ...input, cwd },
      {
        onMessage: (message) => this.handleSdkMessage(record, message),
        onError: (error) => this.handleEngineError(record, error),
        onDone: () => this.handleEngineDone(record),
        onPermissionRequest: (ctx, respond) => this.handlePermissionRequest(record, ctx, respond),
      },
    );
    record.engine = engine;
    this.sessions.set(sessionId, record);
    engine.start();
    record.running = true;
    return { sessionId, cwd };
  }

  sendMessage(
    sessionId: string,
    text: string,
    attachments?: string[],
  ): { accepted: boolean; queued?: boolean } {
    const record = this.getRecord(sessionId);
    if (record.status === "stopped" || record.status === "error") {
      throw conflictError(`Sesi tidak aktif (status=${record.status})`);
    }
    const busy = record.status === "running" || record.status === "waiting_approval";
    const cleanAttachments = (attachments ?? []).map((a) => a.trim()).filter(Boolean);
    const promptText =
      cleanAttachments.length > 0
        ? `[Referenced files: ${cleanAttachments.join(", ")}]\n\n${text}`
        : text;
    if (record.title === undefined || record.title === "New session") {
      const compact = text.replace(/\s+/g, " ").trim();
      if (compact.length > 0) {
        record.title = compact.length > 52 ? `${compact.slice(0, 51)}…` : compact;
      }
    }
    record.engine.pushUserText(promptText);
    if (record.status === "idle") record.status = "running";
    record.lastActivityAt = this.now();
    return busy ? { accepted: true, queued: true } : { accepted: true };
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
      // Bedakan: belum pernah ada (404) vs sudah resolved (409) memakai log.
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
    // Abort engine memicu signal canUseTool; pending diselesaikan eksplisit
    // di sini (deny "Session stopped" + permission_resolved) SEBELUM abort
    // agar tidak ada race: engine settle attempt kedua diabaikan.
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
    // Sesi tidak ada sama sekali -> 404 sesi dari getRecord (pesan sesi).
    const record = this.getRecord(sessionId);
    // File JSONL bernama sdkSessionId (identitas CLI); fallback ID publik
    // bila adopsi belum terjadi. Keduanya absen -> 404 file menyebut ID yang
    // dicoba (di history.ts).
    return readSessionHistory({
      projectsDir: this.config.projectsDir,
      cwd: record.cwd,
      sessionId: record.sessionId,
      sdkSessionId: record.sdkSessionId,
    });
  }

  /** Kunci registry saat ini (untuk test/debug internal). */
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
    const envelope: SessionEventEnvelope = { sessionId: record.sessionId, seq: record.seq, event };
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
    // Model A: adopsi sdkSessionId HANYA ke field internal. JANGAN tambah
    // kunci kedua ke Map registry — itulah Bug 1 (listSessions ganda).
    // Lookup publik tetap lewat sessionId stabil di record.sessionId.
    if (
      event.type === "system" &&
      event.subtype === "init" &&
      typeof event.session_id === "string" &&
      event.session_id !== ""
    ) {
      record.sdkSessionId = event.session_id;
    }
    if (event.type === "result") {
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
    const rawMsg = error instanceof Error ? error.message : typeof error === "string" ? error : "Proses Claude SDK berhenti dengan error";
    // Jangan pernah bocorkan token rahasia dalam pesan error.
    const safeMsg = rawMsg.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]").slice(0, 400);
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

  private handlePermissionRequest(
    record: SessionRecord,
    ctx: EnginePermissionContext,
    respond: PermissionResponder,
  ): void {
    const payload = buildPermissionPayload(ctx);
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

  /**
   * Selesaikan satu kartu izin: emit permission_resolved SEBAGAI EVENT
   * TERMINAL KANONIS sebelum decision dikembalikan ke SDK (gate 4), lalu
   * panggil respond engine tepat satu kali.
   */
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
      if (!fromStop && record.status === "running") {
        // Turn berlanjut di engine; status running benar sampai result/done.
      }
    }
    record.lastActivityAt = this.now();
  }
}

/**
 * Bangun PermissionRequestPayload dari context callback SDK.
 * suggestions divalidasi schema shared; bila bentuk asing/tidak dikenal,
 * fallback [] (kartu tetap bisa dijawab allow/deny tanpa suggestion).
 */
export function buildPermissionPayload(ctx: EnginePermissionContext): PermissionRequestPayload {
  const candidate: Record<string, unknown> = {
    toolName: ctx.toolName,
    input: toJsonObject(ctx.input),
    toolUseID: ctx.toolUseID,
    suggestions: ctx.suggestions ?? [],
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
    // Kandidat minimal selalu valid kecuali toolName/toolUseID bukan string;
    // SDK menjamin keduanya string, jadi cabang ini hanya pengaman tipe.
    throw validationError("Payload permission tidak valid");
  }
  return fallback.data;
}
