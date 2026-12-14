import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import type {
  ClaudeConfigSummary,
  FileContentResult,
  FileTreeNode,
  FileTreeResult,
  GitChangedFile,
  GitDiffResult,
  GitStatusResult,
  ListWorkspacesResult,
  WorkspaceFolder,
} from "@claude-gui/shared";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import { forbiddenCwdError, validationError } from "./errors.js";
import { isPathInsideWorkspace } from "./safety-policy.js";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  "release",
  "graphify-out",
  ".cache",
  "coverage",
]);

const MAX_TREE_NODES = 1200;
const MAX_FILE_BYTES = 256 * 1024;

function isIgnoredStatusPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((seg) => IGNORED_DIRS.has(seg))) return true;
  const base = segments[segments.length - 1] ?? "";
  return base === ".DS_Store" || base === "Thumbs.db";
}

async function runGit(cwd: string, args: string[]): Promise<{ stdout: string; stderr: string; ok: boolean }> {
  try {
    const res = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      timeout: 15_000,
    });
    return { stdout: res.stdout, stderr: res.stderr, ok: true };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    return { stdout: e.stdout ?? "", stderr: e.stderr ?? "", ok: false };
  }
}

async function assertValidWorkspaceDir(cwd: string, config: ServerConfig): Promise<string> {
  const resolved = resolve(cwd);
  if (!isPathUnderRoots(resolved, config.allowedRoots)) {
    throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
  }
  try {
    const s = await stat(resolved);
    if (!s.isDirectory()) throw validationError(`Bukan direktori: ${cwd}`);
  } catch (err) {
    if (err instanceof Error && err.name === "ApiError") throw err;
    throw validationError(`Direktori tidak ditemukan: ${cwd}`);
  }
  return resolved;
}

function assertPathInsideCwd(cwd: string, relPath: string): string {
  const cleanRel = relPath.replace(/^@/, "").trim();
  if (cleanRel === "") throw validationError("Path file tidak boleh kosong");
  const full = resolve(cwd, cleanRel);
  const rel = relative(cwd, full);
  if (
    rel.startsWith("..") ||
    rel === ".." ||
    resolve(cwd, rel) !== full ||
    !isPathInsideWorkspace(cwd, cleanRel)
  ) {
    throw forbiddenCwdError(`Path file keluar dari workspace: ${relPath}`);
  }
  return full;
}

async function probeGitFolder(dirPath: string): Promise<{ isGit: boolean; branch?: string }> {
  const check = await runGit(dirPath, ["rev-parse", "--is-inside-work-tree"]);
  if (!check.ok || check.stdout.trim() !== "true") return { isGit: false };
  const branchRes = await runGit(dirPath, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = branchRes.ok ? branchRes.stdout.trim() : undefined;
  return branch ? { isGit: true, branch } : { isGit: true };
}

export async function listWorkspaces(config: ServerConfig): Promise<ListWorkspacesResult> {
  const seen = new Set<string>();
  const folders: WorkspaceFolder[] = [];

  const pushDir = async (dirPath: string) => {
    const resolved = resolve(dirPath);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    const gitInfo = await probeGitFolder(resolved);
    folders.push({
      path: resolved,
      name: basename(resolved) || resolved,
      isGit: gitInfo.isGit,
      ...(gitInfo.branch !== undefined ? { branch: gitInfo.branch } : {}),
    });
  };

  for (const root of config.allowedRoots) {
    const resolvedRoot = resolve(root);
    let rootStat;
    try {
      rootStat = await stat(resolvedRoot);
    } catch {
      continue;
    }
    if (!rootStat.isDirectory()) continue;

    // Jika root itu sendiri merupakan proyek git, sertakan langsung.
    const rootGit = await probeGitFolder(resolvedRoot);
    if (rootGit.isGit) {
      await pushDir(resolvedRoot);
    }

    // Pindai subdirektori langsung (mis. ~/Documents/Code/*).
    let entries;
    try {
      entries = await readdir(resolvedRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    const subdirs = entries
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith(".") && !IGNORED_DIRS.has(e.name))
      .map((e) => join(resolvedRoot, e.name))
      .sort((a, b) => a.localeCompare(b));

    for (const sub of subdirs) {
      try {
        if ((await stat(sub)).isDirectory()) {
          await pushDir(sub);
        }
      } catch {
        // symlink rusak diabaikan
      }
    }

    // Jika root bukan git dan tidak punya subfolder, tampilkan root itu sendiri.
    if (folders.length === 0) {
      await pushDir(resolvedRoot);
    }
  }

  return { workspaces: folders, allowedRoots: [...config.allowedRoots] };
}

export async function allowWorkspace(config: ServerConfig, dirPath: string): Promise<WorkspaceFolder> {
  const resolved = resolve(dirPath);
  let info;
  try {
    info = await stat(resolved);
  } catch {
    throw validationError(`Direktori tidak ditemukan: ${dirPath}`);
  }
  if (!info.isDirectory()) {
    throw validationError(`Bukan direktori: ${dirPath}`);
  }
  if (!isPathUnderRoots(resolved, config.allowedRoots)) {
    config.allowedRoots.push(resolved);
  }
  const gitInfo = await probeGitFolder(resolved);
  return {
    path: resolved,
    name: basename(resolved) || resolved,
    isGit: gitInfo.isGit,
    ...(gitInfo.branch !== undefined ? { branch: gitInfo.branch } : {}),
  };
}

function parseNumstat(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const add = parts[0] === "-" ? 0 : Number.parseInt(parts[0] ?? "0", 10) || 0;
    const del = parts[1] === "-" ? 0 : Number.parseInt(parts[1] ?? "0", 10) || 0;
    const filePath = parts.slice(2).join("\t");
    const prev = map.get(filePath);
    map.set(filePath, {
      additions: (prev?.additions ?? 0) + add,
      deletions: (prev?.deletions ?? 0) + del,
    });
  }
  return map;
}

function mapPorcelainStatus(xy: string): { status: GitChangedFile["status"]; staged: boolean } {
  if (xy === "??") return { status: "?", staged: false };
  const x = xy[0] ?? " ";
  const y = xy[1] ?? " ";
  const staged = x !== " " && x !== "?";
  const code = x !== " " ? x : y;
  if (code === "A") return { status: "A", staged };
  if (code === "D") return { status: "D", staged };
  if (code === "R") return { status: "R", staged };
  return { status: "M", staged };
}

export async function getGitStatus(config: ServerConfig, cwd: string): Promise<GitStatusResult> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const gitInfo = await probeGitFolder(resolved);
  if (!gitInfo.isGit) {
    return { isGit: false, files: [] };
  }

  const [porcelain, unstagedNum, stagedNum] = await Promise.all([
    runGit(resolved, ["status", "--porcelain=v1", "-uall"]),
    runGit(resolved, ["diff", "--numstat"]),
    runGit(resolved, ["diff", "--cached", "--numstat"]),
  ]);

  const stats = parseNumstat(unstagedNum.stdout);
  for (const [p, v] of parseNumstat(stagedNum.stdout)) {
    const prev = stats.get(p);
    stats.set(p, {
      additions: (prev?.additions ?? 0) + v.additions,
      deletions: (prev?.deletions ?? 0) + v.deletions,
    });
  }

  const files: GitChangedFile[] = [];
  for (const rawLine of porcelain.stdout.split("\n")) {
    if (rawLine.length < 4) continue;
    const xy = rawLine.slice(0, 2);
    let filePath = rawLine.slice(3).trim();
    // Handle rename "old -> new"
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").pop() ?? filePath;
    }
    // Strip surrounding quotes if git quoted a path
    if (filePath.startsWith("\"") && filePath.endsWith("\"")) {
      filePath = filePath.slice(1, -1);
    }
    if (isIgnoredStatusPath(filePath)) continue;
    const { status, staged } = mapPorcelainStatus(xy);
    let additions = stats.get(filePath)?.additions ?? 0;
    let deletions = stats.get(filePath)?.deletions ?? 0;

    if (status === "?" && additions === 0) {
      try {
        const full = assertPathInsideCwd(resolved, filePath);
        const s = await stat(full);
        if (s.isFile() && s.size <= MAX_FILE_BYTES) {
          const buf = await readFile(full);
          if (!buf.subarray(0, 8192).includes(0)) {
            additions = buf.toString("utf8").split("\n").length;
          }
        }
      } catch {
        // abaikan
      }
    }

    files.push({ path: filePath, status, staged, additions, deletions });
  }

  return {
    isGit: true,
    ...(gitInfo.branch !== undefined ? { branch: gitInfo.branch } : {}),
    files,
  };
}

export async function getGitDiff(
  config: ServerConfig,
  cwd: string,
  relPath: string,
): Promise<GitDiffResult> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const fullPath = assertPathInsideCwd(resolved, relPath);
  const cleanRel = relative(resolved, fullPath);

  // Cek apakah untracked
  const statusRes = await runGit(resolved, ["status", "--porcelain=v1", "--", cleanRel]);
  const isUntracked = statusRes.stdout.trimStart().startsWith("??");

  let diffText = "";
  let isBinary = false;

  if (isUntracked) {
    try {
      const buf = await readFile(fullPath);
      if (buf.subarray(0, 8192).includes(0)) {
        isBinary = true;
        diffText = `Binary file ${cleanRel} (untracked)`;
      } else {
        const text = buf.subarray(0, MAX_FILE_BYTES).toString("utf8");
        const lines = text.split("\n");
        diffText = [
          `diff --git a/${cleanRel} b/${cleanRel}`,
          "new file mode 100644",
          "--- /dev/null",
          `+++ b/${cleanRel}`,
          `@@ -0,0 +1,${String(lines.length)} @@`,
          ...lines.map((l) => `+${l}`),
        ].join("\n");
      }
    } catch {
      diffText = "";
    }
  } else {
    // Bandingkan working tree terhadap HEAD (mencakup staged + unstaged).
    const headDiff = await runGit(resolved, ["diff", "HEAD", "--", cleanRel]);
    diffText = headDiff.ok && headDiff.stdout.trim() !== ""
      ? headDiff.stdout
      : (await runGit(resolved, ["diff", "--", cleanRel])).stdout;
    if (!diffText.trim()) {
      const cachedDiff = await runGit(resolved, ["diff", "--cached", "--", cleanRel]);
      diffText = cachedDiff.stdout;
    }
    if (diffText.includes("Binary files ")) isBinary = true;
  }

  let additions = 0;
  let deletions = 0;
  for (const line of diffText.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }

  return {
    path: cleanRel,
    diff: diffText,
    additions,
    deletions,
    ...(isBinary ? { isBinary: true } : {}),
  };
}

export async function stageGitFile(config: ServerConfig, cwd: string, relPath?: string): Promise<{ ok: boolean }> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const args = relPath ? ["add", "--", relative(resolved, assertPathInsideCwd(resolved, relPath))] : ["add", "-A"];
  const res = await runGit(resolved, args);
  if (!res.ok) throw validationError(res.stderr.trim() || "git add gagal");
  return { ok: true };
}

export async function unstageGitFile(config: ServerConfig, cwd: string, relPath?: string): Promise<{ ok: boolean }> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const args = relPath
    ? ["reset", "HEAD", "--", relative(resolved, assertPathInsideCwd(resolved, relPath))]
    : ["reset", "HEAD"];
  const res = await runGit(resolved, args);
  if (!res.ok) throw validationError(res.stderr.trim() || "git reset gagal");
  return { ok: true };
}

export async function revertGitFile(config: ServerConfig, cwd: string, relPath?: string): Promise<{ ok: boolean }> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  if (relPath) {
    const cleanRel = relative(resolved, assertPathInsideCwd(resolved, relPath));
    // Unstage dulu bila staged, lalu checkout dari HEAD
    await runGit(resolved, ["reset", "HEAD", "--", cleanRel]);
    const res = await runGit(resolved, ["checkout", "--", cleanRel]);
    if (!res.ok) {
      throw validationError(res.stderr.trim() || "git revert/checkout file gagal (file baru/untracked tidak dihapus otomatis)");
    }
    return { ok: true };
  }
  await runGit(resolved, ["reset", "HEAD"]);
  const res = await runGit(resolved, ["checkout", "--", "."]);
  if (!res.ok) throw validationError(res.stderr.trim() || "git checkout gagal");
  return { ok: true };
}

export async function initGitRepo(config: ServerConfig, cwd: string): Promise<{ ok: boolean }> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const res = await runGit(resolved, ["init", "-b", "main"]);
  if (!res.ok) throw validationError(res.stderr.trim() || "git init gagal");
  return { ok: true };
}

export async function listWorkspaceFiles(
  config: ServerConfig,
  cwd: string,
  showHidden = false,
): Promise<FileTreeResult> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const gitStatus = await getGitStatus(config, resolved).catch(() => ({ isGit: false, files: [] as GitChangedFile[] }));
  const statusMap = new Map<string, GitChangedFile["status"]>();
  for (const f of gitStatus.files) statusMap.set(f.path, f.status);

  let count = 0;
  let truncated = false;

  async function walk(dir: string, depth: number): Promise<FileTreeNode[]> {
    if (depth > 8 || count >= MAX_TREE_NODES) {
      truncated = true;
      return [];
    }
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs: FileTreeNode[] = [];
    const files: FileTreeNode[] = [];

    for (const d of dirents) {
      if (count >= MAX_TREE_NODES) {
        truncated = true;
        break;
      }
      if (IGNORED_DIRS.has(d.name)) continue;
      if (!showHidden && d.name.startsWith(".")) continue;

      const full = join(dir, d.name);
      const rel = relative(resolved, full);
      count += 1;

      if (d.isDirectory()) {
        const children = await walk(full, depth + 1);
        dirs.push({ name: d.name, path: rel, kind: "dir", children });
      } else if (d.isFile()) {
        const gs = statusMap.get(rel);
        files.push({
          name: d.name,
          path: rel,
          kind: "file",
          ...(gs !== undefined ? { gitStatus: gs } : {}),
        });
      }
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));
    return [...dirs, ...files];
  }

  const entries = await walk(resolved, 0);
  return {
    cwd: resolved,
    entries,
    ...(truncated ? { truncated: true } : {}),
  };
}

export async function readWorkspaceFile(
  config: ServerConfig,
  cwd: string,
  relPath: string,
): Promise<FileContentResult> {
  const resolved = await assertValidWorkspaceDir(cwd, config);
  const full = assertPathInsideCwd(resolved, relPath);
  const cleanRel = relative(resolved, full);

  let info;
  try {
    info = await stat(full);
  } catch {
    throw validationError(`File tidak ditemukan: ${cleanRel}`);
  }
  if (!info.isFile()) throw validationError(`Bukan file biasa: ${cleanRel}`);

  const buf = await readFile(full);
  const slice = buf.subarray(0, MAX_FILE_BYTES);
  const isBinary = slice.subarray(0, 8192).includes(0);
  if (isBinary) {
    return {
      path: cleanRel,
      content: "",
      size: info.size,
      isBinary: true,
    };
  }
  return {
    path: cleanRel,
    content: slice.toString("utf8"),
    size: info.size,
    ...(info.size > MAX_FILE_BYTES ? { truncated: true } : {}),
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function getClaudeConfig(config: ServerConfig, cwd?: string): Promise<ClaudeConfigSummary> {
  const permissions = { allow: [] as string[], deny: [] as string[], defaultMode: undefined as string | undefined };
  const mcpServers: ClaudeConfigSummary["mcpServers"] = [];
  const skills: ClaudeConfigSummary["skills"] = [];
  const claudeMdFiles: string[] = [];
  let language: string | undefined;

  // 1. Baca ~/.claude/settings.json (TANPA env/secret!)
  try {
    const raw = JSON.parse(await readFile(config.settingsFile, "utf8")) as unknown;
    if (isRecord(raw)) {
      if (typeof raw["language"] === "string") language = raw["language"];
      if (isRecord(raw["permissions"])) {
        const p = raw["permissions"];
        if (typeof p["defaultMode"] === "string") permissions.defaultMode = p["defaultMode"];
        if (Array.isArray(p["allow"])) {
          permissions.allow = p["allow"].filter((x): x is string => typeof x === "string");
        }
        if (Array.isArray(p["deny"])) {
          permissions.deny = p["deny"].filter((x): x is string => typeof x === "string");
        }
      }
      if (isRecord(raw["mcpServers"])) {
        for (const [name, def] of Object.entries(raw["mcpServers"])) {
          if (!isRecord(def)) continue;
          mcpServers.push({
            name,
            scope: "settings.json",
            ...(typeof def["command"] === "string" ? { command: def["command"] } : {}),
            ...(typeof def["url"] === "string" ? { url: def["url"] } : {}),
          });
        }
      }
    }
  } catch {
    // abaikan jika file belum ada
  }

  // 2. Baca ~/.claude.json untuk MCP servers global/proyek (tanpa env secret)
  try {
    const claudeJsonPath = join(homedir(), ".claude.json");
    const raw = JSON.parse(await readFile(claudeJsonPath, "utf8")) as unknown;
    if (isRecord(raw) && isRecord(raw["mcpServers"])) {
      for (const [name, def] of Object.entries(raw["mcpServers"])) {
        if (!isRecord(def) || mcpServers.some((m) => m.name === name)) continue;
        mcpServers.push({
          name,
          scope: "~/.claude.json",
          ...(typeof def["command"] === "string" ? { command: def["command"] } : {}),
          ...(typeof def["url"] === "string" ? { url: def["url"] } : {}),
        });
      }
    }
  } catch {
    // abaikan
  }

  // 3. Pindai skills global (~/.claude/skills) dan proyek (<cwd>/.claude/skills)
  const scanSkillsDir = async (dir: string, scope: string) => {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        if (e.isDirectory() || e.isSymbolicLink()) {
          skills.push({ name: e.name, path: join(dir, e.name), scope });
        }
      }
    } catch {
      // abaikan
    }
  };

  await scanSkillsDir(join(homedir(), ".claude", "skills"), "global");
  const globalMd = join(homedir(), ".claude", "CLAUDE.md");
  try {
    if ((await stat(globalMd)).isFile()) claudeMdFiles.push(globalMd);
  } catch {
    // abaikan
  }

  if (cwd) {
    try {
      const resolvedCwd = await assertValidWorkspaceDir(cwd, config);
      await scanSkillsDir(join(resolvedCwd, ".claude", "skills"), "project");
      for (const candidate of ["CLAUDE.md", "AGENTS.md"]) {
        const full = join(resolvedCwd, candidate);
        try {
          if ((await stat(full)).isFile()) claudeMdFiles.push(full);
        } catch {
          // abaikan
        }
      }
    } catch {
      // abaikan jika cwd belum valid
    }
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));

  return {
    permissions: {
      ...(permissions.defaultMode !== undefined ? { defaultMode: permissions.defaultMode } : {}),
      allow: permissions.allow,
      deny: permissions.deny,
    },
    mcpServers,
    skills,
    claudeMdFiles,
    ...(language !== undefined ? { language } : {}),
  };
}
