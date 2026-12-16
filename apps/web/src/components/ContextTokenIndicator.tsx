import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { ContextRing, formatCompactTokens } from "./ContextRing";

/**
 * Indikator token konteks di pojok kanan atas (sebelah kiri toggle Side
 * Panel), mis. "162k". Klik langsung membuka tab "Compact" di Right Side
 * Panel — hasil compact tidak pernah masuk timeline chat.
 */
export function ContextTokenIndicator() {
  const sessionContext = useStore((s) => s.sessionContext);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const usageSummary = useStore((s) => s.usageSummary);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const refreshSessionContext = useStore((s) => s.refreshSessionContext);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  if (!sessionContext || !activeSessionId) return null;

  const pct = sessionContext.usagePct;
  const detailLabel = `${t.statusBar.context}: ${pct}% (${sessionContext.estimatedTokens.toLocaleString()} / ${sessionContext.contextBudget.toLocaleString()})`;
  const limitTone = usageSummary?.hardLimitReached
    ? "text-danger"
    : usageSummary?.softLimitReached
      ? "text-warning"
      : "text-ink3";

  return (
    <div className="relative" data-context-token-indicator="true">
      <button
        type="button"
        onClick={() => {
          void refreshSessionContext(activeSessionId);
          setInspectorTab("compact");
          setInspectorOpen(true);
        }}
        aria-label={detailLabel}
        title={`${detailLabel} — buka panel Compact`}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 font-mono text-[11px] transition-colors hover:bg-hov hover:text-ink ${limitTone}`}
      >
        <ContextRing pct={pct} size={14} />
        <span>{formatCompactTokens(sessionContext.estimatedTokens)}</span>
      </button>
    </div>
  );
}
