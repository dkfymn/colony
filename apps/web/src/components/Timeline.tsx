import {
  Children,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  GitFork,
  History,
  Paperclip,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { useStore, type TextItem, type ThinkingItem, type TimelineItem } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type { RewindMode } from "../lib/transport/types";
import { PermissionCard } from "./PermissionCard";
import { Starburst } from "./Starburst";
import { ToolCard } from "./ToolCard";

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode };
    return extractText(props.children);
  }
  return "";
}

function CopyCodeButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy code"
      onClick={() => {
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-sans text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
    >
      {copied ? <Check size={12} strokeWidth={1.5} className="text-success" /> : <Copy size={12} strokeWidth={1.5} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function PreBlock({ children }: { children?: ReactNode }) {
  const first = Children.toArray(children)[0] as ReactElement<{ className?: string; children?: ReactNode }> | undefined;
  const langMatch = /language-([\w-]+)/.exec(first?.props?.className ?? "");
  const lang = langMatch?.[1] ?? "code";
  const text = first ? extractText(first.props.children) : "";
  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line bg-well">
      <div className="flex h-8 items-center justify-between border-b border-line bg-surface px-3">
        <span className="font-mono text-[11px] uppercase tracking-wide text-ink3">{lang}</span>
        <CopyCodeButton text={text} />
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[13px] leading-[1.55] text-ink">{children}</pre>
    </div>
  );
}

function CodeInline({ className, children }: { className?: string; children?: ReactNode }) {
  const text = extractText(children);
  const isBlock = /language-/.test(className ?? "") || text.includes("\n");
  if (isBlock) {
    return <code className="font-mono text-[13px] leading-[1.55]">{children}</code>;
  }
  return (
    <code className="rounded bg-elev px-1.5 py-0.5 font-mono text-[12px] text-ink">{children}</code>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="md-body text-[15px] leading-[1.65] text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ pre: PreBlock, code: CodeInline }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function ThinkingBlock({ item, density }: { item: ThinkingItem; density: string }) {
  const [open, setOpen] = useState(density === "verbose");
  const label = item.done
    ? `Thought for ${((item.durationMs ?? 0) / 1000).toFixed(1)}s`
    : "Thinking…";
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-7 items-center gap-1.5 text-[12px] text-ink3 transition-colors hover:text-ink2"
      >
        <ChevronRight size={13} strokeWidth={1.5} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        {label}
      </button>
      {open && (
        <div className="ml-1 max-h-60 overflow-y-auto border-l-2 border-line2 pb-1 pl-3 text-[13px] leading-relaxed text-ink2">
          <p className="whitespace-pre-wrap">{item.text}</p>
        </div>
      )}
    </div>
  );
}

function TextBlock({ item }: { item: TextItem }) {
  return (
    <div className={item.streaming ? "stream-caret" : undefined}>
      <Markdown text={item.text} />
    </div>
  );
}

function fmtTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/**
 * Fallback stabil untuk selector timeline. Array baru per getSnapshot
 * membuat Zustand menganggap snapshot berubah terus -> infinite render
 * (React #185) saat sesi aktif belum punya timeline.
 */
const EMPTY_TIMELINE: TimelineItem[] = [];

export function Timeline() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const activeSession = useStore((s) => s.sessions.find((x) => x.sessionId === s.activeSessionId));
  const preferredModel = useStore((s) => s.newSessionOptions.model);
  const items = useStore((s) => s.timelines[s.activeSessionId] ?? EMPTY_TIMELINE);
  const density = useStore((s) => s.density);
  const sendMessage = useStore((s) => s.sendMessage);
  const newSession = useStore((s) => s.newSession);
  const setDraft = useStore((s) => s.setDraft);
  const rewindSession = useStore((s) => s.rewindSession);
  const lastRestoreNotice = useStore((s) => s.lastRestoreNotice);
  const clearRestoreNotice = useStore((s) => s.clearRestoreNotice);
  const sessionContext = useStore((s) => s.sessionContext);
  const clearLoopAlert = useStore((s) => s.clearLoopAlert);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const approvePlanAndExecute = useStore((s) => s.approvePlanAndExecute);
  const lastVerifyRun = useStore((s) => s.lastVerifyRun);
  const verifyRunning = useStore((s) => s.verifyRunning);
  const runVerifyNow = useStore((s) => s.runVerifyNow);
  const subagentRunning = useStore((s) => s.subagentRunning);
  const subagentResults = useStore((s) => s.subagentResults);
  const clearSubagentResults = useStore((s) => s.clearSubagentResults);
  const spawnedAgentResults = useStore((s) => s.spawnedAgentResults);
  const clearSpawnedAgentResults = useStore((s) => s.clearSpawnedAgentResults);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const isRunning = activeSession?.status === "running" || activeSession?.status === "waiting_approval";
  const modelLabel = activeSession?.model || sessionContext?.activeModel || preferredModel || "9router";
  const isRealBackend = resolveBackendMode() !== "mock";
  const effectiveVerify = lastVerifyRun ?? sessionContext?.lastVerification ?? null;
  const showPlanApprove =
    isRealBackend &&
    activeSession?.permissionMode === "plan" &&
    !isRunning &&
    items.some((x) => x.kind === "text");
  const [rewindMenuId, setRewindMenuId] = useState<string | null>(null);
  const [rewinding, setRewinding] = useState(false);

  const handleRewind = async (turnIndex: number, mode: RewindMode) => {
    setRewinding(true);
    setRewindMenuId(null);
    try {
      await rewindSession(turnIndex, mode);
    } finally {
      setRewinding(false);
    }
  };

  useEffect(() => {
    stickRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeSessionId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [items, density]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  const [copiedResult, setCopiedResult] = useState<string | null>(null);

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[768px] flex-col gap-5 px-6 py-5">
        {lastRestoreNotice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success bg-success-bg px-3 py-2 text-[12px] text-success"
          >
            <History size={14} strokeWidth={1.6} className="shrink-0" />
            <span className="min-w-0 flex-1">{lastRestoreNotice}</span>
            <button
              type="button"
              onClick={clearRestoreNotice}
              aria-label="Tutup notifikasi"
              className="grid h-5 w-5 shrink-0 place-items-center rounded hover:bg-black/10"
            >
              <X size={12} strokeWidth={1.6} />
            </button>
          </div>
        )}
        {sessionContext?.lastFallbackNotice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-info bg-info-bg px-3 py-2 text-[12px] text-info"
          >
            <AlertCircle size={14} strokeWidth={1.6} className="shrink-0" />
            <span className="min-w-0 flex-1">{sessionContext.lastFallbackNotice}</span>
          </div>
        )}
        {sessionContext?.loopAlert && (
          <div
            role="alert"
            className="rounded-xl border border-warning bg-warning-bg px-4 py-3 text-[12px]"
          >
            <div className="flex items-center gap-2 font-semibold text-warning">
              <AlertTriangle size={15} strokeWidth={1.6} className="shrink-0" />
              <span>Loop Terdeteksi — Sesi Dijeda</span>
            </div>
            <p className="mt-1 text-ink">{sessionContext.loopAlert.reason}</p>
            <p className="mt-1 font-mono text-[11px] text-ink2">{sessionContext.loopAlert.summary}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void clearLoopAlert()}
                className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
              >
                Lanjutkan Sesi
              </button>
              <button
                type="button"
                onClick={() => {
                  void clearLoopAlert();
                  setSettingsOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-line2 bg-surface px-3 py-1.5 text-[11px] text-ink hover:border-primary-border"
              >
                <Settings size={11} strokeWidth={1.5} />
                Ganti Model / Combo
              </button>
            </div>
          </div>
        )}
        {items.map((item, i) => {
          const prev = items[i - 1];
          const isAssistant = item.kind !== "user";
          const showHeader =
            isAssistant &&
            (i === 0 || prev === undefined || prev.kind === "user" || prev.kind === "result" || prev.kind === "error");
          const userTurnIndex =
            item.kind === "user"
              ? items.slice(0, i).filter((x) => x.kind === "user").length
              : -1;
          let turnModelLabel = modelLabel;
          if (showHeader) {
            for (let k = i; k < items.length; k += 1) {
              const cand = items[k];
              if (!cand || cand.kind === "user") break;
              if (cand.kind === "text" && cand.model) {
                turnModelLabel = cand.model;
                break;
              }
            }
          }

          return (
            <div key={item.id} className="flex flex-col gap-3">
              {showHeader && (
                <div className="flex items-center gap-2">
                  <Starburst size={18} className="shrink-0 text-primary" />
                  <span className="text-[13px] font-semibold text-ink">Claude</span>
                  <span
                    className="max-w-[280px] truncate rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink2"
                    title={`Model yang menjawab turn ini: ${turnModelLabel}`}
                  >
                    {turnModelLabel}
                  </span>
                </div>
              )}

              {item.kind === "user" && (
                <div className="group relative w-fit max-w-[85%]">
                  <div className="rounded-xl border border-line bg-surface px-4 py-3">
                    {item.attachments && item.attachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {item.attachments.map((name) => (
                          <span
                            key={name}
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-ink2"
                          >
                            <Paperclip size={10} strokeWidth={1.5} className="text-ink3" />
                            {name}
                          </span>
                        ))}
                      </div>
                    )}
                    {item.images && item.images.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        {item.images.map((img, idx) => (
                          <img
                            key={img.id ?? `${img.name}-${idx}`}
                            src={`data:${img.mediaType};base64,${img.dataBase64}`}
                            alt={img.name}
                            className="max-h-36 max-w-[220px] rounded-lg border border-line object-cover"
                          />
                        ))}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap text-[14px] leading-[1.6] text-ink">{item.text}</p>
                  </div>
                  {isRealBackend && (
                    <div className="mt-1 flex justify-start gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(item.text)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-ink3 hover:bg-hov hover:text-ink"
                      >
                        <Copy size={11} strokeWidth={1.5} />
                        Copy
                      </button>
                      <button
                        type="button"
                        disabled={rewinding}
                        onClick={() => setRewindMenuId((cur) => (cur === item.id ? null : item.id))}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-ink3 hover:bg-hov hover:text-ink"
                        title="Rewind percakapan atau kode ke titik sebelum pesan ini"
                      >
                        <History size={11} strokeWidth={1.5} />
                        Restore
                      </button>
                    </div>
                  )}
                  {rewindMenuId === item.id && (
                    <div className="absolute left-0 z-20 mt-1 w-[220px] rounded-xl border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink3">
                        Rewind ke sebelum pesan #{userTurnIndex + 1}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRewind(userTurnIndex, "both")}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-primary-subtle hover:text-primary"
                      >
                        <span>Chat + Code</span>
                        <span className="text-[10px] text-ink3">Both</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRewind(userTurnIndex, "code")}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                      >
                        <span>Code Only</span>
                        <span className="text-[10px] text-ink3">Restore file</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRewind(userTurnIndex, "chat")}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                      >
                        <span>Chat Only</span>
                        <span className="text-[10px] text-ink3">File utuh</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {item.kind === "thinking" && (
                <ThinkingBlock key={`${item.id}-${density}`} item={item} density={density} />
              )}
              {item.kind === "text" && <TextBlock item={item} />}
              {item.kind === "tool" && (
                <ToolCard key={`${item.id}-${density}`} item={item} density={density} />
              )}
              {item.kind === "permission" && <PermissionCard item={item} />}
              {item.kind === "error" && (
                <div className="flex items-start gap-2 rounded-lg border border-danger bg-danger-bg px-3 py-2.5 text-[12px] leading-relaxed text-danger">
                  <AlertCircle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">{item.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const details = JSON.stringify(
                        {
                          timestamp: new Date().toISOString(),
                          sessionId: activeSessionId,
                          model: modelLabel,
                          error: item.message,
                        },
                        null,
                        2,
                      );
                      void navigator.clipboard?.writeText(details);
                      setCopiedResult(item.id);
                      setTimeout(() => setCopiedResult(null), 1600);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-danger/40 px-2 py-0.5 text-[11px] font-medium text-danger hover:bg-danger/10"
                  >
                    {copiedResult === item.id ? (
                      <Check size={11} strokeWidth={1.6} />
                    ) : (
                      <Copy size={11} strokeWidth={1.5} />
                    )}
                    {copiedResult === item.id ? "Disalin" : "Copy details"}
                  </button>
                </div>
              )}
              {item.kind === "result" && item.permissionDenials.length > 0 && (
                <div
                  className="rounded-[10px] border border-warning bg-warning-bg px-3 py-2.5"
                  role="status"
                  aria-label="Penolakan izin"
                >
                  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-warning">
                    <AlertCircle size={13} strokeWidth={1.5} />
                    Penolakan izin ({item.permissionDenials.length})
                  </p>
                  <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-ink2">
                    {item.permissionDenials.map((denial, denialIdx) => {
                      const denialId = denial.tool_use_id ?? denial.toolUseId;
                      return (
                        <li key={denialIdx}>
                          <span className="font-mono font-medium text-ink">
                            {denial.tool_name ?? denialId ?? "tool"}
                          </span>
                          {denial.message && <> — {denial.message}</>}
                          {denialId && (
                            <span className="ml-1.5 font-mono text-[11px] text-ink3">
                              tool_use_id: {denialId}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {item.kind === "result" && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-[11px] text-ink3">
                  <span className="inline-flex items-center gap-1.5">
                    {item.permissionDenials.length > 0 ? (
                      <AlertCircle size={13} strokeWidth={1.5} className="text-warning" />
                    ) : item.isError ? (
                      <AlertCircle size={13} strokeWidth={1.5} className="text-danger" />
                    ) : (
                      <CheckCircle2 size={13} strokeWidth={1.5} className="text-success" />
                    )}
                    {item.permissionDenials.length > 0
                      ? `Turn selesai dengan ${item.permissionDenials.length} penolakan izin dalam ${(item.durationMs / 1000).toFixed(1)}s`
                      : item.isError
                        ? `Turn selesai dengan error dalam ${(item.durationMs / 1000).toFixed(1)}s`
                        : `Selesai dalam ${(item.durationMs / 1000).toFixed(1)}s`}
                  </span>
                  <span className="font-mono">
                    {fmtTokens(item.inputTokens)} in · {fmtTokens(item.outputTokens)} out
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      title="Copy balasan turn ini"
                      onClick={() => {
                        let startIdx = i - 1;
                        while (startIdx >= 0 && items[startIdx]?.kind !== "user") startIdx -= 1;
                        const turnText = items
                          .slice(startIdx + 1, i)
                          .filter((x): x is TextItem => x.kind === "text")
                          .map((x) => x.text)
                          .join("\n\n")
                          .trim();
                        const fallbackSummary = `${item.permissionDenials.length > 0 ? `Turn selesai dengan ${item.permissionDenials.length} penolakan izin` : item.isError ? "Turn selesai dengan error" : "Selesai"} dalam ${(item.durationMs / 1000).toFixed(1)}s · ${fmtTokens(item.inputTokens)} in · ${fmtTokens(item.outputTokens)} out`;
                        void navigator.clipboard?.writeText(turnText || fallbackSummary).catch(() => undefined);
                        setCopiedResult(item.id);
                        setTimeout(() => setCopiedResult(null), 1400);
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-hov hover:text-ink2"
                    >
                      {copiedResult === item.id ? (
                        <Check size={12} strokeWidth={1.5} className="text-success" />
                      ) : (
                        <Copy size={12} strokeWidth={1.5} />
                      )}
                      {copiedResult === item.id ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      disabled={isRunning}
                      title="Kirim ulang prompt terakhir pada turn ini"
                      onClick={() => {
                        for (let j = i - 1; j >= 0; j -= 1) {
                          const candidate = items[j];
                          if (candidate?.kind === "user") {
                            void sendMessage(candidate.text);
                            break;
                          }
                        }
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-hov hover:text-ink2 disabled:opacity-40"
                    >
                      <RotateCcw size={11} strokeWidth={1.5} />
                      Retry
                    </button>
                    <button
                      type="button"
                      title="Fork ke sesi baru dengan prompt ini"
                      onClick={async () => {
                        let promptText = "";
                        for (let j = i - 1; j >= 0; j -= 1) {
                          const candidate = items[j];
                          if (candidate?.kind === "user") {
                            promptText = candidate.text;
                            break;
                          }
                        }
                        const createdId = await newSession(activeSession?.cwd);
                        if (createdId && promptText) {
                          setDraft(createdId, promptText);
                        }
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-hov hover:text-ink2"
                    >
                      <GitFork size={11} strokeWidth={1.5} />
                      Fork
                    </button>
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {showPlanApprove && (
          <div className="rounded-xl border border-primary-border bg-primary-subtle/50 px-4 py-3 text-[12px]">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <Play size={14} strokeWidth={1.6} className="text-primary" />
              <span>Mode Plan (Read-Only) — Menunggu Persetujuan</span>
            </div>
            <p className="mt-1 text-ink2">
              Tidak ada file yang diubah selama mode Plan. Tinjau rencana di atas, lalu klik setujui untuk mulai
              eksekusi.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void approvePlanAndExecute("manual")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-medium text-on-primary hover:bg-primary-hover"
              >
                <Play size={12} strokeWidth={1.8} />
                Setujui & Jalankan (Ask)
              </button>
              <button
                type="button"
                onClick={() => void approvePlanAndExecute("acceptEdits")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line2 bg-surface px-3 py-1.5 text-[12px] text-ink hover:border-primary-border"
              >
                Setujui & Accept Edits
              </button>
            </div>
          </div>
        )}

        {effectiveVerify && effectiveVerify.checks.length > 0 && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
              effectiveVerify.passed
                ? "border-success bg-success-bg/50"
                : "border-danger bg-danger-bg/60"
            }`}
          >
            <div className="flex items-center gap-2">
              {effectiveVerify.passed ? (
                <CheckCircle2 size={14} strokeWidth={1.6} className="shrink-0 text-success" />
              ) : (
                <AlertCircle size={14} strokeWidth={1.6} className="shrink-0 text-danger" />
              )}
              <span className={`font-semibold ${effectiveVerify.passed ? "text-success" : "text-danger"}`}>
                {effectiveVerify.passed ? "Verifikasi Proyek Lulus" : "Verifikasi Proyek Gagal"}
              </span>
              <span className="font-mono text-[10px] text-ink3">
                {effectiveVerify.checks.filter((c) => c.ok).length}/{effectiveVerify.checks.length} lulus
              </span>
              <button
                type="button"
                disabled={verifyRunning}
                onClick={() => void runVerifyNow()}
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-line2 bg-surface px-2 py-0.5 text-[11px] text-ink2 hover:text-ink disabled:opacity-50"
              >
                <RefreshCw size={10} className={verifyRunning ? "animate-spin" : undefined} />
                Jalankan Ulang
              </button>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px]">
              {effectiveVerify.checks.map((chk, idx) => (
                <div key={idx} className="flex items-center gap-2 text-ink2">
                  <span className={chk.ok ? "text-success" : "text-danger"}>{chk.ok ? "PASS" : "FAIL"}</span>
                  <span className="min-w-0 flex-1 truncate">{chk.command}</span>
                  <span className="text-[10px] text-ink3">{(chk.durationMs / 1000).toFixed(1)}s</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {(subagentRunning || subagentResults.length > 0 || spawnedAgentResults.length > 0) && (
          <div className="rounded-xl border border-line2 bg-surface px-3.5 py-3 text-[12px]">
            <div className="flex items-center gap-2">
              <Sparkles size={14} strokeWidth={1.5} className="text-primary" />
              <span className="font-semibold text-ink">
                {subagentRunning ? "Menjalankan Subagent Terisolasi…" : "Ringkasan Subagent"}
              </span>
              {(subagentResults.length > 0 || spawnedAgentResults.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    clearSubagentResults();
                    clearSpawnedAgentResults();
                  }}
                  aria-label="Tutup ringkasan subagent"
                  className="ml-auto grid h-5 w-5 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            {spawnedAgentResults.map((res) => (
              <div key={res.id} className="mt-2 rounded-lg border border-line bg-well p-2.5">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-primary-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                    {res.agent}
                  </span>
                  {res.model && (
                    <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">
                      {res.model}
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-ink3">
                    {res.turnsUsed} turn · {(res.durationMs / 1000).toFixed(1)}s
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    {res.transcriptLogId && (
                      <button
                        type="button"
                        onClick={() => setInspectorTab("logs")}
                        className="rounded border border-line2 bg-surface px-2 py-0.5 text-[10px] text-ink2 hover:text-ink"
                      >
                        Lihat Logs
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDraft(activeSessionId || "__welcome__", res.summary)}
                      className="rounded border border-line2 bg-surface px-2 py-0.5 text-[10px] text-ink2 hover:text-primary"
                    >
                      Pakai di Chat
                    </button>
                  </div>
                </div>
                {res.blockedTools.length > 0 && (
                  <div className="mb-1.5 rounded border border-warning/40 bg-warning-bg px-2 py-1 text-[10.5px] text-warning">
                    Tool diblokir oleh allowlist/keamanan:{" "}
                    {res.blockedTools.map((b) => b.toolName).join(", ")}
                  </div>
                )}
                <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-ink2">{res.summary}</p>
              </div>
            ))}
            {subagentResults.map((res, idx) => (
              <div key={idx} className="mt-2 rounded-lg border border-line bg-well p-2.5">
                <div className="mb-1 flex items-center gap-2">
                  <span className="rounded bg-primary-subtle px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                    {res.role}
                  </span>
                  <span className="font-mono text-[10px] text-ink3">
                    {(res.durationMs / 1000).toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraft(activeSessionId || "__welcome__", res.summary)}
                    className="ml-auto rounded border border-line2 bg-surface px-2 py-0.5 text-[10px] text-ink2 hover:text-primary"
                  >
                    Pakai di Chat
                  </button>
                </div>
                <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-ink2">{res.summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
