import { PanelLeft, PanelRight } from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";

export function TopBar() {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-side px-3">
      {/* Left: sidebar toggle + Colony (display serif matching Welcome headline) */}
      <button
        type="button"
        onClick={toggleSidebar}
        title={t.topbar.toggleSidebar}
        aria-label={t.topbar.toggleSidebar}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
      >
        <PanelLeft size={16} strokeWidth={1.5} />
      </button>

      <span className="shrink-0 font-display text-[18px] font-normal leading-none tracking-[-0.01em] text-ink">
        Colony
      </span>

      {/* Calm center spacer */}
      <div className="flex-1" />

      {/* Right: single Side Panel toggle (Ctrl+Shift+B) */}
      <button
        type="button"
        onClick={() => setInspectorOpen(!inspectorOpen)}
        title={t.topbar.toggleSidePanel}
        aria-label={t.topbar.toggleSidePanel}
        aria-pressed={inspectorOpen}
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors ${
          inspectorOpen ? "bg-elev text-ink" : "text-ink2 hover:bg-hov hover:text-ink"
        }`}
      >
        <PanelRight size={16} strokeWidth={1.5} />
      </button>
    </header>
  );
}
