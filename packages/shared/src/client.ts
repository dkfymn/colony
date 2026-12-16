import { z } from "zod";
import { cliEventSchema, type CliEvent } from "./events.js";
import type {
  ListSessionArtifactsResult,
  SessionArtifactContentResult,
} from "./artifacts.js";
import type {
  ListModelsResult,
  RouterStatus,
  UpdateRouterAliasesInput,
  UpdateRouterAliasesResult,
  WelcomeGreetingResult,
} from "./router.js";
import type {
  ClaudeConfigSummary,
  FileContentResult,
  FileTreeResult,
  GitDiffResult,
  GitStatusResult,
  ListWorkspacesResult,
  TerminalCreateResult,
  TerminalEvent,
  UserProfile,
  WorkspaceFolder,
} from "./workspace.js";
import type {
  ListCheckpointsResult,
  ProjectSafetyPolicy,
  RestoreCheckpointResult,
  RewindSessionInput,
  RewindSessionResult,
  SaveProjectRuleInput,
} from "./safety.js";
import type {
  CompactSessionResult,
  RoutingConfig,
  RoutingState,
  SessionContextState,
  UsageLimits,
  UsageSummary,
} from "./efficiency.js";
import type {
  ContextFileEntry,
  ListHooksResult,
  ListMemoriesResult,
  MemoryEntry,
  MemoryScope,
  ProjectContextFilesResult,
  ProjectVerifyConfig,
  RunSubagentInput,
  RunSubagentResult,
  SaveMemoryInput,
  SaveUserHookInput,
  VerifyRunResult,
} from "./quality.js";
import {
  imageAttachmentSchema,
  type ExpandCommandInput,
  type ExpandCommandResult,
  type GitHunkActionInput,
  type GitHunkActionResult,
  type ListCommandsAndSkillsResult,
  type ListTransparentLogsResult,
  type LoadSkillInput,
  type LoadSkillResult,
  type ResolveReferenceInput,
  type ResolveReferenceResult,
} from "./productivity.js";
import type {
  ApproveSwarmInput,
  ListSwarmsResult,
  StartSwarmInput,
  SwarmRunState,
  SwarmWorkerActionInput,
} from "./swarm.js";
import type {
  AutoLearnState,
  ReviewLearningInput,
  ReviewSkillPatchInput,
  TriggerReflectionInput,
  UpdateLearningSettingsInput,
} from "./learning.js";
import type {
  ActivateQuarantinedSkillInput,
  DiscoverGitHubSkillsInput,
  DiscoverGitHubSkillsResult,
  InstalledExternalSkill,
  QuarantineSkillInput,
  QuarantinedSkillRecord,
  SkillDiscoveryState,
  UpdateSkillDiscoverySettingsInput,
} from "./skill-discovery.js";
import type {
  ActiveSkillSelection,
  ListAgentsResult,
  ListUnifiedCommandsResult,
  ResolveSlashCommandInput,
  ResolveSlashCommandResult,
  SelectSkillsInput,
  SessionSkillState,
  SkillIndexResult,
  SkillOverrideInput,
  SpawnAgentInput,
  SpawnAgentResult,
} from "./intelligence.js";
import { jsonObjectSchema } from "./json.js";
import {
  permissionDecisionSchema,
  permissionRequestPayloadSchema,
  permissionRequestedEventSchema,
  permissionResolvedEventSchema,
  type PermissionRequestedEvent,
  type PermissionResolvedEvent,
} from "./permission.js";

/**
 * Batas frontend <-> backend (BackendClient). Seluruh bentuk di sini adalah
 * JSON polos agar implementasi dapat diganti transport mana pun tanpa
 * mengubah komponen UI. File ini sengaja tidak bergantung pada transport
 * atau stack backend apa pun.
 */

/** Mode izin sesi. Nilai mengikuti permissionMode CLI ("manual" di UI = default CLI). */
export type SessionPermissionMode =
  | "manual"
  | "acceptEdits"
  | "plan"
  | "auto"
  | "dontAsk"
  | "bypassPermissions"
  | "default";

export const sessionPermissionModeSchema = z.enum([
  "manual",
  "acceptEdits",
  "plan",
  "auto",
  "dontAsk",
  "bypassPermissions",
  "default",
]);

/** Tingkat effort reasoning per sesi/turn. */
export type SessionEffort = "low" | "medium" | "high" | "xhigh" | "max";

export const sessionEffortSchema = z.enum([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export const startSessionInputSchema = z.object({
  cwd: z.string(),
  model: z.string().optional(),
  effort: sessionEffortSchema.optional(),
  permissionMode: sessionPermissionModeSchema.optional(),
  resumeSessionId: z.string().optional(),
  forkSession: z.boolean().optional(),
  worktree: z.string().optional(),
  name: z.string().optional(),
  systemPrompt: z.string().optional(),
});
export type StartSessionInput = z.infer<typeof startSessionInputSchema>;

export const startSessionResultSchema = z.object({
  sessionId: z.string(),
  cwd: z.string(),
});
export type StartSessionResult = z.infer<typeof startSessionResultSchema>;

export const sendMessageInputSchema = z.object({
  sessionId: z.string(),
  text: z.string(),
  attachments: z.array(z.string()).optional(),
  /** Override model khusus untuk pesan ini (opsional). */
  model: z.string().optional(),
  /** Lampiran gambar (screenshot/paste/drag) dalam base64. */
  images: z.array(imageAttachmentSchema).optional(),
  /** Pembatasan tool opsional khusus untuk turn ini (mis. dari custom slash command). */
  allowedTools: z.array(z.string()).optional(),
  /** Invokasi skill eksplisit (/skill:<nama>) yang selalu mengalahkan auto-selection. */
  explicitSkill: z.string().optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageInputSchema>;

export const sendMessageResultSchema = z.object({
  accepted: z.boolean(),
  queued: z.boolean().optional(),
});
export type SendMessageResult = z.infer<typeof sendMessageResultSchema>;

export const respondPermissionInputSchema = z.object({
  sessionId: z.string(),
  toolUseID: z.string(),
  decision: permissionDecisionSchema,
});
export type RespondPermissionInput = z.infer<typeof respondPermissionInputSchema>;

export const stopSessionInputSchema = z.object({
  sessionId: z.string(),
});
export type StopSessionInput = z.infer<typeof stopSessionInputSchema>;

/** Status hidup sebuah sesi aktif di backend. */
export type SessionStatus =
  | "idle"
  | "running"
  | "waiting_approval"
  | "stopped"
  | "error";

export const sessionStatusSchema = z.enum([
  "idle",
  "running",
  "waiting_approval",
  "stopped",
  "error",
]);

export const sessionSummarySchema = z.object({
  sessionId: z.string(),
  cwd: z.string(),
  title: z.string().optional(),
  model: z.string().optional(),
  permissionMode: sessionPermissionModeSchema.optional(),
  status: sessionStatusSchema,
  lastActivityAt: z.string().optional(),
  gitBranch: z.string().optional(),
  pendingPermission: permissionRequestPayloadSchema.optional(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

export const listSessionsResultSchema = z.object({
  sessions: z.array(sessionSummarySchema),
});
export type ListSessionsResult = z.infer<typeof listSessionsResultSchema>;

/**
 * Satu entri riwayat sesi (transkrip JSONL yang dipindai backend).
 *
 * Mapping kind dikunci dari spike JSONL nyata Fase 0b (8 file
 * `~/.claude/projects/<encoded-cwd>/*.jsonl`, 292 baris; lihat
 * spike/SPIKE-JSONL.md):
 *  - "user"      : type "user" dengan message.role === "user" (tool results
 *                 ikut di sini: type "user" + toolUseResult + blok tool_result)
 *  - "assistant" : type "assistant" dengan message.role === "assistant"
 *  - "system"    : type "system" (punya subtype, TANPA message)
 *  - "summary"   : type "ai-title" (field aiTitle) — di sampel nyata tidak
 *                 ada type "summary"; ai-title adalah wujudnya
 *  - "other"     : sisanya (attachment, api-request*, atis-latch,
 *                 last-prompt, queue-operation, tools-used, cost-state)
 *
 * `message` selalu objek JSON: untuk user/assistant berisi field message
 * mentah dari baris; untuk kind lain {} (informasi lengkap tetap di `raw`).
 * `raw` adalah baris JSONL apa adanya. `timestamp`/`uuid` diambil dari field
 * baris bila ada; baris tanpa keduanya tetap valid dengan field opsional
 * absen. Urutan riwayat = urutan baris file.
 * Pemetaan baris mentah menjadi entri: parseSessionHistoryLine(s) di parser.ts.
 */
export const sessionHistoryEntrySchema = z.object({
  kind: z.enum(["user", "assistant", "system", "summary", "other"]),
  timestamp: z.string().optional(),
  uuid: z.string().optional(),
  message: jsonObjectSchema,
  raw: jsonObjectSchema,
});
export type SessionHistoryEntry = z.infer<typeof sessionHistoryEntrySchema>;

export const getSessionHistoryInputSchema = z.object({
  sessionId: z.string(),
});
export type GetSessionHistoryInput = z.infer<
  typeof getSessionHistoryInputSchema
>;

export const getSessionHistoryResultSchema = z.object({
  sessionId: z.string(),
  entries: z.array(sessionHistoryEntrySchema),
});
export type GetSessionHistoryResult = z.infer<
  typeof getSessionHistoryResultSchema
>;

/**
 * Isi envelope event sesi: event NDJSON CLI (CliEvent, termasuk fallback
 * unknown), kartu izin live (PermissionRequestedEvent dari callback
 * canUseTool SDK), dan penutup terminalnya (PermissionResolvedEvent).
 * Ketiganya berbagi seq yang sama agar tidak ada kanal terpisah dan
 * replay/afterSeq mencakup semuanya.
 *
 * Alur izin di FE: permission_requested membuka kartu; permission_resolved
 * menandainya selesai secara KANONIS — dipakai FE untuk menutup kartu bukan
 * hanya dari respons lokal respondPermission, tetapi juga bila kartu itu
 * dijawab dari sesi/perangkat lain yang berlangganan sesi yang sama.
 *
 * CATATAN KOMPATIBILITAS (breaking untuk consumer union): menambah
 * PermissionResolvedEvent memperluas SessionEventPayload, sehingga switch
 * eksaustif atas payload yang ditulis sebelum perubahan ini (mis. FE yang
 * menangani permission_requested dengan resolved-locally) gagal compile
 * sampai cabang permission_resolved ditambahkan. Itulah perilaku yang
 * diinginkan: tidak ada resolusi izin yang boleh diam-diam terlewat.
 */
export type SessionEventPayload =
  | CliEvent
  | PermissionRequestedEvent
  | PermissionResolvedEvent;

/**
 * Envelope satu event yang dikirim ke frontend.
 * `seq` adalah nomor urut monoton naik PER SESI (mulai dari 1) yang
 * ditetapkan backend. Frontend menyimpan seq terakhir dan mengirimnya
 * sebagai `afterSeq` saat reconnect; server me-replay event yang hilang
 * dan frontend membuang seq yang sudah dilihat (dedupe).
 */
export interface SessionEventEnvelope {
  sessionId: string;
  seq: number;
  event: SessionEventPayload;
}

export const sessionEventEnvelopeSchema = z.object({
  sessionId: z.string(),
  seq: z.number().int().nonnegative(),
  event: z.union([
    permissionRequestedEventSchema,
    permissionResolvedEventSchema,
    cliEventSchema,
  ]),
});
export type SessionEventEnvelopeInput = z.infer<
  typeof sessionEventEnvelopeSchema
>;

export interface SubscribeEventsOptions {
  /** Replay event dengan seq > afterSeq sebelum mengirim event live. */
  afterSeq?: number;
}

export type SessionEventHandler = (envelope: SessionEventEnvelope) => void;

/** Batalkan langganan event. */
export type Unsubscribe = () => void;

/**
 * Kontrak pemanggilan backend dari frontend.
 * Setiap method hanya memakai tipe JSON bersama di paket ini.
 */
export interface BackendClient {
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  sendMessage(input: SendMessageInput): Promise<SendMessageResult>;
  respondPermission(
    input: RespondPermissionInput,
  ): Promise<{ accepted: boolean }>;
  stopSession(
    input: StopSessionInput,
  ): Promise<{ stopped: boolean; checkpointId?: string; elapsedMs?: number }>;
  listSessions(): Promise<ListSessionsResult>;
  getSessionHistory?(
    input: GetSessionHistoryInput,
  ): Promise<GetSessionHistoryResult>;
  subscribeEvents(
    sessionId: string,
    handler: SessionEventHandler,
    options?: SubscribeEventsOptions,
  ): Unsubscribe;
  /**
   * Langganan event multiplexed untuk seluruh sesi (eksisting maupun baru)
   * lewat satu koneksi SSE tunggal (`GET /v1/events`). Menghindari kejenuhan
   * batas 6 koneksi HTTP/1.1 per origin di browser saat banyak sesi tersimpan.
   */
  subscribeAllEvents?(handler: SessionEventHandler): Unsubscribe;
  /** Status koneksi 9Router (online/latency/alias). Token tidak pernah ikut. */
  getRouterStatus(): Promise<RouterStatus>;
  /** Greeting dinamis langsung dari 9Router tiap buka app (tanpa fallback teks acak). */
  getWelcomeGreeting?(locale?: "en" | "id"): Promise<WelcomeGreetingResult>;
  /** Daftar model router; `refresh:true` memaksa fetch ulang melewati cache 30s server. */
  listModels(refresh?: boolean): Promise<ListModelsResult>;
  /** Perbarui sebagian alias model di settings.json; hanya field yang diberikan berubah. */
  updateRouterAliases(input: UpdateRouterAliasesInput): Promise<UpdateRouterAliasesResult>;
  /** Hapus sesi dari daftar aktif (menghentikan proses SDK jika masih berjalan). */
  deleteSession?(input: { sessionId: string }): Promise<{ deleted: boolean }>;
  /** Ubah judul tampilan sesi. */
  renameSession?(input: { sessionId: string; title: string }): Promise<{ sessionId: string; title: string }>;
  /** Daftar direktori proyek nyata dalam allowed roots. */
  listWorkspaces?(): Promise<ListWorkspacesResult>;
  /** Tambahkan direktori yang dipilih user via Open Folder ke allowed roots. */
  allowWorkspace?(path: string): Promise<WorkspaceFolder>;
  /** Status Git nyata untuk workspace (branch + daftar file berubah). */
  getGitStatus?(cwd: string): Promise<GitStatusResult>;
  /** Unified diff nyata untuk satu file (termasuk untracked). */
  getGitDiff?(cwd: string, path: string): Promise<GitDiffResult>;
  stageGitFile?(cwd: string, path?: string): Promise<{ ok: boolean }>;
  unstageGitFile?(cwd: string, path?: string): Promise<{ ok: boolean }>;
  revertGitFile?(cwd: string, path?: string): Promise<{ ok: boolean }>;
  initGitRepo?(cwd: string): Promise<{ ok: boolean }>;
  /** Tree file proyek nyata (menghormati direktori build/ignore umum). */
  listWorkspaceFiles?(cwd: string, showHidden?: boolean): Promise<FileTreeResult>;
  /** Isi file proyek read-only (dibatasi ukuran & allowed roots). */
  readWorkspaceFile?(cwd: string, path: string): Promise<FileContentResult>;
  /** Konfigurasi Claude lokal (permissions, MCP, skills, CLAUDE.md — tanpa secret). */
  getClaudeConfig?(cwd?: string): Promise<ClaudeConfigSummary>;
  /** Profil user OS lokal (username untuk chip footer sidebar). */
  getUserProfile?(): Promise<UserProfile>;
  /** Terminal PTY interaktif lokal di cwd proyek. */
  createTerminal?(input: { cwd: string; cols?: number; rows?: number }): Promise<TerminalCreateResult>;
  subscribeTerminal?(terminalId: string, onEvent: (ev: TerminalEvent) => void): Unsubscribe;
  sendTerminalInput?(terminalId: string, data: string): Promise<{ ok: boolean }>;
  resizeTerminal?(terminalId: string, cols: number, rows: number): Promise<{ ok: boolean }>;
  closeTerminal?(terminalId: string): Promise<{ closed: boolean }>;
  /** P0 (F01/F02): Checkpoints & Rewind (chat / code / both). */
  listCheckpoints?(sessionId: string): Promise<ListCheckpointsResult>;
  restoreCheckpoint?(sessionId: string, checkpointId: string): Promise<RestoreCheckpointResult>;
  rewindSession?(input: RewindSessionInput): Promise<RewindSessionResult>;
  /** P0 (F03–F05): Kebijakan keamanan & aturan izin persisten (GLOBAL; cwd opsional sebagai label). */
  getProjectSafetyPolicy?(cwd?: string): Promise<ProjectSafetyPolicy>;
  addProjectSafetyRule?(input: SaveProjectRuleInput): Promise<ProjectSafetyPolicy>;
  deleteProjectSafetyRule?(cwd: string | undefined, ruleId: string): Promise<ProjectSafetyPolicy>;
  updateProjectSafetyFlags?(input: {
    cwd?: string;
    allowSecretFiles?: boolean;
    allowOutsideWorkspace?: boolean;
  }): Promise<ProjectSafetyPolicy>;
  /** P1 (F06): Usage & quota meter (token/request/provider health, tanpa biaya uang). */
  getUsageSummary?(): Promise<UsageSummary>;
  updateUsageLimits?(limits: Partial<UsageLimits>): Promise<UsageSummary>;
  /** P1 (F07/F09): Konfigurasi combo fallback, task routing, dan profil model. */
  getRoutingState?(): Promise<RoutingState>;
  updateRoutingConfig?(patch: Partial<RoutingConfig>): Promise<RoutingState>;
  /** P1 (F08/F10): Status konteks sesi, manual compaction, dan dismiss/resume loop alert. */
  getSessionContextState?(sessionId: string): Promise<SessionContextState>;
  compactSession?(sessionId: string): Promise<CompactSessionResult>;
  clearLoopAlert?(sessionId: string): Promise<{ ok: boolean }>;
  /** P2: Plan mode transition, Auto-Verify, Context Files, Memory, Hooks, Subagents. */
  setSessionPermissionMode?(
    sessionId: string,
    permissionMode: SessionPermissionMode,
    executePrompt?: string,
  ): Promise<{ ok: boolean; permissionMode: SessionPermissionMode }>;
  getVerifyConfig?(cwd?: string): Promise<ProjectVerifyConfig>;
  updateVerifyConfig?(input: {
    cwd?: string;
    enabled?: boolean;
    commands?: string[];
    maxRetries?: number;
  }): Promise<ProjectVerifyConfig>;
  runVerifyNow?(cwd: string, commands?: string[]): Promise<VerifyRunResult>;
  getProjectContextFiles?(cwd: string): Promise<ProjectContextFilesResult>;
  generateContextFile?(input: {
    cwd: string;
    fileName?: "CLAUDE.md" | "AGENTS.md";
    overwrite?: boolean;
  }): Promise<ContextFileEntry>;
  saveContextFile?(input: {
    cwd: string;
    fileName: "CLAUDE.md" | "AGENTS.md";
    content: string;
  }): Promise<ContextFileEntry>;
  listMemories?(cwd?: string): Promise<ListMemoriesResult>;
  saveMemory?(input: SaveMemoryInput): Promise<MemoryEntry>;
  deleteMemory?(input: { id: string; scope: MemoryScope; cwd?: string }): Promise<{ deleted: boolean }>;
  listHooks?(cwd?: string): Promise<ListHooksResult>;
  saveHook?(input: SaveUserHookInput): Promise<ListHooksResult>;
  deleteHook?(hookId: string): Promise<ListHooksResult>;
  runSubagents?(
    sessionId: string,
    tasks: RunSubagentInput[],
  ): Promise<{ results: RunSubagentResult[] }>;
  /** P3: @ References, Slash Commands & On-Demand Skills, Per-Hunk Diff, Transparent Logs. */
  resolveReference?(input: ResolveReferenceInput): Promise<ResolveReferenceResult>;
  listCommandsAndSkills?(cwd: string): Promise<ListCommandsAndSkillsResult>;
  expandSlashCommand?(input: ExpandCommandInput): Promise<ExpandCommandResult>;
  loadSkill?(input: LoadSkillInput): Promise<LoadSkillResult>;
  applyGitHunk?(input: GitHunkActionInput): Promise<GitHunkActionResult>;
  getTransparentLogs?(sessionId: string): Promise<ListTransparentLogsResult>;
  /** Subagents (upgraded) & Unified Slash Commands. */
  listAgents?(cwd: string): Promise<ListAgentsResult>;
  spawnAgent?(sessionId: string, input: SpawnAgentInput): Promise<SpawnAgentResult>;
  listUnifiedCommands?(cwd: string): Promise<ListUnifiedCommandsResult>;
  resolveSlashCommand?(input: ResolveSlashCommandInput): Promise<ResolveSlashCommandResult>;
  /** Auto Skill Selection (progressive disclosure, overrides, feedback). */
  getSkillIndex?(cwd: string): Promise<SkillIndexResult>;
  selectSkillsForPrompt?(input: SelectSkillsInput): Promise<ActiveSkillSelection>;
  getSessionSkillState?(sessionId: string): Promise<SessionSkillState>;
  overrideSessionSkill?(sessionId: string, input: SkillOverrideInput): Promise<SessionSkillState>;
  /** Swarm (parallel agents + live board UI). */
  startSwarm?(input: StartSwarmInput): Promise<SwarmRunState>;
  listSwarms?(sessionId?: string): Promise<ListSwarmsResult>;
  getSwarm?(swarmId: string): Promise<SwarmRunState>;
  approveSwarm?(swarmId: string, input?: ApproveSwarmInput): Promise<SwarmRunState>;
  controlSwarm?(
    swarmId: string,
    input: { action: "pause" | "resume" | "stop" | "undo" | "concurrency"; maxConcurrency?: number },
  ): Promise<SwarmRunState>;
  controlSwarmWorker?(
    swarmId: string,
    taskId: string,
    input: SwarmWorkerActionInput,
  ): Promise<SwarmRunState>;
  subscribeSwarm?(swarmId: string, onState: (state: SwarmRunState) => void): Unsubscribe;
  /** Auto-Learn (refleksi background, review queue, decay, skill drafts & patches). */
  getAutoLearnState?(cwd?: string): Promise<AutoLearnState>;
  updateAutoLearnSettings?(input: UpdateLearningSettingsInput, cwd?: string): Promise<AutoLearnState>;
  triggerReflection?(input: TriggerReflectionInput): Promise<{ scheduled: boolean; state: AutoLearnState }>;
  reviewLearning?(id: string, input: ReviewLearningInput, cwd?: string): Promise<AutoLearnState>;
  reviewSkillPatch?(patchId: string, input: ReviewSkillPatchInput, cwd?: string): Promise<AutoLearnState>;
  /** GitHub Skill Discovery + Mandatory NVIDIA SkillSpector Security Gate. */
  getSkillDiscoveryState?(cwd?: string): Promise<SkillDiscoveryState>;
  updateSkillDiscoverySettings?(
    input: UpdateSkillDiscoverySettingsInput,
    cwd?: string,
  ): Promise<SkillDiscoveryState>;
  discoverGitHubSkills?(input: DiscoverGitHubSkillsInput): Promise<DiscoverGitHubSkillsResult>;
  quarantineGitHubSkill?(input: QuarantineSkillInput): Promise<QuarantinedSkillRecord>;
  rescanQuarantinedSkill?(quarantineId: string): Promise<QuarantinedSkillRecord>;
  activateQuarantinedSkill?(
    input: ActivateQuarantinedSkillInput,
  ): Promise<{ installed: InstalledExternalSkill; state: SkillDiscoveryState }>;
  removeQuarantinedSkill?(quarantineId: string): Promise<SkillDiscoveryState>;
  toggleInstalledSkill?(id: string, enabled: boolean, cwd?: string): Promise<SkillDiscoveryState>;
  uninstallExternalSkill?(id: string, cwd?: string): Promise<SkillDiscoveryState>;
  /** Artifact per-sesi (dokumen .md/.mdx yang dibuat atau diedit agent di sesi tersebut). */
  listSessionArtifacts?(sessionId: string): Promise<ListSessionArtifactsResult>;
  readSessionArtifact?(sessionId: string, path: string): Promise<SessionArtifactContentResult>;
  deleteSessionArtifact?(sessionId: string, path: string): Promise<ListSessionArtifactsResult>;
}
