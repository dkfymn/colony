import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import type {
  DatabaseSync as DatabaseSyncType,
  StatementSync,
} from "node:sqlite";
import type {
  CompactionRecord,
  SessionEffort,
  SessionPermissionMode,
  SessionStatus,
} from "@claude-gui/shared";
import type { ColonyContentBlock } from "./colony-engine/types.js";

/**
 * Registry sesi persisten berbasis SQLite (node:sqlite bawaan Node —
 * nol dependensi native, tidak perlu rebuild untuk Electron).
 *
 * Hanya metadata sesi yang disimpan; transkrip percakapan tetap file
 * JSONL Claude di ~/.claude/projects (ditulis SDK, dibaca history.ts).
 * Store menautkan sessionId publik Colony ke sdkSessionId milik SDK
 * agar sesi dapat pulih dan dilanjutkan setelah proses mati.
 *
 * Kegagalan membuka database (runtime tanpa node:sqlite, path tak
 * tertulis) tidak mematikan aplikasi: store menjadi no-op dan
 * SessionManager berjalan in-memory seperti sebelum persistence ada.
 */

export interface PersistedSession {
  sessionId: string;
  sdkSessionId?: string;
  cwd: string;
  title?: string;
  model?: string;
  permissionMode?: SessionPermissionMode;
  effort?: SessionEffort;
  contextBudget?: number;
  estimatedContextTokens?: number;
  compactionCount?: number;
  lastCompactedAt?: string;
  compactedSummary?: string;
  priorSdkSessionIds?: string[];
  status: SessionStatus;
  lastActivityAt: string;
  createdAt: string;
}

export function defaultSessionDbFile(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env["CLAUDE_GUI_SESSION_DB_FILE"];
  if (fromEnv !== undefined && fromEnv.trim() !== "") return resolve(fromEnv);
  return resolve(homedir(), ".claude-gui", "colony.db");
}

interface SessionRow {
  session_id: string;
  sdk_session_id: string | null;
  cwd: string;
  title: string | null;
  model: string | null;
  permission_mode: string | null;
  effort: string | null;
  context_budget: number | null;
  estimated_context_tokens: number | null;
  compaction_count: number | null;
  last_compacted_at: string | null;
  compacted_summary: string | null;
  prior_sdk_session_ids: string | null;
  status: string;
  last_activity_at: string;
  created_at: string;
}

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  sdk_session_id TEXT,
  cwd TEXT NOT NULL,
  title TEXT,
  model TEXT,
  permission_mode TEXT,
  effort TEXT,
  context_budget INTEGER,
  estimated_context_tokens INTEGER,
  compaction_count INTEGER,
  last_compacted_at TEXT,
  compacted_summary TEXT,
  prior_sdk_session_ids TEXT,
  status TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  created_at TEXT NOT NULL
)`;

const UPSERT_SQL = `
INSERT INTO sessions (
  session_id, sdk_session_id, cwd, title, model, permission_mode, effort,
  context_budget, estimated_context_tokens, compaction_count, last_compacted_at,
  compacted_summary, prior_sdk_session_ids,
  status, last_activity_at, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(session_id) DO UPDATE SET
  sdk_session_id = excluded.sdk_session_id,
  cwd = excluded.cwd,
  title = excluded.title,
  model = excluded.model,
  permission_mode = excluded.permission_mode,
  effort = excluded.effort,
  context_budget = excluded.context_budget,
  estimated_context_tokens = excluded.estimated_context_tokens,
  compaction_count = excluded.compaction_count,
  last_compacted_at = excluded.last_compacted_at,
  compacted_summary = excluded.compacted_summary,
  prior_sdk_session_ids = excluded.prior_sdk_session_ids,
  status = excluded.status,
  last_activity_at = excluded.last_activity_at`;

export interface PersistedSessionArtifact {
  sessionId: string;
  path: string;
  title: string;
  updatedAt: string;
}

interface ArtifactRow {
  session_id: string;
  path: string;
  title: string;
  updated_at: string;
}

const CREATE_ARTIFACTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS session_artifacts (
  session_id TEXT NOT NULL,
  path TEXT NOT NULL,
  title TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (session_id, path)
)`;

const UPSERT_ARTIFACT_SQL = `
INSERT INTO session_artifacts (session_id, path, title, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(session_id, path) DO UPDATE SET
  title = excluded.title,
  updated_at = excluded.updated_at`;

interface CompactionRow {
  id: string;
  session_id: string;
  summary: string;
  before_tokens: number;
  after_tokens: number;
  kept_turns: number;
  method: string;
  created_at: string;
}

const CREATE_COMPACTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS session_compactions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_tokens INTEGER NOT NULL,
  after_tokens INTEGER NOT NULL,
  kept_turns INTEGER NOT NULL,
  method TEXT NOT NULL,
  created_at TEXT NOT NULL
)`;

const INSERT_COMPACTION_SQL = `
INSERT OR REPLACE INTO session_compactions (
  id, session_id, summary, before_tokens, after_tokens, kept_turns, method, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

export interface PersistedSessionMessage {
  id: string;
  sessionId: string;
  seq: number;
  role: "user" | "assistant";
  content: ColonyContentBlock[];
  model?: string;
  compacted: boolean;
  createdAt: string;
}

interface MessageRow {
  id: string;
  session_id: string;
  seq: number;
  role: string;
  content_json: string;
  model: string | null;
  compacted: number;
  created_at: string;
}

const CREATE_MESSAGES_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS session_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  content_json TEXT NOT NULL,
  model TEXT,
  compacted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_messages_session_seq
  ON session_messages (session_id, seq)`;

const INSERT_MESSAGE_SQL = `
INSERT OR REPLACE INTO session_messages (
  id, session_id, seq, role, content_json, model, compacted, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

function isRealUserPromptBlocks(blocks: readonly ColonyContentBlock[]): boolean {
  if (blocks.length === 0) return false;
  return blocks.some((b) => b.type !== "tool_result");
}

function parseContentBlocksJson(raw: string): ColonyContentBlock[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is ColonyContentBlock =>
        typeof b === "object" && b !== null && typeof (b as { type?: unknown }).type === "string",
    );
  } catch {
    return [];
  }
}

function parseStringArrayJson(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    const list = parsed.filter((x): x is string => typeof x === "string" && x.trim() !== "");
    return list.length > 0 ? list : undefined;
  } catch {
    return undefined;
  }
}

export class SessionStore {
  readonly dbPath: string;
  private db: DatabaseSyncType | null = null;
  private upsertStmt: StatementSync | null = null;
  private listStmt: StatementSync | null = null;
  private deleteStmt: StatementSync | null = null;
  private upsertArtifactStmt: StatementSync | null = null;
  private listArtifactsStmt: StatementSync | null = null;
  private deleteArtifactStmt: StatementSync | null = null;
  private deleteSessionArtifactsStmt: StatementSync | null = null;
  private insertCompactionStmt: StatementSync | null = null;
  private listCompactionsStmt: StatementSync | null = null;
  private deleteSessionCompactionsStmt: StatementSync | null = null;
  private insertMessageStmt: StatementSync | null = null;
  private nextMessageSeqStmt: StatementSync | null = null;
  private listMessagesStmt: StatementSync | null = null;
  private listActiveMessagesStmt: StatementSync | null = null;
  private markMessagesCompactedStmt: StatementSync | null = null;
  private markAllMessagesCompactedStmt: StatementSync | null = null;
  private deleteSessionMessagesStmt: StatementSync | null = null;

  constructor(dbPath: string) {
    this.dbPath = dbPath === ":memory:" ? dbPath : resolve(dbPath);
    try {
      if (this.dbPath !== ":memory:") {
        mkdirSync(dirname(this.dbPath), { recursive: true });
      }
      // Dimuat dinamis: runtime tanpa node:sqlite (mis. Electron lama)
      // harus gagal-lembut menjadi store no-op, bukan crash saat import.
      const requireFn = createRequire(import.meta.url);
      const sqlite = requireFn("node:sqlite") as {
        DatabaseSync: typeof DatabaseSyncType;
      };
      const db = new sqlite.DatabaseSync(this.dbPath);
      db.exec(CREATE_TABLE_SQL);
      db.exec(CREATE_ARTIFACTS_TABLE_SQL);
      db.exec(CREATE_COMPACTIONS_TABLE_SQL);
      db.exec(CREATE_MESSAGES_TABLE_SQL);
      // Migrasi DB lama: tambah kolom konteks bila belum ada.
      const cols = db.prepare("PRAGMA table_info(sessions)").all() as unknown as Array<{
        name: string;
      }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has("context_budget")) {
        db.exec("ALTER TABLE sessions ADD COLUMN context_budget INTEGER");
      }
      if (!colNames.has("estimated_context_tokens")) {
        db.exec("ALTER TABLE sessions ADD COLUMN estimated_context_tokens INTEGER");
      }
      if (!colNames.has("compaction_count")) {
        db.exec("ALTER TABLE sessions ADD COLUMN compaction_count INTEGER");
      }
      if (!colNames.has("last_compacted_at")) {
        db.exec("ALTER TABLE sessions ADD COLUMN last_compacted_at TEXT");
      }
      if (!colNames.has("compacted_summary")) {
        db.exec("ALTER TABLE sessions ADD COLUMN compacted_summary TEXT");
      }
      if (!colNames.has("prior_sdk_session_ids")) {
        db.exec("ALTER TABLE sessions ADD COLUMN prior_sdk_session_ids TEXT");
      }
      if (this.dbPath !== ":memory:") {
        db.exec("PRAGMA journal_mode=WAL");
        db.exec("PRAGMA synchronous=NORMAL");
      }
      this.db = db;
    } catch (err) {
      console.warn(
        `[session-store] database tidak dapat dibuka (${this.dbPath}), persistence sesi dinonaktifkan: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      this.db = null;
    }
  }

  get enabled(): boolean {
    return this.db !== null;
  }

  upsertSession(row: PersistedSession): void {
    const db = this.db;
    if (db === null) return;
    try {
      this.upsertStmt ??= db.prepare(UPSERT_SQL);
      this.upsertStmt.run(
        row.sessionId,
        row.sdkSessionId ?? null,
        row.cwd,
        row.title ?? null,
        row.model ?? null,
        row.permissionMode ?? null,
        row.effort ?? null,
        row.contextBudget !== undefined ? Math.round(row.contextBudget) : null,
        row.estimatedContextTokens !== undefined
          ? Math.max(0, Math.round(row.estimatedContextTokens))
          : null,
        row.compactionCount !== undefined ? Math.max(0, Math.round(row.compactionCount)) : null,
        row.lastCompactedAt ?? null,
        row.compactedSummary ?? null,
        row.priorSdkSessionIds && row.priorSdkSessionIds.length > 0
          ? JSON.stringify(row.priorSdkSessionIds)
          : null,
        row.status,
        row.lastActivityAt,
        row.createdAt || row.lastActivityAt,
      );
    } catch (err) {
      console.warn(
        `[session-store] upsert gagal untuk sesi ${row.sessionId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  listSessions(): PersistedSession[] {
    const db = this.db;
    if (db === null) return [];
    try {
      this.listStmt ??= db.prepare(
        `SELECT session_id, sdk_session_id, cwd, title, model, permission_mode, effort,
                context_budget, estimated_context_tokens, compaction_count, last_compacted_at,
                compacted_summary, prior_sdk_session_ids,
                status, last_activity_at, created_at
         FROM sessions
         ORDER BY last_activity_at ASC, created_at ASC`,
      );
      const rows = this.listStmt.all() as unknown as SessionRow[];
      return rows.map((r) => {
        const priorIds = parseStringArrayJson(r.prior_sdk_session_ids);
        return {
          sessionId: r.session_id,
          ...(r.sdk_session_id ? { sdkSessionId: r.sdk_session_id } : {}),
          cwd: r.cwd,
          ...(r.title ? { title: r.title } : {}),
          ...(r.model ? { model: r.model } : {}),
          ...(r.permission_mode
            ? { permissionMode: r.permission_mode as SessionPermissionMode }
            : {}),
          ...(r.effort ? { effort: r.effort as SessionEffort } : {}),
          ...(r.context_budget ? { contextBudget: r.context_budget } : {}),
          ...(r.estimated_context_tokens !== null && r.estimated_context_tokens !== undefined
            ? { estimatedContextTokens: Math.max(0, r.estimated_context_tokens) }
            : {}),
          ...(r.compaction_count !== null && r.compaction_count !== undefined
            ? { compactionCount: Math.max(0, r.compaction_count) }
            : {}),
          ...(r.last_compacted_at ? { lastCompactedAt: r.last_compacted_at } : {}),
          ...(r.compacted_summary ? { compactedSummary: r.compacted_summary } : {}),
          ...(priorIds !== undefined ? { priorSdkSessionIds: priorIds } : {}),
          status: r.status as SessionStatus,
          lastActivityAt: r.last_activity_at,
          createdAt: r.created_at,
        };
      });
    } catch (err) {
      console.warn(
        `[session-store] list gagal: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
  }

  deleteSession(sessionId: string): void {
    const db = this.db;
    if (db === null) return;
    try {
      this.deleteStmt ??= db.prepare("DELETE FROM sessions WHERE session_id = ?");
      this.deleteStmt.run(sessionId);
      this.deleteSessionArtifactsStmt ??= db.prepare(
        "DELETE FROM session_artifacts WHERE session_id = ?",
      );
      this.deleteSessionArtifactsStmt.run(sessionId);
      this.deleteSessionCompactionsStmt ??= db.prepare(
        "DELETE FROM session_compactions WHERE session_id = ?",
      );
      this.deleteSessionCompactionsStmt.run(sessionId);
      this.deleteSessionMessagesStmt ??= db.prepare(
        "DELETE FROM session_messages WHERE session_id = ?",
      );
      this.deleteSessionMessagesStmt.run(sessionId);
    } catch {
      // best-effort: baris yatim lebih baik daripada crash.
    }
  }

  insertCompaction(sessionId: string, record: CompactionRecord): void {
    const db = this.db;
    if (db === null) return;
    try {
      this.insertCompactionStmt ??= db.prepare(INSERT_COMPACTION_SQL);
      this.insertCompactionStmt.run(
        record.id,
        sessionId,
        record.summary,
        Math.max(0, Math.round(record.beforeTokens)),
        Math.max(0, Math.round(record.afterTokens)),
        Math.max(0, Math.round(record.keptTurns)),
        record.method,
        record.createdAt,
      );
    } catch {
      // best-effort
    }
  }

  listCompactions(sessionId: string): CompactionRecord[] {
    const db = this.db;
    if (db === null) return [];
    try {
      this.listCompactionsStmt ??= db.prepare(
        `SELECT id, session_id, summary, before_tokens, after_tokens, kept_turns, method, created_at
         FROM session_compactions
         WHERE session_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      );
      const rows = this.listCompactionsStmt.all(sessionId) as unknown as CompactionRow[];
      return rows.map((r) => ({
        id: r.id,
        summary: r.summary,
        beforeTokens: Math.max(0, r.before_tokens),
        afterTokens: Math.max(0, r.after_tokens),
        keptTurns: Math.max(0, r.kept_turns),
        method: r.method === "llm" ? "llm" : "fallback",
        createdAt: r.created_at,
      }));
    } catch {
      return [];
    }
  }

  upsertArtifact(row: PersistedSessionArtifact): void {
    const db = this.db;
    if (db === null) return;
    try {
      this.upsertArtifactStmt ??= db.prepare(UPSERT_ARTIFACT_SQL);
      this.upsertArtifactStmt.run(row.sessionId, row.path, row.title, row.updatedAt);
    } catch {
      // best-effort
    }
  }

  listArtifacts(sessionId: string): PersistedSessionArtifact[] {
    const db = this.db;
    if (db === null) return [];
    try {
      this.listArtifactsStmt ??= db.prepare(
        `SELECT session_id, path, title, updated_at
         FROM session_artifacts
         WHERE session_id = ?
         ORDER BY updated_at DESC`,
      );
      const rows = this.listArtifactsStmt.all(sessionId) as unknown as ArtifactRow[];
      return rows.map((r) => ({
        sessionId: r.session_id,
        path: r.path,
        title: r.title,
        updatedAt: r.updated_at,
      }));
    } catch {
      return [];
    }
  }

  deleteArtifact(sessionId: string, path: string): void {
    const db = this.db;
    if (db === null) return;
    try {
      this.deleteArtifactStmt ??= db.prepare(
        "DELETE FROM session_artifacts WHERE session_id = ? AND path = ?",
      );
      this.deleteArtifactStmt.run(sessionId, path);
    } catch {
      // best-effort
    }
  }

  appendMessage(input: {
    id: string;
    sessionId: string;
    role: "user" | "assistant";
    content: ColonyContentBlock[];
    model?: string;
    compacted?: boolean;
    createdAt: string;
    seq?: number;
  }): PersistedSessionMessage {
    const db = this.db;
    let seq = input.seq;
    if (db !== null && seq === undefined) {
      try {
        this.nextMessageSeqStmt ??= db.prepare(
          "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM session_messages WHERE session_id = ?",
        );
        const row = this.nextMessageSeqStmt.get(input.sessionId) as { max_seq?: number } | undefined;
        seq = (row?.max_seq ?? 0) + 1;
      } catch {
        seq = 1;
      }
    }
    const finalSeq = seq ?? 1;
    const compacted = Boolean(input.compacted);
    const saved: PersistedSessionMessage = {
      id: input.id,
      sessionId: input.sessionId,
      seq: finalSeq,
      role: input.role,
      content: input.content,
      ...(input.model !== undefined ? { model: input.model } : {}),
      compacted,
      createdAt: input.createdAt,
    };
    if (db === null) return saved;
    try {
      this.insertMessageStmt ??= db.prepare(INSERT_MESSAGE_SQL);
      this.insertMessageStmt.run(
        saved.id,
        saved.sessionId,
        saved.seq,
        saved.role,
        JSON.stringify(saved.content),
        saved.model ?? null,
        saved.compacted ? 1 : 0,
        saved.createdAt,
      );
    } catch (err) {
      console.warn(
        `[session-store] appendMessage gagal untuk sesi ${input.sessionId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    return saved;
  }

  listMessages(
    sessionId: string,
    opts?: { activeOnly?: boolean },
  ): PersistedSessionMessage[] {
    const db = this.db;
    if (db === null) return [];
    try {
      let rows: MessageRow[];
      if (opts?.activeOnly) {
        this.listActiveMessagesStmt ??= db.prepare(
          `SELECT id, session_id, seq, role, content_json, model, compacted, created_at
           FROM session_messages
           WHERE session_id = ? AND compacted = 0
           ORDER BY seq ASC`,
        );
        rows = this.listActiveMessagesStmt.all(sessionId) as unknown as MessageRow[];
      } else {
        this.listMessagesStmt ??= db.prepare(
          `SELECT id, session_id, seq, role, content_json, model, compacted, created_at
           FROM session_messages
           WHERE session_id = ?
           ORDER BY seq ASC`,
        );
        rows = this.listMessagesStmt.all(sessionId) as unknown as MessageRow[];
      }
      return rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        seq: r.seq,
        role: r.role === "assistant" ? "assistant" : "user",
        content: parseContentBlocksJson(r.content_json),
        ...(r.model ? { model: r.model } : {}),
        compacted: r.compacted === 1,
        createdAt: r.created_at,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Tandai pesan lama sebagai `compacted = 1` sambil menyisakan paling banyak
   * `keepLastUserTurns` giliran user nyata terakhir (`compacted = 0`).
   * Seluruh pesan tetap tersimpan agar riwayat UI tidak hilang (gaya OpenCode).
   */
  markMessagesCompacted(
    sessionId: string,
    keepLastUserTurns: number,
  ): { compactedCount: number; keptCount: number } {
    const db = this.db;
    if (db === null) return { compactedCount: 0, keptCount: 0 };
    const active = this.listMessages(sessionId, { activeOnly: true });
    if (active.length === 0) return { compactedCount: 0, keptCount: 0 };

    const keep = Math.max(0, Math.floor(keepLastUserTurns));
    if (keep === 0) {
      try {
        this.markAllMessagesCompactedStmt ??= db.prepare(
          "UPDATE session_messages SET compacted = 1 WHERE session_id = ? AND compacted = 0",
        );
        this.markAllMessagesCompactedStmt.run(sessionId);
      } catch {
        // best-effort
      }
      return { compactedCount: active.length, keptCount: 0 };
    }

    const userTurnStartIndices: number[] = [];
    for (let i = 0; i < active.length; i++) {
      const m = active[i]!;
      if (m.role === "user" && isRealUserPromptBlocks(m.content)) {
        userTurnStartIndices.push(i);
      }
    }

    if (userTurnStartIndices.length <= keep) {
      return { compactedCount: 0, keptCount: active.length };
    }

    const cutoffIndex = userTurnStartIndices[userTurnStartIndices.length - keep]!;
    const cutoffSeq = active[cutoffIndex]!.seq;
    try {
      this.markMessagesCompactedStmt ??= db.prepare(
        "UPDATE session_messages SET compacted = 1 WHERE session_id = ? AND compacted = 0 AND seq < ?",
      );
      this.markMessagesCompactedStmt.run(sessionId, cutoffSeq);
    } catch {
      // best-effort
    }
    return {
      compactedCount: cutoffIndex,
      keptCount: active.length - cutoffIndex,
    };
  }

  close(): void {
    if (this.db !== null) {
      try {
        this.db.close();
      } catch {
        // abaikan: close ganda / sudah ditutup.
      }
      this.db = null;
      this.upsertStmt = null;
      this.listStmt = null;
      this.deleteStmt = null;
      this.upsertArtifactStmt = null;
      this.listArtifactsStmt = null;
      this.deleteArtifactStmt = null;
      this.deleteSessionArtifactsStmt = null;
      this.insertCompactionStmt = null;
      this.listCompactionsStmt = null;
      this.deleteSessionCompactionsStmt = null;
      this.insertMessageStmt = null;
      this.nextMessageSeqStmt = null;
      this.listMessagesStmt = null;
      this.listActiveMessagesStmt = null;
      this.markMessagesCompactedStmt = null;
      this.markAllMessagesCompactedStmt = null;
      this.deleteSessionMessagesStmt = null;
    }
  }
}
