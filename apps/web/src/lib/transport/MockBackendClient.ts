import type {
  BackendClient,
  CliEvent,
  ContentBlock,
  GetSessionHistoryInput,
  GetSessionHistoryResult,
  ListModelsResult,
  ListSessionArtifactsResult,
  ListSessionsResult,
  PermissionDecision,
  PermissionRequestPayload,
  PermissionSuggestion,
  RespondPermissionInput,
  RouterAliases,
  RouterModel,
  RouterStatus,
  SendMessageInput,
  SendMessageResult,
  SessionArtifact,
  SessionArtifactContentResult,
  SessionEventEnvelope,
  SessionEventHandler,
  SessionEventPayload,
  StartSessionInput,
  StartSessionResult,
  StopSessionInput,
  SubscribeEventsOptions,
  Unsubscribe,
  UpdateRouterAliasesInput,
  UpdateRouterAliasesResult,
  UsageSummary,
} from "@claude-gui/shared";

const MOCK_ROUTER_BASE_URL = "http://127.0.0.1:20128/v1";

const MOCK_ALIASES: RouterAliases = {
  opus: "mock-opus",
  sonnet: "mock-sonnet",
  haiku: "mock-haiku",
  fable: "mock-fable",
};

const MOCK_MODELS: RouterModel[] = [
  { id: "mock-opus", ownedBy: "mock-router" },
  { id: "mock-sonnet", ownedBy: "mock-router" },
  { id: "mock-haiku", ownedBy: "mock-router" },
  { id: "mock-fable", ownedBy: "mock-router" },
  { id: "mock-fast", ownedBy: "mock-router" },
  { id: "mock-reasoning", ownedBy: "mock-router" },
  { id: "mock-long-context", ownedBy: "mock-router" },
  { id: "mock-cheap", ownedBy: "mock-router" },
];

type Timer = ReturnType<typeof setTimeout>;
type Continuation = (decision: PermissionDecision) => void;

const BASH_SUGGESTIONS: PermissionSuggestion[] = [
  {
    type: "addRules",
    rules: [{ toolName: "Bash", ruleContent: "npm test -- auth.spec.ts" }],
    behavior: "allow",
    destination: "localSettings",
  },
  { type: "setMode", mode: "acceptEdits", destination: "session" },
];

function bashPermissionRequest(toolUseID: string): PermissionRequestPayload {
  return {
    toolName: "Bash",
    input: { command: "npm test -- auth.spec.ts" },
    toolUseID,
    suggestions: BASH_SUGGESTIONS,
    title: "Run test suite",
    description: "Claude meminta izin menjalankan test suite auth di workspace ini.",
  };
}

function wordChunks(text: string): string[] {
  return text.split(/(?<=\s)/).filter((c) => c.length > 0);
}

/**
 * Implementasi lokal Fase 1 (mock, tanpa network) dari kontrak final
 * `@claude-gui/shared`. Semua event dipancarkan sebagai
 * SessionEventEnvelope {sessionId, seq, event} dengan seq monoton per sesi
 * (mulai 1), termasuk kartu izin live `permission_requested`.
 *
 * Skrip per pesan: thinking mengalir -> teks asisten -> kartu Edit ->
 * tool Bash yang berhenti di satu permission_requested, menunggu
 * respondPermission, lalu tool_result + teks final + result. Semua timer
 * disimpan per sesi dan dibersihkan oleh stopSession.
 *
 * Catatan: keputusan valid dipancarkan sebagai event terminal kanonis
 * `permission_resolved` (ber-seq, terekam di eventLog untuk replay
 * afterSeq) SEBELUM efek lanjutan continuation/seed (status running,
 * tool_result, teks final). UI menutup kartu hanya dari event itu
 * (lihat store), sama seperti klien lain yang berlangganan sesi ini.
 */
export class MockBackendClient implements BackendClient {
  private listeners = new Map<string, Set<SessionEventHandler>>();
  private eventLog = new Map<string, SessionEventEnvelope[]>();
  private seqBySession = new Map<string, number>();
  private blockIndexBySession = new Map<string, number>();
  private timers = new Map<string, Set<Timer>>();
  // Permission aktif per (sessionId, toolUseID); null untuk seed standalone.
  private activePermissions = new Map<string, Continuation | null>();
  private respondedPermissions = new Set<string>();
  private runSeq = 0;
  private artifactsBySession = new Map<string, SessionArtifact[]>();
  private routerAliases: RouterAliases = { ...MOCK_ALIASES };

  constructor() {
    // Permission seed s-auth/toolu_bash_auth terdaftar aktif sejak awal,
    // sehingga respons yatim (sessionId/toolUseID salah) dapat ditolak.
    this.activePermissions.set(MockBackendClient.permKey("s-auth", "toolu_bash_auth"), null);
  }

  private static permKey(sessionId: string, toolUseID: string): string {
    return `${sessionId}:${toolUseID}`;
  }

  private clearSessionPermissions(sessionId: string): void {
    const prefix = `${sessionId}:`;
    for (const key of [...this.activePermissions.keys()]) {
      if (key.startsWith(prefix)) this.activePermissions.delete(key);
    }
    for (const key of [...this.respondedPermissions]) {
      if (key.startsWith(prefix)) this.respondedPermissions.delete(key);
    }
  }

  subscribeEvents(
    sessionId: string,
    handler: SessionEventHandler,
    options?: SubscribeEventsOptions,
  ): Unsubscribe {
    const set = this.listeners.get(sessionId) ?? new Set<SessionEventHandler>();
    set.add(handler);
    this.listeners.set(sessionId, set);
    // Replay mock dari eventLog lokal: seluruh event sesi dengan
    // seq > afterSeq diputar sebelum event live. Kontrak nyata dengan
    // replay berbasis seq diuji saat apps/server tiba.
    const afterSeq = options?.afterSeq ?? 0;
    for (const envelope of this.eventLog.get(sessionId) ?? []) {
      if (envelope.seq > afterSeq) handler(envelope);
    }
    return () => {
      set.delete(handler);
    };
  }

  private emit(sessionId: string, event: SessionEventPayload): void {
    const seq = (this.seqBySession.get(sessionId) ?? 0) + 1;
    this.seqBySession.set(sessionId, seq);
    const envelope: SessionEventEnvelope = { sessionId, seq, event };
    const log = this.eventLog.get(sessionId) ?? [];
    log.push(envelope);
    this.eventLog.set(sessionId, log);
    for (const handler of this.listeners.get(sessionId) ?? []) handler(envelope);
  }

  private later(sessionId: string, ms: number, fn: () => void): void {
    const id = setTimeout(() => {
      this.timers.get(sessionId)?.delete(id);
      fn();
    }, ms);
    const set = this.timers.get(sessionId) ?? new Set<Timer>();
    set.add(id);
    this.timers.set(sessionId, set);
  }

  private clearTimers(sessionId: string): void {
    const set = this.timers.get(sessionId);
    if (set) {
      for (const id of set) clearTimeout(id);
    }
    this.timers.delete(sessionId);
  }

  private nextBlockIndex(sessionId: string): number {
    const next = this.blockIndexBySession.get(sessionId) ?? 0;
    this.blockIndexBySession.set(sessionId, next + 1);
    return next;
  }

  /* ---------------- pembangun CliEvent final ---------------- */

  private statusEvent(sessionId: string, status: string): CliEvent {
    return { type: "system", subtype: "status", session_id: sessionId, status };
  }

  private blockStart(sessionId: string, index: number, contentBlock: ContentBlock): CliEvent {
    return {
      type: "stream_event",
      session_id: sessionId,
      event: { type: "content_block_start", index, content_block: contentBlock },
    };
  }

  private textDelta(sessionId: string, index: number, text: string): CliEvent {
    return {
      type: "stream_event",
      session_id: sessionId,
      event: { type: "content_block_delta", index, delta: { type: "text_delta", text } },
    };
  }

  private thinkingDelta(sessionId: string, index: number, thinking: string): CliEvent {
    return {
      type: "stream_event",
      session_id: sessionId,
      event: { type: "content_block_delta", index, delta: { type: "thinking_delta", thinking } },
    };
  }

  private blockStop(sessionId: string, index: number): CliEvent {
    return {
      type: "stream_event",
      session_id: sessionId,
      event: { type: "content_block_stop", index },
    };
  }

  private assistantEvent(
    sessionId: string,
    run: number,
    content: ContentBlock[],
    thinkingDurationMs?: number,
  ): CliEvent {
    return {
      type: "assistant",
      session_id: sessionId,
      ...(thinkingDurationMs !== undefined ? { thinking_duration_ms: thinkingDurationMs } : {}),
      message: {
        id: `msg-${run}`,
        type: "message",
        role: "assistant",
        model: "claude-opus-4-8[1m]",
        content,
        usage: { input_tokens: 3210, output_tokens: 128 },
      },
    };
  }

  private toolResultEvent(
    sessionId: string,
    toolUseId: string,
    content: string,
    isError?: boolean,
  ): CliEvent {
    return {
      type: "user",
      session_id: sessionId,
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: toolUseId,
            content,
            ...(isError !== undefined ? { is_error: isError } : {}),
          },
        ],
      },
    };
  }

  private resultEvent(
    sessionId: string,
    opts: {
      durationMs: number;
      inputTokens: number;
      outputTokens: number;
      isError: boolean;
      permissionDenials?: Array<{ tool_name: string; tool_use_id: string; message: string }>;
    },
  ): CliEvent {
    return {
      type: "result",
      subtype: "success",
      session_id: sessionId,
      is_error: opts.isError,
      duration_ms: opts.durationMs,
      usage: { input_tokens: opts.inputTokens, output_tokens: opts.outputTokens },
      permission_denials: opts.permissionDenials ?? [],
    };
  }

  /* ---------------- BackendClient final ---------------- */

  async listSessions(): Promise<ListSessionsResult> {
    return {
      sessions: [
        {
          sessionId: "s-auth",
          cwd: "/home/dkaary/my-app",
          title: "Fix auth token refresh",
          status: "waiting_approval",
          gitBranch: "fix-auth",
          pendingPermission: bashPermissionRequest("toolu_bash_auth"),
        },
        { sessionId: "s-oauth", cwd: "/home/dkaary/my-app", title: "Add OAuth login", status: "idle" },
        { sessionId: "s-db", cwd: "/home/dkaary/my-app", title: "Refactor DB pool", status: "idle" },
        { sessionId: "s-hono", cwd: "/home/dkaary/my-app", title: "Init Hono routes", status: "idle" },
        { sessionId: "s-export", cwd: "/home/dkaary/ai-short", title: "Fix export bug", status: "idle" },
      ],
    };
  }

  async startSession(input: StartSessionInput): Promise<StartSessionResult> {
    this.runSeq += 1;
    const sessionId = `s-new-${Date.now()}-${this.runSeq}`;
    this.emit(sessionId, {
      type: "system",
      subtype: "init",
      session_id: sessionId,
      cwd: input.cwd,
      tools: ["Read", "Edit", "Bash"],
      model: input.model ?? "claude-opus-4-8[1m]",
    });
    return { sessionId, cwd: input.cwd };
  }

  async sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
    this.runScript(input.sessionId);
    return { accepted: true };
  }

  async respondPermission(input: RespondPermissionInput): Promise<{ accepted: boolean }> {
    const { sessionId, toolUseID, decision } = input;
    const key = MockBackendClient.permKey(sessionId, toolUseID);
    // Tolak yatim dan respons kedua secara eksplisit — tidak ada jalur diam-diam.
    if (this.respondedPermissions.has(key)) {
      throw new Error(`Permission ${toolUseID} pada sesi ${sessionId} sudah direspons`);
    }
    if (!this.activePermissions.has(key)) {
      throw new Error(`Permission tidak dikenal untuk sesi ${sessionId}: ${toolUseID}`);
    }
    const continuation = this.activePermissions.get(key) ?? null;
    this.activePermissions.delete(key);
    this.respondedPermissions.add(key);
    // Event terminal kanonis lebih dulu — ber-seq lewat emit() yang sama,
    // masuk eventLog/replay afterSeq, dan sampai ke semua subscriber sesi
    // ini — sebelum efek lanjutan apa pun dari continuation/seed.
    this.emit(sessionId, { type: "permission_resolved", toolUseID, decision });
    if (continuation) {
      this.later(sessionId, 180, () => continuation(decision));
      return { accepted: true };
    }
    // Kartu permission seed terdaftar aktif: selesaikan dengan urutan mock.
    this.standaloneCompletion(sessionId, toolUseID, decision);
    return { accepted: true };
  }

  async stopSession(input: StopSessionInput): Promise<{ stopped: boolean }> {
    this.clearTimers(input.sessionId);
    this.clearSessionPermissions(input.sessionId);
    this.emit(input.sessionId, this.statusEvent(input.sessionId, "idle"));
    return { stopped: true };
  }

  async getSessionHistory(input: GetSessionHistoryInput): Promise<GetSessionHistoryResult> {
    void input;
    return { sessionId: input.sessionId, entries: [] };
  }

  /* ---------------- Artifact per-sesi (mock in-memory) ---------------- */

  async listSessionArtifacts(sessionId: string): Promise<ListSessionArtifactsResult> {
    return { sessionId, artifacts: this.artifactsBySession.get(sessionId) ?? [] };
  }

  async readSessionArtifact(
    sessionId: string,
    path: string,
  ): Promise<SessionArtifactContentResult> {
    const artifact = (this.artifactsBySession.get(sessionId) ?? []).find((a) => a.path === path);
    if (!artifact) throw new Error(`Artifact tidak ditemukan: ${path}`);
    return {
      sessionId,
      path: artifact.path,
      relativePath: artifact.relativePath,
      title: artifact.title,
      content: "",
      size: 0,
    };
  }

  async deleteSessionArtifact(
    sessionId: string,
    path: string,
  ): Promise<ListSessionArtifactsResult> {
    const next = (this.artifactsBySession.get(sessionId) ?? []).filter((a) => a.path !== path);
    this.artifactsBySession.set(sessionId, next);
    return { sessionId, artifacts: next };
  }

  /* ---------------- Fase 2A: status & model 9Router (mock) ---------------- */

  async getUsageSummary(): Promise<UsageSummary> {
    return {
      date: new Date().toISOString().slice(0, 10),
      today: { inputTokens: 120_000, outputTokens: 42_000, requests: 12 },
      bySession: {},
      byModel: {},
      byProvider: {},
      limits: {
        dailySoftTokenLimit: 0,
        dailyHardTokenLimit: 0,
        dailySoftRequestLimit: 0,
        dailyHardRequestLimit: 0,
      },
      softLimitReached: false,
      hardLimitReached: false,
    };
  }

  async getRouterStatus(): Promise<RouterStatus> {
    return {
      online: true,
      baseUrl: MOCK_ROUTER_BASE_URL,
      latencyMs: 12,
      tokenConfigured: true,
      aliases: { ...this.routerAliases },
    };
  }

  async getWelcomeGreeting(): Promise<{ ok: boolean; error?: string; latencyMs?: number | null }> {
    return {
      ok: false,
      latencyMs: null,
      error: "9Router Offline (mock mode)",
    };
  }

  async listModels(refresh?: boolean): Promise<ListModelsResult> {
    void refresh;
    return {
      aliases: { ...this.routerAliases },
      models: MOCK_MODELS.map((m) => ({ ...m })),
      fetchedAt: new Date().toISOString(),
    };
  }

  async updateRouterAliases(
    input: UpdateRouterAliasesInput,
  ): Promise<UpdateRouterAliasesResult> {
    // Partial: hanya field yang diberikan (terdefinisi & non-kosong) yang
    // berubah; key lain dipertahankan persis.
    const next: RouterAliases = { ...this.routerAliases };
    for (const key of ["opus", "sonnet", "haiku", "fable"] as const) {
      const value = input[key];
      if (typeof value === "string" && value.trim() !== "") next[key] = value;
    }
    this.routerAliases = next;
    return { aliases: { ...this.routerAliases } };
  }

  /* ---------------- skrip streaming ---------------- */

  private streamText(sessionId: string, startMs: number, text: string, stepMs = 95): number {
    const index = this.nextBlockIndex(sessionId);
    const chunks = wordChunks(text);
    this.later(sessionId, startMs, () => {
      this.emit(sessionId, this.blockStart(sessionId, index, { type: "text", text: "" }));
    });
    chunks.forEach((chunk, i) => {
      this.later(sessionId, startMs + i * stepMs, () => {
        this.emit(sessionId, this.textDelta(sessionId, index, chunk));
      });
    });
    const end = startMs + chunks.length * stepMs;
    this.later(sessionId, end, () => {
      this.emit(sessionId, this.blockStop(sessionId, index));
    });
    return end;
  }

  private streamThinking(sessionId: string, startMs: number, chunks: string[], stepMs = 500): number {
    const index = this.nextBlockIndex(sessionId);
    this.later(sessionId, startMs, () => {
      this.emit(sessionId, this.blockStart(sessionId, index, { type: "thinking", thinking: "" }));
    });
    chunks.forEach((chunk, i) => {
      this.later(sessionId, startMs + i * stepMs, () => {
        this.emit(sessionId, this.thinkingDelta(sessionId, index, chunk));
      });
    });
    const end = startMs + chunks.length * stepMs;
    this.later(sessionId, end, () => {
      this.emit(sessionId, this.blockStop(sessionId, index));
    });
    return end;
  }

  private emitFinalTextAndResult(
    sessionId: string,
    run: number,
    opts: {
      startMs: number;
      text: string;
      durationMs: number;
      inputTokens: number;
      outputTokens: number;
      isError: boolean;
      permissionDenials?: Array<{ tool_name: string; tool_use_id: string; message: string }>;
    },
  ): void {
    const end = this.streamText(sessionId, opts.startMs, opts.text);
    this.later(sessionId, end + 200, () => {
      this.emit(
        sessionId,
        this.resultEvent(sessionId, {
          durationMs: opts.durationMs,
          inputTokens: opts.inputTokens,
          outputTokens: opts.outputTokens,
          isError: opts.isError,
          permissionDenials: opts.permissionDenials,
        }),
      );
      void run;
    });
  }

  private runScript(sessionId: string): void {
    this.clearTimers(sessionId);
    this.clearSessionPermissions(sessionId);
    this.runSeq += 1;
    const run = this.runSeq;
    const editToolId = `toolu_edit_${run}`;
    const bashToolId = `toolu_bash_${run}`;

    this.emit(sessionId, this.statusEvent(sessionId, "running"));
    this.emit(sessionId, {
      type: "stream_event",
      session_id: sessionId,
      event: {
        type: "message_start",
        message: {
          id: `msg-${run}`,
          type: "message",
          role: "assistant",
          model: "claude-opus-4-8[1m]",
          content: [],
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      },
    });

    const thinkingChunks = [
      "Memeriksa handler refresh token di `src/routes/auth.ts`, ",
      "memetakan pemanggil `verifyLegacy`, ",
      "lalu menyusun patch beserta test suite yang terdampak.",
    ];
    const thinkingEnd = this.streamThinking(sessionId, 450, thinkingChunks);
    this.later(sessionId, thinkingEnd + 100, () => {
      this.emit(
        sessionId,
        this.assistantEvent(
          sessionId,
          run,
          [{ type: "thinking", thinking: thinkingChunks.join("") }],
          4200,
        ),
      );
    });

    const introEnd = this.streamText(
      sessionId,
      thinkingEnd + 300,
      "Saya periksa alur refresh token lalu terapkan patch di `auth.ts`:",
    );

    const editStart = introEnd + 250;
    this.later(sessionId, editStart, () => {
      this.emit(
        sessionId,
        this.assistantEvent(sessionId, run, [
          {
            type: "tool_use",
            id: editToolId,
            name: "Edit",
            input: {
              file_path: "src/routes/auth.ts",
              additions: 24,
              deletions: 6,
              diff: [
                "- return verifyLegacy(payload);",
                "+ const ok = verifyV2(payload);",
                "+ if (!ok) throw new AuthError();",
              ],
            },
          },
        ]),
      );
    });
    this.later(sessionId, editStart + 900, () => {
      this.emit(
        sessionId,
        this.toolResultEvent(sessionId, editToolId, "Edit diterapkan · +24 −6 di src/routes/auth.ts"),
      );
    });

    const midEnd = this.streamText(
      sessionId,
      editStart + 1150,
      "Patch selesai. Sekarang saya jalankan test suite auth:",
    );

    const bashStart = midEnd + 350;
    this.later(sessionId, bashStart, () => {
      this.emit(
        sessionId,
        this.assistantEvent(sessionId, run, [
          {
            type: "tool_use",
            id: bashToolId,
            name: "Bash",
            input: { command: "npm test -- auth.spec.ts" },
          },
        ]),
      );
    });
    this.later(sessionId, bashStart + 450, () => {
      this.emit(sessionId, this.statusEvent(sessionId, "waiting_approval"));
      this.emit(sessionId, {
        type: "permission_requested",
        payload: bashPermissionRequest(bashToolId),
      });
      const continuation: Continuation = (decision) => {
        if (decision.behavior === "deny") {
          this.emit(
            sessionId,
            this.toolResultEvent(sessionId, bashToolId, `Bash ditolak: ${decision.message}`, true),
          );
          this.emitFinalTextAndResult(sessionId, run, {
            startMs: 500,
            text: "Baik, saya tidak menjalankan test suite. Patch tetap tersimpan di working tree — beri tahu saya langkah berikutnya.",
            durationMs: 6400,
            inputTokens: 3210,
            outputTokens: 842,
            isError: false,
            permissionDenials: [
              { tool_name: "Bash", tool_use_id: bashToolId, message: decision.message },
            ],
          });
          return;
        }
        this.emit(sessionId, this.statusEvent(sessionId, "running"));
        this.later(sessionId, 550, () => {
          this.emit(
            sessionId,
            this.toolResultEvent(sessionId, bashToolId, "PASS src/tests/auth.spec.ts (3 test) · exit 0"),
          );
        });
        this.emitFinalTextAndResult(sessionId, run, {
          startMs: 850,
          text: "Test suite hijau. Patch verifikasi v2 sudah diterapkan dan tidak ada regresi:\n\n```ts\nconst ok = verifyV2(payload);\nif (!ok) throw new AuthError();\n```\n\nSilakan review diff di panel kanan sebelum commit.",
          durationMs: 8600,
          inputTokens: 3210,
          outputTokens: 1184,
          isError: false,
        });
      };
      this.activePermissions.set(
        MockBackendClient.permKey(sessionId, bashToolId),
        continuation,
      );
    });
  }

  private standaloneCompletion(sessionId: string, toolUseID: string, decision: PermissionDecision): void {
    this.runSeq += 1;
    const run = this.runSeq;
    this.later(sessionId, 180, () => {
      this.emit(sessionId, this.statusEvent(sessionId, "running"));
    });
    if (decision.behavior === "deny") {
      this.later(sessionId, 650, () => {
        this.emit(
          sessionId,
          this.toolResultEvent(sessionId, toolUseID, `Bash ditolak: ${decision.message}`, true),
        );
      });
      this.emitFinalTextAndResult(sessionId, run, {
        startMs: 950,
        text: "Baik, perintah tersebut tidak dijalankan. Patch tetap ada di working tree.",
        durationMs: 3100,
        inputTokens: 3210,
        outputTokens: 402,
        isError: false,
        permissionDenials: [{ tool_name: "Bash", tool_use_id: toolUseID, message: decision.message }],
      });
      return;
    }
    this.later(sessionId, 650, () => {
      this.emit(
        sessionId,
        this.toolResultEvent(sessionId, toolUseID, "PASS src/tests/auth.spec.ts (3 test) · exit 0"),
      );
    });
    this.emitFinalTextAndResult(sessionId, run, {
      startMs: 950,
      text: "Test suite hijau setelah izin diberikan. Tidak ada regresi pada alur refresh token:\n\n```ts\nconst ok = verifyV2(payload);\nif (!ok) throw new AuthError();\n```\n\nSilakan review diff di panel kanan sebelum commit.",
      durationMs: 5200,
      inputTokens: 3210,
      outputTokens: 964,
      isError: false,
    });
  }
}
