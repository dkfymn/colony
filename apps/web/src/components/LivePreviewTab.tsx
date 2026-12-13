import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Globe,
  Monitor,
  RefreshCw,
  Send,
  Smartphone,
  Tablet,
  Trash2,
} from "lucide-react";
import { client, useStore } from "../store/useStore";
import { HttpBackendClient } from "../lib/transport/HttpBackendClient";
import { resolveBackendMode } from "../lib/transport/createBackendClient";

interface PreviewConsoleEntry {
  id: string;
  level: "error" | "warn";
  message: string;
  stack?: string;
  url?: string;
  timestamp: string;
}

type ViewportMode = "desktop" | "tablet" | "mobile";

const PRESET_URLS = [
  { label: "Vite :5173", url: "http://127.0.0.1:5173" },
  { label: "Next/React :3000", url: "http://127.0.0.1:3000" },
  { label: "Dev :8080", url: "http://127.0.0.1:8080" },
];

export function LivePreviewTab() {
  const previewUrl = useStore((s) => s.previewUrl);
  const previewAutoReload = useStore((s) => s.previewAutoReload);
  const previewReloadNonce = useStore((s) => s.previewReloadNonce);
  const setPreviewUrl = useStore((s) => s.setPreviewUrl);
  const setPreviewAutoReload = useStore((s) => s.setPreviewAutoReload);
  const sendMessage = useStore((s) => s.sendMessage);

  const [urlDraft, setUrlDraft] = useState(previewUrl);
  const [bridgeMode, setBridgeMode] = useState(true);
  const [viewport, setViewport] = useState<ViewportMode>("desktop");
  const [srcDoc, setSrcDoc] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [consoleEntries, setConsoleEntries] = useState<PreviewConsoleEntry[]>([]);

  const isMock = resolveBackendMode() === "mock";

  const loadPreview = useCallback(
    async (targetUrl: string) => {
      const clean = targetUrl.trim();
      if (!clean) return;
      setLoadError(null);
      if (!bridgeMode || isMock || !(client instanceof HttpBackendClient)) {
        setIframeKey((k) => k + 1);
        return;
      }
      setLoading(true);
      try {
        const res = await client.fetchPreviewHtml(clean);
        setSrcDoc(res.html);
        setIframeKey((k) => k + 1);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : "Tidak dapat memuat dev server lokal. Pastikan server sudah berjalan.",
        );
      } finally {
        setLoading(false);
      }
    },
    [bridgeMode, isMock],
  );

  // Muat ulang otomatis ketika URL atau previewReloadNonce berubah
  useEffect(() => {
    void loadPreview(previewUrl);
  }, [previewUrl, previewReloadNonce, bridgeMode, loadPreview]);

  // Dengarkan pesan console error dari script bridge di dalam iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as Record<string, unknown> | null;
      if (!data || data["type"] !== "claude-gui-preview-console") return;
      const level = data["level"] === "warn" ? "warn" : "error";
      const message = typeof data["message"] === "string" ? data["message"] : "Console error";
      const stack = typeof data["stack"] === "string" ? data["stack"] : undefined;
      const url = typeof data["url"] === "string" ? data["url"] : previewUrl;
      const timestamp =
        typeof data["timestamp"] === "string" ? data["timestamp"] : new Date().toISOString();
      setConsoleEntries((prev) => [
        ...prev.slice(-49),
        {
          id: `pe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level,
          message,
          ...(stack ? { stack } : {}),
          url,
          timestamp,
        },
      ]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [previewUrl]);

  const sendErrorsToAgent = (entries: PreviewConsoleEntry[]) => {
    if (entries.length === 0) return;
    const formatted = entries
      .map(
        (e, i) =>
          `${i + 1}. [${e.level.toUpperCase()}] ${e.message}${e.stack ? `\n   Stack:\n   ${e.stack}` : ""}`,
      )
      .join("\n\n");
    void sendMessage(
      `Tolong perbaiki console error yang muncul di Live Preview (${previewUrl}):\n\n\`\`\`\n${formatted}\n\`\`\``,
    );
  };

  const errorEntries = consoleEntries.filter((e) => e.level === "error");
  const frameWidthClass =
    viewport === "mobile" ? "w-[375px]" : viewport === "tablet" ? "w-[768px]" : "w-full";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Toolbar URL & Kontrol */}
      <div className="shrink-0 space-y-2 border-b border-line bg-side p-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = urlDraft.trim();
            if (!next) return;
            setPreviewUrl(next);
            void loadPreview(next);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line2 bg-well px-2 py-1 focus-within:border-primary">
            <Globe size={12} strokeWidth={1.5} className="shrink-0 text-ink3" />
            <input
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="http://127.0.0.1:5173"
              aria-label="URL Live Preview"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-ink outline-none placeholder:text-ink3"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadPreview(previewUrl)}
            title="Muat ulang preview"
            aria-label="Reload preview"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line2 bg-elev text-ink2 hover:text-ink"
          >
            <RefreshCw size={12} strokeWidth={1.6} className={loading ? "animate-spin" : undefined} />
          </button>
          <a
            href={previewUrl}
            target="_blank"
            rel="noreferrer"
            title="Buka di browser eksternal"
            aria-label="Buka di browser eksternal"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line2 bg-elev text-ink2 hover:text-ink"
          >
            <ExternalLink size={12} strokeWidth={1.6} />
          </a>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          {PRESET_URLS.map((p) => (
            <button
              key={p.url}
              type="button"
              onClick={() => {
                setUrlDraft(p.url);
                setPreviewUrl(p.url);
              }}
              className={`rounded border px-1.5 py-0.5 font-mono transition-colors ${
                previewUrl === p.url
                  ? "border-primary-border bg-primary-subtle text-primary"
                  : "border-line bg-elev text-ink3 hover:text-ink"
              }`}
            >
              {p.label}
            </button>
          ))}
          <div className="flex-1" />
          <div className="flex items-center rounded border border-line bg-elev p-0.5">
            {(
              [
                { id: "desktop", icon: Monitor, label: "Desktop" },
                { id: "tablet", icon: Tablet, label: "Tablet" },
                { id: "mobile", icon: Smartphone, label: "Mobile" },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={label}
                aria-label={label}
                className={`grid h-5 w-5 place-items-center rounded ${
                  viewport === id ? "bg-surface text-primary" : "text-ink3 hover:text-ink"
                }`}
              >
                <Icon size={11} strokeWidth={1.6} />
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink2">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={previewAutoReload}
              onChange={(e) => setPreviewAutoReload(e.target.checked)}
              className="accent-primary"
            />
            <span>Auto-reload saat edit</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5" title="Tangkap console.error otomatis lewat proxy lokal">
            <input
              type="checkbox"
              checked={bridgeMode}
              onChange={(e) => setBridgeMode(e.target.checked)}
              className="accent-primary"
            />
            <span>Tangkap Console Error</span>
          </label>
        </div>
      </div>

      {/* Area iframe Preview */}
      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto bg-canvas p-2">
        {loadError ? (
          <div className="m-auto max-w-[340px] rounded-xl border border-line2 bg-surface p-4 text-center text-[12px]">
            <AlertCircle size={18} strokeWidth={1.5} className="mx-auto text-warning" />
            <p className="mt-2 font-medium text-ink">Dev server lokal belum merespons</p>
            <p className="mt-1 text-[11px] text-ink3">{loadError}</p>
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void loadPreview(previewUrl)}
                className="rounded-lg bg-primary px-3 py-1 text-[11px] font-medium text-on-primary hover:bg-primary-hover"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={() => setBridgeMode(false)}
                className="rounded-lg border border-line2 bg-elev px-3 py-1 text-[11px] text-ink2 hover:text-ink"
              >
                Mode Iframe Langsung
              </button>
            </div>
          </div>
        ) : (
          <iframe
            key={iframeKey}
            title="Live Preview"
            {...(bridgeMode && srcDoc ? { srcDoc } : { src: previewUrl })}
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals"
            className={`h-full ${frameWidthClass} rounded-lg border border-line2 bg-white shadow-sm transition-all`}
          />
        )}
      </div>

      {/* Console Error Panel + 1-Klik Kirim ke Agent */}
      <div className="max-h-[190px] shrink-0 overflow-y-auto border-t border-line bg-side p-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-ink2">Console</span>
          {errorEntries.length > 0 ? (
            <span className="rounded-full bg-danger-bg px-1.5 py-px font-mono text-[10px] font-semibold text-danger">
              {errorEntries.length} error
            </span>
          ) : (
            <span className="text-[10.5px] text-ink3">Bersih</span>
          )}
          <div className="flex-1" />
          {consoleEntries.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => sendErrorsToAgent(errorEntries.length > 0 ? errorEntries : consoleEntries)}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[10.5px] font-medium text-on-primary hover:bg-primary-hover"
              >
                <Send size={10} strokeWidth={1.6} />
                Kirim ke Agent ({errorEntries.length > 0 ? errorEntries.length : consoleEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setConsoleEntries([])}
                title="Bersihkan console"
                aria-label="Bersihkan console"
                className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink"
              >
                <Trash2 size={11} strokeWidth={1.5} />
              </button>
            </>
          )}
        </div>

        {consoleEntries.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {consoleEntries.map((entry) => (
              <div
                key={entry.id}
                className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 font-mono text-[10.5px] ${
                  entry.level === "error"
                    ? "border-danger/40 bg-danger-bg text-danger"
                    : "border-warning/40 bg-warning-bg text-warning"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="break-words">{entry.message}</div>
                  {entry.stack && (
                    <pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap text-[9.5px] opacity-80">
                      {entry.stack}
                    </pre>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => sendErrorsToAgent([entry])}
                  title="Kirim error ini ke agent dalam 1 klik"
                  className="shrink-0 rounded border border-current/30 px-1.5 py-0.5 font-sans text-[10px] hover:bg-black/10"
                >
                  Fix
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
