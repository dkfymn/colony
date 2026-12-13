import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  Moon,
  Pencil,
  Plus,
  Search,
  Sun,
  Trash2,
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
  const deleteSession = useStore((s) => s.deleteSession);
  const renameSession = useStore((s) => s.renameSession);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const setCommandPaletteOpen = useStore((s) => s.setCommandPaletteOpen);
  const routerStatus = useStore((s) => s.routerStatus);

  const [filter, setFilter] = useState<Filter>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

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
    const map = new Map<string, string>();
    for (const s of sessions) {
      const lbl = projectLabel(s.cwd);
      if (!map.has(lbl)) map.set(lbl, s.cwd);
    }
    return [...map.entries()];
  }, [sessions]);

  const commitRename = (sessionId: string) => {
    if (editTitle.trim()) void renameSession(sessionId, editTitle);
    setEditingId(null);
  };

  const FILTERS: Array<{ id: Filter; label: string; count?: number }> = [
    { id: "all", label: "All" },
    { id: "waiting", label: "Waiting", count: waitingCount },
    { id: "running", label: "Running" },
  ];

  const isOnline = routerStatus?.online === true;
  const routerLabel = routerStatus
    ? isOnline
      ? `9Router Online${routerStatus.latencyMs != null ? ` · ${routerStatus.latencyMs}ms` : ""}`
      : "9Router Offline"
    : "9Router · Checking…";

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
          onDoubleClick={() => setCommandPaletteOpen(true)}
          title="Cari sesi (Ctrl+K untuk Command Palette)"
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
        {sessions.length === 0 && (
          <div className="px-3 py-8 text-center text-[12px] text-ink3">
            Belum ada sesi aktif. Pilih proyek dan kirim pesan untuk mulai.
          </div>
        )}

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

        {projects.map(([project, projectCwd]) => {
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
              <div className="group flex items-center gap-1 rounded-md px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, [project]: !c[project] }))}
                  aria-expanded={!isCollapsed}
                  className="flex flex-1 items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3 transition-colors hover:text-ink2"
                >
                  {isCollapsed ? (
                    <ChevronRight size={12} strokeWidth={1.5} />
                  ) : (
                    <ChevronDown size={12} strokeWidth={1.5} />
                  )}
                  <span className="flex-1 truncate">{project}</span>
                  <span className="font-mono normal-case tracking-normal">{rows.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void newSession(projectCwd)}
                  title={`New session di ${project}`}
                  aria-label={`New session di ${project}`}
                  className="grid h-5 w-5 place-items-center rounded text-ink3 opacity-0 transition-opacity hover:bg-hov hover:text-ink group-hover:opacity-100"
                >
                  <Plus size={12} strokeWidth={1.5} />
                </button>
              </div>
              {!isCollapsed && (
                <div className="space-y-0.5">
                  {rows.map((session) => {
                    const active = session.sessionId === activeSessionId;
                    const isEditing = editingId === session.sessionId;
                    if (isEditing) {
                      return (
                        <div key={session.sessionId} className="px-1 py-0.5">
                          <input
                            autoFocus
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onBlur={() => commitRename(session.sessionId)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename(session.sessionId);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            className="h-8 w-full rounded-lg border border-primary bg-well px-2 text-[12px] text-ink outline-none"
                          />
                        </div>
                      );
                    }
                    return (
                      <div
                        key={session.sessionId}
                        className={`group flex h-9 items-center gap-1 rounded-lg px-2 transition-colors ${
                          active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov hover:text-ink"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveSession(session.sessionId)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <StatusIcon session={session} />
                          <span className="flex-1 truncate text-[13px]">{session.title}</span>
                        </button>
                        <span className="shrink-0 font-mono text-[11px] text-ink3 group-hover:hidden">
                          {session.updatedLabel}
                        </span>
                        <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(session.sessionId);
                              setEditTitle(session.title);
                            }}
                            title="Rename sesi"
                            aria-label="Rename sesi"
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-surface hover:text-ink"
                          >
                            <Pencil size={11} strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteSession(session.sessionId)}
                            title="Hapus sesi"
                            aria-label="Hapus sesi"
                            className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-danger-bg hover:text-danger"
                          >
                            <Trash2 size={11} strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Sticky Footer: 9Router Status + Theme Toggle */}
      <div className="flex h-[42px] shrink-0 items-center justify-between border-t border-line px-3">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title={routerStatus?.error ?? routerStatus?.baseUrl ?? "Buka pengaturan 9Router"}
          className="flex min-w-0 items-center gap-2 text-left text-[12px] text-ink2 transition-colors hover:text-ink"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              routerStatus === null ? "bg-warning" : isOnline ? "bg-success" : "bg-danger"
            }`}
          />
          <span className="truncate">{routerLabel}</span>
        </button>
        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          title={theme === "dark" ? "Beralih ke Warm Light Mode" : "Beralih ke Warm Dark Mode"}
          aria-label="Toggle tema"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          {theme === "dark" ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
        </button>
      </div>
    </div>
  );
}
