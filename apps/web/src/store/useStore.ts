import { create } from "zustand";
import {
  createBackendClient,
  resolveBackendMode,
} from "../lib/transport/createBackendClient";
import { HttpBackendClient } from "../lib/transport/HttpBackendClient";
import {
  fireCompletionNotification,
  loadNotificationSettings,
  saveNotificationSettings,
  type DesktopNotifySettings,
} from "../lib/notifications";
import type { AppLocale } from "../lib/i18n";
import type {
  ActionClass,
  ActivateQuarantinedSkillInput,
  AgentDefinition,
  AtReferenceKind,
  AutoLearnState,
  CheckpointSummary,
  ClaudeConfigSummary,
  ContextFileEntry,
  DiscoverGitHubSkillsResult,
  FileContentResult,
  FileTreeResult,
  GitDiffResult,
  GitStatusResult,
  HookExecutionLog,
  ImageAttachment,
  JsonObject,
  ListModelsResult,
  MemoryEntry,
  MemoryScope,
  OnDemandSkillItem,
  PermissionDecision,
  PermissionDenial,
  PermissionRequestPayload,
  ProjectPermissionBehavior,
  ProjectSafetyPolicy,
  ProjectVerifyConfig,
  QuarantinedSkillRecord,
  QuarantineSkillInput,
  ResolveReferenceResult,
  ReviewLearningInput,
  RewindMode,
  RouterStatus,
  RoutingConfig,
  RoutingState,
  RunSubagentResult,
  SaveMemoryInput,
  SaveUserHookInput,
  SessionArtifact,
  SessionContextState,
  SessionEffort,
  SessionHistoryEntry,
  SessionEventEnvelope,
  SessionPermissionMode,
  SessionSkillState,
  SessionSummary,
  SkillDiscoveryState,
  SkillIndexResult,
  SlashCommandItem,
  SpawnAgentResult,
  SubagentRole,
  SwarmApprovalMode,
  SwarmRunState,
  SwarmTaskSpec,
  SwarmWorkerActionInput,
  TransparentLogEntry,
  UiEvent,
  UiSession,
  UnifiedSlashCommand,
  UpdateLearningSettingsInput,
  UpdateRouterAliasesInput,
  UpdateSkillDiscoverySettingsInput,
  UsageLimits,
  UsageSummary,
  UserHook,
  VerifyRunResult,
  WorkspaceFolder,
} from "../lib/transport/types";
import { isNoProjectCwd } from "../lib/transport/types";

/* ------------------------------------------------------------------ */
/* Timeline items                                                      */
/* ------------------------------------------------------------------ */

export interface UserItem {
  kind: "user";
  id: string;
  text: string;
  attachments?: string[];
  images?: ImageAttachment[];
}

export interface ThinkingItem {
  kind: "thinking";
  id: string;
  text: string;
  startedAt?: number;
  durationMs?: number;
  done?: boolean;
}

export interface TextItem {
  kind: "text";
  id: string;
  text: string;
  streaming?: boolean;
  /** F07: model aktual yang menjawab turn ini. */
  model?: string;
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

export type SettingsRail =
  | "general"
  | "router"
  | "usage"
  | "verify"
  | "memory"
  | "learn"
  | "permissions"
  | "skills"
  | "mcp";

export interface CommandFeedbackBanner {
  kind: "usage" | "unknown" | "info";
  title: string;
  body: string;
  suggestions?: string[];
}

const DEFAULT_BUILTIN_COMMANDS: UnifiedSlashCommand[] = [
  { name: "swarm", trigger: "/swarm", description: "Pecah tugas besar dan jalankan beberapa agent paralel.", source: "built-in", argumentHint: "<tujuan>" },
  { name: "agents", trigger: "/agents", description: "Lihat daftar subagent atau jalankan subagent spesifik.", source: "built-in", argumentHint: "[nama] [tugas]" },
  { name: "skills", trigger: "/skills", description: "Lihat daftar skill on-demand atau muat skill.", source: "built-in", argumentHint: "[nama-skill]" },
  { name: "plan", trigger: "/plan", description: "Masuk ke Mode Plan (read-only) sebelum mengedit.", source: "built-in", argumentHint: "[tujuan]" },
  { name: "worktree", trigger: "/worktree", description: "Toggle isolated git worktree mode for the next session.", source: "built-in", argumentHint: "[on|off]" },
  { name: "compact", trigger: "/compact", description: "Ringkas konteks sesi lama untuk menghemat token.", source: "built-in" },
  { name: "rewind", trigger: "/rewind", description: "Mundurkan percakapan atau kode ke turn sebelumnya.", source: "built-in", argumentHint: "[turn] [chat|code|both]" },
  { name: "undo", trigger: "/undo", description: "Pulihkan checkpoint terakhir atau buka Undo.", source: "built-in" },
  { name: "memory", trigger: "/memory", description: "Kelola memori lintas sesi atau tambah catatan.", source: "built-in", argumentHint: "[add <catatan>]" },
  { name: "learn", trigger: "/learn", description: "Tinjau hasil pembelajaran dan preferensi tersimpan.", source: "built-in" },
  { name: "model", trigger: "/model", description: "Pilih atau ganti model aktif.", source: "built-in", argumentHint: "[model-id]" },
  { name: "usage", trigger: "/usage", description: "Lihat kuota token/request dan status provider.", source: "built-in" },
  { name: "init", trigger: "/init", description: "Buat file instruksi proyek (CLAUDE.md / AGENTS.md).", source: "built-in", argumentHint: "[CLAUDE.md|AGENTS.md]" },
  { name: "help", trigger: "/help", description: "Tampilkan daftar semua slash command.", source: "built-in", argumentHint: "[perintah]" },
  { name: "clear", trigger: "/clear", description: "Mulai sesi baru yang bersih.", source: "built-in" },
  { name: "stop", trigger: "/stop", description: "Hentikan proses model dan child process seketika.", source: "built-in" },
];

export type Density = "summary" | "normal" | "verbose";
export type Theme = "dark" | "light";
export type InspectorTab =
  | "home"
  | "diff"
  | "files"
  | "terminal"
  | "preview"
  | "logs"
  | "checkpoints"
  | "compact"
  | "chat";

const DENSITIES: Density[] = ["summary", "normal", "verbose"];

let uidSeq = 0;
function uid(prefix: string): string {
  uidSeq += 1;
  return `${prefix}-${Date.now()}-${uidSeq}`;
}

const TITLE_STOPWORDS = new Set([
  // ID
  "yang", "dan", "di", "ke", "dari", "untuk", "dengan", "adalah", "ini", "itu", "pada", "sebagai", "agar",
  "supaya", "karena", "tentang", "tolong", "buatkan", "buatkanlah", "bikinkan", "buatlah", "buat", "tuliskan",
  "tulis", "jelaskan", "bantu", "bisakah", "dapatkah", "mau", "ingin", "saya", "aku", "kamu", "kami", "kita",
  "mereka", "dia", "nya", "sekali", "sangat", "juga", "ada", "akan", "bisa", "ya", "dong", "lah", "kah",
  "bagaimana", "gimana", "kenapa", "mengapa", "kapan", "dimana", "di mana",
  // EN
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "for", "with", "about", "how", "what", "why",
  "when", "is", "are", "was", "were", "be", "been", "do", "does", "did", "can", "could", "would", "you", "i",
  "me", "my", "we", "our", "it", "this", "that", "these", "those", "there", "here", "please", "kindly",
  "tell", "give", "show", "describe", "explain", "write", "make", "create", "help", "want", "need",
]);

/**
 * Ringkasan judul sesi: kata bermakna dari pesan pertama (maks. 6 kata / 48
 * karakter), bukan kalimat pertama mentah. Filler dan kata tugas dibuang agar
 * judul tetap terbaca sebagai topik chat.
 */
export function summarizeSessionTitle(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New session";
  const contentWords = cleaned
    .split(" ")
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => w.length > 0 && !TITLE_STOPWORDS.has(w.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const picked = (contentWords.length > 0 ? contentWords : cleaned.split(" ")).slice(0, 6);
  let title = picked.join(" ");
  if (title.length > 48) {
    title = title.slice(0, 48).replace(/\s+\S*$/, "").trim();
  }
  if (contentWords.length > 6 || title.length < picked.join(" ").length) title = `${title}…`;
  return title || "New session";
}

function initialTheme(): Theme {
  try {
    return localStorage.getItem("claude-gui-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function initialLocale(): AppLocale {
  try {
    return localStorage.getItem("claude-gui-locale") === "id" ? "id" : "en";
  } catch {
    return "en";
  }
}

const RECENT_PROJECTS_KEY = "colony-opened-projects";
const MAX_RECENT_PROJECTS = 16;

function loadRecentProjects(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is string => typeof p === "string" && p.trim() !== "")
      .map((p) => p.replace(/\/+$/, ""))
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

function saveRecentProjects(paths: string[]): void {
  try {
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(paths));
  } catch {
    // localStorage unavailable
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

/**
 * Petakan entri history JSONL (SessionHistoryEntry) menjadi item timeline UI.
 * Dipakai saat sesi pulih setelah restart: server event log in-memory hilang,
 * tetapi transkrip JSONL tetap ada di ~/.claude/projects. Hanya blok
 * user text, assistant text/thinking/tool_use, dan tool_result yang dipetakan;
 * kind lain (system/summary/other) dilewati.
 */
export function historyEntriesToTimeline(entries: SessionHistoryEntry[]): TimelineItem[] {
  function blocksOf(entry: SessionHistoryEntry): JsonObject[] {
    const content = entry.message["content"];
    if (typeof content === "string") {
      return content.length > 0 ? [{ type: "text", text: content }] : [];
    }
    if (!Array.isArray(content)) return [];
    return content.filter(
      (b): b is JsonObject => typeof b === "object" && b !== null && !Array.isArray(b),
    );
  }
  function textOf(value: unknown): string {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) {
      return value
        .map((part) =>
          typeof part === "object" && part !== null && "text" in part
            ? String((part as { text?: unknown }).text ?? "")
            : "",
        )
        .filter(Boolean)
        .join("\n");
    }
    if (typeof value === "object" && value !== null && "text" in value) {
      const t = (value as { text?: unknown }).text;
      return typeof t === "string" ? t : "";
    }
    return "";
  }

  const items: TimelineItem[] = [];
  const toolsById = new Map<string, ToolItem>();
  entries.forEach((entry, entryIdx) => {
    if (entry.kind !== "user" && entry.kind !== "assistant") return;
    const baseId = `hist-${entry.uuid ?? String(entryIdx)}`;
    const blocks = blocksOf(entry);
    if (entry.kind === "user") {
      const texts = blocks
        .filter((b) => b["type"] === "text")
        .map((b) => textOf(b["text"]))
        .filter(Boolean);
      if (texts.length > 0) {
        items.push({ kind: "user", id: baseId, text: texts.join("\n") });
      }
      for (const b of blocks) {
        if (b["type"] !== "tool_result" || typeof b["tool_use_id"] !== "string") continue;
        const tool = toolsById.get(b["tool_use_id"]);
        if (tool === undefined) continue;
        const isError = b["is_error"] === true;
        tool.result = textOf(b["content"]).slice(0, 8000);
        tool.isError = isError;
        tool.status = isError ? "error" : "done";
      }
      return;
    }
    const modelRaw = entry.message["model"];
    const model = typeof modelRaw === "string" && modelRaw !== "" ? modelRaw : undefined;
    blocks.forEach((b, blockIdx) => {
      const id = `${baseId}-${String(blockIdx)}`;
      if (b["type"] === "text") {
        const text = textOf(b["text"]);
        if (text.length > 0) {
          items.push({ kind: "text", id, text, ...(model !== undefined ? { model } : {}) });
        }
      } else if (b["type"] === "thinking") {
        const text = textOf(b["thinking"]);
        if (text.length > 0) {
          items.push({ kind: "thinking", id, text, done: true });
        }
      } else if (
        b["type"] === "tool_use" &&
        typeof b["id"] === "string" &&
        typeof b["name"] === "string"
      ) {
        const rawInput = b["input"];
        const input: JsonObject =
          typeof rawInput === "object" && rawInput !== null && !Array.isArray(rawInput)
            ? (rawInput as JsonObject)
            : {};
        const tool: ToolItem = {
          kind: "tool",
          id,
          toolUseId: b["id"],
          name: b["name"],
          input,
          status: "running",
        };
        toolsById.set(b["id"], tool);
        items.push(tool);
      }
    });
  });
  return items;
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
  worktree?: boolean;
  worktreeName?: string;
}

const IS_MOCK_BOOT = resolveBackendMode() === "mock";

const DEFAULT_NEW_SESSION: NewSessionOptions = {
  cwd: IS_MOCK_BOOT ? "/home/dkaary/my-app" : "",
  permissionMode: "manual",
  effort: "high",
  worktree: false,
};

interface StoreState {
  sessions: UiSession[];
  activeSessionId: string;
  timelines: Record<string, TimelineItem[]>;
  drafts: Record<string, string>;
  attachments: Record<string, string[]>;
  theme: Theme;
  locale: AppLocale;
  density: Density;
  composerSwarmMode: boolean;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  settingsOpen: boolean;
  settingsRail: SettingsRail;
  sideChatOpen: boolean;
  commandPaletteOpen: boolean;
  actionError: string | null;

  /* Fase 2A: status & model 9Router (tanpa token 9Router di FE). */
  routerStatus: RouterStatus | null;
  routerModels: ListModelsResult | null;
  routerLoading: boolean;
  /** Pesan generik tanpa detail token; null bila tidak ada masalah. */
  routerError: string | null;
  welcomeGreeting: {
    status: "idle" | "loading" | "ready" | "error";
    text: string | null;
    model?: string;
    error?: string;
  };
  newSessionOptions: NewSessionOptions;

  /* Data workspace nyata (workspaces, git diff, files, claude config). */
  workspaces: WorkspaceFolder[];
  /** Riwayat buka proyek (path, terbaru di depan), dipakai chip Welcome. */
  recentProjects: string[];
  allowedRoots: string[];
  gitStatus: GitStatusResult | null;
  gitDiffs: Record<string, GitDiffResult>;
  gitLoading: boolean;
  fileTree: FileTreeResult | null;
  selectedFile: FileContentResult | null;
  filesLoading: boolean;
  showHiddenFiles: boolean;
  claudeConfig: ClaudeConfigSummary | null;

  /* P0 (F01–F05): Checkpoints, Rewind, dan Project Safety Policy. */
  checkpoints: CheckpointSummary[];
  checkpointsLoading: boolean;
  projectSafetyPolicy: ProjectSafetyPolicy | null;
  lastRestoreNotice: string | null;

  /* P1 (F06–F10): Usage/Quota, Routing/Fallback, Context Compaction, Loop Detection. */
  usageSummary: UsageSummary | null;
  routingState: RoutingState | null;
  sessionContext: SessionContextState | null;
  compacting: boolean;
  messageModelOverride?: string;

  /* Kualitas Hasil: Auto-Verify, Context Files, Cross-Session Memory, Hooks, Subagents. */
  verifyConfig: ProjectVerifyConfig | null;
  lastVerifyRun: VerifyRunResult | null;
  verifyRunning: boolean;
  contextFiles: ContextFileEntry[];
  memories: MemoryEntry[];
  hooks: UserHook[];
  hookRuns: HookExecutionLog[];
  subagentRunning: boolean;
  subagentResults: RunSubagentResult[];

  /* Produktivitas & GUI: Tabs paralel, @ References, Image Input, Slash Commands/Skills, Preview, Notifikasi, Logs. */
  openTabIds: string[];
  imageAttachments: Record<string, ImageAttachment[]>;
  resolvedReferences: Record<string, ResolveReferenceResult[]>;
  slashCommands: SlashCommandItem[];
  onDemandSkills: OnDemandSkillItem[];
  transparentLogs: TransparentLogEntry[];
  transparentLogsLoading: boolean;
  /** Artifact per-sesi (.md/.mdx yang dibuat/diedit agent di sesi itu). */
  artifactsBySession: Record<string, SessionArtifact[]>;
  previewUrl: string;
  previewAutoReload: boolean;
  previewReloadNonce: number;
  notificationSettings: DesktopNotifySettings;

  /* Subagents, Unified Slash Commands & Auto Skill Selection. */
  agents: AgentDefinition[];
  unifiedCommands: UnifiedSlashCommand[];
  spawnedAgentResults: SpawnAgentResult[];
  commandFeedback: CommandFeedbackBanner | null;
  skillIndex: SkillIndexResult | null;
  sessionSkillState: SessionSkillState | null;

  /* Swarm (Parallel Agents + Live Board UI). */
  swarms: SwarmRunState[];
  activeSwarmId: string | null;
  swarmBoardOpen: boolean;
  /** Halaman alat di canvas utama (Skills/MCP punya halaman sendiri, bukan modal Pengaturan). */
  toolPage: "skills" | "mcp" | null;
  /** Path cwd proyek yang halamannya sedang terbuka di canvas utama; null bila tidak ada. */
  projectPagePath: string | null;
  /** Halaman daftar semua proyek terbuka di canvas utama (item nav Projects di sidebar). */
  projectsPageOpen: boolean;
  /** Sesi yang disematkan (frontend saja, urutan sidebar). */
  pinnedSessionIds: string[];
  /** Sesi yang ditandai belum dibaca (frontend saja). */
  unreadSessionIds: string[];
  /** Profil user OS lokal untuk chip footer sidebar; null sebelum termuat/mock. */
  userProfile: { username: string } | null;
  swarmApprovalMode: SwarmApprovalMode;
  swarmMaxConcurrency: number;
  swarmLoading: boolean;
  autoLearnState: AutoLearnState | null;
  autoLearnLoading: boolean;
  skillDiscoveryState: SkillDiscoveryState | null;
  skillDiscoverySearch: DiscoverGitHubSkillsResult | null;
  skillDiscoveryLoading: boolean;
  skillDiscoveryQuery: string;

  setActiveSession(id: string): void;
  closeTab(sessionId: string): void;
  openNewTab(): void;
  setSwarmBoardOpen(open: boolean): void;
  setActiveSwarmId(swarmId: string | null): void;
  setSwarmApprovalMode(mode: SwarmApprovalMode): void;
  setSwarmMaxConcurrency(n: number): void;
  refreshSwarms(sessionIdOverride?: string): Promise<void>;
  startSwarm(goal: string, tasks?: SwarmTaskSpec[]): Promise<SwarmRunState | null>;
  approveActiveSwarm(tasks?: SwarmTaskSpec[], maxConcurrency?: number): Promise<void>;
  controlActiveSwarm(
    action: "pause" | "resume" | "stop" | "undo" | "concurrency",
    maxConcurrency?: number,
  ): Promise<void>;
  controlSwarmWorker(taskId: string, input: SwarmWorkerActionInput): Promise<void>;
  openSettingsRail(rail: SettingsRail): void;
  openToolPage(page: "skills" | "mcp" | null): void;
  openProjectPage(path: string | null): void;
  /** Buka/tutup halaman daftar proyek; tanpa argumen berarti toggle. */
  openProjectsPage(open?: boolean): void;
  toggleSessionPinned(sessionId: string): void;
  toggleSessionUnread(sessionId: string): void;
  moveSessionToProject(sessionId: string, cwd: string): void;
  refreshUserProfile(): Promise<void>;
  refreshAutoLearn(cwdOverride?: string): Promise<void>;
  updateAutoLearnSettings(input: UpdateLearningSettingsInput): Promise<void>;
  reviewLearning(id: string, input: ReviewLearningInput): Promise<void>;
  reviewSkillPatch(patchId: string, action: "approve" | "reject"): Promise<void>;
  triggerManualReflection(summary?: string): Promise<void>;
  refreshSkillDiscovery(cwdOverride?: string): Promise<void>;
  updateSkillDiscoverySettings(input: UpdateSkillDiscoverySettingsInput): Promise<void>;
  discoverGitHubSkills(query: string): Promise<DiscoverGitHubSkillsResult | null>;
  quarantineGitHubSkill(input: QuarantineSkillInput): Promise<QuarantinedSkillRecord | null>;
  rescanQuarantinedSkill(quarantineId: string): Promise<void>;
  activateQuarantinedSkill(
    input: Omit<ActivateQuarantinedSkillInput, "cwd">,
  ): Promise<boolean>;
  removeQuarantinedSkill(quarantineId: string): Promise<void>;
  toggleInstalledSkill(id: string, enabled: boolean): Promise<void>;
  uninstallExternalSkill(id: string): Promise<void>;
  refreshAgents(cwdOverride?: string): Promise<void>;
  refreshUnifiedCommands(cwdOverride?: string): Promise<void>;
  spawnAgent(agent: string, task: string): Promise<SpawnAgentResult | null>;
  clearSpawnedAgentResults(): void;
  clearCommandFeedback(): void;
  refreshSkillIndex(cwdOverride?: string): Promise<void>;
  refreshSessionSkillState(sessionIdOverride?: string): Promise<void>;
  rejectActiveSkill(skillName?: string): Promise<void>;
  swapActiveSkill(nextSkill: string | null): Promise<void>;
  clearSkillOverrides(): Promise<void>;
  addImageAttachment(draftKey: string, img: ImageAttachment): void;
  removeImageAttachment(draftKey: string, index: number): void;
  attachReference(
    draftKey: string,
    kind: AtReferenceKind,
    target?: string,
  ): Promise<ResolveReferenceResult | null>;
  removeResolvedReference(draftKey: string, index: number): void;
  refreshCommandsAndSkills(cwdOverride?: string): Promise<void>;
  loadSkillOnDemand(draftKey: string, skillName: string): Promise<boolean>;
  applyGitHunk(path: string, hunkIndex: number, action: "accept" | "reject"): Promise<boolean>;
  refreshTransparentLogs(sessionIdOverride?: string): Promise<void>;
  refreshSessionArtifacts(sessionIdOverride?: string): Promise<void>;
  openSessionArtifact(sessionId: string, path: string): Promise<boolean>;
  setPreviewUrl(url: string): void;
  setPreviewAutoReload(enabled: boolean): void;
  triggerPreviewReload(): void;
  updateNotificationSettings(patch: Partial<DesktopNotifySettings>): void;
  newSession(cwdOverride?: string): Promise<string | null>;
  /**
   * Versi tertunda dari newSession untuk tombol UI: hanya membuka layar
   * draft kosong (Welcome). Sesi nyata di server/BE dibuat oleh sendMessage
   * saat pesan pertama dikirim, agar klik New Session berulang tidak
   * menumpuk sesi kosong. cwdOverride bila diberikan mengganti cwd opsi.
   */
  openDraftSession(cwdOverride?: string): void;
  deleteSession(sessionId: string): Promise<void>;
  renameSession(sessionId: string, title: string): Promise<void>;
  setNewSessionOptions(patch: Partial<NewSessionOptions>): void;
  /** Catat path proyek ke riwayat buka (diabaikan untuk No Project). */
  recordRecentProject(cwd: string): void;
  initializeFromBackend(): Promise<void>;
  refreshWorkspaces(): Promise<void>;
  openFolderDialog(): Promise<string | null>;
  attachFilesDialog(): Promise<void>;
  refreshGitStatus(cwdOverride?: string): Promise<void>;
  loadGitDiff(path: string, cwdOverride?: string): Promise<GitDiffResult | null>;
  stageGitFile(path?: string): Promise<void>;
  unstageGitFile(path?: string): Promise<void>;
  revertGitFile(path?: string): Promise<void>;
  initGitRepo(): Promise<void>;
  refreshFileTree(cwdOverride?: string, showHidden?: boolean): Promise<void>;
  openWorkspaceFile(path: string, cwdOverride?: string): Promise<void>;
  refreshClaudeConfig(cwdOverride?: string): Promise<void>;
  refreshCheckpoints(sessionIdOverride?: string): Promise<void>;
  restoreCheckpoint(checkpointId: string): Promise<boolean>;
  rewindSession(turnIndex: number, mode: RewindMode, checkpointId?: string): Promise<boolean>;
  refreshProjectSafetyPolicy(cwdOverride?: string): Promise<void>;
  addProjectSafetyRule(
    actionClass: ActionClass,
    pattern: string,
    behavior: ProjectPermissionBehavior,
    cwdOverride?: string,
  ): Promise<void>;
  deleteProjectSafetyRule(ruleId: string, cwdOverride?: string): Promise<void>;
  updateProjectSafetyFlags(
    patch: { allowSecretFiles?: boolean; allowOutsideWorkspace?: boolean },
    cwdOverride?: string,
  ): Promise<void>;
  clearRestoreNotice(): void;
  refreshUsageSummary(): Promise<void>;
  updateUsageLimits(patch: Partial<UsageLimits>): Promise<void>;
  refreshRoutingState(): Promise<void>;
  updateRoutingConfig(patch: Partial<RoutingConfig>): Promise<void>;
  refreshSessionContext(sessionIdOverride?: string): Promise<void>;
  compactActiveSession(): Promise<boolean>;
  clearLoopAlert(): Promise<void>;
  setMessageModelOverride(model?: string): void;
  approvePlanAndExecute(targetMode?: "manual" | "acceptEdits"): Promise<boolean>;
  refreshVerifyConfig(cwdOverride?: string): Promise<void>;
  updateVerifyConfig(
    patch: { enabled?: boolean; commands?: string[]; maxRetries?: number },
    cwdOverride?: string,
  ): Promise<void>;
  runVerifyNow(cwdOverride?: string): Promise<VerifyRunResult | null>;
  refreshContextFiles(cwdOverride?: string): Promise<void>;
  generateContextFile(
    fileName: "CLAUDE.md" | "AGENTS.md",
    overwrite?: boolean,
  ): Promise<boolean>;
  saveContextFile(fileName: "CLAUDE.md" | "AGENTS.md", content: string): Promise<boolean>;
  refreshMemories(cwdOverride?: string): Promise<void>;
  saveMemory(input: Omit<SaveMemoryInput, "cwd">): Promise<boolean>;
  deleteMemory(id: string, scope: MemoryScope): Promise<void>;
  refreshHooks(): Promise<void>;
  saveHook(input: Omit<SaveUserHookInput, "cwd">): Promise<void>;
  deleteHook(hookId: string): Promise<void>;
  runSubagent(role: SubagentRole, prompt: string): Promise<void>;
  clearSubagentResults(): void;
  refreshRouterStatus(): Promise<RouterStatus | null>;
  refreshWelcomeGreeting(): Promise<void>;
  refreshModels(refresh?: boolean): Promise<void>;
  saveAliases(input: UpdateRouterAliasesInput): Promise<boolean>;
  /** Mulai polling status router; kembalikan cleanup. No-op di mode mock. */
  startRouterPolling(): () => void;
  setDraft(sessionId: string, text: string): void;
  addAttachment(sessionId: string, name: string): void;
  removeAttachment(sessionId: string, index: number): void;
  sendMessage(text: string): Promise<void>;
  stopStreaming(): void;
  respondPermission(
    sessionId: string,
    toolUseID: string,
    decision: PermissionDecision,
  ): Promise<boolean>;
  addUserMessage(text: string): void;
  clearActionError(): void;
  setTheme(theme: Theme): void;
  setLocale(locale: AppLocale): void;
  setComposerSwarmMode(enabled: boolean): void;
  cycleDensity(): void;
  toggleSidebar(): void;
  setSidebarOpen(open: boolean): void;
  setInspectorOpen(open: boolean): void;
  setInspectorTab(tab: InspectorTab): void;
  setSettingsOpen(open: boolean): void;
  setSideChatOpen(open: boolean): void;
  setCommandPaletteOpen(open: boolean): void;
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

function activeCwdOf(state: StoreState): string {
  const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
  return active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path || "";
}

/** cwd proyek sesi aktif; "" untuk Welcome atau sesi No Project. */
function activeProjectCwdOf(state: StoreState): string {
  if (!state.activeSessionId) return "";
  const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
  const cwd = active?.cwd?.trim() ?? "";
  if (!cwd) return "";
  return isNoProjectCwd(cwd, state.allowedRoots) ? "" : cwd;
}

/**
 * Data panel kanan terikat sesi/proyek. Setiap pergantian sesi menaikkan epoch
 * agar respons async lama (git/file/log) tidak menimpa data sesi baru.
 */
let sessionDataEpoch = 0;

function clearSessionPanelData(): Partial<StoreState> {
  sessionDataEpoch += 1;
  return {
    gitStatus: null,
    gitDiffs: {},
    gitLoading: false,
    fileTree: null,
    filesLoading: false,
    selectedFile: null,
    transparentLogs: [],
    transparentLogsLoading: false,
  };
}

const swarmSubscriptions = new Map<string, () => void>();

function subscribeSwarmLive(swarmId: string): void {
  if (swarmSubscriptions.has(swarmId)) return;
  if (typeof client.subscribeSwarm !== "function") return;
  const unsub = client.subscribeSwarm(swarmId, (nextState) => {
    const prev = useStore.getState().swarms.find((x) => x.swarmId === nextState.swarmId);
    useStore.setState((s) => {
      const exists = s.swarms.some((x) => x.swarmId === nextState.swarmId);
      return {
        swarms: exists
          ? s.swarms.map((x) => (x.swarmId === nextState.swarmId ? nextState : x))
          : [nextState, ...s.swarms],
      };
    });
    // Refresh Git Diff & Checkpoints & notifikasi saat Swarm selesai!
    if (
      prev &&
      prev.status !== nextState.status &&
      (nextState.status === "completed" || nextState.status === "failed")
    ) {
      const st = useStore.getState();
      void st.refreshGitStatus(nextState.cwd);
      void st.refreshCheckpoints(nextState.sessionId);
      void st.refreshUsageSummary();
      fireCompletionNotification({
        kind: nextState.status === "completed" ? "done" : "attention",
        title: nextState.status === "completed" ? "Swarm Selesai" : "Swarm Gagal",
        body: nextState.finalSummary ?? nextState.goal,
        settings: st.notificationSettings,
      });
    }
  });
  swarmSubscriptions.set(swarmId, unsub);
}

export const useStore = create<StoreState>()((set, get) => ({
  sessions: IS_MOCK_BOOT ? seedSessions() : [],
  activeSessionId: IS_MOCK_BOOT ? "s-auth" : "",
  timelines: IS_MOCK_BOOT ? seedTimelines() : {},
  drafts: {},
  attachments: {},
  theme: initialTheme(),
  locale: initialLocale(),
  density: "normal",
  composerSwarmMode: false,
  sidebarOpen: true,
  inspectorOpen: false,
  inspectorTab: "home",
  settingsOpen: false,
  settingsRail: "general",
  sideChatOpen: false,
  commandPaletteOpen: false,
  actionError: null,

  routerStatus: null,
  routerModels: null,
  routerLoading: false,
  routerError: null,
  welcomeGreeting: IS_MOCK_BOOT
    ? { status: "error", text: null, error: "9Router Offline (mock mode)" }
    : { status: "loading", text: null },
  newSessionOptions: { ...DEFAULT_NEW_SESSION },

  workspaces: [],
  recentProjects: loadRecentProjects(),
  allowedRoots: [],
  gitStatus: null,
  gitDiffs: {},
  gitLoading: false,
  fileTree: null,
  selectedFile: null,
  filesLoading: false,
  showHiddenFiles: false,
  claudeConfig: null,

  checkpoints: [],
  checkpointsLoading: false,
  projectSafetyPolicy: null,
  lastRestoreNotice: null,

  usageSummary: null,
  routingState: null,
  sessionContext: null,
  compacting: false,
  messageModelOverride: undefined,

  verifyConfig: null,
  lastVerifyRun: null,
  verifyRunning: false,
  contextFiles: [],
  memories: [],
  hooks: [],
  hookRuns: [],
  subagentRunning: false,
  subagentResults: [],

  openTabIds: IS_MOCK_BOOT ? ["s-auth"] : [],
  imageAttachments: {},
  resolvedReferences: {},
  slashCommands: [],
  onDemandSkills: [],
  transparentLogs: [],
  transparentLogsLoading: false,
  artifactsBySession: {},
  previewUrl: "http://127.0.0.1:5173",
  previewAutoReload: true,
  previewReloadNonce: 0,
  notificationSettings: loadNotificationSettings(),

  agents: [],
  unifiedCommands: DEFAULT_BUILTIN_COMMANDS,
  spawnedAgentResults: [],
  commandFeedback: null,
  skillIndex: null,
  sessionSkillState: null,

  swarms: [],
  activeSwarmId: null,
  swarmBoardOpen: false,
  toolPage: null,
  projectPagePath: null,
  projectsPageOpen: false,
  pinnedSessionIds: [],
  unreadSessionIds: [],
  userProfile: null,
  swarmApprovalMode: "confirm",
  swarmMaxConcurrency: 3,
  swarmLoading: false,
  autoLearnState: null,
  autoLearnLoading: false,
  skillDiscoveryState: null,
  skillDiscoverySearch: null,
  skillDiscoveryLoading: false,
  skillDiscoveryQuery: "",

  openSettingsRail(rail) {
    set({ settingsRail: rail });
    get().setSettingsOpen(true);
    if (rail === "learn") void get().refreshAutoLearn();
    if (rail === "memory") void get().refreshMemories();
    if (rail === "skills") void get().refreshSkillDiscovery();
    if (rail === "mcp") void get().refreshClaudeConfig();
  },

  openToolPage(page) {
    set((s) => ({
      toolPage: page,
      projectPagePath: page ? null : s.projectPagePath,
      projectsPageOpen: page ? false : s.projectsPageOpen,
      swarmBoardOpen: page ? false : s.swarmBoardOpen,
    }));
    if (page === "skills") {
      void get().refreshClaudeConfig();
      void get().refreshSkillDiscovery();
    }
    if (page === "mcp") void get().refreshClaudeConfig();
  },

  openProjectPage(path) {
    set((s) => ({
      projectPagePath: path,
      toolPage: path ? null : s.toolPage,
      projectsPageOpen: path ? false : s.projectsPageOpen,
      swarmBoardOpen: path ? false : s.swarmBoardOpen,
    }));
    if (path) {
      get().recordRecentProject(path);
      void get().refreshWorkspaces();
    }
  },

  openProjectsPage(open) {
    set((s) => {
      const next = open ?? !s.projectsPageOpen;
      return {
        projectsPageOpen: next,
        toolPage: next ? null : s.toolPage,
        projectPagePath: next ? null : s.projectPagePath,
        swarmBoardOpen: next ? false : s.swarmBoardOpen,
      };
    });
    if (get().projectsPageOpen) void get().refreshWorkspaces();
  },

  toggleSessionPinned(sessionId) {
    set((s) => ({
      pinnedSessionIds: s.pinnedSessionIds.includes(sessionId)
        ? s.pinnedSessionIds.filter((id) => id !== sessionId)
        : [...s.pinnedSessionIds, sessionId],
    }));
  },

  toggleSessionUnread(sessionId) {
    set((s) => ({
      unreadSessionIds: s.unreadSessionIds.includes(sessionId)
        ? s.unreadSessionIds.filter((id) => id !== sessionId)
        : [...s.unreadSessionIds, sessionId],
    }));
  },

  moveSessionToProject(sessionId, cwd) {
    get().recordRecentProject(cwd);
    set((s) => ({
      sessions: s.sessions.map((x) => (x.sessionId === sessionId ? { ...x, cwd } : x)),
    }));
  },

  async refreshAutoLearn(cwdOverride) {
    if (typeof client.getAutoLearnState !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = cwdOverride || active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    set({ autoLearnLoading: true });
    try {
      const res = await client.getAutoLearnState(cwd);
      set({ autoLearnState: res, autoLearnLoading: false });
    } catch {
      set({ autoLearnLoading: false });
    }
  },

  async updateAutoLearnSettings(input) {
    if (typeof client.updateAutoLearnSettings !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.updateAutoLearnSettings(input, cwd);
      set({ autoLearnState: res });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal memperbarui pengaturan Auto-Learn." });
    }
  },

  async reviewLearning(id, input) {
    if (typeof client.reviewLearning !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.reviewLearning(id, input, cwd);
      set({ autoLearnState: res });
      void get().refreshMemories(cwd);
      if (cwd) void get().refreshSkillIndex(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal memproses tinjauan pembelajaran." });
    }
  },

  async reviewSkillPatch(patchId, action) {
    if (typeof client.reviewSkillPatch !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.reviewSkillPatch(patchId, { action }, cwd);
      set({ autoLearnState: res });
      if (cwd) void get().refreshSkillIndex(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal memproses usulan patch skill." });
    }
  },

  async triggerManualReflection(summary) {
    if (typeof client.triggerReflection !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    if (!cwd) return;
    set({ autoLearnLoading: true });
    try {
      const res = await client.triggerReflection({
        cwd,
        trigger: "manual",
        ...(active ? { sessionId: active.sessionId } : {}),
        ...(summary?.trim() ? { summary: summary.trim() } : {}),
        waitForResult: true,
      });
      set({ autoLearnState: res.state, autoLearnLoading: false });
    } catch (err) {
      set({
        autoLearnLoading: false,
        actionError: err instanceof Error ? err.message : "Gagal menjalankan refleksi sesi.",
      });
    }
  },

  async refreshSkillDiscovery(cwdOverride) {
    if (typeof client.getSkillDiscoveryState !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = cwdOverride || active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    set({ skillDiscoveryLoading: true });
    try {
      const res = await client.getSkillDiscoveryState(cwd);
      set({ skillDiscoveryState: res, skillDiscoveryLoading: false });
    } catch {
      set({ skillDiscoveryLoading: false });
    }
  },

  async updateSkillDiscoverySettings(input) {
    if (typeof client.updateSkillDiscoverySettings !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.updateSkillDiscoverySettings(input, cwd);
      set({ skillDiscoveryState: res });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan pengaturan skill." });
    }
  },

  async discoverGitHubSkills(query) {
    const clean = query.trim();
    if (!clean || typeof client.discoverGitHubSkills !== "function") return null;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    set({ skillDiscoveryLoading: true, skillDiscoveryQuery: clean });
    try {
      const res = await client.discoverGitHubSkills({ query: clean, ...(cwd ? { cwd } : {}), limit: 3 });
      set({ skillDiscoverySearch: res, skillDiscoveryLoading: false });
      void get().refreshSkillDiscovery(cwd);
      return res;
    } catch (err) {
      set({
        skillDiscoveryLoading: false,
        actionError: err instanceof Error ? err.message : "Gagal mencari skill di GitHub.",
      });
      return null;
    }
  },

  async quarantineGitHubSkill(input) {
    if (typeof client.quarantineGitHubSkill !== "function") return null;
    set({ skillDiscoveryLoading: true });
    try {
      const rec = await client.quarantineGitHubSkill(input);
      await get().refreshSkillDiscovery();
      set({ skillDiscoveryLoading: false });
      return rec;
    } catch (err) {
      set({
        skillDiscoveryLoading: false,
        actionError: err instanceof Error ? err.message : "Gagal mengkarantina & memindai skill.",
      });
      return null;
    }
  },

  async rescanQuarantinedSkill(quarantineId) {
    if (typeof client.rescanQuarantinedSkill !== "function") return;
    set({ skillDiscoveryLoading: true });
    try {
      await client.rescanQuarantinedSkill(quarantineId);
      await get().refreshSkillDiscovery();
      set({ skillDiscoveryLoading: false });
    } catch (err) {
      set({
        skillDiscoveryLoading: false,
        actionError: err instanceof Error ? err.message : "Gagal memindai ulang skill.",
      });
    }
  },

  async activateQuarantinedSkill(input) {
    if (typeof client.activateQuarantinedSkill !== "function") return false;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    set({ skillDiscoveryLoading: true });
    try {
      const res = await client.activateQuarantinedSkill({
        ...input,
        ...(input.scope === "project" && cwd ? { cwd } : {}),
      });
      set({ skillDiscoveryState: res.state, skillDiscoveryLoading: false });
      if (cwd) {
        void get().refreshSkillIndex(cwd);
        void get().refreshCommandsAndSkills(cwd);
      }
      return true;
    } catch (err) {
      set({
        skillDiscoveryLoading: false,
        actionError: err instanceof Error ? err.message : "Aktivasi skill diblokir oleh gerbang keamanan.",
      });
      return false;
    }
  },

  async removeQuarantinedSkill(quarantineId) {
    if (typeof client.removeQuarantinedSkill !== "function") return;
    try {
      const res = await client.removeQuarantinedSkill(quarantineId);
      set({ skillDiscoveryState: res });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menghapus karantina." });
    }
  },

  async toggleInstalledSkill(id, enabled) {
    if (typeof client.toggleInstalledSkill !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.toggleInstalledSkill(id, enabled, cwd);
      set({ skillDiscoveryState: res });
      if (cwd) void get().refreshSkillIndex(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal mengubah status skill." });
    }
  },

  async uninstallExternalSkill(id) {
    if (typeof client.uninstallExternalSkill !== "function") return;
    const state = get();
    const active = state.sessions.find((s) => s.sessionId === state.activeSessionId);
    const cwd = active?.cwd || state.newSessionOptions.cwd || state.workspaces[0]?.path;
    try {
      const res = await client.uninstallExternalSkill(id, cwd);
      set({ skillDiscoveryState: res });
      if (cwd) {
        void get().refreshSkillIndex(cwd);
        void get().refreshCommandsAndSkills(cwd);
      }
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menghapus skill." });
    }
  },

  setSwarmBoardOpen(open) {
    set({
      swarmBoardOpen: open,
      toolPage: open ? null : get().toolPage,
      projectPagePath: open ? null : get().projectPagePath,
      projectsPageOpen: open ? false : get().projectsPageOpen,
    });
    if (open && resolveBackendMode() !== "mock") {
      void get().refreshSwarms();
      void get().refreshUsageSummary();
    }
  },

  setActiveSwarmId(swarmId) {
    set({ activeSwarmId: swarmId });
    if (swarmId) subscribeSwarmLive(swarmId);
  },

  setSwarmApprovalMode(mode) {
    set({ swarmApprovalMode: mode });
  },

  setSwarmMaxConcurrency(n) {
    set({ swarmMaxConcurrency: Math.max(1, Math.min(8, Math.round(n))) });
  },

  async refreshSwarms(sessionIdOverride) {
    if (typeof client.listSwarms !== "function") return;
    try {
      const res = await client.listSwarms(sessionIdOverride);
      set((s) => ({
        swarms: res.swarms,
        activeSwarmId:
          s.activeSwarmId && res.swarms.some((x) => x.swarmId === s.activeSwarmId)
            ? s.activeSwarmId
            : (res.swarms[0]?.swarmId ?? null),
      }));
      for (const sw of res.swarms) {
        if (sw.status === "running" || sw.status === "paused" || sw.status === "integrating") {
          subscribeSwarmLive(sw.swarmId);
        }
      }
    } catch {
      // abaikan
    }
  },

  async startSwarm(goal, tasks) {
    if (typeof client.startSwarm !== "function") {
      set({ actionError: "Mode server nyata diperlukan untuk menjalankan Swarm." });
      return null;
    }
    let sid = get().activeSessionId.trim();
    if (!sid) {
      const created = await get().newSession();
      if (!created) return null;
      sid = created;
    }
    set({ swarmLoading: true, swarmBoardOpen: true, actionError: null });
    try {
      const state = await client.startSwarm({
        sessionId: sid,
        goal: goal.trim(),
        approvalMode: get().swarmApprovalMode,
        maxConcurrency: get().swarmMaxConcurrency,
        ...(tasks && tasks.length > 0 ? { tasks } : {}),
      });
      set((s) => ({
        swarmLoading: false,
        activeSwarmId: state.swarmId,
        swarmBoardOpen: true,
        swarms: [state, ...s.swarms.filter((x) => x.swarmId !== state.swarmId)],
      }));
      subscribeSwarmLive(state.swarmId);
      return state;
    } catch (err) {
      set({
        swarmLoading: false,
        actionError: err instanceof Error ? err.message : "Gagal memulai Swarm",
      });
      return null;
    }
  },

  async approveActiveSwarm(tasks, maxConcurrency) {
    if (typeof client.approveSwarm !== "function") return;
    const id = get().activeSwarmId;
    if (!id) return;
    try {
      const next = await client.approveSwarm(id, {
        ...(tasks && tasks.length > 0 ? { tasks } : {}),
        ...(maxConcurrency !== undefined ? { maxConcurrency } : {}),
      });
      set((s) => ({
        swarms: s.swarms.map((x) => (x.swarmId === id ? next : x)),
      }));
      subscribeSwarmLive(id);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyetujui Swarm" });
    }
  },

  async controlActiveSwarm(action, maxConcurrency) {
    if (typeof client.controlSwarm !== "function") return;
    const id = get().activeSwarmId;
    if (!id) return;
    try {
      const next = await client.controlSwarm(id, {
        action,
        ...(maxConcurrency !== undefined ? { maxConcurrency } : {}),
      });
      set((s) => ({
        swarms: s.swarms.map((x) => (x.swarmId === id ? next : x)),
        ...(action === "undo"
          ? { lastRestoreNotice: "Perubahan Swarm dibatalkan — workspace dipulihkan ke checkpoint." }
          : {}),
      }));
      if (action === "undo" || action === "stop") {
        void get().refreshGitStatus(next.cwd);
        void get().refreshCheckpoints(next.sessionId);
      }
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : `Aksi swarm "${action}" gagal` });
    }
  },

  async controlSwarmWorker(taskId, input) {
    if (typeof client.controlSwarmWorker !== "function") return;
    const id = get().activeSwarmId;
    if (!id) return;
    try {
      const next = await client.controlSwarmWorker(id, taskId, input);
      set((s) => ({
        swarms: s.swarms.map((x) => (x.swarmId === id ? next : x)),
      }));
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Kontrol worker gagal" });
    }
  },

  setActiveSession(id) {
    set((s) => ({
      activeSessionId: id,
      toolPage: null,
      projectPagePath: null,
      projectsPageOpen: false,
      unreadSessionIds: s.unreadSessionIds.filter((x) => x !== id),
      openTabIds: id && !s.openTabIds.includes(id) ? [...s.openTabIds, id] : s.openTabIds,
      ...clearSessionPanelData(),
      ...closeMobileDrawers(),
    }));
    if (id) void get().refreshSessionArtifacts(id);
    if (resolveBackendMode() !== "mock") {
      const target = get().sessions.find((s) => s.sessionId === id);
      const cwd = target?.cwd?.trim() ?? "";
      // Refresh hanya untuk sesi dengan cwd proyek nyata. Sesi No Project /
      // Welcome tidak memuat git, file tree, atau data proyek lain.
      const projectCwd = cwd && !isNoProjectCwd(cwd, get().allowedRoots) ? cwd : "";
      if (projectCwd) {
        void get().refreshGitStatus(projectCwd);
        void get().refreshFileTree(projectCwd);
        void get().refreshProjectSafetyPolicy(projectCwd);
        void get().refreshCommandsAndSkills(projectCwd);
        void get().refreshAgents(projectCwd);
        void get().refreshUnifiedCommands(projectCwd);
        void get().refreshSkillIndex(projectCwd);
      }
      if (id) {
        ensureSubscribed(id);
        void get().refreshCheckpoints(id);
        void get().refreshSessionContext(id);
        void get().refreshSessionSkillState(id);
        if (get().inspectorTab === "logs") void get().refreshTransparentLogs(id);
      } else {
        set({ sessionSkillState: null });
      }
    }
  },

  async refreshAgents(cwdOverride) {
    if (typeof client.listAgents !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    try {
      const res = await client.listAgents(cwd);
      set({ agents: res.agents });
    } catch {
      // abaikan
    }
  },

  async refreshUnifiedCommands(cwdOverride) {
    if (typeof client.listUnifiedCommands !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    try {
      const res = await client.listUnifiedCommands(cwd);
      set({ unifiedCommands: res.commands });
    } catch {
      // abaikan
    }
  },

  async spawnAgent(agent, task) {
    if (typeof client.spawnAgent !== "function") return null;
    let sid = get().activeSessionId.trim();
    if (!sid) {
      const created = await get().newSession();
      if (!created) return null;
      sid = created;
    }
    set({ subagentRunning: true, actionError: null });
    try {
      const res = await client.spawnAgent(sid, { agent, task });
      set((s) => ({
        subagentRunning: false,
        spawnedAgentResults: [...s.spawnedAgentResults, res],
      }));
      if (resolveBackendMode() !== "mock" && get().inspectorTab === "logs") {
        void get().refreshTransparentLogs(sid);
      }
      return res;
    } catch (err) {
      set({
        subagentRunning: false,
        actionError: err instanceof Error ? err.message : `Subagent "${agent}" gagal dijalankan`,
      });
      return null;
    }
  },

  clearSpawnedAgentResults() {
    set({ spawnedAgentResults: [] });
  },

  clearCommandFeedback() {
    set({ commandFeedback: null });
  },

  async refreshSkillIndex(cwdOverride) {
    if (typeof client.getSkillIndex !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    try {
      const idx = await client.getSkillIndex(cwd);
      set({ skillIndex: idx });
    } catch {
      // abaikan
    }
  },

  async refreshSessionSkillState(sessionIdOverride) {
    if (typeof client.getSessionSkillState !== "function") return;
    const sid = (sessionIdOverride ?? get().activeSessionId).trim();
    if (!sid) {
      set({ sessionSkillState: null });
      return;
    }
    try {
      const st = await client.getSessionSkillState(sid);
      set({ sessionSkillState: st });
    } catch {
      // abaikan
    }
  },

  async rejectActiveSkill(skillName) {
    if (typeof client.overrideSessionSkill !== "function") return;
    const sid = get().activeSessionId.trim();
    if (!sid) return;
    const target = skillName ?? get().sessionSkillState?.activeSelection?.skillName ?? undefined;
    try {
      const st = await client.overrideSessionSkill(sid, {
        action: "reject",
        ...(target ? { skillName: target } : {}),
      });
      set({
        sessionSkillState: st,
        lastRestoreNotice: target
          ? `Skill "${target}" ditolak untuk sesi ini dan dicatat sebagai feedback.`
          : "Saran skill ditolak untuk sesi ini.",
      });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menolak skill" });
    }
  },

  async swapActiveSkill(nextSkill) {
    if (typeof client.overrideSessionSkill !== "function") return;
    const sid = get().activeSessionId.trim();
    if (!sid) return;
    try {
      const st = await client.overrideSessionSkill(sid, {
        action: "swap",
        swapToSkill: nextSkill,
      });
      set({
        sessionSkillState: st,
        lastRestoreNotice: nextSkill
          ? `Skill sesi dialihkan ke "${nextSkill}".`
          : "Skill otomatis dinonaktifkan untuk override saat ini.",
      });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal mengganti skill" });
    }
  },

  async clearSkillOverrides() {
    if (typeof client.overrideSessionSkill !== "function") return;
    const sid = get().activeSessionId.trim();
    if (!sid) return;
    try {
      const st = await client.overrideSessionSkill(sid, { action: "clear" });
      set({ sessionSkillState: st });
    } catch {
      // abaikan
    }
  },

  closeTab(sessionId) {
    const s = get();
    const nextTabs = s.openTabIds.filter((tid) => tid !== sessionId);
    let nextActive = s.activeSessionId;
    if (s.activeSessionId === sessionId) {
      const idx = s.openTabIds.indexOf(sessionId);
      nextActive = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0] ?? "";
    }
    set({
      openTabIds: nextTabs,
      activeSessionId: nextActive,
      ...(nextActive !== s.activeSessionId ? clearSessionPanelData() : {}),
    });
  },

  openNewTab() {
    set({ activeSessionId: "", ...clearSessionPanelData(), ...closeMobileDrawers() });
  },

  addImageAttachment(draftKey, img) {
    set((s) => {
      const existing = s.imageAttachments[draftKey] ?? [];
      if (existing.length >= 6) {
        return { actionError: "Maksimal 6 gambar per pesan." };
      }
      return {
        imageAttachments: {
          ...s.imageAttachments,
          [draftKey]: [...existing, img],
        },
      };
    });
  },

  removeImageAttachment(draftKey, index) {
    set((s) => ({
      imageAttachments: {
        ...s.imageAttachments,
        [draftKey]: (s.imageAttachments[draftKey] ?? []).filter((_, i) => i !== index),
      },
    }));
  },

  async attachReference(draftKey, kind, target) {
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) {
      set({ actionError: "Pilih folder proyek terlebih dahulu sebelum memakai referensi @." });
      return null;
    }
    if (typeof client.resolveReference !== "function") {
      // Fallback di mode mock
      const label = target ? `${kind}:${target}` : kind;
      const fallback: ResolveReferenceResult = {
        kind,
        label,
        boundaryStart: `<<<BEGIN @${label}>>>`,
        boundaryEnd: `<<<END @${label}>>>`,
        content: `<<<BEGIN @${label}>>>\n(preview mock untuk @${label})\n<<<END @${label}>>>`,
        sizeBytes: 32,
        truncated: false,
      };
      set((s) => ({
        resolvedReferences: {
          ...s.resolvedReferences,
          [draftKey]: [...(s.resolvedReferences[draftKey] ?? []), fallback],
        },
      }));
      return fallback;
    }
    try {
      set({ actionError: null });
      const res = await client.resolveReference({
        cwd,
        kind,
        ...(target !== undefined ? { target } : {}),
      });
      set((s) => ({
        resolvedReferences: {
          ...s.resolvedReferences,
          [draftKey]: [...(s.resolvedReferences[draftKey] ?? []), res],
        },
        ...(res.warning ? { lastRestoreNotice: res.warning } : {}),
      }));
      return res;
    } catch (err) {
      set({
        actionError: err instanceof Error ? err.message : `Gagal memuat referensi @${kind}`,
      });
      return null;
    }
  },

  removeResolvedReference(draftKey, index) {
    set((s) => ({
      resolvedReferences: {
        ...s.resolvedReferences,
        [draftKey]: (s.resolvedReferences[draftKey] ?? []).filter((_, i) => i !== index),
      },
    }));
  },

  async refreshCommandsAndSkills(cwdOverride) {
    if (typeof client.listCommandsAndSkills !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    try {
      const res = await client.listCommandsAndSkills(cwd);
      set({ slashCommands: res.commands, onDemandSkills: res.skills });
    } catch {
      // abaikan
    }
  },

  async loadSkillOnDemand(draftKey, skillName) {
    if (typeof client.loadSkill !== "function") return false;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return false;
    try {
      const skill = await client.loadSkill({ cwd, skillName });
      const label = `skill:${skill.name}`;
      const scriptsLine =
        skill.scripts.length > 0 ? `\n\nAvailable scripts:\n- ${skill.scripts.join("\n- ")}` : "";
      const body = `${skill.instructions}${scriptsLine}`;
      const ref: ResolveReferenceResult = {
        kind: "file",
        label,
        boundaryStart: `<<<BEGIN @${label}>>>`,
        boundaryEnd: `<<<END @${label}>>>`,
        content: `<<<BEGIN @${label}>>>\n${body}\n<<<END @${label}>>>`,
        sizeBytes: body.length,
        truncated: false,
      };
      set((s) => ({
        resolvedReferences: {
          ...s.resolvedReferences,
          [draftKey]: [...(s.resolvedReferences[draftKey] ?? []), ref],
        },
        lastRestoreNotice: `Skill "${skill.name}" dimuat sesuai permintaan ke pesan aktif.`,
      }));
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : `Gagal memuat skill ${skillName}` });
      return false;
    }
  },

  async applyGitHunk(path, hunkIndex, action) {
    if (typeof client.applyGitHunk !== "function") return false;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return false;
    try {
      set({ actionError: null });
      await client.applyGitHunk({ cwd, path, hunkIndex, action });
      await get().refreshGitStatus(cwd);
      await get().loadGitDiff(path, cwd);
      set({
        lastRestoreNotice:
          action === "accept"
            ? `Hunk #${hunkIndex + 1} pada ${path} diterima (staged).`
            : `Hunk #${hunkIndex + 1} pada ${path} dibatalkan (reverted).`,
      });
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Aksi hunk gagal diterapkan" });
      return false;
    }
  },

  async refreshTransparentLogs(sessionIdOverride) {
    if (typeof client.getTransparentLogs !== "function") return;
    const sid = (sessionIdOverride ?? get().activeSessionId).trim();
    if (!sid) {
      set({ transparentLogs: [] });
      return;
    }
    const epoch = sessionDataEpoch;
    set({ transparentLogsLoading: true });
    try {
      const res = await client.getTransparentLogs(sid);
      if (epoch !== sessionDataEpoch) return;
      set({ transparentLogs: res.entries, transparentLogsLoading: false });
    } catch {
      if (epoch !== sessionDataEpoch) return;
      set({ transparentLogsLoading: false });
    }
  },

  async refreshSessionArtifacts(sessionIdOverride) {
    if (typeof client.listSessionArtifacts !== "function") return;
    const sid = (sessionIdOverride ?? get().activeSessionId).trim();
    if (!sid) return;
    try {
      const res = await client.listSessionArtifacts(sid);
      set((s) => {
        // Sesi dihapus saat request berjalan: jangan hidupkan lagi.
        if (!s.sessions.some((x) => x.sessionId === sid) && s.activeSessionId !== sid) return {};
        return { artifactsBySession: { ...s.artifactsBySession, [sid]: res.artifacts } };
      });
    } catch {
      // abaikan: artifact opsional, panel tetap memakai cache terakhir
    }
  },

  async openSessionArtifact(sessionId, path) {
    if (typeof client.readSessionArtifact !== "function") return false;
    const sid = sessionId.trim();
    if (!sid) return false;
    const epoch = sessionDataEpoch;
    try {
      const content = await client.readSessionArtifact(sid, path);
      if (epoch !== sessionDataEpoch) return false;
      set({
        selectedFile: {
          path: content.relativePath || content.path,
          content: content.content,
          size: content.size,
        },
      });
      return true;
    } catch (err) {
      if (epoch !== sessionDataEpoch) return false;
      set({ actionError: err instanceof Error ? err.message : "Gagal membaca artifact" });
      return false;
    }
  },

  setPreviewUrl(url) {
    set({ previewUrl: url });
  },

  setPreviewAutoReload(enabled) {
    set({ previewAutoReload: enabled });
  },

  triggerPreviewReload() {
    set((s) => ({ previewReloadNonce: s.previewReloadNonce + 1 }));
  },

  updateNotificationSettings(patch) {
    const next = { ...get().notificationSettings, ...patch };
    saveNotificationSettings(next);
    set({ notificationSettings: next });
  },

  setNewSessionOptions(patch) {
    // cwd kosong VALID: berarti mode No Project (chat tanpa folder proyek).
    set((state) => ({ newSessionOptions: { ...state.newSessionOptions, ...patch } }));
    if (patch.cwd) get().recordRecentProject(patch.cwd);
    if (patch.cwd && resolveBackendMode() !== "mock") {
      void get().refreshGitStatus(patch.cwd);
      void get().refreshFileTree(patch.cwd);
      void get().refreshProjectSafetyPolicy(patch.cwd);
    }
  },

  recordRecentProject(cwd) {
    const clean = cwd.replace(/\/+$/, "");
    if (!clean) return;
    if (isNoProjectCwd(clean, get().allowedRoots)) return;
    const next = [clean, ...get().recentProjects.filter((p) => p !== clean)].slice(
      0,
      MAX_RECENT_PROJECTS,
    );
    saveRecentProjects(next);
    set({ recentProjects: next });
  },

  openDraftSession(cwdOverride) {
    if (cwdOverride !== undefined) {
      get().setNewSessionOptions({ cwd: cwdOverride });
    }
    set((s) => ({
      activeSessionId: "",
      toolPage: null,
      projectPagePath: null,
      projectsPageOpen: false,
      swarmBoardOpen: false,
      openTabIds: s.openTabIds,
      ...closeMobileDrawers(),
    }));
  },

  async newSession(cwdOverride) {
    const state = get();
    const options = state.newSessionOptions;
    const explicitCwd = cwdOverride?.trim() || options.cwd?.trim() || "";
    const noProject = explicitCwd === "";
    let cwd = explicitCwd;
    if (noProject) {
      // Chat tanpa folder: BE mewajibkan cwd di dalam allowed roots, jadi FE
      // memakai allowed root itu sendiri (bukan folder proyek mana pun).
      // Fallback terakhir: induk workspace pertama.
      const firstWs = state.workspaces[0]?.path?.trim() ?? "";
      const wsParent = firstWs.includes("/")
        ? firstWs.slice(0, firstWs.lastIndexOf("/")) || "/"
        : "";
      cwd = state.allowedRoots[0]?.trim() || wsParent;
      if (cwd === "") {
        set({
          actionError:
            "Belum ada allowed root dari server untuk chat tanpa proyek. Buka folder proyek terlebih dahulu.",
        });
        return null;
      }
    }
    const input: {
      cwd: string;
      model?: string;
      effort?: SessionEffort;
      permissionMode?: SessionPermissionMode;
      worktree?: string;
    } = { cwd };
    if (options.model) input.model = options.model;
    if (options.effort) input.effort = options.effort;
    if (options.permissionMode) input.permissionMode = options.permissionMode;
    if (options.worktree) {
      input.worktree = options.worktreeName?.trim() || `wt-${Date.now().toString(36)}`;
    }
    try {
      set({ actionError: null });
      const result = await client.startSession(input);
      ensureSubscribed(result.sessionId);
      get().recordRecentProject(result.cwd);
      set((s) => ({
        toolPage: null,
        projectPagePath: null,
        projectsPageOpen: false,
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
          ...s.sessions,
        ],
        timelines: { ...s.timelines, [result.sessionId]: [] },
        activeSessionId: result.sessionId,
        openTabIds: s.openTabIds.includes(result.sessionId)
          ? s.openTabIds
          : [...s.openTabIds, result.sessionId],
        // Mode No Project tetap kosong agar chat berikutnya juga tanpa folder.
        newSessionOptions: { ...s.newSessionOptions, cwd: noProject ? "" : result.cwd },
        ...closeMobileDrawers(),
      }));
      if (resolveBackendMode() !== "mock") {
        void get().refreshGitStatus(result.cwd);
        void get().refreshFileTree(result.cwd);
        void get().refreshCommandsAndSkills(result.cwd);
      }
      return result.sessionId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal membuat sesi baru";
      set({ actionError: msg });
      return null;
    }
  },

  async deleteSession(sessionId) {
    try {
      if (typeof client.deleteSession === "function") {
        await client.deleteSession({ sessionId });
      } else {
        await client.stopSession({ sessionId });
      }
    } catch {
      // tetap hapus dari UI lokal bila sesi sudah hilang di server
    }
    unsubscribeSession(sessionId);
    set((s) => {
      const remaining = s.sessions.filter((x) => x.sessionId !== sessionId);
      const timelines = { ...s.timelines };
      delete timelines[sessionId];
      const activeSessionId =
        s.activeSessionId === sessionId ? (remaining[0]?.sessionId ?? "") : s.activeSessionId;
      const openTabIds = s.openTabIds.filter((tid) => tid !== sessionId);
      const artifactsBySession = { ...s.artifactsBySession };
      delete artifactsBySession[sessionId];
      return {
        sessions: remaining,
        timelines,
        activeSessionId,
        openTabIds,
        artifactsBySession,
        ...(activeSessionId !== s.activeSessionId ? clearSessionPanelData() : {}),
        pinnedSessionIds: s.pinnedSessionIds.filter((id) => id !== sessionId),
        unreadSessionIds: s.unreadSessionIds.filter((id) => id !== sessionId),
      };
    });
  },

  async renameSession(sessionId, title) {
    const clean = title.trim();
    if (!clean) return;
    set((s) => ({
      sessions: s.sessions.map((x) => (x.sessionId === sessionId ? { ...x, title: clean } : x)),
    }));
    if (typeof client.renameSession === "function") {
      try {
        await client.renameSession({ sessionId, title: clean });
      } catch {
        // abaikan jika sesi belum tersinkron
      }
    }
  },

  async initializeFromBackend() {
    const mode = resolveBackendMode();
    if (mode !== "mock") {
      get().startRouterPolling();
      void get().refreshWelcomeGreeting();
      void get().refreshModels();
      void get().refreshUsageSummary();
      void get().refreshRoutingState();
      void get().refreshUserProfile();
      await get().refreshWorkspaces();
    }

    let summaries: SessionSummary[];
    try {
      summaries = (await client.listSessions()).sessions;
    } catch (err) {
      if (mode !== "mock") {
        set({ actionError: err instanceof Error ? err.message : "Gagal terhubung ke server lokal." });
      }
      return;
    }

    if (!summaries || summaries.length === 0) {
      if (mode !== "mock") {
        // Mode nyata + 0 sesi di server: bersihkan seed mock agar langsung
        // menampilkan layar Welcome nyata (tidak mengirim ke s-auth palsu!).
        set({ sessions: [], timelines: {}, activeSessionId: "" });
      }
      return;
    }

    const historyBySession = new Map<string, TimelineItem[]>();
    if (typeof client.getSessionHistory === "function") {
      await Promise.all(
        summaries.map(async (summary) => {
          try {
            const result = await client.getSessionHistory?.({ sessionId: summary.sessionId });
            if (result !== undefined) {
              historyBySession.set(summary.sessionId, historyEntriesToTimeline(result.entries));
            }
          } catch {
            // ditoleransi
          }
        }),
      );
    }

    set((state) => {
      const timelines: Record<string, TimelineItem[]> = { ...state.timelines };
      const sessions = summaries.map((summary) => {
        const existing = state.sessions.find((s) => s.sessionId === summary.sessionId);
        const historyItems = historyBySession.get(summary.sessionId);
        // Timeline event live lebih kaya (status tool, durasi). Bila kosong
        // (sesi hasil restore setelah restart), hidrasi dari history JSONL.
        let items =
          (timelines[summary.sessionId]?.length ?? 0) > 0
            ? [...(timelines[summary.sessionId] ?? [])]
            : [...(historyItems ?? [])];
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
      // Startup pertama selalu diarahkan ke Welcome: bila sesi aktif saat ini
      // tidak ada di daftar server (boot nyata: ""), jangan lompat ke sesi
      // pertama — biarkan kosong agar canvas menampilkan Welcome.
      const activeSessionId = sessions.some((s) => s.sessionId === state.activeSessionId)
        ? state.activeSessionId
        : "";
      const validExistingTabs = state.openTabIds.filter((tid) =>
        sessions.some((s) => s.sessionId === tid),
      );
      const openTabIds =
        activeSessionId && !validExistingTabs.includes(activeSessionId)
          ? [...validExistingTabs, activeSessionId]
          : validExistingTabs;
      return { sessions, timelines, activeSessionId, openTabIds };
    });
    if (typeof client.subscribeAllEvents === "function") {
      // Mode HTTP: SATU koneksi SSE multiplex (GET /v1/events) untuk semua
      // sesi — langganan per sesi akan menghabiskan 6 slot koneksi
      // HTTP/1.1 browser dan membuat POST pesan antre selamanya.
      ensureGlobalSubscribed();
    } else {
      for (const summary of summaries) {
        ensureSubscribed(summary.sessionId);
      }
    }
    const active = get().sessions.find((s) => s.sessionId === get().activeSessionId);
    if (active?.cwd && mode !== "mock") {
      void get().refreshGitStatus(active.cwd);
      void get().refreshFileTree(active.cwd);
      void get().refreshCommandsAndSkills(active.cwd);
    }
  },

  async refreshWorkspaces() {
    if (typeof client.listWorkspaces !== "function") return;
    try {
      const res = await client.listWorkspaces();
      // cwd TIDAK diisi otomatis: default sesi baru adalah No Project.
      set({
        workspaces: res.workspaces,
        allowedRoots: res.allowedRoots,
      });
      const cwd = activeCwdOf(get());
      if (cwd) {
        void get().refreshGitStatus(cwd);
        void get().refreshFileTree(cwd);
        void get().refreshClaudeConfig(cwd);
      }
    } catch {
      // abaikan jika endpoint tidak tersedia pada mock lama
    }
  },

  async openFolderDialog() {
    let picked: string | null = null;
    if (typeof window !== "undefined" && typeof window.claudeGuiDesktop?.pickFolder === "function") {
      picked = await window.claudeGuiDesktop.pickFolder(activeCwdOf(get()) || undefined);
    } else if (typeof window !== "undefined" && typeof window.prompt === "function") {
      picked = window.prompt("Masukkan path absolut folder proyek:", activeCwdOf(get()) || "/home/dkaary/Documents/Code");
    }
    if (!picked || !picked.trim()) return null;
    try {
      set({ actionError: null });
      let folderPath = picked.trim();
      if (typeof client.allowWorkspace === "function") {
        const folder = await client.allowWorkspace(folderPath);
        folderPath = folder.path;
        await get().refreshWorkspaces();
      }
      get().setNewSessionOptions({ cwd: folderPath });
      return folderPath;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal membuka folder" });
      return null;
    }
  },

  async attachFilesDialog() {
    const state = get();
    const cwd = activeCwdOf(state);
    const key = state.activeSessionId || "__welcome__";
    if (typeof window !== "undefined" && typeof window.claudeGuiDesktop?.pickFiles === "function") {
      const files = await window.claudeGuiDesktop.pickFiles(cwd || undefined);
      for (const f of files) {
        const display = cwd && f.startsWith(`${cwd}/`) ? f.slice(cwd.length + 1) : f;
        get().addAttachment(key, display);
      }
      return;
    }
    // Fallback browser: buka panel Files agar user bisa klik @ Attach
    set({ inspectorOpen: true, inspectorTab: "files" });
  },

  async refreshGitStatus(cwdOverride) {
    if (typeof client.getGitStatus !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    const epoch = sessionDataEpoch;
    set({ gitLoading: true });
    try {
      const status = await client.getGitStatus(cwd);
      if (epoch !== sessionDataEpoch) return;
      set({ gitStatus: status, gitLoading: false });
    } catch {
      if (epoch !== sessionDataEpoch) return;
      set({ gitLoading: false });
    }
  },

  async loadGitDiff(path, cwdOverride) {
    if (typeof client.getGitDiff !== "function") return null;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return null;
    try {
      const diff = await client.getGitDiff(cwd, path);
      set((s) => ({ gitDiffs: { ...s.gitDiffs, [`${cwd}::${path}`]: diff } }));
      return diff;
    } catch {
      return null;
    }
  },

  async stageGitFile(path) {
    if (typeof client.stageGitFile !== "function") return;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return;
    try {
      await client.stageGitFile(cwd, path);
      await get().refreshGitStatus(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Stage git gagal" });
    }
  },

  async unstageGitFile(path) {
    if (typeof client.unstageGitFile !== "function") return;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return;
    try {
      await client.unstageGitFile(cwd, path);
      await get().refreshGitStatus(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Unstage git gagal" });
    }
  },

  async revertGitFile(path) {
    if (typeof client.revertGitFile !== "function") return;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return;
    try {
      await client.revertGitFile(cwd, path);
      set({ gitDiffs: {} });
      await get().refreshGitStatus(cwd);
      await get().refreshFileTree(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Revert file gagal" });
    }
  },

  async initGitRepo() {
    if (typeof client.initGitRepo !== "function") return;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return;
    try {
      await client.initGitRepo(cwd);
      await get().refreshGitStatus(cwd);
      await get().refreshWorkspaces();
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Git init gagal" });
    }
  },

  async refreshFileTree(cwdOverride, showHidden) {
    if (typeof client.listWorkspaceFiles !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    const hidden = showHidden ?? get().showHiddenFiles;
    const epoch = sessionDataEpoch;
    set({ filesLoading: true, showHiddenFiles: hidden });
    try {
      const tree = await client.listWorkspaceFiles(cwd, hidden);
      if (epoch !== sessionDataEpoch) return;
      set({ fileTree: tree, filesLoading: false });
    } catch {
      if (epoch !== sessionDataEpoch) return;
      set({ filesLoading: false });
    }
  },

  async openWorkspaceFile(path, cwdOverride) {
    if (typeof client.readWorkspaceFile !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    const epoch = sessionDataEpoch;
    try {
      const content = await client.readWorkspaceFile(cwd, path);
      if (epoch !== sessionDataEpoch) return;
      set({ selectedFile: content });
    } catch (err) {
      if (epoch !== sessionDataEpoch) return;
      set({ actionError: err instanceof Error ? err.message : "Gagal membaca file" });
    }
  },

  async refreshUserProfile() {
    if (typeof client.getUserProfile !== "function") return;
    try {
      set({ userProfile: await client.getUserProfile() });
    } catch {
      // abaikan — chip footer memakai fallback "user"
    }
  },

  async refreshClaudeConfig(cwdOverride) {
    if (typeof client.getClaudeConfig !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const cfg = await client.getClaudeConfig(cwd || undefined);
      set({ claudeConfig: cfg });
    } catch {
      // abaikan
    }
  },

  async refreshCheckpoints(sessionIdOverride) {
    if (typeof client.listCheckpoints !== "function") return;
    const sid = (sessionIdOverride ?? get().activeSessionId).trim();
    if (!sid) {
      set({ checkpoints: [], checkpointsLoading: false });
      return;
    }
    set({ checkpointsLoading: true });
    try {
      const res = await client.listCheckpoints(sid);
      set({ checkpoints: res.checkpoints, checkpointsLoading: false });
    } catch {
      set({ checkpointsLoading: false });
    }
  },

  async restoreCheckpoint(checkpointId) {
    if (typeof client.restoreCheckpoint !== "function") return false;
    const sid = get().activeSessionId.trim();
    if (!sid) return false;
    try {
      const res = await client.restoreCheckpoint(sid, checkpointId);
      set({
        gitDiffs: {},
        lastRestoreNotice:
          res.restoredFiles.length > 0
            ? `Checkpoint dipulihkan (${res.restoredFiles.length} file dikembalikan). Backup otomatis tersimpan.`
            : "Checkpoint dipulihkan (working tree sudah cocok). Backup otomatis tersimpan.",
      });
      await Promise.all([
        get().refreshGitStatus(),
        get().refreshFileTree(),
        get().refreshCheckpoints(sid),
      ]);
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal memulihkan checkpoint" });
      return false;
    }
  },

  async rewindSession(turnIndex, mode, checkpointId) {
    if (typeof client.rewindSession !== "function") return false;
    const sid = get().activeSessionId.trim();
    if (!sid) return false;
    try {
      const res = await client.rewindSession({
        sessionId: sid,
        turnIndex,
        mode,
        ...(checkpointId !== undefined ? { checkpointId } : {}),
      });
      if (mode === "chat" || mode === "both") {
        set((s) => {
          const items = s.timelines[sid] ?? [];
          let seenUsers = 0;
          let cutIdx = items.length;
          let restoredPrompt = "";
          for (let i = 0; i < items.length; i += 1) {
            const it = items[i];
            if (it?.kind === "user") {
              if (seenUsers === turnIndex) {
                cutIdx = i;
                restoredPrompt = it.text;
                break;
              }
              seenUsers += 1;
            }
          }
          return {
            timelines: { ...s.timelines, [sid]: items.slice(0, cutIdx) },
            drafts: restoredPrompt ? { ...s.drafts, [sid]: restoredPrompt } : s.drafts,
            sessions: s.sessions.map((x) =>
              x.sessionId === sid ? { ...x, status: "idle" as const } : x,
            ),
            lastRestoreNotice:
              mode === "both"
                ? `Rewind chat + kode ke sebelum pesan #${turnIndex + 1} (${res.restoredFiles.length} file dipulihkan).`
                : `Rewind chat ke sebelum pesan #${turnIndex + 1}.`,
          };
        });
      } else {
        set({
          gitDiffs: {},
          lastRestoreNotice: `Rewind kode ke sebelum pesan #${turnIndex + 1} (${res.restoredFiles.length} file dipulihkan).`,
        });
      }
      if (mode === "code" || mode === "both") {
        await Promise.all([
          get().refreshGitStatus(),
          get().refreshFileTree(),
          get().refreshCheckpoints(sid),
        ]);
      }
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Rewind gagal" });
      return false;
    }
  },

  async refreshProjectSafetyPolicy(cwdOverride) {
    if (typeof client.getProjectSafetyPolicy !== "function") return;
    // Kebijakan keamanan global: tetap dimuat walau tidak ada proyek aktif.
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const policy = await client.getProjectSafetyPolicy(cwd || undefined);
      set({ projectSafetyPolicy: policy });
    } catch {
      // abaikan
    }
  },

  async addProjectSafetyRule(actionClass, pattern, behavior, cwdOverride) {
    if (typeof client.addProjectSafetyRule !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const policy = await client.addProjectSafetyRule({
        ...(cwd ? { cwd } : {}),
        actionClass,
        pattern,
        behavior,
      } as Parameters<typeof client.addProjectSafetyRule>[0]);
      set({ projectSafetyPolicy: policy });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan aturan keamanan" });
    }
  },

  async deleteProjectSafetyRule(ruleId, cwdOverride) {
    if (typeof client.deleteProjectSafetyRule !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const policy = await client.deleteProjectSafetyRule(cwd || undefined, ruleId);
      set({ projectSafetyPolicy: policy });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menghapus aturan keamanan" });
    }
  },

  async updateProjectSafetyFlags(patch, cwdOverride) {
    if (typeof client.updateProjectSafetyFlags !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const policy = await client.updateProjectSafetyFlags({
        ...(cwd ? { cwd } : {}),
        ...patch,
      });
      set({ projectSafetyPolicy: policy });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal memperbarui kebijakan keamanan" });
    }
  },

  clearRestoreNotice() {
    set({ lastRestoreNotice: null });
  },

  async refreshUsageSummary() {
    if (typeof client.getUsageSummary !== "function") return;
    try {
      const summary = await client.getUsageSummary();
      set({ usageSummary: summary });
    } catch {
      // abaikan
    }
  },

  async updateUsageLimits(patch) {
    if (typeof client.updateUsageLimits !== "function") return;
    try {
      const summary = await client.updateUsageLimits(patch);
      set({ usageSummary: summary });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan batas kuota" });
    }
  },

  async refreshRoutingState() {
    if (typeof client.getRoutingState !== "function") return;
    try {
      const state = await client.getRoutingState();
      set({ routingState: state });
    } catch {
      // abaikan
    }
  },

  async updateRoutingConfig(patch) {
    if (typeof client.updateRoutingConfig !== "function") return;
    try {
      const state = await client.updateRoutingConfig(patch);
      set({ routingState: state });
      void get().refreshSessionContext();
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan konfigurasi routing" });
    }
  },

  async refreshSessionContext(sessionIdOverride) {
    if (typeof client.getSessionContextState !== "function") return;
    const sid = (sessionIdOverride ?? get().activeSessionId).trim();
    if (!sid) {
      set({ sessionContext: null });
      return;
    }
    try {
      const ctx = await client.getSessionContextState(sid);
      set({ sessionContext: ctx });
    } catch {
      // abaikan
    }
  },

  async compactActiveSession() {
    if (typeof client.compactSession !== "function") return false;
    const sid = get().activeSessionId.trim();
    if (!sid) return false;
    set({ compacting: true });
    try {
      const res = await client.compactSession(sid);
      set({ compacting: false });
      await get().refreshSessionContext(sid);
      // Hasil compact TIDAK masuk timeline chat: tampilkan di tab Compact.
      set({ inspectorOpen: true, inspectorTab: "compact" });
      return res.ok !== false;
    } catch (err) {
      set({
        compacting: false,
        actionError: err instanceof Error ? err.message : "Compaction gagal",
      });
      return false;
    }
  },

  async clearLoopAlert() {
    const sid = get().activeSessionId.trim();
    if (sid && typeof client.clearLoopAlert === "function") {
      try {
        await client.clearLoopAlert(sid);
      } catch {
        // abaikan
      }
    }
    set((s) => ({
      sessionContext: s.sessionContext ? { ...s.sessionContext, loopAlert: null } : null,
    }));
  },

  setMessageModelOverride(model) {
    set({ messageModelOverride: model && model.trim() !== "" ? model.trim() : undefined });
  },

  async approvePlanAndExecute(targetMode = "manual") {
    if (typeof client.setSessionPermissionMode !== "function") return false;
    const sid = get().activeSessionId.trim();
    if (!sid) return false;
    try {
      const execPrompt =
        "Rencana disetujui. Silakan eksekusi langkah-langkah tersebut sekarang secara berurutan.";
      await client.setSessionPermissionMode(sid, targetMode, execPrompt);
      set((s) => ({
        sessions: s.sessions.map((x) =>
          x.sessionId === sid ? { ...x, permissionMode: targetMode, status: "running" as const } : x,
        ),
        timelines: {
          ...s.timelines,
          [sid]: [
            ...(s.timelines[sid] ?? []),
            { kind: "user", id: uid("u"), text: execPrompt },
          ],
        },
        lastRestoreNotice:
          targetMode === "acceptEdits"
            ? "Rencana disetujui — sesi beralih ke mode Accept Edits."
            : "Rencana disetujui — sesi beralih ke mode Ask.",
      }));
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyetujui rencana" });
      return false;
    }
  },

  async refreshVerifyConfig(cwdOverride) {
    if (typeof client.getVerifyConfig !== "function") return;
    // Auto-Verify global: tetap dimuat walau tidak ada proyek aktif.
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const cfg = await client.getVerifyConfig(cwd || undefined);
      set({ verifyConfig: cfg });
    } catch {
      // abaikan
    }
  },

  async updateVerifyConfig(patch, cwdOverride) {
    if (typeof client.updateVerifyConfig !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const cfg = await client.updateVerifyConfig({ ...(cwd ? { cwd } : {}), ...patch });
      set({ verifyConfig: cfg });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan konfigurasi verifikasi" });
    }
  },

  async runVerifyNow(cwdOverride) {
    if (typeof client.runVerifyNow !== "function") return null;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    // Konfigurasi verify global tidak menghapus kebutuhan cwd untuk eksekusi.
    if (!cwd) {
      set({ actionError: "Pilih proyek sebelum menjalankan verifikasi" });
      return null;
    }
    set({ verifyRunning: true });
    try {
      const res = await client.runVerifyNow(cwd);
      set({ lastVerifyRun: res, verifyRunning: false });
      return res;
    } catch (err) {
      set({
        verifyRunning: false,
        actionError: err instanceof Error ? err.message : "Verifikasi gagal dijalankan",
      });
      return null;
    }
  },

  async refreshContextFiles(cwdOverride) {
    if (typeof client.getProjectContextFiles !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    if (!cwd) return;
    try {
      const res = await client.getProjectContextFiles(cwd);
      set({ contextFiles: res.files });
    } catch {
      // abaikan
    }
  },

  async generateContextFile(fileName, overwrite = false) {
    if (typeof client.generateContextFile !== "function") return false;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return false;
    try {
      await client.generateContextFile({ cwd, fileName, overwrite });
      await get().refreshContextFiles(cwd);
      set({ lastRestoreNotice: `${fileName} berhasil dibuat di proyek aktif.` });
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : `Gagal membuat ${fileName}` });
      return false;
    }
  },

  async saveContextFile(fileName, content) {
    if (typeof client.saveContextFile !== "function") return false;
    const cwd = activeCwdOf(get()).trim();
    if (!cwd) return false;
    try {
      await client.saveContextFile({ cwd, fileName, content });
      await get().refreshContextFiles(cwd);
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : `Gagal menyimpan ${fileName}` });
      return false;
    }
  },

  async refreshMemories(cwdOverride) {
    if (typeof client.listMemories !== "function") return;
    const cwd = (cwdOverride ?? activeCwdOf(get())).trim();
    try {
      const res = await client.listMemories(cwd || undefined);
      set({ memories: res.memories });
    } catch {
      // abaikan
    }
  },

  async saveMemory(input) {
    if (typeof client.saveMemory !== "function") return false;
    const cwd = activeCwdOf(get()).trim();
    try {
      await client.saveMemory({
        ...input,
        ...(input.scope === "project" && cwd ? { cwd } : {}),
      });
      await get().refreshMemories(cwd);
      return true;
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan memory" });
      return false;
    }
  },

  async deleteMemory(id, scope) {
    if (typeof client.deleteMemory !== "function") return;
    const cwd = activeCwdOf(get()).trim();
    try {
      await client.deleteMemory({ id, scope, ...(scope === "project" && cwd ? { cwd } : {}) });
      await get().refreshMemories(cwd);
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menghapus memory" });
    }
  },

  async refreshHooks() {
    if (typeof client.listHooks !== "function") return;
    try {
      const res = await client.listHooks();
      set({ hooks: res.hooks, hookRuns: res.recentRuns });
    } catch {
      // abaikan
    }
  },

  async saveHook(input) {
    if (typeof client.saveHook !== "function") return;
    try {
      const res = await client.saveHook(input);
      set({ hooks: res.hooks, hookRuns: res.recentRuns });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menyimpan hook" });
    }
  },

  async deleteHook(hookId) {
    if (typeof client.deleteHook !== "function") return;
    try {
      const res = await client.deleteHook(hookId);
      set({ hooks: res.hooks, hookRuns: res.recentRuns });
    } catch (err) {
      set({ actionError: err instanceof Error ? err.message : "Gagal menghapus hook" });
    }
  },

  async runSubagent(role, prompt) {
    if (typeof client.runSubagents !== "function") return;
    let sid = get().activeSessionId.trim();
    if (!sid) {
      const created = await get().newSession();
      if (!created) return;
      sid = created;
    }
    set({ subagentRunning: true });
    try {
      const res = await client.runSubagents(sid, [{ role, prompt }]);
      set((s) => ({
        subagentRunning: false,
        subagentResults: [...res.results, ...s.subagentResults].slice(0, 8),
      }));
    } catch (err) {
      set({
        subagentRunning: false,
        actionError: err instanceof Error ? err.message : "Subagent gagal dijalankan",
      });
    }
  },

  clearSubagentResults() {
    set({ subagentResults: [] });
  },

  async refreshRouterStatus() {
    set({ routerLoading: true });
    try {
      const status = await client.getRouterStatus();
      routerFailureStreak = 0;
      const prevGreeting = get().welcomeGreeting;
      set({ routerStatus: status, routerError: null, routerLoading: false });
      if (status.online && (prevGreeting.status === "error" || prevGreeting.status === "idle")) {
        void get().refreshWelcomeGreeting();
      } else if (!status.online && prevGreeting.status !== "loading") {
        // Teks greeting yang sempat ready dipertahankan; tanpa teks,
        // headline Welcome tetap Connecting (status error di sini hanya
        // penanda retry oleh polling, bukan tampilan Offline).
        set({
          welcomeGreeting: {
            status: "error",
            text: prevGreeting.text,
            ...(prevGreeting.model !== undefined ? { model: prevGreeting.model } : {}),
            error: status.error ?? "9Router tidak dapat dijangkau",
          },
        });
      }
      return status;
    } catch {
      routerFailureStreak += 1;
      const previous = get().routerStatus;
      const prevGreeting = get().welcomeGreeting;
      const next = routerStatusAfterFailure(previous, routerFailureStreak);
      set({
        routerStatus: next,
        routerError: ROUTER_ERROR_MESSAGE,
        routerLoading: false,
        welcomeGreeting: {
          status: "error",
          text: prevGreeting.text,
          ...(prevGreeting.model !== undefined ? { model: prevGreeting.model } : {}),
          error: next?.error ?? ROUTER_ERROR_MESSAGE,
        },
      });
      return next;
    }
  },

  async refreshWelcomeGreeting() {
    // Kegagalan greeting (termasuk teks kosong) tidak menghapus teks yang
    // sempat ready. Tanpa teks ready, Welcome tetap menampilkan Connecting
    // sampai greeting pertama berhasil; status "error" di sini hanya
    // menjadi penanda agar polling router mencoba lagi saat kembali online.
    const prevGreeting = get().welcomeGreeting;
    const preservedModel =
      prevGreeting.model !== undefined ? { model: prevGreeting.model } : {};
    if (typeof client.getWelcomeGreeting !== "function") {
      set({
        welcomeGreeting: {
          status: "error",
          text: prevGreeting.text,
          ...preservedModel,
          error: "9Router greeting endpoint unavailable",
        },
      });
      return;
    }
    const locale = get().locale;
    set((s) => ({
      welcomeGreeting: {
        status: "loading",
        text: s.welcomeGreeting.text,
        ...(s.welcomeGreeting.model !== undefined
          ? { model: s.welcomeGreeting.model }
          : {}),
      },
    }));
    try {
      const res = await client.getWelcomeGreeting(locale);
      if (res.ok && res.greeting && res.greeting.trim()) {
        set({
          welcomeGreeting: {
            status: "ready",
            text: res.greeting.trim(),
            ...(res.model !== undefined ? { model: res.model } : {}),
          },
        });
      } else {
        set({
          welcomeGreeting: {
            status: "error",
            text: prevGreeting.text,
            ...(res.model !== undefined ? { model: res.model } : preservedModel),
            error: res.error ?? "9Router tidak dapat menghasilkan greeting",
          },
        });
      }
    } catch {
      set({
        welcomeGreeting: {
          status: "error",
          text: prevGreeting.text,
          ...preservedModel,
          error: "9Router tidak dapat dijangkau",
        },
      });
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

  async sendMessage(text) {
    const trimmed = text.trim();
    let state = get();
    let sessionId = state.activeSessionId;
    const draftKey = sessionId || "__welcome__";
    const attachments = [...(state.attachments[draftKey] ?? [])];
    const images = [...(state.imageAttachments[draftKey] ?? [])];
    const refs = [...(state.resolvedReferences[draftKey] ?? [])];
    if (!trimmed && images.length === 0 && refs.length === 0) return;

    const preCwd = activeCwdOf(state);
    let outgoingText = trimmed;
    let commandModelOverride: string | undefined;
    let commandAllowedTools: string[] | undefined;
    let commandExplicitSkill: string | undefined;

    // Unified Slash Command Resolution (dijalankan SEBELUM membuat sesi baru agar /help, /swarm, /clear, /unknown bersih)
    if (trimmed.startsWith("/") && preCwd && typeof client.resolveSlashCommand === "function") {
      try {
        const resolved = await client.resolveSlashCommand({ cwd: preCwd, rawInput: trimmed });
        if (resolved.status === "usage") {
          set((s) => ({
            actionError: null,
            commandFeedback: {
              kind: "usage",
              title: `/${resolved.commandName}`,
              body: resolved.message ?? resolved.usage ?? "",
            },
            drafts: { ...s.drafts, [draftKey]: "" },
          }));
          return;
        }
        if (resolved.status === "unknown") {
          set({
            actionError: null,
            commandFeedback: {
              kind: "unknown",
              title: `Perintah tidak dikenal: /${resolved.commandName}`,
              body: resolved.message ?? `Perintah "/${resolved.commandName}" tidak ditemukan.`,
              suggestions: resolved.suggestions,
            },
          });
          return;
        }
        if (resolved.status === "agent" && resolved.agentName) {
          set((s) => ({
            commandFeedback: null,
            drafts: { ...s.drafts, [draftKey]: "" },
          }));
          await get().spawnAgent(resolved.agentName, resolved.args);
          return;
        }
        if (resolved.status === "builtin") {
          set((s) => ({
            actionError: null,
            commandFeedback: null,
            drafts: { ...s.drafts, [draftKey]: "" },
          }));
          const cmd = resolved.commandName;
          const args = resolved.args.trim();
          if (cmd === "stop") {
            get().stopStreaming();
            return;
          }
          if (cmd === "clear") {
            get().openNewTab();
            return;
          }
          if (cmd === "compact") {
            await get().compactActiveSession();
            return;
          }
          if (cmd === "undo") {
            get().setInspectorTab("checkpoints");
            return;
          }
          if (cmd === "rewind") {
            if (args) {
              const [turnStr, modeRaw] = args.split(/\s+/);
              const turnIdx = Number.parseInt(turnStr ?? "", 10);
              const mode: RewindMode =
                modeRaw === "chat" || modeRaw === "code" || modeRaw === "both" ? modeRaw : "both";
              if (Number.isFinite(turnIdx) && turnIdx >= 0) {
                await get().rewindSession(turnIdx, mode);
                return;
              }
            }
            get().setInspectorTab("checkpoints");
            return;
          }
          if (cmd === "usage") {
            void get().refreshUsageSummary();
            get().openSettingsRail("usage");
            return;
          }
          if (cmd === "learn") {
            get().openSettingsRail("learn");
            return;
          }
          if (cmd === "memory") {
            if (args.toLowerCase().startsWith("add ")) {
              const content = args.slice(4).trim();
              if (content) {
                await get().saveMemory({
                  scope: "project",
                  title: content.slice(0, 48),
                  content,
                });
                set({
                  commandFeedback: {
                    kind: "info",
                    title: "Memori proyek disimpan",
                    body: content,
                  },
                });
                return;
              }
            }
            get().openSettingsRail("memory");
            return;
          }
          if (cmd === "model") {
            if (args) {
              get().setMessageModelOverride(args);
              get().setNewSessionOptions({ model: args });
              set({
                commandFeedback: {
                  kind: "info",
                  title: "Model aktif diperbarui",
                  body: `Pesan berikutnya akan memakai model: ${args}`,
                },
              });
              return;
            }
            get().openSettingsRail("router");
            return;
          }
          if (cmd === "init") {
            const fileName = args.toUpperCase() === "AGENTS.MD" ? "AGENTS.md" : "CLAUDE.md";
            await get().generateContextFile(fileName, false);
            return;
          }
          if (cmd === "agents") {
            await get().refreshAgents(preCwd);
            if (args) {
              const sp = args.search(/\s/);
              const targetAgent = (sp >= 0 ? args.slice(0, sp) : args).trim();
              const agentTask = sp >= 0 ? args.slice(sp + 1).trim() : "";
              if (agentTask) {
                await get().spawnAgent(targetAgent, agentTask);
                return;
              }
            }
            const list = get().agents;
            set({
              commandFeedback: {
                kind: "info",
                title: `Daftar Subagent (${list.length})`,
                body:
                  list
                    .map(
                      (a) =>
                        `• /agent:${a.name} [${a.source}, tools: ${a.tools.join(", ")}${a.model ? `, model: ${a.model}` : ""}] — ${a.description}`,
                    )
                    .join("\n") || "Belum ada definisi subagent.",
              },
            });
            return;
          }
          if (cmd === "skills") {
            if (args.toLowerCase().startsWith("find ")) {
              const q = args.slice(5).trim();
              get().openSettingsRail("skills");
              if (q) void get().discoverGitHubSkills(q);
              return;
            }
            await get().refreshCommandsAndSkills(preCwd);
            const skillsList = get().onDemandSkills;
            if (args) {
              const loaded = await get().loadSkillOnDemand(draftKey, args);
              if (loaded) return;
            }
            set({
              commandFeedback: {
                kind: "info",
                title: `Daftar Skills On-Demand (${skillsList.length})`,
                body:
                  skillsList.length > 0
                    ? skillsList
                        .map((sk) => `• /skill:${sk.name} (${sk.scope}) — ${sk.description}`)
                        .join("\n")
                    : "Belum ada skill lokal di .agent/skills/ atau ~/.claude/skills/.",
              },
            });
            return;
          }
          if (cmd === "worktree") {
            const current = Boolean(get().newSessionOptions.worktree);
            const argLower = args.toLowerCase();
            const nextVal =
              argLower === "on" || argLower === "true" || argLower === "1"
                ? true
                : argLower === "off" || argLower === "false" || argLower === "0"
                  ? false
                  : !current;
            get().setNewSessionOptions({ worktree: nextVal });
            set({
              commandFeedback: {
                kind: "info",
                title: nextVal ? "Worktree enabled" : "Worktree disabled",
                body: nextVal
                  ? "The next new session will run in an isolated git worktree without modifying your main branch."
                  : "Sessions will run directly in your active workspace folder.",
              },
            });
            return;
          }
          if (cmd === "plan") {
            get().setNewSessionOptions({ permissionMode: "plan" });
            if (sessionId && typeof client.setSessionPermissionMode === "function") {
              await client.setSessionPermissionMode(sessionId, "plan", args || undefined);
              set((s) => ({
                sessions: s.sessions.map((x) =>
                  x.sessionId === sessionId ? { ...x, permissionMode: "plan" as const } : x,
                ),
                lastRestoreNotice: "Sesi beralih ke Mode Plan (read-only).",
              }));
              return;
            }
            if (!args) {
              set({
                commandFeedback: {
                  kind: "info",
                  title: "Mode Plan Aktif",
                  body: "Sesi baru berikutnya akan berjalan dalam Mode Plan (read-only).",
                },
              });
              return;
            }
            outgoingText = args;
          } else if (cmd === "swarm") {
            await get().startSwarm(args);
            return;
          } else {
            return;
          }
        } else if (resolved.status === "prompt" || resolved.status === "skill") {
          set({ commandFeedback: null });
          outgoingText = resolved.prompt ?? trimmed;
          commandModelOverride = resolved.model;
          commandAllowedTools = resolved.allowedTools;
          if (resolved.status === "skill" && resolved.skillName) {
            commandExplicitSkill = resolved.skillName;
          }
        }
      } catch (err) {
        set({
          actionError: err instanceof Error ? err.message : "Gagal memproses slash command",
        });
        return;
      }
    } else if (trimmed.startsWith("/") && preCwd) {
      // Fallback bila client mock lama tanpa resolveSlashCommand
      if (trimmed === "/help") {
        set((s) => ({
          commandFeedback: {
            kind: "usage",
            title: "/help",
            body: DEFAULT_BUILTIN_COMMANDS.map((c) => `• ${c.trigger} — ${c.description}`).join("\n"),
          },
          drafts: { ...s.drafts, [draftKey]: "" },
        }));
        return;
      }
      if (trimmed === "/swarm") {
        set((s) => ({
          commandFeedback: {
            kind: "usage",
            title: "/swarm",
            body: "Penggunaan: /swarm <tujuan>\nContoh: /swarm Refactor modul auth dan tambahkan unit test",
          },
          drafts: { ...s.drafts, [draftKey]: "" },
        }));
        return;
      }
      if (trimmed === "/stop") {
        get().stopStreaming();
        return;
      }
      if (trimmed === "/clear") {
        get().openNewTab();
        return;
      }
      if (trimmed === "/worktree" || trimmed.startsWith("/worktree ")) {
        const argLower = trimmed.slice("/worktree".length).trim().toLowerCase();
        const current = Boolean(get().newSessionOptions.worktree);
        const nextVal =
          argLower === "on" || argLower === "true" || argLower === "1"
            ? true
            : argLower === "off" || argLower === "false" || argLower === "0"
              ? false
              : !current;
        get().setNewSessionOptions({ worktree: nextVal });
        set((s) => ({
          commandFeedback: {
            kind: "info",
            title: nextVal ? "Worktree enabled" : "Worktree disabled",
            body: nextVal
              ? "The next new session will run in an isolated git worktree without modifying your main branch."
              : "Sessions will run directly in your active workspace folder.",
          },
          drafts: { ...s.drafts, [draftKey]: "" },
        }));
        return;
      }
    }

    if (get().composerSwarmMode && !trimmed.startsWith("/")) {
      set((s) => ({ drafts: { ...s.drafts, [draftKey]: "" } }));
      await get().startSwarm(trimmed);
      return;
    }

    // Jika belum ada sesi aktif (mis. dari layar Welcome), buat sesi baru dulu!
    if (!sessionId || !state.sessions.some((x) => x.sessionId === sessionId)) {
      const createdId = await get().newSession();
      if (!createdId) return;
      sessionId = createdId;
      state = get();
    }

    const activeSess = state.sessions.find((x) => x.sessionId === sessionId);

    // Gabungkan referensi @ ter-resolve (dengan batas jelas) ke payload yang dikirim ke backend
    if (refs.length > 0) {
      const refBlocks = refs.map((r) => r.content).join("\n\n");
      outgoingText = outgoingText ? `${refBlocks}\n\n${outgoingText}` : refBlocks;
    }

    const displayAttachments = [
      ...attachments,
      ...refs.map((r) => `@${r.label}`),
    ];
    const displayText = trimmed || (images.length > 0 ? `[${images.length} gambar dilampirkan]` : `[${refs.length} referensi dilampirkan]`);
    const shouldAutoTitle = !activeSess?.title || activeSess.title === "New session";
    // Judul = ringkasan singkat dari chat (bukan kalimat pertama mentah).
    const autoTitle = summarizeSessionTitle(displayText);

    set((s) => ({
      actionError: null,
      commandFeedback: null,
      timelines: {
        ...s.timelines,
        [sessionId]: [
          ...(s.timelines[sessionId] ?? []),
          {
            kind: "user",
            id: uid("u"),
            text: displayText,
            attachments: displayAttachments.length ? displayAttachments : undefined,
            images: images.length ? images : undefined,
          },
        ],
      },
      sessions: s.sessions.map((x) =>
        x.sessionId === sessionId
          ? {
              ...x,
              status: "running" as const,
              updatedLabel: "now",
              ...(shouldAutoTitle ? { title: autoTitle } : {}),
            }
          : x,
      ),
      drafts: { ...s.drafts, [draftKey]: "", [sessionId]: "" },
      attachments: { ...s.attachments, [draftKey]: [], [sessionId]: [] },
      imageAttachments: { ...s.imageAttachments, [draftKey]: [], [sessionId]: [] },
      resolvedReferences: { ...s.resolvedReferences, [draftKey]: [], [sessionId]: [] },
    }));
    ensureSubscribed(sessionId);
    const modelOverride = commandModelOverride ?? get().messageModelOverride;
    // Persist judul ringkas ke BE SEBELUM pesan dikirim: BE mengisi judul dari
    // prompt pertama hanya bila judul masih kosong/"New session", jadi rename
    // lebih dulu mencegah judul BE menimpa ringkasan FE saat daftar dimuat ulang.
    if (shouldAutoTitle && typeof client.renameSession === "function") {
      try {
        await client.renameSession({ sessionId, title: autoTitle });
      } catch {
        // abaikan: judul lokal tetap tampil; BE akan memakai judul bawaannya
      }
    }
    try {
      await client.sendMessage({
        sessionId,
        text: outgoingText,
        attachments,
        ...(modelOverride !== undefined ? { model: modelOverride } : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(commandAllowedTools !== undefined && commandAllowedTools.length > 0
          ? { allowedTools: commandAllowedTools }
          : {}),
        ...(commandExplicitSkill !== undefined ? { explicitSkill: commandExplicitSkill } : {}),
      });
      if (resolveBackendMode() !== "mock") {
        void get().refreshCheckpoints(sessionId);
        void get().refreshSessionContext(sessionId);
        void get().refreshSessionSkillState(sessionId);
        if (get().inspectorTab === "logs") void get().refreshTransparentLogs(sessionId);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal mengirim pesan ke backend";
      set((s) => ({
        actionError: message,
        sessions: s.sessions.map((x) =>
          x.sessionId === sessionId ? { ...x, status: "error" as const } : x,
        ),
        timelines: {
          ...s.timelines,
          [sessionId]: [
            ...(s.timelines[sessionId] ?? []),
            { kind: "error", id: uid("e"), message },
          ],
        },
      }));
    }
  },

  stopStreaming() {
    const sessionId = get().activeSessionId;
    if (!sessionId) return;
    set((s) => ({
      sessions: s.sessions.map((x) => (x.sessionId === sessionId ? { ...x, status: "idle" as const } : x)),
      timelines: {
        ...s.timelines,
        [sessionId]: (s.timelines[sessionId] ?? []).map((item) => {
          if (item.kind === "text" && item.streaming) return { ...item, streaming: false };
          if (item.kind === "thinking" && !item.done) return { ...item, done: true };
          if (item.kind === "tool" && item.status === "running") {
            return { ...item, status: "cancelled" as const, result: "Dibatalkan" };
          }
          return item;
        }),
      },
    }));
    void client
      .stopSession({ sessionId })
      .then((res) => {
        if (resolveBackendMode() !== "mock") {
          void get().refreshCheckpoints(sessionId);
          if (get().inspectorTab === "logs") void get().refreshTransparentLogs(sessionId);
          if (res.checkpointId || typeof res.elapsedMs === "number") {
            const msPart = typeof res.elapsedMs === "number" ? ` (${res.elapsedMs}ms)` : "";
            const cpPart = res.checkpointId ? " — checkpoint konsistensi tersimpan" : "";
            set({ lastRestoreNotice: `Proses dihentikan${msPart}${cpPart}.` });
          }
        }
      })
      .catch(() => undefined);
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

  clearActionError() {
    set({ actionError: null });
  },

  setTheme(theme) {
    set({ theme });
  },

  setLocale(locale) {
    set({ locale });
    try {
      localStorage.setItem("claude-gui-locale", locale);
    } catch {
      // abaikan
    }
    if (resolveBackendMode() !== "mock") {
      void get().refreshWelcomeGreeting();
    }
  },

  setComposerSwarmMode(enabled) {
    set({ composerSwarmMode: enabled });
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
    set((s) => ({
      inspectorOpen: open,
      sideChatOpen: open && s.inspectorTab === "chat",
    }));
    if (open && resolveBackendMode() !== "mock") {
      const tab = get().inspectorTab;
      const projectCwd = activeProjectCwdOf(get());
      if (tab === "home") {
        // Hanya muat panel kanan bila sesi aktif punya proyek nyata.
        if (projectCwd) {
          void get().refreshFileTree(projectCwd);
          void get().refreshGitStatus(projectCwd);
          void get().refreshClaudeConfig(projectCwd);
        }
        void get().refreshTransparentLogs();
      } else if (tab === "diff" && projectCwd) void get().refreshGitStatus(projectCwd);
      else if (tab === "files") {
        if (projectCwd) void get().refreshFileTree(projectCwd);
      } else if (tab === "checkpoints") void get().refreshCheckpoints();
      else if (tab === "logs") void get().refreshTransparentLogs();
      else if (tab === "compact") void get().refreshSessionContext();
    }
  },
  setInspectorTab(tab) {
    set({ inspectorTab: tab, inspectorOpen: true, sideChatOpen: tab === "chat" });
    if (resolveBackendMode() !== "mock") {
      const projectCwd = activeProjectCwdOf(get());
      if (tab === "diff" && projectCwd) void get().refreshGitStatus(projectCwd);
      else if (tab === "files") {
        if (projectCwd) void get().refreshFileTree(projectCwd);
      } else if (tab === "checkpoints") void get().refreshCheckpoints();
      else if (tab === "logs") void get().refreshTransparentLogs();
      else if (tab === "compact") void get().refreshSessionContext();
    }
  },
  setSettingsOpen(open) {
    set({ settingsOpen: open });
    if (open && resolveBackendMode() !== "mock") {
      void get().refreshClaudeConfig();
      void get().refreshProjectSafetyPolicy();
      void get().refreshUsageSummary();
      void get().refreshRoutingState();
      void get().refreshVerifyConfig();
      void get().refreshContextFiles();
      void get().refreshMemories();
      void get().refreshHooks();
      void get().refreshAutoLearn();
      void get().refreshSkillDiscovery();
    }
  },
  setSideChatOpen(open) {
    if (open) {
      set({ inspectorTab: "chat", inspectorOpen: true, sideChatOpen: true });
    } else {
      set((s) => ({
        sideChatOpen: false,
        inspectorOpen: s.inspectorTab === "chat" ? false : s.inspectorOpen,
      }));
    }
  },
  setCommandPaletteOpen(open) {
    set({ commandPaletteOpen: open });
  },
}));

/* ------------------------------------------------------------------ */
/* Penerapan UiEvent dari transport ke timeline                        */
/* ------------------------------------------------------------------ */

function finalizeStreaming(items: TimelineItem[]): TimelineItem[] {
  const now = Date.now();
  return items.map((item) => {
    if (item.kind === "text" && item.streaming) {
      return { ...item, streaming: false };
    }
    if (item.kind === "thinking" && !item.done) {
      const elapsed =
        item.durationMs && item.durationMs > 0
          ? item.durationMs
          : item.startedAt
            ? Math.max(100, now - item.startedAt)
            : undefined;
      return {
        ...item,
        done: true,
        ...(elapsed !== undefined ? { durationMs: elapsed } : {}),
      };
    }
    return item;
  });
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
      case "model_used": {
        sessions = state.sessions.map((s) =>
          s.sessionId === event.sessionId ? { ...s, model: event.model } : s,
        );
        break;
      }
      case "thinking_delta": {
        const id = `th-${event.segmentId}`;
        const idx = items.findIndex((i) => i.id === id);
        if (idx >= 0) {
          const cur = items[idx];
          if (cur.kind === "thinking") {
            items[idx] = {
              ...cur,
              text: cur.text + event.text,
              startedAt: cur.startedAt ?? Date.now(),
            };
          }
        } else {
          items.push({ kind: "thinking", id, text: event.text, startedAt: Date.now() });
        }
        break;
      }
      case "thinking_done": {
        const now = Date.now();
        items = items.map((i) => {
          if (i.id !== `th-${event.segmentId}` || i.kind !== "thinking") return i;
          const realMs =
            event.durationMs && event.durationMs > 0
              ? event.durationMs
              : i.durationMs && i.durationMs > 0
                ? i.durationMs
                : i.startedAt
                  ? Math.max(100, now - i.startedAt)
                  : undefined;
          return {
            ...i,
            done: true,
            ...(realMs !== undefined ? { durationMs: realMs } : {}),
          };
        });
        break;
      }
      case "text_delta": {
        const id = `tx-${event.segmentId}`;
        items = finalizeStreaming(
          items.map((i) => (i.id === id ? i : i)),
        ).map((i) => (i.kind === "text" && i.streaming && i.id !== id ? { ...i, streaming: false } : i));
        const idx = items.findIndex((i) => i.id === id);
        const sessModel =
          event.model ?? state.sessions.find((s) => s.sessionId === event.sessionId)?.model;
        if (idx >= 0) {
          const cur = items[idx];
          if (cur.kind === "text") {
            items[idx] = {
              ...cur,
              text: cur.text + event.text,
              streaming: true,
              ...(sessModel ? { model: cur.model ?? sessModel } : {}),
            };
          }
        } else {
          items.push({
            kind: "text",
            id,
            text: event.text,
            streaming: true,
            ...(sessModel ? { model: sessModel } : {}),
          });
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

  // Side effects non-blocking: Notifikasi Desktop, Live Preview Auto-Reload, & Refresh Logs
  const stateNow = useStore.getState();
  const sessTitle =
    stateNow.sessions.find((s) => s.sessionId === event.sessionId)?.title ?? "Colony";

  if (event.type === "tool_result" && !event.isError) {
    const edited = (stateNow.timelines[event.sessionId] ?? []).some(
      (i) =>
        i.kind === "tool" &&
        i.toolUseId === event.toolUseId &&
        (i.name === "Edit" || i.name === "Write" || i.name === "MultiEdit"),
    );
    if (edited && stateNow.previewAutoReload) {
      stateNow.triggerPreviewReload();
    }
    if (edited && resolveBackendMode() !== "mock") {
      // Dokumen .md/.mdx hasil edit agent langsung masuk daftar Artifact.
      void stateNow.refreshSessionArtifacts(event.sessionId);
    }
  } else if (event.type === "permission_requested") {
    fireCompletionNotification({
      kind: "attention",
      title: `Butuh Persetujuan — ${sessTitle}`,
      body: `Tool "${event.payload.toolName}" menunggu konfirmasi Anda.`,
      settings: stateNow.notificationSettings,
    });
  } else if (event.type === "result") {
    if (stateNow.previewAutoReload) {
      stateNow.triggerPreviewReload();
    }
    if (resolveBackendMode() !== "mock" && stateNow.inspectorTab === "logs" && stateNow.activeSessionId === event.sessionId) {
      void stateNow.refreshTransparentLogs(event.sessionId);
    }
    if (resolveBackendMode() !== "mock" && stateNow.activeSessionId === event.sessionId) {
      void stateNow.refreshSessionArtifacts(event.sessionId);
    }
    const isBackgroundTab = stateNow.activeSessionId !== event.sessionId;
    const isUnfocused = typeof document !== "undefined" && document.hasFocus?.() === false;
    if (event.durationMs >= 2000 || isBackgroundTab || isUnfocused) {
      fireCompletionNotification({
        kind: event.isError ? "attention" : "done",
        title: event.isError ? `Tugas Gagal — ${sessTitle}` : `Tugas Selesai — ${sessTitle}`,
        body: event.isError
          ? "Terjadi kendala saat menjalankan turn. Periksa timeline."
          : `Selesai dalam ${(event.durationMs / 1000).toFixed(1)} detik.`,
        settings: stateNow.notificationSettings,
      });
    }
  }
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
const subscribedSessions = new Map<string, () => void>();
/** Unsubscribe koneksi SSE multiplex global (mode HTTP); null = belum dibuka. */
let globalEventsUnsub: (() => void) | null = null;
const thinkingSegmentByBlock = new Map<string, string>();
const thinkingStartedAtBySegment = new Map<string, number>();
const lastThinkingSegmentBySession = new Map<string, string>();
const turnCounterBySession = new Map<string, number>();
const streamedMsgIds = new Set<string>();
const streamedTextInTurn = new Set<string>();

function mapSessionStatus(raw: string): UiSession["status"] {
  switch (raw) {
    case "running":
    case "requesting":
    case "compacting":
      return "running";
    case "waiting_approval":
    case "idle":
    case "stopped":
    case "error":
      return raw;
    default:
      return "idle";
  }
}

function segmentPrefix(sessionId: string, apiMessageId?: string): string {
  if (apiMessageId) return apiMessageId;
  const turn = turnCounterBySession.get(sessionId) ?? 0;
  return `t${String(turn)}`;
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
        if (event.tool_name === "loop-detector" && resolveBackendMode() !== "mock") {
          void useStore.getState().refreshSessionContext(sessionId);
        }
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
      const apiMsgId = typeof (event as { api_message_id?: unknown }).api_message_id === "string"
        ? (event as { api_message_id?: string }).api_message_id
        : undefined;
      const prefix = segmentPrefix(sessionId, apiMsgId);
      if (raw.type === "message_start") {
        const model = raw.message?.model;
        if (typeof model === "string" && model.trim() !== "") {
          return [{ type: "model_used", sessionId, model }];
        }
        return [];
      }
      if (raw.type === "content_block_start") {
        if (raw.content_block.type === "thinking") {
          const segmentId = `${prefix}-idx-${raw.index}`;
          thinkingSegmentByBlock.set(`${sessionId}:${raw.index}`, segmentId);
          thinkingStartedAtBySegment.set(segmentId, Date.now());
          lastThinkingSegmentBySession.set(sessionId, segmentId);
          return [{ type: "thinking_delta", sessionId, segmentId, text: "" }];
        }
        return [];
      }
      if (raw.type === "content_block_stop") {
        const blockKey = `${sessionId}:${raw.index}`;
        const segId = thinkingSegmentByBlock.get(blockKey);
        if (segId) {
          thinkingSegmentByBlock.delete(blockKey);
          const startedAt = thinkingStartedAtBySegment.get(segId);
          thinkingStartedAtBySegment.delete(segId);
          const durationMs = startedAt ? Math.max(100, Date.now() - startedAt) : 0;
          return [{ type: "thinking_done", sessionId, segmentId: segId, durationMs }];
        }
        return [];
      }
      if (raw.type === "content_block_delta") {
        const segmentId = `${prefix}-idx-${raw.index}`;
        if (raw.delta.type === "text_delta") {
          if (apiMsgId) streamedMsgIds.add(apiMsgId);
          streamedTextInTurn.add(sessionId);
          return [{ type: "text_delta", sessionId, segmentId, text: raw.delta.text }];
        }
        if (raw.delta.type === "thinking_delta") {
          if (!thinkingStartedAtBySegment.has(segmentId)) {
            thinkingStartedAtBySegment.set(segmentId, Date.now());
          }
          lastThinkingSegmentBySession.set(sessionId, segmentId);
          return [{ type: "thinking_delta", sessionId, segmentId, text: raw.delta.thinking }];
        }
        return [];
      }
      return [];
    }
    case "assistant": {
      const out: UiEvent[] = [];
      const assistantModel =
        typeof event.message.model === "string" && event.message.model.trim() !== ""
          ? event.message.model
          : undefined;
      if (assistantModel) {
        out.push({ type: "model_used", sessionId, model: assistantModel });
      }
      const thinkingSegment = lastThinkingSegmentBySession.get(sessionId);
      if (thinkingSegment) {
        const startedAt = thinkingStartedAtBySegment.get(thinkingSegment);
        const reportedMs =
          event.thinking_duration_ms !== undefined && event.thinking_duration_ms > 0
            ? event.thinking_duration_ms
            : undefined;
        const computedMs =
          reportedMs ?? (startedAt !== undefined ? Math.max(100, Date.now() - startedAt) : undefined);
        if (computedMs !== undefined) {
          thinkingStartedAtBySegment.delete(thinkingSegment);
          lastThinkingSegmentBySession.delete(sessionId);
          out.push({
            type: "thinking_done",
            sessionId,
            segmentId: thinkingSegment,
            durationMs: computedMs,
          });
        }
      }
      const msgId = typeof event.message.id === "string" ? event.message.id : undefined;
      const alreadyStreamed =
        streamedTextInTurn.has(sessionId) || (msgId !== undefined && streamedMsgIds.has(msgId));
      streamedTextInTurn.delete(sessionId);
      let blockIdx = 0;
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
        } else if (block.type === "text" && !alreadyStreamed && block.text.trim() !== "") {
          out.push({
            type: "text_delta",
            sessionId,
            segmentId: `${segmentPrefix(sessionId, msgId)}-fallback-${String(blockIdx)}`,
            text: block.text,
          });
        }
        blockIdx += 1;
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
      streamedTextInTurn.delete(sessionId);
      turnCounterBySession.set(sessionId, (turnCounterBySession.get(sessionId) ?? 0) + 1);
      if (resolveBackendMode() !== "mock") {
        void useStore.getState().refreshGitStatus();
        void useStore.getState().refreshCheckpoints(sessionId);
        void useStore.getState().refreshSessionContext(sessionId);
        void useStore.getState().refreshSessionArtifacts(sessionId);
        void useStore.getState().refreshUsageSummary();
        void useStore.getState().refreshAutoLearn();
      }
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

/**
 * Buka (sekali saja) koneksi SSE multiplex global untuk semua sesi.
 * Idempoten: panggilan berikutnya no-op selama koneksi masih terdaftar.
 */
function ensureGlobalSubscribed(): void {
  if (typeof client.subscribeAllEvents !== "function") return;
  if (globalEventsUnsub !== null) return;
  globalEventsUnsub = client.subscribeAllEvents(handleEnvelope);
}

function ensureSubscribed(sessionId: string): void {
  // Client dengan subscribeAllEvents (mode HTTP) hanya memakai 1 koneksi
  // global; langganan per sesi hanya untuk client mock/legacy.
  if (typeof client.subscribeAllEvents === "function") {
    ensureGlobalSubscribed();
    return;
  }
  if (subscribedSessions.has(sessionId)) return;
  const unsub = client.subscribeEvents(sessionId, handleEnvelope, {
    afterSeq: lastSeqBySession.get(sessionId) ?? 0,
  });
  subscribedSessions.set(sessionId, unsub);
}

function unsubscribeSession(sessionId: string): void {
  const unsub = subscribedSessions.get(sessionId);
  if (unsub) {
    try {
      unsub();
    } catch {
      // abaikan
    }
    subscribedSessions.delete(sessionId);
  }
  lastSeqBySession.delete(sessionId);
  turnCounterBySession.delete(sessionId);
}

// Mode mock: subscribe sesi seed (tanpa jaringan). Mode http: sesi seed
// tidak ada di server nyata — jangan langganan agar tidak memicu 404;
// sesi server di-subscribe initializeFromBackend/newSession/sendMessage.
if (!(client instanceof HttpBackendClient)) {
  for (const session of useStore.getState().sessions) {
    ensureSubscribed(session.sessionId);
  }
}
