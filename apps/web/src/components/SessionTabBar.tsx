import { Plus, X } from "lucide-react";
import { useStore } from "../store/useStore";
import { projectLabel } from "../lib/transport/types";

/**
 * Parallel Session Tabs: memungkinkan pengguna membuka dan berpindah
 * antar beberapa sesi/proyek sekaligus, masing-masing dengan checkpoints,
 * permissions, dan stream SSE sendiri.
 */
export function SessionTabBar() {
  const sessions = useStore((s) => s.sessions);
  const openTabIds = useStore((s) => s.openTabIds);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const setActiveSession = useStore((s) => s.setActiveSession);
  const closeTab = useStore((s) => s.closeTab);
  const openNewTab = useStore((s) => s.openNewTab);

  const openTabs = openTabIds
    .map((id) => sessions.find((s) => s.sessionId === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  if (openTabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="Session tabs"
      className={`flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-side pr-14 transition-[padding] duration-200 ${
        sidebarOpen ? "pl-3" : "pl-[132px]"
      }`}
    >
      {openTabs.map((sess) => {
        const active = sess.sessionId === activeSessionId;
        const statusDotClass =
          sess.status === "running"
            ? "bg-primary animate-pulse"
            : sess.status === "waiting_approval"
              ? "bg-warning"
              : sess.status === "error"
                ? "bg-danger"
                : "bg-ink3/50";
        return (
          <div
            key={sess.sessionId}
            role="tab"
            aria-selected={active}
            className={`group flex h-7 max-w-[230px] shrink-0 items-center gap-1.5 rounded-t-md border px-2.5 text-[11.5px] transition-colors ${
              active
                ? "border-line2 border-b-canvas bg-canvas font-medium text-ink"
                : "border-transparent bg-transparent text-ink2 hover:bg-hov hover:text-ink"
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveSession(sess.sessionId)}
              title={`${projectLabel(sess.cwd)} — ${sess.title}`}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} />
              <span className="shrink-0 font-mono text-[10px] text-ink3">
                {projectLabel(sess.cwd)}
              </span>
              <span className="truncate">{sess.title}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(sess.sessionId);
              }}
              aria-label={`Tutup tab ${sess.title}`}
              title="Tutup tab (sesi tetap tersimpan di sidebar)"
              className="grid h-4 w-4 shrink-0 place-items-center rounded text-ink3 opacity-60 transition-opacity hover:bg-elev hover:text-ink group-hover:opacity-100"
            >
              <X size={11} strokeWidth={1.6} />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        onClick={openNewTab}
        title="Buka tab sesi baru (Ctrl+N)"
        aria-label="Tab sesi baru"
        className={`grid h-6 w-6 shrink-0 place-items-center rounded-md transition-colors ${
          activeSessionId === ""
            ? "bg-primary-subtle text-primary"
            : "text-ink3 hover:bg-hov hover:text-ink"
        }`}
      >
        <Plus size={13} strokeWidth={1.6} />
      </button>
    </div>
  );
}
