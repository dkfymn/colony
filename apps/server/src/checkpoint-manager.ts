import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { CheckpointSummary, RestoreCheckpointResult } from "@claude-gui/shared";
import { notFoundError, validationError } from "./errors.js";

const execFileAsync = promisify(execFile);

const EXCLUDE_RULES = [
  ".git/",
  "node_modules/",
  "dist/",
  "build/",
  ".next/",
  ".nuxt/",
  ".turbo/",
  ".venv/",
  "venv/",
  "__pycache__/",
  "target/",
  ".cache/",
  "release/",
].join("\n") + "\n";

interface StoredCheckpoint {
  checkpointId: string;
  sessionId: string;
  cwd: string;
  turnIndex: number;
  timestamp: string;
  prompt: string;
  commitHash: string;
  changedFiles: string[];
  restoredFrom?: string;
}

interface WorkspaceCheckpointStore {
  checkpoints: StoredCheckpoint[];
}

export interface CheckpointManagerOptions {
  /** Direktori penyimpanan shadow-git & metadata (default ~/.claude-gui/checkpoints). */
  baseDir?: string;
}

/**
 * F01/F02 CheckpointManager berbasis shadow-git terisolasi.
 *
 * - Menggunakan GIT_DIR di ~/.claude-gui/checkpoints/<hash>/repo.git +
 *   GIT_WORK_TREE=<cwd>, sehingga TIDAK PERNAH menyentuh atau mengotori
 *   folder `.git/` milik proyek user, dan tetap bekerja 100% pada folder
 *   non-git.
 * - Setiap snapshot dipin di ref `refs/claude-gui/cp/<checkpointId>` agar
 *   bisa di-restore maju maupun mundur berkali-kali.
 * - Sebelum setiap operasi restore, working tree saat ini di-snapshot dulu
 *   sebagai backup otomatis agar perubahan manual (uncommitted) milik user
 *   tidak pernah hilang.
 */
export class CheckpointManager {
  private readonly baseDir: string;
  private readonly lockByWorkspace = new Map<string, Promise<unknown>>();

  constructor(options: CheckpointManagerOptions = {}) {
    this.baseDir = resolve(options.baseDir ?? join(homedir(), ".claude-gui", "checkpoints"));
  }

  private workspaceKey(cwd: string): string {
    return createHash("sha256").update(resolve(cwd)).digest("hex").slice(0, 16);
  }

  private workspacePaths(cwd: string): { dir: string; gitDir: string; metaFile: string } {
    const dir = join(this.baseDir, this.workspaceKey(cwd));
    return {
      dir,
      gitDir: join(dir, "repo.git"),
      metaFile: join(dir, "checkpoints.json"),
    };
  }

  private withWorkspaceLock<T>(cwd: string, fn: () => Promise<T>): Promise<T> {
    const key = resolve(cwd);
    const prev = this.lockByWorkspace.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.lockByWorkspace.set(key, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.lockByWorkspace.get(key) === next) {
          this.lockByWorkspace.delete(key);
        }
      });
    return next;
  }

  private async runGit(cwd: string, gitDir: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      env: {
        ...process.env,
        GIT_DIR: gitDir,
        GIT_WORK_TREE: cwd,
        GIT_TERMINAL_PROMPT: "0",
      },
      maxBuffer: 16 * 1024 * 1024,
    });
    return stdout;
  }

  private async ensureShadowRepo(cwd: string): Promise<{ gitDir: string; metaFile: string }> {
    const resolvedCwd = resolve(cwd);
    try {
      if (!(await stat(resolvedCwd)).isDirectory()) {
        throw validationError(`Bukan direktori: ${cwd}`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "ApiError") throw err;
      throw validationError(`Direktori tidak ditemukan: ${cwd}`);
    }

    const { dir, gitDir, metaFile } = this.workspacePaths(resolvedCwd);
    await mkdir(dir, { recursive: true });

    let exists = false;
    try {
      await stat(join(gitDir, "HEAD"));
      exists = true;
    } catch {
      exists = false;
    }

    if (!exists) {
      await mkdir(gitDir, { recursive: true });
      await execFileAsync("git", ["init", "--bare", gitDir], {
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      await this.runGit(resolvedCwd, gitDir, ["config", "core.bare", "false"]);
      await this.runGit(resolvedCwd, gitDir, ["config", "core.worktree", resolvedCwd]);
      await this.runGit(resolvedCwd, gitDir, ["config", "user.name", "Claude GUI Checkpoint"]);
      await this.runGit(resolvedCwd, gitDir, ["config", "user.email", "checkpoint@claude-gui.local"]);
      await this.runGit(resolvedCwd, gitDir, ["config", "commit.gpgsign", "false"]);
    }

    // Pastikan info/exclude selalu terpasang agar .git/ dan node_modules/ tak pernah tersentuh.
    await mkdir(join(gitDir, "info"), { recursive: true });
    await writeFile(join(gitDir, "info", "exclude"), EXCLUDE_RULES, "utf8");
    return { gitDir, metaFile };
  }

  private async readStore(metaFile: string): Promise<WorkspaceCheckpointStore> {
    try {
      const raw = await readFile(metaFile, "utf8");
      const parsed = JSON.parse(raw) as Partial<WorkspaceCheckpointStore>;
      if (Array.isArray(parsed.checkpoints)) {
        return { checkpoints: parsed.checkpoints };
      }
    } catch {
      // file belum ada
    }
    return { checkpoints: [] };
  }

  private async writeStore(metaFile: string, store: WorkspaceCheckpointStore): Promise<void> {
    await writeFile(metaFile, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  }

  private async snapshotCommit(
    cwd: string,
    gitDir: string,
    checkpointId: string,
    label: string,
  ): Promise<string> {
    await this.runGit(cwd, gitDir, ["add", "-A"]);
    await this.runGit(cwd, gitDir, [
      "commit",
      "--allow-empty",
      "--no-verify",
      "-m",
      `checkpoint:${checkpointId} ${label.slice(0, 80)}`,
    ]);
    const sha = (await this.runGit(cwd, gitDir, ["rev-parse", "HEAD"])).trim();
    await this.runGit(cwd, gitDir, ["update-ref", `refs/claude-gui/cp/${checkpointId}`, sha]);
    return sha;
  }

  private async diffFilesAgainstCommit(
    cwd: string,
    gitDir: string,
    commitHash: string,
  ): Promise<string[]> {
    const files = new Set<string>();
    try {
      const diffOut = await this.runGit(cwd, gitDir, ["diff", "--name-only", commitHash]);
      for (const line of diffOut.split("\n")) {
        const trimmed = line.trim();
        if (trimmed) files.add(trimmed);
      }
    } catch {
      // abaikan bila commit belum bisa di-diff
    }
    try {
      const untrackedOut = await this.runGit(cwd, gitDir, [
        "ls-files",
        "--others",
        "--exclude-standard",
      ]);
      for (const line of untrackedOut.split("\n")) {
        const trimmed = line.trim();
        if (trimmed) files.add(trimmed);
      }
    } catch {
      // abaikan
    }
    return [...files].sort();
  }

  /**
   * Ambil snapshot working tree SEBELUM agent turn dijalankan.
   * Otomatis mencakup seluruh file uncommitted milik user.
   */
  async createCheckpoint(input: {
    sessionId: string;
    cwd: string;
    turnIndex: number;
    prompt: string;
    restoredFrom?: string;
  }): Promise<CheckpointSummary> {
    const resolvedCwd = resolve(input.cwd);
    return this.withWorkspaceLock(resolvedCwd, async () => {
      const { gitDir, metaFile } = await this.ensureShadowRepo(resolvedCwd);
      const checkpointId = `cp-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const commitHash = await this.snapshotCommit(resolvedCwd, gitDir, checkpointId, input.prompt);
      const entry: StoredCheckpoint = {
        checkpointId,
        sessionId: input.sessionId,
        cwd: resolvedCwd,
        turnIndex: input.turnIndex,
        timestamp: new Date().toISOString(),
        prompt: input.prompt.slice(0, 200),
        commitHash,
        changedFiles: [],
        ...(input.restoredFrom !== undefined ? { restoredFrom: input.restoredFrom } : {}),
      };
      const store = await this.readStore(metaFile);
      store.checkpoints.push(entry);
      await this.writeStore(metaFile, store);
      return this.toSummary(entry);
    });
  }

  /**
   * Perbarui daftar `changedFiles` untuk checkpoint tertentu (dipanggil setelah
   * turn selesai atau saat daftar checkpoint diminta).
   */
  async refreshChangedFiles(cwd: string, checkpointId: string): Promise<string[]> {
    const resolvedCwd = resolve(cwd);
    return this.withWorkspaceLock(resolvedCwd, async () => {
      const { gitDir, metaFile } = await this.ensureShadowRepo(resolvedCwd);
      const store = await this.readStore(metaFile);
      const entry = store.checkpoints.find((c) => c.checkpointId === checkpointId);
      if (!entry) return [];
      const changed = await this.diffFilesAgainstCommit(resolvedCwd, gitDir, entry.commitHash);
      entry.changedFiles = changed;
      await this.writeStore(metaFile, store);
      return changed;
    });
  }

  async listCheckpoints(sessionId: string, cwd: string): Promise<CheckpointSummary[]> {
    const resolvedCwd = resolve(cwd);
    return this.withWorkspaceLock(resolvedCwd, async () => {
      const { gitDir, metaFile } = await this.ensureShadowRepo(resolvedCwd);
      const store = await this.readStore(metaFile);
      const list = store.checkpoints.filter((c) => c.sessionId === sessionId);
      if (list.length > 0) {
        // Perbarui changedFiles untuk checkpoint terbaru agar UI selalu akurat.
        const latest = list[list.length - 1]!;
        latest.changedFiles = await this.diffFilesAgainstCommit(
          resolvedCwd,
          gitDir,
          latest.commitHash,
        );
        await this.writeStore(metaFile, store);
      }
      return list.map((c) => this.toSummary(c));
    });
  }

  async findCheckpointForTurn(
    sessionId: string,
    cwd: string,
    turnIndex: number,
  ): Promise<CheckpointSummary | undefined> {
    const list = await this.listCheckpoints(sessionId, cwd);
    return list.find((c) => c.restoredFrom === undefined && c.turnIndex === turnIndex);
  }

  /**
   * Kembalikan working tree ke kondisi persis sebelum checkpoint `checkpointId`.
   * WAJIB membuat backup snapshot kondisi saat ini terlebih dahulu agar
   * perubahan manual user tidak pernah hilang.
   */
  async restoreCheckpoint(input: {
    sessionId: string;
    cwd: string;
    checkpointId: string;
  }): Promise<RestoreCheckpointResult> {
    const resolvedCwd = resolve(input.cwd);
    return this.withWorkspaceLock(resolvedCwd, async () => {
      const { gitDir, metaFile } = await this.ensureShadowRepo(resolvedCwd);
      const store = await this.readStore(metaFile);
      const target = store.checkpoints.find(
        (c) => c.checkpointId === input.checkpointId && c.sessionId === input.sessionId,
      );
      if (!target) {
        throw notFoundError(`Checkpoint tidak ditemukan: ${input.checkpointId}`);
      }

      // Hitung file yang akan berubah akibat restore.
      const restoredFiles = await this.diffFilesAgainstCommit(
        resolvedCwd,
        gitDir,
        target.commitHash,
      );

      // 1. Snapshot kondisi working tree saat ini terlebih dahulu (auto-backup)
      //    supaya perubahan uncommitted user tidak pernah hilang.
      const backupId = `cp-backup-${Date.now()}-${randomUUID().slice(0, 6)}`;
      const backupSha = await this.snapshotCommit(
        resolvedCwd,
        gitDir,
        backupId,
        `Auto-backup sebelum restore ke turn #${target.turnIndex + 1}`,
      );
      store.checkpoints.push({
        checkpointId: backupId,
        sessionId: input.sessionId,
        cwd: resolvedCwd,
        turnIndex: target.turnIndex,
        timestamp: new Date().toISOString(),
        prompt: `Auto-backup sebelum restore (${target.prompt.slice(0, 60)})`,
        commitHash: backupSha,
        changedFiles: restoredFiles,
        restoredFrom: target.checkpointId,
      });

      // 2. Restore working tree ke commitHash target dan bersihkan file baru
      //    (tanpa menyentuh .git/ maupun direktori ignored).
      await this.runGit(resolvedCwd, gitDir, ["reset", "--hard", target.commitHash]);
      await this.runGit(resolvedCwd, gitDir, [
        "clean",
        "-fd",
        "-e",
        ".git",
        "-e",
        "node_modules",
      ]);

      await this.writeStore(metaFile, store);

      return {
        ok: true,
        checkpointId: target.checkpointId,
        restoredFiles,
      };
    });
  }

  private toSummary(entry: StoredCheckpoint): CheckpointSummary {
    return {
      checkpointId: entry.checkpointId,
      sessionId: entry.sessionId,
      turnIndex: entry.turnIndex,
      timestamp: entry.timestamp,
      prompt: entry.prompt,
      changedFiles: [...entry.changedFiles],
      ...(entry.restoredFrom !== undefined ? { restoredFrom: entry.restoredFrom } : {}),
    };
  }
}
