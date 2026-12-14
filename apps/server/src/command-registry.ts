import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type {
  ListUnifiedCommandsResult,
  ResolveSlashCommandInput,
  ResolveSlashCommandResult,
  UnifiedSlashCommand,
} from "@claude-gui/shared";
import {
  listAgentDefinitions,
  parseMarkdownFrontmatter,
  resolveAgentModel,
  type ListAgentsOptions,
} from "./agent-manager.js";
import type { ServerConfig } from "./config.js";
import { isPathUnderRoots } from "./config.js";
import type { ModelRouter } from "./efficiency-manager.js";
import { forbiddenCwdError } from "./errors.js";
import {
  listCommandsAndSkills,
  loadOnDemandSkill,
  resolveAtReference,
} from "./productivity-manager.js";
import type { SafetyPolicyStore } from "./safety-policy.js";
import type { TerminalManager } from "./terminal-manager.js";

/**
 * Unified Slash Command Registry:
 * Menggabungkan 15 perintah built-in + project `.agent/commands/*.md` +
 * global `~/.agent/commands/*.md` + skills + agents secara live tanpa restart.
 * Perintah tak dikenal mengembalikan saran terdekat (tidak pernah diam-diam dikirim sebagai chat biasa).
 */

export const BUILT_IN_SLASH_COMMANDS: readonly UnifiedSlashCommand[] = [
  {
    name: "swarm",
    trigger: "/swarm",
    description: "Pecah tugas besar dan jalankan beberapa agent secara paralel.",
    source: "built-in",
    argumentHint: "<tujuan>",
    usage:
      "Penggunaan: /swarm <tujuan>\nContoh: /swarm Refactor modul auth dan lengkapi unit test\nBerikan tujuan yang ingin dipecah ke beberapa subagent paralel.",
  },
  {
    name: "agents",
    trigger: "/agents",
    description: "Lihat daftar subagent tersedia atau jalankan subagent spesifik.",
    source: "built-in",
    argumentHint: "[nama-agent] [tugas]",
    usage:
      "Penggunaan: /agents (tampilkan semua agent) atau /agents <nama-agent> <tugas>\nContoh: /agents explorer Petakan semua route API",
  },
  {
    name: "skills",
    trigger: "/skills",
    description: "Lihat daftar skill on-demand atau cari skill baru.",
    source: "built-in",
    argumentHint: "[find <query> | nama-skill]",
    usage:
      "Penggunaan: /skills (daftar skill terpasang) atau /skills <nama-skill> untuk memuat skill ke sesi ini.",
  },
  {
    name: "plan",
    trigger: "/plan",
    description: "Aktifkan Mode Plan (read-only) untuk merencanakan sebelum mengubah kode.",
    source: "built-in",
    argumentHint: "[tujuan]",
    usage: "Penggunaan: /plan [tujuan] — eksplorasi dan susun rencana tanpa menyentuh file.",
  },
  {
    name: "compact",
    trigger: "/compact",
    description: "Ringkas konteks sesi lama agar hemat token tanpa kehilangan tujuan.",
    source: "built-in",
    usage: "Penggunaan: /compact — meringkas percakapan lama dan mempertahankan turn terbaru.",
  },
  {
    name: "rewind",
    trigger: "/rewind",
    description: "Mundurkan percakapan, kode, atau keduanya ke turn sebelumnya.",
    source: "built-in",
    argumentHint: "[turn] [chat|code|both]",
    usage: "Penggunaan: /rewind atau /rewind <nomor-turn> [chat|code|both]",
  },
  {
    name: "undo",
    trigger: "/undo",
    description: "Pulihkan checkpoint terakhir atau buka linimasa Undo.",
    source: "built-in",
    usage: "Penggunaan: /undo — membuka panel Checkpoints / memulihkan snapshot terakhir.",
  },
  {
    name: "memory",
    trigger: "/memory",
    description: "Kelola memori lintas sesi atau simpan preferensi baru.",
    source: "built-in",
    argumentHint: "[add <catatan>]",
    usage: "Penggunaan: /memory (buka panel memori) atau /memory add <catatan>",
  },
  {
    name: "learn",
    trigger: "/learn",
    description: "Tinjau dan kelola pembelajaran otomatis & preferensi tersimpan.",
    source: "built-in",
    argumentHint: "[review]",
    usage: "Penggunaan: /learn — buka antrean tinjauan pembelajaran.",
  },
  {
    name: "model",
    trigger: "/model",
    description: "Pilih atau ganti model aktif untuk pesan berikutnya.",
    source: "built-in",
    argumentHint: "[model-id]",
    usage: "Penggunaan: /model (buka pengaturan model) atau /model <model-id>",
  },
  {
    name: "usage",
    trigger: "/usage",
    description: "Lihat pemakaian kuota token/request hari ini dan status provider.",
    source: "built-in",
    usage: "Penggunaan: /usage — membuka panel Usage & Routing.",
  },
  {
    name: "init",
    trigger: "/init",
    description: "Buat draf awal file instruksi proyek (CLAUDE.md / AGENTS.md).",
    source: "built-in",
    argumentHint: "[CLAUDE.md|AGENTS.md]",
    usage: "Penggunaan: /init [CLAUDE.md|AGENTS.md] — memindai repo dan membuat file konteks proyek.",
  },
  {
    name: "help",
    trigger: "/help",
    description: "Tampilkan daftar seluruh slash command dan cara pakainya.",
    source: "built-in",
    argumentHint: "[nama-perintah]",
    usage: "Penggunaan: /help atau /help <nama-perintah>",
  },
  {
    name: "clear",
    trigger: "/clear",
    description: "Mulai tab sesi baru yang bersih.",
    source: "built-in",
    usage: "Penggunaan: /clear — membuka sesi percakapan baru.",
  },
  {
    name: "worktree",
    trigger: "/worktree",
    description: "Toggle isolated git worktree mode for the next session.",
    source: "built-in",
    argumentHint: "[on|off]",
    usage:
      "Penggunaan: /worktree (toggle on/off), /worktree on, atau /worktree off — menjalankan sesi baru di git worktree terisolasi tanpa menyentuh branch utama.",
  },
  {
    name: "stop",
    trigger: "/stop",
    description: "Hentikan respons model dan seluruh proses anak seketika.",
    source: "built-in",
    usage: "Penggunaan: /stop — membatalkan giliran aktif (< 1 detik) dengan checkpoint aman.",
  },
];

interface ParsedCustomCommand extends UnifiedSlashCommand {
  body: string;
}

function asStr(v: string | string[] | undefined): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v) && v.length > 0) return v.join(", ").trim() || undefined;
  return undefined;
}

function asStrList(v: string | string[] | undefined): string[] | undefined {
  if (Array.isArray(v)) {
    const clean = v.map((x) => x.trim()).filter(Boolean);
    return clean.length > 0 ? clean : undefined;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const clean = v
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    return clean.length > 0 ? clean : undefined;
  }
  return undefined;
}

async function scanCustomCommandDir(
  dir: string,
  source: "project" | "global",
): Promise<ParsedCustomCommand[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: ParsedCustomCommand[] = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith(".md")) continue;
    const name = e.name.replace(/\.md$/i, "").trim();
    if (!name) continue;
    const filePath = join(dir, e.name);
    const raw = await readFile(filePath, "utf8").catch(() => "");
    const { meta, body } = parseMarkdownFrontmatter(raw);
    const description =
      asStr(meta["description"]) ??
      body
        .split(/\r?\n/)
        .map((l) => l.replace(/^#+\s*/, "").trim())
        .find(Boolean)
        ?.slice(0, 160) ??
      `Perintah kustom /${name}`;
    const argumentHint = asStr(meta["argument-hint"] ?? meta["argumenthint"]);
    const allowedTools = asStrList(meta["allowed-tools"] ?? meta["allowedtools"]);
    const model = asStr(meta["model"]);
    out.push({
      name,
      trigger: `/${name}`,
      description,
      source,
      ...(argumentHint !== undefined ? { argumentHint } : {}),
      ...(allowedTools !== undefined ? { allowedTools } : {}),
      ...(model !== undefined ? { model } : {}),
      filePath,
      body,
    });
  }
  return out;
}

export interface CommandRegistryOptions extends ListAgentsOptions {
  /** Override direktori global commands untuk pengujian terisolasi. */
  globalCommandDirs?: string[];
}

async function collectAllCustomCommands(
  cwd: string,
  options: CommandRegistryOptions = {},
): Promise<Map<string, ParsedCustomCommand>> {
  const resolved = resolve(cwd);
  const home = resolve(homedir());
  const globalDirs = options.globalCommandDirs ?? [
    join(home, ".agent", "commands"),
    join(home, ".claude", "commands"),
  ];
  const projectDirs = [
    join(resolved, ".agent", "commands"),
    join(resolved, ".claude", "commands"),
  ];

  // Global dulu, lalu project menimpa global
  const map = new Map<string, ParsedCustomCommand>();
  for (const dir of globalDirs) {
    for (const cmd of await scanCustomCommandDir(dir, "global")) {
      map.set(cmd.name.toLowerCase(), cmd);
    }
  }
  for (const dir of projectDirs) {
    for (const cmd of await scanCustomCommandDir(dir, "project")) {
      map.set(cmd.name.toLowerCase(), cmd);
    }
  }
  return map;
}

export async function listUnifiedSlashCommands(
  cwd: string,
  config: ServerConfig,
  options: CommandRegistryOptions = {},
): Promise<ListUnifiedCommandsResult> {
  const resolved = resolve(cwd);
  if (!isPathUnderRoots(resolved, config.allowedRoots)) {
    throw forbiddenCwdError(`cwd di luar allowed roots: ${cwd}`);
  }

  const [customMap, skillsRes, agentsRes] = await Promise.all([
    collectAllCustomCommands(resolved, options),
    listCommandsAndSkills(resolved, config).catch(() => ({ commands: [], skills: [] })),
    listAgentDefinitions(resolved, config, options).catch(() => ({ agents: [] })),
  ]);

  const commands: UnifiedSlashCommand[] = [];
  const seenTriggers = new Set<string>();

  // 1. Custom project & global (diprioritaskan bila ada nama sama atau berdiri sendiri)
  for (const custom of customMap.values()) {
    const key = custom.trigger.toLowerCase();
    if (seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    const { body: _body, ...publicCmd } = custom;
    commands.push(publicCmd);
  }

  // 2. Built-in commands
  for (const bi of BUILT_IN_SLASH_COMMANDS) {
    const key = bi.trigger.toLowerCase();
    if (seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    commands.push(bi);
  }

  // 3. Skills (on-demand via /skill:<name>)
  for (const sk of skillsRes.skills) {
    const trigger = `/skill:${sk.name}`;
    const key = trigger.toLowerCase();
    if (seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    commands.push({
      name: `skill:${sk.name}`,
      trigger,
      description: `${sk.description}${sk.scripts.length > 0 ? ` (${sk.scripts.length} script)` : ""}`,
      source: "skill",
      argumentHint: "[instruksi tambahan]",
      filePath: sk.skillFile,
    });
  }

  // 4. Agents (via /agent:<name>)
  for (const ag of agentsRes.agents) {
    const trigger = `/agent:${ag.name}`;
    const key = trigger.toLowerCase();
    if (seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    commands.push({
      name: `agent:${ag.name}`,
      trigger,
      description: ag.description,
      source: "agent",
      argumentHint: "<tugas>",
      allowedTools: ag.tools,
      ...(ag.model !== undefined ? { model: ag.model } : {}),
      ...(ag.filePath !== undefined ? { filePath: ag.filePath } : {}),
      usage: `Penggunaan: /agent:${ag.name} <tugas>`,
    });
  }

  return { commands };
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= n; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
    }
  }
  return dp[m]![n]!;
}

function suggestClosestTriggers(queryName: string, allCommands: UnifiedSlashCommand[]): string[] {
  const q = queryName.toLowerCase();
  return allCommands
    .map((cmd) => {
      const nameLower = cmd.name.toLowerCase();
      let score = levenshtein(q, nameLower);
      if (nameLower.startsWith(q) || q.startsWith(nameLower)) score -= 2;
      if (nameLower.includes(q) || q.includes(nameLower)) score -= 1;
      return { trigger: cmd.trigger, score };
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((x) => x.trigger);
}

/**
 * Resolusi referensi `@path` di dalam body custom slash command secara aman
 * menggunakan sandbox + secret protection dari resolveAtReference.
 */
async function inlinePromptReferences(
  prompt: string,
  cwd: string,
  deps: {
    config: ServerConfig;
    safetyPolicies: SafetyPolicyStore;
    terminals?: TerminalManager;
  },
): Promise<string> {
  const matches = [...prompt.matchAll(/(?:^|\s)@([a-zA-Z0-9._/-]+(?:\/[a-zA-Z0-9._-]+)*)/g)];
  if (matches.length === 0) return prompt;

  const attachedBlocks: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const token = (m[1] ?? "").trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    try {
      if (token === "git-diff") {
        const res = await resolveAtReference({ cwd, kind: "git-diff" }, deps);
        attachedBlocks.push(res.content);
      } else if (token === "terminal-last") {
        const res = await resolveAtReference({ cwd, kind: "terminal-last" }, deps);
        attachedBlocks.push(res.content);
      } else if (existsSync(resolve(cwd, token))) {
        const res = await resolveAtReference({ cwd, kind: "file", target: token }, deps);
        attachedBlocks.push(res.content);
      }
    } catch {
      // Abaikan token @ yang bukan file valid atau diblokir secret protection
    }
  }

  return attachedBlocks.length > 0 ? `${attachedBlocks.join("\n\n")}\n\n${prompt}` : prompt;
}

export async function resolveUnifiedSlashCommand(
  input: ResolveSlashCommandInput,
  deps: {
    config: ServerConfig;
    safetyPolicies: SafetyPolicyStore;
    modelRouter: ModelRouter;
    terminals?: TerminalManager;
    options?: CommandRegistryOptions;
  },
): Promise<ResolveSlashCommandResult> {
  const resolvedCwd = resolve(input.cwd);
  if (!isPathUnderRoots(resolvedCwd, deps.config.allowedRoots)) {
    throw forbiddenCwdError(`cwd di luar allowed roots: ${input.cwd}`);
  }

  const trimmed = input.rawInput.trim();
  const withoutSlash = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  const spaceIdx = withoutSlash.search(/\s/);
  const rawName = (spaceIdx >= 0 ? withoutSlash.slice(0, spaceIdx) : withoutSlash).trim();
  const args = spaceIdx >= 0 ? withoutSlash.slice(spaceIdx + 1).trim() : "";
  const lowerName = rawName.toLowerCase();

  const [customMap, allListed] = await Promise.all([
    collectAllCustomCommands(resolvedCwd, deps.options),
    listUnifiedSlashCommands(resolvedCwd, deps.config, deps.options),
  ]);

  if (!rawName) {
    return {
      status: "usage",
      commandName: "help",
      args: "",
      source: "built-in",
      usage: "Ketik / diikuti nama perintah, atau /help untuk daftar lengkap perintah.",
    };
  }

  // 1. Custom project / global command (.agent/commands/*.md)
  const custom = customMap.get(lowerName);
  if (custom) {
    const positional = args ? args.split(/\s+/) : [];
    let body = custom.body;
    const hadPlaceholder = /\$ARGUMENTS|\$[1-9]\b/.test(body);
    body = body.replace(/\$ARGUMENTS/g, args);
    body = body.replace(/\$([1-9])\b/g, (_m, idxStr: string) => {
      const idx = Number.parseInt(idxStr, 10) - 1;
      return positional[idx] ?? "";
    });
    if (args && !hadPlaceholder) {
      body = `${body.trim()}\n\nArguments: ${args}`;
    }
    const expandedPrompt = await inlinePromptReferences(body.trim(), resolvedCwd, deps);
    const resolvedModel = await resolveAgentModel(custom.model, deps.modelRouter);
    return {
      status: "prompt",
      commandName: custom.name,
      args,
      source: custom.source,
      prompt: expandedPrompt,
      ...(custom.allowedTools !== undefined ? { allowedTools: custom.allowedTools } : {}),
      ...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
    };
  }

  // 2. Built-in command
  const builtIn = BUILT_IN_SLASH_COMMANDS.find((c) => c.name === lowerName);
  if (builtIn) {
    // /swarm tanpa argumen WAJIB menampilkan usage, bukan error!
    if (builtIn.name === "swarm" && !args) {
      return {
        status: "usage",
        commandName: "swarm",
        args: "",
        source: "built-in",
        usage: builtIn.usage,
        message: builtIn.usage,
      };
    }
    if (builtIn.name === "help") {
      if (args) {
        const targetName = args.replace(/^\//, "").toLowerCase();
        const found = allListed.commands.find(
          (c) => c.name.toLowerCase() === targetName || c.trigger.toLowerCase() === `/${targetName}`,
        );
        const helpText = found
          ? `${found.trigger}${found.argumentHint ? ` ${found.argumentHint}` : ""} [${found.source}]\n${found.description}${found.usage ? `\n\n${found.usage}` : ""}`
          : `Perintah "/${targetName}" tidak ditemukan. Ketik /help untuk melihat semua perintah.`;
        return {
          status: "usage",
          commandName: "help",
          args,
          source: "built-in",
          usage: helpText,
          message: helpText,
        };
      }
      const lines = allListed.commands.map(
        (c) => `• ${c.trigger}${c.argumentHint ? ` ${c.argumentHint}` : ""} (${c.source}) — ${c.description}`,
      );
      const helpText = `Daftar perintah tersedia (${allListed.commands.length}):\n${lines.join("\n")}`;
      return {
        status: "usage",
        commandName: "help",
        args: "",
        source: "built-in",
        usage: helpText,
        message: helpText,
      };
    }
    return {
      status: "builtin",
      commandName: builtIn.name,
      args,
      source: "built-in",
      ...(builtIn.usage !== undefined ? { usage: builtIn.usage } : {}),
    };
  }

  // 3. Explicit /skill:<name> atau nama skill langsung
  const skillCandidate = lowerName.startsWith("skill:") ? rawName.slice(6).trim() : rawName;
  const matchingSkill = allListed.commands.find(
    (c) => c.source === "skill" && c.name.toLowerCase() === `skill:${skillCandidate.toLowerCase()}`,
  );
  if (matchingSkill) {
    const loaded = await loadOnDemandSkill(
      { cwd: resolvedCwd, skillName: skillCandidate },
      deps.config,
    );
    const scriptsLine =
      loaded.scripts.length > 0 ? `\nAvailable scripts: ${loaded.scripts.join(", ")}` : "";
    const prompt = `<<<BEGIN @skill:${loaded.name}>>>\n${loaded.instructions}${scriptsLine}\n<<<END @skill:${loaded.name}>>>${args ? `\n\n${args}` : ""}`;
    return {
      status: "skill",
      commandName: `skill:${loaded.name}`,
      skillName: loaded.name,
      args,
      source: "skill",
      prompt,
    };
  }

  // 4. Explicit /agent:<name> <task>
  if (lowerName.startsWith("agent:")) {
    const agentName = rawName.slice(6).trim();
    const { agents } = await listAgentDefinitions(resolvedCwd, deps.config, deps.options);
    const foundAgent = agents.find((a) => a.name.toLowerCase() === agentName.toLowerCase());
    if (foundAgent) {
      if (!args) {
        const usage = `Penggunaan: /agent:${foundAgent.name} <tugas>\n${foundAgent.description}`;
        return {
          status: "usage",
          commandName: `agent:${foundAgent.name}`,
          agentName: foundAgent.name,
          args: "",
          source: "agent",
          usage,
          message: usage,
        };
      }
      return {
        status: "agent",
        commandName: `agent:${foundAgent.name}`,
        agentName: foundAgent.name,
        args,
        source: "agent",
      };
    }
  }

  // 5. Unknown command -> sarankan yang paling dekat, JANGAN pernah kirim diam-diam sebagai teks biasa!
  const suggestions = suggestClosestTriggers(rawName, allListed.commands);
  return {
    status: "unknown",
    commandName: rawName,
    args,
    suggestions,
    message:
      suggestions.length > 0
        ? `Perintah "/${rawName}" tidak dikenal. Mungkin maksud Anda: ${suggestions.join(", ")}`
        : `Perintah "/${rawName}" tidak dikenal. Ketik /help untuk melihat daftar perintah.`,
  };
}
