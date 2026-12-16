import { userInfo } from "node:os";
import { Hono } from "hono";
import type { ServerConfig } from "./config.js";
import { createAuthMiddleware } from "./auth.js";
import {
  ApiError,
  formatZodIssues,
  internalError,
  validationError,
} from "./errors.js";
import type { SessionManager } from "./session-manager.js";
import type { RouterClient } from "./router-client.js";
import { createRouterClient } from "./router-client.js";
import { createStaticWebMiddleware } from "./static-web.js";
import { TerminalManager } from "./terminal-manager.js";
import {
  applyGitHunkAction,
  expandSlashCommand,
  fetchPreviewHtmlWithBridge,
  listCommandsAndSkills,
  loadOnDemandSkill,
  resolveAtReference,
} from "./productivity-manager.js";
import { listAgentDefinitions } from "./agent-manager.js";
import { listUnifiedSlashCommands, resolveUnifiedSlashCommand } from "./command-registry.js";
import { buildSkillIndex, selectSkillForTask } from "./skill-selector.js";
import {
  allowWorkspace,
  getClaudeConfig,
  getGitDiff,
  getGitStatus,
  initGitRepo,
  listWorkspaceFiles,
  listWorkspaces,
  readWorkspaceFile,
  revertGitFile,
  stageGitFile,
  unstageGitFile,
} from "./workspace-service.js";
import {
  activateQuarantinedSkillInputSchema,
  activeSkillSelectionSchema,
  approveSwarmInputSchema,
  autoLearnStateSchema,
  claudeConfigSummarySchema,
  compactSessionResultSchema,
  contextFileEntrySchema,
  discoverGitHubSkillsInputSchema,
  discoverGitHubSkillsResultSchema,
  expandCommandInputSchema,
  expandCommandResultSchema,
  fileContentResultSchema,
  fileTreeResultSchema,
  gitDiffResultSchema,
  gitHunkActionInputSchema,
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
  sessionArtifactContentResultSchema,
  listSwarmsResultSchema,
  listTransparentLogsResultSchema,
  listUnifiedCommandsResultSchema,
  listWorkspacesResultSchema,
  loadSkillInputSchema,
  loadSkillResultSchema,
  memoryEntrySchema,
  memoryScopeSchema,
  projectContextFilesResultSchema,
  projectSafetyPolicySchema,
  projectVerifyConfigSchema,
  quarantinedSkillRecordSchema,
  quarantineSkillInputSchema,
  resolveReferenceInputSchema,
  resolveReferenceResultSchema,
  resolveSlashCommandInputSchema,
  resolveSlashCommandResultSchema,
  respondPermissionInputSchema,
  restoreCheckpointResultSchema,
  reviewLearningInputSchema,
  reviewSkillPatchInputSchema,
  rewindModeSchema,
  rewindSessionResultSchema,
  routerStatusSchema,
  routingConfigSchema,
  routingStateSchema,
  runSubagentInputSchema,
  runSubagentResultSchema,
  saveMemoryInputSchema,
  saveProjectRuleInputSchema,
  saveUserHookInputSchema,
  selectSkillsInputSchema,
  sendMessageInputSchema,
  sessionContextStateSchema,
  sessionPermissionModeSchema,
  sessionSkillStateSchema,
  skillDiscoveryStateSchema,
  skillIndexResultSchema,
  skillOverrideInputSchema,
  spawnAgentInputSchema,
  spawnAgentResultSchema,
  startSessionInputSchema,
  startSwarmInputSchema,
  stopSessionInputSchema,
  swarmRunStateSchema,
  swarmWorkerActionInputSchema,
  terminalCreateResultSchema,
  triggerReflectionInputSchema,
  updateLearningSettingsInputSchema,
  updateRouterAliasesInputSchema,
  updateSkillDiscoverySettingsInputSchema,
  updateRouterAliasesResultSchema,
  usageLimitsSchema,
  usageSummarySchema,
  userProfileSchema,
  verifyRunResultSchema,
  welcomeGreetingResultSchema,
  workspaceFolderSchema,
  type SessionEventEnvelope,
  type TerminalEvent,
} from "@claude-gui/shared";
import { z } from "zod";

const respondBodySchema = z.object({ decision: respondPermissionInputSchema.shape.decision });
const stopBodySchema = stopSessionInputSchema;
const afterSeqQuerySchema = z.object({
  afterSeq: z.coerce.number().int().nonnegative().optional(),
});

async function readJsonBody(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw validationError("Body bukan JSON valid");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * attachments dari FE saat ini hanya berupa path string. Server TIDAK
 * menyisipkannya ke prompt SDK (tidak ada bukti bentuk lampiran di spike);
 * path di luar allowed roots ditolak request (400) agar tidak ada jalur
 * baca diam-diam, path di dalam roots diterima dan diabaikan pada Fase 1.
 * Ini didokumentasikan eksplisit di README.
 */
function assertAttachmentsAllowed(
  attachments: string[] | undefined,
  allowedRoots: readonly string[],
  baseCwd: string,
): void {
  if (attachments === undefined) return;
  for (const att of attachments) {
    const cleaned = att.replace(/^@/, "").trim();
    const absolute = cleaned.startsWith("/") ? cleaned : `${baseCwd}/${cleaned}`;
    const parts = absolute.split("/").reduce<string[]>((acc, seg) => {
      if (seg === "" || seg === ".") return acc;
      if (seg === "..") acc.pop();
      else acc.push(seg);
      return acc;
    }, []);
    const normalized = `/${parts.join("/")}`;
    const under = allowedRoots.some((root) => {
      const base = root.endsWith("/") && root.length > 1 ? root.slice(0, -1) : root;
      return normalized === base || normalized.startsWith(`${base}/`);
    });
    if (!under) {
      throw validationError(`attachment di luar allowed roots: ${att}`);
    }
  }
}

export interface AppDeps {
  config: ServerConfig;
  sessions: SessionManager;
  /** Injectable untuk test; default dibangun dari config.settingsFile. */
  router?: RouterClient;
  /** Injectable untuk terminal PTY; default dibuat dari config. */
  terminals?: TerminalManager;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const router: RouterClient =
    deps.router ?? createRouterClient({ settingsFile: deps.config.settingsFile });
  const terminals: TerminalManager = deps.terminals ?? new TerminalManager(deps.config);

  // Auth HANYA untuk /v1/* (Fase 2A): file statis web tidak butuh token agar
  // halaman Electron dapat dimuat dari origin server yang sama.
  app.use("/v1/*", createAuthMiddleware(deps.config));
  app.use("*", createStaticWebMiddleware(deps.config.webDistDir));

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(err.toBody(), err.status as 400 | 401 | 403 | 404 | 409 | 500);
    }
    return c.json(internalError().toBody(), 500);
  });

  app.get("/v1/health", (c) => c.json({ ok: true }));

  app.get("/v1/router/status", async (c) => {
    const status = await router.getRouterStatus();
    return c.json(routerStatusSchema.parse(status));
  });

  app.get("/v1/router/greeting", async (c) => {
    const localeParam = c.req.query("locale");
    const locale = localeParam === "id" ? "id" : "en";
    const result = await router.generateGreeting({ locale });
    return c.json(welcomeGreetingResultSchema.parse(result));
  });

  app.get("/v1/models", async (c) => {
    const refreshParam = c.req.query("refresh");
    const refresh = refreshParam === "1" || refreshParam === "true";
    const result = await router.listModels(refresh);
    return c.json(listModelsResultSchema.parse(result));
  });

  app.put("/v1/router/aliases", async (c) => {
    const body = await readJsonBody(c);
    const parsed = updateRouterAliasesInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError(
        "Body updateRouterAliases tidak valid",
        formatZodIssues(parsed.error.issues),
      );
    }
    const value = parsed.data;
    const hasAnyField =
      value.opus !== undefined ||
      value.sonnet !== undefined ||
      value.haiku !== undefined ||
      value.fable !== undefined;
    if (!hasAnyField) {
      throw validationError(
        "Body updateRouterAliases kosong: berikan minimal satu field alias (opus/sonnet/haiku/fable)",
      );
    }
    const result = await router.updateAliases(value);
    return c.json(updateRouterAliasesResultSchema.parse(result));
  });

  app.get("/v1/sessions", (c) => {
    const result = listSessionsResultSchema.parse({ sessions: deps.sessions.listSessions() });
    return c.json(result);
  });

  app.post("/v1/sessions", async (c) => {
    const body = await readJsonBody(c);
    const parsed = startSessionInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body startSession tidak valid", formatZodIssues(parsed.error.issues));
    }
    const created = await deps.sessions.startSession(parsed.data);
    return c.json(created, 201);
  });

  app.post("/v1/sessions/:id/messages", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const withSession = isRecord(body) ? { ...body, sessionId } : { sessionId };
    const parsed = sendMessageInputSchema.safeParse(withSession);
    if (!parsed.success) {
      throw validationError("Body sendMessage tidak valid", formatZodIssues(parsed.error.issues));
    }
    const baseCwd = deps.sessions.hasSession(sessionId)
      ? deps.sessions.getSessionCwd(sessionId)
      : process.cwd();
    assertAttachmentsAllowed(parsed.data.attachments, deps.config.allowedRoots, baseCwd);
    const result = await deps.sessions.sendMessage(
      sessionId,
      parsed.data.text,
      parsed.data.attachments,
      parsed.data.model,
      parsed.data.images,
      parsed.data.allowedTools,
      parsed.data.explicitSkill,
    );
    return c.json(result);
  });

  /* ---- P1 (F06–F10): Usage/Quota, Routing/Fallback, Compaction, Loop ---- */

  app.get("/v1/usage", async (c) => {
    const summary = await deps.sessions.usageTracker.getSummary();
    return c.json(usageSummarySchema.parse(summary));
  });

  app.patch("/v1/usage/limits", async (c) => {
    const body = await readJsonBody(c);
    const parsed = usageLimitsSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw validationError("Body usage limits tidak valid", formatZodIssues(parsed.error.issues));
    }
    const cleanPatch = {
      ...(parsed.data.dailySoftTokenLimit !== undefined
        ? { dailySoftTokenLimit: parsed.data.dailySoftTokenLimit }
        : {}),
      ...(parsed.data.dailyHardTokenLimit !== undefined
        ? { dailyHardTokenLimit: parsed.data.dailyHardTokenLimit }
        : {}),
      ...(parsed.data.dailySoftRequestLimit !== undefined
        ? { dailySoftRequestLimit: parsed.data.dailySoftRequestLimit }
        : {}),
      ...(parsed.data.dailyHardRequestLimit !== undefined
        ? { dailyHardRequestLimit: parsed.data.dailyHardRequestLimit }
        : {}),
    };
    const summary = await deps.sessions.usageTracker.updateLimits(cleanPatch);
    return c.json(usageSummarySchema.parse(summary));
  });

  app.get("/v1/routing", async (c) => {
    const state = await deps.sessions.modelRouter.getState();
    return c.json(routingStateSchema.parse(state));
  });

  app.patch("/v1/routing", async (c) => {
    const body = await readJsonBody(c);
    const parsed = routingConfigSchema.partial().safeParse(body);
    if (!parsed.success) {
      throw validationError("Body routing config tidak valid", formatZodIssues(parsed.error.issues));
    }
    const d = parsed.data;
    const cleanPatch = {
      ...(d.comboOrder !== undefined ? { comboOrder: d.comboOrder } : {}),
      ...(d.fastModelId !== undefined ? { fastModelId: d.fastModelId } : {}),
      ...(d.strongModelId !== undefined ? { strongModelId: d.strongModelId } : {}),
      ...(d.autoRouteByTask !== undefined ? { autoRouteByTask: d.autoRouteByTask } : {}),
      ...(d.autoFallbackOnError !== undefined ? { autoFallbackOnError: d.autoFallbackOnError } : {}),
      ...(d.cooldownSeconds !== undefined ? { cooldownSeconds: d.cooldownSeconds } : {}),
      ...(d.autoCompactThresholdPct !== undefined
        ? { autoCompactThresholdPct: d.autoCompactThresholdPct }
        : {}),
      ...(d.compactKeepLastTurns !== undefined ? { compactKeepLastTurns: d.compactKeepLastTurns } : {}),
      ...(d.leanContextEnabled !== undefined ? { leanContextEnabled: d.leanContextEnabled } : {}),
      ...(d.loopMaxRepeatErrors !== undefined ? { loopMaxRepeatErrors: d.loopMaxRepeatErrors } : {}),
      ...(d.loopMaxNoProgressTurns !== undefined
        ? { loopMaxNoProgressTurns: d.loopMaxNoProgressTurns }
        : {}),
    };
    const state = await deps.sessions.modelRouter.updateConfig(cleanPatch);
    return c.json(routingStateSchema.parse(state));
  });

  app.get("/v1/sessions/:id/context", async (c) => {
    const sessionId = c.req.param("id");
    const state = await deps.sessions.getSessionContextState(sessionId);
    return c.json(sessionContextStateSchema.parse(state));
  });

  app.post("/v1/sessions/:id/compact", async (c) => {
    const sessionId = c.req.param("id");
    const res = await deps.sessions.compactSession(sessionId);
    return c.json(compactSessionResultSchema.parse(res));
  });

  app.post("/v1/sessions/:id/loop/clear", (c) => {
    const sessionId = c.req.param("id");
    return c.json(deps.sessions.clearLoopAlert(sessionId));
  });

  /* ---- Quality of Results: Plan Mode, Auto-Verify, Context Files, Memory, Hooks, Subagents ---- */

  app.post("/v1/sessions/:id/mode", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        permissionMode: sessionPermissionModeSchema,
        executePrompt: z.string().optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body mode sesi tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await deps.sessions.setSessionPermissionMode(
      sessionId,
      parsed.data.permissionMode,
      parsed.data.executePrompt,
    );
    return c.json(res);
  });

  app.post("/v1/sessions/:id/subagents", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z
      .object({ tasks: z.array(runSubagentInputSchema).min(1).max(6) })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body subagents tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await deps.sessions.runSubagents(sessionId, parsed.data.tasks);
    return c.json({ results: res.results.map((r) => runSubagentResultSchema.parse(r)) });
  });

  app.get("/v1/workspace/verify/config", async (c) => {
    const rawCwd = c.req.query("cwd")?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const cfg = await deps.sessions.qualityManager.getVerifyConfig(safeCwd);
    return c.json(projectVerifyConfigSchema.parse(cfg));
  });

  app.patch("/v1/workspace/verify/config", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().optional(),
        enabled: z.boolean().optional(),
        commands: z.array(z.string()).optional(),
        maxRetries: z.number().int().min(0).max(5).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body verify config tidak valid", formatZodIssues(parsed.error.issues));
    }
    const rawCwd = parsed.data.cwd?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const cfg = await deps.sessions.qualityManager.updateVerifyConfig({
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.commands !== undefined ? { commands: parsed.data.commands } : {}),
      ...(parsed.data.maxRetries !== undefined ? { maxRetries: parsed.data.maxRetries } : {}),
    });
    return c.json(projectVerifyConfigSchema.parse(cfg));
  });

  app.post("/v1/workspace/verify/run", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().min(1),
        commands: z.array(z.string()).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body verify run tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd = await deps.sessions.assertCwdAllowed(parsed.data.cwd);
    const result = await deps.sessions.qualityManager.runVerification(
      safeCwd,
      parsed.data.commands,
    );
    return c.json(verifyRunResultSchema.parse(result));
  });

  app.get("/v1/workspace/context-files", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const safeCwd = await deps.sessions.assertCwdAllowed(cwd);
    const res = await deps.sessions.qualityManager.loadProjectContextFiles(safeCwd);
    return c.json(projectContextFilesResultSchema.parse(res));
  });

  app.post("/v1/workspace/context-files/generate", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().min(1),
        fileName: z.enum(["CLAUDE.md", "AGENTS.md"]).optional(),
        overwrite: z.boolean().optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body generate context file tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd = await deps.sessions.assertCwdAllowed(parsed.data.cwd);
    const entry = await deps.sessions.qualityManager.generateProjectContextFile({
      cwd: safeCwd,
      ...(parsed.data.fileName !== undefined ? { fileName: parsed.data.fileName } : {}),
      ...(parsed.data.overwrite !== undefined ? { overwrite: parsed.data.overwrite } : {}),
    });
    return c.json(contextFileEntrySchema.parse(entry));
  });

  app.put("/v1/workspace/context-files", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().min(1),
        fileName: z.enum(["CLAUDE.md", "AGENTS.md"]),
        content: z.string(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body save context file tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd = await deps.sessions.assertCwdAllowed(parsed.data.cwd);
    const entry = await deps.sessions.qualityManager.saveProjectContextFile({
      cwd: safeCwd,
      fileName: parsed.data.fileName,
      content: parsed.data.content,
    });
    return c.json(contextFileEntrySchema.parse(entry));
  });

  app.get("/v1/memory", async (c) => {
    const cwd = c.req.query("cwd")?.trim();
    const safeCwd = cwd ? await deps.sessions.assertCwdAllowed(cwd) : undefined;
    const memories = await deps.sessions.qualityManager.listMemories(safeCwd);
    return c.json(listMemoriesResultSchema.parse({ memories }));
  });

  app.post("/v1/memory", async (c) => {
    const body = await readJsonBody(c);
    const parsed = saveMemoryInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body memory tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd =
      parsed.data.scope === "project" && parsed.data.cwd
        ? await deps.sessions.assertCwdAllowed(parsed.data.cwd)
        : undefined;
    const entry = await deps.sessions.qualityManager.saveMemory({
      ...(parsed.data.id !== undefined ? { id: parsed.data.id } : {}),
      scope: parsed.data.scope,
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
      title: parsed.data.title,
      content: parsed.data.content,
    });
    return c.json(memoryEntrySchema.parse(entry));
  });

  app.delete("/v1/memory/:id", async (c) => {
    const id = c.req.param("id");
    const scopeParsed = memoryScopeSchema.safeParse(c.req.query("scope") ?? "project");
    if (!scopeParsed.success) throw validationError("Query scope memory tidak valid");
    const cwd = c.req.query("cwd")?.trim();
    const safeCwd =
      scopeParsed.data === "project" && cwd ? await deps.sessions.assertCwdAllowed(cwd) : undefined;
    const res = await deps.sessions.qualityManager.deleteMemory({
      id,
      scope: scopeParsed.data,
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
    });
    return c.json(res);
  });

  app.get("/v1/hooks", async (c) => {
    const rawCwd = c.req.query("cwd")?.trim() ?? "";
    if (rawCwd && rawCwd !== "*") {
      await deps.sessions.assertCwdAllowed(rawCwd);
    }
    const res = await deps.sessions.qualityManager.listHooks();
    return c.json(listHooksResultSchema.parse(res));
  });

  app.post("/v1/hooks", async (c) => {
    const body = await readJsonBody(c);
    const parsed = saveUserHookInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body hook tidak valid", formatZodIssues(parsed.error.issues));
    }
    const rawCwd = parsed.data.cwd?.trim() ?? "";
    if (rawCwd && rawCwd !== "*") {
      await deps.sessions.assertCwdAllowed(rawCwd);
    }
    const res = await deps.sessions.qualityManager.saveHook({
      ...(parsed.data.id !== undefined ? { id: parsed.data.id } : {}),
      name: parsed.data.name,
      event: parsed.data.event,
      command: parsed.data.command,
      enabled: parsed.data.enabled,
      ...(parsed.data.matcher !== undefined ? { matcher: parsed.data.matcher } : {}),
    });
    return c.json(listHooksResultSchema.parse(res));
  });

  app.delete("/v1/hooks/:id", async (c) => {
    const id = c.req.param("id");
    const res = await deps.sessions.qualityManager.deleteHook(id);
    return c.json(listHooksResultSchema.parse(res));
  });

  /* ---- P0 (F01/F02): Checkpoints & Rewind ---- */

  app.get("/v1/sessions/:id/checkpoints", async (c) => {
    const sessionId = c.req.param("id");
    const checkpoints = await deps.sessions.listCheckpoints(sessionId);
    return c.json(listCheckpointsResultSchema.parse({ checkpoints }));
  });

  app.post("/v1/sessions/:id/checkpoints/:checkpointId/restore", async (c) => {
    const sessionId = c.req.param("id");
    const checkpointId = c.req.param("checkpointId");
    const result = await deps.sessions.restoreCheckpoint(sessionId, checkpointId);
    return c.json(restoreCheckpointResultSchema.parse(result));
  });

  app.post("/v1/sessions/:id/rewind", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        turnIndex: z.number().int().nonnegative(),
        mode: rewindModeSchema,
        checkpointId: z.string().optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body rewind tidak valid", formatZodIssues(parsed.error.issues));
    }
    const result = await deps.sessions.rewindSession({
      sessionId,
      turnIndex: parsed.data.turnIndex,
      mode: parsed.data.mode,
      ...(parsed.data.checkpointId !== undefined ? { checkpointId: parsed.data.checkpointId } : {}),
    });
    return c.json(rewindSessionResultSchema.parse(result));
  });

  /* ---- P0 (F03–F05): Global Safety Policy & Persisted Rules ---- */

  app.get("/v1/workspace/safety", async (c) => {
    const rawCwd = c.req.query("cwd")?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const policy = await deps.sessions.safetyPolicies.getPolicy(safeCwd);
    return c.json(projectSafetyPolicySchema.parse(policy));
  });

  app.post("/v1/workspace/safety/rules", async (c) => {
    const body = await readJsonBody(c);
    const parsed = saveProjectRuleInputSchema
      .extend({ cwd: z.string().optional() })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body safety rule tidak valid", formatZodIssues(parsed.error.issues));
    }
    const rawCwd = parsed.data.cwd?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const policy = await deps.sessions.safetyPolicies.addRule({
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
      actionClass: parsed.data.actionClass,
      pattern: parsed.data.pattern,
      behavior: parsed.data.behavior,
    });
    return c.json(projectSafetyPolicySchema.parse(policy));
  });

  app.delete("/v1/workspace/safety/rules/:ruleId", async (c) => {
    const ruleId = c.req.param("ruleId");
    const rawCwd = c.req.query("cwd")?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const policy = await deps.sessions.safetyPolicies.deleteRule(safeCwd, ruleId);
    return c.json(projectSafetyPolicySchema.parse(policy));
  });

  app.patch("/v1/workspace/safety/flags", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().optional(),
        allowSecretFiles: z.boolean().optional(),
        allowOutsideWorkspace: z.boolean().optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body safety flags tidak valid", formatZodIssues(parsed.error.issues));
    }
    const rawCwd = parsed.data.cwd?.trim() ?? "";
    const safeCwd =
      rawCwd && rawCwd !== "*" ? await deps.sessions.assertCwdAllowed(rawCwd) : undefined;
    const policy = await deps.sessions.safetyPolicies.updateFlags({
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
      ...(parsed.data.allowSecretFiles !== undefined
        ? { allowSecretFiles: parsed.data.allowSecretFiles }
        : {}),
      ...(parsed.data.allowOutsideWorkspace !== undefined
        ? { allowOutsideWorkspace: parsed.data.allowOutsideWorkspace }
        : {}),
    });
    return c.json(projectSafetyPolicySchema.parse(policy));
  });

  app.patch("/v1/sessions/:id", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z.object({ title: z.string().min(1).max(200) }).safeParse(body);
    if (!parsed.success) {
      throw validationError("Body rename session tidak valid", formatZodIssues(parsed.error.issues));
    }
    return c.json(deps.sessions.renameSession(sessionId, parsed.data.title));
  });

  app.delete("/v1/sessions/:id", (c) => {
    const sessionId = c.req.param("id");
    return c.json(deps.sessions.deleteSession(sessionId));
  });

  /* ---- Workspaces, Git Diff, Files, Claude Config ---- */

  app.get("/v1/workspaces", async (c) => {
    const result = await listWorkspaces(deps.config);
    return c.json(listWorkspacesResultSchema.parse(result));
  });

  app.post("/v1/workspaces/allow", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z.object({ path: z.string().min(1) }).safeParse(body);
    if (!parsed.success) throw validationError("Body allow workspace tidak valid");
    const folder = await allowWorkspace(deps.config, parsed.data.path);
    return c.json(workspaceFolderSchema.parse(folder));
  });

  app.get("/v1/workspace/git/status", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const result = await getGitStatus(deps.config, cwd);
    return c.json(gitStatusResultSchema.parse(result));
  });

  app.get("/v1/workspace/git/diff", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const filePath = c.req.query("path") ?? "";
    if (!cwd.trim() || !filePath.trim()) throw validationError("Query cwd dan path wajib diisi");
    const result = await getGitDiff(deps.config, cwd, filePath);
    return c.json(gitDiffResultSchema.parse(result));
  });

  app.post("/v1/workspace/git/stage", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z.object({ cwd: z.string().min(1), path: z.string().optional() }).safeParse(body);
    if (!parsed.success) throw validationError("Body git stage tidak valid");
    return c.json(await stageGitFile(deps.config, parsed.data.cwd, parsed.data.path));
  });

  app.post("/v1/workspace/git/unstage", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z.object({ cwd: z.string().min(1), path: z.string().optional() }).safeParse(body);
    if (!parsed.success) throw validationError("Body git unstage tidak valid");
    return c.json(await unstageGitFile(deps.config, parsed.data.cwd, parsed.data.path));
  });

  app.post("/v1/workspace/git/revert", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z.object({ cwd: z.string().min(1), path: z.string().optional() }).safeParse(body);
    if (!parsed.success) throw validationError("Body git revert tidak valid");
    return c.json(await revertGitFile(deps.config, parsed.data.cwd, parsed.data.path));
  });

  app.post("/v1/workspace/git/init", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z.object({ cwd: z.string().min(1) }).safeParse(body);
    if (!parsed.success) throw validationError("Body git init tidak valid");
    return c.json(await initGitRepo(deps.config, parsed.data.cwd));
  });

  app.get("/v1/workspace/files", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const showHidden = c.req.query("showHidden") === "1" || c.req.query("showHidden") === "true";
    const result = await listWorkspaceFiles(deps.config, cwd, showHidden);
    return c.json(fileTreeResultSchema.parse(result));
  });

  app.get("/v1/workspace/file", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const filePath = c.req.query("path") ?? "";
    if (!cwd.trim() || !filePath.trim()) throw validationError("Query cwd dan path wajib diisi");
    const result = await readWorkspaceFile(deps.config, cwd, filePath);
    return c.json(fileContentResultSchema.parse(result));
  });

  app.get("/v1/claude/config", async (c) => {
    const cwd = c.req.query("cwd");
    const result = await getClaudeConfig(deps.config, cwd);
    return c.json(claudeConfigSummarySchema.parse(result));
  });

  app.get("/v1/user-profile", (c) => {
    return c.json(userProfileSchema.parse({ username: userInfo().username }));
  });

  /* ---- Real Interactive PTY Terminals ---- */

  app.post("/v1/terminals", async (c) => {
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        cwd: z.string().min(1),
        cols: z.number().int().optional(),
        rows: z.number().int().optional(),
      })
      .safeParse(body);
    if (!parsed.success) throw validationError("Body createTerminal tidak valid");
    const created = await terminals.createTerminal({
      cwd: parsed.data.cwd,
      ...(parsed.data.cols !== undefined ? { cols: parsed.data.cols } : {}),
      ...(parsed.data.rows !== undefined ? { rows: parsed.data.rows } : {}),
    });
    return c.json(terminalCreateResultSchema.parse(created), 201);
  });

  app.get("/v1/terminals/:id/stream", (c) => {
    const terminalId = c.req.param("id");
    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;

    // Pastikan terminal ada sebelum membuka SSE.
    const testUnsub = terminals.subscribe(terminalId, () => undefined);
    testUnsub();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (ev: TerminalEvent) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
          } catch {
            // abaikan
          }
        };
        unsubscribe = terminals.subscribe(terminalId, send);
        try {
          controller.enqueue(encoder.encode(`: connected\n\n`));
        } catch {
          // abaikan
        }
        heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            if (heartbeat !== undefined) clearInterval(heartbeat);
          }
        }, 15_000);
      },
      cancel() {
        if (heartbeat !== undefined) clearInterval(heartbeat);
        if (unsubscribe !== undefined) unsubscribe();
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  });

  app.post("/v1/terminals/:id/input", async (c) => {
    const terminalId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z.object({ data: z.string() }).safeParse(body);
    if (!parsed.success) throw validationError("Body terminal input tidak valid");
    return c.json(terminals.writeInput(terminalId, parsed.data.data));
  });

  app.post("/v1/terminals/:id/resize", async (c) => {
    const terminalId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z.object({ cols: z.number().int(), rows: z.number().int() }).safeParse(body);
    if (!parsed.success) throw validationError("Body terminal resize tidak valid");
    return c.json(terminals.resize(terminalId, parsed.data.cols, parsed.data.rows));
  });

  app.delete("/v1/terminals/:id", (c) => {
    const terminalId = c.req.param("id");
    return c.json(terminals.closeTerminal(terminalId));
  });

  app.post("/v1/sessions/:id/permissions/:toolUseID/respond", async (c) => {
    const sessionId = c.req.param("id");
    const toolUseID = c.req.param("toolUseID");
    const body = await readJsonBody(c);
    const parsedBody = respondBodySchema.safeParse(body);
    if (!parsedBody.success) {
      throw validationError("Body respond tidak valid", formatZodIssues(parsedBody.error.issues));
    }
    const parsed = respondPermissionInputSchema.safeParse({
      sessionId,
      toolUseID,
      decision: parsedBody.data.decision,
    });
    if (!parsed.success) {
      throw validationError("respondPermission tidak valid", formatZodIssues(parsed.error.issues));
    }
    const result = deps.sessions.respondPermission(sessionId, toolUseID, parsed.data.decision);
    return c.json(result);
  });

  app.post("/v1/sessions/:id/stop", async (c) => {
    const sessionId = c.req.param("id");
    const bodyText = await c.req.text().catch(() => "");
    if (bodyText.trim() !== "") {
      const parsed = stopBodySchema.safeParse({ sessionId });
      if (!parsed.success) {
        throw validationError("stopSession tidak valid", formatZodIssues(parsed.error.issues));
      }
    }
    const result = await deps.sessions.stopSessionSafely(sessionId);
    return c.json(result);
  });

  /* ---- P3: @ References, Slash Commands/Skills, Per-Hunk Diff, Preview Bridge, Transparent Logs ---- */

  app.post("/v1/workspace/resolve-reference", async (c) => {
    const body = await readJsonBody(c);
    const parsed = resolveReferenceInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body resolve-reference tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await resolveAtReference(parsed.data, {
      config: deps.config,
      safetyPolicies: deps.sessions.safetyPolicies,
      terminals,
    });
    return c.json(resolveReferenceResultSchema.parse(res));
  });

  app.get("/v1/workspace/commands", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const res = await listCommandsAndSkills(cwd, deps.config);
    return c.json(listCommandsAndSkillsResultSchema.parse(res));
  });

  app.post("/v1/workspace/commands/expand", async (c) => {
    const body = await readJsonBody(c);
    const parsed = expandCommandInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body expand command tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await expandSlashCommand(parsed.data, deps.config);
    return c.json(expandCommandResultSchema.parse(res));
  });

  app.post("/v1/workspace/skills/load", async (c) => {
    const body = await readJsonBody(c);
    const parsed = loadSkillInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body load skill tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await loadOnDemandSkill(parsed.data, deps.config);
    return c.json(loadSkillResultSchema.parse(res));
  });

  app.post("/v1/workspace/git/hunk", async (c) => {
    const body = await readJsonBody(c);
    const parsed = gitHunkActionInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body git hunk tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await applyGitHunkAction(deps.config, parsed.data);
    if (res.ok && parsed.data.action === "reject") {
      deps.sessions.recordDiffRejected(parsed.data.cwd, parsed.data.path);
    }
    return c.json(gitHunkActionResultSchema.parse(res));
  });

  app.get("/v1/preview/proxy", async (c) => {
    const url = c.req.query("url") ?? "";
    if (!url.trim()) throw validationError("Query url wajib diisi");
    const res = await fetchPreviewHtmlWithBridge(url);
    return c.json(res);
  });

  app.get("/v1/sessions/:id/logs", (c) => {
    const sessionId = c.req.param("id");
    const logs = deps.sessions.getTransparentLogs(sessionId);
    return c.json(listTransparentLogsResultSchema.parse(logs));
  });

  app.get("/v1/sessions/:id/logs/export", (c) => {
    const sessionId = c.req.param("id");
    const logs = deps.sessions.getTransparentLogs(sessionId);
    const body = `${JSON.stringify(logs, null, 2)}\n`;
    return new Response(body, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="claude-gui-logs-${sessionId.slice(0, 8)}.json"`,
      },
    });
  });

  /* ---- Intelligence Tahap 1: Subagents & Unified Slash Command Registry ---- */

  app.get("/v1/workspace/agents", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const res = await listAgentDefinitions(cwd, deps.config);
    return c.json(listAgentsResultSchema.parse(res));
  });

  app.post("/v1/sessions/:id/agents/spawn", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = spawnAgentInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body spawn agent tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await deps.sessions.spawnAgent(sessionId, parsed.data);
    return c.json(spawnAgentResultSchema.parse(res));
  });

  app.get("/v1/workspace/slash-commands", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const res = await listUnifiedSlashCommands(cwd, deps.config);
    return c.json(listUnifiedCommandsResultSchema.parse(res));
  });

  app.post("/v1/workspace/slash-commands/resolve", async (c) => {
    const body = await readJsonBody(c);
    const parsed = resolveSlashCommandInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body resolve slash command tidak valid", formatZodIssues(parsed.error.issues));
    }
    const res = await resolveUnifiedSlashCommand(parsed.data, {
      config: deps.config,
      safetyPolicies: deps.sessions.safetyPolicies,
      modelRouter: deps.sessions.modelRouter,
      terminals,
    });
    return c.json(resolveSlashCommandResultSchema.parse(res));
  });

  /* ---- Intelligence Tahap 2: Auto Skill Selection ---- */

  app.get("/v1/workspace/skills/index", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    if (!cwd.trim()) throw validationError("Query cwd wajib diisi");
    const maxTokensParam = c.req.query("maxIndexTokens");
    const maxIndexTokens = maxTokensParam ? Number.parseInt(maxTokensParam, 10) : undefined;
    const res = await buildSkillIndex(cwd, deps.config, {
      ...(maxIndexTokens && Number.isFinite(maxIndexTokens) ? { maxIndexTokens } : {}),
    });
    return c.json(skillIndexResultSchema.parse(res));
  });

  app.post("/v1/workspace/skills/select", async (c) => {
    const body = await readJsonBody(c);
    const parsed = selectSkillsInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body select skills tidak valid", formatZodIssues(parsed.error.issues));
    }
    if (parsed.data.sessionId && deps.sessions.hasSession(parsed.data.sessionId)) {
      const sel = await deps.sessions.selectSkillsForSession(
        parsed.data.sessionId,
        parsed.data.prompt,
        {
          ...(parsed.data.explicitSkill !== undefined ? { explicitSkill: parsed.data.explicitSkill } : {}),
          ...(parsed.data.maxIndexTokens !== undefined ? { maxIndexTokens: parsed.data.maxIndexTokens } : {}),
          ...(parsed.data.maxSkillTokensPerTurn !== undefined
            ? { maxSkillTokensPerTurn: parsed.data.maxSkillTokensPerTurn }
            : {}),
          ...(parsed.data.threshold !== undefined ? { threshold: parsed.data.threshold } : {}),
        },
      );
      return c.json(activeSkillSelectionSchema.parse(sel));
    }
    const outcome = await selectSkillForTask(
      {
        cwd: parsed.data.cwd,
        prompt: parsed.data.prompt,
        ...(parsed.data.explicitSkill !== undefined ? { explicitSkill: parsed.data.explicitSkill } : {}),
        ...(parsed.data.maxIndexTokens !== undefined ? { maxIndexTokens: parsed.data.maxIndexTokens } : {}),
        ...(parsed.data.maxSkillTokensPerTurn !== undefined
          ? { maxSkillTokensPerTurn: parsed.data.maxSkillTokensPerTurn }
          : {}),
        ...(parsed.data.threshold !== undefined ? { threshold: parsed.data.threshold } : {}),
      },
      { config: deps.config },
    );
    return c.json(activeSkillSelectionSchema.parse(outcome.selection));
  });

  app.get("/v1/sessions/:id/skills", async (c) => {
    const sessionId = c.req.param("id");
    const state = await deps.sessions.getSessionSkillState(sessionId);
    return c.json(sessionSkillStateSchema.parse(state));
  });

  app.post("/v1/sessions/:id/skills/override", async (c) => {
    const sessionId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = skillOverrideInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body skill override tidak valid", formatZodIssues(parsed.error.issues));
    }
    const state = await deps.sessions.overrideSessionSkill(sessionId, parsed.data);
    return c.json(sessionSkillStateSchema.parse(state));
  });

  /* ---- Intelligence Tahap 3: Swarm (Parallel Agents + Live Board) ---- */

  app.post("/v1/swarms", async (c) => {
    const body = await readJsonBody(c);
    const parsed = startSwarmInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body startSwarm tidak valid", formatZodIssues(parsed.error.issues));
    }
    const cwd = deps.sessions.getSessionCwd(parsed.data.sessionId);
    const state = await deps.sessions.swarms.startSwarm(cwd, parsed.data);
    return c.json(swarmRunStateSchema.parse(state), 201);
  });

  app.get("/v1/swarms", (c) => {
    const sessionId = c.req.query("sessionId") ?? undefined;
    const swarms = deps.sessions.swarms.listSwarms(sessionId);
    return c.json(listSwarmsResultSchema.parse({ swarms }));
  });

  app.get("/v1/swarms/:id", (c) => {
    const swarmId = c.req.param("id");
    const state = deps.sessions.swarms.getSwarm(swarmId);
    return c.json(swarmRunStateSchema.parse(state));
  });

  app.post("/v1/swarms/:id/approve", async (c) => {
    const swarmId = c.req.param("id");
    const bodyText = await c.req.text().catch(() => "");
    let body: unknown = {};
    if (bodyText.trim() !== "") {
      try {
        body = JSON.parse(bodyText);
      } catch {
        throw validationError("Body approveSwarm bukan JSON valid");
      }
    }
    const parsed = approveSwarmInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body approveSwarm tidak valid", formatZodIssues(parsed.error.issues));
    }
    const state = await deps.sessions.swarms.approveSwarm(swarmId, parsed.data);
    return c.json(swarmRunStateSchema.parse(state));
  });

  app.post("/v1/swarms/:id/control", async (c) => {
    const swarmId = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = z
      .object({
        action: z.enum(["pause", "resume", "stop", "undo", "concurrency"]),
        maxConcurrency: z.number().int().min(1).max(8).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      throw validationError("Body controlSwarm tidak valid", formatZodIssues(parsed.error.issues));
    }
    const state = await deps.sessions.swarms.controlSwarm(swarmId, {
      action: parsed.data.action,
      ...(parsed.data.maxConcurrency !== undefined ? { maxConcurrency: parsed.data.maxConcurrency } : {}),
    });
    return c.json(swarmRunStateSchema.parse(state));
  });

  app.post("/v1/swarms/:id/workers/:taskId/control", async (c) => {
    const swarmId = c.req.param("id");
    const taskId = c.req.param("taskId");
    const body = await readJsonBody(c);
    const parsed = swarmWorkerActionInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body controlSwarmWorker tidak valid", formatZodIssues(parsed.error.issues));
    }
    const state = await deps.sessions.swarms.controlWorker(swarmId, taskId, parsed.data);
    return c.json(swarmRunStateSchema.parse(state));
  });

  app.get("/v1/swarms/:id/events", (c) => {
    const swarmId = c.req.param("id");
    deps.sessions.swarms.getSwarm(swarmId); // 404 JSON bila tidak ada

    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (st: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(st)}\n\n`));
          } catch {
            // abaikan
          }
        };
        unsubscribe = deps.sessions.swarms.subscribe(swarmId, send);
        try {
          controller.enqueue(encoder.encode(`: connected\n\n`));
        } catch {
          // abaikan
        }
        heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            if (heartbeat !== undefined) clearInterval(heartbeat);
          }
        }, 15_000);
      },
      cancel() {
        if (heartbeat !== undefined) clearInterval(heartbeat);
        if (unsubscribe !== undefined) unsubscribe();
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  });

  /* ---- Intelligence Tahap 4: Auto-Learn (Refleksi Background, Review Queue, Decay & Skill Patches) ---- */

  app.get("/v1/learn", async (c) => {
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.autoLearn.getState(cwd);
    return c.json(autoLearnStateSchema.parse(state));
  });

  app.put("/v1/learn/settings", async (c) => {
    const body = await readJsonBody(c);
    const parsed = updateLearningSettingsInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Pengaturan Auto-Learn tidak valid", formatZodIssues(parsed.error.issues));
    }
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.autoLearn.updateSettings(parsed.data, cwd);
    return c.json(autoLearnStateSchema.parse(state));
  });

  app.post("/v1/learn/reflect", async (c) => {
    const body = await readJsonBody(c);
    const parsed = triggerReflectionInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body refleksi tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd = await deps.sessions.assertCwdAllowed(parsed.data.cwd);
    const payload = { ...parsed.data, cwd: safeCwd };
    if (parsed.data.waitForResult) {
      const state = await deps.sessions.autoLearn.runReflection(payload);
      return c.json({ scheduled: true, state: autoLearnStateSchema.parse(state) });
    }
    deps.sessions.autoLearn.scheduleReflection(payload);
    const state = await deps.sessions.autoLearn.getState(safeCwd);
    return c.json({ scheduled: true, state: autoLearnStateSchema.parse(state) }, 202);
  });

  app.post("/v1/learn/:id/review", async (c) => {
    const id = c.req.param("id");
    const body = await readJsonBody(c);
    const parsed = reviewLearningInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body review pembelajaran tidak valid", formatZodIssues(parsed.error.issues));
    }
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.autoLearn.reviewLearning(id, parsed.data, cwd);
    return c.json(autoLearnStateSchema.parse(state));
  });

  app.post("/v1/learn/patches/:patchId/review", async (c) => {
    const patchId = c.req.param("patchId");
    const body = await readJsonBody(c);
    const parsed = reviewSkillPatchInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body review patch skill tidak valid", formatZodIssues(parsed.error.issues));
    }
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.autoLearn.reviewSkillPatch(patchId, parsed.data.action, cwd);
    return c.json(autoLearnStateSchema.parse(state));
  });

  /* ---- Intelligence Tahap 5: GitHub Skill Discovery + Mandatory NVIDIA SkillSpector Gate ---- */

  app.get("/v1/skills/discovery", async (c) => {
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.skillDiscovery.getState(cwd);
    return c.json(skillDiscoveryStateSchema.parse(state));
  });

  app.put("/v1/skills/discovery/settings", async (c) => {
    const body = await readJsonBody(c);
    const parsed = updateSkillDiscoverySettingsInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError(
        "Pengaturan Skill Discovery tidak valid",
        formatZodIssues(parsed.error.issues),
      );
    }
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.skillDiscovery.updateSettings(parsed.data, cwd);
    return c.json(skillDiscoveryStateSchema.parse(state));
  });

  app.post("/v1/skills/discovery/search", async (c) => {
    const body = await readJsonBody(c);
    const parsed = discoverGitHubSkillsInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body pencarian skill tidak valid", formatZodIssues(parsed.error.issues));
    }
    if (parsed.data.cwd) await deps.sessions.assertCwdAllowed(parsed.data.cwd);
    const res = await deps.sessions.skillDiscovery.discoverSkills(parsed.data);
    return c.json(discoverGitHubSkillsResultSchema.parse(res));
  });

  app.post("/v1/skills/discovery/quarantine", async (c) => {
    const body = await readJsonBody(c);
    const parsed = quarantineSkillInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body karantina skill tidak valid", formatZodIssues(parsed.error.issues));
    }
    const rec = await deps.sessions.skillDiscovery.quarantineFromGitHub(parsed.data);
    return c.json(quarantinedSkillRecordSchema.parse(rec), 201);
  });

  app.post("/v1/skills/discovery/quarantine/:id/rescan", async (c) => {
    const id = c.req.param("id");
    const rec = await deps.sessions.skillDiscovery.rescanQuarantinedSkill(id);
    return c.json(quarantinedSkillRecordSchema.parse(rec));
  });

  app.delete("/v1/skills/discovery/quarantine/:id", async (c) => {
    const id = c.req.param("id");
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.skillDiscovery.removeQuarantinedSkill(id, cwd);
    return c.json(skillDiscoveryStateSchema.parse(state));
  });

  app.post("/v1/skills/discovery/activate", async (c) => {
    const body = await readJsonBody(c);
    const parsed = activateQuarantinedSkillInputSchema.safeParse(body);
    if (!parsed.success) {
      throw validationError("Body aktivasi skill tidak valid", formatZodIssues(parsed.error.issues));
    }
    const safeCwd = parsed.data.cwd ? await deps.sessions.assertCwdAllowed(parsed.data.cwd) : undefined;
    const res = await deps.sessions.skillDiscovery.activateQuarantinedSkill({
      ...parsed.data,
      ...(safeCwd !== undefined ? { cwd: safeCwd } : {}),
    });
    return c.json({
      installed: installedExternalSkillSchema.parse(res.installed),
      state: skillDiscoveryStateSchema.parse(res.state),
    });
  });

  app.patch("/v1/skills/discovery/installed/:id", async (c) => {
    const id = c.req.param("id");
    const body = await readJsonBody(c);
    const enabled =
      body && typeof body === "object" && typeof (body as Record<string, unknown>)["enabled"] === "boolean"
        ? ((body as Record<string, unknown>)["enabled"] as boolean)
        : null;
    if (enabled === null) {
      throw validationError("Field enabled (boolean) wajib diisi.");
    }
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.skillDiscovery.toggleInstalledSkill(id, enabled, cwd);
    return c.json(skillDiscoveryStateSchema.parse(state));
  });

  app.delete("/v1/skills/discovery/installed/:id", async (c) => {
    const id = c.req.param("id");
    const cwd = c.req.query("cwd")?.trim() || undefined;
    if (cwd) await deps.sessions.assertCwdAllowed(cwd);
    const state = await deps.sessions.skillDiscovery.uninstallSkill(id, cwd);
    return c.json(skillDiscoveryStateSchema.parse(state));
  });

  app.get("/v1/sessions/:id/history", async (c) => {
    const sessionId = c.req.param("id");
    const entries = await deps.sessions.getSessionHistory(sessionId);
    return c.json({ sessionId, entries });
  });

  app.get("/v1/sessions/:id/artifacts", (c) => {
    const sessionId = c.req.param("id");
    const result = deps.sessions.listSessionArtifacts(sessionId);
    return c.json(listSessionArtifactsResultSchema.parse(result));
  });

  app.get("/v1/sessions/:id/artifacts/content", async (c) => {
    const sessionId = c.req.param("id");
    const targetPath = c.req.query("path") ?? "";
    if (!targetPath.trim()) throw validationError("Query path wajib diisi");
    const result = await deps.sessions.readSessionArtifact(sessionId, targetPath);
    return c.json(sessionArtifactContentResultSchema.parse(result));
  });

  app.delete("/v1/sessions/:id/artifacts", (c) => {
    const sessionId = c.req.param("id");
    const targetPath = c.req.query("path") ?? "";
    if (!targetPath.trim()) throw validationError("Query path wajib diisi");
    const result = deps.sessions.deleteSessionArtifact(sessionId, targetPath);
    return c.json(listSessionArtifactsResultSchema.parse(result));
  });

  const createSseResponse = (
    signal: AbortSignal,
    subscribe: (send: (envelope: SessionEventEnvelope) => void) => () => void,
  ): Response => {
    const encoder = new TextEncoder();
    let unsubscribe: (() => void) | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (heartbeat !== undefined) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
      if (unsubscribe !== undefined) {
        unsubscribe();
        unsubscribe = undefined;
      }
      signal.removeEventListener("abort", cleanup);
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (signal.aborted) {
          cleanup();
          return;
        }
        const send = (envelope: SessionEventEnvelope) => {
          if (cleanedUp) return;
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(envelope)}\n\n`));
          } catch {
            cleanup();
          }
        };
        unsubscribe = subscribe(send);
        signal.addEventListener("abort", cleanup, { once: true });
        try {
          controller.enqueue(encoder.encode(`: connected\n\n`));
        } catch {
          cleanup();
          return;
        }
        heartbeat = setInterval(() => {
          if (cleanedUp) return;
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            cleanup();
          }
        }, 15_000);
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  };

  app.get("/v1/events", (c) =>
    createSseResponse(c.req.raw.signal, (send) => deps.sessions.subscribeAll(send)),
  );

  app.get("/v1/sessions/:id/events", (c) => {
    const sessionId = c.req.param("id");
    const queryParsed = afterSeqQuerySchema.safeParse({ afterSeq: c.req.query("afterSeq") });
    if (!queryParsed.success) {
      throw validationError("afterSeq tidak valid", formatZodIssues(queryParsed.error.issues));
    }
    const afterSeq = queryParsed.data.afterSeq;

    // Verifikasi sesi ada sebelum membuka stream (404 JSON, bukan SSE kosong).
    deps.sessions.eventLog(sessionId);

    return createSseResponse(c.req.raw.signal, (send) =>
      deps.sessions.subscribe(sessionId, send, afterSeq),
    );
  });

  app.notFound((c) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith("/v1/") || path === "/v1" || (c.req.method !== "GET" && c.req.method !== "HEAD")) {
      return c.json({ error: { code: "NOT_FOUND", message: "Route tidak ditemukan" } }, 404);
    }
    return c.json({ error: { code: "NOT_FOUND", message: "File tidak ditemukan" } }, 404);
  });

  return app;
}
