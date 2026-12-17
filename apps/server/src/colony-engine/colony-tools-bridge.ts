import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { SpawnAgentInput, SpawnAgentResult } from "@claude-gui/shared";
import { redactSecrets } from "../safety-policy.js";
import type {
  ColonyToolCall,
  ColonyToolDefinition,
  ColonyToolExecutionContext,
  ColonyToolExecutionResult,
  ColonyToolExecutor,
} from "./types.js";

/**
 * Bridge tool `Skill`, `Agent`, dan komposisi multi-executor untuk Colony Engine (100% MIT).
 */

export interface SkillToolOptions {
  /** Override direktori skill (berguna untuk pengujian terisolasi). */
  skillDirs?: string[];
  maxChars?: number;
}

const SKILL_TOOL_DEF: ColonyToolDefinition = {
  name: "Skill",
  description:
    "Muat instruksi skill (SKILL.md) berdasarkan nama dari proyek atau direktori global, atau kosongkan untuk melihat daftar skill yang tersedia.",
  readOnly: true,
  input_schema: {
    type: "object",
    properties: {
      skill: {
        type: "string",
        description: "Nama skill yang ingin dibaca (mis. 'systematic-debugging'). Kosongkan untuk daftar skill.",
      },
    },
  },
};

interface DiscoveredSkill {
  name: string;
  filePath: string;
  dirPath: string;
  scope: string;
}

async function discoverSkills(cwd: string, overrideDirs?: string[]): Promise<DiscoveredSkill[]> {
  const dirs: Array<{ dir: string; scope: string }> =
    overrideDirs !== undefined
      ? overrideDirs.map((d) => ({ dir: resolve(d), scope: "custom" }))
      : [
          { dir: join(resolve(cwd), ".claude", "skills"), scope: "project" },
          { dir: join(resolve(cwd), ".agent", "skills"), scope: "project" },
          { dir: join(homedir(), ".claude", "skills"), scope: "global" },
          { dir: join(homedir(), ".agent", "skills"), scope: "global" },
        ];

  const byName = new Map<string, DiscoveredSkill>();
  for (const { dir, scope } of dirs) {
    if (!existsSync(dir)) continue;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        const skillDir = join(dir, entry.name);
        const skillFile = join(skillDir, "SKILL.md");
        if (existsSync(skillFile) && !byName.has(entry.name.toLowerCase())) {
          byName.set(entry.name.toLowerCase(), {
            name: entry.name,
            filePath: skillFile,
            dirPath: skillDir,
            scope,
          });
        }
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        const name = entry.name.replace(/\.md$/i, "");
        if (!byName.has(name.toLowerCase())) {
          byName.set(name.toLowerCase(), {
            name,
            filePath: join(dir, entry.name),
            dirPath: dir,
            scope,
          });
        }
      }
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function createSkillToolExecutor(options: SkillToolOptions = {}): ColonyToolExecutor {
  const maxChars = Math.max(2_000, Math.min(80_000, options.maxChars ?? 24_000));

  return {
    definitions: () => [SKILL_TOOL_DEF],
    isReadOnly: (name) => name === SKILL_TOOL_DEF.name,
    async execute(
      call: ColonyToolCall,
      ctx: ColonyToolExecutionContext,
    ): Promise<ColonyToolExecutionResult> {
      const requestedRaw =
        typeof call.input["skill"] === "string"
          ? call.input["skill"]
          : typeof call.input["name"] === "string"
            ? call.input["name"]
            : "";
      const requested = requestedRaw.trim();
      const skills = await discoverSkills(ctx.cwd, options.skillDirs);

      if (!requested) {
        if (skills.length === 0) {
          return { content: "Tidak ada skill yang terpasang di proyek maupun global." };
        }
        return {
          content: [
            `Skill tersedia (${skills.length}):`,
            ...skills.map((s) => `- ${s.name} (${s.scope}): ${s.filePath}`),
          ].join("\n"),
        };
      }

      const lower = requested.toLowerCase();
      const match =
        skills.find((s) => s.name.toLowerCase() === lower) ??
        skills.find((s) => s.name.toLowerCase().includes(lower));
      if (!match) {
        const avail = skills.map((s) => s.name).slice(0, 30).join(", ") || "(tidak ada)";
        return {
          content: `Skill "${requested}" tidak ditemukan. Skill tersedia: ${avail}`,
          isError: true,
        };
      }

      const raw = await readFile(match.filePath, "utf8");
      const safe = redactSecrets(raw);
      const body =
        safe.length <= maxChars
          ? safe
          : `${safe.slice(0, maxChars)}\n\n... [skill terpotong pada ${maxChars} karakter; gunakan Read pada ${match.filePath} untuk melihat sisanya]`;
      return {
        content: `# Skill: ${match.name} (${match.scope})\nPath: ${match.filePath}\n\n${body}`,
      };
    },
  };
}

export interface AgentToolOptions {
  availableAgents?: readonly string[];
  runAgent: (input: SpawnAgentInput) => Promise<SpawnAgentResult>;
}

export function createAgentToolExecutor(options: AgentToolOptions): ColonyToolExecutor {
  const agentListHint =
    options.availableAgents && options.availableAgents.length > 0
      ? ` Agen bawaan/tersedia: ${options.availableAgents.join(", ")}.`
      : " Agen bawaan: explorer (read-only), planner (read-only), reviewer (read-only), coder (edit+shell), tester (shell).";

  const def: ColonyToolDefinition = {
    name: "Agent",
    description:
      `Delegasikan subtugas terfokus ke subagent terisolasi (hanya ringkasan padat yang kembali ke konteks induk).${agentListHint}`,
    readOnly: false,
    input_schema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          description: "Nama subagent (mis. 'explorer', 'planner', 'coder', 'reviewer', 'tester').",
        },
        subagent_type: {
          type: "string",
          description: "Alias opsional untuk nama subagent.",
        },
        task: {
          type: "string",
          description: "Instruksi jelas dan terfokus untuk subagent.",
        },
        prompt: {
          type: "string",
          description: "Alias opsional untuk instruksi task subagent.",
        },
        model: {
          type: "string",
          description: "Override model opsional ('fast', 'strong', atau id model eksplisit).",
        },
      },
      required: ["task"],
    },
  };

  return {
    definitions: () => [def],
    isReadOnly: () => false,
    async execute(call: ColonyToolCall): Promise<ColonyToolExecutionResult> {
      const agentNameRaw =
        typeof call.input["agent"] === "string"
          ? call.input["agent"]
          : typeof call.input["subagent_type"] === "string"
            ? call.input["subagent_type"]
            : "explorer";
      const taskRaw =
        typeof call.input["task"] === "string"
          ? call.input["task"]
          : typeof call.input["prompt"] === "string"
            ? call.input["prompt"]
            : "";
      const modelRaw =
        typeof call.input["model"] === "string" ? call.input["model"].trim() : undefined;

      const agent = agentNameRaw.trim() || "explorer";
      const task = taskRaw.trim();
      if (!task) {
        return {
          content: "Tool Agent memerlukan parameter `task` (atau `prompt`) yang tidak kosong.",
          isError: true,
        };
      }

      try {
        const res = await options.runAgent({
          agent,
          task,
          ...(modelRaw ? { model: modelRaw } : {}),
        });
        const header = `[Subagent "${res.agent}" | ${res.ok ? "ok" : "failed"} | ${res.turnsUsed} turn | ${res.durationMs}ms]`;
        const body = res.summary || res.error || "(subagent tidak mengembalikan ringkasan)";
        return {
          content: `${header}\n\n${body}`,
          ...(!res.ok ? { isError: true } : {}),
        };
      } catch (err) {
        return {
          content: redactSecrets(err instanceof Error ? err.message : String(err)),
          isError: true,
        };
      }
    },
  };
}

/**
 * Gabungkan beberapa `ColonyToolExecutor` (Built-in + Skill + Agent + MCP Bridge)
 * menjadi satu executor tunggal tanpa duplikasi definisi.
 */
export function createCompositeToolExecutor(
  executors: readonly ColonyToolExecutor[],
): ColonyToolExecutor {
  const findOwner = (toolName: string): ColonyToolExecutor | undefined => {
    for (const ex of executors) {
      if (ex.definitions().some((d) => d.name === toolName)) {
        return ex;
      }
    }
    return undefined;
  };

  return {
    async prepare() {
      await Promise.all(
        executors.map((ex) => (ex.prepare ? ex.prepare().catch(() => undefined) : Promise.resolve())),
      );
    },
    definitions() {
      const seen = new Set<string>();
      const out: ColonyToolDefinition[] = [];
      for (const ex of executors) {
        for (const def of ex.definitions()) {
          if (seen.has(def.name)) continue;
          seen.add(def.name);
          out.push(def);
        }
      }
      return out;
    },
    isReadOnly(toolName: string) {
      const owner = findOwner(toolName);
      return owner ? owner.isReadOnly(toolName) : false;
    },
    async execute(call, ctx) {
      const owner = findOwner(call.name);
      if (!owner) {
        return {
          content: `Tool "${call.name}" tidak terdaftar di Colony Engine.`,
          isError: true,
        };
      }
      return owner.execute(call, ctx);
    },
    async dispose() {
      await Promise.all(
        executors.map((ex) => (ex.dispose ? ex.dispose().catch(() => undefined) : Promise.resolve())),
      );
    },
  };
}
