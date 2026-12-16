import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  parseCliEvent,
  type ApproveSwarmInput,
  type StartSwarmInput,
  type SwarmBudget,
  type SwarmMergeConflict,
  type SwarmRunState,
  type SwarmTaskSpec,
  type SwarmWorkerActionInput,
  type SwarmWorkerState,
} from "@claude-gui/shared";
import {
  isToolAllowedByAllowlist,
  listAgentDefinitions,
  resolveAgentModel,
} from "./agent-manager.js";
import type { CheckpointManager } from "./checkpoint-manager.js";
import type { ServerConfig } from "./config.js";
import { isRecoverableFallbackError, type ModelRouter, type UsageTracker } from "./efficiency-manager.js";
import { conflictError, notFoundError, validationError } from "./errors.js";
import { isPlanModeMutatingCall, type QualityManager } from "./quality-manager.js";
import {
  evaluateToolSafety,
  isPathInsideWorkspace,
  redactSecrets,
  type SafetyPolicyStore,
} from "./safety-policy.js";
import type { SdkEngine } from "./sdk-engine.js";
import type { EngineFactory } from "./session-manager.js";
import { LoopDetector, repairJsonString } from "./tool-reliability.js";

const execFileAsync = promisify(execFile);

const DEFAULT_SWARM_BUDGET: SwarmBudget = {
  maxRequests: 60,
  maxTokens: 600_000,
  maxDurationMs: 15 * 60 * 1000,
};

const SCRATCH_IGNORE = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  "release",
  "coverage",
  "target",
]);

function inferProvider(modelId: string | undefined): string {
  if (!modelId) return "default";
  const idx = modelId.indexOf("/");
  if (idx > 0) return modelId.slice(0, idx).toLowerCase();
  if (modelId.toLowerCase().includes("claude")) return "anthropic";
  if (modelId.toLowerCase().includes("gpt")) return "openai";
  if (modelId.toLowerCase().includes("gemini")) return "google";
  return "default";
}

function isRateLimitText(msg: string): boolean {
  return /\b(429|rate[_ -]?limit|too many requests|quota|overloaded)\b/i.test(msg);
}

async function runGit(cwd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 16 * 1024 * 1024,
      timeout: 20_000,
    });
    return { ok: true, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return { ok: false, stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
  }
}

function runGitStdin(
  cwd: string,
  args: string[],
  stdinText: string,
): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolveRun) => {
    const child = spawn("git", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (buf: Buffer) => {
      stderr += buf.toString("utf8");
    });
    child.on("error", (err) => resolveRun({ ok: false, stderr: err.message }));
    child.on("close", (code) => resolveRun({ ok: code === 0, stderr }));
    child.stdin?.write(stdinText, "utf8");
    child.stdin?.end();
  });
}

async function hasGitHead(cwd: string): Promise<boolean> {
  const res = await runGit(cwd, ["rev-parse", "--verify", "HEAD"]);
  return res.ok;
}

async function collectFilesMap(
  rootDir: string,
  relBase = "",
  out = new Map<string, Buffer>(),
): Promise<Map<string, Buffer>> {
  const entries = await readdir(rootDir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (SCRATCH_IGNORE.has(e.name)) continue;
    const abs = join(rootDir, e.name);
    const rel = relBase ? `${relBase}/${e.name}` : e.name;
    if (e.isDirectory()) {
      await collectFilesMap(abs, rel, out);
    } else if (e.isFile()) {
      const info = await stat(abs).catch(() => null);
      if (info && info.size <= 512 * 1024) {
        const buf = await readFile(abs).catch(() => null);
        if (buf) out.set(rel, buf);
      }
    }
  }
  return out;
}

interface WorkerFileChange {
  relPath: string;
  content: Buffer | null; // null berarti file dihapus
  unifiedDiff: string;
}

interface WorkerPatchBundle {
  taskId: string;
  isGitPatch: boolean;
  gitDiff: string;
  fileChanges: WorkerFileChange[];
}

interface ActiveWorkerHandle {
  engine: SdkEngine;
  cancel?: () => void;
  sandboxDir?: string;
  isGitWorktree?: boolean;
}

interface SwarmRecord {
  state: SwarmRunState;
  listeners: Set<(state: SwarmRunState) => void>;
  activeHandles: Map<string, ActiveWorkerHandle>;
  retryTimers: Set<ReturnType<typeof setTimeout>>;
  triedModels: Map<string, Set<string>>;
  patches: Map<string, WorkerPatchBundle>;
  stableSuccessStreak: number;
  inFlightByProvider: Map<string, number>;
  startedEpochMs?: number;
  scheduling: boolean;
  rescheduleRequested: boolean;
  integrated: boolean;
}

export interface SwarmManagerDeps {
  config: ServerConfig;
  createEngine: EngineFactory;
  checkpoints: CheckpointManager;
  safetyPolicies: SafetyPolicyStore;
  usageTracker: UsageTracker;
  modelRouter: ModelRouter;
  qualityManager: QualityManager;
  /** Base backoff ms untuk retry 429 (default 500ms; bisa diperkecil di test). */
  backoffBaseMs?: number;
}

/**
 * Validasi & serialisasi konflik file yang terdeteksi saat fase perencanaan DAG:
 * Bila dua tugas paralel mencantumkan expectedFile yang sama tanpa relasi dependensi,
 * tambahkan peringatan dan serialisasi tugas kedua agar menunggu tugas pertama.
 */
export function analyzeAndSerializeFileConflicts(tasks: SwarmTaskSpec[]): {
  tasks: SwarmTaskSpec[];
  warnings: string[];
} {
  const cloned = tasks.map((t) => ({
    ...t,
    dependsOn: [...new Set(t.dependsOn)],
    expectedFiles: [...new Set(t.expectedFiles.map((f) => f.trim()).filter(Boolean))],
  }));
  const warnings: string[] = [];
  const byId = new Map(cloned.map((t) => [t.id, t]));

  const dependsTransitively = (fromId: string, targetId: string, seen = new Set<string>()): boolean => {
    if (fromId === targetId) return true;
    if (seen.has(fromId)) return false;
    seen.add(fromId);
    const node = byId.get(fromId);
    if (!node) return false;
    return node.dependsOn.some((dep) => dependsTransitively(dep, targetId, seen));
  };

  for (let i = 0; i < cloned.length; i += 1) {
    for (let j = i + 1; j < cloned.length; j += 1) {
      const a = cloned[i]!;
      const b = cloned[j]!;
      const overlap = a.expectedFiles.filter((f) => b.expectedFiles.includes(f));
      if (overlap.length === 0) continue;
      if (dependsTransitively(a.id, b.id) || dependsTransitively(b.id, a.id)) continue;
      b.dependsOn.push(a.id);
      warnings.push(
        `Potensi konflik file (${overlap.join(", ")}) antara "${a.title}" dan "${b.title}" — otomatis diserialisasi.`,
      );
    }
  }

  return { tasks: cloned, warnings };
}

function defaultFallbackTasks(goal: string): SwarmTaskSpec[] {
  return [
    {
      id: "task-explore",
      title: "Eksplorasi codebase terkait",
      description: `Petakan file, simbol, dan pola yang relevan untuk tujuan: ${goal}`,
      agent: "explorer",
      dependsOn: [],
      expectedFiles: [],
    },
    {
      id: "task-implement",
      title: "Implementasi perubahan utama",
      description: `Implementasikan perubahan minimal dan bersih untuk tujuan: ${goal}`,
      agent: "coder",
      dependsOn: ["task-explore"],
      expectedFiles: [],
    },
    {
      id: "task-review",
      title: "Review kualitas & edge case",
      description: `Tinjau perubahan terbaru terhadap tujuan "${goal}" dan soroti potensi bug atau regresi.`,
      agent: "reviewer",
      dependsOn: ["task-implement"],
      expectedFiles: [],
    },
  ];
}

export class SwarmManager {
  private readonly swarms = new Map<string, SwarmRecord>();
  private readonly deps: SwarmManagerDeps;
  private readonly backoffBaseMs: number;

  constructor(deps: SwarmManagerDeps) {
    this.deps = deps;
    this.backoffBaseMs = deps.backoffBaseMs ?? 500;
  }

  listSwarms(sessionId?: string): SwarmRunState[] {
    const all = [...this.swarms.values()].map((r) => this.snapshot(r));
    if (!sessionId) return all.reverse();
    return all.filter((s) => s.sessionId === sessionId).reverse();
  }

  getSwarm(swarmId: string): SwarmRunState {
    const rec = this.getRecord(swarmId);
    return this.snapshot(rec);
  }

  subscribe(swarmId: string, listener: (state: SwarmRunState) => void): () => void {
    const rec = this.getRecord(swarmId);
    rec.listeners.add(listener);
    try {
      listener(this.snapshot(rec));
    } catch {
      // abaikan
    }
    return () => {
      rec.listeners.delete(listener);
    };
  }

  async startSwarm(cwd: string, input: StartSwarmInput): Promise<SwarmRunState> {
    const swarmId = randomUUID();
    const maxConcurrency = Math.max(1, Math.min(8, input.maxConcurrency ?? 3));
    const approvalMode = input.approvalMode ?? "confirm";
    const budget: SwarmBudget = {
      maxRequests: input.budget?.maxRequests ?? DEFAULT_SWARM_BUDGET.maxRequests,
      maxTokens: input.budget?.maxTokens ?? DEFAULT_SWARM_BUDGET.maxTokens,
      maxDurationMs: input.budget?.maxDurationMs ?? DEFAULT_SWARM_BUDGET.maxDurationMs,
    };

    const rawTasks =
      input.tasks && input.tasks.length > 0
        ? input.tasks
        : await this.planTasksWithOrchestrator(cwd, input.goal);
    const { tasks, warnings } = analyzeAndSerializeFileConflicts(rawTasks);

    const workers: SwarmWorkerState[] = tasks.map((t) => ({
      taskId: t.id,
      title: t.title,
      description: t.description,
      agent: t.agent,
      dependsOn: [...t.dependsOn],
      expectedFiles: [...t.expectedFiles],
      ...(t.acceptanceCheck !== undefined ? { acceptanceCheck: t.acceptanceCheck } : {}),
      status: "queued",
      elapsedMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      requests: 0,
      retries: 0,
      filesTouched: [],
      logs: [],
    }));

    const state: SwarmRunState = {
      swarmId,
      sessionId: input.sessionId,
      cwd: resolve(cwd),
      goal: input.goal.trim(),
      status: approvalMode === "auto-approve" ? "running" : "awaiting_approval",
      approvalMode,
      createdAt: new Date().toISOString(),
      elapsedMs: 0,
      maxConcurrency,
      currentConcurrency: maxConcurrency,
      rateLimitHits: 0,
      budget,
      budgetUsed: { requests: 0, tokens: 0 },
      fileConflictWarnings: warnings,
      mergeConflicts: [],
      workers,
      combinedDiff: "",
      verification: null,
    };

    const rec: SwarmRecord = {
      state,
      listeners: new Set(),
      activeHandles: new Map(),
      retryTimers: new Set(),
      triedModels: new Map(),
      patches: new Map(),
      stableSuccessStreak: 0,
      inFlightByProvider: new Map(),
      scheduling: false,
      rescheduleRequested: false,
      integrated: false,
    };
    this.swarms.set(swarmId, rec);
    this.emit(rec);

    if (approvalMode === "auto-approve") {
      await this.launchExecution(rec);
    }

    return this.snapshot(rec);
  }

  async approveSwarm(swarmId: string, input: ApproveSwarmInput = {}): Promise<SwarmRunState> {
    const rec = this.getRecord(swarmId);
    if (rec.state.status !== "awaiting_approval") {
      throw conflictError(`Swarm tidak dalam status menunggu persetujuan (status=${rec.state.status}).`);
    }
    if (input.maxConcurrency !== undefined) {
      rec.state.maxConcurrency = Math.max(1, Math.min(8, input.maxConcurrency));
      rec.state.currentConcurrency = rec.state.maxConcurrency;
    }
    if (input.tasks && input.tasks.length > 0) {
      const { tasks, warnings } = analyzeAndSerializeFileConflicts(input.tasks);
      rec.state.fileConflictWarnings = warnings;
      rec.state.workers = tasks.map((t) => ({
        taskId: t.id,
        title: t.title,
        description: t.description,
        agent: t.agent,
        dependsOn: [...t.dependsOn],
        expectedFiles: [...t.expectedFiles],
        ...(t.acceptanceCheck !== undefined ? { acceptanceCheck: t.acceptanceCheck } : {}),
        status: "queued",
        elapsedMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        requests: 0,
        retries: 0,
        filesTouched: [],
        logs: [],
      }));
    }
    await this.launchExecution(rec);
    return this.snapshot(rec);
  }

  async controlSwarm(
    swarmId: string,
    input: {
      action: "pause" | "resume" | "stop" | "undo" | "concurrency";
      maxConcurrency?: number;
    },
  ): Promise<SwarmRunState> {
    const rec = this.getRecord(swarmId);

    if (input.action === "concurrency" && input.maxConcurrency !== undefined) {
      const next = Math.max(1, Math.min(8, Math.round(input.maxConcurrency)));
      rec.state.maxConcurrency = next;
      rec.state.currentConcurrency = Math.min(rec.state.currentConcurrency, next);
      if (rec.state.rateLimitHits === 0) rec.state.currentConcurrency = next;
      this.emit(rec);
      void this.scheduleReadyWorkers(rec);
      return this.snapshot(rec);
    }

    if (input.action === "pause") {
      if (rec.state.status === "running") {
        rec.state.status = "paused";
        for (const w of rec.state.workers) {
          if (w.status === "queued") w.status = "paused";
        }
        this.emit(rec);
      }
      return this.snapshot(rec);
    }

    if (input.action === "resume") {
      if (rec.state.status === "paused") {
        delete rec.state.budgetPausedReason;
        rec.state.status = "running";
        for (const w of rec.state.workers) {
          if (w.status === "paused") w.status = "queued";
        }
        this.emit(rec);
        void this.scheduleReadyWorkers(rec);
      }
      return this.snapshot(rec);
    }

    if (input.action === "stop") {
      this.haltSwarmImmediately(rec);
      return this.snapshot(rec);
    }

    // action === "undo": hentikan swarm lalu pulihkan checkpoint pre-swarm!
    this.haltSwarmImmediately(rec);
    const cpId = rec.state.preSwarmCheckpointId;
    if (!cpId) {
      throw validationError("Swarm ini tidak memiliki checkpoint pre-swarm untuk di-undo.");
    }
    await this.deps.checkpoints.restoreCheckpoint({
      sessionId: rec.state.sessionId,
      cwd: rec.state.cwd,
      checkpointId: cpId,
    });
    rec.state.finalSummary = `Perubahan swarm dibatalkan dan workspace dipulihkan ke checkpoint ${cpId.slice(0, 8)}.`;
    this.emit(rec);
    return this.snapshot(rec);
  }

  async controlWorker(
    swarmId: string,
    taskId: string,
    input: SwarmWorkerActionInput,
  ): Promise<SwarmRunState> {
    const rec = this.getRecord(swarmId);
    const worker = rec.state.workers.find((w) => w.taskId === taskId);
    if (!worker) throw notFoundError(`Worker "${taskId}" tidak ditemukan di swarm.`);

    if (input.action === "pause") {
      if (worker.status === "queued" || worker.status === "waiting") {
        worker.status = "paused";
        worker.logs.push("[control] Worker dijeda oleh pengguna.");
        this.emit(rec);
      }
      return this.snapshot(rec);
    }

    if (input.action === "resume") {
      if (worker.status === "paused") {
        worker.status = "queued";
        worker.logs.push("[control] Worker dilanjutkan.");
        if (rec.state.status === "paused") rec.state.status = "running";
        this.emit(rec);
        void this.scheduleReadyWorkers(rec);
      }
      return this.snapshot(rec);
    }

    if (input.action === "stop") {
      const handle = rec.activeHandles.get(taskId);
      if (handle) {
        rec.activeHandles.delete(taskId);
        this.releaseProvider(rec, worker.provider);
        try {
          handle.engine.stop();
        } catch {
          // abaikan
        }
        handle.cancel?.();
        void this.cleanupWorkerSandbox(rec.state.cwd, handle);
      }
      worker.status = "cancelled";
      worker.finishedAt = new Date().toISOString();
      worker.logs.push("[control] Worker dihentikan oleh pengguna.");
      this.blockDependents(rec, taskId);
      this.emit(rec);
      void this.scheduleReadyWorkers(rec);
      return this.snapshot(rec);
    }

    if (input.action === "reassign") {
      if (input.model && input.model.trim()) {
        worker.model = input.model.trim();
        worker.provider = inferProvider(worker.model);
        worker.logs.push(`[control] Model dialihkan ke ${worker.model}.`);
        this.emit(rec);
      }
      return this.snapshot(rec);
    }

    // action === "retry"
    const existing = rec.activeHandles.get(taskId);
    if (existing) {
      rec.activeHandles.delete(taskId);
      this.releaseProvider(rec, worker.provider);
      try {
        existing.engine.stop();
      } catch {
        // abaikan
      }
      existing.cancel?.();
      void this.cleanupWorkerSandbox(rec.state.cwd, existing);
    }
    if (input.model && input.model.trim()) {
      worker.model = input.model.trim();
      worker.provider = inferProvider(worker.model);
    }
    worker.retries = 0;
    worker.status = "queued";
    delete worker.error;
    delete worker.finishedAt;
    worker.logs.push("[control] Menjalankan ulang worker…");
    // Unblock dependents that were blocked by this task
    for (const w of rec.state.workers) {
      if (w.status === "blocked" && w.dependsOn.includes(taskId)) {
        w.status = "queued";
        delete w.error;
      }
    }
    if (rec.state.status === "failed" || rec.state.status === "completed" || rec.state.status === "cancelled") {
      rec.state.status = "running";
      rec.integrated = false;
    }
    this.emit(rec);
    void this.scheduleReadyWorkers(rec);
    return this.snapshot(rec);
  }

  /**
   * Hentikan seluruh swarm yang aktif untuk sebuah session (dipanggil saat Stop global!).
   */
  stopSwarmsForSession(sessionId: string): void {
    for (const rec of this.swarms.values()) {
      if (rec.state.sessionId === sessionId) {
        if (rec.state.status === "running" || rec.state.status === "paused" || rec.state.status === "integrating") {
          this.haltSwarmImmediately(rec);
        }
      }
    }
  }

  private haltSwarmImmediately(rec: SwarmRecord): void {
    for (const timer of rec.retryTimers) clearTimeout(timer);
    rec.retryTimers.clear();
    for (const [taskId, handle] of [...rec.activeHandles.entries()]) {
      rec.activeHandles.delete(taskId);
      try {
        handle.engine.stop();
      } catch {
        // abaikan
      }
      handle.cancel?.();
      void this.cleanupWorkerSandbox(rec.state.cwd, handle);
    }
    rec.inFlightByProvider.clear();
    this.deps.qualityManager.killActiveProcesses(rec.state.cwd);
    for (const w of rec.state.workers) {
      if (w.status === "running" || w.status === "queued" || w.status === "waiting" || w.status === "paused") {
        w.status = "cancelled";
        w.finishedAt = new Date().toISOString();
        w.logs.push("[stop] Dihentikan oleh Stop All.");
      }
    }
    rec.state.status = "cancelled";
    rec.state.finishedAt = new Date().toISOString();
    if (rec.startedEpochMs !== undefined) {
      rec.state.elapsedMs = Date.now() - rec.startedEpochMs;
    }
    this.emit(rec);
  }

  private async planTasksWithOrchestrator(cwd: string, goal: string): Promise<SwarmTaskSpec[]> {
    const strongModel = await resolveAgentModel("strong", this.deps.modelRouter).catch(() => undefined);
    const { agents } = await listAgentDefinitions(cwd, this.deps.config).catch(() => ({
      agents: [],
    }));
    const agentList =
      agents.map((a) => `- ${a.name}: ${a.description}`).join("\n") ||
      "- explorer\n- planner\n- coder\n- reviewer\n- tester";

    const rawText = await new Promise<string>((resolvePlan) => {
      let text = "";
      let settled = false;
      let engine: SdkEngine | null = null;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          engine?.stop();
        } catch {
          // abaikan
        }
        resolvePlan(text);
      };
      const timer = setTimeout(done, 25_000);
      try {
        engine = this.deps.createEngine(
          {
            cwd,
            permissionMode: "plan",
            ...(strongModel !== undefined ? { model: strongModel } : {}),
            systemPrompt: `You are a Swarm DAG Orchestrator. Decompose the user's goal into 2 to 6 concrete subtasks. Available agents:\n${agentList}\nReply ONLY with valid JSON object: {"tasks":[{"id":"task-1","title":"...","description":"...","agent":"explorer|coder|reviewer|tester","dependsOn":[],"expectedFiles":["path"],"acceptanceCheck":"..."}]}. Keep independent tasks parallel (empty dependsOn).`,
          },
          {
            onMessage: (rawMsg) => {
              const ev = parseCliEvent(rawMsg);
              if (ev.type === "stream_event" && ev.event.type === "content_block_delta" && ev.event.delta.type === "text_delta") {
                text += ev.event.delta.text;
              } else if (ev.type === "assistant" && !text) {
                for (const b of ev.message.content) {
                  if (b.type === "text") text += b.text;
                }
              } else if (ev.type === "result") {
                done();
              }
            },
            onError: () => done(),
            onDone: () => done(),
            onPermissionRequest: (_ctx, respond) => {
              respond({ behavior: "deny", message: "Orchestrator bersifat read-only." });
            },
          },
        );
        engine.start();
        engine.pushUserText(`Goal: ${goal}`);
      } catch {
        done();
      }
    });

    const parsed = repairJsonString(rawText);
    const candidateArr = parsed && Array.isArray(parsed["tasks"]) ? parsed["tasks"] : null;
    if (!candidateArr || candidateArr.length === 0) {
      return defaultFallbackTasks(goal);
    }

    const validTasks: SwarmTaskSpec[] = [];
    for (let i = 0; i < candidateArr.length && i < 8; i += 1) {
      const item = candidateArr[i] as Record<string, unknown> | null;
      if (!item || typeof item !== "object") continue;
      const id =
        typeof item["id"] === "string" && item["id"].trim() !== ""
          ? item["id"].trim()
          : `task-${i + 1}`;
      const title =
        typeof item["title"] === "string" && item["title"].trim() !== ""
          ? item["title"].trim()
          : `Tugas ${i + 1}`;
      const description =
        typeof item["description"] === "string" && item["description"].trim() !== ""
          ? item["description"].trim()
          : title;
      const agent =
        typeof item["agent"] === "string" && item["agent"].trim() !== ""
          ? item["agent"].trim()
          : "coder";
      const dependsOn = Array.isArray(item["dependsOn"])
        ? item["dependsOn"].filter((d): d is string => typeof d === "string" && d.trim() !== "")
        : [];
      const expectedFiles = Array.isArray(item["expectedFiles"])
        ? item["expectedFiles"].filter((f): f is string => typeof f === "string" && f.trim() !== "")
        : [];
      const acceptanceCheck =
        typeof item["acceptanceCheck"] === "string" && item["acceptanceCheck"].trim() !== ""
          ? item["acceptanceCheck"].trim()
          : undefined;
      validTasks.push({
        id,
        title,
        description,
        agent,
        dependsOn,
        expectedFiles,
        ...(acceptanceCheck !== undefined ? { acceptanceCheck } : {}),
      });
    }

    return validTasks.length > 0 ? validTasks : defaultFallbackTasks(goal);
  }

  private async launchExecution(rec: SwarmRecord): Promise<void> {
    rec.state.status = "running";
    rec.startedEpochMs = Date.now();
    rec.state.startedAt = new Date().toISOString();

    // Ambil checkpoint F01 sebelum swarm berjalan agar "Undo Swarm" selalu tersedia!
    if (existsSync(rec.state.cwd)) {
      try {
        const cp = await this.deps.checkpoints.createCheckpoint({
          sessionId: rec.state.sessionId,
          cwd: rec.state.cwd,
          turnIndex: 0,
          prompt: `[Swarm] ${rec.state.goal.slice(0, 120)}`,
        });
        rec.state.preSwarmCheckpointId = cp.checkpointId;
      } catch {
        // abaikan bila folder tidak mendukung snapshot
      }
    }

    this.emit(rec);
    void this.scheduleReadyWorkers(rec);
  }

  private async pickModelForWorker(
    rec: SwarmRecord,
    worker: SwarmWorkerState,
    defaultModelHint?: string,
  ): Promise<{ model?: string; provider: string }> {
    const tried = rec.triedModels.get(worker.taskId) ?? new Set<string>();
    const routingState = await this.deps.modelRouter.getState();
    const combo = routingState.config.comboOrder;

    // Jika user sudah manual reassign dan belum dicoba, hormati
    if (worker.model && !tried.has(worker.model)) {
      return { model: worker.model, provider: inferProvider(worker.model) };
    }

    // Sebar worker lintas provider dalam combo (pilih provider sehat dengan beban in-flight terkecil!)
    if (combo.length > 0) {
      const candidates = combo
        .filter((m) => !tried.has(m))
        .map((m) => {
          const prov = inferProvider(m);
          const inFlight = rec.inFlightByProvider.get(prov) ?? 0;
          const profile = routingState.profiles.find((p) => p.modelId === m);
          const cooledDown =
            profile?.cooldownUntil !== undefined && Date.parse(profile.cooldownUntil) > Date.now();
          return { model: m, provider: prov, inFlight, cooledDown };
        })
        .sort((a, b) => {
          if (a.cooledDown !== b.cooledDown) return a.cooledDown ? 1 : -1;
          return a.inFlight - b.inFlight;
        });

      const best = candidates[0];
      if (best) {
        return { model: best.model, provider: best.provider };
      }
    }

    const fallback = await resolveAgentModel(defaultModelHint, this.deps.modelRouter);
    return {
      ...(fallback !== undefined ? { model: fallback } : {}),
      provider: inferProvider(fallback),
    };
  }

  private releaseProvider(rec: SwarmRecord, provider?: string): void {
    if (!provider) return;
    const cur = rec.inFlightByProvider.get(provider) ?? 0;
    if (cur <= 1) rec.inFlightByProvider.delete(provider);
    else rec.inFlightByProvider.set(provider, cur - 1);
  }

  private blockDependents(rec: SwarmRecord, failedTaskId: string): void {
    const queue = [failedTaskId];
    const visited = new Set<string>(queue);
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const w of rec.state.workers) {
        if (w.dependsOn.includes(id) && !visited.has(w.taskId)) {
          visited.add(w.taskId);
          if (w.status === "queued" || w.status === "waiting" || w.status === "paused") {
            w.status = "blocked";
            w.error = `Diblokir karena dependensi "${id}" gagal atau dibatalkan.`;
            w.logs.push(`[dag] ${w.error}`);
          }
          queue.push(w.taskId);
        }
      }
    }
  }

  private async scheduleReadyWorkers(rec: SwarmRecord): Promise<void> {
    if (rec.scheduling) {
      rec.rescheduleRequested = true;
      return;
    }
    if (rec.state.status !== "running") return;
    rec.scheduling = true;

    try {
      // Cek budget global
      const elapsed = rec.startedEpochMs ? Date.now() - rec.startedEpochMs : 0;
      rec.state.elapsedMs = elapsed;
      if (
        rec.state.budgetUsed.requests >= rec.state.budget.maxRequests ||
        rec.state.budgetUsed.tokens >= rec.state.budget.maxTokens ||
        elapsed >= rec.state.budget.maxDurationMs
      ) {
        rec.state.status = "paused";
        rec.state.budgetPausedReason =
          "Batas budget global swarm (request/token/waktu) tercapai. Ringkasan sementara tersedia; Anda dapat melanjutkan atau menghentikan.";
        this.emit(rec);
        return;
      }

      const byId = new Map(rec.state.workers.map((w) => [w.taskId, w]));
      const runningCount = rec.state.workers.filter((w) => w.status === "running").length;
      let slots = Math.max(0, rec.state.currentConcurrency - runningCount);

      if (slots > 0) {
        const ready = rec.state.workers.filter((w) => {
          if (w.status !== "queued") return false;
          return w.dependsOn.every((depId) => byId.get(depId)?.status === "done");
        });

        for (const worker of ready) {
          if (slots <= 0 || rec.state.status !== "running") break;
          slots -= 1;
          void this.runWorker(rec, worker);
        }
      }

      // Cek apakah semua worker selesai (tidak ada running, queued, waiting, paused)
      const hasPending = rec.state.workers.some(
        (w) =>
          w.status === "running" ||
          w.status === "queued" ||
          w.status === "waiting" ||
          w.status === "paused",
      );
      if (!hasPending && rec.activeHandles.size === 0 && !rec.integrated && rec.state.status === "running") {
        rec.integrated = true;
        void this.integrateAndFinalize(rec);
      }
    } finally {
      rec.scheduling = false;
      if (rec.rescheduleRequested) {
        rec.rescheduleRequested = false;
        void this.scheduleReadyWorkers(rec);
      }
    }
  }

  private async prepareWorkerSandbox(
    cwd: string,
    isEditingAgent: boolean,
  ): Promise<{ runCwd: string; sandboxDir?: string; isGitWorktree: boolean; baseSnapshot?: Map<string, Buffer> }> {
    if (!isEditingAgent || !existsSync(cwd)) {
      return { runCwd: cwd, isGitWorktree: false };
    }
    if (await hasGitHead(cwd)) {
      const wtDir = join(tmpdir(), `claude-swarm-wt-${randomUUID().slice(0, 8)}`);
      const added = await runGit(cwd, ["worktree", "add", "--detach", wtDir, "HEAD"]);
      if (added.ok) {
        return { runCwd: wtDir, sandboxDir: wtDir, isGitWorktree: true };
      }
    }
    // Fallback folder non-git: salin ke scratch dir terisolasi
    const scratchDir = join(tmpdir(), `claude-swarm-scratch-${randomUUID().slice(0, 8)}`);
    await mkdir(scratchDir, { recursive: true });
    const baseSnapshot = await collectFilesMap(cwd);
    await cp(cwd, scratchDir, {
      recursive: true,
      filter: (src) => {
        const rel = relative(cwd, src);
        if (!rel) return true;
        const first = rel.split(/[\\/]/)[0] ?? "";
        return !SCRATCH_IGNORE.has(first);
      },
    }).catch(() => undefined);
    return { runCwd: scratchDir, sandboxDir: scratchDir, isGitWorktree: false, baseSnapshot };
  }

  private async extractWorkerChanges(
    sandbox: { runCwd: string; sandboxDir?: string; isGitWorktree: boolean; baseSnapshot?: Map<string, Buffer> },
    taskId: string,
  ): Promise<WorkerPatchBundle | null> {
    if (!sandbox.sandboxDir) return null;

    if (sandbox.isGitWorktree) {
      const [statusRes, diffRes] = await Promise.all([
        runGit(sandbox.runCwd, ["status", "--porcelain=v1", "-uall"]),
        runGit(sandbox.runCwd, ["diff", "HEAD"]),
      ]);
      const changes: WorkerFileChange[] = [];
      let combinedDiff = diffRes.stdout.trim();

      for (const rawLine of statusRes.stdout.split("\n")) {
        if (rawLine.length < 4) continue;
        const xy = rawLine.slice(0, 2);
        const relPath = rawLine.slice(3).trim().replace(/^"|"$/g, "");
        if (!relPath) continue;
        const abs = join(sandbox.runCwd, relPath);
        if (xy.includes("D")) {
          changes.push({ relPath, content: null, unifiedDiff: "" });
        } else if (existsSync(abs)) {
          const content = await readFile(abs).catch(() => null);
          let fileDiff = "";
          if (xy === "??" && content && !content.subarray(0, 4096).includes(0)) {
            const lines = content.toString("utf8").split("\n");
            fileDiff = [
              `diff --git a/${relPath} b/${relPath}`,
              "new file mode 100644",
              "--- /dev/null",
              `+++ b/${relPath}`,
              `@@ -0,0 +1,${lines.length} @@`,
              ...lines.map((l) => `+${l}`),
            ].join("\n");
            combinedDiff = combinedDiff ? `${combinedDiff}\n${fileDiff}` : fileDiff;
          } else {
            fileDiff = (await runGit(sandbox.runCwd, ["diff", "HEAD", "--", relPath])).stdout;
          }
          changes.push({ relPath, content, unifiedDiff: fileDiff });
        }
      }

      if (changes.length === 0 && !combinedDiff) return null;
      return { taskId, isGitPatch: true, gitDiff: combinedDiff, fileChanges: changes };
    }

    // Non-git scratch diff
    const afterMap = await collectFilesMap(sandbox.runCwd);
    const beforeMap = sandbox.baseSnapshot ?? new Map<string, Buffer>();
    const changes: WorkerFileChange[] = [];
    const diffParts: string[] = [];

    for (const [relPath, buf] of afterMap.entries()) {
      const prev = beforeMap.get(relPath);
      if (prev && prev.equals(buf)) continue;
      const lines = buf.toString("utf8").split("\n");
      const fileDiff = `--- ${prev ? `a/${relPath}` : "/dev/null"}\n+++ b/${relPath}\n${lines.map((l) => `+${l}`).join("\n")}`;
      diffParts.push(fileDiff);
      changes.push({ relPath, content: buf, unifiedDiff: fileDiff });
    }
    for (const relPath of beforeMap.keys()) {
      if (!afterMap.has(relPath)) {
        changes.push({ relPath, content: null, unifiedDiff: `--- a/${relPath}\n+++ /dev/null\n` });
        diffParts.push(`--- a/${relPath}\n+++ /dev/null`);
      }
    }

    if (changes.length === 0) return null;
    return {
      taskId,
      isGitPatch: false,
      gitDiff: diffParts.join("\n\n"),
      fileChanges: changes,
    };
  }

  private async cleanupWorkerSandbox(mainCwd: string, handle: ActiveWorkerHandle): Promise<void> {
    if (!handle.sandboxDir) return;
    if (handle.isGitWorktree) {
      await runGit(mainCwd, ["worktree", "remove", "--force", handle.sandboxDir]);
    }
    await rm(handle.sandboxDir, { recursive: true, force: true }).catch(() => undefined);
  }

  private async runWorker(rec: SwarmRecord, worker: SwarmWorkerState): Promise<void> {
    if (rec.state.status !== "running") return;
    worker.status = "running";
    worker.startedAt = worker.startedAt ?? new Date().toISOString();
    worker.currentAction = "Menyiapkan sandbox…";
    const t0 = Date.now();

    const { agents } = await listAgentDefinitions(rec.state.cwd, this.deps.config).catch(() => ({
      agents: [],
    }));
    const agentDef =
      agents.find((a) => a.name.toLowerCase() === worker.agent.toLowerCase()) ??
      agents.find((a) => a.name === "coder") ?? {
        name: worker.agent,
        description: worker.title,
        tools: ["read", "grep", "glob", "ls", "edit", "write", "shell"],
        maxTurns: 15,
        source: "built-in" as const,
        systemPrompt: "You are a Swarm worker agent. Complete your assigned task concisely.",
      };

    const isEditingAgent = agentDef.tools.some((t) =>
      ["edit", "write", "shell", "bash", "*", "all"].includes(t.trim().toLowerCase()),
    );

    const chosen = await this.pickModelForWorker(rec, worker, agentDef.model);
    worker.model = chosen.model;
    worker.provider = chosen.provider;
    rec.inFlightByProvider.set(
      chosen.provider,
      (rec.inFlightByProvider.get(chosen.provider) ?? 0) + 1,
    );
    if (chosen.model) {
      const set = rec.triedModels.get(worker.taskId) ?? new Set<string>();
      set.add(chosen.model);
      rec.triedModels.set(worker.taskId, set);
    }

    worker.requests += 1;
    rec.state.budgetUsed.requests += 1;
    worker.logs.push(
      `[start] Agent "${agentDef.name}" mulai dengan model ${chosen.model ?? "default"} (provider: ${chosen.provider})`,
    );
    this.emit(rec);

    const sandbox = await this.prepareWorkerSandbox(rec.state.cwd, isEditingAgent);
    if (rec.state.status !== "running") {
      this.releaseProvider(rec, chosen.provider);
      await this.cleanupWorkerSandbox(rec.state.cwd, {
        engine: { start() {}, pushUserText() {}, stop() {} },
        ...(sandbox.sandboxDir ? { sandboxDir: sandbox.sandboxDir } : {}),
        isGitWorktree: sandbox.isGitWorktree,
      });
      return;
    }

    const loopDetector = new LoopDetector();
    const pendingInputs = new Map<string, { name: string; input: Record<string, unknown> }>();

    const depContext = worker.dependsOn
      .map((depId) => {
        const d = rec.state.workers.find((w) => w.taskId === depId);
        return d?.summary ? `[Hasil ${d.title}]: ${d.summary.slice(0, 500)}` : "";
      })
      .filter(Boolean)
      .join("\n");

    const promptBody = [
      `Swarm Goal: ${rec.state.goal}`,
      `Assigned Task (${worker.taskId}): ${worker.title}`,
      worker.description,
      worker.expectedFiles.length > 0 ? `Expected files: ${worker.expectedFiles.join(", ")}` : "",
      worker.acceptanceCheck ? `Acceptance check: ${worker.acceptanceCheck}` : "",
      depContext ? `Context from completed dependencies:\n${depContext}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const outcome = await new Promise<{
      ok: boolean;
      summary: string;
      error?: string;
      rateLimited: boolean;
    }>((resolveWorker) => {
      let settled = false;
      let textOut = "";
      let turns = 0;

      const finish = (ok: boolean, error?: string, rateLimited = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const h = rec.activeHandles.get(worker.taskId);
        if (h) {
          rec.activeHandles.delete(worker.taskId);
          try {
            h.engine.stop();
          } catch {
            // abaikan
          }
        }
        resolveWorker({
          ok,
          summary: redactSecrets(textOut.trim() || (ok ? "Selesai." : error ?? "Worker gagal.")).slice(0, 1200),
          ...(error !== undefined ? { error: redactSecrets(error).slice(0, 400) } : {}),
          rateLimited,
        });
      };

      const timer = setTimeout(() => finish(false, "Worker timeout (90s)", false), 90_000);

      const engine = this.deps.createEngine(
        {
          cwd: sandbox.runCwd,
          permissionMode: isEditingAgent ? "acceptEdits" : "plan",
          ...(chosen.model !== undefined ? { model: chosen.model } : {}),
          systemPrompt: agentDef.systemPrompt,
        },
        {
          onMessage: (rawMsg) => {
            const ev = parseCliEvent(rawMsg);
            if (ev.type === "stream_event" && ev.event.type === "content_block_delta" && ev.event.delta.type === "text_delta") {
              textOut += ev.event.delta.text;
            } else if (ev.type === "assistant") {
              turns += 1;
              for (const b of ev.message.content) {
                if (b.type === "text" && !textOut) {
                  textOut += b.text;
                } else if (b.type === "tool_use") {
                  const inp = b.input as Record<string, unknown>;
                  pendingInputs.set(b.id, { name: b.name, input: inp });
                  loopDetector.recordToolUse(b.name, inp);
                  worker.currentAction = `Tool: ${b.name}`;
                  worker.logs.push(`[tool] ${b.name}`);
                  if (typeof inp["file_path"] === "string" && !worker.filesTouched.includes(inp["file_path"])) {
                    worker.filesTouched.push(inp["file_path"]);
                  }
                  this.emit(rec);
                }
              }
              if (turns >= agentDef.maxTurns) {
                finish(true);
              }
            } else if (ev.type === "user") {
              for (const b of ev.message.content) {
                if (b.type !== "tool_result") continue;
                const meta = pendingInputs.get(b.tool_use_id);
                pendingInputs.delete(b.tool_use_id);
                if (meta) {
                  const alert = loopDetector.recordToolResult({
                    toolName: meta.name,
                    toolInput: meta.input,
                    isError: Boolean(b.is_error),
                    resultText: typeof b.content === "string" ? b.content : JSON.stringify(b.content),
                    maxRepeatErrors: 3,
                  });
                  if (alert) {
                    worker.logs.push(`[loop] ${alert.reason}`);
                    finish(false, `Loop terdeteksi: ${alert.reason}`, false);
                    return;
                  }
                }
              }
            } else if (ev.type === "result") {
              const inTok = ev.usage?.input_tokens ?? 0;
              const outTok = ev.usage?.output_tokens ?? 0;
              worker.inputTokens += inTok;
              worker.outputTokens += outTok;
              rec.state.budgetUsed.tokens += inTok + outTok;
              if (ev.is_error) {
                const statusStr =
                  ev.api_error_status !== undefined && ev.api_error_status !== null
                    ? String(ev.api_error_status)
                    : undefined;
                const msg = ev.result ?? statusStr ?? "Worker returned error";
                finish(false, msg, isRateLimitText(msg));
              } else {
                if (!textOut && ev.result) textOut = ev.result;
                finish(true);
              }
            } else if (ev.type === "unknown" && ev.type_raw === "result" && ev.raw && typeof ev.raw === "object") {
              const rawObj = ev.raw as Record<string, unknown>;
              const rawResult = typeof rawObj["result"] === "string" ? rawObj["result"] : undefined;
              const rawApiErr =
                typeof rawObj["api_error_status"] === "string" || typeof rawObj["api_error_status"] === "number"
                  ? String(rawObj["api_error_status"])
                  : undefined;
              const rawErr =
                rawResult ??
                rawApiErr ??
                (typeof rawObj["subtype"] === "string" ? rawObj["subtype"] : "Worker error");
              const isErr = Boolean(rawObj["is_error"]) || (typeof rawObj["subtype"] === "string" && rawObj["subtype"].startsWith("error"));
              if (isErr) {
                finish(false, rawErr, isRateLimitText(rawErr));
              } else {
                if (!textOut && rawResult) textOut = rawResult;
                finish(true);
              }
            }
          },
          onError: (err) => {
            const msg = err instanceof Error ? err.message : String(err ?? "Worker error");
            finish(false, msg, isRateLimitText(msg));
          },
          onDone: () => {
            finish(textOut.trim().length > 0);
          },
          onPermissionRequest: (ctx, respond) => {
            if (!isToolAllowedByAllowlist(ctx.toolName, agentDef.tools)) {
              respond({ behavior: "deny", message: `Tool "${ctx.toolName}" di luar allowlist agent.` });
              return;
            }
            if (!isEditingAgent && isPlanModeMutatingCall(ctx.toolName, ctx.input)) {
              respond({ behavior: "deny", message: "Worker bersifat read-only." });
              return;
            }
            void this.deps.safetyPolicies
              .getPolicy(rec.state.cwd)
              .then((policy) => {
                const verdict = evaluateToolSafety(sandbox.runCwd, ctx.toolName, ctx.input, policy);
                if (verdict.decision === "deny" || verdict.forceAsk) {
                  respond({ behavior: "deny", message: verdict.reason ?? "Diblokir kebijakan keamanan." });
                } else {
                  respond({ behavior: "allow" });
                }
              })
              .catch(() => respond({ behavior: "deny", message: "Policy error" }));
          },
          preToolUseGuard: async (toolName, toolInput) => {
            if (!isToolAllowedByAllowlist(toolName, agentDef.tools)) {
              return {
                decision: "deny",
                actionClass: "write",
                reason: `Tool "${toolName}" di luar allowlist agent "${agentDef.name}".`,
              };
            }
            if (!isEditingAgent && isPlanModeMutatingCall(toolName, toolInput)) {
              return {
                decision: "deny",
                actionClass: "write",
                reason: `Worker "${agentDef.name}" bersifat read-only.`,
              };
            }
            const policy = await this.deps.safetyPolicies.getPolicy(rec.state.cwd);
            const verdict = evaluateToolSafety(sandbox.runCwd, toolName, toolInput, policy);
            if (verdict.decision === "deny" || verdict.forceAsk) {
              return { ...verdict, decision: "deny", suppressAlwaysAllow: true };
            }
            return verdict;
          },
        },
      );

      rec.activeHandles.set(worker.taskId, {
        engine,
        cancel: () => finish(false, "Dihentikan.", false),
        ...(sandbox.sandboxDir ? { sandboxDir: sandbox.sandboxDir } : {}),
        isGitWorktree: sandbox.isGitWorktree,
      });
      worker.currentAction = "Berjalan…";
      this.emit(rec);
      engine.start();
      engine.pushUserText(redactSecrets(promptBody));
    });

    this.releaseProvider(rec, chosen.provider);
    worker.elapsedMs += Date.now() - t0;

    // Jika swarm sudah dibatalkan saat worker berjalan, bersihkan sandbox & keluar
    const currentSwarmStatus: string = rec.state.status;
    const currentWorkerStatus: string = worker.status;
    if (currentSwarmStatus === "cancelled" || currentWorkerStatus === "cancelled") {
      await this.cleanupWorkerSandbox(rec.state.cwd, {
        engine: { start() {}, pushUserText() {}, stop() {} },
        ...(sandbox.sandboxDir ? { sandboxDir: sandbox.sandboxDir } : {}),
        isGitWorktree: sandbox.isGitWorktree,
      });
      return;
    }

    if (outcome.ok) {
      const bundle = await this.extractWorkerChanges(sandbox, worker.taskId);
      if (bundle) {
        rec.patches.set(worker.taskId, bundle);
        worker.diff = bundle.gitDiff;
        const touched = bundle.fileChanges.map((fc) => fc.relPath);
        worker.filesTouched = [...new Set([...worker.filesTouched, ...touched])];
      }
      await this.cleanupWorkerSandbox(rec.state.cwd, {
        engine: { start() {}, pushUserText() {}, stop() {} },
        ...(sandbox.sandboxDir ? { sandboxDir: sandbox.sandboxDir } : {}),
        isGitWorktree: sandbox.isGitWorktree,
      });

      worker.status = "done";
      worker.currentAction = "Selesai";
      worker.finishedAt = new Date().toISOString();
      worker.summary = outcome.summary;
      worker.logs.push(`[done] Selesai (${worker.elapsedMs}ms).`);

      if (chosen.model) {
        await this.deps.modelRouter.recordSuccess(chosen.model).catch(() => undefined);
      }
      // Adaptive concurrency ramp-up pada sukses stabil
      rec.stableSuccessStreak += 1;
      if (rec.stableSuccessStreak >= 2 && rec.state.currentConcurrency < rec.state.maxConcurrency) {
        rec.state.currentConcurrency += 1;
        rec.stableSuccessStreak = 0;
      }

      this.emit(rec);
      void this.scheduleReadyWorkers(rec);
      return;
    }

    // Gagal -> bersihkan sandbox gagal
    await this.cleanupWorkerSandbox(rec.state.cwd, {
      engine: { start() {}, pushUserText() {}, stop() {} },
      ...(sandbox.sandboxDir ? { sandboxDir: sandbox.sandboxDir } : {}),
      isGitWorktree: sandbox.isGitWorktree,
    });

    const errMsg = outcome.error ?? "Worker error";
    const is429 = outcome.rateLimited || isRateLimitText(errMsg);
    if (is429) {
      rec.state.rateLimitHits += 1;
      rec.stableSuccessStreak = 0;
      if (rec.state.currentConcurrency > 1) {
        rec.state.currentConcurrency -= 1;
      }
      if (chosen.model) {
        await this.deps.modelRouter
          .recordFailure({ modelId: chosen.model, error: errMsg, isRateLimit: true })
          .catch(() => undefined);
      }
      worker.logs.push(
        `[429] Rate limit terdeteksi — concurrency diturunkan ke ${rec.state.currentConcurrency}/${rec.state.maxConcurrency}.`,
      );
    } else if (chosen.model && isRecoverableFallbackError(errMsg)) {
      await this.deps.modelRouter
        .recordFailure({ modelId: chosen.model, error: errMsg })
        .catch(() => undefined);
    }

    // Retry otomatis maks 2x dengan model berbeda dari combo + backoff with jitter!
    if (worker.retries < 2) {
      worker.retries += 1;
      worker.status = "waiting";
      worker.currentAction = `Menunggu retry #${worker.retries}…`;
      worker.logs.push(`[retry] Percobaan ulang #${worker.retries}/2 dengan model cadangan (${errMsg})`);
      this.emit(rec);

      const jitter = Math.floor(Math.random() * Math.max(10, Math.round(this.backoffBaseMs * 0.4)));
      const delayMs = this.backoffBaseMs * Math.pow(2, worker.retries - 1) + jitter;
      const timer = setTimeout(() => {
        rec.retryTimers.delete(timer);
        if (rec.state.status === "running" && worker.status === "waiting") {
          worker.status = "queued";
          void this.scheduleReadyWorkers(rec);
        }
      }, delayMs);
      rec.retryTimers.add(timer);
      return;
    }

    // Exhausted retries -> blokir HANYA dependensinya; cabang independen tetap jalan!
    worker.status = "failed";
    worker.currentAction = "Gagal";
    worker.error = errMsg;
    worker.finishedAt = new Date().toISOString();
    worker.logs.push(`[failed] ${errMsg}`);
    this.blockDependents(rec, worker.taskId);
    this.emit(rec);
    void this.scheduleReadyWorkers(rec);
  }

  private async integrateAndFinalize(rec: SwarmRecord): Promise<void> {
    rec.state.status = "integrating";
    this.emit(rec);

    // 1. Deteksi file overlap antar worker (JANGAN pernah diam-diam menimpa!)
    const writersByFile = new Map<string, string[]>();
    for (const bundle of rec.patches.values()) {
      for (const fc of bundle.fileChanges) {
        const list = writersByFile.get(fc.relPath) ?? [];
        if (!list.includes(bundle.taskId)) list.push(bundle.taskId);
        writersByFile.set(fc.relPath, list);
      }
    }

    const conflictedFiles = new Set<string>();
    const conflicts: SwarmMergeConflict[] = [];
    for (const [filePath, workerIds] of writersByFile.entries()) {
      if (workerIds.length > 1) {
        conflictedFiles.add(filePath);
        const previews = workerIds
          .map((wid) => {
            const fc = rec.patches.get(wid)?.fileChanges.find((c) => c.relPath === filePath);
            return `=== Worker ${wid} ===\n${(fc?.unifiedDiff ?? "").slice(0, 400)}`;
          })
          .join("\n\n");
        conflicts.push({
          filePath,
          workerIds,
          reason: `Beberapa worker (${workerIds.join(", ")}) mengedit file yang sama; ditahan agar tidak saling menimpa secara diam-diam.`,
          patchPreview: previews,
        });
      }
    }

    // 2. Terapkan perubahan file yang bersih (tidak berkonflik)
    const combinedDiffParts: string[] = [];
    for (const bundle of rec.patches.values()) {
      if (bundle.gitDiff.trim()) {
        combinedDiffParts.push(`# Worker ${bundle.taskId}\n${bundle.gitDiff.trim()}`);
      }
      for (const fc of bundle.fileChanges) {
        if (conflictedFiles.has(fc.relPath)) continue;
        if (!isPathInsideWorkspace(rec.state.cwd, fc.relPath)) continue;
        const targetAbs = resolve(rec.state.cwd, fc.relPath);
        if (fc.content === null) {
          await rm(targetAbs, { force: true }).catch(() => undefined);
        } else {
          // Bila git diff tersedia untuk file existing, cek konflik patch terhadap working tree saat ini
          if (bundle.isGitPatch && fc.unifiedDiff.trim() && !fc.unifiedDiff.includes("new file mode")) {
            const applied = await runGitStdin(
              rec.state.cwd,
              ["apply", "--unidiff-zero", "-"],
              `${fc.unifiedDiff.trimEnd()}\n`,
            );
            if (!applied.ok) {
              conflicts.push({
                filePath: fc.relPath,
                workerIds: [bundle.taskId],
                reason: `Patch dari worker ${bundle.taskId} gagal diterapkan bersih: ${applied.stderr.trim() || "merge conflict"}`,
                patchPreview: fc.unifiedDiff.slice(0, 600),
              });
              continue;
            }
          } else {
            await mkdir(dirname(targetAbs), { recursive: true });
            await writeFile(targetAbs, fc.content);
          }
        }
      }
    }

    rec.state.mergeConflicts = conflicts;
    rec.state.combinedDiff = combinedDiffParts.join("\n\n");

    // 3. Jalankan Auto-Verify bila dikonfigurasi & tidak ada merge conflict
    if (conflicts.length === 0 && existsSync(rec.state.cwd)) {
      const verifyCfg = await this.deps.qualityManager.getVerifyConfig(rec.state.cwd).catch(() => null);
      if (verifyCfg && verifyCfg.enabled && verifyCfg.commands.length > 0) {
        rec.state.verification = await this.deps.qualityManager
          .runVerification(rec.state.cwd, verifyCfg.commands)
          .catch(() => null);
      }
    }

    const doneCount = rec.state.workers.filter((w) => w.status === "done").length;
    const failedCount = rec.state.workers.filter((w) => w.status === "failed").length;
    const blockedCount = rec.state.workers.filter((w) => w.status === "blocked").length;

    rec.state.finishedAt = new Date().toISOString();
    if (rec.startedEpochMs !== undefined) {
      rec.state.elapsedMs = Date.now() - rec.startedEpochMs;
    }
    rec.state.status = doneCount === 0 && failedCount > 0 ? "failed" : "completed";
    rec.state.finalSummary = [
      `Swarm selesai: ${doneCount}/${rec.state.workers.length} tugas berhasil${failedCount > 0 ? `, ${failedCount} gagal` : ""}${blockedCount > 0 ? `, ${blockedCount} terblokir` : ""}.`,
      conflicts.length > 0
        ? `Perhatian: ${conflicts.length} konflik file terdeteksi dan ditahan untuk tinjauan Anda.`
        : "Semua perubahan bersih tanpa konflik file.",
      rec.state.verification
        ? `Verifikasi proyek: ${rec.state.verification.passed ? "LULUS" : "GAGAL"}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");

    this.emit(rec);
  }

  private getRecord(swarmId: string): SwarmRecord {
    const rec = this.swarms.get(swarmId);
    if (!rec) throw notFoundError(`Swarm tidak ditemukan: ${swarmId}`);
    return rec;
  }

  private snapshot(rec: SwarmRecord): SwarmRunState {
    const liveElapsed =
      rec.startedEpochMs !== undefined &&
      (rec.state.status === "running" || rec.state.status === "integrating")
        ? Date.now() - rec.startedEpochMs
        : rec.state.elapsedMs;
    return {
      ...rec.state,
      elapsedMs: liveElapsed,
      budgetUsed: { ...rec.state.budgetUsed },
      budget: { ...rec.state.budget },
      fileConflictWarnings: [...rec.state.fileConflictWarnings],
      mergeConflicts: rec.state.mergeConflicts.map((c) => ({ ...c, workerIds: [...c.workerIds] })),
      workers: rec.state.workers.map((w) => ({
        ...w,
        dependsOn: [...w.dependsOn],
        expectedFiles: [...w.expectedFiles],
        filesTouched: [...w.filesTouched],
        logs: [...w.logs],
      })),
    };
  }

  private emit(rec: SwarmRecord): void {
    const snap = this.snapshot(rec);
    for (const listener of [...rec.listeners]) {
      try {
        listener(snap);
      } catch {
        // abaikan listener tertutup
      }
    }
  }
}
