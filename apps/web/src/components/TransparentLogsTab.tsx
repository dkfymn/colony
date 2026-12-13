import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
} from "lucide-react";
import { useStore } from "../store/useStore";
import type { TransparentLogKind } from "../lib/transport/types";

type LogFilter = "all" | "requests" | "tools" | "errors";

function badgeClass(kind: TransparentLogKind, isError?: boolean): string {
  if (isError || kind === "error") return "border-danger/40 bg-danger-bg text-danger";
  if (kind === "request") return "border-primary-border bg-primary-subtle text-primary";
  if (kind === "response") return "border-success/40 bg-success-bg text-success";
  if (kind === "tool_call" || kind === "tool_result") return "border-info/40 bg-info-bg text-info";
  return "border-line2 bg-elev text-ink2";
}

function formatDuration(ms?: number): string {
  if (ms === undefined) return "";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function TransparentLogsTab() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const logs = useStore((s) => s.transparentLogs);
  const loading = useStore((s) => s.transparentLogsLoading);
  const refreshTransparentLogs = useStore((s) => s.refreshTransparentLogs);

  const [filter, setFilter] = useState<LogFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (activeSessionId) {
      void refreshTransparentLogs(activeSessionId);
    }
  }, [activeSessionId, refreshTransparentLogs]);

  const filtered = logs.filter((entry) => {
    if (filter === "all") return true;
    if (filter === "requests") return entry.kind === "request" || entry.kind === "response";
    if (filter === "tools") return entry.kind === "tool_call" || entry.kind === "tool_result";
    return Boolean(entry.isError) || entry.kind === "error";
  });

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        sessionId: activeSessionId,
        count: logs.length,
        entries: logs,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `claude-gui-logs-${(activeSessionId || "session").slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-side px-3 py-2">
        {(
          [
            { id: "all", label: "Semua" },
            { id: "requests", label: "Model" },
            { id: "tools", label: "Tools" },
            { id: "errors", label: "Error" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${
              filter === f.id
                ? "bg-primary-subtle font-medium text-primary"
                : "text-ink3 hover:bg-hov hover:text-ink2"
            }`}
          >
            {f.label}
          </button>
        ))}
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void refreshTransparentLogs()}
          title="Muat ulang log"
          aria-label="Muat ulang log"
          className="grid h-6 w-6 place-items-center rounded border border-line2 bg-elev text-ink2 hover:text-ink"
        >
          <RefreshCw size={11} strokeWidth={1.6} className={loading ? "animate-spin" : undefined} />
        </button>
        <button
          type="button"
          disabled={logs.length === 0}
          onClick={handleExportJson}
          title="Export seluruh log (rahasia sudah disensor) sebagai JSON"
          className="inline-flex h-6 items-center gap-1 rounded border border-line2 bg-elev px-2 text-[11px] text-ink2 hover:border-primary-border hover:text-ink disabled:opacity-40"
        >
          <Download size={11} strokeWidth={1.6} />
          Export JSON
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {!activeSessionId ? (
          <p className="py-8 text-center text-[12px] text-ink3">
            Mulai atau pilih sesi untuk melihat log transparan (request, tool call, dan timing).
          </p>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-[12px] text-ink3">
            Belum ada entri log pada filter ini. Secret/API key disensor otomatis.
          </p>
        ) : (
          [...filtered].reverse().map((entry) => {
            const expanded = expandedId === entry.id;
            const timeStr = entry.timestamp.includes("T")
              ? entry.timestamp.slice(11, 19)
              : entry.timestamp;
            return (
              <div
                key={entry.id}
                className="overflow-hidden rounded-lg border border-line bg-surface text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left transition-colors hover:bg-hov"
                >
                  {expanded ? (
                    <ChevronDown size={12} className="shrink-0 text-ink3" />
                  ) : (
                    <ChevronRight size={12} className="shrink-0 text-ink3" />
                  )}
                  <span
                    className={`shrink-0 rounded border px-1.5 py-px font-mono text-[9.5px] uppercase ${badgeClass(entry.kind, entry.isError)}`}
                  >
                    {entry.kind}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{entry.title}</span>
                  {entry.durationMs !== undefined && (
                    <span className="shrink-0 font-mono text-[10px] text-ink3">
                      {formatDuration(entry.durationMs)}
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[9.5px] text-ink3">{timeStr}</span>
                </button>

                {expanded && (
                  <div className="border-t border-line bg-well p-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[10px] text-ink3">
                      <span className="font-mono">
                        {entry.model ? `model: ${entry.model}` : entry.toolName ? `tool: ${entry.toolName}` : entry.timestamp}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(JSON.stringify(entry, null, 2));
                          setCopiedId(entry.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-ink2 hover:bg-hov hover:text-ink"
                      >
                        {copiedId === entry.id ? <Check size={10} /> : <Copy size={10} />}
                        {copiedId === entry.id ? "Disalin" : "Copy JSON"}
                      </button>
                    </div>
                    <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-canvas p-2 font-mono text-[10.5px] leading-relaxed text-ink2">
                      {JSON.stringify(entry.payload, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
