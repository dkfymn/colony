import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, normalize, relative, resolve } from "node:path";
import {
  skillDiscoverySettingsSchema,
  type ActivateQuarantinedSkillInput,
  type DiscoverGitHubSkillsInput,
  type DiscoverGitHubSkillsResult,
  type GitHubSkillCandidate,
  type InstalledExternalSkill,
  type QuarantineSkillInput,
  type QuarantinedSkillRecord,
  type SkillAuditLogEntry,
  type SkillDiscoverySettings,
  type SkillDiscoveryState,
  type SkillRateLimitInfo,
  type SkillTrustLevel,
  type UpdateSkillDiscoverySettingsInput,
} from "@claude-gui/shared";
import { conflictError, notFoundError, validationError } from "./errors.js";
import { EncryptedSecretStore, isPathInsideWorkspace } from "./safety-policy.js";
import {
  evaluateLicenseCompatibility,
  inspectQuarantineDirectory,
  SkillSpectorGate,
} from "./skillspector-gate.js";

/* ------------------------------------------------------------------ */
/* Helpers: Query Variants, Ranking, Safe Slug                         */
/* ------------------------------------------------------------------ */

const GITHUB_API_BASE = "https://api.github.com";
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_QUARANTINE_FILES = 100;
const MAX_QUARANTINE_TOTAL_BYTES = 5 * 1024 * 1024;

function safeSkillSlug(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return clean || `skill-${randomUUID().slice(0, 8)}`;
}

function tokenizeQuery(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+.-]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Buat 2-3 varian query GitHub dari permintaan user:
 * 1) topik agent-skills + kata kunci inti
 * 2) topik claude-skills / ai-agent-skills + kata kunci inti
 * 3) pencarian deskripsi / SKILL.md
 */
export function buildGitHubQueryVariants(rawQuery: string): string[] {
  const clean = rawQuery.trim().replace(/\s+/g, " ");
  const terms = tokenizeQuery(clean).slice(0, 5);
  const core = terms.length > 0 ? terms.join(" ") : clean.slice(0, 60);
  const variants = [
    `${core} topic:agent-skills`,
    `${core} topic:claude-skills`,
    `${core} "SKILL.md" in:readme,description`,
  ];
  return [...new Set(variants)].slice(0, 3);
}

function resolveTrustLevel(repoFullName: string, verifiedRepos: string[]): SkillTrustLevel {
  const lower = repoFullName.trim().toLowerCase();
  const isVerified = verifiedRepos.some((v) => {
    const clean = v.trim().toLowerCase();
    if (!clean) return false;
    if (clean.endsWith("/*")) {
      return lower.startsWith(clean.slice(0, -1));
    }
    return lower === clean || lower.startsWith(`${clean}/`);
  });
  return isVerified ? "verified" : "community";
}

function scoreCandidate(
  queryTokens: string[],
  cand: Omit<GitHubSkillCandidate, "rankScore" | "matchReason">,
  nowMs: number,
): { rankScore: number; matchReason: string } {
  const haystack = `${cand.name} ${cand.repoFullName} ${cand.description}`.toLowerCase();
  const matched = queryTokens.filter((t) => haystack.includes(t));
  const keywordScore =
    queryTokens.length > 0 ? (matched.length / queryTokens.length) * 40 : 15;
  const starScore = Math.min(15, Math.log10(Math.max(1, cand.stars + 1)) * 5);

  const ageDays = Math.max(0, (nowMs - Date.parse(cand.lastCommitAt)) / 86_400_000);
  const recencyScore = Number.isFinite(ageDays)
    ? ageDays <= 30
      ? 15
      : ageDays <= 180
        ? 10
        : ageDays <= 365
          ? 5
          : 1
    : 3;

  const licenseScore = cand.licenseCompatible ? 10 : 0;
  const readmeScore = cand.hasReadme ? 5 : 0;
  const sizeScore = cand.sizeKb <= 512 ? 10 : cand.sizeKb <= 2048 ? 5 : 0;
  const binaryScore = cand.hasBinaryFiles ? -15 : 5;
  const trustBonus = cand.trustLevel === "verified" ? 15 : 0;

  const rankScore = Math.max(
    0,
    Math.round(
      (keywordScore +
        starScore +
        recencyScore +
        licenseScore +
        readmeScore +
        sizeScore +
        binaryScore +
        trustBonus) *
        10,
    ) / 10,
  );

  const reasons: string[] = [];
  if (matched.length > 0) reasons.push(`cocok kata kunci (${matched.slice(0, 3).join(", ")})`);
  if (cand.trustLevel === "verified") reasons.push("repo terverifikasi");
  if (cand.stars > 0) reasons.push(`${cand.stars} bintang`);
  if (cand.licenseCompatible && cand.license) reasons.push(`lisensi ${cand.license}`);
  if (cand.sizeKb <= 512) reasons.push("ukuran ringkas");
  if (cand.hasBinaryFiles) reasons.push("mengandung file biner");

  return {
    rankScore,
    matchReason: reasons.join(" · ") || "kandidat skill GitHub",
  };
}

/* ------------------------------------------------------------------ */
/* Persistence & Fetch Abstraction                                     */
/* ------------------------------------------------------------------ */

interface CachedSearchEntry {
  cachedAt: number;
  result: DiscoverGitHubSkillsResult;
}

interface StoredDiscoveryFile {
  settings: Omit<SkillDiscoverySettings, "hasGitHubToken">;
  quarantined: QuarantinedSkillRecord[];
  installed: InstalledExternalSkill[];
  auditLog: SkillAuditLogEntry[];
  rateLimit?: SkillRateLimitInfo;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface SkillDiscoveryManagerDeps {
  baseDir?: string;
  skillSpector: SkillSpectorGate;
  secretStore?: EncryptedSecretStore;
  fetchFn?: FetchLike;
  globalSkillsDir?: string;
  now?: () => Date;
}

interface GitHubRepoSearchItem {
  full_name?: string;
  name?: string;
  html_url?: string;
  description?: string | null;
  stargazers_count?: number;
  pushed_at?: string;
  updated_at?: string;
  size?: number;
  default_branch?: string;
  license?: { spdx_id?: string | null; name?: string | null } | null;
}

export class SkillDiscoveryManager {
  private readonly baseDir: string;
  private readonly storeFile: string;
  private readonly quarantineRoot: string;
  private readonly globalSkillsDir: string;
  private readonly skillSpector: SkillSpectorGate;
  private readonly secretStore: EncryptedSecretStore;
  private readonly fetchFn: FetchLike;
  private readonly nowFn: () => Date;
  private readonly searchCache = new Map<string, CachedSearchEntry>();
  private writeLock: Promise<unknown> = Promise.resolve();

  constructor(deps: SkillDiscoveryManagerDeps) {
    this.baseDir = resolve(deps.baseDir ?? join(homedir(), ".claude-gui"));
    this.storeFile = join(this.baseDir, "skill-discovery.json");
    this.quarantineRoot = join(this.baseDir, "skill-quarantine");
    this.globalSkillsDir = resolve(deps.globalSkillsDir ?? join(homedir(), ".agent", "skills"));
    this.skillSpector = deps.skillSpector;
    this.secretStore =
      deps.secretStore ?? new EncryptedSecretStore(join(this.baseDir, "secrets.enc"));
    this.fetchFn = deps.fetchFn ?? ((url, init) => fetch(url, init));
    this.nowFn = deps.now ?? (() => new Date());
  }

  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeLock.catch(() => undefined).then(fn);
    this.writeLock = next;
    return next;
  }

  private async readStore(): Promise<StoredDiscoveryFile> {
    try {
      const parsed = JSON.parse(await readFile(this.storeFile, "utf8")) as Partial<StoredDiscoveryFile>;
      const settingsParsed = skillDiscoverySettingsSchema.parse({
        ...(parsed.settings ?? {}),
        hasGitHubToken: false,
      });
      return {
        settings: {
          installMode: settingsParsed.installMode,
          verifiedRepos: settingsParsed.verifiedRepos,
        },
        quarantined: Array.isArray(parsed.quarantined) ? parsed.quarantined : [],
        installed: Array.isArray(parsed.installed) ? parsed.installed : [],
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
        ...(parsed.rateLimit ? { rateLimit: parsed.rateLimit } : {}),
      };
    } catch {
      const defaults = skillDiscoverySettingsSchema.parse({});
      return {
        settings: {
          installMode: defaults.installMode,
          verifiedRepos: defaults.verifiedRepos,
        },
        quarantined: [],
        installed: [],
        auditLog: [],
      };
    }
  }

  private async writeStore(store: StoredDiscoveryFile): Promise<void> {
    await mkdir(dirname(this.storeFile), { recursive: true });
    await writeFile(this.storeFile, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  }

  private pushAudit(
    store: StoredDiscoveryFile,
    entry: Omit<SkillAuditLogEntry, "id" | "timestamp">,
  ): void {
    store.auditLog.unshift({
      id: randomUUID(),
      timestamp: this.nowFn().toISOString(),
      ...entry,
    });
    if (store.auditLog.length > 200) {
      store.auditLog.length = 200;
    }
  }

  private async buildState(store: StoredDiscoveryFile, cwd?: string): Promise<SkillDiscoveryState> {
    const [health, token] = await Promise.all([
      this.skillSpector.checkHealth(),
      this.secretStore.get("github_token").catch(() => undefined),
    ]);
    const resolvedCwd = cwd ? resolve(cwd) : undefined;
    const installed = store.installed.filter(
      (i) => i.scope === "global" || !resolvedCwd || !i.cwd || resolve(i.cwd) === resolvedCwd,
    );
    return {
      health,
      settings: {
        installMode: store.settings.installMode,
        verifiedRepos: [...store.settings.verifiedRepos],
        hasGitHubToken: Boolean(token && token.trim() !== ""),
      },
      quarantined: [...store.quarantined].sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt)),
      installed: [...installed].sort((a, b) => b.installedAt.localeCompare(a.installedAt)),
      auditLog: store.auditLog.slice(0, 50),
      ...(store.rateLimit ? { rateLimit: store.rateLimit } : {}),
    };
  }

  async getState(cwd?: string): Promise<SkillDiscoveryState> {
    const store = await this.readStore();
    return this.buildState(store, cwd);
  }

  async updateSettings(
    input: UpdateSkillDiscoverySettingsInput,
    cwd?: string,
  ): Promise<SkillDiscoveryState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      if (input.installMode !== undefined) {
        store.settings.installMode = input.installMode;
      }
      if (input.verifiedRepos !== undefined) {
        store.settings.verifiedRepos = [
          ...new Set(input.verifiedRepos.map((r) => r.trim()).filter(Boolean)),
        ];
      }
      if (input.githubToken !== undefined) {
        if (input.githubToken === null || input.githubToken.trim() === "") {
          await this.secretStore.delete("github_token").catch(() => undefined);
        } else {
          await this.secretStore.set("github_token", input.githubToken.trim());
        }
      }
      await this.writeStore(store);
      return this.buildState(store, cwd);
    });
  }

  /* ---------------------------------------------------------------- */
  /* GitHub API Helper with Auth, Rate-Limit Backoff & Offline Guard  */
  /* ---------------------------------------------------------------- */

  private async githubFetchJson(
    url: string,
  ): Promise<{
    ok: boolean;
    status: number;
    data?: unknown;
    rateLimited?: boolean;
    offline?: boolean;
    rateLimit?: SkillRateLimitInfo;
    error?: string;
  }> {
    const token = await this.secretStore.get("github_token").catch(() => undefined);
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "claude-gui-skill-discovery/1.0",
    };
    if (token?.trim()) {
      headers["Authorization"] = `Bearer ${token.trim()}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await this.fetchFn(url, { headers, signal: controller.signal });
      const remRaw = res.headers.get("x-ratelimit-remaining");
      const resetRaw = res.headers.get("x-ratelimit-reset");
      const retryAfterRaw = res.headers.get("retry-after");
      const remaining = remRaw !== null ? Number.parseInt(remRaw, 10) : undefined;
      const resetEpochMs =
        resetRaw !== null && Number.isFinite(Number(resetRaw))
          ? Number(resetRaw) * 1000
          : retryAfterRaw !== null && Number.isFinite(Number(retryAfterRaw))
            ? this.nowFn().getTime() + Number(retryAfterRaw) * 1000
            : undefined;

      const isRateLimited =
        res.status === 429 ||
        (res.status === 403 && (remaining === 0 || retryAfterRaw !== null));

      const rateLimit: SkillRateLimitInfo | undefined =
        remaining !== undefined || isRateLimited
          ? {
              remaining: Number.isFinite(remaining) ? Math.max(0, remaining!) : 0,
              ...(resetEpochMs !== undefined ? { resetAt: new Date(resetEpochMs).toISOString() } : {}),
              ...(isRateLimited
                ? {
                    backedOffUntil: new Date(
                      resetEpochMs ?? this.nowFn().getTime() + 60_000,
                    ).toISOString(),
                  }
                : {}),
            }
          : undefined;

      if (isRateLimited) {
        return {
          ok: false,
          status: res.status,
          rateLimited: true,
          ...(rateLimit ? { rateLimit } : {}),
          error: "Batas rate limit GitHub API tercapai; hasil menggunakan cache/backoff.",
        };
      }

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          ...(rateLimit ? { rateLimit } : {}),
          error: `GitHub API HTTP ${res.status}`,
        };
      }

      const data = (await res.json()) as unknown;
      return {
        ok: true,
        status: res.status,
        data,
        ...(rateLimit ? { rateLimit } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        offline: true,
        error: err instanceof Error ? err.message : "Jaringan tidak tersedia",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Cari skill di GitHub dengan 2-3 varian query, ranking multi-faktor,
   * cache, backoff rate-limit, dan degradasi halus saat offline.
   */
  async discoverSkills(input: DiscoverGitHubSkillsInput): Promise<DiscoverGitHubSkillsResult> {
    const query = input.query.trim();
    const limit = Math.max(1, Math.min(10, input.limit ?? 3));
    const queryVariants = buildGitHubQueryVariants(query);
    const cacheKey = `${query.toLowerCase()}::${limit}`;
    const nowMs = this.nowFn().getTime();

    const cachedEntry = this.searchCache.get(cacheKey);
    if (cachedEntry && nowMs - cachedEntry.cachedAt < SEARCH_CACHE_TTL_MS) {
      return { ...cachedEntry.result, cached: true };
    }

    const store = await this.readStore();
    if (store.rateLimit?.backedOffUntil && Date.parse(store.rateLimit.backedOffUntil) > nowMs) {
      if (cachedEntry) {
        return {
          ...cachedEntry.result,
          cached: true,
          rateLimited: true,
          notice: `GitHub API sedang backoff hingga ${store.rateLimit.backedOffUntil}; menampilkan hasil cache.`,
        };
      }
      return {
        query,
        queryVariants,
        candidates: [],
        cached: false,
        offline: false,
        rateLimited: true,
        notice: `Batas rate limit GitHub API aktif hingga ${store.rateLimit.backedOffUntil}. Tambahkan GitHub token opsional di pengaturan untuk kuota lebih tinggi.`,
      };
    }

    const byRepo = new Map<string, Omit<GitHubSkillCandidate, "rankScore" | "matchReason">>();
    let sawOffline = false;
    let sawRateLimit = false;
    let latestRateLimit: SkillRateLimitInfo | undefined;

    for (const variant of queryVariants) {
      const url = `${GITHUB_API_BASE}/search/repositories?q=${encodeURIComponent(variant)}&sort=stars&order=desc&per_page=5`;
      const res = await this.githubFetchJson(url);
      if (res.rateLimit) latestRateLimit = res.rateLimit;
      if (res.offline) {
        sawOffline = true;
        break;
      }
      if (res.rateLimited) {
        sawRateLimit = true;
        break;
      }
      if (!res.ok || !res.data || typeof res.data !== "object") continue;

      const items = (res.data as { items?: GitHubRepoSearchItem[] }).items;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item.full_name || !item.html_url) continue;
        const key = item.full_name.toLowerCase();
        if (byRepo.has(key)) continue;
        const spdx = item.license?.spdx_id ?? item.license?.name ?? undefined;
        const licenseEval = evaluateLicenseCompatibility(spdx);
        const trustLevel = resolveTrustLevel(item.full_name, store.settings.verifiedRepos);
        byRepo.set(key, {
          id: key,
          name: safeSkillSlug(item.name ?? item.full_name.split("/")[1] ?? "skill"),
          repoFullName: item.full_name,
          repoUrl: item.html_url,
          commitSha: item.default_branch ?? "HEAD",
          skillSubpath: "",
          description: (item.description ?? "Skill agent dari GitHub").slice(0, 240),
          ...(spdx ? { license: spdx } : {}),
          licenseCompatible: licenseEval.compatible,
          stars: typeof item.stargazers_count === "number" ? item.stargazers_count : 0,
          lastCommitAt: item.pushed_at ?? item.updated_at ?? new Date(nowMs).toISOString(),
          hasReadme: true,
          sizeKb: typeof item.size === "number" ? item.size : 0,
          hasBinaryFiles: false,
          files: ["SKILL.md"],
          trustLevel,
        });
      }
    }

    if (latestRateLimit) {
      await this.withLock(async () => {
        const s = await this.readStore();
        s.rateLimit = latestRateLimit!;
        await this.writeStore(s);
      });
    }

    if (sawOffline && byRepo.size === 0) {
      return {
        query,
        queryVariants,
        candidates: [],
        cached: false,
        offline: true,
        rateLimited: false,
        notice:
          "Jaringan tidak tersedia untuk mencari skill di GitHub; agent tetap melanjutkan tugas tanpa skill eksternal.",
      };
    }

    const queryTokens = tokenizeQuery(query);
    const ranked: GitHubSkillCandidate[] = [...byRepo.values()]
      .map((c) => {
        const { rankScore, matchReason } = scoreCandidate(queryTokens, c, nowMs);
        return { ...c, rankScore, matchReason };
      })
      .sort((a, b) => b.rankScore - a.rankScore)
      .slice(0, limit);

    const result: DiscoverGitHubSkillsResult = {
      query,
      queryVariants,
      candidates: ranked,
      cached: false,
      offline: sawOffline,
      rateLimited: sawRateLimit,
      ...(sawRateLimit
        ? {
            notice:
              "GitHub API rate limit tercapai saat pencarian; sebagian hasil berasal dari query sebelum limit atau cache.",
          }
        : ranked.length === 0
          ? { notice: "Tidak ditemukan kandidat skill GitHub yang cocok untuk kueri tersebut." }
          : {}),
    };

    if (ranked.length > 0) {
      this.searchCache.set(cacheKey, { cachedAt: nowMs, result });
    }
    return result;
  }

  /* ---------------------------------------------------------------- */
  /* Quarantine Fetch (SHA-Pinned) + Mandatory SkillSpector Scan       */
  /* ---------------------------------------------------------------- */

  async quarantineFromGitHub(input: QuarantineSkillInput): Promise<QuarantinedSkillRecord> {
    const repoFullName = input.repoFullName.trim().replace(/^\/+|\/+$/g, "");
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoFullName)) {
      throw validationError(`Format repoFullName tidak valid: "${repoFullName}"`);
    }
    const repoUrl = input.repoUrl ?? `https://github.com/${repoFullName}`;
    const subpath = normalize(input.skillSubpath ?? "")
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .replace(/^\.$/, "");
    if (subpath.includes("..")) {
      throw validationError("skillSubpath tidak boleh mengandung traversal '..'.");
    }

    // 1. Pin ke commit SHA eksak (NEVER floating branch!)
    let commitSha = input.commitSha?.trim();
    if (!commitSha || !/^[0-9a-f]{7,64}$/i.test(commitSha)) {
      const ref = commitSha || "HEAD";
      const commitRes = await this.githubFetchJson(
        `${GITHUB_API_BASE}/repos/${repoFullName}/commits/${encodeURIComponent(ref)}`,
      );
      if (!commitRes.ok || !commitRes.data || typeof commitRes.data !== "object") {
        throw conflictError(
          commitRes.error ?? `Gagal mengambil commit SHA untuk ${repoFullName}@${ref}`,
        );
      }
      const sha = (commitRes.data as { sha?: string }).sha;
      if (!sha || !/^[0-9a-f]{7,64}$/i.test(sha)) {
        throw conflictError(`Commit SHA tidak valid dari GitHub untuk ${repoFullName}`);
      }
      commitSha = sha;
    }

    // 2. Ambil daftar file pada commit SHA eksak
    const treeRes = await this.githubFetchJson(
      `${GITHUB_API_BASE}/repos/${repoFullName}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
    );
    if (!treeRes.ok || !treeRes.data || typeof treeRes.data !== "object") {
      throw conflictError(
        treeRes.error ?? `Gagal membaca pohon file untuk ${repoFullName}@${commitSha.slice(0, 8)}`,
      );
    }

    const rawTree = (treeRes.data as { tree?: Array<{ path?: string; type?: string; size?: number }> }).tree;
    if (!Array.isArray(rawTree)) {
      throw conflictError("Respons tree GitHub tidak valid.");
    }

    const prefix = subpath ? `${subpath}/` : "";
    const blobs = rawTree
      .filter((n) => n.type === "blob" && typeof n.path === "string")
      .filter((n) => (prefix ? n.path!.startsWith(prefix) : true))
      .slice(0, MAX_QUARANTINE_FILES);

    if (blobs.length === 0) {
      throw notFoundError(`Tidak ada file ditemukan pada ${repoFullName}${subpath ? `/${subpath}` : ""}.`);
    }

    // 3. Unduh semua file (termasuk file tersembunyi!) ke folder karantina terisolasi
    const quarantineId = randomUUID();
    const quarantineDir = join(this.quarantineRoot, quarantineId);
    await mkdir(quarantineDir, { recursive: true });

    let totalBytes = 0;
    try {
      for (const blob of blobs) {
        const relPath = prefix ? blob.path!.slice(prefix.length) : blob.path!;
        if (!relPath || relPath.includes("..") || relPath.startsWith("/")) continue;
        const destAbs = resolve(quarantineDir, relPath);
        if (!isPathInsideWorkspace(quarantineDir, destAbs)) continue;

        const rawUrl = `https://raw.githubusercontent.com/${repoFullName}/${commitSha}/${blob.path!}`;
        const fileRes = await this.fetchFn(rawUrl, {
          headers: { "User-Agent": "claude-gui-skill-discovery/1.0" },
        });
        if (!fileRes.ok) continue;
        const buf = Buffer.from(await fileRes.arrayBuffer());
        totalBytes += buf.byteLength;
        if (totalBytes > MAX_QUARANTINE_TOTAL_BYTES) {
          throw conflictError("Ukuran skill melebihi batas keamanan karantina (5 MB).");
        }
        await mkdir(dirname(destAbs), { recursive: true });
        await writeFile(destAbs, buf);
      }

      const skillName = safeSkillSlug(
        input.name ?? (subpath ? subpath.split("/").pop()! : repoFullName.split("/")[1]!),
      );
      return await this.registerQuarantinedFolder({
        quarantineId,
        quarantineDir,
        name: skillName,
        repoFullName,
        repoUrl,
        commitSha,
        ...(input.license !== undefined ? { license: input.license } : {}),
        runScan: input.runScan !== false,
      });
    } catch (err) {
      await rm(quarantineDir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  /**
   * Daftarkan folder yang sudah diunduh ke karantina (juga dipakai test untuk menguji
   * skenario unscanned / malicious / fail-closed tanpa ketergantungan jaringan eksternal).
   */
  async registerQuarantinedFolder(input: {
    quarantineId?: string;
    quarantineDir: string;
    name: string;
    repoFullName: string;
    repoUrl: string;
    commitSha: string;
    license?: string;
    runScan?: boolean;
    skipLlmStage?: boolean;
  }): Promise<QuarantinedSkillRecord> {
    const quarantineId = input.quarantineId ?? randomUUID();
    const targetDir = join(this.quarantineRoot, quarantineId);
    if (resolve(input.quarantineDir) !== resolve(targetDir)) {
      await mkdir(targetDir, { recursive: true });
      await cp(input.quarantineDir, targetDir, { recursive: true });
    }

    const store = await this.readStore();
    const trustLevel = resolveTrustLevel(input.repoFullName, store.settings.verifiedRepos);
    const inspected = await inspectQuarantineDirectory(targetDir);

    let record: QuarantinedSkillRecord = {
      quarantineId,
      name: safeSkillSlug(input.name),
      repoFullName: input.repoFullName,
      repoUrl: input.repoUrl,
      commitSha: input.commitSha,
      contentHash: inspected.contentHash,
      quarantineDir: targetDir,
      files: inspected.files,
      scriptFiles: inspected.scriptFiles,
      ...(input.license !== undefined ? { license: input.license } : {}),
      trustLevel,
      scanned: false,
      fetchedAt: this.nowFn().toISOString(),
    };

    if (input.runScan !== false) {
      const { report } = await this.skillSpector.scanQuarantinedDirectory({
        quarantineDir: targetDir,
        commitSha: input.commitSha,
        trustLevel,
        ...(input.license !== undefined ? { license: input.license } : {}),
        ...(input.skipLlmStage !== undefined ? { skipLlmStage: input.skipLlmStage } : {}),
      });
      record = { ...record, scanned: true, scanReport: report };
    }

    await this.withLock(async () => {
      const s = await this.readStore();
      s.quarantined.push(record);
      this.pushAudit(s, {
        action: "quarantine",
        skillName: record.name,
        repoUrl: record.repoUrl,
        commitSha: record.commitSha,
        contentHash: record.contentHash,
      });
      if (record.scanReport) {
        this.pushAudit(s, {
          action: "scan",
          skillName: record.name,
          repoUrl: record.repoUrl,
          commitSha: record.commitSha,
          contentHash: record.contentHash,
          verdict: record.scanReport.verdict,
          note: `stage=${record.scanReport.stage} score=${record.scanReport.riskScore} tool=${record.scanReport.toolVersion}`,
        });
      }
      await this.writeStore(s);
    });

    return record;
  }

  async rescanQuarantinedSkill(
    quarantineId: string,
    options: { skipLlmStage?: boolean } = {},
  ): Promise<QuarantinedSkillRecord> {
    const store = await this.readStore();
    const record = store.quarantined.find((q) => q.quarantineId === quarantineId);
    if (!record) throw notFoundError(`Skill karantina tidak ditemukan: ${quarantineId}`);
    if (!existsSync(record.quarantineDir)) {
      throw notFoundError("Direktori karantina sudah tidak tersedia di disk.");
    }

    const { report, inspected } = await this.skillSpector.scanQuarantinedDirectory({
      quarantineDir: record.quarantineDir,
      commitSha: record.commitSha,
      trustLevel: record.trustLevel,
      ...(record.license !== undefined ? { license: record.license } : {}),
      forceRescan: true,
      ...(options.skipLlmStage !== undefined ? { skipLlmStage: options.skipLlmStage } : {}),
    });

    return this.withLock(async () => {
      const s = await this.readStore();
      const target = s.quarantined.find((q) => q.quarantineId === quarantineId);
      if (!target) throw notFoundError(`Skill karantina tidak ditemukan: ${quarantineId}`);
      target.contentHash = inspected.contentHash;
      target.files = inspected.files;
      target.scriptFiles = inspected.scriptFiles;
      target.scanned = true;
      target.scanReport = report;
      this.pushAudit(s, {
        action: "scan",
        skillName: target.name,
        repoUrl: target.repoUrl,
        commitSha: target.commitSha,
        contentHash: target.contentHash,
        verdict: report.verdict,
        note: `rescan stage=${report.stage} score=${report.riskScore} tool=${report.toolVersion}`,
      });
      await this.writeStore(s);
      return target;
    });
  }

  /* ---------------------------------------------------------------- */
  /* MANDATORY ACTIVATION GATE (NEVER BYPASSABLE!)                     */
  /* ---------------------------------------------------------------- */

  async activateQuarantinedSkill(
    input: ActivateQuarantinedSkillInput,
  ): Promise<{ installed: InstalledExternalSkill; state: SkillDiscoveryState }> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const idx = store.quarantined.findIndex((q) => q.quarantineId === input.quarantineId);
      if (idx < 0) throw notFoundError(`Skill karantina tidak ditemukan: ${input.quarantineId}`);
      const record = store.quarantined[idx]!;

      // 1. GERBANG WAJIB (NO BYPASS): Skill yang belum dipindai atau gagal scan TIDAK PERNAH boleh aktif!
      if (!record.scanned || !record.scanReport) {
        throw conflictError(
          "DIBLOKIR: Skill belum dipindai oleh NVIDIA SkillSpector dan tidak pernah boleh diaktifkan.",
        );
      }
      const report = record.scanReport;
      if (
        report.scanner !== "nvidia-skillspector" ||
        !report.executionSuccessful ||
        !report.isComplete ||
        report.stage === "failed"
      ) {
        throw conflictError(
          `DIBLOKIR (fail-closed): Pemindaian NVIDIA SkillSpector tidak selesai atau gagal (${report.llmError ?? "execution failed"}). Skill tetap di karantina.`,
        );
      }

      // 2. Verifikasi integritas hash file di karantina tidak berubah sejak pemindaian
      if (!existsSync(record.quarantineDir)) {
        throw notFoundError("Folder karantina hilang sebelum aktivasi.");
      }
      const currentInspection = await inspectQuarantineDirectory(record.quarantineDir);
      if (currentInspection.contentHash !== report.contentHash) {
        throw conflictError(
          "Isi folder karantina berubah sejak pemindaian terakhir; wajib jalankan pemindaian ulang sebelum aktivasi.",
        );
      }

      // 3. Kebijakan auto-install (dilarang jika static-only, ada skrip, ada warning, atau bukan verified!)
      if (input.autoInstall) {
        if (store.settings.installMode !== "auto_verified") {
          throw conflictError("Auto-install dinonaktifkan; mode saat ini memerlukan persetujuan manual.");
        }
        if (report.stage !== "full") {
          throw conflictError(
            "Auto-install diblokir karena hasil scan hanya static-only (tahap LLM gagal/tidak tersedia). Wajib persetujuan manual.",
          );
        }
        if (!report.autoInstallAllowed || report.verdict !== "clean" || record.trustLevel !== "verified") {
          throw conflictError(
            "Auto-install hanya diizinkan untuk skill verified yang bersih penuh tanpa skrip eksekusi.",
          );
        }
      }

      // 4. Penanganan Verdict BLOCK (Critical/High findings) — hanya bisa di-override manual per skill + dicatat!
      let overriddenBlock = false;
      if (report.verdict === "block") {
        if (!input.overrideBlock) {
          throw conflictError(
            "DIBLOKIR oleh NVIDIA SkillSpector (temuan Critical/High). Baca temuan secara saksama sebelum memutuskan override eksplisit.",
          );
        }
        if (!input.overrideReason || input.overrideReason.trim().length < 4) {
          throw validationError("Override blokir wajib menyertakan alasan singkat untuk log audit.");
        }
        overriddenBlock = true;
      }

      // 5. Skill dengan skrip/executable WAJIB persetujuan eksplisit setelah melihat kode!
      if ((report.hasExecutableScripts || currentInspection.hasExecutableScripts) && !input.approvedScripts) {
        throw conflictError(
          "Skill mengandung skrip/file eksekusi. Tinjau kode skrip terlebih dahulu dan konfirmasi persetujuan eksplisit.",
        );
      }

      // 6. Tentukan direktori target aktif
      const scope = input.scope ?? "project";
      if (scope === "project" && !input.cwd) {
        throw validationError("cwd proyek wajib diisi untuk instalasi skill cakupan project.");
      }
      const skillsBaseDir =
        scope === "global"
          ? this.globalSkillsDir
          : join(resolve(input.cwd!), ".agent", "skills");
      const safeName = safeSkillSlug(record.name);
      const installDir = join(skillsBaseDir, safeName);

      if (!isPathInsideWorkspace(skillsBaseDir, installDir)) {
        throw validationError("Nama skill menghasilkan path instalasi yang tidak valid.");
      }

      // Hapus versi lama bila ada, lalu salin bersih dari karantina
      await rm(installDir, { recursive: true, force: true }).catch(() => undefined);
      await mkdir(installDir, { recursive: true });
      await cp(record.quarantineDir, installDir, { recursive: true });

      const nowIso = this.nowFn().toISOString();
      const installed: InstalledExternalSkill = {
        id: randomUUID(),
        name: safeName,
        scope,
        ...(scope === "project" && input.cwd ? { cwd: resolve(input.cwd) } : {}),
        installDir,
        repoFullName: record.repoFullName,
        repoUrl: record.repoUrl,
        commitSha: record.commitSha,
        contentHash: record.contentHash,
        ...(record.license !== undefined ? { license: record.license } : {}),
        trustLevel: record.trustLevel,
        enabled: true,
        installedAt: nowIso,
        updatedAt: nowIso,
        overriddenBlock,
        scanReport: report,
      };

      // Simpan laporan scan & metadata SHA/URL bersama skill terpasang
      await writeFile(
        join(installDir, ".skill-meta.json"),
        `${JSON.stringify(installed, null, 2)}\n`,
        "utf8",
      );

      // Bersihkan entri & folder karantina setelah berhasil aktif
      store.quarantined.splice(idx, 1);
      await rm(record.quarantineDir, { recursive: true, force: true }).catch(() => undefined);

      // Ganti bila sudah pernah terpasang dengan nama & scope sama
      store.installed = store.installed.filter(
        (x) => !(x.name === safeName && x.scope === scope && x.cwd === installed.cwd),
      );
      store.installed.push(installed);

      this.pushAudit(store, {
        action: overriddenBlock ? "override_install" : "install",
        skillName: safeName,
        repoUrl: record.repoUrl,
        commitSha: record.commitSha,
        contentHash: record.contentHash,
        verdict: report.verdict,
        note: overriddenBlock
          ? `OVERRIDE BLOCK: ${input.overrideReason!.trim()}`
          : `scope=${scope} stage=${report.stage} trust=${record.trustLevel}`,
      });

      await this.writeStore(store);
      const state = await this.buildState(store, input.cwd);
      return { installed, state };
    });
  }

  async removeQuarantinedSkill(quarantineId: string, cwd?: string): Promise<SkillDiscoveryState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const idx = store.quarantined.findIndex((q) => q.quarantineId === quarantineId);
      if (idx < 0) throw notFoundError(`Skill karantina tidak ditemukan: ${quarantineId}`);
      const record = store.quarantined[idx]!;
      store.quarantined.splice(idx, 1);
      await rm(record.quarantineDir, { recursive: true, force: true }).catch(() => undefined);
      this.pushAudit(store, {
        action: "reject",
        skillName: record.name,
        repoUrl: record.repoUrl,
        commitSha: record.commitSha,
        contentHash: record.contentHash,
        ...(record.scanReport ? { verdict: record.scanReport.verdict } : {}),
        note: "Dihapus dari karantina oleh pengguna.",
      });
      await this.writeStore(store);
      return this.buildState(store, cwd);
    });
  }

  async toggleInstalledSkill(
    id: string,
    enabled: boolean,
    cwd?: string,
  ): Promise<SkillDiscoveryState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const item = store.installed.find((i) => i.id === id);
      if (!item) throw notFoundError(`Skill terpasang tidak ditemukan: ${id}`);

      item.enabled = enabled;
      item.updatedAt = this.nowFn().toISOString();
      const metaPath = join(item.installDir, ".skill-meta.json");
      if (existsSync(item.installDir)) {
        await writeFile(metaPath, `${JSON.stringify(item, null, 2)}\n`, "utf8");
      }

      this.pushAudit(store, {
        action: enabled ? "enable" : "disable",
        skillName: item.name,
        repoUrl: item.repoUrl,
        commitSha: item.commitSha,
        contentHash: item.contentHash,
        verdict: item.scanReport.verdict,
      });

      await this.writeStore(store);
      return this.buildState(store, cwd);
    });
  }

  async uninstallSkill(id: string, cwd?: string): Promise<SkillDiscoveryState> {
    return this.withLock(async () => {
      const store = await this.readStore();
      const idx = store.installed.findIndex((i) => i.id === id);
      if (idx < 0) throw notFoundError(`Skill terpasang tidak ditemukan: ${id}`);
      const item = store.installed[idx]!;

      // Hapus direktori skill sepenuhnya dari disk
      if (existsSync(item.installDir)) {
        await rm(item.installDir, { recursive: true, force: true });
      }
      store.installed.splice(idx, 1);

      this.pushAudit(store, {
        action: "uninstall",
        skillName: item.name,
        repoUrl: item.repoUrl,
        commitSha: item.commitSha,
        contentHash: item.contentHash,
        verdict: item.scanReport.verdict,
        note: `Menghapus penuh direktori ${relative(homedir(), item.installDir) || item.name}`,
      });

      await this.writeStore(store);
      return this.buildState(store, cwd);
    });
  }
}
