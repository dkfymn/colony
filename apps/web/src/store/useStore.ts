import { create } from "zustand";
import {
  createBackendClient,
  resolveBackendMode,
} from "../lib/transport/createBackendClient";
import { HttpBackendClient } from "../lib/transport/HttpBackendClient";
import type {
  JsonObject,
  ListModelsResult,
  PermissionDecision,
  PermissionDenial,
  PermissionRequestPayload,
  RouterStatus,
  SessionEffort,
  SessionEventEnvelope,
  SessionPermissionMode,
  SessionSummary,
  UiEvent,
  UiSession,
  UpdateRouterAliasesInput,
} from "../lib/transport/types";

/* ------------------------------------------------------------------ */
/* Timeline items                                                      */
/* ------------------------------------------------------------------ */

export interface UserItem {
  kind: "user";
  id: string;
  text: string;
  attachments?: string[];
}

export interface ThinkingItem {
  kind: "thinking";
  id: string;
  text: string;
  durationMs?: number;
  done?: boolean;
}

export interface TextItem {
  kind: "text";
  id: string;
  text: string;
  streaming?: boolean;
}

export type ToolStatus = "running" | "waiting" | "done" | "error" | "cancelled";

export interface ToolItem {
  kind: "tool";
  id: string;
  toolUseId: string;
  name: string;
  input: JsonObject;
  status: ToolStatus;
  result?: string;
  isError?: boolean;
  durationMs?: number;
  /** Baris ringkas aktivitas subagent (nested). */
  children?: string[];
}

export interface PermissionItem {
  kind: "permission";
  id: string;
  sessionId: string;
  toolUseId: string;
  request: PermissionRequestPayload;
  /**
   * "pending" sampai event terminal kanonis `permission_resolved` tiba.
   * Status ini TIDAK disimpulkan dari respons lokal respondPermission;
   * klien lain yang berlangganan sesi yang sama juga menutup kartu lewat
   * event yang sama.
   */
  status: "pending" | "resolved";
  /**
   * Guard lokal anti-respons-ganda: true selama keputusan sudah dikirim ke
   * backend tetapi event terminal belum tiba. Dilepas oleh handler
   * permission_resolved atau oleh jalur gagal respondPermission.
   */
  responding?: boolean;
  resolvedDecision?: PermissionDecision;
}

export interface ResultItem {
  kind: "result";
  id: string;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  isError: boolean;
  permissionDenials: PermissionDenial[];
}

export interface ErrorItem {
  kind: "error";
  id: string;
  message: string;
}

export type TimelineItem =
  | UserItem
  | ThinkingItem
  | TextItem
  | ToolItem
  | PermissionItem
  | ResultItem
  | ErrorItem;

export type Density = "summary" | "normal" | "verbose";
export type Theme = "dark" | "light";
export type InspectorTab = "diff" | "files" | "terminal";

const DENSITIES: Density[] = ["summary", "normal", "verbose"];

let uidSeq = 0;
function uid(prefix: string): string {
  uidSeq += 1;
  return `${prefix}-${Date.now()}-${uidSeq}`;
}

function initialTheme(): Theme {
  try {
    return localStorage.getItem("claude-gui-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/* ------------------------------------------------------------------ */
/* Data seed mock Fase 1                                               */
/* ------------------------------------------------------------------ */

function updatedLabelFor(lastActivityAt: string | undefined): string {
  if (!lastActivityAt) return "now";
  const time = Date.parse(lastActivityAt);
  if (Number.isNaN(time)) return "now";
  const diffMs = Date.now() - time;
  if (diffMs < 60_000) return "now";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function toUiSession(summary: SessionSummary, existing?: UiSession): UiSession {
  return {
    ...summary,
    title: summary.title ?? existing?.title ?? "New session",
    updatedLabel: updatedLabelFor(summary.lastActivityAt),
  };
}

function seedSessions(): UiSession[] {
  return [
    {
      sessionId: "s-auth",
      cwd: "/home/dkaary/my-app",
      title: "Fix auth token refresh",
      status: "waiting_approval",
      gitBranch: "fix-auth",
      updatedLabel: "now",
    },
    { sessionId: "s-oauth", cwd: "/home/dkaary/my-app", title: "Add OAuth login", status: "idle", updatedLabel: "2m" },
    { sessionId: "s-db", cwd: "/home/dkaary/my-app", title: "Refactor DB pool", status: "idle", updatedLabel: "1h" },
    { sessionId: "s-hono", cwd: "/home/dkaary/my-app", title: "Init Hono routes", status: "idle", updatedLabel: "3h" },
    { sessionId: "s-export", cwd: "/home/dkaary/ai-short", title: "Fix export bug", status: "idle", updatedLabel: "1d" },
  ];
}

function seedTimelines(): Record<string, TimelineItem[]> {
  const auth: TimelineItem[] = [
    {
      kind: "user",
      id: "u-auth-1",
      text: "Fix the expired JWT refresh logic in auth.ts and run the auth test suite.",
      attachments: ["@src/routes/auth.ts"],
    },
    {
      kind: "thinking",
      id: "th-auth-1",
      text: "Memeriksa handler refresh token di src/routes/auth.ts, memetakan pemanggil verifyLegacy, lalu menyusun patch beserta test suite yang terdampak.",
      durationMs: 4200,
      done: true,
    },
    {
      kind: "text",
      id: "tx-auth-1",
      text: "Saya periksa handler refresh di `auth.ts` lalu terapkan verifikasi v2:",
    },
    {
      kind: "tool",
      id: "t-read-auth",
      toolUseId: "toolu_read_auth",
      name: "Read",
      input: { file_path: "src/routes/auth.ts" },
      status: "done",
      result: "142 lines",
      durationMs: 340,
    },
    {
      kind: "tool",
      id: "t-edit-auth",
      toolUseId: "toolu_edit_auth",
      name: "Edit",
      input: {
        file_path: "src/routes/auth.ts",
        additions: 24,
        deletions: 6,
        diff: [
          "- return verifyLegacy(payload);",
          "+ const ok = verifyV2(payload);",
          "+ if (!ok) throw new AuthError();",
          "  return ok;",
        ],
      },
      status: "done",
      result: "Edit diterapkan · +24 −6",
      durationMs: 820,
    },
    {
      kind: "tool",
      id: "t-mcp-auth",
      toolUseId: "toolu_mcp_auth",
      name: "mcp:postgres · query",
      input: { sql: "SELECT id, expires_at FROM sessions WHERE user_id = $1", params: ["u-42"] },
      status: "done",
      result: "3 rows · 12ms",
      durationMs: 210,
    },
    {
      kind: "tool",
      id: "t-sub-auth",
      toolUseId: "toolu_sub_auth",
      name: "Subagent",
      input: { agent: "Codebase Researcher", prompt: "Petakan semua pemanggil verifyLegacy" },
      status: "done",
      result: "3 tool calls · selesai",
      durationMs: 2600,
      children: [
        "Grep verifyLegacy di 4 file",
        "Read src/lib/jwt.ts (88 lines)",
        "Read src/routes/sessions.ts (mitigasi sesi lama)",
      ],
    },
    {
      kind: "text",
      id: "tx-auth-2",
      text: "Perubahan selesai. Saya jalankan test suite auth untuk memastikan tidak ada regresi:",
    },
    {
      kind: "tool",
      id: "t-bash-auth",
      toolUseId: "toolu_bash_auth",
      name: "Bash",
      input: { command: "npm test -- auth.spec.ts" },
      status: "waiting",
    },
    {
      kind: "permission",
      id: "perm-auth",
      sessionId: "s-auth",
      toolUseId: "toolu_bash_auth",
      status: "pending",
      request: {
        toolName: "Bash",
        input: { command: "npm test -- auth.spec.ts" },
        toolUseID: "toolu_bash_auth",
        suggestions: [
          {
            type: "addRules",
            rules: [{ toolName: "Bash", ruleContent: "npm test -- auth.spec.ts" }],
            behavior: "allow",
            destination: "localSettings",
          },
          { type: "setMode", mode: "acceptEdits", destination: "session" },
        ],
        title: "Run test suite",
        description: "Claude meminta izin menjalankan test suite auth di workspace ini.",
      },
    },
  ];

  const oauth: TimelineItem[] = [
    { kind: "user", id: "u-oauth-1", text: "Add OAuth login dengan provider GitHub ke my-app." },
    {
      kind: "text",
      id: "tx-oauth-1",
      text: "Route OAuth ditambahkan di `src/routes/oauth.ts` dengan callback terverifikasi dan state token bertanda tangan.",
    },
    {
      kind: "result",
      id: "r-oauth-1",
      durationMs: 18400,
      inputTokens: 8420,
      outputTokens: 1960,
      isError: false,
      permissionDenials: [],
    },
  ];

  return { "s-auth": auth, "s-oauth": oauth };
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

/**
 * Pilihan sesi baru dari Composer. Nilai effort/permissionMode memakai
 * nilai schema shared (lowercase), BUKAN label tampilan.
 */
export interface NewSessionOptions {
  cwd: string;
  model?: string;
  effort?: SessionEffort;
  permissionMode?: SessionPermissionMode;
}

const DEFAULT_NEW_SESSION: NewSessionOptions = {
  cwd: "/home/dkaary/my-app",
};

interface StoreState {
  sessions: UiSession[];
  activeSessionId: string;
  timelines: Record<string, TimelineItem[]>;
  drafts: Record<string, string>;
  attachments: Record<string, string[]>;
  theme: Theme;
  density: Density;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  settingsOpen: boolean;
  sideChatOpen: boolean;

  /* Fase 2A: status & model 9Router (tanpa token 9Router di FE). */
  routerStatus: RouterStatus | null;
  routerModels: ListModelsResult | null;
  routerLoading: boolean;
  /** Pesan generik tanpa detail token; null bila tidak ada masalah. */
  routerError: string | null;
  newSessionOptions: NewSessionOptions;

  setActiveSession(id: string): void;
  newSession(): Promise<void>;
  setNewSessionOptions(patch: Partial<NewSessionOptions>): void;
  initializeFromBackend(): Promise<void>;
  refreshRouterStatus(): Promise<RouterStatus | null>;
  refreshModels(refresh?: boolean): Promise<void>;
  saveAliases(input: UpdateRouterAliasesInput): Promise<boolean>;
  /** Mulai polling status router; kembalikan cleanup. No-op di mode mock. */
  startRouterPolling(): () => void;
  setDraft(sessionId: string, text: string): void;
  addAttachment(sessionId: string, name: string): void;
  removeAttachment(sessionId: string, index: number): void;
  sendMessage(text: string): void;
  stopStreaming(): void;
  respondPermission(
    sessionId: string,
    toolUseID: string,
    decision: PermissionDecision,
  ): Promise<boolean>;
  addUserMessage(text: string): void;
  setTheme(theme: Theme): void;
  cycleDensity(): void;
  toggleSidebar(): void;
  setSidebarOpen(open: boolean): void;
  setInspectorOpen(open: boolean): void;
  setInspectorTab(tab: InspectorTab): void;
  setSettingsOpen(open: boolean): void;
  setSideChatOpen(open: boolean): void;
}

/**
 * Client aktif lewat factory: HttpBackendClient hanya pada mode http
 * (env) atau desktop (konteks preload pertama), selain itu
 * MockBackendClient sebagai fallback/test double. Import store TIDAK
 * memicu jaringan — init backend eksplisit lewat
 * initializeFromBackend() (dipanggil App hanya mode http/desktop).
 */
export const client = createBackendClient();

/* ------------------------------------------------------------------ */
/* Status router: toleransi kegagalan polling                          */
/* ------------------------------------------------------------------ */

/** Kegagalan berturut-turut sebelum status ditandai offline. */
export const ROUTER_OFFLINE_STREAK = 2;
export const ROUTER_POLL_INTERVAL_MS = 20_000;

const ROUTER_ERROR_MESSAGE = "Status 9Router tidak dapat diperbarui.";
const ROUTER_SAVE_ERROR_MESSAGE = "Alias gagal disimpan. Coba lagi.";

let routerFailureStreak = 0;

/** Reset counter kegagalan (dipakai test; juga saat status sukses). */
export function resetRouterFailureStreak(): void {
  routerFailureStreak = 0;
}

/**
 * Status setelah kegagalan ke-`streak` berturut. Kegagalan pertama
 * mempertahankan data terakhir (stale) tanpa menandai offline; baru
 * kegagalan kedua menandai offline sambil mempertahankan baseUrl/aliases
 * terakhir dan memakai pesan generik tanpa detail token.
 */
export function routerStatusAfterFailure(
  previous: RouterStatus | null,
  streak: number,
): RouterStatus | null {
  if (streak < ROUTER_OFFLINE_STREAK) return previous;
  return {
    online: false,
    baseUrl: previous?.baseUrl ?? "",
    latencyMs: null,
    tokenConfigured: previous?.tokenConfigured ?? false,
    aliases: previous?.aliases ? { ...previous.aliases } : {},
    error: ROUTER_ERROR_MESSAGE,
  };
}

let routerPollTimer: ReturnType<typeof setInterval> | undefined;

/**
 * Interval polling status router (20s). Singleton: panggilan kedua
 * adalah no-op yang mengembalikan cleanup yang sama. Cleanup yang
 * dikembalikan membersihkan interval persis ini.
 */
export function startRouterPollInterval(): () => void {
  if (routerPollTimer !== undefined) {
    return () => stopRouterPolling();
  }
  void useStore.getState().refreshRouterStatus();
  routerPollTimer = setInterval(() => {
    void useStore.getState().refreshRouterStatus();
  }, ROUTER_POLL_INTERVAL_MS);
  return () => stopRouterPolling();
}

export function stopRouterPolling(): void {
  if (routerPollTimer !== undefined) {
    clearInterval(routerPollTimer);
    routerPollTimer = undefined;
  }
}

function closeMobileDrawers(): Partial<StoreState> {
  if (typeof window !== "undefined" && window.innerWidth < 1024) {
    return { sidebarOpen: false, inspectorOpen: false };
  }
  return {};
}

export const useStore = create<StoreState>()((set, get) => ({
  sessions: seedSessions(),
  activeSessionId: "s-auth",
  timelines: seedTimelines(),
  drafts: {},
  attachments: {},
  theme: initialTheme(),
  density: "normal",
  sidebarOpen: true,
  inspectorOpen: true,
  inspectorTab: "diff",
  settingsOpen: false,
  sideChatOpen: false,

  routerStatus: null,
  routerModels: null,
  routerLoading: false,
  routerError: null,
  newSessionOptions: { ...DEFAULT_NEW_SESSION },

  setActiveSession(id) {
    set({ activeSessionId: id, ...closeMobileDrawers() });
  },

  setNewSessionOptions(patch) {
    set((state) => {
      const next = { ...state.newSessionOptions, ...patch };
      // cwd kosong tidak valid: pertahankan nilai lama.
      if (typeof next.cwd !== "string" || next.cwd.trim() === "") {
        next.cwd = state.newSessionOptions.cwd;
      }
      return { newSessionOptions: next };
    });
  },

  async newSession() {
    const options = get().newSessionOptions;
    const cwd = options.cwd.trim();
    if (cwd === "") return;
    const input: {
      cwd: string;
      model?: string;
      effort?: SessionEffort;
      permissionMode?: SessionPermissionMode;
    } = { cwd };
    if (options.model) input.model = options.model;
    if (options.effort) input.effort = options.effort;
    if (options.permissionMode) input.permissionMode = options.permissionMode;
    const result = await client.startSession(input);
    ensureSubscribed(result.sessionId);
    set((state) => ({
      sessions: [
        {
          sessionId: result.sessionId,
          cwd: result.cwd,
          title: "New session",
          status: "idle",
          updatedLabel: "now",
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.permissionMode !== undefined
            ? { permissionMode: input.permissionMode }
            : {}),
        },
        ...state.sessions,
      ],
      timelines: { ...state.timelines, [result.sessionId]: [] },
      activeSessionId: result.sessionId,
      ...closeMobileDrawers(),
    }));
  },

  async initializeFromBackend() {
    // Init eksplisit (dipanggil App hanya mode http/desktop): polling
    // status router dimulai untuk mode remote. Import/pembuatan store
    // tidak memicu jaringan; mode mock tidak pernah polling.
    if (resolveBackendMode() !== "mock") {
      get().startRouterPolling();
      void get().refreshModels();
    }
    // Ambil listSessions lalu merge. Server kosong/gagal -> seed
    // dipertahankan persis, tanpa crash.
    let summaries: SessionSummary[];
    try {
      summaries = (await client.listSessions()).sessions;
    } catch {
      return;
    }
    if (!summaries || summaries.length === 0) return;

    // History terhubung bila tersedia, gagal ditoleransi. Entries mentah
    // TIDAK dirender agresif — mapping history ke timeline belum ada pada
    // fase ini; event subscribe/replay yang membangun timeline.
    if (typeof client.getSessionHistory === "function") {
      await Promise.all(
        summaries.map(async (summary) => {
          try {
            await client.getSessionHistory?.({ sessionId: summary.sessionId });
          } catch {
            // ditoleransi: sesi tetap bisa live lewat subscribeEvents.
          }
        }),
      );
    }

    set((state) => {
      const timelines: Record<string, TimelineItem[]> = { ...state.timelines };
      const sessions = summaries.map((summary) => {
        const existing = state.sessions.find((s) => s.sessionId === summary.sessionId);
        let items = [...(timelines[summary.sessionId] ?? [])];
        const pending = summary.pendingPermission;
        if (
          pending &&
          !items.some((i) => i.kind === "permission" && i.toolUseId === pending.toolUseID)
        ) {
          items = [
            ...items,
            {
              kind: "permission" as const,
              id: `p-${pending.toolUseID}`,
              sessionId: summary.sessionId,
              toolUseId: pending.toolUseID,
              request: pending,
              status: "pending" as const,
            },
          ];
        }
        timelines[summary.sessionId] = items;
        return toUiSession(summary, existing);
      });
      const activeSessionId = sessions.some((s) => s.sessionId === state.activeSessionId)
        ? state.activeSessionId
        : (sessions[0]?.sessionId ?? state.activeSessionId);
      return { sessions, timelines, activeSessionId };
    });
    for (const summary of summaries) {
      ensureSubscribed(summary.sessionId);
    }
  },

  async refreshRouterStatus() {
    set({ routerLoading: true });
    try {
      const status = await client.getRouterStatus();
      routerFailureStreak = 0;
      set({ routerStatus: status, routerError: null, routerLoading: false });
      return status;
    } catch {
      routerFailureStreak += 1;
      const previous = get().routerStatus;
      const next = routerStatusAfterFailure(previous, routerFailureStreak);
      set({
        routerStatus: next,
        routerError: ROUTER_ERROR_MESSAGE,
        routerLoading: false,
      });
      return next;
    }
  },

  async refreshModels(refresh = false) {
    try {
      const result = await client.listModels(refresh);
      set({ routerModels: result, routerError: null });
    } catch {
      // Pertahankan daftar terakhir; error generik tanpa detail token.
      set({ routerError: ROUTER_ERROR_MESSAGE });
    }
  },

  async saveAliases(input) {
    if (Object.keys(input).length === 0) {
      set({ routerError: ROUTER_SAVE_ERROR_MESSAGE });
      return false;
    }
    try {
      const result = await client.updateRouterAliases(input);
      routerFailureStreak = 0;
      set((state) => ({
        routerError: null,
        routerStatus: state.routerStatus
          ? { ...state.routerStatus, aliases: { ...result.aliases } }
          : state.routerStatus,
        routerModels: state.routerModels
          ? { ...state.routerModels, aliases: { ...result.aliases } }
          : state.routerModels,
      }));
      return true;
    } catch {
      set({ routerError: ROUTER_SAVE_ERROR_MESSAGE });
      return false;
    }
  },

  startRouterPolling() {
    if (resolveBackendMode() === "mock") return () => undefined;
    return startRouterPollInterval();
  },

  setDraft(sessionId, text) {
    set((state) => ({ drafts: { ...state.drafts, [sessionId]: text } }));
  },

  addAttachment(sessionId, name) {
    set((state) => ({
      attachments: {
        ...state.attachments,
        [sessionId]: [...(state.attachments[sessionId] ?? []), name],
      },
    }));
  },

  removeAttachment(sessionId, index) {
    set((state) => ({
      attachments: {
        ...state.attachments,
        [sessionId]: (state.attachments[sessionId] ?? []).filter((_, i) => i !== index),
      },
    }));
  },

  sendMessage(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const state = get();
    const sessionId = state.activeSessionId;
    const attachments = [...(state.attachments[sessionId] ?? [])];
    set((s) => ({
      timelines: {
        ...s.timelines,
        [sessionId]: [
          ...(s.timelines[sessionId] ?? []),
          { kind: "user", id: uid("u"), text: trimmed, attachments: attachments.length ? attachments : undefined },
        ],
      },
      sessions: s.sessions.map((x) =>
        x.sessionId === sessionId ? { ...x, status: "running" as const, updatedLabel: "now" } : x,
      ),
      drafts: { ...s.drafts, [sessionId]: "" },
      attachments: { ...s.attachments, [sessionId]: [] },
    }));
    ensureSubscribed(sessionId);
    void client.sendMessage({ sessionId, text: trimmed, attachments });
  },

  stopStreaming() {
    const sessionId = get().activeSessionId;
    void client.stopSession({ sessionId });
    set((s) => ({
      sessions: s.sessions.map((x) => (x.sessionId === sessionId ? { ...x, status: "idle" as const } : x)),
      timelines: {
        ...s.timelines,
        [sessionId]: (s.timelines[sessionId] ?? []).map((item) => {
          if (item.kind === "text" && item.streaming) return { ...item, streaming: false };
          if (item.kind === "thinking" && !item.done) return { ...item, done: true };
          if (item.kind === "tool" && item.status === "running") return { ...item, status: "cancelled" as const, result: "Dibatalkan" };
          return item;
        }),
      },
    }));
  },

  async respondPermission(sessionId, toolUseID, decision) {
    // Validasi keras SEBELUM memanggil client — tanpa fallback ke sesi aktif.
    // Pelanggaran = no-op return false, tanpa mutasi, tanpa panggilan client.
    // Termasuk kartu yang sudah responding: keputusan pertama sudah terkirim
    // dan hanya event terminal permission_resolved yang boleh menutup kartu.
    const state = get();
    const session = state.sessions.find((s) => s.sessionId === sessionId);
    if (!session || session.status !== "waiting_approval") return false;
    const item = (state.timelines[sessionId] ?? []).find(
      (i) => i.kind === "permission" && i.toolUseId === toolUseID,
    );
    if (!item || item.kind !== "permission" || item.status !== "pending" || item.responding) {
      return false;
    }

    // Guard lokal responding — BUKAN resolusi. Kartu tetap pending dan sesi
    // tetap waiting_approval sampai event terminal permission_resolved tiba;
    // jalur ini tidak pernah menandai resolved.
    const setResponding = (responding: boolean) =>
      set((s) => ({
        sessions: s.sessions.map((x) =>
          x.sessionId === sessionId ? { ...x, status: "waiting_approval" as const } : x,
        ),
        timelines: {
          ...s.timelines,
          [sessionId]: (s.timelines[sessionId] ?? []).map((i) =>
            i.kind === "permission" && i.toolUseId === toolUseID && i.status === "pending"
              ? { ...i, sessionId, responding, resolvedDecision: undefined }
              : i,
          ),
        },
      }));
    setResponding(true);

    ensureSubscribed(sessionId);
    try {
      const res = await client.respondPermission({ sessionId, toolUseID, decision });
      if (!res.accepted) throw new Error(`respondPermission ditolak backend untuk ${toolUseID}`);
      // Diterima backend: guard responding tetap terpasang sampai event
      // terminal permission_resolved menutup kartu secara kanonis.
      return true;
    } catch {
      // Client menolak/gagal: lepas guard, kembalikan kartu ke pending
      // (tanpa decision) dan sesi ke waiting_approval. Bila event terminal
      // sudah menutup kartu lebih dulu, kartu itu tidak dihidupkan kembali.
      set((s) => ({
        sessions: s.sessions.map((x) =>
          x.sessionId === sessionId &&
          (s.timelines[sessionId] ?? []).some(
            (i) => i.kind === "permission" && i.toolUseId === toolUseID && i.status === "pending",
          )
            ? { ...x, status: "waiting_approval" as const }
            : x,
        ),
        timelines: {
          ...s.timelines,
          [sessionId]: (s.timelines[sessionId] ?? []).map((i) =>
            i.kind === "permission" && i.toolUseId === toolUseID && i.status === "pending"
              ? { ...i, sessionId, responding: false, resolvedDecision: undefined }
              : i,
          ),
        },
      }));
      return false;
    }
  },

  addUserMessage(text) {
    const sessionId = get().activeSessionId;
    set((s) => ({
      timelines: {
        ...s.timelines,
        [sessionId]: [...(s.timelines[sessionId] ?? []), { kind: "user", id: uid("u"), text }],
      },
    }));
  },

  setTheme(theme) {
    set({ theme });
  },

  cycleDensity() {
    set((s) => ({
      density: DENSITIES[(DENSITIES.indexOf(s.density) + 1) % DENSITIES.length],
    }));
  },

  toggleSidebar() {
    set((s) => ({ sidebarOpen: !s.sidebarOpen }));
  },
  setSidebarOpen(open) {
    set({ sidebarOpen: open });
  },
  setInspectorOpen(open) {
    set({ inspectorOpen: open });
  },
  setInspectorTab(tab) {
    set({ inspectorTab: tab, inspectorOpen: true });
  },
  setSettingsOpen(open) {
    set({ settingsOpen: open });
  },
  setSideChatOpen(open) {
    set({ sideChatOpen: open });
  },
}));

/* ------------------------------------------------------------------ */
/* Penerapan UiEvent dari transport ke timeline                        */
/* ------------------------------------------------------------------ */

function finalizeStreaming(items: TimelineItem[]): TimelineItem[] {
  return items.map((item) =>
    item.kind === "text" && item.streaming ? { ...item, streaming: false } : item,
  );
}

function applyEvent(event: UiEvent): void {
  useStore.setState((state) => {
    const timelines: Record<string, TimelineItem[]> = { ...state.timelines };
    let items = [...(timelines[event.sessionId] ?? [])];
    let sessions = state.sessions;

    const setStatus = (status: UiSession["status"]) => {
      sessions = state.sessions.map((s) => (s.sessionId === event.sessionId ? { ...s, status } : s));
    };

    switch (event.type) {
      case "status":
        setStatus(event.status);
        break;
      case "thinking_delta": {
        const id = `th-${event.segmentId}`;
        const idx = items.findIndex((i) => i.id === id);
        if (idx >= 0) {
          const cur = items[idx];
          if (cur.kind === "thinking") items[idx] = { ...cur, text: cur.text + event.text };
        } else {
          items.push({ kind: "thinking", id, text: event.text });
        }
        break;
      }
      case "thinking_done": {
        items = items.map((i) =>
          i.id === `th-${event.segmentId}` && i.kind === "thinking"
            ? { ...i, done: true, durationMs: event.durationMs }
            : i,
        );
        break;
      }
      case "text_delta": {
        const id = `tx-${event.segmentId}`;
        items = finalizeStreaming(
          items.map((i) => (i.id === id ? i : i)),
        ).map((i) => (i.kind === "text" && i.streaming && i.id !== id ? { ...i, streaming: false } : i));
        const idx = items.findIndex((i) => i.id === id);
        if (idx >= 0) {
          const cur = items[idx];
          if (cur.kind === "text") items[idx] = { ...cur, text: cur.text + event.text, streaming: true };
        } else {
          items.push({ kind: "text", id, text: event.text, streaming: true });
        }
        break;
      }
      case "tool_use": {
        items = finalizeStreaming(items);
        if (!items.some((i) => i.kind === "tool" && i.toolUseId === event.toolUseId)) {
          items.push({
            kind: "tool",
            id: `t-${event.toolUseId}`,
            toolUseId: event.toolUseId,
            name: event.name,
            input: event.input,
            status: "running",
          });
        }
        break;
      }
      case "tool_result": {
        items = items.map((i) => {
          if (i.kind !== "tool" || i.toolUseId !== event.toolUseId) return i;
          return {
            ...i,
            status: event.isError ? ("error" as const) : ("done" as const),
            result: event.content,
            isError: event.isError ?? false,
            durationMs: event.durationMs ?? i.durationMs,
          };
        });
        break;
      }
      case "permission_requested": {
        items = finalizeStreaming(items);
        const toolUseID = event.payload.toolUseID;
        items = items.map((i) =>
          i.kind === "tool" && i.toolUseId === toolUseID ? { ...i, status: "waiting" as const } : i,
        );
        if (!items.some((i) => i.kind === "permission" && i.toolUseId === toolUseID)) {
          items.push({
            kind: "permission",
            id: `p-${toolUseID}`,
            sessionId: event.sessionId,
            toolUseId: toolUseID,
            request: event.payload,
            status: "pending",
          });
        }
        setStatus("waiting_approval");
        break;
      }
      case "permission_resolved": {
        // Penutup KANONIS kartu izin. Idempoten: hanya item yang masih
        // pending yang ditutup; decision pertama dipertahankan. toolUseID
        // tak dikenal pada sesi ini diabaikan tanpa mutasi.
        const idx = items.findIndex(
          (i) => i.kind === "permission" && i.toolUseId === event.toolUseID,
        );
        const cur = idx >= 0 ? items[idx] : undefined;
        if (!cur || cur.kind !== "permission" || cur.status !== "pending") break;
        items[idx] = {
          ...cur,
          status: "resolved",
          responding: false,
          resolvedDecision: event.decision,
        };
        // Sesi hanya keluar waiting_approval -> running bila TIDAK ada
        // PermissionItem pending lain pada sesi ini setelah item ini
        // resolved (multi-pending). Masih ada pending lain -> tetap
        // waiting_approval; status/result lanjutan backend mengaturnya.
        const stillPending = items.some((i) => i.kind === "permission" && i.status === "pending");
        if (
          !stillPending &&
          sessions.find((s) => s.sessionId === event.sessionId)?.status === "waiting_approval"
        ) {
          setStatus("running");
        }
        break;
      }
      case "result": {
        items = finalizeStreaming(items);
        items.push({
          kind: "result",
          id: uid("r"),
          durationMs: event.durationMs,
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          isError: event.isError,
          permissionDenials: event.permissionDenials,
        });
        // Status final tidak punya "done": turn usai kembali idle. Sukses
        // turn TIDAK disimpulkan dari sini — lihat isError + permissionDenials
        // pada ResultItem/Timeline.
        setStatus("idle");
        break;
      }
      case "error": {
        items = finalizeStreaming(items);
        items.push({ kind: "error", id: uid("e"), message: event.message });
        setStatus("error");
        break;
      }
      default: {
        // Exhaustiveness UiEvent: anggota union baru wajib ditangani eksplisit
        // di atas — cabang ini hanya lolos bila tidak ada anggota tersisa.
        const exhaustiveEvent: never = event;
        void exhaustiveEvent;
        break;
      }
    }

    timelines[event.sessionId] = items;
    return { timelines, sessions };
  });
}

/* ------------------------------------------------------------------ */
/* Penerjemah SessionEventEnvelope final -> UiEvent presentasi         */
/*                                                                      */
/* Hormati kontrak shared: satu kanal per sesi, seq monoton PER SESI.  */
/* lastSeqBySession melacak seq terakhir tiap sesi terpisah (tidak ada  */
/* seenSeq global); seq yang sudah dilihat dibuang (dedupe replay) dan  */
/* dikirim sebagai afterSeq saat subscribe ulang per sesi.              */
/* ------------------------------------------------------------------ */

const lastSeqBySession = new Map<string, number>();
const subscribedSessions = new Set<string>();
const thinkingSegmentByBlock = new Map<string, string>();
const lastThinkingSegmentBySession = new Map<string, string>();

function mapSessionStatus(raw: string): UiSession["status"] {
  switch (raw) {
    case "running":
    case "waiting_approval":
    case "idle":
    case "stopped":
    case "error":
      return raw;
    default:
      return "idle";
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join("");
  }
  return content === undefined || content === null ? "" : JSON.stringify(content);
}

function translateEnvelope(envelope: SessionEventEnvelope): UiEvent[] {
  const { sessionId, event } = envelope;

  if (event.type === "permission_requested") {
    return [{ type: "permission_requested", sessionId, payload: event.payload }];
  }
  if (event.type === "permission_resolved") {
    return [
      {
        type: "permission_resolved",
        sessionId,
        toolUseID: event.toolUseID,
        decision: event.decision,
      },
    ];
  }

  switch (event.type) {
    case "system": {
      if (event.subtype === "status") {
        return [{ type: "status", sessionId, status: mapSessionStatus(event.status) }];
      }
      if (event.subtype === "permission_denied") {
        return [
          {
            type: "error",
            sessionId,
            message: event.message ?? `Izin ditolak untuk ${event.tool_name}`,
          },
        ];
      }
      return [];
    }
    case "stream_event": {
      const raw = event.event;
      if (raw.type === "content_block_start") {
        if (raw.content_block.type === "thinking") {
          const segmentId = `idx-${raw.index}`;
          thinkingSegmentByBlock.set(`${sessionId}:${raw.index}`, segmentId);
          lastThinkingSegmentBySession.set(sessionId, segmentId);
        }
        return [];
      }
      if (raw.type === "content_block_delta") {
        const segmentId = `idx-${raw.index}`;
        if (raw.delta.type === "text_delta") {
          return [{ type: "text_delta", sessionId, segmentId, text: raw.delta.text }];
        }
        if (raw.delta.type === "thinking_delta") {
          return [{ type: "thinking_delta", sessionId, segmentId, text: raw.delta.thinking }];
        }
        return [];
      }
      return [];
    }
    case "assistant": {
      const out: UiEvent[] = [];
      const thinkingSegment = lastThinkingSegmentBySession.get(sessionId);
      if (event.thinking_duration_ms !== undefined && thinkingSegment) {
        out.push({
          type: "thinking_done",
          sessionId,
          segmentId: thinkingSegment,
          durationMs: event.thinking_duration_ms,
        });
      }
      for (const block of event.message.content) {
        if (block.type === "tool_use") {
          out.push({
            type: "tool_use",
            sessionId,
            toolUseId: block.id,
            name: block.name,
            input: block.input,
            parentToolUseId: event.parent_tool_use_id ?? null,
          });
        }
        // Blok text/thinking pada pesan final sudah mengalir lewat
        // stream_event; tidak di-emit ulang agar tidak dobel.
      }
      return out;
    }
    case "user": {
      const out: UiEvent[] = [];
      for (const block of event.message.content) {
        if (block.type === "tool_result") {
          out.push({
            type: "tool_result",
            sessionId,
            toolUseId: block.tool_use_id,
            content: toolResultText(block.content),
            isError: block.is_error ?? false,
          });
        }
      }
      return out;
    }
    case "result": {
      return [
        {
          type: "result",
          sessionId,
          durationMs: event.duration_ms ?? 0,
          inputTokens: event.usage?.input_tokens ?? 0,
          outputTokens: event.usage?.output_tokens ?? 0,
          isError: event.is_error,
          permissionDenials: event.permission_denials ?? [],
        },
      ];
    }
    case "unknown":
      // Fallback raw CLI dari kontrak shared: tidak ada yang digambar UI.
      return [];
    default: {
      // Exhaustiveness SessionEventPayload: semua anggota union (termasuk
      // permission_resolved di atas) wajib punya cabang eksplisit; tidak ada
      // anggota yang boleh jatuh diam-diam ke sini.
      const exhaustiveEvent: never = event;
      void exhaustiveEvent;
      return [];
    }
  }
}

/**
 * Penerapan satu envelope dari kanal subscribeEvents — diekspor agar test
 * store dapat menginjeksikan envelope persis seperti jalur subscribe
 * (termasuk dedupe lastSeqBySession). Bukan API UI lain.
 */
export function handleEnvelope(envelope: SessionEventEnvelope): void {
  const last = lastSeqBySession.get(envelope.sessionId) ?? 0;
  if (envelope.seq <= last) return; // dedupe replay
  lastSeqBySession.set(envelope.sessionId, envelope.seq);
  for (const uiEvent of translateEnvelope(envelope)) applyEvent(uiEvent);
}

function ensureSubscribed(sessionId: string): void {
  if (subscribedSessions.has(sessionId)) return;
  subscribedSessions.add(sessionId);
  client.subscribeEvents(sessionId, handleEnvelope, {
    afterSeq: lastSeqBySession.get(sessionId) ?? 0,
  });
}

// Mode mock: subscribe sesi seed (tanpa jaringan). Mode http: sesi seed
// tidak ada di server nyata — jangan langganan agar tidak memicu 404;
// sesi server di-subscribe initializeFromBackend/newSession/sendMessage.
if (!(client instanceof HttpBackendClient)) {
  for (const session of useStore.getState().sessions) {
    ensureSubscribed(session.sessionId);
  }
}
