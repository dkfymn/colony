import type { ImageAttachment, SessionEffort } from "@claude-gui/shared";

/**
 * Kontrak internal Colony Engine (100% MIT, bebas dependensi proprietary).
 * Dirancang modular agar:
 *  - Tahap 1: Streaming LLM Client (9Router Anthropic + OpenAI SSE) + Agent Loop
 *  - Tahap 2: Built-in Tools (Read/Write/Edit/MultiEdit/LS/Glob/Grep/Bash/WebFetch)
 *  - Tahap 3: Native SQLite Transcript + MCP Bridge (@modelcontextprotocol/sdk)
 * dapat dipasang bersih tanpa mengubah SessionManager maupun UI.
 */

export type ColonyContentBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | {
      type: "image";
      source: {
        type: "base64";
        media_type: ImageAttachment["mediaType"];
        data: string;
      };
    }
  | {
      type: "tool_use";
      id: string;
      name: string;
      input: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      tool_use_id: string;
      content: string;
      is_error?: boolean;
    };

export interface ColonyMessage {
  role: "user" | "assistant";
  content: ColonyContentBlock[];
}

export interface ColonyToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  /** True untuk tool read-only (Read, LS, Glob, Grep, WebFetch) agar dieksekusi paralel ala OpenCode. */
  readOnly?: boolean;
}

export interface ColonyToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ColonyUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

export interface ColonyStreamCallbacks {
  onThinkingDelta?: (delta: string) => void;
  onTextDelta?: (delta: string) => void;
  onToolUseStart?: (id: string, name: string) => void;
}

export interface ColonyLlmTurnRequest {
  model?: string;
  system: string;
  messages: ColonyMessage[];
  tools: ColonyToolDefinition[];
  effort?: SessionEffort;
  maxTokens?: number;
}

export interface ColonyLlmTurnResult {
  model: string;
  stopReason: string;
  contentBlocks: ColonyContentBlock[];
  toolCalls: ColonyToolCall[];
  usage: ColonyUsage;
}

export class ColonyLlmError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ColonyLlmError";
    if (status !== undefined) this.status = status;
  }
}

export interface ColonyLlmProvider {
  streamTurn(
    request: ColonyLlmTurnRequest,
    callbacks: ColonyStreamCallbacks,
    signal: AbortSignal,
  ): Promise<ColonyLlmTurnResult>;
}

export interface ColonyToolExecutionContext {
  cwd: string;
  sessionId: string;
  signal: AbortSignal;
}

export interface ColonyToolExecutionResult {
  content: string;
  isError?: boolean;
}

export interface ColonyToolExecutor {
  definitions(): ColonyToolDefinition[];
  isReadOnly(toolName: string): boolean;
  execute(
    call: ColonyToolCall,
    ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult>;
  /** Opsional: inisialisasi lazy (mis. koneksi MCP servers sebelum turn pertama). */
  prepare?(): Promise<void>;
  /** Opsional: bersihkan resource (mis. tutup child process MCP stdio saat engine berhenti). */
  dispose?(): Promise<void>;
}
