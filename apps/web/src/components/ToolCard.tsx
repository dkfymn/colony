import { useState, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  FileDiff,
  FileText,
  FolderSearch,
  GitFork,
  Loader2,
  Plug,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import type { Density, ToolItem } from "../store/useStore";

function str(input: ToolItem["input"], key: string): string | undefined {
  const v = input[key];
  return typeof v === "string" ? v : undefined;
}

function num(input: ToolItem["input"], key: string): number | undefined {
  const v = input[key];
  return typeof v === "number" ? v : undefined;
}

function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function CopyButton({ text, iconOnly }: { text: string; iconOnly?: boolean }) {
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
      {copied ? <Check size={12} strokeWidth={1.5} className="text-success" /> : <Copy size={12} strokeWidth={1.5} />}
      {!iconOnly && (copied ? "Copied" : "Copy")}
    </button>
  );
}

function StatusPill({ item, isBash }: { item: ToolItem; isBash: boolean }) {
  if (item.status === "running") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary-border bg-primary-subtle px-2 py-0.5 text-[10px] font-medium text-primary">
        <Loader2 size={10} strokeWidth={1.5} className="animate-spin" />
        Running…
      </span>
    );
  }
  if (item.status === "waiting") {
    return (
      <span className="shrink-0 rounded-full border border-warning bg-warning-bg px-2 py-0.5 text-[10px] font-medium text-warning">
        Menunggu izin
      </span>
    );
  }
  if (item.status === "cancelled") {
    return (
      <span className="shrink-0 rounded-full border border-line2 bg-elev px-2 py-0.5 text-[10px] font-medium text-ink3">
        Dibatalkan
      </span>
    );
  }
  if (item.status === "error" || item.isError) {
    return (
      <span className="shrink-0 rounded-full border border-danger bg-danger-bg px-2 py-0.5 font-mono text-[10px] font-medium text-danger">
        {isBash ? "Exit 1" : "Error"}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success bg-success-bg px-2 py-0.5 font-mono text-[10px] font-medium text-success">
      {isBash ? "Exit 0" : <Check size={10} strokeWidth={2} />}
      {isBash ? "" : "Done"}
    </span>
  );
}

function DiffLines({ lines }: { lines: string[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-well px-2 py-2 font-mono text-[12px] leading-[1.55]">
      {lines.map((line, i) => {
        const cls = line.startsWith("+")
          ? "text-add-text"
          : line.startsWith("-")
            ? "text-del-text"
            : "text-ink2";
        return (
          <div key={i} className={`whitespace-pre ${cls}`}>
            {line}
          </div>
        );
      })}
    </div>
  );
}

export function ToolCard({ item, density }: { item: ToolItem; density: Density }) {
  const [open, setOpen] = useState(density === "verbose");
  const name = item.name;
  const isReadLike = name === "Read" || name === "Glob" || name === "Grep";
  const isEdit = name === "Edit" || name === "Write";
  const isBash = name === "Bash";
  const isMcp = name.startsWith("mcp");
  const isSubagent = name === "Subagent";

  const filePath = str(item.input, "file_path") ?? str(item.input, "path") ?? str(item.input, "pattern");
  const additions = num(item.input, "additions");
  const deletions = num(item.input, "deletions");
  const diffRaw = item.input["diff"];
  const diffLines: string[] = Array.isArray(diffRaw)
    ? diffRaw.filter((l): l is string => typeof l === "string")
    : isEdit
      ? [
          "- return verifyLegacy(payload);",
          "+ const ok = verifyV2(payload);",
          "+ if (!ok) throw new AuthError();",
          "  return ok;",
        ]
      : [];

  let icon: ReactNode = <Wrench size={15} strokeWidth={1.5} />;
  if (name === "Read") icon = <FileText size={15} strokeWidth={1.5} />;
  else if (name === "Glob") icon = <FolderSearch size={15} strokeWidth={1.5} />;
  else if (name === "Grep") icon = <Search size={15} strokeWidth={1.5} />;
  else if (isEdit) icon = <FileDiff size={15} strokeWidth={1.5} />;
  else if (isBash) icon = <Terminal size={15} strokeWidth={1.5} />;
  else if (isMcp) icon = <Plug size={15} strokeWidth={1.5} />;
  else if (isSubagent) icon = <GitFork size={15} strokeWidth={1.5} />;

  const title = isMcp ? name : isSubagent ? `Subagent · ${str(item.input, "agent") ?? "agent"}` : name;

  const expanded: ReactNode = (
    <div className="space-y-2.5 border-t border-line bg-well px-3 py-2.5">
      {isEdit && <DiffLines lines={diffLines} />}
      {isBash && (
        <div>
          {str(item.input, "command") && (
            <div className="mb-1.5 flex justify-end">
              <CopyButton text={str(item.input, "command") ?? ""} />
            </div>
          )}
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[12px] leading-[1.55] text-ink2">
            {item.result ?? "Menunggu hasil…"}
          </pre>
        </div>
      )}
      {isReadLike && item.result && <p className="text-[12px] text-ink2">{item.result}</p>}
      {isMcp && (
        <div className="space-y-2">
          <pre className="overflow-x-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[12px] text-ink2">
            {prettyJson(item.input)}
          </pre>
          {item.result && (
            <pre className="overflow-x-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[12px] text-ink2">
              {item.result}
            </pre>
          )}
        </div>
      )}
      {isSubagent && item.children && (
        <ul className="space-y-1">
          {item.children.map((child, i) => (
            <li key={i} className="flex items-center gap-2 text-[12px] text-ink2">
              <GitFork size={11} strokeWidth={1.5} className="shrink-0 text-info" />
              {child}
            </li>
          ))}
        </ul>
      )}
      {!isEdit && !isBash && !isMcp && item.result && isReadLike === false && (
        <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[12px] text-ink2">{item.result}</pre>
      )}
      {density === "verbose" && (
        <pre className="max-h-48 overflow-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[11px] text-ink3">
          {prettyJson(item.input)}
        </pre>
      )}
    </div>
  );

  return (
    <div
      className="overflow-hidden rounded-[14px] border border-line bg-surface"
      style={isSubagent ? { borderLeft: "2px solid var(--info)" } : undefined}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-hov/50"
      >
        <ChevronRight
          size={13}
          strokeWidth={1.5}
          className={`shrink-0 text-ink3 transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className={isSubagent ? "shrink-0 text-info" : "shrink-0 text-ink3"}>{icon}</span>
        <span className="shrink-0 text-[13px] font-medium text-ink">{title}</span>
        {filePath && <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink2">{filePath}</span>}
        {isBash && str(item.input, "command") && (
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink2">{str(item.input, "command")}</span>
        )}
        {!filePath && !isBash && <span className="flex-1" />}
        {isEdit && typeof additions === "number" && (
          <span className="shrink-0 font-mono text-[11px] font-semibold text-add-text">+{additions}</span>
        )}
        {isEdit && typeof deletions === "number" && (
          <span className="shrink-0 font-mono text-[11px] font-semibold text-del-text">−{deletions}</span>
        )}
        {item.durationMs !== undefined && (
          <span className="shrink-0 font-mono text-[11px] text-ink3">{(item.durationMs / 1000).toFixed(1)}s</span>
        )}
        {isReadLike && item.status === "done" ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-success">
            <Check size={12} strokeWidth={2} />
            {item.result}
          </span>
        ) : (
          <StatusPill item={item} isBash={isBash} />
        )}
      </button>
      {open && expanded}
    </div>
  );
}
