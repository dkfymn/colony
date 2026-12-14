import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type {
  ModelProfile,
  ProviderHealthState,
  ProviderStatusEntry,
  RoutingConfig,
  RoutingState,
  TaskRouteKind,
  TokenCounter,
  UsageLimits,
  UsageSummary,
} from "@claude-gui/shared";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function inferProviderFromModel(modelId: string): string {
  const clean = modelId.trim();
  if (!clean) return "default";
  if (clean.includes("/")) {
    return clean.split("/")[0]!.toLowerCase();
  }
  const lower = clean.toLowerCase();
  if (lower.includes("claude")) return "anthropic";
  if (lower.includes("gemini")) return "google";
  if (lower.includes("gpt") || lower.startsWith("o1") || lower.startsWith("o3") || lower.startsWith("o4")) {
    return "openai";
  }
  if (lower.includes("qwen")) return "qwen";
  if (lower.includes("deepseek")) return "deepseek";
  if (lower.includes("llama")) return "meta";
  return "9router";
}

export function inferDefaultContextWindow(modelId: string): number {
  const lower = modelId.toLowerCase();
  // Hormati suffix kapasitas eksplisit pada nama model/combo (mis. top-models[1m], claude-opus-4-6[1m], model[200k])
  const explicitMatch = /\[(\d+(?:\.\d+)?)(m|k)\]/i.exec(lower);
  if (explicitMatch) {
    const amount = Number.parseFloat(explicitMatch[1]!);
    const unit = explicitMatch[2]!.toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      return Math.round(amount * (unit === "m" ? 1_000_000 : 1_000));
    }
  }
  if (lower.includes("gemini")) return 256_000;
  if (lower.includes("claude")) return 200_000;
  if (lower.includes("gpt-4o") || lower.includes("gpt-4.1") || lower.includes("o3") || lower.includes("o4")) {
    return 128_000;
  }
  if (lower.includes("deepseek") || lower.includes("qwen")) return 64_000;
  if (lower.includes("mini") || lower.includes("8b") || lower.includes("7b") || lower.includes("haiku")) {
    return 32_000;
  }
  return 64_000;
}

export function inferSupportsVision(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes("claude-3") ||
    lower.includes("claude-4") ||
    lower.includes("sonnet") ||
    lower.includes("opus") ||
    lower.includes("gemini") ||
    lower.includes("gpt-4o") ||
    lower.includes("gpt-4.1") ||
    lower.includes("vision") ||
    lower.includes("-vl")
  );
}

export function classifyTaskType(prompt: string): TaskRouteKind {
  const lower = prompt.toLowerCase();
  if (
    /\b(refactor|architect|arsitektur|debug|bug|error|crash|fix|perbaiki|implement|migrasi|migration|security|keamanan|optimiz|performance|test suite|desain sistem)\b/.test(
      lower,
    )
  ) {
    return "strong";
  }
  if (
    prompt.length < 180 &&
    /\b(rename|format|ringkas|summarize|summary|typo|comment|komentar|translate|terjemahkan|rapikan|list|daftar)\b/.test(
      lower,
    )
  ) {
    return "fast";
  }
  return "general";
}

function todayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function emptyCounter(): TokenCounter {
  return { inputTokens: 0, outputTokens: 0, requests: 0 };
}

/* ------------------------------------------------------------------ */
/* F06: Usage & Quota Tracker (token & request only — zero currency)   */
/* ------------------------------------------------------------------ */

const DEFAULT_USAGE_LIMITS: UsageLimits = {
  dailySoftTokenLimit: 0,
  dailyHardTokenLimit: 0,
  dailySoftRequestLimit: 0,
  dailyHardRequestLimit: 0,
};

interface PersistedUsageFile {
  date: string;
  today: TokenCounter;
  bySession: Record<string, TokenCounter>;
  byModel: Record<string, TokenCounter>;
  byProvider: Record<string, ProviderStatusEntry>;
  limits: UsageLimits;
}

export class UsageTracker {
  private readonly filePath: string;
  private data: PersistedUsageFile | null = null;

  constructor(filePath?: string) {
    this.filePath = resolve(filePath ?? join(homedir(), ".claude-gui", "usage-stats.json"));
  }

  private async ensureLoaded(): Promise<PersistedUsageFile> {
    const today = todayKey();
    if (this.data && this.data.date === today) {
      this.refreshExpiredCooldowns(this.data);
      return this.data;
    }
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedUsageFile>;
      if (parsed.date === today && parsed.today) {
        this.data = {
          date: today,
          today: parsed.today,
          bySession: parsed.bySession ?? {},
          byModel: parsed.byModel ?? {},
          byProvider: parsed.byProvider ?? {},
          limits: { ...DEFAULT_USAGE_LIMITS, ...(parsed.limits ?? {}) },
        };
        this.refreshExpiredCooldowns(this.data);
        return this.data;
      }
      // Hari berganti: reset counter harian tapi pertahankan limits!
      this.data = {
        date: today,
        today: emptyCounter(),
        bySession: {},
        byModel: {},
        byProvider: {},
        limits: { ...DEFAULT_USAGE_LIMITS, ...(parsed.limits ?? {}) },
      };
      await this.persist();
      return this.data;
    } catch {
      this.data = {
        date: today,
        today: emptyCounter(),
        bySession: {},
        byModel: {},
        byProvider: {},
        limits: { ...DEFAULT_USAGE_LIMITS },
      };
      return this.data;
    }
  }

  private refreshExpiredCooldowns(data: PersistedUsageFile): void {
    const nowMs = Date.now();
    for (const entry of Object.values(data.byProvider)) {
      if (entry.state !== "healthy" && entry.resetAt) {
        const resetMs = Date.parse(entry.resetAt);
        if (!Number.isNaN(resetMs) && nowMs >= resetMs) {
          entry.state = "healthy";
          entry.consecutiveFailures = 0;
          delete entry.resetAt;
          delete entry.lastError;
        }
      }
    }
  }

  private async persist(): Promise<void> {
    if (!this.data) return;
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
  }

  async recordUsage(input: {
    sessionId: string;
    modelId: string;
    provider?: string;
    inputTokens: number;
    outputTokens: number;
    requests?: number;
  }): Promise<UsageSummary> {
    const data = await this.ensureLoaded();
    const inTok = Math.max(0, Math.round(input.inputTokens));
    const outTok = Math.max(0, Math.round(input.outputTokens));
    const reqs = Math.max(1, Math.round(input.requests ?? 1));
    const model = input.modelId.trim() || "unknown";
    const provider = (input.provider ?? inferProviderFromModel(model)).toLowerCase();

    data.today.inputTokens += inTok;
    data.today.outputTokens += outTok;
    data.today.requests += reqs;

    const sess = data.bySession[input.sessionId] ?? emptyCounter();
    sess.inputTokens += inTok;
    sess.outputTokens += outTok;
    sess.requests += reqs;
    data.bySession[input.sessionId] = sess;

    const mod = data.byModel[model] ?? emptyCounter();
    mod.inputTokens += inTok;
    mod.outputTokens += outTok;
    mod.requests += reqs;
    data.byModel[model] = mod;

    const prov = data.byProvider[provider] ?? {
      provider,
      state: "healthy" as ProviderHealthState,
      requestsToday: 0,
      inputTokensToday: 0,
      outputTokensToday: 0,
      consecutiveFailures: 0,
    };
    prov.requestsToday += reqs;
    prov.inputTokensToday += inTok;
    prov.outputTokensToday += outTok;
    prov.state = "healthy";
    prov.consecutiveFailures = 0;
    delete prov.resetAt;
    delete prov.lastError;
    data.byProvider[provider] = prov;

    await this.persist();
    return this.buildSummary(data);
  }

  async markProviderStatus(input: {
    provider: string;
    state: ProviderHealthState;
    resetSeconds?: number;
    error?: string;
  }): Promise<UsageSummary> {
    const data = await this.ensureLoaded();
    const key = input.provider.toLowerCase();
    const prov = data.byProvider[key] ?? {
      provider: key,
      state: "healthy" as ProviderHealthState,
      requestsToday: 0,
      inputTokensToday: 0,
      outputTokensToday: 0,
      consecutiveFailures: 0,
    };
    prov.state = input.state;
    if (input.state === "healthy") {
      prov.consecutiveFailures = 0;
      delete prov.resetAt;
      delete prov.lastError;
    } else {
      prov.consecutiveFailures += 1;
      if (input.resetSeconds !== undefined && input.resetSeconds > 0) {
        prov.resetAt = new Date(Date.now() + input.resetSeconds * 1000).toISOString();
      }
      if (input.error) {
        prov.lastError = input.error.slice(0, 200);
      }
    }
    data.byProvider[key] = prov;
    await this.persist();
    return this.buildSummary(data);
  }

  async isProviderBlocked(provider: string): Promise<boolean> {
    const data = await this.ensureLoaded();
    const entry = data.byProvider[provider.toLowerCase()];
    if (!entry) return false;
    return entry.state === "exhausted" || entry.state === "rate_limited";
  }

  async updateLimits(patch: Partial<UsageLimits>): Promise<UsageSummary> {
    const data = await this.ensureLoaded();
    data.limits = {
      dailySoftTokenLimit: Math.max(0, Math.round(patch.dailySoftTokenLimit ?? data.limits.dailySoftTokenLimit)),
      dailyHardTokenLimit: Math.max(0, Math.round(patch.dailyHardTokenLimit ?? data.limits.dailyHardTokenLimit)),
      dailySoftRequestLimit: Math.max(0, Math.round(patch.dailySoftRequestLimit ?? data.limits.dailySoftRequestLimit)),
      dailyHardRequestLimit: Math.max(0, Math.round(patch.dailyHardRequestLimit ?? data.limits.dailyHardRequestLimit)),
    };
    await this.persist();
    return this.buildSummary(data);
  }

  async getSummary(): Promise<UsageSummary> {
    const data = await this.ensureLoaded();
    return this.buildSummary(data);
  }

  private buildSummary(data: PersistedUsageFile): UsageSummary {
    const totalTokens = data.today.inputTokens + data.today.outputTokens;
    const totalRequests = data.today.requests;
    const softLimitReached =
      (data.limits.dailySoftTokenLimit > 0 && totalTokens >= data.limits.dailySoftTokenLimit) ||
      (data.limits.dailySoftRequestLimit > 0 && totalRequests >= data.limits.dailySoftRequestLimit);
    const hardLimitReached =
      (data.limits.dailyHardTokenLimit > 0 && totalTokens >= data.limits.dailyHardTokenLimit) ||
      (data.limits.dailyHardRequestLimit > 0 && totalRequests >= data.limits.dailyHardRequestLimit);

    return {
      date: data.date,
      today: { ...data.today },
      bySession: { ...data.bySession },
      byModel: { ...data.byModel },
      byProvider: { ...data.byProvider },
      limits: { ...data.limits },
      softLimitReached,
      hardLimitReached,
    };
  }
}

/* ------------------------------------------------------------------ */
/* F07 / F09: Combo-Aware Model Router & Capability Profiles           */
/* ------------------------------------------------------------------ */

const DEFAULT_ROUTING_CONFIG: RoutingConfig = {
  comboOrder: [],
  autoRouteByTask: true,
  autoFallbackOnError: true,
  cooldownSeconds: 60,
  autoCompactThresholdPct: 80,
  compactKeepLastTurns: 4,
  leanContextEnabled: true,
  loopMaxRepeatErrors: 3,
  loopMaxNoProgressTurns: 8,
};

interface PersistedRoutingFile {
  config: RoutingConfig;
  profiles: Record<string, ModelProfile>;
}

export function isRecoverableFallbackError(message: string): {
  recoverable: boolean;
  isRateLimit: boolean;
  isExhausted: boolean;
} {
  const lower = message.toLowerCase();
  const isExhausted =
    /\b(quota\s+exceeded|daily\s+limit|credit\s+balance|exhausted|insufficient_quota|out\s+of\s+quota)\b/.test(
      lower,
    );
  const isRateLimit =
    isExhausted ||
    /\b(429|rate[_\s-]?limit|too\s+many\s+requests|throttl)\b/.test(lower);
  const isServerOrTimeout =
    /\b(500|502|503|504|529|overloaded|bad\s+gateway|service\s+unavailable|timed?\s*out|econnreset|empty\s+response|invalid\s+tool)\b/.test(
      lower,
    );
  return {
    recoverable: isRateLimit || isServerOrTimeout,
    isRateLimit,
    isExhausted,
  };
}

export class ModelRouter {
  private readonly filePath: string;
  private readonly usageTracker: UsageTracker;
  private data: PersistedRoutingFile | null = null;

  constructor(usageTracker: UsageTracker, filePath?: string) {
    this.usageTracker = usageTracker;
    this.filePath = resolve(filePath ?? join(homedir(), ".claude-gui", "routing-config.json"));
  }

  private async ensureLoaded(): Promise<PersistedRoutingFile> {
    if (this.data) return this.data;
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedRoutingFile>;
      this.data = {
        config: { ...DEFAULT_ROUTING_CONFIG, ...(parsed.config ?? {}) },
        profiles: parsed.profiles ?? {},
      };
      return this.data;
    } catch {
      this.data = {
        config: { ...DEFAULT_ROUTING_CONFIG },
        profiles: {},
      };
      return this.data;
    }
  }

  private async persist(): Promise<void> {
    if (!this.data) return;
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
  }

  private getOrCreateProfile(data: PersistedRoutingFile, modelId: string): ModelProfile {
    const existing = data.profiles[modelId];
    if (existing) {
      // Auto-heal stale 64k fallback from older versions when modelId explicitly declares [1m]/[200k]/etc.
      if (existing.contextWindow === 64_000 && /\[(\d+(?:\.\d+)?)(m|k)\]/i.test(modelId)) {
        const inferred = inferDefaultContextWindow(modelId);
        if (inferred !== 64_000) existing.contextWindow = inferred;
      }
      return existing;
    }
    const created: ModelProfile = {
      modelId,
      provider: inferProviderFromModel(modelId),
      contextWindow: inferDefaultContextWindow(modelId),
      supportsTools: true,
      supportsVision: inferSupportsVision(modelId),
      reliabilityScore: 85,
      totalCalls: 0,
      failures: 0,
    };
    data.profiles[modelId] = created;
    return created;
  }

  private isInCooldown(profile: ModelProfile): boolean {
    if (!profile.cooldownUntil) return false;
    const until = Date.parse(profile.cooldownUntil);
    if (Number.isNaN(until) || Date.now() >= until) {
      delete profile.cooldownUntil;
      return false;
    }
    return true;
  }

  async getConfig(): Promise<RoutingConfig> {
    const data = await this.ensureLoaded();
    return { ...data.config, comboOrder: [...data.config.comboOrder] };
  }

  async updateConfig(patch: Partial<RoutingConfig>): Promise<RoutingState> {
    const data = await this.ensureLoaded();
    data.config = {
      ...data.config,
      ...patch,
      comboOrder:
        patch.comboOrder !== undefined
          ? patch.comboOrder.map((m) => m.trim()).filter(Boolean)
          : data.config.comboOrder,
    };
    for (const modelId of data.config.comboOrder) {
      this.getOrCreateProfile(data, modelId);
    }
    await this.persist();
    return this.getState();
  }

  async setModelProfile(
    modelId: string,
    patch: Partial<Pick<ModelProfile, "contextWindow" | "supportsTools" | "supportsVision" | "provider">>,
  ): Promise<ModelProfile> {
    const data = await this.ensureLoaded();
    const prof = this.getOrCreateProfile(data, modelId);
    if (patch.contextWindow !== undefined && patch.contextWindow > 0) {
      prof.contextWindow = Math.round(patch.contextWindow);
    }
    if (patch.supportsTools !== undefined) prof.supportsTools = patch.supportsTools;
    if (patch.supportsVision !== undefined) prof.supportsVision = patch.supportsVision;
    if (patch.provider !== undefined) prof.provider = patch.provider;
    await this.persist();
    return { ...prof };
  }

  async recordSuccess(modelId: string, observedContextWindow?: number): Promise<void> {
    if (!modelId.trim()) return;
    const data = await this.ensureLoaded();
    const prof = this.getOrCreateProfile(data, modelId);
    prof.totalCalls += 1;
    delete prof.cooldownUntil;
    prof.reliabilityScore = Math.min(100, Math.round(prof.reliabilityScore * 0.85 + 15));
    if (observedContextWindow && observedContextWindow > 0) {
      prof.contextWindow = Math.round(observedContextWindow);
    }
    await this.persist();
  }

  async recordFailure(input: {
    modelId: string;
    error: string;
    isRateLimit?: boolean;
    isExhausted?: boolean;
    resetSeconds?: number;
  }): Promise<void> {
    if (!input.modelId.trim()) return;
    const data = await this.ensureLoaded();
    const prof = this.getOrCreateProfile(data, input.modelId);
    prof.totalCalls += 1;
    prof.failures += 1;
    prof.reliabilityScore = Math.max(5, Math.round(prof.reliabilityScore * 0.7));
    const cooldownSec = input.resetSeconds ?? data.config.cooldownSeconds;
    prof.cooldownUntil = new Date(Date.now() + cooldownSec * 1000).toISOString();
    await this.persist();

    if (input.isExhausted || input.isRateLimit) {
      await this.usageTracker.markProviderStatus({
        provider: prof.provider,
        state: input.isExhausted ? "exhausted" : "rate_limited",
        resetSeconds: input.isExhausted ? Math.max(cooldownSec, 3600) : cooldownSec,
        error: input.error,
      });
    }
  }

  /**
   * Pilih model terbaik sesuai prompt, override manual, kesehatan provider,
   * cooldown, dan combo order 9Router.
   */
  async selectModel(input: {
    requestedModel?: string;
    prompt: string;
    excludeModels?: Set<string>;
  }): Promise<{ modelId?: string; taskKind: TaskRouteKind; reason: string }> {
    const data = await this.ensureLoaded();
    const exclude = input.excludeModels ?? new Set<string>();
    const taskKind = classifyTaskType(input.prompt);

    const isEligible = async (modelId: string): Promise<boolean> => {
      if (!modelId || exclude.has(modelId)) return false;
      const prof = this.getOrCreateProfile(data, modelId);
      if (this.isInCooldown(prof)) return false;
      if (await this.usageTracker.isProviderBlocked(prof.provider)) return false;
      return true;
    };

    // 1. Override manual per pesan selalu menang (kecuali sedang di-exclude saat retry).
    if (input.requestedModel && (await isEligible(input.requestedModel))) {
      return { modelId: input.requestedModel, taskKind, reason: "manual-override" };
    }

    const combo = data.config.comboOrder;

    // 2. Task-type routing bila diaktifkan.
    if (data.config.autoRouteByTask) {
      if (taskKind === "fast") {
        const fastCandidate = data.config.fastModelId ?? combo[combo.length - 1];
        if (fastCandidate && (await isEligible(fastCandidate))) {
          return { modelId: fastCandidate, taskKind, reason: "task-fast" };
        }
      } else if (taskKind === "strong") {
        const strongCandidate = data.config.strongModelId ?? combo[0];
        if (strongCandidate && (await isEligible(strongCandidate))) {
          return { modelId: strongCandidate, taskKind, reason: "task-strong" };
        }
      }
    }

    // 3. Ikuti urutan comboOrder pertama yang sehat dan tidak cooldown.
    for (const candidate of combo) {
      if (await isEligible(candidate)) {
        return { modelId: candidate, taskKind, reason: "combo-order" };
      }
    }

    // 4. Fallback bila requestedModel ada tapi combo kosong.
    if (input.requestedModel && !exclude.has(input.requestedModel)) {
      return { modelId: input.requestedModel, taskKind, reason: "requested-fallback" };
    }

    return { taskKind, reason: "default-router" };
  }

  /**
   * Pilih model fallback berikutnya dalam comboOrder secara instan (<1ms)
   * ketika model saat ini gagal (429 / 5xx / timeout / empty / malformed tool).
   */
  async pickFallbackModel(
    failedModelId: string | undefined,
    triedModels: Set<string>,
  ): Promise<string | undefined> {
    const data = await this.ensureLoaded();
    if (!data.config.autoFallbackOnError) return undefined;
    const tried = new Set(triedModels);
    if (failedModelId) tried.add(failedModelId);

    for (const candidate of data.config.comboOrder) {
      if (tried.has(candidate)) continue;
      const prof = this.getOrCreateProfile(data, candidate);
      if (this.isInCooldown(prof)) continue;
      if (await this.usageTracker.isProviderBlocked(prof.provider)) continue;
      return candidate;
    }
    return undefined;
  }

  /**
   * F09 Lean Context: bila leanContextEnabled aktif dan combo memiliki beberapa model,
   * gunakan context window TERKECIL di dalam combo sebagai budget agar tidak overflow
   * saat fallback ke model kecil.
   */
  async getEffectiveContextBudget(activeModelId?: string): Promise<number> {
    const data = await this.ensureLoaded();
    if (data.config.leanContextEnabled && data.config.comboOrder.length > 0) {
      const windows = data.config.comboOrder.map(
        (id) => this.getOrCreateProfile(data, id).contextWindow,
      );
      return Math.min(...windows);
    }
    if (activeModelId) {
      return this.getOrCreateProfile(data, activeModelId).contextWindow;
    }
    return 128_000;
  }

  async getState(): Promise<RoutingState> {
    const data = await this.ensureLoaded();
    for (const id of data.config.comboOrder) {
      this.getOrCreateProfile(data, id);
    }
    const effectiveContextBudget = await this.getEffectiveContextBudget();
    return {
      config: { ...data.config, comboOrder: [...data.config.comboOrder] },
      profiles: Object.values(data.profiles).map((p) => ({ ...p })),
      effectiveContextBudget,
    };
  }
}
