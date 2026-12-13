import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import type { SwarmRunState, SwarmTaskSpec } from "@claude-gui/shared";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { QualityManager } from "../src/quality-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";
import { analyzeAndSerializeFileConflicts } from "../src/swarm-manager.js";

const execFileAsync = promisify(execFile);
const TOKEN = "intel-phase3-swarm-test-token-0123456789";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

async function initGitRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await execFileAsync("git", ["init", "-q"], { cwd: dir });
  await execFileAsync("git", ["config", "user.name", "Swarm Test"], { cwd: dir });
  await execFileAsync("git", ["config", "user.email", "swarm@test.local"], { cwd: dir });
  await writeFile(join(dir, "shared.txt"), "initial-shared-line\n", "utf8");
  await writeFile(join(dir, "keep.txt"), "original-content\n", "utf8");
  await execFileAsync("git", ["add", "."], { cwd: dir });
  await execFileAsync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
}

async function waitForSwarm(
  sessions: SessionManager,
  swarmId: string,
  predicate: (s: SwarmRunState) => boolean,
  timeoutMs = 8000,
): Promise<SwarmRunState> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = sessions.swarms.getSwarm(swarmId);
    if (predicate(state)) return state;
    await new Promise((r) => setTimeout(r, 20));
  }
  return sessions.swarms.getSwarm(swarmId);
}

describe("Intelligence Phase 3 (Swarm Parallel Agents, Adaptive Concurrency & Conflict Safety)", () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    for (const d of tempDirs.splice(0)) {
      await rm(d, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  async function makeEnv(root: string, factory: EngineFactory, comboOrder?: string[]) {
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);
    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    if (comboOrder) {
      await modelRouter.updateConfig({ comboOrder });
    }
    const qualityManager = new QualityManager({ baseDir: join(root, "quality") });
    const safetyPolicies = new SafetyPolicyStore(join(root, "rules.json"));
    const checkpoints = new CheckpointManager({ baseDir: join(root, "cp") });
    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints,
      safetyPolicies,
      usageTracker,
      modelRouter,
      qualityManager,
      globalSkillDirs: [],
      swarmBackoffBaseMs: 25,
    });
    const app = createApp({ config, sessions });
    return { app, sessions, config, modelRouter, checkpoints };
  }

  it("4 independent tasks run concurrently and finish faster than sequential execution", async () => {
    const root = await makeTempDir("swarm-parallel-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    let inFlight = 0;
    let peakConcurrent = 0;
    let firstTaskStart = 0;
    let lastTaskEnd = 0;
    const TASK_MS = 200;

    const factory: EngineFactory = (_opts, cbs) => ({
      start() {},
      pushUserText(text) {
        if (!firstTaskStart) firstTaskStart = Date.now();
        inFlight += 1;
        if (inFlight > peakConcurrent) peakConcurrent = inFlight;
        setTimeout(() => {
          inFlight -= 1;
          lastTaskEnd = Date.now();
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: `Done: ${text.slice(0, 40)}`,
            usage: { input_tokens: 50, output_tokens: 25 },
          });
          cbs.onDone();
        }, TASK_MS);
      },
      stop() {},
    });

    const { app, sessions } = await makeEnv(root, factory, [
      "alpha/model-a:free",
      "beta/model-b:free",
      "gamma/model-c:free",
    ]);

    const sessRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId } = (await sessRes.json()) as { sessionId: string };

    const tasks: SwarmTaskSpec[] = [1, 2, 3, 4].map((i) => ({
      id: `task-${i}`,
      title: `Explore module ${i}`,
      description: `Inspect module ${i}`,
      agent: "explorer",
      dependsOn: [],
      expectedFiles: [],
    }));

    const startRes = await app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId,
        goal: "Analyze 4 independent modules",
        approvalMode: "auto-approve",
        maxConcurrency: 3,
        tasks,
      }),
    });
    expect(startRes.status).toBe(201);
    const created = (await startRes.json()) as SwarmRunState;

    const final = await waitForSwarm(
      sessions,
      created.swarmId,
      (s) => s.status === "completed" || s.status === "failed",
    );
    const workerWallMs = lastTaskEnd - firstTaskStart;

    expect(final.status).toBe("completed");
    expect(final.workers.every((w) => w.status === "done")).toBe(true);
    // 4 tasks x 200ms sequential = 800ms; with concurrency 3 it takes ~2 waves (~400ms)
    expect(peakConcurrent).toBeGreaterThanOrEqual(2);
    expect(peakConcurrent).toBeLessThanOrEqual(3);
    expect(workerWallMs).toBeLessThan(TASK_MS * 4 - 150);
  });

  it("Isolated git worktrees: different files merge cleanly; same-file edits are detected & never silently overwritten", async () => {
    const root = await makeTempDir("swarm-worktrees-");
    const project = join(root, "repo");
    await initGitRepo(project);

    // 1. Planning-time serialization when expectedFiles overlap
    const planned = analyzeAndSerializeFileConflicts([
      {
        id: "t1",
        title: "Edit shared A",
        description: "A",
        agent: "coder",
        dependsOn: [],
        expectedFiles: ["shared.txt"],
      },
      {
        id: "t2",
        title: "Edit shared B",
        description: "B",
        agent: "coder",
        dependsOn: [],
        expectedFiles: ["shared.txt"],
      },
    ]);
    expect(planned.warnings.length).toBe(1);
    expect(planned.tasks[1]!.dependsOn).toContain("t1");

    // 2. Runtime worktree execution: workers edit DIFFERENT files -> clean merge
    const seenCwds: string[] = [];
    const diffFilesFactory: EngineFactory = (opts, cbs) => ({
      start() {},
      pushUserText(text) {
        seenCwds.push(opts.cwd);
        const fileName = text.includes("task-alpha") ? "alpha.txt" : "beta.txt";
        void writeFile(join(opts.cwd, fileName), `written-by-${fileName}\n`, "utf8").then(() => {
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: `Created ${fileName}`,
            usage: { input_tokens: 40, output_tokens: 20 },
          });
          cbs.onDone();
        });
      },
      stop() {},
    });

    const env1 = await makeEnv(root, diffFilesFactory);
    const s1Res = await env1.app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId: sid1 } = (await s1Res.json()) as { sessionId: string };

    const cleanStart = await env1.app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId: sid1,
        goal: "Create two independent files",
        approvalMode: "auto-approve",
        maxConcurrency: 2,
        tasks: [
          {
            id: "task-alpha",
            title: "Write alpha",
            description: "Write alpha.txt",
            agent: "coder",
            dependsOn: [],
            expectedFiles: ["alpha.txt"],
          },
          {
            id: "task-beta",
            title: "Write beta",
            description: "Write beta.txt",
            agent: "coder",
            dependsOn: [],
            expectedFiles: ["beta.txt"],
          },
        ],
      }),
    });
    const cleanSwarm = (await cleanStart.json()) as SwarmRunState;
    const cleanFinal = await waitForSwarm(
      env1.sessions,
      cleanSwarm.swarmId,
      (s) => s.status === "completed" || s.status === "failed",
    );

    expect(cleanFinal.status).toBe("completed");
    expect(cleanFinal.mergeConflicts).toHaveLength(0);
    // Both workers executed inside isolated worktree directories (not main repo cwd)
    expect(seenCwds.every((c) => c !== project)).toBe(true);
    expect(await readFile(join(project, "alpha.txt"), "utf8")).toBe("written-by-alpha.txt\n");
    expect(await readFile(join(project, "beta.txt"), "utf8")).toBe("written-by-beta.txt\n");

    // 3. Runtime same-file conflict: two parallel workers edit shared.txt (undeclared overlap)
    const conflictFactory: EngineFactory = (opts, cbs) => ({
      start() {},
      pushUserText(text) {
        const tag = text.includes("conflict-1") ? "worker-1-edit" : "worker-2-edit";
        void writeFile(join(opts.cwd, "shared.txt"), `${tag}\n`, "utf8").then(() => {
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: `Edited shared.txt with ${tag}`,
            usage: { input_tokens: 30, output_tokens: 15 },
          });
          cbs.onDone();
        });
      },
      stop() {},
    });

    const env2 = await makeEnv(root, conflictFactory);
    const s2Res = await env2.app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId: sid2 } = (await s2Res.json()) as { sessionId: string };

    const conflictStart = await env2.app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId: sid2,
        goal: "Conflicting edits to shared.txt",
        approvalMode: "auto-approve",
        maxConcurrency: 2,
        tasks: [
          {
            id: "conflict-1",
            title: "Edit shared 1",
            description: "Edit shared.txt",
            agent: "coder",
            dependsOn: [],
            expectedFiles: [],
          },
          {
            id: "conflict-2",
            title: "Edit shared 2",
            description: "Edit shared.txt",
            agent: "coder",
            dependsOn: [],
            expectedFiles: [],
          },
        ],
      }),
    });
    const conflictSwarm = (await conflictStart.json()) as SwarmRunState;
    const conflictFinal = await waitForSwarm(
      env2.sessions,
      conflictSwarm.swarmId,
      (s) => s.status === "completed" || s.status === "failed",
    );

    expect(conflictFinal.status).toBe("completed");
    expect(conflictFinal.mergeConflicts.length).toBe(1);
    expect(conflictFinal.mergeConflicts[0]!.filePath).toBe("shared.txt");
    expect(conflictFinal.mergeConflicts[0]!.workerIds.sort()).toEqual(["conflict-1", "conflict-2"]);
    // Main repo shared.txt MUST NOT be silently overwritten!
    expect(await readFile(join(project, "shared.txt"), "utf8")).toBe("initial-shared-line\n");
  });

  it("Simulated 429 lowers concurrency, retries on fallback model, and swarm still completes", async () => {
    const root = await makeTempDir("swarm-429-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const modelsAttempted: string[] = [];
    let failedOnce = false;

    const factory: EngineFactory = (opts, cbs) => ({
      start() {},
      pushUserText() {
        const model = opts.model ?? "unknown";
        modelsAttempted.push(model);
        setTimeout(() => {
          if (!failedOnce && model === "alpha/primary:free") {
            failedOnce = true;
            cbs.onMessage({
              type: "result",
              subtype: "error_during_execution",
              is_error: true,
              result: "HTTP 429 Too Many Requests: rate limit exceeded",
            });
            cbs.onDone();
            return;
          }
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: `Success on ${model}`,
            usage: { input_tokens: 30, output_tokens: 10 },
          });
          cbs.onDone();
        }, 15);
      },
      stop() {},
    });

    const { app, sessions } = await makeEnv(root, factory, [
      "alpha/primary:free",
      "beta/backup:free",
    ]);

    const sessRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId } = (await sessRes.json()) as { sessionId: string };

    const startRes = await app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId,
        goal: "Handle 429 gracefully",
        approvalMode: "auto-approve",
        maxConcurrency: 3,
        tasks: [
          {
            id: "rate-task-1",
            title: "Primary task",
            description: "Hits 429 on first model",
            agent: "explorer",
            dependsOn: [],
            expectedFiles: [],
          },
        ],
      }),
    });
    const created = (await startRes.json()) as SwarmRunState;
    const final = await waitForSwarm(
      sessions,
      created.swarmId,
      (s) => s.status === "completed" || s.status === "failed",
    );

    expect(final.status).toBe("completed");
    expect(final.rateLimitHits).toBe(1);
    expect(final.currentConcurrency).toBe(2);
    expect(final.workers[0]!.status).toBe("done");
    expect(final.workers[0]!.retries).toBe(1);
    expect(final.workers[0]!.model).toBe("beta/backup:free");
    expect(modelsAttempted).toEqual(["alpha/primary:free", "beta/backup:free"]);
  });

  it("Failed task blocks ONLY its dependents while independent branches complete", async () => {
    const root = await makeTempDir("swarm-isolation-");
    const project = join(root, "proj");
    await mkdir(project, { recursive: true });

    const factory: EngineFactory = (_opts, cbs) => ({
      start() {},
      pushUserText(text) {
        setTimeout(() => {
          if (text.includes("bad-root")) {
            cbs.onMessage({
              type: "result",
              subtype: "error_during_execution",
              is_error: true,
              result: "Fatal validation error",
            });
            cbs.onDone();
            return;
          }
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: "Branch succeeded",
            usage: { input_tokens: 20, output_tokens: 10 },
          });
          cbs.onDone();
        }, 10);
      },
      stop() {},
    });

    const { app, sessions } = await makeEnv(root, factory, ["alpha/m1:free", "beta/m2:free"]);
    const sessRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId } = (await sessRes.json()) as { sessionId: string };

    const startRes = await app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId,
        goal: "Verify failure isolation",
        approvalMode: "auto-approve",
        maxConcurrency: 3,
        tasks: [
          {
            id: "bad-root",
            title: "Failing root",
            description: "Always fails",
            agent: "explorer",
            dependsOn: [],
            expectedFiles: [],
          },
          {
            id: "bad-child",
            title: "Dependent child",
            description: "Depends on bad-root",
            agent: "explorer",
            dependsOn: ["bad-root"],
            expectedFiles: [],
          },
          {
            id: "good-branch",
            title: "Independent branch",
            description: "Should still finish",
            agent: "explorer",
            dependsOn: [],
            expectedFiles: [],
          },
        ],
      }),
    });
    const created = (await startRes.json()) as SwarmRunState;
    const final = await waitForSwarm(
      sessions,
      created.swarmId,
      (s) => s.status === "completed" || s.status === "failed",
    );

    const byId = new Map(final.workers.map((w) => [w.taskId, w]));
    expect(byId.get("bad-root")!.status).toBe("failed");
    expect(byId.get("bad-child")!.status).toBe("blocked");
    expect(byId.get("good-branch")!.status).toBe("done");
    expect(final.status).toBe("completed");
  });

  it("Stop All halts every running worker in < 1s, and Undo Swarm restores pre-swarm checkpoint cleanly", async () => {
    const root = await makeTempDir("swarm-stop-undo-");
    const project = join(root, "repo");
    await initGitRepo(project);

    // 1. Test Stop All (< 1s)
    let stoppedCount = 0;
    const hangingFactory: EngineFactory = () => ({
      start() {},
      pushUserText() {
        // Simulasi worker yang sedang berjalan lama (tidak pernah selesai sendiri)
      },
      stop() {
        stoppedCount += 1;
      },
    });

    const envStop = await makeEnv(root, hangingFactory);
    const sRes = await envStop.app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId } = (await sRes.json()) as { sessionId: string };

    // Confirm mode first -> awaits approval, then approve!
    const draftRes = await envStop.app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId,
        goal: "Long running swarm to stop",
        approvalMode: "confirm",
        maxConcurrency: 2,
        tasks: [
          {
            id: "slow-1",
            title: "Slow worker 1",
            description: "Runs forever",
            agent: "explorer",
            dependsOn: [],
            expectedFiles: [],
          },
          {
            id: "slow-2",
            title: "Slow worker 2",
            description: "Runs forever",
            agent: "explorer",
            dependsOn: [],
            expectedFiles: [],
          },
        ],
      }),
    });
    const draft = (await draftRes.json()) as SwarmRunState;
    expect(draft.status).toBe("awaiting_approval");

    const approveRes = await envStop.app.request(`/v1/swarms/${draft.swarmId}/approve`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    });
    expect(approveRes.status).toBe(200);

    // Wait until both workers are running
    await waitForSwarm(
      envStop.sessions,
      draft.swarmId,
      (s) => s.workers.every((w) => w.status === "running"),
    );

    const stopT0 = Date.now();
    const stopRes = await envStop.app.request(`/v1/swarms/${draft.swarmId}/control`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "stop" }),
    });
    const stopElapsed = Date.now() - stopT0;
    expect(stopRes.status).toBe(200);
    const stoppedState = (await stopRes.json()) as SwarmRunState;

    expect(stopElapsed).toBeLessThan(1000);
    expect(stoppedState.status).toBe("cancelled");
    expect(stoppedState.workers.every((w) => w.status === "cancelled")).toBe(true);
    expect(stoppedCount).toBeGreaterThanOrEqual(2);

    // 2. Test Undo Swarm restores pre-swarm checkpoint after swarm modifies workspace
    const mutatingFactory: EngineFactory = (opts, cbs) => ({
      start() {},
      pushUserText() {
        void writeFile(join(opts.cwd, "keep.txt"), "modified-by-swarm\n", "utf8").then(() => {
          cbs.onMessage({
            type: "result",
            subtype: "success",
            is_error: false,
            result: "Modified keep.txt",
            usage: { input_tokens: 20, output_tokens: 10 },
          });
          cbs.onDone();
        });
      },
      stop() {},
    });

    const envUndo = await makeEnv(root, mutatingFactory);
    const s2Res = await envUndo.app.request("/v1/sessions", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ cwd: project }),
    });
    const { sessionId: sid2 } = (await s2Res.json()) as { sessionId: string };

    const runRes = await envUndo.app.request("/v1/swarms", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        sessionId: sid2,
        goal: "Mutate keep.txt then undo",
        approvalMode: "auto-approve",
        maxConcurrency: 1,
        tasks: [
          {
            id: "mut-1",
            title: "Modify keep.txt",
            description: "Overwrite keep.txt",
            agent: "coder",
            dependsOn: [],
            expectedFiles: ["keep.txt"],
          },
        ],
      }),
    });
    const runSwarm = (await runRes.json()) as SwarmRunState;
    const finished = await waitForSwarm(
      envUndo.sessions,
      runSwarm.swarmId,
      (s) => s.status === "completed",
    );
    expect(finished.preSwarmCheckpointId).toBeTruthy();
    expect(await readFile(join(project, "keep.txt"), "utf8")).toBe("modified-by-swarm\n");

    const undoRes = await envUndo.app.request(`/v1/swarms/${finished.swarmId}/control`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "undo" }),
    });
    expect(undoRes.status).toBe(200);
    expect(await readFile(join(project, "keep.txt"), "utf8")).toBe("original-content\n");
  });
});
