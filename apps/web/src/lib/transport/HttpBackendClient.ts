/**
 * HttpBackendClient — implementasi `BackendClient` kontrak bersama
 * `@claude-gui/shared` untuk server nyata `apps/server` (HTTP + SSE).
 *
 * Token: HANYA token HTTP per-launch server (header
 * `X-Claude-Gui-Token`), dari provider yang diberikan konstruktor atau
 * env `VITE_CLAUDE_GUI_TOKEN` yang diisi launcher. TIDAK ADA token
 * placeholder/fallback: tanpa token, setiap method gagal eksplisit
 * (`MissingBackendTokenError`) SEBELUM fetch, dan subscribeEvents tidak
 * membuka koneksi sama sekali. Browser tidak membaca
 * `~/.claude-gui/server-token`; token service/9Router TIDAK PERNAH
 * dibaca client-side karena token itu milik server. Tidak ada token yang
 * di-log; pesan error hanya memuat status HTTP + pesan server, tanpa
 * header/token/stack.
 *
 * subscribeEvents memakai fetch streaming (`response.body` reader), bukan
 * EventSource: EventSource browser tidak bisa mengirim header token,
 * sedangkan server mewajibkan header itu di semua route. Dengan reader,
 * header token terkirim dan frame SSE `data:` di-parse client-side;
 * komentar heartbeat (`: ping`) dan frame kosong diabaikan.
 */
import {
  activeSkillSelectionSchema,
  autoLearnStateSchema,
  claudeConfigSummarySchema,
  compactSessionResultSchema,
  contextFileEntrySchema,
  discoverGitHubSkillsResultSchema,
  expandCommandResultSchema,
  fileContentResultSchema,
  fileTreeResultSchema,
  getSessionHistoryResultSchema,
  gitDiffResultSchema,
  gitHunkActionResultSchema,
  gitStatusResultSchema,
  installedExternalSkillSchema,
  listAgentsResultSchema,
  listCheckpointsResultSchema,
  listCommandsAndSkillsResultSchema,
  listHooksResultSchema,
  listMemoriesResultSchema,
  listModelsResultSchema,
  listSessionArtifactsResultSchema,
  listSessionsResultSchema,
  listSwarmsResultSchema,
  listTransparentLogsResultSchema,
  listUnifiedCommandsResultSchema,
  listWorkspacesResultSchema,
  loadSkillResultSchema,
  memoryEntrySchema,
  projectContextFilesResultSchema,
  projectSafetyPolicySchema,
  projectVerifyConfigSchema,
  quarantinedSkillRecordSchema,
  resolveReferenceResultSchema,
  resolveSlashCommandResultSchema,
  restoreCheckpointResultSchema,
  rewindSessionResultSchema,
  routerStatusSchema,
  routingStateSchema,
  runSubagentResultSchema,
  sendMessageResultSchema,
  sessionArtifactContentResultSchema,
  sessionContextStateSchema,
  sessionEventEnvelopeSchema,
  sessionSkillStateSchema,
  skillDiscoveryStateSchema,
  skillIndexResultSchema,
  spawnAgentResultSchema,
  startSessionResultSchema,
  swarmRunStateSchema,
  terminalCreateResultSchema,
  terminalEventSchema,
  updateRouterAliasesResultSchema,
  usageSummarySchema,
  userProfileSchema,
  verifyRunResultSchema,
  welcomeGreetingResultSchema,
  workspaceFolderSchema,
  type ActivateQuarantinedSkillInput,
  type ActiveSkillSelection,
  type ApproveSwarmInput,
  type AutoLearnState,
  type BackendClient,
  type ClaudeConfigSummary,
  type CompactSessionResult,
  type ContextFileEntry,
  type DiscoverGitHubSkillsInput,
  type DiscoverGitHubSkillsResult,
  type ExpandCommandInput,
  type ExpandCommandResult,
  type FileContentResult,
  type FileTreeResult,
  type GetSessionHistoryInput,
  type GetSessionHistoryResult,
  type GitDiffResult,
  type GitHunkActionInput,
  type GitHunkActionResult,
  type GitStatusResult,
  type ImageAttachment,
  type InstalledExternalSkill,
  type ListAgentsResult,
  type ListCheckpointsResult,
  type ListCommandsAndSkillsResult,
  type ListHooksResult,
  type ListMemoriesResult,
  type ListModelsResult,
  type ListSessionArtifactsResult,
  type ListSessionsResult,
  type ListSwarmsResult,
  type ListTransparentLogsResult,
  type ListUnifiedCommandsResult,
  type ListWorkspacesResult,
  type LoadSkillInput,
  type LoadSkillResult,
  type MemoryEntry,
  type MemoryScope,
  type ProjectContextFilesResult,
  type ProjectSafetyPolicy,
  type ProjectVerifyConfig,
  type QuarantinedSkillRecord,
  type QuarantineSkillInput,
  type ResolveReferenceInput,
  type ResolveReferenceResult,
  type ResolveSlashCommandInput,
  type ResolveSlashCommandResult,
  type RespondPermissionInput,
  type RestoreCheckpointResult,
  type ReviewLearningInput,
  type ReviewSkillPatchInput,
  type RewindSessionInput,
  type RewindSessionResult,
  type RouterStatus,
  type RoutingConfig,
  type RoutingState,
  type RunSubagentInput,
  type RunSubagentResult,
  type SaveMemoryInput,
  type SessionArtifactContentResult,
  type SaveProjectRuleInput,
  type SaveUserHookInput,
  type SelectSkillsInput,
  type SendMessageInput,
  type SendMessageResult,
  type SessionContextState,
  type SessionEventEnvelope,
  type SessionEventHandler,
  type SessionPermissionMode,
  type SessionSkillState,
  type SkillDiscoveryState,
  type SkillIndexResult,
  type SkillOverrideInput,
  type SpawnAgentInput,
  type SpawnAgentResult,
  type StartSessionInput,
  type StartSessionResult,
  type StartSwarmInput,
  type SubscribeEventsOptions,
  type SwarmRunState,
  type SwarmWorkerActionInput,
  type TerminalCreateResult,
  type TriggerReflectionInput,
  type UpdateLearningSettingsInput,
  type UpdateSkillDiscoverySettingsInput,
  type UsageLimits,
  type UsageSummary,
  type UserProfile,
  type VerifyRunResult,
  type WelcomeGreetingResult,
  type TerminalEvent,
  type Unsubscribe,
  type UpdateRouterAliasesInput,
  type UpdateRouterAliasesResult,
  type WorkspaceFolder,
} from "@claude-gui/shared";

export const DEFAULT_BACKEND_BASE_URL = "http://127.0.0.1:4317";

export type TokenProvider = string | (() => string);

export interface HttpBackendClientOptions {
  baseUrl?: string;
  token?: TokenProvider;
  fetchFn?: typeof fetch;
}

export class HttpBackendError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "HttpBackendError";
    this.status = status;
    if (code !== undefined) this.code = code;
  }
}

/**
 * Token backend tidak tersedia. Status 0 menandai kegagalan sebelum
 * request dikirim (bukan respons HTTP). Pesan menyebut env yang harus
 * diisi launcher, tanpa memuat nilai token apa pun.
 */
export class MissingBackendTokenError extends HttpBackendError {
  constructor() {
    super(
      0,
      "Token backend tidak tersedia: set VITE_CLAUDE_GUI_TOKEN dari launcher server; request tidak dikirim",
      "MISSING_TOKEN",
    );
    this.name = "MissingBackendTokenError";
  }
}

function envValue(key: string): string | undefined {
  try {
    const value = (import.meta.env as Record<string, unknown> | undefined)?.[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAccepted(value: unknown): { accepted: boolean } {
  if (isRecord(value) && typeof value.accepted === "boolean") {
    return { accepted: value.accepted };
  }
  throw new Error("bentuk respons tidak valid");
}

function parseStopped(value: unknown): { stopped: boolean } {
  if (isRecord(value) && typeof value.stopped === "boolean") {
    return { stopped: value.stopped };
  }
  throw new Error("bentuk respons tidak valid");
}

interface ServerErrorBody {
  code?: string;
  message?: string;
}

function serverErrorOf(value: unknown): ServerErrorBody {
  if (!isRecord(value) || !isRecord(value.error)) return {};
  const code = typeof value.error.code === "string" ? value.error.code : undefined;
  const message = typeof value.error.message === "string" ? value.error.message : undefined;
  return {
    ...(code !== undefined ? { code } : {}),
    ...(message !== undefined ? { message } : {}),
  };
}

export class HttpBackendClient implements BackendClient {
  private readonly baseUrl: string;
  private readonly token: TokenProvider;
  private readonly fetchFn?: typeof fetch;

  constructor(
    baseUrlOrOptions?: string | HttpBackendClientOptions,
    token?: TokenProvider,
    fetchFn?: typeof fetch,
  ) {
    const options: HttpBackendClientOptions =
      typeof baseUrlOrOptions === "object" && baseUrlOrOptions !== null
        ? baseUrlOrOptions
        : { baseUrl: baseUrlOrOptions, token, fetchFn };
    this.baseUrl = (options.baseUrl ?? envValue("VITE_API_BASE_URL") ?? DEFAULT_BACKEND_BASE_URL)
      .replace(/\/+$/, "");
    this.token = options.token ?? envValue("VITE_CLAUDE_GUI_TOKEN") ?? "";
    this.fetchFn = options.fetchFn;
  }

  private resolveToken(): string | undefined {
    const value = typeof this.token === "function" ? this.token() : this.token;
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
  }

  private headers(hasBody: boolean): Record<string, string> {
    const token = this.resolveToken();
    // Tanpa token: jangan pernah mengirim request anonim ke server yang
    // mewajibkan header token.
    if (token === undefined) throw new MissingBackendTokenError();
    const headers: Record<string, string> = { "X-Claude-Gui-Token": token };
    if (hasBody) headers["content-type"] = "application/json";
    // Origin TIDAK diset manual: browser mengirimnya sendiri dan server
    // punya allowlist dev (5173).
    return headers;
  }

  private async doFetch(input: string, init: RequestInit): Promise<Response> {
    try {
      const fetchFn = this.fetchFn ?? globalThis.fetch;
      return await fetchFn(input, init);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      const detail = err instanceof Error ? err.message : "network error";
      throw new HttpBackendError(0, `Request gagal (${input.replace(this.baseUrl, "")}): ${detail}`);
    }
  }

  private async readBody(response: Response): Promise<unknown> {
    const candidate = response as unknown as {
      json?: () => Promise<unknown>;
      text?: () => Promise<string>;
    };
    if (typeof candidate.json === "function") {
      try {
        return await candidate.json();
      } catch {
        // Body kosong/non-JSON: lanjut ke text() bila tersedia.
      }
    }
    if (typeof candidate.text === "function") {
      try {
        const text = await candidate.text();
        return text.trim() === "" ? null : (JSON.parse(text) as unknown);
      } catch {
        return null;
      }
    }
    return null;
  }

  private async requestJson<T>(
    path: string,
    init: { method: string; body?: unknown },
    parse: (value: unknown) => T,
  ): Promise<T> {
    const hasBody = init.body !== undefined;
    const url = `${this.baseUrl}${path}`;
    const response = await this.doFetch(url, {
      method: init.method,
      headers: this.headers(hasBody),
      ...(hasBody ? { body: JSON.stringify(init.body) } : {}),
    });
    const data = await this.readBody(response);
    if (!response.ok) {
      const serverError = serverErrorOf(data);
      const message = `HTTP ${response.status}${serverError.message ? `: ${serverError.message}` : ""}`;
      throw new HttpBackendError(response.status, message, serverError.code);
    }
    try {
      return parse(data);
    } catch {
      throw new HttpBackendError(
        response.status,
        `Respons backend tidak valid untuk ${path}`,
      );
    }
  }

  async startSession(input: StartSessionInput): Promise<StartSessionResult> {
    return this.requestJson("/v1/sessions", { method: "POST", body: input }, (value) =>
      startSessionResultSchema.parse(value),
    );
  }

  async sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
    const body: {
      text: string;
      attachments?: string[];
      model?: string;
      images?: ImageAttachment[];
      allowedTools?: string[];
      explicitSkill?: string;
    } = { text: input.text };
    if (input.attachments !== undefined) body.attachments = input.attachments;
    if (input.model !== undefined) body.model = input.model;
    if (input.images !== undefined && input.images.length > 0) body.images = input.images;
    if (input.allowedTools !== undefined && input.allowedTools.length > 0) {
      body.allowedTools = input.allowedTools;
    }
    if (input.explicitSkill !== undefined && input.explicitSkill.trim() !== "") {
      body.explicitSkill = input.explicitSkill.trim();
    }
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}/messages`,
      { method: "POST", body },
      (value) => sendMessageResultSchema.parse(value),
    );
  }

  async respondPermission(
    input: RespondPermissionInput,
  ): Promise<{ accepted: boolean }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}/permissions/${encodeURIComponent(input.toolUseID)}/respond`,
      { method: "POST", body: { decision: input.decision } },
      parseAccepted,
    );
  }

  async stopSession(input: {
    sessionId: string;
  }): Promise<{ stopped: boolean; checkpointId?: string; elapsedMs?: number }> {
    // Body kosong boleh di server; tidak ada body berarti tanpa content-type.
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}/stop`,
      { method: "POST" },
      (v) => {
        const base = parseStopped(v);
        const rec = isRecord(v) ? v : {};
        return {
          ...base,
          ...(typeof rec.checkpointId === "string" ? { checkpointId: rec.checkpointId } : {}),
          ...(typeof rec.elapsedMs === "number" ? { elapsedMs: rec.elapsedMs } : {}),
        };
      },
    );
  }

  async listSessions(): Promise<ListSessionsResult> {
    return this.requestJson("/v1/sessions", { method: "GET" }, (value) =>
      listSessionsResultSchema.parse(value),
    );
  }

  async getSessionHistory(
    input: GetSessionHistoryInput,
  ): Promise<GetSessionHistoryResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}/history`,
      { method: "GET" },
      (value) => getSessionHistoryResultSchema.parse(value),
    );
  }

  /* ---------------- Fase 2A: status & model 9Router ---------------- */

  async getRouterStatus(): Promise<RouterStatus> {
    return this.requestJson("/v1/router/status", { method: "GET" }, (value) =>
      routerStatusSchema.parse(value),
    );
  }

  async getWelcomeGreeting(locale: "en" | "id" = "en"): Promise<WelcomeGreetingResult> {
    const q = encodeURIComponent(locale);
    return this.requestJson(`/v1/router/greeting?locale=${q}`, { method: "GET" }, (value) =>
      welcomeGreetingResultSchema.parse(value),
    );
  }

  async listModels(refresh?: boolean): Promise<ListModelsResult> {
    // refresh===true -> ?refresh=1 (melewati cache 30s server); selain itu
    // URL polos tanpa query agar cache server tetap berlaku.
    const suffix = refresh === true ? "?refresh=1" : "";
    return this.requestJson(`/v1/models${suffix}`, { method: "GET" }, (value) =>
      listModelsResultSchema.parse(value),
    );
  }

  async updateRouterAliases(
    input: UpdateRouterAliasesInput,
  ): Promise<UpdateRouterAliasesResult> {
    // Partial dikirim apa adanya: field yang tidak ada berarti "jangan
    // ubah". Validasi nilai (non-kosong) tetap milik schema server.
    return this.requestJson(
      "/v1/router/aliases",
      { method: "PUT", body: input },
      (value) => updateRouterAliasesResultSchema.parse(value),
    );
  }

  async deleteSession(input: { sessionId: string }): Promise<{ deleted: boolean }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}`,
      { method: "DELETE" },
      (v) => ({ deleted: isRecord(v) && v.deleted === true }),
    );
  }

  async renameSession(input: { sessionId: string; title: string }): Promise<{ sessionId: string; title: string }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}`,
      { method: "PATCH", body: { title: input.title } },
      (v) => {
        if (isRecord(v) && typeof v.sessionId === "string" && typeof v.title === "string") {
          return { sessionId: v.sessionId, title: v.title };
        }
        throw new Error("bentuk respons renameSession tidak valid");
      },
    );
  }

  async listWorkspaces(): Promise<ListWorkspacesResult> {
    return this.requestJson("/v1/workspaces", { method: "GET" }, (v) =>
      listWorkspacesResultSchema.parse(v),
    );
  }

  async allowWorkspace(path: string): Promise<WorkspaceFolder> {
    return this.requestJson("/v1/workspaces/allow", { method: "POST", body: { path } }, (v) =>
      workspaceFolderSchema.parse(v),
    );
  }

  async getGitStatus(cwd: string): Promise<GitStatusResult> {
    return this.requestJson(
      `/v1/workspace/git/status?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => gitStatusResultSchema.parse(v),
    );
  }

  async getGitDiff(cwd: string, path: string): Promise<GitDiffResult> {
    return this.requestJson(
      `/v1/workspace/git/diff?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
      { method: "GET" },
      (v) => gitDiffResultSchema.parse(v),
    );
  }

  async stageGitFile(cwd: string, path?: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      "/v1/workspace/git/stage",
      { method: "POST", body: path !== undefined ? { cwd, path } : { cwd } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async unstageGitFile(cwd: string, path?: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      "/v1/workspace/git/unstage",
      { method: "POST", body: path !== undefined ? { cwd, path } : { cwd } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async revertGitFile(cwd: string, path?: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      "/v1/workspace/git/revert",
      { method: "POST", body: path !== undefined ? { cwd, path } : { cwd } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async initGitRepo(cwd: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      "/v1/workspace/git/init",
      { method: "POST", body: { cwd } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async listWorkspaceFiles(cwd: string, showHidden = false): Promise<FileTreeResult> {
    return this.requestJson(
      `/v1/workspace/files?cwd=${encodeURIComponent(cwd)}&showHidden=${showHidden ? "1" : "0"}`,
      { method: "GET" },
      (v) => fileTreeResultSchema.parse(v),
    );
  }

  async readWorkspaceFile(cwd: string, path: string): Promise<FileContentResult> {
    return this.requestJson(
      `/v1/workspace/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
      { method: "GET" },
      (v) => fileContentResultSchema.parse(v),
    );
  }

  async getClaudeConfig(cwd?: string): Promise<ClaudeConfigSummary> {
    const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/claude/config${suffix}`, { method: "GET" }, (v) =>
      claudeConfigSummarySchema.parse(v),
    );
  }

  async getUserProfile(): Promise<UserProfile> {
    return this.requestJson("/v1/user-profile", { method: "GET" }, (v) =>
      userProfileSchema.parse(v),
    );
  }

  async createTerminal(input: { cwd: string; cols?: number; rows?: number }): Promise<TerminalCreateResult> {
    return this.requestJson("/v1/terminals", { method: "POST", body: input }, (v) =>
      terminalCreateResultSchema.parse(v),
    );
  }

  subscribeTerminal(terminalId: string, onEvent: (ev: TerminalEvent) => void): Unsubscribe {
    if (this.resolveToken() === undefined) return () => undefined;
    const controller = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let cancelled = false;

    const run = async () => {
      let response: Response;
      try {
        response = await this.doFetch(
          `${this.baseUrl}/v1/terminals/${encodeURIComponent(terminalId)}/stream`,
          { method: "GET", headers: this.headers(false), signal: controller.signal },
        );
      } catch {
        return;
      }
      if (!response.ok || response.body === null) return;
      const decoder = new TextDecoder();
      let buffer = "";
      const drain = () => {
        buffer = buffer.replace(/\r\n/g, "\n");
        let idx = buffer.indexOf("\n\n");
        while (idx >= 0) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLines = frame
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""));
          const raw = dataLines.join("\n").trim();
          if (raw) {
            try {
              const parsed = terminalEventSchema.safeParse(JSON.parse(raw));
              if (parsed.success) onEvent(parsed.data);
            } catch {
              // abaikan
            }
          }
          idx = buffer.indexOf("\n\n");
        }
      };
      try {
        reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          if (value) {
            buffer += decoder.decode(value, { stream: true });
            drain();
          }
        }
      } catch {
        // abaikan
      }
    };
    void run();
    return () => {
      cancelled = true;
      controller.abort();
      if (reader) void reader.cancel().catch(() => undefined);
    };
  }

  async sendTerminalInput(terminalId: string, data: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      `/v1/terminals/${encodeURIComponent(terminalId)}/input`,
      { method: "POST", body: { data } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async resizeTerminal(terminalId: string, cols: number, rows: number): Promise<{ ok: boolean }> {
    return this.requestJson(
      `/v1/terminals/${encodeURIComponent(terminalId)}/resize`,
      { method: "POST", body: { cols, rows } },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async closeTerminal(terminalId: string): Promise<{ closed: boolean }> {
    return this.requestJson(
      `/v1/terminals/${encodeURIComponent(terminalId)}`,
      { method: "DELETE" },
      (v) => ({ closed: isRecord(v) && v.closed === true }),
    );
  }

  async listCheckpoints(sessionId: string): Promise<ListCheckpointsResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/checkpoints`,
      { method: "GET" },
      (v) => listCheckpointsResultSchema.parse(v),
    );
  }

  async restoreCheckpoint(
    sessionId: string,
    checkpointId: string,
  ): Promise<RestoreCheckpointResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
      { method: "POST" },
      (v) => restoreCheckpointResultSchema.parse(v),
    );
  }

  async rewindSession(input: RewindSessionInput): Promise<RewindSessionResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(input.sessionId)}/rewind`,
      {
        method: "POST",
        body: {
          turnIndex: input.turnIndex,
          mode: input.mode,
          ...(input.checkpointId !== undefined ? { checkpointId: input.checkpointId } : {}),
        },
      },
      (v) => rewindSessionResultSchema.parse(v),
    );
  }

  /* Kebijakan keamanan bersifat GLOBAL di backend: `cwd` opsional, dipakai
     hanya sebagai label bila proyek aktif tersedia. */
  async getProjectSafetyPolicy(cwd?: string): Promise<ProjectSafetyPolicy> {
    const q = cwd?.trim() ? `?cwd=${encodeURIComponent(cwd.trim())}` : "";
    return this.requestJson(
      `/v1/workspace/safety${q}`,
      { method: "GET" },
      (v) => projectSafetyPolicySchema.parse(v),
    );
  }

  async addProjectSafetyRule(input: SaveProjectRuleInput): Promise<ProjectSafetyPolicy> {
    const { cwd, ...rest } = input as SaveProjectRuleInput & { cwd?: string };
    return this.requestJson(
      "/v1/workspace/safety/rules",
      { method: "POST", body: { ...rest, ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) } },
      (v) => projectSafetyPolicySchema.parse(v),
    );
  }

  async deleteProjectSafetyRule(cwd: string | undefined, ruleId: string): Promise<ProjectSafetyPolicy> {
    const q = cwd?.trim() ? `?cwd=${encodeURIComponent(cwd.trim())}` : "";
    return this.requestJson(
      `/v1/workspace/safety/rules/${encodeURIComponent(ruleId)}${q}`,
      { method: "DELETE" },
      (v) => projectSafetyPolicySchema.parse(v),
    );
  }

  async updateProjectSafetyFlags(input: {
    cwd?: string;
    allowSecretFiles?: boolean;
    allowOutsideWorkspace?: boolean;
  }): Promise<ProjectSafetyPolicy> {
    const { cwd, ...rest } = input;
    return this.requestJson(
      "/v1/workspace/safety/flags",
      { method: "PATCH", body: { ...rest, ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) } },
      (v) => projectSafetyPolicySchema.parse(v),
    );
  }

  async getUsageSummary(): Promise<UsageSummary> {
    return this.requestJson("/v1/usage", { method: "GET" }, (v) => usageSummarySchema.parse(v));
  }

  async updateUsageLimits(limits: Partial<UsageLimits>): Promise<UsageSummary> {
    return this.requestJson(
      "/v1/usage/limits",
      { method: "PATCH", body: limits },
      (v) => usageSummarySchema.parse(v),
    );
  }

  async getRoutingState(): Promise<RoutingState> {
    return this.requestJson("/v1/routing", { method: "GET" }, (v) => routingStateSchema.parse(v));
  }

  async updateRoutingConfig(patch: Partial<RoutingConfig>): Promise<RoutingState> {
    return this.requestJson(
      "/v1/routing",
      { method: "PATCH", body: patch },
      (v) => routingStateSchema.parse(v),
    );
  }

  async getSessionContextState(sessionId: string): Promise<SessionContextState> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/context`,
      { method: "GET" },
      (v) => sessionContextStateSchema.parse(v),
    );
  }

  async compactSession(sessionId: string): Promise<CompactSessionResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/compact`,
      { method: "POST" },
      (v) => compactSessionResultSchema.parse(v),
    );
  }

  async clearLoopAlert(sessionId: string): Promise<{ ok: boolean }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/loop/clear`,
      { method: "POST" },
      (v) => ({ ok: isRecord(v) && v.ok === true }),
    );
  }

  async setSessionPermissionMode(
    sessionId: string,
    permissionMode: SessionPermissionMode,
    executePrompt?: string,
  ): Promise<{ ok: boolean; permissionMode: SessionPermissionMode }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/mode`,
      {
        method: "POST",
        body: {
          permissionMode,
          ...(executePrompt !== undefined ? { executePrompt } : {}),
        },
      },
      (v) => ({
        ok: isRecord(v) && v.ok === true,
        permissionMode:
          isRecord(v) && typeof v.permissionMode === "string"
            ? (v.permissionMode as SessionPermissionMode)
            : permissionMode,
      }),
    );
  }

  /* Konfigurasi Auto-Verify bersifat GLOBAL di backend: `cwd` opsional. */
  async getVerifyConfig(cwd?: string): Promise<ProjectVerifyConfig> {
    const q = cwd?.trim() ? `?cwd=${encodeURIComponent(cwd.trim())}` : "";
    return this.requestJson(
      `/v1/workspace/verify/config${q}`,
      { method: "GET" },
      (v) => projectVerifyConfigSchema.parse(v),
    );
  }

  async updateVerifyConfig(input: {
    cwd?: string;
    enabled?: boolean;
    commands?: string[];
    maxRetries?: number;
  }): Promise<ProjectVerifyConfig> {
    const { cwd, ...rest } = input;
    return this.requestJson(
      "/v1/workspace/verify/config",
      { method: "PATCH", body: { ...rest, ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) } },
      (v) => projectVerifyConfigSchema.parse(v),
    );
  }

  async runVerifyNow(cwd: string, commands?: string[]): Promise<VerifyRunResult> {
    return this.requestJson(
      "/v1/workspace/verify/run",
      { method: "POST", body: { cwd, ...(commands !== undefined ? { commands } : {}) } },
      (v) => verifyRunResultSchema.parse(v),
    );
  }

  async getProjectContextFiles(cwd: string): Promise<ProjectContextFilesResult> {
    return this.requestJson(
      `/v1/workspace/context-files?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => projectContextFilesResultSchema.parse(v),
    );
  }

  async generateContextFile(input: {
    cwd: string;
    fileName?: "CLAUDE.md" | "AGENTS.md";
    overwrite?: boolean;
  }): Promise<ContextFileEntry> {
    return this.requestJson(
      "/v1/workspace/context-files/generate",
      { method: "POST", body: input },
      (v) => contextFileEntrySchema.parse(v),
    );
  }

  async saveContextFile(input: {
    cwd: string;
    fileName: "CLAUDE.md" | "AGENTS.md";
    content: string;
  }): Promise<ContextFileEntry> {
    return this.requestJson(
      "/v1/workspace/context-files",
      { method: "PUT", body: input },
      (v) => contextFileEntrySchema.parse(v),
    );
  }

  async listMemories(cwd?: string): Promise<ListMemoriesResult> {
    const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/memory${suffix}`, { method: "GET" }, (v) =>
      listMemoriesResultSchema.parse(v),
    );
  }

  async saveMemory(input: SaveMemoryInput): Promise<MemoryEntry> {
    return this.requestJson("/v1/memory", { method: "POST", body: input }, (v) =>
      memoryEntrySchema.parse(v),
    );
  }

  async deleteMemory(input: {
    id: string;
    scope: MemoryScope;
    cwd?: string;
  }): Promise<{ deleted: boolean }> {
    const qs = new URLSearchParams({ scope: input.scope });
    if (input.cwd) qs.set("cwd", input.cwd);
    return this.requestJson(
      `/v1/memory/${encodeURIComponent(input.id)}?${qs.toString()}`,
      { method: "DELETE" },
      (v) => ({ deleted: isRecord(v) && v.deleted === true }),
    );
  }

  async listHooks(cwd?: string): Promise<ListHooksResult> {
    const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/hooks${suffix}`, { method: "GET" }, (v) =>
      listHooksResultSchema.parse(v),
    );
  }

  async saveHook(input: SaveUserHookInput): Promise<ListHooksResult> {
    return this.requestJson("/v1/hooks", { method: "POST", body: input }, (v) =>
      listHooksResultSchema.parse(v),
    );
  }

  async deleteHook(hookId: string): Promise<ListHooksResult> {
    return this.requestJson(
      `/v1/hooks/${encodeURIComponent(hookId)}`,
      { method: "DELETE" },
      (v) => listHooksResultSchema.parse(v),
    );
  }

  async runSubagents(
    sessionId: string,
    tasks: RunSubagentInput[],
  ): Promise<{ results: RunSubagentResult[] }> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/subagents`,
      { method: "POST", body: { tasks } },
      (v) => {
        if (!isRecord(v) || !Array.isArray(v.results)) throw new Error("Invalid subagents response");
        return { results: v.results.map((r) => runSubagentResultSchema.parse(r)) };
      },
    );
  }

  async resolveReference(input: ResolveReferenceInput): Promise<ResolveReferenceResult> {
    return this.requestJson(
      "/v1/workspace/resolve-reference",
      { method: "POST", body: input },
      (v) => resolveReferenceResultSchema.parse(v),
    );
  }

  async listCommandsAndSkills(cwd: string): Promise<ListCommandsAndSkillsResult> {
    return this.requestJson(
      `/v1/workspace/commands?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => listCommandsAndSkillsResultSchema.parse(v),
    );
  }

  async expandSlashCommand(input: ExpandCommandInput): Promise<ExpandCommandResult> {
    return this.requestJson(
      "/v1/workspace/commands/expand",
      { method: "POST", body: input },
      (v) => expandCommandResultSchema.parse(v),
    );
  }

  async loadSkill(input: LoadSkillInput): Promise<LoadSkillResult> {
    return this.requestJson(
      "/v1/workspace/skills/load",
      { method: "POST", body: input },
      (v) => loadSkillResultSchema.parse(v),
    );
  }

  async applyGitHunk(input: GitHunkActionInput): Promise<GitHunkActionResult> {
    return this.requestJson(
      "/v1/workspace/git/hunk",
      { method: "POST", body: input },
      (v) => gitHunkActionResultSchema.parse(v),
    );
  }

  async getTransparentLogs(sessionId: string): Promise<ListTransparentLogsResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/logs`,
      { method: "GET" },
      (v) => listTransparentLogsResultSchema.parse(v),
    );
  }

  async listSessionArtifacts(sessionId: string): Promise<ListSessionArtifactsResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts`,
      { method: "GET" },
      (v) => listSessionArtifactsResultSchema.parse(v),
    );
  }

  async readSessionArtifact(
    sessionId: string,
    path: string,
  ): Promise<SessionArtifactContentResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/content?path=${encodeURIComponent(path)}`,
      { method: "GET" },
      (v) => sessionArtifactContentResultSchema.parse(v),
    );
  }

  async deleteSessionArtifact(
    sessionId: string,
    path: string,
  ): Promise<ListSessionArtifactsResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts?path=${encodeURIComponent(path)}`,
      { method: "DELETE" },
      (v) => listSessionArtifactsResultSchema.parse(v),
    );
  }

  async fetchPreviewHtml(url: string): Promise<{ html: string; finalUrl: string; status: number }> {
    return this.requestJson(
      `/v1/preview/proxy?url=${encodeURIComponent(url)}`,
      { method: "GET" },
      (v) => {
        if (!isRecord(v) || typeof v.html !== "string") throw new Error("Invalid preview response");
        return {
          html: v.html,
          finalUrl: typeof v.finalUrl === "string" ? v.finalUrl : url,
          status: typeof v.status === "number" ? v.status : 200,
        };
      },
    );
  }

  async listAgents(cwd: string): Promise<ListAgentsResult> {
    return this.requestJson(
      `/v1/workspace/agents?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => listAgentsResultSchema.parse(v),
    );
  }

  async spawnAgent(sessionId: string, input: SpawnAgentInput): Promise<SpawnAgentResult> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/agents/spawn`,
      { method: "POST", body: input },
      (v) => spawnAgentResultSchema.parse(v),
    );
  }

  async listUnifiedCommands(cwd: string): Promise<ListUnifiedCommandsResult> {
    return this.requestJson(
      `/v1/workspace/slash-commands?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => listUnifiedCommandsResultSchema.parse(v),
    );
  }

  async resolveSlashCommand(input: ResolveSlashCommandInput): Promise<ResolveSlashCommandResult> {
    return this.requestJson(
      "/v1/workspace/slash-commands/resolve",
      { method: "POST", body: input },
      (v) => resolveSlashCommandResultSchema.parse(v),
    );
  }

  async getSkillIndex(cwd: string): Promise<SkillIndexResult> {
    return this.requestJson(
      `/v1/workspace/skills/index?cwd=${encodeURIComponent(cwd)}`,
      { method: "GET" },
      (v) => skillIndexResultSchema.parse(v),
    );
  }

  async selectSkillsForPrompt(input: SelectSkillsInput): Promise<ActiveSkillSelection> {
    return this.requestJson(
      "/v1/workspace/skills/select",
      { method: "POST", body: input },
      (v) => activeSkillSelectionSchema.parse(v),
    );
  }

  async getSessionSkillState(sessionId: string): Promise<SessionSkillState> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/skills`,
      { method: "GET" },
      (v) => sessionSkillStateSchema.parse(v),
    );
  }

  async overrideSessionSkill(
    sessionId: string,
    input: SkillOverrideInput,
  ): Promise<SessionSkillState> {
    return this.requestJson(
      `/v1/sessions/${encodeURIComponent(sessionId)}/skills/override`,
      { method: "POST", body: input },
      (v) => sessionSkillStateSchema.parse(v),
    );
  }

  async startSwarm(input: StartSwarmInput): Promise<SwarmRunState> {
    return this.requestJson("/v1/swarms", { method: "POST", body: input }, (v) =>
      swarmRunStateSchema.parse(v),
    );
  }

  async listSwarms(sessionId?: string): Promise<ListSwarmsResult> {
    const suffix = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return this.requestJson(`/v1/swarms${suffix}`, { method: "GET" }, (v) =>
      listSwarmsResultSchema.parse(v),
    );
  }

  async getSwarm(swarmId: string): Promise<SwarmRunState> {
    return this.requestJson(
      `/v1/swarms/${encodeURIComponent(swarmId)}`,
      { method: "GET" },
      (v) => swarmRunStateSchema.parse(v),
    );
  }

  async approveSwarm(swarmId: string, input?: ApproveSwarmInput): Promise<SwarmRunState> {
    return this.requestJson(
      `/v1/swarms/${encodeURIComponent(swarmId)}/approve`,
      { method: "POST", body: input ?? {} },
      (v) => swarmRunStateSchema.parse(v),
    );
  }

  async controlSwarm(
    swarmId: string,
    input: { action: "pause" | "resume" | "stop" | "undo" | "concurrency"; maxConcurrency?: number },
  ): Promise<SwarmRunState> {
    return this.requestJson(
      `/v1/swarms/${encodeURIComponent(swarmId)}/control`,
      { method: "POST", body: input },
      (v) => swarmRunStateSchema.parse(v),
    );
  }

  async controlSwarmWorker(
    swarmId: string,
    taskId: string,
    input: SwarmWorkerActionInput,
  ): Promise<SwarmRunState> {
    return this.requestJson(
      `/v1/swarms/${encodeURIComponent(swarmId)}/workers/${encodeURIComponent(taskId)}/control`,
      { method: "POST", body: input },
      (v) => swarmRunStateSchema.parse(v),
    );
  }

  subscribeSwarm(swarmId: string, onState: (state: SwarmRunState) => void): Unsubscribe {
    if (this.resolveToken() === undefined) return () => undefined;
    const controller = new AbortController();
    let cancelled = false;
    void (async () => {
      try {
        const res = await this.doFetch(
          `${this.baseUrl}/v1/swarms/${encodeURIComponent(swarmId)}/events`,
          {
            method: "GET",
            headers: this.headers(false),
            signal: controller.signal,
          },
        );
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          if (value) {
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
            let idx = buffer.indexOf("\n\n");
            while (idx >= 0) {
              const frame = buffer.slice(0, idx);
              buffer = buffer.slice(idx + 2);
              const data = frame
                .split("\n")
                .filter((l) => l.startsWith("data:"))
                .map((l) => l.slice(5).trimStart())
                .join("\n")
                .trim();
              if (data) {
                try {
                  const parsed = swarmRunStateSchema.safeParse(JSON.parse(data));
                  if (parsed.success) onState(parsed.data);
                } catch {
                  // abaikan frame rusak
                }
              }
              idx = buffer.indexOf("\n\n");
            }
          }
        }
      } catch {
        // stream ditutup
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }

  async getAutoLearnState(cwd?: string): Promise<AutoLearnState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/learn${q}`, { method: "GET" }, (v) => autoLearnStateSchema.parse(v));
  }

  async updateAutoLearnSettings(input: UpdateLearningSettingsInput, cwd?: string): Promise<AutoLearnState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/learn/settings${q}`, { method: "PUT", body: input }, (v) =>
      autoLearnStateSchema.parse(v),
    );
  }

  async triggerReflection(
    input: TriggerReflectionInput,
  ): Promise<{ scheduled: boolean; state: AutoLearnState }> {
    return this.requestJson("/v1/learn/reflect", { method: "POST", body: input }, (v) => ({
      scheduled: isRecord(v) && v.scheduled === true,
      state: autoLearnStateSchema.parse(isRecord(v) ? v.state : v),
    }));
  }

  async reviewLearning(id: string, input: ReviewLearningInput, cwd?: string): Promise<AutoLearnState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(
      `/v1/learn/${encodeURIComponent(id)}/review${q}`,
      { method: "POST", body: input },
      (v) => autoLearnStateSchema.parse(v),
    );
  }

  async reviewSkillPatch(
    patchId: string,
    input: ReviewSkillPatchInput,
    cwd?: string,
  ): Promise<AutoLearnState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(
      `/v1/learn/patches/${encodeURIComponent(patchId)}/review${q}`,
      { method: "POST", body: input },
      (v) => autoLearnStateSchema.parse(v),
    );
  }

  async getSkillDiscoveryState(cwd?: string): Promise<SkillDiscoveryState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/skills/discovery${q}`, { method: "GET" }, (v) =>
      skillDiscoveryStateSchema.parse(v),
    );
  }

  async updateSkillDiscoverySettings(
    input: UpdateSkillDiscoverySettingsInput,
    cwd?: string,
  ): Promise<SkillDiscoveryState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(`/v1/skills/discovery/settings${q}`, { method: "PUT", body: input }, (v) =>
      skillDiscoveryStateSchema.parse(v),
    );
  }

  async discoverGitHubSkills(
    input: DiscoverGitHubSkillsInput,
  ): Promise<DiscoverGitHubSkillsResult> {
    return this.requestJson("/v1/skills/discovery/search", { method: "POST", body: input }, (v) =>
      discoverGitHubSkillsResultSchema.parse(v),
    );
  }

  async quarantineGitHubSkill(input: QuarantineSkillInput): Promise<QuarantinedSkillRecord> {
    return this.requestJson("/v1/skills/discovery/quarantine", { method: "POST", body: input }, (v) =>
      quarantinedSkillRecordSchema.parse(v),
    );
  }

  async rescanQuarantinedSkill(quarantineId: string): Promise<QuarantinedSkillRecord> {
    return this.requestJson(
      `/v1/skills/discovery/quarantine/${encodeURIComponent(quarantineId)}/rescan`,
      { method: "POST" },
      (v) => quarantinedSkillRecordSchema.parse(v),
    );
  }

  async activateQuarantinedSkill(
    input: ActivateQuarantinedSkillInput,
  ): Promise<{ installed: InstalledExternalSkill; state: SkillDiscoveryState }> {
    return this.requestJson("/v1/skills/discovery/activate", { method: "POST", body: input }, (v) => ({
      installed: installedExternalSkillSchema.parse(isRecord(v) ? v.installed : v),
      state: skillDiscoveryStateSchema.parse(isRecord(v) ? v.state : v),
    }));
  }

  async removeQuarantinedSkill(quarantineId: string, cwd?: string): Promise<SkillDiscoveryState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(
      `/v1/skills/discovery/quarantine/${encodeURIComponent(quarantineId)}${q}`,
      { method: "DELETE" },
      (v) => skillDiscoveryStateSchema.parse(v),
    );
  }

  async toggleInstalledSkill(
    id: string,
    enabled: boolean,
    cwd?: string,
  ): Promise<SkillDiscoveryState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(
      `/v1/skills/discovery/installed/${encodeURIComponent(id)}${q}`,
      { method: "PATCH", body: { enabled } },
      (v) => skillDiscoveryStateSchema.parse(v),
    );
  }

  async uninstallExternalSkill(id: string, cwd?: string): Promise<SkillDiscoveryState> {
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    return this.requestJson(
      `/v1/skills/discovery/installed/${encodeURIComponent(id)}${q}`,
      { method: "DELETE" },
      (v) => skillDiscoveryStateSchema.parse(v),
    );
  }

  subscribeEvents(
    sessionId: string,
    handler: SessionEventHandler,
    options?: SubscribeEventsOptions,
  ): Unsubscribe {
    const afterSeq = options?.afterSeq ?? 0;
    const path = `/v1/sessions/${encodeURIComponent(sessionId)}/events?afterSeq=${afterSeq}`;
    return this.subscribeSse(path, handler, false);
  }

  subscribeAllEvents(handler: SessionEventHandler): Unsubscribe {
    // Satu koneksi SSE multiplex untuk semua sesi (GET /v1/events), dengan
    // auto-reconnect — menghindari kejenuhan 6 koneksi HTTP/1.1 per origin.
    return this.subscribeSse("/v1/events", handler, true);
  }

  /**
   * Inti langganan SSE berbasis fetch streaming (header token wajib, jadi
   * EventSource tidak bisa dipakai). Parsing frame `data:` + validasi
   * envelope dipakai bersama subscribeEvents dan subscribeAllEvents.
   * `reconnect`: bila stream putus bukan karena unsubscribe, sambung ulang
   * dengan backoff 500ms -> 2s (direset setiap koneksi berhasil terbuka).
   */
  private subscribeSse(
    path: string,
    handler: SessionEventHandler,
    reconnect: boolean,
  ): Unsubscribe {
    // Tanpa token: tidak boleh ada fetch sama sekali; unsubscribe no-op.
    if (this.resolveToken() === undefined) {
      return () => undefined;
    }
    let controller: AbortController | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const processFrame = (frame: string): void => {
      const dataLines: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).replace(/^ /, ""));
        }
        // Baris komentar heartbeat (`: ping`, `: connected`) dan baris SSE
        // lain diabaikan.
      }
      const payload = dataLines.join("\n").trim();
      if (payload === "") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(payload) as unknown;
      } catch {
        return; // JSON rusak: abaikan tanpa crash.
      }
      const envelope = sessionEventEnvelopeSchema.safeParse(parsed);
      if (!envelope.success) return; // Envelope tidak valid: abaikan.
      handler(envelope.data as SessionEventEnvelope);
    };

    // Satu percobaan koneksi. Mengembalikan true bila stream berakhir
    // wajar/error (layak reconnect), false bila berhenti karena unsubscribe.
    const runOnce = async (onOpen: () => void): Promise<boolean> => {
      controller = new AbortController();
      const signal = controller.signal;
      let response: Response;
      try {
        response = await this.doFetch(`${this.baseUrl}${path}`, {
          method: "GET",
          headers: this.headers(false),
          signal,
        });
      } catch {
        // Abort / jaringan gagal / HTTP stream tidak terbuka: langganan
        // berakhir diam-diam (handler hanya menerima envelope valid).
        return !cancelled;
      }
      if (!response.ok || response.body === null) {
        // Mis. 401 bila token tidak diterima server, atau 404 sesi tidak
        // dikenal: tidak ada event yang bisa diantarkan.
        return !cancelled;
      }
      onOpen();
      const decoder = new TextDecoder();
      let buffer = "";
      const drainFrames = (flushRemainder: boolean): void => {
        buffer = buffer.replace(/\r\n/g, "\n");
        let idx = buffer.indexOf("\n\n");
        while (idx >= 0) {
          processFrame(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 2);
          idx = buffer.indexOf("\n\n");
        }
        if (flushRemainder && buffer.trim() !== "") {
          processFrame(buffer);
          buffer = "";
        }
      };

      try {
        const body = response.body as unknown as
          | ReadableStream<Uint8Array>
          | AsyncIterable<Uint8Array | string>;
        if (typeof (body as ReadableStream<Uint8Array>).getReader === "function") {
          reader = (body as ReadableStream<Uint8Array>).getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value !== undefined) {
              buffer += decoder.decode(value, { stream: true });
              drainFrames(false);
            }
            if (cancelled) break;
          }
          buffer += decoder.decode();
          drainFrames(true);
        } else if (Symbol.asyncIterator in Object(body)) {
          for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
            buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
            drainFrames(false);
            if (cancelled) break;
          }
          buffer += decoder.decode();
          drainFrames(true);
        }
      } catch {
        // Stream putus/abort: berhenti tanpa crash.
        return !cancelled;
      }
      return !cancelled;
    };

    const run = async (): Promise<void> => {
      let backoffMs = 500;
      for (;;) {
        const shouldContinue = await runOnce(() => {
          backoffMs = 500;
        });
        if (!reconnect || cancelled || !shouldContinue) return;
        await new Promise<void>((resolve) => {
          reconnectTimer = setTimeout(resolve, backoffMs);
        });
        reconnectTimer = undefined;
        backoffMs = Math.min(backoffMs * 2, 2000);
        if (cancelled) return;
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (reconnectTimer !== undefined) {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      controller?.abort();
      if (reader !== undefined) {
        void reader.cancel().catch(() => undefined);
      }
    };
  }
}
