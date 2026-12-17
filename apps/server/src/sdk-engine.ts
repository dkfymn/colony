import type {
  ImageAttachment,
  JsonObject,
  PermissionDecision,
  SessionEffort,
  SessionPermissionMode,
} from "@claude-gui/shared";
import type { SafetyEvaluation } from "./safety-policy.js";

/**
 * Kontrak antarmuka mesin sesi Colony (100% MIT, bebas dependensi proprietary).
 * Implementasi produksi berjalan di atas Colony Native Engine
 * (`apps/server/src/colony-engine/`), sedangkan unit test dapat menyuntikkan
 * fake engine yang mematuhi kontrak `SdkEngine` yang sama.
 */

export type SdkEngineEvent =
  | { kind: "message"; message: unknown }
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
}

export interface SdkEngine {
  /** Mulai mesin sesi; setiap pesan diteruskan ke hooks.onMessage. */
  start(): void;
  /** Masukkan satu pesan user (teks + gambar opsional) ke stream sesi yang sama (multi-turn). */
  pushUserText(text: string, images?: ImageAttachment[]): void;
  /** Abort proses + hentikan stream + bersihkan resource (< 1s). Idempoten di sisi engine. */
  stop(): void;
  /** Terapkan hasil compaction langsung di memori & SQLite tanpa restart proses. */
  applyCompaction?(summary: string, keepLastUserTurns: number): void;
}

export interface EngineHooks {
  onMessage(message: unknown): void;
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
 * Normalisasi objek arbitrer menjadi JsonObject aman untuk payload kontrak shared.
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
