import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { CheckpointManager } from "../src/checkpoint-manager.js";
import { loadConfig } from "../src/config.js";
import { ModelRouter, UsageTracker } from "../src/efficiency-manager.js";
import { QualityManager } from "../src/quality-manager.js";
import { SafetyPolicyStore } from "../src/safety-policy.js";
import { SessionManager, type EngineFactory } from "../src/session-manager.js";
import {
  buildSkillIndex,
  selectSkillForTask,
  SkillFeedbackStore,
  type SmallModelSkillRanker,
} from "../src/skill-selector.js";

const TOKEN = "intel-phase2-test-token-0123456789abcdef";

function headers(): Record<string, string> {
  return {
    "x-claude-gui-token": TOKEN,
    "content-type": "application/json",
  };
}

describe("Intelligence Phase 2 (Auto Skill Selection & Progressive Disclosure)", () => {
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

  function makeEnv(
    root: string,
    factory: EngineFactory,
    extras: { smallModelSkillRanker?: SmallModelSkillRanker } = {},
  ) {
    const config = loadConfig({
      CLAUDE_GUI_TOKEN: TOKEN,
      CLAUDE_GUI_ALLOWED_ROOTS: root,
    } as NodeJS.ProcessEnv);
    const usageTracker = new UsageTracker(join(root, "usage.json"));
    const modelRouter = new ModelRouter(usageTracker, join(root, "routing.json"));
    const qualityManager = new QualityManager({ baseDir: join(root, "quality") });
    const safetyPolicies = new SafetyPolicyStore(join(root, "rules.json"));
    const skillFeedback = new SkillFeedbackStore(join(root, "skill-feedback.json"));
    const sessions = new SessionManager({
      config,
      createEngine: factory,
      checkpoints: new CheckpointManager({ baseDir: join(root, "cp") }),
      safetyPolicies,
      usageTracker,
      modelRouter,
      qualityManager,
      skillFeedback,
      globalSkillDirs: [],
      ...(extras.smallModelSkillRanker !== undefined
        ? { smallModelSkillRanker: extras.smallModelSkillRanker }
        : {}),
    });
    const app = createApp({ config, sessions });
    return { app, sessions, config, skillFeedback };
  }

  it("Progressive Disclosure: with 50 installed skills, baseline index stays strictly below 2000 tokens and never loads full bodies", async () => {
    const root = await makeTempDir("intel-skills-50-");
    const project = join(root, "proj");
    await mkdir(join(project, ".agent", "skills"), { recursive: true });

    for (let i = 1; i <= 50; i += 1) {
      const name = `skill-${String(i).padStart(2, "0")}`;
      const dir = join(project, ".agent", "skills", name);
      await mkdir(join(dir, "references"), { recursive: true });
      await writeFile(
        join(dir, "SKILL.md"),
        [
          "---",
          `name: ${name}`,
          `description: Domain playbook ${i} for specialized task workflow ${i} and diagnostics`,
          `tags: [domain${i}, workflow${i}]`,
          "---",
          `FULL_SKILL_BODY_MARKER_${i}\n${"Detailed step instruction line.\n".repeat(60)}`,
        ].join("\n"),
        "utf8",
      );
      await writeFile(join(dir, "references", "ref.md"), "REFERENCE_CONTENT_SHOULD_STAY_LAZY\n", "utf8");
    }

    const { config } = makeEnv(root, () => ({ start() {}, pushUserText() {}, stop() {} }));
    const index = await buildSkillIndex(project, config, { globalSkillDirs: [] });

    expect(index.skills).toHaveLength(50);
    expect(index.indexBudgetTokens).toBe(2000);
    expect(index.indexTokens).toBeLessThan(2000);
    expect(index.compactIndexText).not.toContain("FULL_SKILL_BODY_MARKER");
    expect(index.compactIndexText).not.toContain("REFERENCE_CONTENT_SHOULD_STAY_LAZY");
  });

  it("Auto Selection + Rejection + Feedback + Explicit Override: matches relevant skill, skips unrelated, remembers rejection, and explicit always wins", async () => {
    const root = await makeTempDir("intel-skills-match-");
    const project = join(root, "proj");
    const pgDir = join(project, ".agent", "skills", "postgres-tuning");
    const reactDir = join(project, ".agent", "skills", "react-a11y");
    await mkdir(pgDir, { recursive: true });
    await mkdir(reactDir, { recursive: true });

    await writeFile(
      join(pgDir, "SKILL.md"),
      [
        "---",
        "name: postgres-tuning",
        "description: Optimize slow PostgreSQL SQL queries, indexes, and EXPLAIN ANALYZE plans",
        "tags: [postgres, postgresql, sql, index, database]",
        "---",
        "PG_TUNING_INSTRUCTIONS: Always run EXPLAIN ANALYZE before adding a B-Tree index.",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(reactDir, "SKILL.md"),
      [
        "---",
        "name: react-a11y",
        "description: Audit React components for WCAG accessibility, ARIA roles, and keyboard navigation",
        "tags: [react, accessibility, aria, wcag]",
        "---",
        "REACT_A11Y_INSTRUCTIONS: Ensure interactive elements use semantic buttons and ARIA labels.",
      ].join("\n"),
      "utf8",
    );

    const pushedPrompts: string[] = [];
    const { app, skillFeedback } = makeEnv(root, () => ({
      start() {},
      pushUserText(t) {
        pushedPrompts.push(t);
      },
      stop() {},
    }));

    const { sessionId } = (await (
      await app.request("/v1/sessions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ cwd: project }),
      })
    ).json()) as { sessionId: string };

    // 1. Permintaan yang jelas cocok -> otomatis memuat postgres-tuning
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Optimize slow postgres sql query with composite index" }),
    });
    expect(pushedPrompts[0]).toContain("PG_TUNING_INSTRUCTIONS");
    expect(pushedPrompts[0]).not.toContain("REACT_A11Y_INSTRUCTIONS");

    const state1 = (await (
      await app.request(`/v1/sessions/${sessionId}/skills`, { headers: headers() })
    ).json()) as { activeSelection: { skillName: string | null; noMatch: boolean } | null };
    expect(state1.activeSelection?.skillName).toBe("postgres-tuning");
    expect(state1.activeSelection?.noMatch).toBe(false);

    // 2. Permintaan tidak terkait -> TIDAK memuat skill apa pun
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Write a short haiku about autumn clouds over Kyoto" }),
    });
    expect(pushedPrompts[1]).not.toContain("PG_TUNING_INSTRUCTIONS");
    expect(pushedPrompts[1]).not.toContain("REACT_A11Y_INSTRUCTIONS");

    const state2 = (await (
      await app.request(`/v1/sessions/${sessionId}/skills`, { headers: headers() })
    ).json()) as { activeSelection: { skillName: string | null; noMatch: boolean; suggestDiscovery: boolean } | null };
    expect(state2.activeSelection?.skillName).toBeNull();
    expect(state2.activeSelection?.noMatch).toBe(true);
    expect(state2.activeSelection?.suggestDiscovery).toBe(true);

    // 3. Tolak saran postgres-tuning -> mencegah re-suggest untuk tugas sama & catat feedback
    const rejRes = await app.request(`/v1/sessions/${sessionId}/skills/override`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "reject", skillName: "postgres-tuning" }),
    });
    expect(rejRes.status).toBe(200);
    const fb = await skillFeedback.list();
    expect(fb.some((f) => f.action === "reject" && f.rejectedSkill === "postgres-tuning")).toBe(true);

    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Optimize slow postgres sql query with composite index" }),
    });
    expect(pushedPrompts[2]).not.toContain("PG_TUNING_INSTRUCTIONS");

    // 4. Explicit invocation (/skill:postgres-tuning) SELALU menang walau pernah ditolak
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        text: "Jalankan audit query sekarang",
        explicitSkill: "postgres-tuning",
      }),
    });
    expect(pushedPrompts[3]).toContain("PG_TUNING_INSTRUCTIONS");

    // 5. Swap ke react-a11y berlaku untuk sesi berikutnya
    await app.request(`/v1/sessions/${sessionId}/skills/override`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "swap", swapToSkill: "react-a11y" }),
    });
    await app.request(`/v1/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ text: "Periksa komponen halaman login" }),
    });
    expect(pushedPrompts[4]).toContain("REACT_A11Y_INSTRUCTIONS");
  });

  it("Small-Model Disambiguation, Graceful Degradation & Per-Turn Token Cap", async () => {
    const root = await makeTempDir("intel-skills-cap-");
    const project = join(root, "proj");
    const hugeDir = join(project, ".agent", "skills", "huge-playbook");
    await mkdir(hugeDir, { recursive: true });
    await writeFile(
      join(hugeDir, "SKILL.md"),
      [
        "---",
        "name: huge-playbook",
        "description: Guide for complex migration verification and rollout checks",
        "tags: [migration]",
        "---",
        "HUGE_STEP_LINE ".repeat(3000),
      ].join("\n"),
      "utf8",
    );

    const { config } = makeEnv(root, () => ({ start() {}, pushUserText() {}, stop() {} }));

    // 1. Ambiguous prompt memanggil small-model ranker tepat 1x dan memotong body sesuai cap token
    const rankerSpy = vi.fn<SmallModelSkillRanker>(async () => [
      { name: "huge-playbook", score: 0.85, reason: "Cocok untuk rollout" },
    ]);
    const outcome = await selectSkillForTask(
      {
        cwd: project,
        prompt: "Help me plan rollout checks carefully",
        maxSkillTokensPerTurn: 400,
      },
      { config, globalSkillDirs: [], smallModelRanker: rankerSpy },
    );
    expect(rankerSpy).toHaveBeenCalledTimes(1);
    expect(outcome.selection.skillName).toBe("huge-playbook");
    expect(outcome.selection.method).toBe("model");
    expect(outcome.selection.tokensLoaded).toBeLessThanOrEqual(480);
    expect(outcome.promptBlock).toContain("dipotong agar sesuai batas konteks 400 token");

    // 2. Degradasi lembut bila small-model ranker error (429 / offline) -> tidak crash!
    const failingRanker: SmallModelSkillRanker = async () => {
      throw new Error("429 Rate Limited");
    };
    const degraded = await selectSkillForTask(
      {
        cwd: project,
        prompt: "Help me plan rollout checks carefully",
      },
      { config, globalSkillDirs: [], smallModelRanker: failingRanker },
    );
    expect(degraded.selection.noMatch).toBe(true);
    expect(degraded.promptBlock).toBe("");
  });
});
