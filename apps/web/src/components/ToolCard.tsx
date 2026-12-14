import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  GitFork,
  Loader2,
  XCircle,
} from "lucide-react";
import type { AppLocale } from "../lib/i18n";
import type { Density, ToolItem } from "../store/useStore";

function str(input: ToolItem["input"], key: string): string | undefined {
  const v = input[key];
  return typeof v === "string" ? v : undefined;
}

function num(input: ToolItem["input"], key: string): number | undefined {
  const v = input[key];
  return typeof v === "number" ? v : undefined;
}

function basename(path: string): string {
  const cleaned = path.replace(/\/+$/, "");
  const idx = cleaned.lastIndexOf("/");
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

function shortPath(path: string): string {
  const parts = path.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length <= 3) return path;
  return parts.slice(-3).join("/");
}

function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function firstLinePreview(text: string, maxLen = 74): string {
  const first = text.trim().split(/\r?\n/)[0]?.trim() ?? "";
  if (first.length <= maxLen) return first;
  return `${first.slice(0, maxLen - 1)}…`;
}

function buildEditDiffLines(item: ToolItem): string[] {
  const diffRaw = item.input["diff"];
  if (Array.isArray(diffRaw)) {
    const arr = diffRaw.filter((l): l is string => typeof l === "string");
    if (arr.length > 0) return arr;
  }
  const oldStr = str(item.input, "old_string");
  const newStr = str(item.input, "new_string");
  if (oldStr !== undefined || newStr !== undefined) {
    const lines: string[] = [];
    if (oldStr) {
      for (const l of oldStr.split("\n")) lines.push(`- ${l}`);
    }
    if (newStr) {
      for (const l of newStr.split("\n")) lines.push(`+ ${l}`);
    }
    return lines;
  }
  return [];
}

function describeToolStep(item: ToolItem, locale: AppLocale): { title: string; subtitle?: string } {
  const name = item.name;
  const desc = str(item.input, "description")?.trim();
  const filePath = str(item.input, "file_path") ?? str(item.input, "path");
  const pattern = str(item.input, "pattern");
  const cmd = str(item.input, "command");
  const idLocale = locale === "id";

  if (desc) {
    return { title: desc };
  }

  if (name === "Write" && filePath) {
    return {
      title: idLocale ? `${basename(filePath)} dibuat` : `Created ${basename(filePath)}`,
      subtitle: shortPath(filePath),
    };
  }
  if (name === "Edit" && filePath) {
    return {
      title: idLocale ? `${basename(filePath)} diedit` : `Edited ${basename(filePath)}`,
      subtitle: shortPath(filePath),
    };
  }
  if (name === "Read" && filePath) {
    return {
      title: idLocale ? `${basename(filePath)} dibaca` : `Read ${basename(filePath)}`,
      subtitle: shortPath(filePath),
    };
  }
  if (name === "Bash") {
    if (cmd) {
      return { title: firstLinePreview(cmd, 80) };
    }
    return { title: idLocale ? "Menjalankan perintah" : "Run command" };
  }
  if (name === "Grep") {
    const target = filePath ? ` in ${basename(filePath)}` : "";
    return {
      title: pattern
        ? idLocale
          ? `Cari "${firstLinePreview(pattern, 36)}"${target}`
          : `Search "${firstLinePreview(pattern, 36)}"${target}`
        : idLocale
          ? "Mencari dalam file"
          : "Search files",
    };
  }
  if (name === "Glob") {
    return {
      title: pattern
        ? idLocale
          ? `Daftar file ${pattern}`
          : `Find files matching ${pattern}`
        : idLocale
          ? "Daftar file"
          : "List files",
    };
  }
  if (name === "Skill") {
    const skillName = str(item.input, "skill") ?? str(item.input, "name");
    return {
      title: skillName
        ? idLocale
          ? `Memuat skill ${skillName}`
          : `Loaded skill ${skillName}`
        : idLocale
          ? "Memuat skill"
          : "Loaded skill",
    };
  }
  if (name === "Subagent") {
    const agent = str(item.input, "agent") ?? "agent";
    return { title: `Subagent · ${agent}` };
  }

  return {
    title: filePath ? `${name} ${basename(filePath)}` : name,
  };
}

function summarizeToolGroup(tools: ToolItem[], locale: AppLocale): string {
  const idLocale = locale === "id";
  const anyRunning = tools.some((t) => t.status === "running");

  if (tools.length === 1) {
    const only = tools[0]!;
    const step = describeToolStep(only, locale);
    if (only.status === "running") {
      if (only.name === "Bash") {
        return idLocale ? `Menjalankan perintah…` : `Running command…`;
      }
      if (only.name === "Read") {
        const fp = str(only.input, "file_path") ?? str(only.input, "path");
        return fp
          ? idLocale
            ? `Membaca ${basename(fp)}…`
            : `Reading ${basename(fp)}…`
          : idLocale
            ? "Membaca file…"
            : "Reading file…";
      }
      return `${step.title}…`;
    }
    return step.title;
  }

  let created = 0;
  let edited = 0;
  let read = 0;
  let searched = 0;
  let commands = 0;
  let skills = 0;
  let other = 0;

  for (const t of tools) {
    if (t.name === "Write") created += 1;
    else if (t.name === "Edit") edited += 1;
    else if (t.name === "Read") read += 1;
    else if (t.name === "Grep" || t.name === "Glob") searched += 1;
    else if (t.name === "Bash") commands += 1;
    else if (t.name === "Skill") skills += 1;
    else other += 1;
  }

  const parts: string[] = [];
  if (idLocale) {
    if (created > 0) parts.push(`membuat ${created} file`);
    if (edited > 0) parts.push(`mengedit ${edited} file`);
    if (read > 0) parts.push(read === 1 ? "membaca sebuah file" : `membaca ${read} file`);
    if (searched > 0) parts.push(searched === 1 ? "mencari kode" : `${searched} pencarian`);
    if (commands > 0) parts.push(commands === 1 ? "menjalankan 1 perintah" : `menjalankan ${commands} perintah`);
    if (skills > 0) parts.push(skills === 1 ? "memuat 1 skill" : `memuat ${skills} skill`);
    if (other > 0) parts.push(`${other} aksi lainnya`);
  } else {
    if (created > 0) parts.push(anyRunning ? `creating ${created} ${created === 1 ? "file" : "files"}` : `created ${created} ${created === 1 ? "file" : "files"}`);
    if (edited > 0) parts.push(anyRunning ? `editing ${edited} ${edited === 1 ? "file" : "files"}` : `edited ${edited} ${edited === 1 ? "file" : "files"}`);
    if (read > 0) parts.push(anyRunning ? `reading ${read} ${read === 1 ? "file" : "files"}` : `read ${read} ${read === 1 ? "file" : "files"}`);
    if (searched > 0) parts.push(anyRunning ? `searching (${searched})` : `searched ${searched} ${searched === 1 ? "time" : "times"}`);
    if (commands > 0) parts.push(anyRunning ? `running ${commands} ${commands === 1 ? "command" : "commands"}` : `ran ${commands} ${commands === 1 ? "command" : "commands"}`);
    if (skills > 0) parts.push(`loaded ${skills} ${skills === 1 ? "skill" : "skills"}`);
    if (other > 0) parts.push(`${other} ${other === 1 ? "action" : "actions"}`);
  }

  const joined = parts.join(", ");
  if (!joined) {
    return idLocale ? `${tools.length} langkah` : `${tools.length} steps`;
  }
  const capitalized = joined.charAt(0).toUpperCase() + joined.slice(1);
  return anyRunning ? `${capitalized}…` : capitalized;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
    >
      {copied ? <Check size={12} strokeWidth={1.6} className="text-success" /> : <Copy size={12} strokeWidth={1.5} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function DiffLines({ lines }: { lines: string[] }) {
  return (
    <div className="max-h-[300px] overflow-auto rounded-lg border border-line bg-well px-2.5 py-2 font-mono text-[12px] leading-[18px]">
      {lines.map((line, i) => {
        const cls = line.startsWith("+")
          ? "text-add-text"
          : line.startsWith("-")
            ? "text-del-text"
            : "text-ink2";
        return (
          <div key={i} className={`whitespace-pre-wrap break-words ${cls}`}>
            {line}
          </div>
        );
      })}
    </div>
  );
}

function ToolDetailBody({ item, density, locale }: { item: ToolItem; density: Density; locale: AppLocale }) {
  const idLocale = locale === "id";
  const name = item.name;
  const isBash = name === "Bash";
  const isEdit = name === "Edit";
  const isWrite = name === "Write";
  const isReadLike = name === "Read" || name === "Glob" || name === "Grep";
  const isSubagent = name === "Subagent";

  const command = str(item.input, "command");
  const filePath = str(item.input, "file_path") ?? str(item.input, "path");
  const writeContent = str(item.input, "content");
  const diffLines = isEdit ? buildEditDiffLines(item) : [];

  return (
    <div className="space-y-2.5 border-t border-line bg-well px-3.5 py-3">
      {isBash && command && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-ink3">
              {idLocale ? "Perintah" : "Command"}
            </span>
            <CopyButton text={command} />
          </div>
          <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line/70 bg-side/70 px-3 py-2.5 font-mono text-[12px] leading-[18px] text-ink">
            {command}
          </pre>
        </div>
      )}

      {isEdit && (
        <div className="space-y-1.5">
          {filePath && (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11.5px] text-ink3">{filePath}</span>
              {diffLines.length > 0 && <CopyButton text={diffLines.join("\n")} />}
            </div>
          )}
          {diffLines.length > 0 ? (
            <DiffLines lines={diffLines} />
          ) : item.result ? (
            <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-ink2">
              {item.result}
            </pre>
          ) : null}
        </div>
      )}

      {isWrite && (
        <div className="space-y-1.5">
          {filePath && (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11.5px] text-ink3">{filePath}</span>
              {writeContent && <CopyButton text={writeContent} />}
            </div>
          )}
          {writeContent && (
            <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line/70 bg-side/70 px-3 py-2.5 font-mono text-[12px] leading-[18px] text-ink">
              {writeContent}
            </pre>
          )}
        </div>
      )}

      {isReadLike && (
        <div className="space-y-1.5">
          {filePath && (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11.5px] text-ink3">{filePath}</span>
              {item.result && <CopyButton text={item.result} />}
            </div>
          )}
          {item.result && (
            <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-ink2">
              {item.result}
            </pre>
          )}
        </div>
      )}

      {isSubagent && item.children && item.children.length > 0 && (
        <ul className="space-y-1">
          {item.children.map((child, i) => (
            <li key={i} className="flex items-center gap-2 text-[12px] text-ink2">
              <GitFork size={11} strokeWidth={1.5} className="shrink-0 text-info" />
              {child}
            </li>
          ))}
        </ul>
      )}

      {isBash && item.result && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11px] font-medium text-ink3">Output</span>
            <CopyButton text={item.result} />
          </div>
          <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-ink2">
            {item.result}
          </pre>
        </div>
      )}

      {!isBash && !isEdit && !isWrite && !isReadLike && (
        <div className="space-y-2">
          {Object.keys(item.input).length > 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink3">Input</span>
                <CopyButton text={prettyJson(item.input)} />
              </div>
              <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line/70 bg-side/70 px-3 py-2 font-mono text-[12px] leading-[18px] text-ink2">
                {prettyJson(item.input)}
              </pre>
            </div>
          )}
          {item.result && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink3">Output</span>
                <CopyButton text={item.result} />
              </div>
              <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-ink2">
                {item.result}
              </pre>
            </div>
          )}
        </div>
      )}

      {density === "verbose" && Object.keys(item.input).length > 0 && (isBash || isEdit || isWrite || isReadLike) && (
        <pre className="max-h-48 overflow-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[11px] text-ink3">
          {prettyJson(item.input)}
        </pre>
      )}
    </div>
  );
}

function ToolStepRow({
  item,
  density,
  locale,
  defaultExpanded = false,
}: {
  item: ToolItem;
  density: Density;
  locale: AppLocale;
  defaultExpanded?: boolean;
}) {
  const [open, setOpen] = useState(defaultExpanded);
  const { title } = describeToolStep(item, locale);
  const isEdit = item.name === "Edit" || item.name === "Write";
  const additions = num(item.input, "additions");
  const deletions = num(item.input, "deletions");

  let stateBadge: ReactNode = null;
  if (item.status === "running") {
    stateBadge = <Loader2 size={13} strokeWidth={1.7} className="shrink-0 animate-spin text-primary" />;
  } else if (item.status === "waiting") {
    stateBadge = <AlertCircle size={13} strokeWidth={1.7} className="shrink-0 text-warning" />;
  } else if (item.status === "error" || item.isError) {
    stateBadge = <XCircle size={13} strokeWidth={1.7} className="shrink-0 text-danger" />;
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-hov/45"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {stateBadge}
          <span className="min-w-0 flex-1 truncate text-[13.5px] leading-[19px] text-ink2">
            {title}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {isEdit && (typeof additions === "number" || typeof deletions === "number") && (
            <span className="shrink-0 font-mono text-[11px] leading-[15px] text-success">
              {typeof additions === "number" ? `+${additions}` : ""}
              {typeof additions === "number" && typeof deletions === "number" ? " " : ""}
              {typeof deletions === "number" ? `−${deletions}` : ""}
            </span>
          )}
          {item.durationMs !== undefined && item.status === "done" && (
            <span className="shrink-0 font-mono text-[11px] leading-[15px] text-disabled">
              {formatDuration(item.durationMs)}
            </span>
          )}
          <ChevronRight
            size={13}
            strokeWidth={1.6}
            className={`shrink-0 text-ink3/75 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
          />
        </span>
      </button>
      {open && <ToolDetailBody item={item} density={density} locale={locale} />}
    </div>
  );
}

/**
 * 3-Level Progressive Disclosure untuk proses tool agen:
 * Level 1 (default): 1 baris ringkasan hening ("Edited 1 file, ran 2 commands >")
 * Level 2 (klik ringkasan): daftar langkah ringkas dalam 1 container bersih
 * Level 3 (klik langkah): tampilkan kode/perintah/diff/output penuh
 */
export function ToolProcessGroup({
  tools,
  density,
  locale = "en",
}: {
  tools: ToolItem[];
  density: Density;
  locale?: AppLocale;
}) {
  const [expanded, setExpanded] = useState(density === "verbose");
  const summary = summarizeToolGroup(tools, locale);
  const anyRunning = tools.some((t) => t.status === "running");
  const failedCount = tools.filter((t) => t.status === "error" || t.isError).length;
  const anyWaiting = tools.some((t) => t.status === "waiting");

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="group inline-flex w-fit max-w-full items-center gap-1.5 py-0.5 text-left text-[13.5px] leading-[20px] text-ink3 transition-colors hover:text-ink2"
      >
        {anyRunning && <Loader2 size={13} strokeWidth={1.7} className="shrink-0 animate-spin text-ink3" />}
        {!anyRunning && anyWaiting && (
          <AlertCircle size={13} strokeWidth={1.7} className="shrink-0 text-warning" />
        )}
        {!anyRunning && !anyWaiting && failedCount > 0 && (
          <XCircle size={13} strokeWidth={1.7} className="shrink-0 text-danger" />
        )}
        <span className="truncate">{summary}</span>
        {failedCount > 0 && (
          <span className="shrink-0 text-[12px] text-danger">
            · {failedCount} {locale === "id" ? "gagal" : "failed"}
          </span>
        )}
        <ChevronRight
          size={14}
          strokeWidth={1.6}
          className={`shrink-0 text-ink3/75 transition-transform duration-150 group-hover:text-ink2 ${
            expanded ? "rotate-90" : ""
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-2 divide-y divide-line/65 overflow-hidden rounded-[12px] border border-line bg-surface/50">
          {tools.map((tool) => (
            <ToolStepRow
              key={tool.id}
              item={tool}
              density={density}
              locale={locale}
              defaultExpanded={tools.length === 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Backward-compatible single-tool wrapper */
export function ToolCard({ item, density }: { item: ToolItem; density: Density }) {
  return <ToolProcessGroup tools={[item]} density={density} />;
}
