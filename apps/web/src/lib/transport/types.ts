/**
 * Lapisan presentasi lokal di atas kontrak final `@claude-gui/shared`.
 *
 * Kontrak bersama (CliEvent, PermissionRequestPayload, PermissionDecision,
 * SessionEventEnvelope, BackendClient, SessionSummary) TIDAK didefinisikan
 * ulang di sini — semuanya diimpor dari paket shared. File ini hanya berisi
 * bentuk ternormalisasi untuk UI (UiEvent/UiSession) yang diturunkan store
 * dari envelope final, agar komponen tidak perlu menangani CliEvent mentah.
 */
import type {
  JsonObject,
  PermissionDecision,
  PermissionDenial,
  PermissionRequestPayload,
  SessionStatus,
  SessionSummary,
} from "@claude-gui/shared";

export { modelSupportsVision } from "@claude-gui/shared";

export type {
  ActionClass,
  ActivateQuarantinedSkillInput,
  ActiveSkillSelection,
  AgentDefinition,
  AgentSource,
  ApproveSwarmInput,
  AtReferenceKind,
  AutoLearnState,
  BackendClient,
  CheckpointSummary,
  ClaudeConfigSummary,
  CliEvent,
  CompactSessionResult,
  ContextFileEntry,
  DiscoverGitHubSkillsInput,
  DiscoverGitHubSkillsResult,
  ExpandCommandInput,
  ExpandCommandResult,
  FileContentResult,
  FileTreeNode,
  FileTreeResult,
  GitChangedFile,
  GitDiffResult,
  GitHunkActionInput,
  GitHunkActionResult,
  GitHubSkillCandidate,
  GitStatusResult,
  HookEventType,
  HookExecutionLog,
  ImageAttachment,
  ImageMediaType,
  InstalledExternalSkill,
  JsonObject,
  LearningEntry,
  LearningScope,
  LearningSettings,
  LearningStatus,
  LearningTrigger,
  LearningType,
  ListAgentsResult,
  ListCheckpointsResult,
  ListCommandsAndSkillsResult,
  ListHooksResult,
  ListMemoriesResult,
  ListSessionArtifactsResult,
  ListSwarmsResult,
  ListTransparentLogsResult,
  ListUnifiedCommandsResult,
  ListWorkspacesResult,
  LoadSkillInput,
  LoadSkillResult,
  LoopAlert,
  MemoryEntry,
  MemoryScope,
  ModelProfile,
  OnDemandSkillItem,
  PermissionDecision,
  PermissionDenial,
  PermissionRequestPayload,
  PermissionRequestedEvent,
  PermissionResolvedEvent,
  ProjectContextFilesResult,
  ProjectPermissionBehavior,
  ProjectPermissionRule,
  ProjectSafetyPolicy,
  ProjectVerifyConfig,
  ProviderHealthState,
  ProviderStatusEntry,
  QuarantinedSkillRecord,
  QuarantineSkillInput,
  ListModelsResult,
  PermissionSuggestion,
  ResolveReferenceInput,
  ResolveReferenceResult,
  ResolveSlashCommandInput,
  ResolveSlashCommandResult,
  RespondPermissionInput,
  RestoreCheckpointResult,
  ReviewLearningInput,
  ReviewSkillPatchInput,
  RewindMode,
  RewindSessionInput,
  RewindSessionResult,
  RouterAliases,
  RouterModel,
  RouterStatus,
  RoutingConfig,
  RoutingState,
  RunSubagentInput,
  RunSubagentResult,
  SafetyRisk,
  SaveMemoryInput,
  SaveProjectRuleInput,
  SaveUserHookInput,
  SelectSkillsInput,
  SendMessageInput,
  SendMessageResult,
  SessionContextState,
  SessionEventEnvelope,
  SessionHistoryEntry,
  SessionArtifact,
  SessionArtifactContentResult,
  SessionSkillState,
  SessionStatus,
  SessionSummary,
  SessionEffort,
  SessionPermissionMode,
  SkillAuditLogEntry,
  SkillDiscoverySettings,
  SkillDiscoveryState,
  SkillIndexEntry,
  SkillIndexResult,
  SkillMatchCandidate,
  SkillOverrideInput,
  SkillPatchProposal,
  SkillScanFinding,
  SkillScanReport,
  SkillSelectionFeedback,
  SkillSpectorHealth,
  SkillTrustLevel,
  SlashCommandItem,
  SlashCommandSource,
  SpawnAgentInput,
  SpawnAgentResult,
  StartSessionInput,
  StartSessionResult,
  StartSwarmInput,
  SubagentRole,
  SwarmApprovalMode,
  SwarmBudget,
  SwarmMergeConflict,
  SwarmRunState,
  SwarmStatus,
  SwarmTaskSpec,
  SwarmWorkerActionInput,
  SwarmWorkerState,
  SwarmWorkerStatus,
  TaskRouteKind,
  TerminalCreateResult,
  TerminalEvent,
  TokenCounter,
  TransparentLogEntry,
  TransparentLogKind,
  UnifiedSlashCommand,
  UpdateRouterAliasesInput,
  UpdateRouterAliasesResult,
  UsageLimits,
  TriggerReflectionInput,
  UpdateLearningSettingsInput,
  UpdateSkillDiscoverySettingsInput,
  UsageSummary,
  UserHook,
  UserProfile,
  VerifyCheckResult,
  VerifyRunResult,
  WelcomeGreetingResult,
  WorkspaceFolder,
} from "@claude-gui/shared";

/* ------------------------------------------------------------------ */
/* UiSession — ringkasan sesi final + label waktu relatif untuk sidebar */
/* ------------------------------------------------------------------ */

export interface UiSession extends SessionSummary {
  title: string;
  /** Label waktu relatif untuk sidebar, mis. "2m", "1h" (presentasi lokal). */
  updatedLabel: string;
}

/**
 * Apakah cwd berarti sesi "chat tanpa proyek"? FE memakai cwd kosong pada
 * opsi sesi baru, dan allowed root itu sendiri saat sesi (BE) dibuat pada
 * mode tersebut — keduanya ditampilkan sebagai No Project, bukan nama folder.
 */
export function isNoProjectCwd(cwd: string, allowedRoots: readonly string[]): boolean {
  const clean = cwd.replace(/\/+$/, "");
  if (clean === "") return true;
  return allowedRoots.some((root) => root.replace(/\/+$/, "") === clean);
}

/** Label folder proyek dari cwd final, mis. "/home/u/my-app" -> "my-app". */
export function projectLabel(cwd: string): string {
  const trimmed = cwd.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

/* ------------------------------------------------------------------ */
/* UiEvent — event ternormalisasi untuk UI (lapisan presentasi)        */
/*                                                                      */
/* Dihasilkan store dari SessionEventEnvelope:                          */
/*  - CliEvent NDJSON final -> delta/tool/result ternormalisasi        */
/*  - PermissionRequestedEvent -> "permission_requested" membawa       */
/*    PermissionRequestPayload final                                   */
/*  - PermissionResolvedEvent -> "permission_resolved" membawa         */
/*    toolUseID + PermissionDecision final: penutup KANONIS kartu izin.*/
/*    Resolusi hanya terjadi lewat event terminal ini (store), bukan  */
/*    dari respons lokal respondPermission — termasuk bila kartu      */
/*    dijawab sesi/perangkat lain, dan pada replay afterSeq.          */
/* ------------------------------------------------------------------ */

export type UiEvent =
  | { type: "status"; sessionId: string; status: SessionStatus }
  | { type: "thinking_delta"; sessionId: string; segmentId: string; text: string }
  | {
      type: "thinking_done";
      sessionId: string;
      segmentId: string;
      durationMs: number;
    }
  | { type: "text_delta"; sessionId: string; segmentId: string; text: string; model?: string }
  | { type: "model_used"; sessionId: string; model: string }
  | {
      type: "tool_use";
      sessionId: string;
      toolUseId: string;
      name: string;
      input: JsonObject;
      parentToolUseId?: string | null;
    }
  | {
      type: "tool_result";
      sessionId: string;
      toolUseId: string;
      content: string;
      isError?: boolean;
      durationMs?: number;
    }
  | { type: "permission_requested"; sessionId: string; payload: PermissionRequestPayload }
  | {
      type: "permission_resolved";
      sessionId: string;
      toolUseID: string;
      decision: PermissionDecision;
    }
  | {
      type: "result";
      sessionId: string;
      durationMs: number;
      inputTokens: number;
      outputTokens: number;
      isError: boolean;
      permissionDenials: PermissionDenial[];
    }
  | { type: "error"; sessionId: string; message: string };
