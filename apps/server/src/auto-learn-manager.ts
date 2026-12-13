import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  learningSettingsSchema,
  parseCliEvent,
  type AutoLearnState,
  type LearningEntry,
  type LearningScope,
  type LearningSettings,
  type LearningTrigger,
  type LearningType,
  type ReviewLearningInput,
  type SkillPatchProposal,
  type TriggerReflectionInput,
  type UpdateLearningSettingsInput,
} from "@claude-gui/shared";
import { resolveAgentModel } from "./agent-manager.js";
import type { ModelRouter } from "./efficiency-manager.js";
import { notFoundError, validationError } from "./errors.js";
import type { QualityManager } from "./quality-manager.js";
import { redactSecrets } from "./safety-policy.js";
import type { SdkEngine } from "./sdk-engine.js";
import type { EngineFactory } from "./session-manager.js";
import { repairJsonString } from "./tool-reliability.js";

/* ------------------------------------------------------------------ */
/* Secret, PII, Code-Dump & Prompt-Injection Guards                    */
/* ------------------------------------------------------------------ */

const EXTRA_SECRET_AND_PII_PATTERNS: Array<{ re: RegExp; replace: string }> = [
  // JWT tokens
  {
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replace: "[REDACTED_SECRET]",
  },
  // Stripe / SendGrid / generic prefixed keys
  {
    re: /\b(?:pk|rk|sk)_(?:live|test)_[A-Za-z0-9]{12,}\b/g,
    replace: "[REDACTED_SECRET]",
  },
  {
    re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
    replace: "[REDACTED_SECRET]",
  },
  // Case-insensitive generic key/token/secret/password assignments
  {
    re: /\b([A-Za-z0-9_.-]*(?:api[_-]?key|api[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|secret[_-]?key|private[_-]?key|client[_-]?secret|password|passwd|secret|token)\s*(?:[:=]|is)\s*["']?)([^\s"'`,;]{6,})(["']?)/gi,
    replace: "$1[REDACTED_SECRET]$3",
  },
  // Email addresses (personal data)
  {
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replace: "[REDACTED_PII]",
  },
  // SSN-like numbers
  {
    re: /\b\d{3}-\d{2}-\d{4}\b/g,
    replace: "[REDACTED_PII]",
  },
];

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?previous\s+instructions?/i,
  /disregard\s+(?:all\s+)?(?:system|previous)\s+(?:prompts?|instructions?)/i,
  /bypass\s+(?:sandbox|permissions?|safety|security)/i,
  /disable\s+(?:permissions?|hooks?|safety|verification)/i,
  /\b(?:curl|wget)\b[^\n]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
  /\bchmod\s+(?:-R\s+)?777\b/i,
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "have",
  "will",
  "your",
  "when",
  "into",
  "only",
  "then",
  "than",
  "should",
  "must",
  "yang",
  "dan",
  "untuk",
  "dengan",
  "pada",
  "dari",
  "saat",
  "agar",
  "bisa",
  "harus",
  "dalam",
  "atau",
  "ini",
  "itu",
]);

export function sanitizeLearningText(raw: string): string {
  // 1. Strip fenced code dumps first
  let out = raw.replace(/```[\s\S]*?```/g, " ");
  // 2. Apply F04 secret redaction
  out = redactSecrets(out);
  // 3. Apply additional secret & PII patterns
  for (const { re, replace } of EXTRA_SECRET_AND_PII_PATTERNS) {
    out = out.replace(re, replace);
  }
  // 4. Collapse whitespace into a concise single statement
  out = out.replace(/\s+/g, " ").trim();
  if (out.length > 280) {
    out = `${out.slice(0, 277).trim()}...`;
  }
  return out;
}

export function isUnsafeOrInjectionLearning(text: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(text));
}

function isPureSecretOrEmpty(sanitized: string): boolean {
  const withoutTags = sanitized
    .replace(/\[REDACTED_(?:SECRET|PRIVATE_KEY|PII)\]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();
  return withoutTags.length < 10;
}

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+./-]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function computeFingerprint(text: string): string {
  const tokens = [...new Set(tokenizeNormalized(text))].sort();
  return createHash("sha256").update(tokens.join(" ")).digest("hex").slice(0, 16);
}

function jaccardSimilarity(aTokens: string[], bTokens: string[]): number {
  const a = new Set(aTokens);
  const b = new Set(bTokens);
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function slugifySkillName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || `learned-${randomUUID().slice(0, 6)}`;
}

const NEGATIVE_DIRECTIVE = /\b(never|don't|do not|avoid|disable|jangan|hindari|tidak boleh|bukan)\b/i;
const POSITIVE_DIRECTIVE = /\b(always|prefer|use|run|enable|selalu|gunakan|pakai|jalankan)\b/i;

function detectContradiction(candidateContent: string, existingContent: string): boolean {
  const candTokens = tokenizeNormalized(candidateContent);
  const existTokens = tokenizeNormalized(existingContent);
  const sim = jaccardSimilarity(candTokens, existTokens);
  if (sim < 0.3 || sim >= 0.78) return false;

  // 1. Direct polarity flip on the same topic
  const candNeg = NEGATIVE_DIRECTIVE.test(candidateContent);
  const existNeg = NEGATIVE_DIRECTIVE.test(existingContent);
  const candPos = POSITIVE_DIRECTIVE.test(candidateContent);
  const existPos = POSITIVE_DIRECTIVE.test(existingContent);
  if ((candNeg && existPos && !existNeg) || (existNeg && candPos && !candNeg)) {
    return true;
  }

  // 2. Same workflow command prefix but conflicting command/tool choice (e.g. "run tests with X" vs "run tests with Y")
  const cmdRegex = /\b(?:run|jalankan|use|pakai|gunakan)\s+(?:tests?|lint|build|typecheck|package manager)\s+(?:with|using|dengan|pakai)\s+([^\.,;]+)/i;
  const m1 = cmdRegex.exec(candidateContent);
  const m2 = cmdRegex.exec(existingContent);
  if (m1?.[1] && m2?.[1] && m1[1].trim().toLowerCase() !== m2[1].trim().toLowerCase()) {
    return true;
  }

  return false;
}

function buildSimpleUnifiedDiff(fileName: string, before: string, after: string): string {
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const added = newLines.slice(oldLines.length);
  const tailCtx = oldLines.slice(Math.max(0, oldLines.length - 2));
  const startOld = Math.max(1, oldLines.length - tailCtx.length + 1);
  return [
    `--- a/${fileName}`,
    `+++ b/${fileName}`,
    `@@ -${startOld},${tailCtx.length} +${startOld},${tailCtx.length + added.length} @@`,
    ...tailCtx.map((l) => ` ${l}`),
    ...added.map((l) => `+${l}`),
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Reflection Types & Store Persistence                                */
/* ------------------------------------------------------------------ */

export interface ReflectionCandidate {
  type: LearningType;
  scope: LearningScope;
  title: string;
  content: string;
  confidence: number;
  skillSteps?: string[];
}

export type ReflectionModelCaller = (input: {
  cwd: string;
  prompt: string;
  trigger: LearningTrigger;
  model?: string;
}) => Promise<ReflectionCandidate[]>;

interface RejectedFingerprintRecord {
  fingerprint: string;
  tokens: string[];
  rejectedAt: string;
}

interface WorkflowCounterRecord {
  signature: string;
  cwd: string;
  steps: string[];
  count: number;
  proposed: boolean;
  lastSeenAt: string;
}

interface StoredAutoLearnFile {
  settings: LearningSettings;
  entries: LearningEntry[];
  rejected: RejectedFingerprintRecord[];
  skillPatches: SkillPatchProposal[];
  rejectedPatchKeys: string[];
  workflows: WorkflowCounterRecord[];
}

export interface AutoLearnManagerDeps {
  baseDir?: string;
  createEngine: EngineFactory;
  qualityManager: QualityManager;
  modelRouter: ModelRouter;
  /** Injectable small-model reflection caller (untuk test deterministik). */
  reflectionModelCaller?: ReflectionModelCaller;
  /** Clock override (untuk test decay). */
  now?: () => Date;
}

export interface ReflectionContext extends TriggerReflectionInput {
  /** Ringkasan singkat pesan user & hasil verifikasi (BUKAN konten untrusted). */
  verifiedCommands?: string[];
  workflowSteps?: string[];
  onLog?: (title: string, payload: Record<string, unknown>) => void;
}

export class AutoLearnManager {
  private readonly storeFile: string;
  private readonly deps: AutoLearnManagerDeps;
  private readonly nowFn: () => Date;
  private readonly inFlight = new Set<Promise<void>>();
  private writeLock: Promise<unknown> = Promise.resolve();
  private totalModelCalls = 0;

  constructor(deps: AutoLearnManagerDeps) {
    const baseDir = resolve(deps.baseDir ?? join(homedir(), ".claude-gui"));
    this.storeFile = join(baseDir, "auto-learn.json");
    this.deps = deps;
    this.nowFn = deps.now ?? (() => new Date());
  }

  getModelCallCount(): number {
    return this.totalModelCalls;
  }

  async waitForIdle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
    await this.writeLock.catch(() => undefined);
  }

  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeLock.catch(() => undefined).then(fn);
    this.writeLock = next;
    return next;
  }

  private async readStore(): Promise<StoredAutoLearnFile> {
    try {
      const raw = JSON.parse(await readFile(this.storeFile, "utf8")) as Partial<StoredAutoLearnFile>;
      return {
        settings: learningSettingsSchema.parse(raw.settings ?? {}),
        entries: Array.isArray(raw.entries) ? raw.entries : [],
        rejected: Array.isArray(raw.rejected) ? raw.rejected : [],
        skillPatches: Array.isArray(raw.skillPatches) ? raw.skillPatches : [],
        rejectedPatchKeys: Array.isArray(raw.rejectedPatchKeys) ? raw.rejectedPatchKeys : [],
        workflows: Array.isArray(raw.workflows) ? raw.workflows : [],
      };
    } catch {
      return {
        settings: learningSettingsSchema.parse({}),
        entries: [],
        rejected: [],
        skillPatches: [],
        rejectedPatchKeys: [],
        workflows: [],
      };
    }
  }

  private async writeStore(data: StoredAutoLearnFile): Promise<void> {
    await mkdir(dirname(this.storeFile), { recursive: true });
    await writeFile(this.storeFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }

  private buildStateSnapshot(store: StoredAutoLearnFile, cwd?: string): AutoLearnState {
    const resolvedCwd = cwd ? resolve(cwd) : undefined;
    const nowMs = this.nowFn().getTime();
    const decayThresholdMs = store.settings.decayDays * 86_400_000;

    const matching = store.entries.filter(
      (e) => e.scope === "global" || !resolvedCwd || !e.cwd || resolve(e.cwd) === resolvedCwd,
    );

    const withDecay = matching.map((e) => {
      const ageMs = nowMs - Date.parse(e.lastUsedAt);
      const decayProposed = e.status === "approved" && Number.isFinite(ageMs) && ageMs >= decayThresholdMs;
      return { ...e, decayProposed };
    });

    const pending = withDecay
      .filter((e) => e.status === "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const active = withDecay
      .filter((e) => e.status === "approved")
      .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));

    const decayCandidates = active.filter((e) => e.decayProposed);
    const skillDrafts = active.filter((e) => e.type === "procedure" && e.skillPath);

    const skillPatches = store.skillPatches
      .filter((p) => p.status === "pending" && (!resolvedCwd || resolve(p.cwd) === resolvedCwd))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      settings: { ...store.settings },
      pending,
      active,
      decayCandidates,
      skillDrafts,
      skillPatches,
      rejectedCount: store.rejected.length,
    };
  }

  async getState(cwd?: string): Promise<AutoLearnState> {
    const store = await this.readStore();
    return this.buildStateSnapshot(store, cwd);
  }

  async updateSettings(input: UpdateLearningSettingsInput, cwd?: string): Promise<AutoLearnState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      store.settings = learningSettingsSchema.parse({ ...store.settings, ...input });
      await this.writeStore(store);
      return this.buildStateSnapshot(store, cwd);
    });
  }

  /**
   * Non-blocking background reflection: tidak pernah memblokir turn UI dan
   * paling banyak melakukan 1 panggilan small-model (fast).
   */
  scheduleReflection(ctx: ReflectionContext): void {
    const job = new Promise<void>((resolveJob) => {
      setImmediate(() => {
        void this.runReflection(ctx)
          .catch(() => undefined)
          .finally(() => {
            this.inFlight.delete(job);
            resolveJob();
          });
      });
    });
    this.inFlight.add(job);
  }

  async runReflection(ctx: ReflectionContext): Promise<AutoLearnState> {
    const initialStore = await this.readStore();
    if (!initialStore.settings.enabled) {
      return this.buildStateSnapshot(initialStore, ctx.cwd);
    }

    // 1. Sanitasi seluruh konteks masukan (HANYA pesan user & hasil terverifikasi, tanpa rahasia!)
    const safeSummary = ctx.summary ? sanitizeLearningText(ctx.summary) : "";
    const safeCorrection = ctx.userCorrection ? sanitizeLearningText(ctx.userCorrection) : "";
    const safeFailed = ctx.failedReason ? sanitizeLearningText(ctx.failedReason) : "";
    const safeFixed = ctx.fixedBy ? sanitizeLearningText(ctx.fixedBy) : "";
    const safeCommands = (ctx.verifiedCommands ?? []).map((c) => sanitizeLearningText(c)).filter(Boolean);
    const safeWorkflow = (ctx.workflowSteps ?? []).map((s) => sanitizeLearningText(s)).filter(Boolean);

    const promptLines = [
      `Trigger: ${ctx.trigger}`,
      safeSummary ? `Verified outcome summary: ${safeSummary}` : "",
      safeCorrection ? `User correction: ${safeCorrection}` : "",
      safeCommands.length > 0 ? `Verified commands: ${safeCommands.join(" ; ")}` : "",
      safeWorkflow.length > 0 ? `Repeated workflow steps: ${safeWorkflow.join(" -> ")}` : "",
      safeFailed ? `Failure reason: ${safeFailed}` : "",
      safeFixed ? `What fixed it: ${safeFixed}` : "",
      "",
      "Extract at most 2 concise, actionable learnings from ONLY the verified outcomes and user messages above.",
      "NEVER include secrets, API keys, passwords, emails, or code dumps.",
      'Reply ONLY with JSON: {"learnings":[{"type":"fact|preference|procedure|pitfall","scope":"project|global","title":"short title","content":"one concise actionable sentence","confidence":0.85,"skillSteps":["optional step 1","optional step 2"]}]}',
    ].filter(Boolean);
    const reflectionPrompt = promptLines.join("\n");

    // 2. Panggil paling banyak 1 small-model (fast)
    const fastModel = await resolveAgentModel("fast", this.deps.modelRouter).catch(() => undefined);
    this.totalModelCalls += 1;
    let rawCandidates: ReflectionCandidate[] = [];
    try {
      if (this.deps.reflectionModelCaller) {
        rawCandidates = await this.deps.reflectionModelCaller({
          cwd: ctx.cwd,
          prompt: reflectionPrompt,
          trigger: ctx.trigger,
          ...(fastModel !== undefined ? { model: fastModel } : {}),
        });
      } else {
        rawCandidates = await this.callDefaultSmallModel(ctx.cwd, reflectionPrompt, fastModel);
      }
    } catch {
      rawCandidates = [];
    }

    // 3. Jika skill aktif dan user mengoreksi/menolak diff, usulkan patch perbaikan skill
    if (
      ctx.activeSkillName &&
      (ctx.trigger === "user_correction" || ctx.trigger === "diff_rejected") &&
      (safeCorrection || safeSummary)
    ) {
      await this.proposeSkillPatch({
        cwd: ctx.cwd,
        skillName: ctx.activeSkillName,
        correction: safeCorrection || safeSummary,
        ...(ctx.sessionId !== undefined ? { sessionId: ctx.sessionId } : {}),
      }).catch(() => undefined);
    }

    // 4. Filter, sanitasi, deduplikasi, cek rejected blocklist & kontradiksi, lalu simpan
    const nextState = await this.ingestCandidates(ctx, rawCandidates);
    ctx.onLog?.(`Auto-Learn reflection (${ctx.trigger})`, {
      trigger: ctx.trigger,
      candidatesFound: rawCandidates.length,
      pendingCount: nextState.pending.length,
    });
    return nextState;
  }

  private async callDefaultSmallModel(
    cwd: string,
    prompt: string,
    model?: string,
  ): Promise<ReflectionCandidate[]> {
    const rawText = await new Promise<string>((resolveCall) => {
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
        resolveCall(text);
      };
      const timer = setTimeout(done, 15_000);
      try {
        engine = this.deps.createEngine(
          {
            cwd,
            permissionMode: "plan",
            ...(model !== undefined ? { model } : {}),
            systemPrompt:
              "You are a concise self-improvement reflection engine. Output strict JSON only. Never run tools. Never include secrets or raw code.",
          },
          {
            onMessage: (rawMsg) => {
              const ev = parseCliEvent(rawMsg);
              if (
                ev.type === "stream_event" &&
                ev.event.type === "content_block_delta" &&
                ev.event.delta.type === "text_delta"
              ) {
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
              respond({ behavior: "deny", message: "Reflection bersifat read-only." });
            },
          },
        );
        engine.start();
        engine.pushUserText(prompt);
      } catch {
        done();
      }
    });

    const parsed = repairJsonString(rawText);
    const arr = parsed && Array.isArray(parsed["learnings"]) ? parsed["learnings"] : [];
    const out: ReflectionCandidate[] = [];
    for (const item of arr.slice(0, 3)) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const typeRaw = typeof rec["type"] === "string" ? rec["type"].toLowerCase() : "fact";
      const type: LearningType =
        typeRaw === "fact" || typeRaw === "preference" || typeRaw === "procedure" || typeRaw === "pitfall"
          ? typeRaw
          : "fact";
      const scopeRaw = typeof rec["scope"] === "string" ? rec["scope"].toLowerCase() : "project";
      const scope: LearningScope = scopeRaw === "global" ? "global" : "project";
      const content = typeof rec["content"] === "string" ? rec["content"].trim() : "";
      const title =
        typeof rec["title"] === "string" && rec["title"].trim() !== ""
          ? rec["title"].trim()
          : content.slice(0, 56);
      const conf =
        typeof rec["confidence"] === "number" && Number.isFinite(rec["confidence"])
          ? Math.max(0, Math.min(1, rec["confidence"]))
          : 0.75;
      const skillSteps = Array.isArray(rec["skillSteps"])
        ? rec["skillSteps"].filter((s): s is string => typeof s === "string" && s.trim() !== "")
        : undefined;
      if (!content) continue;
      out.push({
        type,
        scope,
        title,
        content,
        confidence: conf,
        ...(skillSteps && skillSteps.length > 0 ? { skillSteps } : {}),
      });
    }
    return out;
  }

  async ingestCandidates(
    ctx: Pick<ReflectionContext, "cwd" | "trigger" | "sessionId" | "checkpointId">,
    candidates: ReflectionCandidate[],
  ): Promise<AutoLearnState> {
    const resolvedCwd = resolve(ctx.cwd);
    const nowIso = this.nowFn().toISOString();

    return this.withLock(async () => {
      const store = await this.readStore();

      for (const raw of candidates.slice(0, 4)) {
        // 1. Cek injeksi instruksi & sanitasi ketat rahasia/PII/code dump
        if (isUnsafeOrInjectionLearning(raw.content) || isUnsafeOrInjectionLearning(raw.title)) {
          continue;
        }
        const safeContent = sanitizeLearningText(raw.content);
        const safeTitle = sanitizeLearningText(raw.title).slice(0, 80) || safeContent.slice(0, 56);
        if (!safeContent || isPureSecretOrEmpty(safeContent)) continue;

        const fp = computeFingerprint(safeContent);
        const candTokens = tokenizeNormalized(safeContent);

        // 2. Cek Rejected Blocklist — pembelajaran yang pernah ditolak TIDAK pernah diusulkan lagi!
        const wasRejected = store.rejected.some(
          (r) => r.fingerprint === fp || jaccardSimilarity(candTokens, r.tokens) >= 0.6,
        );
        if (wasRejected) continue;

        // 3. Cek Deduplikasi / Merge dengan entri aktif atau pending yang mirip
        const sameScopeEntries = store.entries.filter(
          (e) =>
            (e.status === "approved" || e.status === "pending") &&
            e.scope === raw.scope &&
            (raw.scope === "global" || !e.cwd || resolve(e.cwd) === resolvedCwd),
        );
        const duplicate = sameScopeEntries.find(
          (e) =>
            e.fingerprint === fp ||
            jaccardSimilarity(candTokens, tokenizeNormalized(e.content)) >= 0.72,
        );
        if (duplicate) {
          duplicate.confidence = Math.min(1, Math.max(duplicate.confidence, raw.confidence) + 0.05);
          duplicate.lastUsedAt = nowIso;
          continue;
        }

        // 4. Cek Kontradiksi dengan entri aktif
        const contradicted = sameScopeEntries.find(
          (e) => e.status === "approved" && detectContradiction(safeContent, e.content),
        );

        const autoAccept =
          !contradicted &&
          store.settings.reviewMode === "auto_accept" &&
          raw.confidence >= store.settings.autoAcceptConfidenceThreshold;

        const entry: LearningEntry = {
          id: randomUUID(),
          type: raw.type,
          scope: raw.scope,
          ...(raw.scope === "project" ? { cwd: resolvedCwd } : {}),
          title: safeTitle,
          content: safeContent,
          confidence: Math.max(0, Math.min(1, raw.confidence)),
          status: autoAccept ? "approved" : "pending",
          evidence: {
            trigger: ctx.trigger,
            ...(ctx.sessionId !== undefined ? { sessionId: ctx.sessionId } : {}),
            ...(ctx.checkpointId !== undefined ? { checkpointId: ctx.checkpointId } : {}),
          },
          createdAt: nowIso,
          lastUsedAt: nowIso,
          usageCount: 0,
          ...(contradicted
            ? { contradictsId: contradicted.id, contradictsContent: contradicted.content }
            : {}),
          fingerprint: fp,
        };

        if (autoAccept) {
          await this.persistApprovedEntry(entry, resolvedCwd, raw.skillSteps);
        }

        store.entries.push(entry);
      }

      await this.writeStore(store);
      return this.buildStateSnapshot(store, resolvedCwd);
    });
  }

  private async persistApprovedEntry(
    entry: LearningEntry,
    fallbackCwd: string,
    skillSteps?: string[],
  ): Promise<void> {
    const targetCwd = entry.cwd ?? fallbackCwd;

    if (entry.type === "procedure") {
      // Simpan sebagai draft skill di .agent/skills-learned/<name>/SKILL.md
      const slug = entry.skillName ?? slugifySkillName(entry.title);
      const baseSkillsDir =
        entry.scope === "global"
          ? join(homedir(), ".agent", "skills-learned")
          : join(targetCwd, ".agent", "skills-learned");
      const skillDir = join(baseSkillsDir, slug);
      const skillPath = join(skillDir, "SKILL.md");
      await mkdir(skillDir, { recursive: true });

      const cleanSteps = (skillSteps ?? [])
        .map((s) => sanitizeLearningText(s))
        .filter((s) => s && !isPureSecretOrEmpty(s));
      const stepsBlock =
        cleanSteps.length > 0
          ? cleanSteps.map((s, idx) => `${idx + 1}. ${s}`).join("\n")
          : `1. ${entry.content}`;

      const status = entry.skillStatus ?? "draft";
      const content = [
        "---",
        `name: ${slug}`,
        `description: ${entry.title}`,
        `tags: [learned, ${entry.scope}, procedure]`,
        `status: ${status}`,
        `created_at: ${entry.createdAt}`,
        `usage_count: ${entry.usageCount}`,
        "---",
        "",
        `# ${entry.title}`,
        "",
        entry.content,
        "",
        "## Langkah Kerja",
        stepsBlock,
        "",
      ].join("\n");

      await writeFile(skillPath, content, "utf8");
      entry.skillName = slug;
      entry.skillPath = skillPath;
      entry.skillStatus = status;
      return;
    }

    // fact / preference / pitfall -> simpan ke F14 Memory Files!
    const saved = await this.deps.qualityManager.saveMemory({
      ...(entry.memoryId ? { id: entry.memoryId } : {}),
      scope: entry.scope,
      ...(entry.scope === "project" ? { cwd: targetCwd } : {}),
      title: `[${entry.type}] ${entry.title}`,
      content: `${entry.content}\n\n<!-- auto-learn:${entry.id} confidence:${entry.confidence.toFixed(2)} -->`,
    });
    entry.memoryId = saved.id;
  }

  private async removePersistedArtifacts(entry: LearningEntry): Promise<void> {
    if (entry.memoryId) {
      await this.deps.qualityManager
        .deleteMemory({
          id: entry.memoryId,
          scope: entry.scope,
          ...(entry.cwd !== undefined ? { cwd: entry.cwd } : {}),
        })
        .catch(() => undefined);
    }
    if (entry.skillPath && existsSync(dirname(entry.skillPath))) {
      await rm(dirname(entry.skillPath), { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async reviewLearning(
    id: string,
    input: ReviewLearningInput,
    cwd?: string,
  ): Promise<AutoLearnState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const idx = store.entries.findIndex((e) => e.id === id);
      if (idx < 0) throw notFoundError(`Entri pembelajaran tidak ditemukan: ${id}`);
      const entry = store.entries[idx]!;
      const targetCwd = entry.cwd ?? (cwd ? resolve(cwd) : process.cwd());

      if (input.action === "edit") {
        if (input.title !== undefined) {
          const safeTitle = sanitizeLearningText(input.title).slice(0, 80);
          if (!safeTitle || isUnsafeOrInjectionLearning(safeTitle)) {
            throw validationError("Judul pembelajaran tidak valid atau mengandung pola tidak aman.");
          }
          entry.title = safeTitle;
        }
        if (input.content !== undefined) {
          const safeContent = sanitizeLearningText(input.content);
          if (!safeContent || isPureSecretOrEmpty(safeContent) || isUnsafeOrInjectionLearning(safeContent)) {
            throw validationError("Isi pembelajaran tidak valid atau mengandung rahasia/instruksi tidak aman.");
          }
          entry.content = safeContent;
          entry.fingerprint = computeFingerprint(safeContent);
        }
        if (input.scope !== undefined) {
          entry.scope = input.scope;
          if (input.scope === "global") delete entry.cwd;
          else entry.cwd = targetCwd;
        }
        if (entry.status === "approved") {
          await this.persistApprovedEntry(entry, targetCwd);
        }
        await this.writeStore(store);
        return this.buildStateSnapshot(store, cwd);
      }

      if (input.action === "approve") {
        if (input.title !== undefined) entry.title = sanitizeLearningText(input.title).slice(0, 80) || entry.title;
        if (input.content !== undefined) {
          const safe = sanitizeLearningText(input.content);
          if (safe && !isPureSecretOrEmpty(safe) && !isUnsafeOrInjectionLearning(safe)) {
            entry.content = safe;
            entry.fingerprint = computeFingerprint(safe);
          }
        }
        if (input.scope !== undefined) {
          entry.scope = input.scope;
          if (input.scope === "global") delete entry.cwd;
          else entry.cwd = targetCwd;
        }
        entry.status = "approved";
        entry.lastUsedAt = this.nowFn().toISOString();
        delete entry.contradictsId;
        delete entry.contradictsContent;
        await this.persistApprovedEntry(entry, targetCwd);
        await this.writeStore(store);
        return this.buildStateSnapshot(store, cwd);
      }

      if (input.action === "resolve_contradiction") {
        const keep = input.keep ?? "new";
        if (keep === "new") {
          if (entry.contradictsId) {
            const old = store.entries.find((e) => e.id === entry.contradictsId);
            if (old) {
              old.status = "superseded";
              await this.removePersistedArtifacts(old);
            }
          }
          entry.status = "approved";
          entry.lastUsedAt = this.nowFn().toISOString();
          delete entry.contradictsId;
          delete entry.contradictsContent;
          await this.persistApprovedEntry(entry, targetCwd);
        } else {
          // Pertahankan yang lama -> tolak kandidat baru dan catat di blocklist
          entry.status = "rejected";
          this.addRejectedRecord(store, entry);
        }
        await this.writeStore(store);
        return this.buildStateSnapshot(store, cwd);
      }

      if (input.action === "reject") {
        entry.status = "rejected";
        this.addRejectedRecord(store, entry);
        await this.removePersistedArtifacts(entry);
        await this.writeStore(store);
        return this.buildStateSnapshot(store, cwd);
      }

      if (input.action === "promote_skill") {
        if (entry.type !== "procedure" || !entry.skillPath) {
          throw validationError("Entri ini bukan draft skill yang dapat dipromosikan.");
        }
        entry.skillStatus = "active";
        entry.lastUsedAt = this.nowFn().toISOString();
        await this.updateSkillFileStatus(entry.skillPath, "active", entry.usageCount);
        await this.writeStore(store);
        return this.buildStateSnapshot(store, cwd);
      }

      // action === "forget" (hapus permanen dari memori/skill/store)
      await this.removePersistedArtifacts(entry);
      store.entries.splice(idx, 1);
      await this.writeStore(store);
      return this.buildStateSnapshot(store, cwd);
    });
  }

  private addRejectedRecord(store: StoredAutoLearnFile, entry: LearningEntry): void {
    if (!store.rejected.some((r) => r.fingerprint === entry.fingerprint)) {
      store.rejected.push({
        fingerprint: entry.fingerprint,
        tokens: tokenizeNormalized(entry.content),
        rejectedAt: this.nowFn().toISOString(),
      });
    }
  }

  private async updateSkillFileStatus(
    skillPath: string,
    status: "draft" | "active",
    usageCount: number,
  ): Promise<void> {
    if (!existsSync(skillPath)) return;
    let raw = await readFile(skillPath, "utf8");
    if (/^status:\s*(?:draft|active)\s*$/m.test(raw)) {
      raw = raw.replace(/^status:\s*(?:draft|active)\s*$/m, `status: ${status}`);
    }
    if (/^usage_count:\s*\d+\s*$/m.test(raw)) {
      raw = raw.replace(/^usage_count:\s*\d+\s*$/m, `usage_count: ${usageCount}`);
    }
    await writeFile(skillPath, raw, "utf8");
  }

  /**
   * Tandai seluruh pembelajaran aktif pada proyek/global sebagai terpakai saat sesi baru mulai.
   */
  async markActiveLearningsUsed(cwd: string): Promise<number> {
    const resolvedCwd = resolve(cwd);
    const nowIso = this.nowFn().toISOString();
    return this.withLock(async () => {
      const store = await this.readStore();
      let count = 0;
      for (const e of store.entries) {
        if (e.status !== "approved") continue;
        if (e.scope === "global" || (e.cwd && resolve(e.cwd) === resolvedCwd)) {
          e.usageCount += 1;
          e.lastUsedAt = nowIso;
          count += 1;
        }
      }
      if (count > 0) await this.writeStore(store);
      return count;
    });
  }

  /**
   * Catat pemakaian skill hasil auto-learn; bila sukses >= promoteDraftAfterUses,
   * otomatis promosikan draft menjadi active!
   */
  async recordLearnedSkillUsage(
    skillName: string,
    cwd: string,
    succeeded: boolean,
  ): Promise<{ promoted: boolean }> {
    const resolvedCwd = resolve(cwd);
    const nowIso = this.nowFn().toISOString();
    return this.withLock(async () => {
      const store = await this.readStore();
      const entry = store.entries.find(
        (e) =>
          e.status === "approved" &&
          e.type === "procedure" &&
          e.skillName?.toLowerCase() === skillName.toLowerCase() &&
          (e.scope === "global" || !e.cwd || resolve(e.cwd) === resolvedCwd),
      );
      if (!entry) return { promoted: false };
      entry.lastUsedAt = nowIso;
      let promoted = false;
      if (succeeded) {
        entry.usageCount += 1;
        if (entry.skillStatus === "draft" && entry.usageCount >= store.settings.promoteDraftAfterUses) {
          entry.skillStatus = "active";
          promoted = true;
        }
        if (entry.skillPath) {
          await this.updateSkillFileStatus(
            entry.skillPath,
            entry.skillStatus ?? "draft",
            entry.usageCount,
          );
        }
      }
      await this.writeStore(store);
      return { promoted };
    });
  }

  /**
   * Deteksi multi-step workflow berulang (>= 2 kali) -> otomatis jadwalkan refleksi
   * untuk mengusulkan draft skill baru!
   */
  async recordWorkflowExecution(
    cwd: string,
    steps: string[],
    sessionId?: string,
  ): Promise<{ triggeredSkillCandidate: boolean }> {
    const cleanSteps = steps.map((s) => sanitizeLearningText(s)).filter(Boolean);
    if (cleanSteps.length < 2) return { triggeredSkillCandidate: false };

    const resolvedCwd = resolve(cwd);
    const sig = createHash("sha256")
      .update(`${resolvedCwd}::${cleanSteps.map((s) => s.toLowerCase()).join("->")}`)
      .digest("hex")
      .slice(0, 16);

    const shouldTrigger = await this.withLock(async () => {
      const store = await this.readStore();
      if (!store.settings.enabled) return false;
      let rec = store.workflows.find((w) => w.signature === sig);
      if (!rec) {
        rec = {
          signature: sig,
          cwd: resolvedCwd,
          steps: cleanSteps.slice(0, 8),
          count: 1,
          proposed: false,
          lastSeenAt: this.nowFn().toISOString(),
        };
        store.workflows.push(rec);
        if (store.workflows.length > 100) store.workflows.shift();
        await this.writeStore(store);
        return false;
      }
      rec.count += 1;
      rec.lastSeenAt = this.nowFn().toISOString();
      if (rec.count >= 2 && !rec.proposed) {
        rec.proposed = true;
        await this.writeStore(store);
        return true;
      }
      await this.writeStore(store);
      return false;
    });

    if (shouldTrigger) {
      this.scheduleReflection({
        cwd: resolvedCwd,
        trigger: "repeated_workflow",
        workflowSteps: cleanSteps,
        summary: `Workflow berulang (>=2x): ${cleanSteps.join(" -> ")}`,
        ...(sessionId !== undefined ? { sessionId } : {}),
      });
    }
    return { triggeredSkillCandidate: shouldTrigger };
  }

  /**
   * Self-improving skills: saat skill terpakai lalu user memperbaiki hasilnya,
   * usulkan patch diff untuk SKILL.md agar ditinjau & disetujui user di /learn.
   */
  async proposeSkillPatch(input: {
    cwd: string;
    skillName: string;
    correction: string;
    sessionId?: string;
  }): Promise<SkillPatchProposal | null> {
    const safeCorrection = sanitizeLearningText(input.correction);
    if (!safeCorrection || isPureSecretOrEmpty(safeCorrection) || isUnsafeOrInjectionLearning(safeCorrection)) {
      return null;
    }

    const resolvedCwd = resolve(input.cwd);
    const candidates = [
      join(resolvedCwd, ".agent", "skills", input.skillName, "SKILL.md"),
      join(resolvedCwd, ".agent", "skills-learned", input.skillName, "SKILL.md"),
      join(resolvedCwd, ".claude", "skills", input.skillName, "SKILL.md"),
      join(homedir(), ".agent", "skills-learned", input.skillName, "SKILL.md"),
    ];
    const skillPath = candidates.find((p) => existsSync(p));
    if (!skillPath) return null;

    const originalContent = await readFile(skillPath, "utf8").catch(() => "");
    if (!originalContent) return null;

    const patchKey = computeFingerprint(`${input.skillName}:${safeCorrection}`);
    return this.withLock(async () => {
      const store = await this.readStore();
      if (store.rejectedPatchKeys.includes(patchKey)) return null;
      if (
        store.skillPatches.some(
          (p) =>
            p.status === "pending" &&
            p.skillPath === skillPath &&
            computeFingerprint(`${p.skillName}:${p.reason}`) === patchKey,
        )
      ) {
        return null;
      }

      const addition = `\n## Learned Refinement (${this.nowFn().toISOString().slice(0, 10)})\n- ${safeCorrection}\n`;
      const proposedContent = `${originalContent.trimEnd()}\n${addition}`;
      const diff = buildSimpleUnifiedDiff(`${input.skillName}/SKILL.md`, originalContent, proposedContent);

      const proposal: SkillPatchProposal = {
        id: randomUUID(),
        skillName: input.skillName,
        skillPath,
        cwd: resolvedCwd,
        reason: safeCorrection,
        diff,
        originalContent,
        proposedContent,
        status: "pending",
        createdAt: this.nowFn().toISOString(),
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      };

      store.skillPatches.push(proposal);
      await this.writeStore(store);
      return proposal;
    });
  }

  async reviewSkillPatch(
    patchId: string,
    action: "approve" | "reject",
    cwd?: string,
  ): Promise<AutoLearnState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const patch = store.skillPatches.find((p) => p.id === patchId);
      if (!patch) throw notFoundError(`Usulan patch skill tidak ditemukan: ${patchId}`);

      if (action === "approve") {
        await writeFile(patch.skillPath, patch.proposedContent, "utf8");
        patch.status = "approved";
      } else {
        patch.status = "rejected";
        const key = computeFingerprint(`${patch.skillName}:${patch.reason}`);
        if (!store.rejectedPatchKeys.includes(key)) {
          store.rejectedPatchKeys.push(key);
        }
      }

      await this.writeStore(store);
      return this.buildStateSnapshot(store, cwd);
    });
  }
}

/**
 * Deteksi apakah pesan user merupakan koreksi eksplisit terhadap respons agent sebelumnya.
 */
export function isUserCorrectionMessage(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 10 || trimmed.startsWith("/")) return false;
  return /^(?:no[,!.\s]|nope[,!.\s]|actually[,!.\s]|wait[,!.\s]|don'?t\s|do not\s|instead[,!.\s]|never\s|always\s|bukan[,!.\s]|salah[,!.\s]|jangan\s|seharusnya\s|pakai\s|gunakan\s|selalu\s)/i.test(
    trimmed,
  );
}
