import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  Moon,
  Plus,
  Search,
  Sun,
  X,
  XCircle,
} from "lucide-react";
import { useStore } from "../store/useStore";
import { projectLabel, type UiSession } from "../lib/transport/types";

type Filter = "all" | "waiting" | "running";

function StatusIcon({ session }: { session: UiSession }) {
  switch (session.status) {
    case "running":
      return <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin text-primary" />;
    case "waiting_approval":
      return <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-primary" aria-label="Menunggu" />;
    case "error":
      return <XCircle size={14} strokeWidth={1.5} className="shrink-0 text-danger" />;
    default:
      return <Circle size={10} strokeWidth={1.5} className="shrink-0 text-ink3" />;
  }
}

function matchesFilter(session: UiSession, filter: Filter): boolean {
  if (filter === "waiting") return session.status === "waiting_approval";
  if (filter === "running") return session.status === "running";
  return true;
}

export function Sidebar() {
  const sessions = useStore((s) => s.sessions);
  const timelines = useStore((s) => s.timelines);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const setActiveSession = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const routerStatus = useStore((s) => s.routerStatus);

  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  const waitingCount = sessions.filter((s) => s.status === "waiting_approval").length;

  const waitingSessions = useMemo(
    () =>
      sessions.filter(
        (s) =>
          s.status === "waiting_approval" &&
          matchesFilter(s, filter) &&
          s.title.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [sessions, filter, query],
  );

  const filterLabel = (session: UiSession): string => {
    const pending = (timelines[session.sessionId] ?? []).find(
      (i) => i.kind === "permission" && i.status === "pending",
    );
    return pending && pending.kind === "permission"
      ? `${projectLabel(session.cwd)} · ${pending.request.toolName} permission`
      : `${projectLabel(session.cwd)} · menunggu izin`;
  };

  const projects = useMemo(() => {
    const seen: string[] = [];
    for (const s of sessions) {
      if (!seen.includes(projectLabel(s.cwd))) seen.push(projectLabel(s.cwd));
    }
    return seen;
  }, [sessions]);

  const FILTERS: Array<{ id: Filter; label: string; count?: number }> = [
    { id: "all", label: "All" },
    { id: "waiting", label: "Waiting", count: waitingCount },
    { id: "running", label: "Running" },
  ];

  return (
    <div className="flex h-full w-[260px] shrink-0 flex-col bg-side">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={() => void newSession()}
          title="New Session (Ctrl+N)"
          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-line2 bg-elev text-[13px] font-medium text-ink transition-colors hover:border-primary-border hover:text-primary"
        >
          <Plus size={15} strokeWidth={1.5} />
          New Session
        </button>
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          title="Cari sesi"
          aria-label="Cari sesi"
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border transition-colors ${
            searchOpen
              ? "border-primary-border bg-primary-subtle text-primary"
              : "border-line2 bg-elev text-ink2 hover:text-ink"
          }`}
        >
          <Search size={15} strokeWidth={1.5} />
        </button>
      </div>

      {searchOpen && (
        <div className="px-3 pb-2">
          <div className="relative">
            <Search size={13} strokeWidth={1.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink3" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter judul sesi…"
              className="h-8 w-full rounded-lg border border-line bg-well pl-8 pr-7 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Bersihkan pencarian"
                className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-ink3 hover:text-ink"
              >
                <X size={12} strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 px-3 pb-2 pt-1">
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={active}
              className={`inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                active
                  ? f.id === "waiting"
                    ? "border-primary-border bg-primary-subtle text-primary"
                    : "border-line2 bg-elev text-ink"
                  : "border-line text-ink3 hover:text-ink2"
              }`}
            >
              {f.label}
              {typeof f.count === "number" && f.count > 0 && (
                <span className="font-mono text-[10px]">{f.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable groups */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {waitingSessions.length > 0 && (
          <section className="mb-3" aria-label="Waiting on you">
            <h3 className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-primary">
              Waiting on you ({waitingSessions.length})
            </h3>
            <div className="space-y-1.5">
              {waitingSessions.map((session) => {
                const active = session.sessionId === activeSessionId;
                return (
                  <button
                    key={session.sessionId}
                    type="button"
                    onClick={() => setActiveSession(session.sessionId)}
                    className={`w-full rounded-[10px] border border-primary-border bg-primary-subtle px-2.5 py-2 text-left transition-colors ${
                      active ? "ring-1 ring-primary-border" : "hover:brightness-110"
                    }`}
                    style={{ borderLeft: "3px solid var(--primary)" }}
                  >
                    <span className="flex items-center gap-2">
                      <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-primary" />
                      <span className="flex-1 truncate text-[13px] font-medium text-ink">{session.title}</span>
                    </span>
                    <span className="mt-0.5 block pl-[15px] text-[11px] text-ink2">{filterLabel(session)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {projects.map((project) => {
          const rows = sessions.filter(
            (s) =>
              projectLabel(s.cwd) === project &&
              s.status !== "waiting_approval" &&
              matchesFilter(s, filter) &&
              s.title.toLowerCase().includes(query.trim().toLowerCase()),
          );
          if (rows.length === 0) return null;
          const isCollapsed = collapsed[project] ?? false;
          return (
            <section key={project} className="mb-2" aria-label={project}>
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [project]: !c[project] }))}
                aria-expanded={!isCollapsed}
                className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3 transition-colors hover:text-ink2"
              >
                {isCollapsed ? (
                  <ChevronRight size={12} strokeWidth={1.5} />
                ) : (
                  <ChevronDown size={12} strokeWidth={1.5} />
                )}
                <span className="flex-1">{project}</span>
                <span className="font-mono normal-case tracking-normal">{rows.length}</span>
              </button>
              {!isCollapsed && (
                <div className="space-y-0.5">
                  {rows.map((session) => {
                    const active = session.sessionId === activeSessionId;
                    return (
                      <button
                        key={session.sessionId}
                        type="button"
                        onClick={() => setActiveSession(session.sessionId)}
                        className={`flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left transition-colors ${
                          active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov hover:text-ink"
                        }`}
                      >
                        <StatusIcon session={session} />
                        <span className="flex-1 truncate text-[13px]">{session.title}</span>
                        <span className="shrink-0 font-mono text-[11px] text-ink3">{session.updatedLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}

        {waitingSessions.length === 0 &&
          sessions.every(
            (s) => !matchesFilter(s, filter) || !s.title.toLowerCase().includes(query.trim().toLowerCase()),
          ) && (
            <p className="px-2 pt-6 text-center text-[12px] text-ink3">Tidak ada sesi untuk filter ini.</p>
          )}
      </div>

      {/* Footer */}
      <div className="flex h-[42px] shrink-0 items-center justify-between border-t border-line px-3">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title={
            routerStatus?.baseUrl
              ? `Buka pengaturan 9Router — ${routerStatus.baseUrl}`
              : "Buka pengaturan 9Router"
          }
          className="flex items-center gap-2 text-[12px] text-ink2 transition-colors hover:text-ink"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${routerStatus?.online ? "bg-success" : "bg-danger"}`}
            aria-hidden="true"
          />
          <span className="truncate font-mono text-[11px]">
            {routerStatus?.online
              ? `9Router online${routerStatus.latencyMs !== null && routerStatus.latencyMs !== undefined ? ` · ${routerStatus.latencyMs}ms` : ""}`
              : "9Router offline"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          title={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
          aria-label="Toggle tema"
          className="grid h-7 w-7 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          {theme === "dark" ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
        </button>
      </div>
    </div>
  );
}
