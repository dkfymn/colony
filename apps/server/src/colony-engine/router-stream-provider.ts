import { readFile } from "node:fs/promises";
import type { SessionEffort } from "@claude-gui/shared";
import { DEFAULT_ROUTER_BASE_URL, type FetchImpl } from "../router-client.js";
import {
  ColonyLlmError,
  type ColonyContentBlock,
  type ColonyLlmProvider,
  type ColonyLlmTurnRequest,
  type ColonyLlmTurnResult,
  type ColonyMessage,
  type ColonyStreamCallbacks,
  type ColonyToolCall,
  type ColonyUsage,
} from "./types.js";

export interface RouterStreamProviderDeps {
  settingsFile: string;
  fetchImpl?: FetchImpl;
}

interface RouterSettings {
  baseUrl: string;
  token?: string;
  defaultModel: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeJsonParse(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function effortToThinkingBudget(effort: SessionEffort | undefined): number | undefined {
  switch (effort) {
    case "high":
      return 8_000;
    case "xhigh":
      return 16_000;
    case "max":
      return 24_000;
    default:
      return undefined;
  }
}

async function readRouterSettings(settingsFile: string): Promise<RouterSettings> {
  try {
    const raw = await readFile(settingsFile, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    const env = isRecord(parsed) && isRecord(parsed["env"]) ? parsed["env"] : {};
    const rawBase =
      typeof env["ANTHROPIC_BASE_URL"] === "string" && env["ANTHROPIC_BASE_URL"].trim() !== ""
        ? env["ANTHROPIC_BASE_URL"].trim().replace(/\/+$/, "")
        : DEFAULT_ROUTER_BASE_URL;
    const token =
      typeof env["ANTHROPIC_AUTH_TOKEN"] === "string" && env["ANTHROPIC_AUTH_TOKEN"].trim() !== ""
        ? env["ANTHROPIC_AUTH_TOKEN"].trim()
        : undefined;
    const defaultModel =
      (typeof env["ANTHROPIC_DEFAULT_SONNET_MODEL"] === "string" &&
      env["ANTHROPIC_DEFAULT_SONNET_MODEL"].trim() !== ""
        ? env["ANTHROPIC_DEFAULT_SONNET_MODEL"].trim()
        : undefined) ??
      (typeof env["ANTHROPIC_DEFAULT_OPUS_MODEL"] === "string" &&
      env["ANTHROPIC_DEFAULT_OPUS_MODEL"].trim() !== ""
        ? env["ANTHROPIC_DEFAULT_OPUS_MODEL"].trim()
        : undefined) ??
      (typeof env["ANTHROPIC_DEFAULT_HAIKU_MODEL"] === "string" &&
      env["ANTHROPIC_DEFAULT_HAIKU_MODEL"].trim() !== ""
        ? env["ANTHROPIC_DEFAULT_HAIKU_MODEL"].trim()
        : undefined) ??
      "claude-sonnet-4-5";
    return {
      baseUrl: rawBase,
      ...(token !== undefined ? { token } : {}),
      defaultModel,
    };
  } catch {
    return {
      baseUrl: DEFAULT_ROUTER_BASE_URL,
      defaultModel: "claude-sonnet-4-5",
    };
  }
}

function toAnthropicMessages(messages: ColonyMessage[]): unknown[] {
  return messages.map((msg) => ({
    role: msg.role,
    content: msg.content
      .filter((b) => b.type !== "thinking")
      .map((block) => {
        if (block.type === "text") {
          return { type: "text", text: block.text };
        }
        if (block.type === "image") {
          return {
            type: "image",
            source: {
              type: "base64",
              media_type: block.source.media_type,
              data: block.source.data,
            },
          };
        }
        if (block.type === "tool_use") {
          return {
            type: "tool_use",
            id: block.id,
            name: block.name,
            input: block.input,
          };
        }
        if (block.type === "tool_result") {
          return {
            type: "tool_result",
            tool_use_id: block.tool_use_id,
            content: block.content,
            ...(block.is_error ? { is_error: true } : {}),
          };
        }
        return { type: "text", text: "" };
      }),
  }));
}

function toOpenAiMessages(system: string, messages: ColonyMessage[]): unknown[] {
  const out: unknown[] = [];
  if (system.trim()) {
    out.push({ role: "system", content: system });
  }
  for (const msg of messages) {
    if (msg.role === "assistant") {
      const text = msg.content
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("");
      const toolCalls = msg.content
        .filter((b): b is Extract<ColonyContentBlock, { type: "tool_use" }> => b.type === "tool_use")
        .map((b) => ({
          id: b.id,
          type: "function",
          function: {
            name: b.name,
            arguments: JSON.stringify(b.input),
          },
        }));
      out.push({
        role: "assistant",
        content: text || null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
      continue;
    }

    const toolResults = msg.content.filter(
      (b): b is Extract<ColonyContentBlock, { type: "tool_result" }> => b.type === "tool_result",
    );
    if (toolResults.length > 0) {
      for (const tr of toolResults) {
        out.push({
          role: "tool",
          tool_call_id: tr.tool_use_id,
          content: tr.content,
        });
      }
    }
    const nonTool = msg.content.filter((b) => b.type !== "tool_result");
    if (nonTool.length > 0) {
      const hasImages = nonTool.some((b) => b.type === "image");
      if (!hasImages) {
        const text = nonTool
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        if (text) out.push({ role: "user", content: text });
      } else {
        out.push({
          role: "user",
          content: nonTool.map((b) => {
            if (b.type === "image") {
              return {
                type: "image_url",
                image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` },
              };
            }
            return { type: "text", text: b.type === "text" ? b.text : "" };
          }),
        });
      }
    }
  }
  return out;
}

async function consumeSseFrames(
  response: Response,
  signal: AbortSignal,
  onData: (data: string) => void,
): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const drain = (flush: boolean) => {
    buffer = buffer.replace(/\r\n/g, "\n");
    let idx = buffer.indexOf("\n\n");
    while (idx >= 0) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const dataLines: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      const payload = dataLines.join("\n").trim();
      if (payload) onData(payload);
      idx = buffer.indexOf("\n\n");
    }
    if (flush && buffer.trim()) {
      const dataLines: string[] = [];
      for (const line of buffer.split("\n")) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      const payload = dataLines.join("\n").trim();
      if (payload) onData(payload);
      buffer = "";
    }
  };

  try {
    for (;;) {
      if (signal.aborted) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value !== undefined) {
        buffer += decoder.decode(value, { stream: true });
        drain(false);
      }
    }
    buffer += decoder.decode();
    drain(true);
  } finally {
    try {
      await reader.cancel();
    } catch {
      // abaikan
    }
  }
}

async function parseAnthropicStream(
  response: Response,
  fallbackModel: string,
  callbacks: ColonyStreamCallbacks,
  signal: AbortSignal,
): Promise<ColonyLlmTurnResult> {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  let model = fallbackModel;
  let stopReason = "end_turn";
  const usage: ColonyUsage = { input_tokens: 0, output_tokens: 0 };

  // Fallback jika upstream mengembalikan JSON non-stream meski stream:true dikirim.
  if (contentType.includes("application/json")) {
    const raw = (await response.json()) as unknown;
    if (!isRecord(raw)) {
      throw new ColonyLlmError("Respons JSON Anthropic tidak valid", response.status);
    }
    if (typeof raw["model"] === "string" && raw["model"]) model = raw["model"];
    if (typeof raw["stop_reason"] === "string" && raw["stop_reason"]) stopReason = raw["stop_reason"];
    if (isRecord(raw["usage"])) {
      if (typeof raw["usage"]["input_tokens"] === "number") usage.input_tokens = raw["usage"]["input_tokens"];
      if (typeof raw["usage"]["output_tokens"] === "number") usage.output_tokens = raw["usage"]["output_tokens"];
      if (typeof raw["usage"]["cache_creation_input_tokens"] === "number") {
        usage.cache_creation_input_tokens = raw["usage"]["cache_creation_input_tokens"];
      }
      if (typeof raw["usage"]["cache_read_input_tokens"] === "number") {
        usage.cache_read_input_tokens = raw["usage"]["cache_read_input_tokens"];
      }
    }
    const blocks: ColonyContentBlock[] = [];
    const toolCalls: ColonyToolCall[] = [];
    const rawBlocks = Array.isArray(raw["content"]) ? raw["content"] : [];
    for (const b of rawBlocks) {
      if (!isRecord(b)) continue;
      if (b["type"] === "thinking" && typeof b["thinking"] === "string") {
        callbacks.onThinkingDelta?.(b["thinking"]);
        blocks.push({ type: "thinking", thinking: b["thinking"] });
      } else if (b["type"] === "text" && typeof b["text"] === "string") {
        callbacks.onTextDelta?.(b["text"]);
        blocks.push({ type: "text", text: b["text"] });
      } else if (b["type"] === "tool_use" && typeof b["id"] === "string" && typeof b["name"] === "string") {
        const input = isRecord(b["input"]) ? b["input"] : {};
        callbacks.onToolUseStart?.(b["id"], b["name"]);
        blocks.push({ type: "tool_use", id: b["id"], name: b["name"], input });
        toolCalls.push({ id: b["id"], name: b["name"], input });
      }
    }
    return { model, stopReason, contentBlocks: blocks, toolCalls, usage };
  }

  interface InFlightBlock {
    type: "text" | "thinking" | "tool_use";
    text: string;
    id?: string;
    name?: string;
    inputJson: string;
    initialInput?: Record<string, unknown>;
  }

  const byIndex = new Map<number, InFlightBlock>();
  const orderedIndices: number[] = [];
  let streamError: ColonyLlmError | null = null;

  await consumeSseFrames(response, signal, (payload) => {
    if (payload === "[DONE]") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      return;
    }
    if (!isRecord(parsed)) return;
    const evType = parsed["type"];

    if (evType === "error") {
      const errObj = isRecord(parsed["error"]) ? parsed["error"] : {};
      const msg =
        typeof errObj["message"] === "string"
          ? errObj["message"]
          : typeof parsed["message"] === "string"
            ? parsed["message"]
            : "Stream error dari provider";
      const st = typeof errObj["status"] === "number" ? errObj["status"] : undefined;
      streamError = new ColonyLlmError(msg, st);
      return;
    }

    if (evType === "message_start" && isRecord(parsed["message"])) {
      const msg = parsed["message"];
      if (typeof msg["model"] === "string" && msg["model"]) model = msg["model"];
      if (isRecord(msg["usage"])) {
        if (typeof msg["usage"]["input_tokens"] === "number") {
          usage.input_tokens = msg["usage"]["input_tokens"];
        }
        if (typeof msg["usage"]["cache_creation_input_tokens"] === "number") {
          usage.cache_creation_input_tokens = msg["usage"]["cache_creation_input_tokens"];
        }
        if (typeof msg["usage"]["cache_read_input_tokens"] === "number") {
          usage.cache_read_input_tokens = msg["usage"]["cache_read_input_tokens"];
        }
      }
      return;
    }

    if (evType === "content_block_start" && typeof parsed["index"] === "number" && isRecord(parsed["content_block"])) {
      const idx = parsed["index"];
      const cb = parsed["content_block"];
      const bType = cb["type"];
      if (bType === "text" || bType === "thinking" || bType === "tool_use") {
        const entry: InFlightBlock = {
          type: bType,
          text:
            bType === "text" && typeof cb["text"] === "string"
              ? cb["text"]
              : bType === "thinking" && typeof cb["thinking"] === "string"
                ? cb["thinking"]
                : "",
          ...(bType === "tool_use" && typeof cb["id"] === "string" ? { id: cb["id"] } : {}),
          ...(bType === "tool_use" && typeof cb["name"] === "string" ? { name: cb["name"] } : {}),
          ...(bType === "tool_use" && isRecord(cb["input"]) && Object.keys(cb["input"]).length > 0
            ? { initialInput: cb["input"] }
            : {}),
          inputJson: "",
        };
        byIndex.set(idx, entry);
        orderedIndices.push(idx);
        if (bType === "text" && entry.text) callbacks.onTextDelta?.(entry.text);
        if (bType === "thinking" && entry.text) callbacks.onThinkingDelta?.(entry.text);
        if (bType === "tool_use" && entry.id && entry.name) {
          callbacks.onToolUseStart?.(entry.id, entry.name);
        }
      }
      return;
    }

    if (evType === "content_block_delta" && typeof parsed["index"] === "number" && isRecord(parsed["delta"])) {
      const entry = byIndex.get(parsed["index"]);
      if (!entry) return;
      const delta = parsed["delta"];
      if (delta["type"] === "text_delta" && typeof delta["text"] === "string") {
        entry.text += delta["text"];
        callbacks.onTextDelta?.(delta["text"]);
      } else if (delta["type"] === "thinking_delta" && typeof delta["thinking"] === "string") {
        entry.text += delta["thinking"];
        callbacks.onThinkingDelta?.(delta["thinking"]);
      } else if (delta["type"] === "input_json_delta" && typeof delta["partial_json"] === "string") {
        entry.inputJson += delta["partial_json"];
      }
      return;
    }

    if (evType === "message_delta") {
      if (isRecord(parsed["delta"]) && typeof parsed["delta"]["stop_reason"] === "string") {
        stopReason = parsed["delta"]["stop_reason"];
      }
      if (isRecord(parsed["usage"]) && typeof parsed["usage"]["output_tokens"] === "number") {
        usage.output_tokens = parsed["usage"]["output_tokens"];
      }
    }
  });

  if (streamError !== null) throw streamError;

  const contentBlocks: ColonyContentBlock[] = [];
  const toolCalls: ColonyToolCall[] = [];
  for (const idx of orderedIndices) {
    const entry = byIndex.get(idx);
    if (!entry) continue;
    if (entry.type === "thinking") {
      if (entry.text) contentBlocks.push({ type: "thinking", thinking: entry.text });
    } else if (entry.type === "text") {
      if (entry.text) contentBlocks.push({ type: "text", text: entry.text });
    } else if (entry.type === "tool_use" && entry.id && entry.name) {
      const input = entry.inputJson.trim()
        ? safeJsonParse(entry.inputJson)
        : (entry.initialInput ?? {});
      contentBlocks.push({ type: "tool_use", id: entry.id, name: entry.name, input });
      toolCalls.push({ id: entry.id, name: entry.name, input });
    }
  }

  return { model, stopReason, contentBlocks, toolCalls, usage };
}

async function parseOpenAiStream(
  response: Response,
  fallbackModel: string,
  callbacks: ColonyStreamCallbacks,
  signal: AbortSignal,
): Promise<ColonyLlmTurnResult> {
  let model = fallbackModel;
  let stopReason = "end_turn";
  const usage: ColonyUsage = { input_tokens: 0, output_tokens: 0 };
  let text = "";
  let thinking = "";
  const tcByIndex = new Map<number, { id: string; name: string; args: string }>();

  await consumeSseFrames(response, signal, (payload) => {
    if (payload === "[DONE]") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      return;
    }
    if (!isRecord(parsed)) return;
    if (typeof parsed["model"] === "string" && parsed["model"]) model = parsed["model"];
    if (isRecord(parsed["usage"])) {
      if (typeof parsed["usage"]["prompt_tokens"] === "number") {
        usage.input_tokens = parsed["usage"]["prompt_tokens"];
      }
      if (typeof parsed["usage"]["completion_tokens"] === "number") {
        usage.output_tokens = parsed["usage"]["completion_tokens"];
      }
    }
    const choices = Array.isArray(parsed["choices"]) ? parsed["choices"] : [];
    const first = choices[0];
    if (!isRecord(first)) return;
    if (typeof first["finish_reason"] === "string" && first["finish_reason"]) {
      stopReason = first["finish_reason"] === "tool_calls" ? "tool_use" : first["finish_reason"];
    }
    const delta = isRecord(first["delta"]) ? first["delta"] : {};
    const reasoning =
      typeof delta["reasoning_content"] === "string"
        ? delta["reasoning_content"]
        : typeof delta["reasoning"] === "string"
          ? delta["reasoning"]
          : "";
    if (reasoning) {
      thinking += reasoning;
      callbacks.onThinkingDelta?.(reasoning);
    }
    if (typeof delta["content"] === "string" && delta["content"]) {
      text += delta["content"];
      callbacks.onTextDelta?.(delta["content"]);
    }
    if (Array.isArray(delta["tool_calls"])) {
      for (const tc of delta["tool_calls"]) {
        if (!isRecord(tc) || typeof tc["index"] !== "number") continue;
        const slot = tcByIndex.get(tc["index"]) ?? {
          id: typeof tc["id"] === "string" ? tc["id"] : `call_${tc["index"]}`,
          name: "",
          args: "",
        };
        if (typeof tc["id"] === "string" && tc["id"]) slot.id = tc["id"];
        if (isRecord(tc["function"])) {
          if (typeof tc["function"]["name"] === "string" && tc["function"]["name"]) {
            slot.name += tc["function"]["name"];
          }
          if (typeof tc["function"]["arguments"] === "string") {
            slot.args += tc["function"]["arguments"];
          }
        }
        tcByIndex.set(tc["index"], slot);
      }
    }
  });

  const contentBlocks: ColonyContentBlock[] = [];
  const toolCalls: ColonyToolCall[] = [];
  if (thinking) contentBlocks.push({ type: "thinking", thinking });
  if (text) contentBlocks.push({ type: "text", text });
  for (const [, slot] of [...tcByIndex.entries()].sort((a, b) => a[0] - b[0])) {
    if (!slot.name) continue;
    const input = safeJsonParse(slot.args);
    contentBlocks.push({ type: "tool_use", id: slot.id, name: slot.name, input });
    toolCalls.push({ id: slot.id, name: slot.name, input });
  }
  return { model, stopReason, contentBlocks, toolCalls, usage };
}

export function createRouterStreamProvider(deps: RouterStreamProviderDeps): ColonyLlmProvider {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  return {
    async streamTurn(
      request: ColonyLlmTurnRequest,
      callbacks: ColonyStreamCallbacks,
      signal: AbortSignal,
    ): Promise<ColonyLlmTurnResult> {
      const settings = await readRouterSettings(deps.settingsFile);
      const modelId =
        request.model && request.model.trim() !== "" ? request.model.trim() : settings.defaultModel;
      const v1Base = settings.baseUrl.endsWith("/v1")
        ? settings.baseUrl
        : `${settings.baseUrl}/v1`;
      const maxTokens = Math.max(512, Math.min(32_000, Math.round(request.maxTokens ?? 8192)));
      const thinkingBudget = effortToThinkingBudget(request.effort);

      const authHeaders: Record<string, string> =
        settings.token !== undefined
          ? { authorization: `Bearer ${settings.token}`, "x-api-key": settings.token }
          : {};

      const anthropicBody: Record<string, unknown> = {
        model: modelId,
        max_tokens:
          thinkingBudget !== undefined ? Math.max(maxTokens, thinkingBudget + 4096) : maxTokens,
        stream: true,
        system: request.system,
        messages: toAnthropicMessages(request.messages),
        ...(request.tools.length > 0
          ? {
              tools: request.tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.input_schema,
              })),
            }
          : {}),
        ...(thinkingBudget !== undefined
          ? { thinking: { type: "enabled", budget_tokens: thinkingBudget } }
          : {}),
      };

      let response: Response;
      try {
        response = await fetchImpl(`${v1Base}/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "anthropic-version": "2023-06-01",
            ...authHeaders,
          },
          body: JSON.stringify(anthropicBody),
          signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") throw err;
        throw new ColonyLlmError("Gagal menghubungi 9Router (/v1/messages)");
      }

      if (response.ok) {
        return parseAnthropicStream(response, modelId, callbacks, signal);
      }

      // Fallback ke OpenAI /v1/chat/completions hanya bila endpoint /messages tidak tersedia (404/405/501)
      if (response.status === 404 || response.status === 405 || response.status === 501) {
        const openAiBody: Record<string, unknown> = {
          model: modelId,
          max_tokens: maxTokens,
          stream: true,
          stream_options: { include_usage: true },
          messages: toOpenAiMessages(request.system, request.messages),
          ...(request.tools.length > 0
            ? {
                tools: request.tools.map((t) => ({
                  type: "function",
                  function: {
                    name: t.name,
                    description: t.description,
                    parameters: t.input_schema,
                  },
                })),
              }
            : {}),
        };

        let oaiRes: Response;
        try {
          oaiRes = await fetchImpl(`${v1Base}/chat/completions`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(settings.token !== undefined ? { authorization: `Bearer ${settings.token}` } : {}),
            },
            body: JSON.stringify(openAiBody),
            signal,
          });
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") throw err;
          throw new ColonyLlmError("Gagal menghubungi 9Router (/v1/chat/completions)");
        }

        if (oaiRes.ok) {
          return parseOpenAiStream(oaiRes, modelId, callbacks, signal);
        }
        throw new ColonyLlmError(
          `9Router merespons HTTP ${String(oaiRes.status)} pada /v1/chat/completions`,
          oaiRes.status,
        );
      }

      throw new ColonyLlmError(
        `9Router merespons HTTP ${String(response.status)} pada /v1/messages`,
        response.status,
      );
    },
  };
}
