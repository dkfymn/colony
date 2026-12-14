import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, RotateCcw, Square } from "lucide-react";
import { client, useStore } from "../store/useStore";
import { resolveBackendMode } from "../lib/transport/createBackendClient";
import type { SessionEventEnvelope } from "../lib/transport/types";
import { Starburst } from "./Starburst";

interface SideMsg {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  streaming?: boolean;
}

let sideSeq = 0;
function sideUid(prefix: string): string {
  sideSeq += 1;
  return `${prefix}-${Date.now()}-${sideSeq}`;
}

export function SideChatTab() {
  const activeCwd = useStore((s) => {
    const active = s.sessions.find((x) => x.sessionId === s.activeSessionId);
    return active?.cwd || s.newSessionOptions.cwd || s.workspaces[0]?.path || "";
  });
  const preferredModel = useStore((s) => s.newSessionOptions.model);

  const [messages, setMessages] = useState<SideMsg[]>([
    {
      id: "side-intro",
      role: "assistant",
      text: "Quick questions about code, diffs, or concepts — runs in an isolated read-only session without touching the main timeline.",
    },
  ]);
  const [value, setValue] = useState("");
  const [running, setRunning] = useState(false);

  const sessionIdRef = useRef<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const activeReplyIdRef = useRef<string | null>(null);
  const streamedReplyRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const cleanupSession = () => {
    unsubRef.current?.();
    unsubRef.current = null;
    const sid = sessionIdRef.current;
    sessionIdRef.current = null;
    if (sid) {
      if (typeof client.deleteSession === "function") {
        void client.deleteSession({ sessionId: sid }).catch(() => undefined);
      } else {
        void client.stopSession({ sessionId: sid }).catch(() => undefined);
      }
    }
  };

  useEffect(() => cleanupSession, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const handleEnvelope = (envelope: SessionEventEnvelope) => {
    const ev = envelope.event;
    if (ev.type === "stream_event") {
      const raw = ev.event;
      if (raw.type === "content_block_delta" && raw.delta.type === "text_delta") {
        const delta = raw.delta.text;
        streamedReplyRef.current = true;
        const replyId = activeReplyIdRef.current ?? sideUid("sa");
        activeReplyIdRef.current = replyId;
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === replyId);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = { ...next[idx], text: next[idx].text + delta, streaming: true };
            return next;
          }
          return [...prev, { id: replyId, role: "assistant", text: delta, streaming: true }];
        });
      }
    } else if (ev.type === "assistant") {
      if (!streamedReplyRef.current) {
        const text = ev.message.content
          .filter((b): b is { type: "text"; text: string } => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        if (text) {
          const replyId = activeReplyIdRef.current ?? sideUid("sa");
          activeReplyIdRef.current = replyId;
          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === replyId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], text: next[idx].text + text, streaming: false };
              return next;
            }
            return [...prev, { id: replyId, role: "assistant", text, streaming: false }];
          });
        }
      }
      streamedReplyRef.current = false;
    } else if (ev.type === "system" && ev.subtype === "permission_denied") {
      setMessages((prev) => [
        ...prev,
        { id: sideUid("se"), role: "error", text: ev.message ?? `Permission denied: ${ev.tool_name}` },
      ]);
    } else if (ev.type === "result") {
      const replyId = activeReplyIdRef.current;
      activeReplyIdRef.current = null;
      streamedReplyRef.current = false;
      setRunning(false);
      if (replyId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === replyId ? { ...m, streaming: false } : m)),
        );
      }
    }
  };

  const ensureSession = async (): Promise<string | null> => {
    if (sessionIdRef.current) return sessionIdRef.current;
    if (!activeCwd) {
      setMessages((prev) => [
        ...prev,
        { id: sideUid("se"), role: "error", text: "Select a project folder before starting Side Chat." },
      ]);
      return null;
    }
    const created = await client.startSession({
      cwd: activeCwd,
      permissionMode: "default",
      systemPrompt:
        "You are a concise quick-question side assistant. Answer the user's question directly and briefly without modifying any files.",
      ...(preferredModel ? { model: preferredModel } : {}),
    });
    sessionIdRef.current = created.sessionId;
    unsubRef.current = client.subscribeEvents(created.sessionId, handleEnvelope);
    return created.sessionId;
  };

  const submit = async () => {
    const text = value.trim();
    if (!text || running) return;
    setValue("");
    setMessages((m) => [...m, { id: sideUid("su"), role: "user", text }]);

    if (resolveBackendMode() === "mock") {
      setMessages((m) => [
        ...m,
        {
          id: sideUid("sa"),
          role: "assistant",
          text: "Mock mode active — run the Desktop app / local server to query Claude + 9Router.",
        },
      ]);
      return;
    }

    setRunning(true);
    activeReplyIdRef.current = sideUid("sa");
    streamedReplyRef.current = false;
    try {
      const sid = await ensureSession();
      if (!sid) {
        setRunning(false);
        return;
      }
      await client.sendMessage({ sessionId: sid, text });
    } catch (err) {
      setRunning(false);
      activeReplyIdRef.current = null;
      setMessages((m) => [
        ...m,
        {
          id: sideUid("se"),
          role: "error",
          text: err instanceof Error ? err.message : "Failed to send message to Side Chat.",
        },
      ]);
    }
  };

  const stop = () => {
    const sid = sessionIdRef.current;
    if (sid) void client.stopSession({ sessionId: sid }).catch(() => undefined);
    setRunning(false);
    activeReplyIdRef.current = null;
    setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
  };

  const reset = () => {
    cleanupSession();
    setRunning(false);
    activeReplyIdRef.current = null;
    streamedReplyRef.current = false;
    setMessages([
      {
        id: sideUid("intro"),
        role: "assistant",
        text: "Side Chat reset. Ask quick questions without altering the main session context.",
      },
    ]);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface" aria-label="Side Chat">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3">
        <span className="rounded bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3" title="Isolated read-only session">
          read-only
        </span>
        <button
          type="button"
          onClick={reset}
          title="Reset Side Chat"
          aria-label="Reset Side Chat"
          className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
        >
          <RotateCcw size={11} strokeWidth={1.5} />
          <span>Reset</span>
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[94%] whitespace-pre-wrap break-words rounded-[12px] px-3 py-2 text-[12px] leading-relaxed ${
              m.role === "user"
                ? "ml-auto bg-elev text-ink"
                : m.role === "error"
                  ? "border border-danger bg-danger-bg text-danger"
                  : "border border-line bg-well text-ink2"
            }`}
          >
            {m.role === "assistant" && (
              <span className="mb-1 flex items-center gap-1.5 font-semibold text-ink">
                <Starburst size={12} className="text-primary" /> Claude
              </span>
            )}
            <span className={m.streaming ? "stream-caret" : undefined}>{m.text}</span>
          </div>
        ))}
        {running && !messages.some((m) => m.streaming) && (
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-well px-3 py-1.5 text-[11px] text-ink3">
            <Loader2 size={12} className="animate-spin text-primary" />
            Thinking…
          </div>
        )}
      </div>

      <form
        className="flex shrink-0 items-center gap-2 border-t border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ask a quick question…"
          aria-label="Side Chat"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-well px-3 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
        />
        {running ? (
          <button
            type="button"
            onClick={stop}
            aria-label="Stop Side Chat"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-danger text-on-primary transition-colors hover:opacity-90"
          >
            <Square size={12} strokeWidth={2} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!value.trim()}
            aria-label="Send Side Chat"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-primary text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
          >
            <ArrowUp size={14} strokeWidth={1.5} />
          </button>
        )}
      </form>
    </div>
  );
}
