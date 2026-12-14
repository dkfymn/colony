import { useState } from "react";
import { Bell, RefreshCw } from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";

export function StatusBar() {
  const routerStatus = useStore((s) => s.routerStatus);
  const routerError = useStore((s) => s.routerError);
  const routerLoading = useStore((s) => s.routerLoading);
  const refreshRouter = useStore((s) => s.refreshRouterStatus);
  const activeSession = useStore((s) =>
    s.sessions.find((x) => x.sessionId === s.activeSessionId),
  );
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const sessionContext = useStore((s) => s.sessionContext);
  const usageSummary = useStore((s) => s.usageSummary);
  const composerSwarmMode = useStore((s) => s.composerSwarmMode);
  const openSettingsRail = useStore((s) => s.openSettingsRail);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [routerPopover, setRouterPopover] = useState(false);

  const isOnline = routerStatus?.online === true;
  const activeModel =
    sessionContext?.activeModel ||
    activeSession?.model ||
    newSessionOptions.model ||
    routerStatus?.aliases.opus ||
    "—";
  const effectiveMode = composerSwarmMode ? "swarm" : newSessionOptions.permissionMode;
  const contextPct = sessionContext?.usagePct ?? 0;
  const todayTokens = usageSummary
    ? usageSummary.today.inputTokens + usageSummary.today.outputTokens
    : 0;
  const todayRequests = usageSummary?.today.requests ?? 0;

  return (
    <footer className="relative flex h-7 shrink-0 items-center justify-between gap-3 border-t border-line bg-side px-3 text-[12px] text-ink3 select-none">
      {/* Kiri: 9Router Status interaktif */}
      <div className="relative flex items-center gap-2">
        <button
          type="button"
          onClick={() => setRouterPopover((v) => !v)}
          aria-expanded={routerPopover}
          className="inline-flex h-5 items-center gap-1.5 rounded px-1.5 text-[12px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              routerStatus === null
                ? "bg-warning animate-pulse"
                : isOnline
                  ? "bg-success"
                  : "bg-danger"
            }`}
          />
          <span>
            {routerStatus === null
              ? t.statusBar.routerChecking
              : isOnline
                ? `${t.statusBar.routerOnline}${routerStatus.latencyMs != null ? ` (${routerStatus.latencyMs}ms)` : ""}`
                : t.statusBar.routerOffline}
          </span>
        </button>

        {routerPopover && (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setRouterPopover(false)}
              className="fixed inset-0 z-30 cursor-default"
            />
            <div
              role="dialog"
              aria-label="9Router status"
              className="absolute bottom-full left-0 z-40 mb-1.5 w-[300px] rounded-xl border border-line bg-surface p-3 text-[12px] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink">9Router</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isOnline ? "bg-success-bg text-success" : "bg-danger-bg text-danger"
                  }`}
                >
                  {isOnline ? "Online" : "Offline"}
                </span>
              </div>
              <div className="mt-2 space-y-1 text-[12px] text-ink2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink3">{t.statusBar.endpoint}</span>
                  <span className="truncate font-mono text-[11px]">
                    {routerStatus?.baseUrl ?? "http://127.0.0.1:20128"}
                  </span>
                </div>
                {(routerError || routerStatus?.error) && (
                  <div className="rounded-lg border border-danger/30 bg-danger-bg px-2.5 py-1.5 text-[11px] text-danger">
                    <span className="font-medium">{t.statusBar.lastError}:</span>{" "}
                    {routerError ?? routerStatus?.error}
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRouterPopover(false);
                    setInspectorTab("logs");
                  }}
                  className="text-[12px] text-ink2 underline-offset-2 hover:text-ink hover:underline"
                >
                  {t.topbar.logs}
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRouterPopover(false);
                      openSettingsRail("router");
                    }}
                    className="h-7 rounded-lg border border-line bg-elev px-2.5 text-[12px] text-ink2 hover:text-ink"
                  >
                    {t.topbar.settings}
                  </button>
                  <button
                    type="button"
                    disabled={routerLoading}
                    onClick={() => void refreshRouter()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary-strong px-2.5 text-[12px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
                  >
                    <RefreshCw size={11} className={routerLoading ? "animate-spin" : undefined} />
                    {t.statusBar.retryConnection}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Tengah: model aktif + badge mode jika berisiko */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => openSettingsRail("router")}
          title={activeModel}
          className="max-w-[260px] truncate rounded px-1.5 py-0.5 font-mono text-[11.5px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          {activeModel}
        </button>
        {effectiveMode === "bypassPermissions" && (
          <span className="rounded-full bg-danger-bg px-2 py-0.5 text-[11px] font-medium text-danger">
            Bypass
          </span>
        )}
        {(effectiveMode === "acceptEdits" || effectiveMode === "auto") && (
          <span className="rounded-full bg-warning-bg px-2 py-0.5 text-[11px] font-medium text-warning">
            Auto-accept
          </span>
        )}
      </div>

      {/* Kanan: Context % + Usage + Notifications */}
      <div className="flex items-center gap-3 tabular-nums">
        {sessionContext && (
          <button
            type="button"
            onClick={() => openSettingsRail("usage")}
            title={`${t.statusBar.context}: ${contextPct}% (${sessionContext.estimatedTokens.toLocaleString()} / ${sessionContext.contextBudget.toLocaleString()})`}
            className="hidden items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-hov sm:inline-flex"
          >
            <span className="text-ink3">{t.statusBar.context}</span>
            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-elev">
              <span
                className={`block h-full rounded-full transition-all ${
                  contextPct >= 80
                    ? "bg-danger"
                    : contextPct >= 60
                      ? "bg-warning"
                      : "bg-primary"
                }`}
                style={{ width: `${Math.min(100, Math.max(4, contextPct))}%` }}
              />
            </span>
            <span className="font-mono text-[11px] text-ink2">{contextPct}%</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => openSettingsRail("usage")}
          className="hidden items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[11px] text-ink2 hover:bg-hov md:inline-flex"
        >
          <span>{todayRequests} {t.statusBar.requestsToday}</span>
          <span className="text-ink3">·</span>
          <span>{todayTokens.toLocaleString()} {t.statusBar.tokensToday}</span>
        </button>

        <button
          type="button"
          onClick={() => openSettingsRail("general")}
          title={t.statusBar.notifications}
          aria-label={t.statusBar.notifications}
          className="grid h-5 w-5 place-items-center rounded text-ink3 hover:bg-hov hover:text-ink"
        >
          <Bell size={12} strokeWidth={1.5} />
        </button>
      </div>
    </footer>
  );
}
