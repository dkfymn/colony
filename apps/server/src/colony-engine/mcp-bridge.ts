import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { redactSecrets } from "../safety-policy.js";
import { truncateAndPersistOutput } from "./output-truncator.js";
import type {
  ColonyToolCall,
  ColonyToolDefinition,
  ColonyToolExecutionContext,
  ColonyToolExecutionResult,
  ColonyToolExecutor,
} from "./types.js";

/**
 * MCP Bridge 100% MIT berbasis `@modelcontextprotocol/sdk`.
 * Memuat konfigurasi `mcpServers` dari:
 *   1. `~/.claude/settings.json`
 *   2. `~/.claude.json` (global & per-project)
 *   3. `<cwd>/.mcp.json` (project override)
 * Lalu mengekspos seluruh tool server sebagai `mcp__<server>__<tool>` beserta
 * `ListMcpResourcesTool` dan `ReadMcpResourceTool` secara lazy + fault-tolerant.
 */

export interface McpServerConfig {
  name: string;
  scope: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  type?: string;
}

export interface McpToolSchemaLike {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
  };
}

export interface McpResourceLike {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

export interface McpConnectedClient {
  listTools(): Promise<{ tools: McpToolSchemaLike[] }>;
  callTool(params: {
    name: string;
    arguments?: Record<string, unknown>;
  }): Promise<{ content?: unknown; isError?: boolean }>;
  listResources?(): Promise<{ resources: McpResourceLike[] }>;
  readResource?(params: { uri: string }): Promise<{ contents?: unknown }>;
  close(): Promise<void>;
}

export type McpClientConnector = (
  server: McpServerConfig,
  cwd: string,
  timeoutMs: number,
) => Promise<McpConnectedClient>;

export interface McpBridgeOptions {
  cwd: string;
  settingsFile?: string;
  claudeJsonFile?: string;
  /** Override daftar server secara eksplisit (mis. untuk unit test terisolasi). */
  servers?: McpServerConfig[];
  /** Override connector transport (mis. untuk unit test tanpa spawn proses nyata). */
  connectClient?: McpClientConnector;
  connectTimeoutMs?: number;
  toolOutputDir?: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asStringMap(v: unknown): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === "string") out[k] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function asStringArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((x): x is string => typeof x === "string");
  return out.length > 0 ? out : undefined;
}

function sanitizeMcpIdentifier(raw: string): string {
  const clean = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return clean || "unnamed";
}

function parseServerMap(
  rawServers: unknown,
  scope: string,
  target: Map<string, McpServerConfig>,
): void {
  if (!isRecord(rawServers)) return;
  for (const [name, rawDef] of Object.entries(rawServers)) {
    if (!isRecord(rawDef)) continue;
    if (rawDef["disabled"] === true) {
      target.delete(name);
      continue;
    }
    const command = typeof rawDef["command"] === "string" ? rawDef["command"].trim() : undefined;
    const url = typeof rawDef["url"] === "string" ? rawDef["url"].trim() : undefined;
    if (!command && !url) continue;
    const args = asStringArray(rawDef["args"]);
    const env = asStringMap(rawDef["env"]);
    const headers = asStringMap(rawDef["headers"]);
    const type = typeof rawDef["type"] === "string" ? rawDef["type"].trim() : undefined;
    target.set(name, {
      name,
      scope,
      ...(command ? { command } : {}),
      ...(args !== undefined ? { args } : {}),
      ...(env !== undefined ? { env } : {}),
      ...(url ? { url } : {}),
      ...(headers !== undefined ? { headers } : {}),
      ...(type ? { type } : {}),
    });
  }
}

async function readJsonSafe(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = JSON.parse(await readFile(filePath, "utf8")) as unknown;
    return isRecord(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Muat daftar server MCP dari settings.json, ~/.claude.json, dan <cwd>/.mcp.json.
 */
export async function loadMcpServerConfigs(opts: {
  cwd: string;
  settingsFile?: string;
  claudeJsonFile?: string;
}): Promise<McpServerConfig[]> {
  const byName = new Map<string, McpServerConfig>();
  const resolvedCwd = resolve(opts.cwd);

  const settingsPath = opts.settingsFile ?? join(homedir(), ".claude", "settings.json");
  const settingsJson = await readJsonSafe(settingsPath);
  if (settingsJson) {
    parseServerMap(settingsJson["mcpServers"], "settings.json", byName);
  }

  const claudeJsonPath = opts.claudeJsonFile ?? join(homedir(), ".claude.json");
  const claudeJson = await readJsonSafe(claudeJsonPath);
  if (claudeJson) {
    parseServerMap(claudeJson["mcpServers"], "~/.claude.json", byName);
    if (isRecord(claudeJson["projects"])) {
      const proj = claudeJson["projects"][resolvedCwd];
      if (isRecord(proj)) {
        parseServerMap(proj["mcpServers"], "~/.claude.json (project)", byName);
      }
    }
  }

  const projectMcpJson = await readJsonSafe(join(resolvedCwd, ".mcp.json"));
  if (projectMcpJson) {
    parseServerMap(projectMcpJson["mcpServers"], ".mcp.json", byName);
  }

  return [...byName.values()];
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      rejectPromise(new Error(`Timeout (${timeoutMs}ms) saat ${label}`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolvePromise(val);
      },
      (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      },
    );
  });
}

async function defaultConnectMcpClient(
  server: McpServerConfig,
  cwd: string,
  timeoutMs: number,
): Promise<McpConnectedClient> {
  const client = new Client(
    { name: "colony-engine", version: "1.0.0" },
    { capabilities: {} },
  );

  if (server.command) {
    const mergedEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (typeof v === "string") mergedEnv[k] = v;
    }
    if (server.env) {
      Object.assign(mergedEnv, server.env);
    }
    const transport = new StdioClientTransport({
      command: server.command,
      ...(server.args !== undefined ? { args: server.args } : {}),
      env: mergedEnv,
      cwd,
      stderr: "pipe",
    });
    await withTimeout(client.connect(transport), timeoutMs, `connect stdio MCP "${server.name}"`);
  } else if (server.url) {
    const targetUrl = new URL(server.url);
    const requestInit =
      server.headers !== undefined ? { headers: server.headers } : undefined;
    const preferSse = server.type?.toLowerCase() === "sse";
    if (preferSse) {
      const transport = new SSEClientTransport(
        targetUrl,
        requestInit !== undefined ? { requestInit } : undefined,
      );
      await withTimeout(client.connect(transport), timeoutMs, `connect SSE MCP "${server.name}"`);
    } else {
      try {
        const transport = new StreamableHTTPClientTransport(
          targetUrl,
          requestInit !== undefined ? { requestInit } : undefined,
        );
        await withTimeout(
          client.connect(transport),
          timeoutMs,
          `connect HTTP MCP "${server.name}"`,
        );
      } catch {
        const sseTransport = new SSEClientTransport(
          targetUrl,
          requestInit !== undefined ? { requestInit } : undefined,
        );
        await withTimeout(
          client.connect(sseTransport),
          timeoutMs,
          `connect SSE fallback MCP "${server.name}"`,
        );
      }
    }
  } else {
    throw new Error(`Server MCP "${server.name}" tidak memiliki command maupun url.`);
  }

  return {
    async listTools() {
      const res = await client.listTools();
      return {
        tools: (res.tools ?? []).map((t) => ({
          name: t.name,
          ...(t.description !== undefined ? { description: t.description } : {}),
          ...(t.inputSchema !== undefined
            ? { inputSchema: t.inputSchema as Record<string, unknown> }
            : {}),
          ...(t.annotations !== undefined
            ? {
                annotations: {
                  ...(typeof t.annotations.readOnlyHint === "boolean"
                    ? { readOnlyHint: t.annotations.readOnlyHint }
                    : {}),
                },
              }
            : {}),
        })),
      };
    },
    async callTool(params) {
      const res = await client.callTool({
        name: params.name,
        arguments: params.arguments ?? {},
      });
      return {
        content: res.content,
        ...(typeof res.isError === "boolean" ? { isError: res.isError } : {}),
      };
    },
    async listResources() {
      const res = await client.listResources();
      return {
        resources: (res.resources ?? []).map((r) => ({
          uri: r.uri,
          ...(r.name !== undefined ? { name: r.name } : {}),
          ...(r.description !== undefined ? { description: r.description } : {}),
          ...(r.mimeType !== undefined ? { mimeType: r.mimeType } : {}),
        })),
      };
    },
    async readResource(params) {
      const res = await client.readResource({ uri: params.uri });
      return { contents: res.contents };
    },
    async close() {
      await client.close();
    },
  };
}

function normalizeInputSchema(
  rawSchema?: Record<string, unknown>,
): ColonyToolDefinition["input_schema"] {
  const properties =
    rawSchema && isRecord(rawSchema["properties"])
      ? (rawSchema["properties"] as Record<string, unknown>)
      : {};
  const required =
    rawSchema && Array.isArray(rawSchema["required"])
      ? rawSchema["required"].filter((x): x is string => typeof x === "string")
      : undefined;
  return {
    type: "object",
    properties,
    ...(required && required.length > 0 ? { required } : {}),
  };
}

function formatMcpContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        parts.push(item);
      } else if (isRecord(item)) {
        if (item["type"] === "text" && typeof item["text"] === "string") {
          parts.push(item["text"]);
        } else if (item["type"] === "resource" && isRecord(item["resource"])) {
          const resObj = item["resource"];
          if (typeof resObj["text"] === "string") {
            parts.push(resObj["text"]);
          } else {
            parts.push(JSON.stringify(resObj));
          }
        } else if (typeof item["text"] === "string") {
          parts.push(item["text"]);
        } else {
          parts.push(JSON.stringify(item));
        }
      }
    }
    return parts.join("\n").trim();
  }
  if (content === undefined || content === null) return "";
  return JSON.stringify(content, null, 2);
}

interface RegisteredMcpTool {
  exposedName: string;
  serverName: string;
  originalToolName: string;
  definition: ColonyToolDefinition;
}

const LIST_RESOURCES_DEF: ColonyToolDefinition = {
  name: "ListMcpResourcesTool",
  description: "Daftar resource yang tersedia dari server MCP yang terhubung.",
  readOnly: true,
  input_schema: {
    type: "object",
    properties: {
      server: {
        type: "string",
        description: "Nama server MCP opsional untuk memfilter daftar resource.",
      },
    },
  },
};

const READ_RESOURCE_DEF: ColonyToolDefinition = {
  name: "ReadMcpResourceTool",
  description: "Baca isi resource tertentu dari server MCP menggunakan server dan uri.",
  readOnly: true,
  input_schema: {
    type: "object",
    properties: {
      server: { type: "string", description: "Nama server MCP." },
      uri: { type: "string", description: "URI resource yang ingin dibaca." },
    },
    required: ["server", "uri"],
  },
};

export interface McpBridge extends ColonyToolExecutor {
  connectedServers(): string[];
  failedServers(): Array<{ name: string; error: string }>;
}

export function createMcpBridge(options: McpBridgeOptions): McpBridge {
  const timeoutMs = Math.max(1_000, Math.min(30_000, options.connectTimeoutMs ?? 8_000));
  const connector = options.connectClient ?? defaultConnectMcpClient;

  const clients = new Map<string, McpConnectedClient>();
  const toolRegistry = new Map<string, RegisteredMcpTool>();
  const failures: Array<{ name: string; error: string }> = [];
  let prepared = false;
  let preparePromise: Promise<void> | null = null;
  let disposed = false;

  const prepare = async (): Promise<void> => {
    if (prepared || disposed) return;
    if (preparePromise !== null) return preparePromise;
    preparePromise = (async () => {
      const servers =
        options.servers ??
        (await loadMcpServerConfigs({
          cwd: options.cwd,
          ...(options.settingsFile !== undefined ? { settingsFile: options.settingsFile } : {}),
          ...(options.claudeJsonFile !== undefined
            ? { claudeJsonFile: options.claudeJsonFile }
            : {}),
        }));

      if (servers.length === 0) {
        prepared = true;
        return;
      }

      await Promise.all(
        servers.map(async (server) => {
          try {
            const client = await connector(server, options.cwd, timeoutMs);
            if (disposed) {
              await client.close().catch(() => undefined);
              return;
            }
            const listed = await withTimeout(
              client.listTools(),
              timeoutMs,
              `listTools MCP "${server.name}"`,
            );
            clients.set(server.name, client);
            const safeServer = sanitizeMcpIdentifier(server.name);
            for (const tool of listed.tools) {
              const safeTool = sanitizeMcpIdentifier(tool.name);
              const exposedName = `mcp__${safeServer}__${safeTool}`;
              const readOnly = Boolean(tool.annotations?.readOnlyHint);
              toolRegistry.set(exposedName, {
                exposedName,
                serverName: server.name,
                originalToolName: tool.name,
                definition: {
                  name: exposedName,
                  description:
                    tool.description?.trim() ||
                    `MCP tool "${tool.name}" dari server "${server.name}".`,
                  input_schema: normalizeInputSchema(tool.inputSchema),
                  readOnly,
                },
              });
            }
          } catch (err) {
            failures.push({
              name: server.name,
              error: redactSecrets(err instanceof Error ? err.message : String(err)),
            });
          }
        }),
      );
      prepared = true;
    })();
    return preparePromise;
  };

  const definitions = (): ColonyToolDefinition[] => {
    const defs = [...toolRegistry.values()].map((r) => r.definition);
    if (clients.size > 0) {
      defs.push(LIST_RESOURCES_DEF, READ_RESOURCE_DEF);
    }
    return defs;
  };

  const isReadOnly = (toolName: string): boolean => {
    if (toolName === LIST_RESOURCES_DEF.name || toolName === READ_RESOURCE_DEF.name) {
      return true;
    }
    return Boolean(toolRegistry.get(toolName)?.definition.readOnly);
  };

  const execute = async (
    call: ColonyToolCall,
    _ctx: ColonyToolExecutionContext,
  ): Promise<ColonyToolExecutionResult> => {
    await prepare();

    if (call.name === LIST_RESOURCES_DEF.name) {
      const filterServer =
        typeof call.input["server"] === "string" ? call.input["server"].trim() : "";
      const rows: string[] = [];
      for (const [serverName, client] of clients.entries()) {
        if (filterServer && serverName !== filterServer) continue;
        if (!client.listResources) continue;
        try {
          const res = await withTimeout(
            client.listResources(),
            timeoutMs,
            `listResources MCP "${serverName}"`,
          );
          for (const r of res.resources) {
            rows.push(
              `- [${serverName}] ${r.uri}${r.name ? ` (${r.name})` : ""}${r.description ? `: ${r.description}` : ""}`,
            );
          }
        } catch {
          // server tertentu mungkin tidak mengimplementasikan resources capability
        }
      }
      return {
        content: rows.length > 0 ? rows.join("\n") : "Tidak ada resource MCP yang tersedia.",
      };
    }

    if (call.name === READ_RESOURCE_DEF.name) {
      const serverName =
        typeof call.input["server"] === "string" ? call.input["server"].trim() : "";
      const uri = typeof call.input["uri"] === "string" ? call.input["uri"].trim() : "";
      if (!serverName || !uri) {
        return { content: "ReadMcpResourceTool memerlukan parameter `server` dan `uri`.", isError: true };
      }
      const client = clients.get(serverName);
      if (!client || !client.readResource) {
        return {
          content: `Server MCP "${serverName}" tidak terhubung atau tidak mendukung readResource.`,
          isError: true,
        };
      }
      try {
        const res = await withTimeout(
          client.readResource({ uri }),
          timeoutMs,
          `readResource MCP "${serverName}"`,
        );
        const text = formatMcpContent(res.contents);
        const out = await truncateAndPersistOutput(text, {
          prefix: `mcp-${sanitizeMcpIdentifier(serverName)}`,
          ...(options.toolOutputDir !== undefined ? { toolOutputDir: options.toolOutputDir } : {}),
        });
        return { content: out.text };
      } catch (err) {
        return {
          content: redactSecrets(err instanceof Error ? err.message : String(err)),
          isError: true,
        };
      }
    }

    const entry = toolRegistry.get(call.name);
    if (!entry) {
      return { content: `Tool MCP "${call.name}" tidak ditemukan.`, isError: true };
    }
    const client = clients.get(entry.serverName);
    if (!client) {
      return {
        content: `Server MCP "${entry.serverName}" sudah tidak terhubung.`,
        isError: true,
      };
    }
    try {
      const res = await withTimeout(
        client.callTool({
          name: entry.originalToolName,
          arguments: call.input,
        }),
        Math.max(timeoutMs, 30_000),
        `callTool "${call.name}"`,
      );
      const rawText = formatMcpContent(res.content) || "(output kosong)";
      const truncated = await truncateAndPersistOutput(rawText, {
        prefix: sanitizeMcpIdentifier(call.name),
        ...(options.toolOutputDir !== undefined ? { toolOutputDir: options.toolOutputDir } : {}),
      });
      return {
        content: truncated.text,
        ...(res.isError ? { isError: true } : {}),
      };
    } catch (err) {
      return {
        content: redactSecrets(err instanceof Error ? err.message : String(err)),
        isError: true,
      };
    }
  };

  const dispose = async (): Promise<void> => {
    disposed = true;
    const active = [...clients.values()];
    clients.clear();
    toolRegistry.clear();
    await Promise.all(active.map((c) => c.close().catch(() => undefined)));
  };

  return {
    prepare,
    definitions,
    isReadOnly,
    execute,
    dispose,
    connectedServers: () => [...clients.keys()],
    failedServers: () => [...failures],
  };
}
