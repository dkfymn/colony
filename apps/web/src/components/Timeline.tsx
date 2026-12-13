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
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  GitFork,
  Paperclip,
  RotateCcw,
} from "lucide-react";
import { useStore, type TextItem, type ThinkingItem, type TimelineItem } from "../store/useStore";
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const isRunning = activeSession?.status === "running" || activeSession?.status === "waiting_approval";
  const modelLabel = activeSession?.model || preferredModel || "9router";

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
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5 px-4 py-5 sm:px-6">
        {items.map((item, i) => {
          const prev = items[i - 1];
          const isAssistant = item.kind !== "user";
          const showHeader =
            isAssistant &&
            (i === 0 || prev === undefined || prev.kind === "user" || prev.kind === "result" || prev.kind === "error");

          return (
            <div key={item.id} className="flex flex-col gap-3">
              {showHeader && (
                <div className="flex items-center gap-2">
                  <Starburst size={18} className="shrink-0 text-primary" />
                  <span className="text-[13px] font-semibold text-ink">Claude</span>
                  <span className="max-w-[260px] truncate font-mono text-[11px] text-ink3">{modelLabel}</span>
                </div>
              )}

              {item.kind === "user" && (
                <div className="ml-auto w-fit max-w-[85%]">
                  <div className="rounded-[14px] border border-line2 bg-elev px-4 py-3">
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
                    <p className="whitespace-pre-wrap text-[14px] leading-[1.6] text-ink">{item.text}</p>
                  </div>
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
                  {item.message}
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
      </div>
    </div>
  );
}
