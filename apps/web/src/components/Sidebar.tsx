import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Moon,
  Pencil,
  Plug,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { projectLabel, type UiSession } from "../lib/transport/types";
import { PanelLeftIcon } from "./PanelToggleIcons";

function SessionStatusDot({ session, active }: { session: UiSession; active: boolean }) {
  switch (session.status) {
    case "running":
      return <Loader2 size={13} strokeWidth={1.7} className="shrink-0 animate-spin text-success" />;
    case "waiting_approval":
      return (
        <span
          className="h-[7px] w-[7px] shrink-0 rounded-full bg-warning"
          aria-label="Waiting for approval"
        />
      );
    case "error":
      return <XCircle size={13} strokeWidth={1.7} className="shrink-0 text-danger" />;
    default:
      return active ? (
        <span
          className="h-[7px] w-[7px] shrink-0 rounded-full bg-success"
          aria-label="Active session"
        />
      ) : null;
  }
}

export function Sidebar() {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const sessions = useStore((s) => s.sessions);
  const workspaces = useStore((s) => s.workspaces);
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const setNewSessionOptions = useStore((s) => s.setNewSessionOptions);
  const openFolderDialog = useStore((s) => s.openFolderDialog);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const setActiveSession = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const deleteSession = useStore((s) => s.deleteSession);
  const renameSession = useStore((s) => s.renameSession);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const openSettingsRail = useStore((s) => s.openSettingsRail);
  const setSwarmBoardOpen = useStore((s) => s.setSwarmBoardOpen);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [searchOpen, setSearchOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const activeCwd = newSessionOptions.cwd;

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        projectLabel(s.cwd).toLowerCase().includes(q),
    );
  }, [sessions, query]);

  const commitRename = (sessionId: string) => {
    if (editTitle.trim()) void renameSession(sessionId, editTitle);
    setEditingId(null);
  };

  const navItemClass =
    "flex h-10 w-full items-center gap-3 rounded-lg bg-transparent px-3 text-left text-[15px] transition-colors hover:bg-hov";

  return (
    <div className="flex h-full w-full flex-col bg-side">
      {/* Top header integrated cleanly inside left sidebar (no full-width top bar) */}
      <div className="flex h-[52px] shrink-0 items-center gap-[7px] px-3 pb-1.5 pt-2.5">
        <button
          type="button"
          onClick={toggleSidebar}
          title={t.topbar.toggleSidebar}
          aria-label={t.topbar.toggleSidebar}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <PanelLeftIcon size={19} filled />
        </button>

        <span className="truncate font-display text-[24px] font-normal leading-[28px] tracking-[-0.01em] text-ink">
          Colony
        </span>
      </div>

      {/* Primary Navigation Stack (New session -> Search -> Projects -> Skills -> MCP) */}
      <nav aria-label="Sidebar navigation" className="shrink-0 space-y-0.5 px-2.5 pb-2.5 pt-1">
        {/* 1. New session — white text, no bg color, no border */}
        <button
          type="button"
          onClick={() => {
            setSwarmBoardOpen(false);
            void newSession();
          }}
          title={`${t.sidebar.newSession} (Ctrl+N)`}
          className={`${navItemClass} font-medium text-ink`}
        >
          <Plus size={18} strokeWidth={1.7} className="shrink-0 text-ink" />
          <span className="truncate">{t.sidebar.newSession}</span>
        </button>

        {/* 2. Search */}
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          aria-expanded={searchOpen}
          title={`${t.sidebar.search} (Ctrl+K)`}
          className={`${navItemClass} ${searchOpen ? "bg-elev text-ink" : "text-ink2 hover:text-ink"}`}
        >
          <Search size={18} strokeWidth={1.6} className="shrink-0 text-ink3" />
          <span className="truncate">{t.sidebar.search}</span>
        </button>

        {searchOpen && (
          <div className="px-1 pb-1.5 pt-0.5">
            <div className="relative">
              <Search size={15} strokeWidth={1.6} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink3" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.sidebar.searchPlaceholder}
                aria-label={t.sidebar.searchPlaceholder}
                className="h-9 w-full rounded-lg border border-line bg-well pl-9 pr-8 text-[14px] text-ink outline-none placeholder:text-ink3 focus:border-line2"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-ink3 hover:text-ink"
                >
                  <X size={14} strokeWidth={1.6} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* 3. Projects */}
        <div>
          <button
            type="button"
            onClick={() => setProjectsOpen((v) => !v)}
            aria-expanded={projectsOpen}
            className={`${navItemClass} ${projectsOpen ? "bg-elev text-ink" : "text-ink2 hover:text-ink"}`}
          >
            <Folder size={18} strokeWidth={1.6} className="shrink-0 text-ink3" />
            <span className="flex-1 truncate">{t.sidebar.projects}</span>
            {projectsOpen ? (
              <ChevronDown size={16} strokeWidth={1.6} className="shrink-0 text-ink3" />
            ) : (
              <ChevronRight size={16} strokeWidth={1.6} className="shrink-0 text-ink3" />
            )}
          </button>

          {projectsOpen && (
            <div className="mt-0.5 space-y-0.5 pb-1 pl-[18px] pr-1">
              {workspaces.length === 0 ? (
                <p className="px-2.5 py-1.5 text-[13.5px] text-ink3">{t.sidebar.noProjects}</p>
              ) : (
                <div className="max-h-[200px] space-y-0.5 overflow-y-auto">
                  {workspaces.map((ws) => {
                    const selected = activeCwd === ws.path;
                    return (
                      <button
                        key={ws.path}
                        type="button"
                        onClick={() => {
                          setSwarmBoardOpen(false);
                          setNewSessionOptions({ cwd: ws.path });
                        }}
                        title={ws.path}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] leading-[18px] transition-colors ${
                          selected
                            ? "bg-elev font-medium text-ink"
                            : "text-ink2 hover:bg-hov hover:text-ink"
                        }`}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          {selected ? (
                            <FolderOpen size={15} strokeWidth={1.6} className="shrink-0 text-ink" />
                          ) : (
                            <Folder size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
                          )}
                          <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                        </span>
                        {ws.branch && (
                          <span
                            className={`max-w-[68px] shrink-0 truncate font-mono text-[11px] leading-[15px] ${
                              selected ? "text-ink3" : "text-disabled"
                            }`}
                          >
                            {ws.branch}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => void openFolderDialog()}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] leading-[18px] text-ink3 transition-colors hover:bg-hov hover:text-ink"
              >
                <FolderPlus size={15} strokeWidth={1.6} className="shrink-0" />
                <span className="truncate">{t.sidebar.openFolder}</span>
              </button>
            </div>
          )}
        </div>

        {/* 4. Skills */}
        <button
          type="button"
          onClick={() => openSettingsRail("skills")}
          className={`${navItemClass} text-ink2 hover:text-ink`}
        >
          <Sparkles size={18} strokeWidth={1.6} className="shrink-0 text-ink3" />
          <span className="truncate">{t.sidebar.skills}</span>
        </button>

        {/* 5. MCP */}
        <button
          type="button"
          onClick={() => openSettingsRail("mcp")}
          className={`${navItemClass} text-ink2 hover:text-ink`}
        >
          <Plug size={18} strokeWidth={1.6} className="shrink-0 text-ink3" />
          <span className="truncate">{t.sidebar.mcp}</span>
        </button>
      </nav>

      <div className="mx-3.5 border-t border-line" />

      {/* Recent sessions list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2.5">
        {filteredSessions.length === 0 ? (
          <p className="px-2.5 py-2 text-[14px] text-ink3">{t.sidebar.emptyTitle}</p>
        ) : (
          <section aria-label={t.sidebar.recent}>
            <div className="px-2 pb-1.5 text-[11.5px] font-medium leading-[16px] text-disabled">
              {t.sidebar.recent}
            </div>
            <div className="space-y-1">
              {filteredSessions.map((session) => {
                const active = session.sessionId === activeSessionId;
                const isEditing = editingId === session.sessionId;
                const metaLabel = `${projectLabel(session.cwd)} · ${session.updatedLabel}`;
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
                        className="h-9 w-full rounded-lg border border-line2 bg-well px-2.5 text-[13.5px] text-ink outline-none"
                      />
                    </div>
                  );
                }
                return (
                  <div
                    key={session.sessionId}
                    className={`group relative rounded-[9px] px-2.5 py-[9px] transition-colors ${
                      active
                        ? "bg-elev text-ink"
                        : "text-ink2 hover:bg-hov hover:text-ink"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSwarmBoardOpen(false);
                        setActiveSession(session.sessionId);
                      }}
                      title={`${session.title} — ${projectLabel(session.cwd)}`}
                      className="flex w-full min-w-0 flex-col gap-[3px] text-left"
                    >
                      <span className="flex w-full min-w-0 items-center justify-between gap-2">
                        <span
                          className={`min-w-0 flex-1 truncate text-[13.5px] leading-[18px] ${
                            active ? "font-medium text-ink" : "font-normal text-ink2 group-hover:text-ink"
                          }`}
                        >
                          {session.title}
                        </span>
                        <span className="shrink-0 group-hover:opacity-0">
                          <SessionStatusDot session={session} active={active} />
                        </span>
                      </span>
                      <span
                        className={`truncate text-[11.5px] leading-[15px] ${
                          active ? "text-ink3" : "text-disabled"
                        }`}
                      >
                        {metaLabel}
                      </span>
                    </button>
                    <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(session.sessionId);
                          setEditTitle(session.title);
                        }}
                        title={t.sidebar.rename}
                        aria-label={t.sidebar.rename}
                        className="grid h-6 w-6 place-items-center rounded-md bg-side/80 text-ink3 hover:bg-surface hover:text-ink"
                      >
                        <Pencil size={12} strokeWidth={1.6} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSession(session.sessionId)}
                        title={t.sidebar.delete}
                        aria-label={t.sidebar.delete}
                        className="grid h-6 w-6 place-items-center rounded-md bg-side/80 text-ink3 hover:bg-danger-bg hover:text-danger"
                      >
                        <Trash2 size={12} strokeWidth={1.6} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Sticky Footer: Theme Toggle + Settings */}
      <div className="flex h-12 shrink-0 items-center justify-between border-t border-line px-3">
        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          title={theme === "dark" ? t.sidebar.themeLight : t.sidebar.themeDark}
          className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-[14px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          {theme === "dark" ? <Sun size={17} strokeWidth={1.6} /> : <Moon size={17} strokeWidth={1.6} />}
          <span>{theme === "dark" ? t.sidebar.themeLight : t.sidebar.themeDark}</span>
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title={t.sidebar.settings}
          aria-label={t.sidebar.settings}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <Settings size={17} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
