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
  ArrowDown,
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
import { useStore, type TextItem, type ThinkingItem, type TimelineItem, type ToolItem } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type { RewindMode } from "../lib/transport/types";
import { PermissionCard } from "./PermissionCard";
import { BrandMark } from "./BrandMark";
import { ToolProcessGroup } from "./ToolCard";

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
    <div className="my-3 overflow-hidden rounded-[10px] border border-line bg-well">
      <div className="flex items-center justify-between border-b border-line bg-side px-3 py-[7px]">
        <span className="font-mono text-[11.5px] leading-[15px] text-ink3">{lang}</span>
        <CopyCodeButton text={text} />
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[13px] leading-[20px] text-ink">{children}</pre>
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

/** Ringkasan satu baris dari teks thinking (gaya screenshot): baris bermakna pertama, maks 72 karakter. */
export function thinkingSummary(text: string): string | null {
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  const flat = line.replace(/\s+/g, " ");
  return flat.length > 72 ? `${flat.slice(0, 72).trimEnd()}…` : flat;
}

function ThinkingBlock({ item, density }: { item: ThinkingItem; density: string }) {
  const [open, setOpen] = useState(density === "verbose");
  const fallbackStartRef = useRef<number>(item.startedAt ?? Date.now());
  const [liveMs, setLiveMs] = useState<number>(() =>
    item.done ? (item.durationMs ?? 0) : Math.max(0, Date.now() - (item.startedAt ?? fallbackStartRef.current)),
  );

  useEffect(() => {
    if (item.done) {
      if (item.durationMs !== undefined && item.durationMs > 0) {
        setLiveMs(item.durationMs);
      }
      return;
    }
    const origin = item.startedAt ?? fallbackStartRef.current;
    const tick = () => setLiveMs(Math.max(0, Date.now() - origin));
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [item.done, item.durationMs, item.startedAt]);

  const effectiveDoneMs =
    item.durationMs !== undefined && item.durationMs >= 100
      ? item.durationMs
      : liveMs >= 100
        ? liveMs
        : undefined;

  const hasBody = item.text.trim().length > 0;
  // Gaya screenshot: satu baris redup — frasa ringkasan aktivitas + durasi + chevron expand.
  const phrase = thinkingSummary(item.text) ?? (item.done ? "Thought" : "Thinking…");
  const durationToShow = item.done
    ? effectiveDoneMs
    : liveMs >= 100
      ? liveMs
      : undefined;

  return (
    <div data-thinking-line="true">
      <button
        type="button"
        onClick={() => hasBody && setOpen((v) => !v)}
        aria-expanded={hasBody ? open : undefined}
        className={`flex items-center gap-2 py-0.5 text-[13px] leading-[20px] text-ink3 transition-colors ${
          hasBody ? "hover:text-ink2" : "cursor-default"
        }`}
      >
        <span className="max-w-[560px] truncate">{phrase}</span>
        {durationToShow !== undefined && (
          <span data-thinking-duration="true" className="shrink-0 text-ink3/80">
            {formatTurnDuration(durationToShow)}
          </span>
        )}
        {hasBody && (
          <ChevronRight
            size={14}
            strokeWidth={1.6}
            className={`shrink-0 text-ink3/75 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
          />
        )}
      </button>
      {open && hasBody && (
        <div className="ml-1 mt-1.5 max-h-60 overflow-y-auto border-l-2 border-line2 pb-1 pl-3 text-[13px] leading-relaxed text-ink2">
          <p className="whitespace-pre-wrap">{item.text}</p>
        </div>
      )}
    </div>
  );
}

function PendingThinkingIndicator({ modelLabel }: { modelLabel: string }) {
  const startedAtRef = useRef<number>(Date.now());
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    const timer = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAtRef.current));
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col gap-2.5" role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        <BrandMark size={20} className="shrink-0" />
        <span className="text-[13.5px] font-semibold leading-[18px] text-ink">Colony</span>
        <span className="max-w-[280px] translate-y-[1px] truncate font-mono text-[11px] leading-[16px] text-ink3">
          {modelLabel}
        </span>
      </div>
      {/* Gaya screenshot: baris redup frasa + durasi, tanpa spinner. */}
      <div
        data-pending-thinking="true"
        className="flex items-center gap-2 py-0.5 text-[13px] leading-[20px] text-ink3"
      >
        <span className="truncate">Thinking…</span>
        {elapsedMs >= 100 && (
          <span data-thinking-duration="true" className="shrink-0 text-ink3/80">
            {formatTurnDuration(elapsedMs)}
          </span>
        )}
      </div>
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

/** Durasi turn ringkas: <60s → "3.6s", ≥60s → "7m 30s" (detik 0 → "7m"). */
export function formatTurnDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0.0s";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

/**
 * Fallback stabil untuk selector timeline. Array baru per getSnapshot
 * membuat Zustand menganggap snapshot berubah terus -> infinite render
 * (React #185) saat sesi aktif belum punya timeline.
 */
const EMPTY_TIMELINE: TimelineItem[] = [];

type GroupedTimelineEntry =
  | { kind: "item"; item: TimelineItem; firstIndex: number }
  | { kind: "tool_group"; id: string; tools: ToolItem[]; firstIndex: number };

function groupTimelineItems(items: TimelineItem[]): GroupedTimelineEntry[] {
  const out: GroupedTimelineEntry[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    if (item.kind === "tool") {
      const prev = out[out.length - 1];
      if (prev && prev.kind === "tool_group") {
        prev.tools.push(item);
      } else {
        out.push({ kind: "tool_group", id: item.id, tools: [item], firstIndex: i });
      }
    } else {
      out.push({ kind: "item", item, firstIndex: i });
    }
  }
  return out;
}

export function Timeline() {
  const activeSessionId = useStore((s) => s.activeSessionId);
  const activeSession = useStore((s) => s.sessions.find((x) => x.sessionId === s.activeSessionId));
  const preferredModel = useStore((s) => s.newSessionOptions.model);
  const items = useStore((s) => s.timelines[s.activeSessionId] ?? EMPTY_TIMELINE);
  const density = useStore((s) => s.density);
  const locale = useStore((s) => s.locale);
  const sendMessage = useStore((s) => s.sendMessage);
  const openDraftSession = useStore((s) => s.openDraftSession);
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
  const [atBottom, setAtBottom] = useState(true);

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

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // Pertahankan pesan terakhir saat padding/fade tumbuh bersama Composer,
    // tanpa menarik pembaca yang sedang berada di pesan lama.
    const content = el.firstElementChild;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    if (content) observer.observe(content, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAtBottom(stickRef.current);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = true;
    setAtBottom(true);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const [copiedResult, setCopiedResult] = useState<string | null>(null);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      data-chat-scroll="true"
      className="chat-scroll min-h-0 flex-1 overflow-y-auto"
    >
      <div
        data-chat-scroll-content="true"
        className="mx-auto flex w-full max-w-[768px] flex-col gap-5 px-6 pb-0 pt-4"
        style={{ paddingBottom: "calc(var(--composer-h, 96px) + 16px + 24px)" }}
      >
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
        {(() => {
          // Satu turn = pesan user + balasan assistant/personilnya sampai sebelum user berikutnya.
          // Wrapper turn menjadi named group agar aksi footer result muncul saat hover turn.
          const turns: GroupedTimelineEntry[][] = [];
          for (const e of groupTimelineItems(items)) {
            const isUserEntry = e.kind === "item" && e.item.kind === "user";
            if (isUserEntry || turns.length === 0) turns.push([]);
            turns[turns.length - 1]!.push(e);
          }
          return turns.map((turnEntries) => (
            <div
              key={`turn-${turnEntries.map((e) => (e.kind === "tool_group" ? e.id : e.item.id)).join("+")}`}
              className="group/turn flex flex-col gap-5"
            >
              {turnEntries.map((entry) => {
          const i = entry.firstIndex;
          const prev = items[i - 1];
          const isAssistant = entry.kind === "tool_group" || entry.item.kind !== "user";
          const showHeader =
            isAssistant &&
            (i === 0 || prev === undefined || prev.kind === "user" || prev.kind === "result" || prev.kind === "error");
          const item = entry.kind === "item" ? entry.item : null;
          const userTurnIndex =
            item?.kind === "user"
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
          // Model yang menjawab turn ini, untuk footer result (pindai mundur sampai user).
          let resultModelLabel = modelLabel;
          if (item?.kind === "result") {
            for (let k = i - 1; k >= 0; k -= 1) {
              const cand = items[k];
              if (!cand || cand.kind === "user") break;
              if (cand.kind === "text" && cand.model) {
                resultModelLabel = cand.model;
                break;
              }
            }
          }

          return (
            <div key={entry.kind === "tool_group" ? `tg-${entry.id}` : entry.item.id} className="flex flex-col gap-3">
              {showHeader && (
                <div className="flex items-center gap-2">
                  <BrandMark size={20} className="shrink-0" />
                  <span className="text-[13.5px] font-semibold leading-[18px] text-ink">Colony</span>
                  <span
                    className="max-w-[280px] translate-y-[1px] truncate font-mono text-[11px] leading-[16px] text-ink3"
                    title={`Model yang menjawab turn ini: ${turnModelLabel}`}
                  >
                    {turnModelLabel}
                  </span>
                </div>
              )}

              {entry.kind === "tool_group" && (
                <ToolProcessGroup
                  key={`tg-${entry.id}-${density}`}
                  tools={entry.tools}
                  density={density}
                  locale={locale}
                />
              )}

              {item?.kind === "user" && (
                <div className="group relative ml-auto flex max-w-[78%] flex-col items-end">
                  <div className="w-fit max-w-full rounded-[14px] bg-elev px-4 py-2.5">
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
                    <p className="whitespace-pre-wrap text-left text-[15px] leading-[24px] text-ink">{item.text}</p>
                  </div>
                  {isRealBackend && (
                    <div className="mt-1 flex justify-end gap-2 opacity-0 transition-opacity group-hover:opacity-100">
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
                    <div className="absolute right-0 top-full z-20 mt-1 w-[220px] rounded-xl border border-line bg-surface p-1.5 pop-shadow">
                      <div className="px-2 py-1 text-[10px] font-medium text-ink3">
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

              {item?.kind === "thinking" && (
                <ThinkingBlock key={`${item.id}-${density}`} item={item} density={density} />
              )}
              {item?.kind === "text" && <TextBlock item={item} />}
              {item?.kind === "permission" && <PermissionCard item={item} />}
              {item?.kind === "error" && (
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
              {item?.kind === "result" && item.permissionDenials.length > 0 && (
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
              {item?.kind === "result" && (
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
                      ? `Turn selesai dengan ${item.permissionDenials.length} penolakan izin dalam ${formatTurnDuration(item.durationMs)}`
                      : item.isError
                        ? `Turn selesai dengan error dalam ${formatTurnDuration(item.durationMs)}`
                        : `Selesai dalam ${formatTurnDuration(item.durationMs)}`}
                  </span>
                  <span className="font-mono">
                    {fmtTokens(item.inputTokens)} in · {fmtTokens(item.outputTokens)} out
                  </span>
                  <span
                    data-result-model="true"
                    className="max-w-[220px] truncate font-mono"
                    title={`Model yang menjawab turn ini: ${resultModelLabel}`}
                  >
                    {resultModelLabel}
                  </span>
                  <span
                    data-result-actions="true"
                    className="pointer-events-none ml-auto flex items-center gap-1 opacity-0 transition-opacity group-hover/turn:pointer-events-auto group-hover/turn:opacity-100 group-focus-within/turn:pointer-events-auto group-focus-within/turn:opacity-100"
                  >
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
                        const fallbackSummary = `${item.permissionDenials.length > 0 ? `Turn selesai dengan ${item.permissionDenials.length} penolakan izin` : item.isError ? "Turn selesai dengan error" : "Selesai"} dalam ${formatTurnDuration(item.durationMs)} · ${fmtTokens(item.inputTokens)} in · ${fmtTokens(item.outputTokens)} out`;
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
                      onClick={() => {
                        let promptText = "";
                        for (let j = i - 1; j >= 0; j -= 1) {
                          const candidate = items[j];
                          if (candidate?.kind === "user") {
                            promptText = candidate.text;
                            break;
                          }
                        }
                        // Fork sebagai draft tertunda: sesi nyata dibuat saat prompt dikirim.
                        openDraftSession(activeSession?.cwd ?? "");
                        if (promptText) {
                          setDraft("__welcome__", promptText);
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
          ));
        })()}

        {isRunning && items[items.length - 1]?.kind === "user" && (
          <PendingThinkingIndicator modelLabel={modelLabel} />
        )}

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
                Setujui &amp; Jalankan (Ask)
              </button>
              <button
                type="button"
                onClick={() => void approvePlanAndExecute("acceptEdits")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line2 bg-surface px-3 py-1.5 text-[12px] text-ink hover:border-primary-border"
              >
                Setujui &amp; Accept Edits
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
                  <span className="rounded bg-primary-subtle px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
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
                  <span className="rounded bg-primary-subtle px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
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
    {/* Lompat ke pesan terbaru saat pembaca berada di atas. */}
    {!atBottom && (
      <button
        type="button"
        data-chat-scroll-bottom="true"
        aria-label="Scroll ke pesan terbaru"
        title="Scroll ke pesan terbaru"
        onClick={scrollToBottom}
        className="absolute left-1/2 z-10 grid h-8 w-8 -translate-x-1/2 place-items-center rounded-full border border-line2 bg-surface text-ink2 transition-colors pop-shadow hover:text-ink"
        style={{ bottom: "calc(var(--composer-h, 96px) + 40px)" }}
      >
        <ArrowDown size={15} strokeWidth={1.8} />
      </button>
    )}
    {/* Fade atas viewport chat: konten tenggelam ke latar canvas di 10px paling atas,
        tepat di bawah header, seperti gradasi pada gambar referensi. */}
    <div
      data-chat-top-fade="true"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[10px]"
      style={{ background: "linear-gradient(to bottom, var(--bg-app), transparent)" }}
    />
    {/* Fade bawah dipasang oleh dock composer di App, tepat di atas chatbox. */}
    </div>
  );
}
