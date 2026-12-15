import { useMemo, useState } from "react";
import {
  Check,
  ChevronRight,
  EllipsisVertical,
  Folder,
  FolderPlus,
  Loader2,
  Mail,
  MailOpen,
  Pencil,
  Pin,
  Plug,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useStore } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { projectLabel, type UiSession } from "../lib/transport/types";
import { PanelLeftToggleButton } from "./PanelToggleIcons";

export function SessionStatusDot({ session, active }: { session: UiSession; active: boolean }) {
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

export function Sidebar({
  hideHeader = false,
}: {
  /** Desktop App memasang satu header Colony stationary di luar panel (meniru toggle kanan), jadi header internal disembunyikan dan diganti spacer seukuran header agar konten tidak bergeser. Mobile drawer tetap memakai header internal. */
  hideHeader?: boolean;
} = {}) {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const sessions = useStore((s) => s.sessions);
  const workspaces = useStore((s) => s.workspaces);
  const pinnedSessionIds = useStore((s) => s.pinnedSessionIds);
  const unreadSessionIds = useStore((s) => s.unreadSessionIds);
  const toggleSessionPinned = useStore((s) => s.toggleSessionPinned);
  const toggleSessionUnread = useStore((s) => s.toggleSessionUnread);
  const moveSessionToProject = useStore((s) => s.moveSessionToProject);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const setActiveSession = useStore((s) => s.setActiveSession);
  const newSession = useStore((s) => s.newSession);
  const deleteSession = useStore((s) => s.deleteSession);
  const renameSession = useStore((s) => s.renameSession);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const toolPage = useStore((s) => s.toolPage);
  const openToolPage = useStore((s) => s.openToolPage);
  const projectsPageOpen = useStore((s) => s.projectsPageOpen);
  const openProjectsPage = useStore((s) => s.openProjectsPage);
  const userProfile = useStore((s) => s.userProfile);
  const setSwarmBoardOpen = useStore((s) => s.setSwarmBoardOpen);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [menuSessionId, setMenuSessionId] = useState<string | null>(null);
  const [projectSubmenuOpen, setProjectSubmenuOpen] = useState(false);

  const closeSessionMenu = () => {
    setMenuSessionId(null);
    setProjectSubmenuOpen(false);
  };

  const username = userProfile?.username ?? "user";

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = !q
      ? sessions
      : sessions.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            projectLabel(s.cwd).toLowerCase().includes(q),
        );
    // Sesi yang disematkan selalu di atas daftar.
    return [...matched].sort((a, b) => {
      const rank = (id: string) => (pinnedSessionIds.includes(id) ? 0 : 1);
      return rank(a.sessionId) - rank(b.sessionId);
    });
  }, [sessions, query, pinnedSessionIds]);

  const commitRename = (sessionId: string) => {
    if (editTitle.trim()) void renameSession(sessionId, editTitle);
    setEditingId(null);
  };

  const navItemClass =
    "flex h-10 w-full items-center gap-3 rounded-lg bg-transparent pl-2 pr-3 text-left text-[15px] transition-colors hover:bg-hov";
  // Kotak ikon seragam 20px: pusat semua ikon nav identik (28px dari tepi kiri
  // panel = pusat ikon toggle header), walau lebar visual glyph berbeda-beda.
  const navIconClass = "grid h-5 w-5 shrink-0 place-items-center";

  return (
    <div className="flex h-full w-full flex-col bg-side">
      {/* Top header integrated cleanly inside left sidebar (no full-width top bar).
          Desktop: App menggambar header stationary yang sama di luar panel
          (hideHeader) agar ikon + teks Colony tidak ikut animasi glide panel. */}
      {hideHeader ? (
        <div className="h-[56px] shrink-0" aria-hidden="true" />
      ) : (
        <div className="flex shrink-0 items-center gap-[7px] px-3 pb-[14px] pt-2.5">
          <PanelLeftToggleButton filled onClick={toggleSidebar} title={t.topbar.toggleSidebar} />

          <span className="translate-y-[3px] truncate font-display text-[24px] font-normal leading-[28px] tracking-[-0.01em] text-ink">
            Colony
          </span>
        </div>
      )}

      {/* Primary Navigation Stack (New session -> Search -> Projects -> Skills -> MCP) */}
      <nav aria-label="Sidebar navigation" className="shrink-0 space-y-0.5 px-2.5 pb-2.5">
        {/* 1. New session — white text, no bg color, no border */}
        <button
          type="button"
          onClick={() => {
            setSwarmBoardOpen(false);
            openToolPage(null);
            void newSession();
          }}
          title={`${t.sidebar.newSession} (Ctrl+N)`}
          className={`${navItemClass} font-medium text-ink`}
        >
          <span data-nav-icon="true" className={navIconClass}>
            <Plus size={18} strokeWidth={1.7} className="text-ink" />
          </span>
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
          <span data-nav-icon="true" className={navIconClass}>
            <Search size={18} strokeWidth={1.6} className="text-ink3" />
          </span>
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

        {/* 3. Projects — item nav berikon Folder seperti Skills/MCP; membuka halaman daftar proyek */}
        <button
          type="button"
          onClick={() => openProjectsPage()}
          aria-pressed={projectsPageOpen}
          className={`${navItemClass} ${projectsPageOpen ? "bg-elev text-ink" : "text-ink2 hover:text-ink"}`}
        >
          <span data-nav-icon="true" className={navIconClass}>
            <Folder size={18} strokeWidth={1.6} className="text-ink3" />
          </span>
          <span className="truncate">{t.sidebar.projects}</span>
        </button>

        {/* 4. Skills — halaman penuh di canvas utama, bukan Pengaturan */}
        <button
          type="button"
          onClick={() => openToolPage(toolPage === "skills" ? null : "skills")}
          aria-pressed={toolPage === "skills"}
          className={`${navItemClass} ${toolPage === "skills" ? "bg-elev text-ink" : "text-ink2 hover:text-ink"}`}
        >
          <span data-nav-icon="true" className={navIconClass}>
            <Sparkles size={18} strokeWidth={1.6} className="text-ink3" />
          </span>
          <span className="truncate">{t.sidebar.skills}</span>
        </button>

        {/* 5. MCP — halaman penuh di canvas utama, bukan Pengaturan */}
        <button
          type="button"
          onClick={() => openToolPage(toolPage === "mcp" ? null : "mcp")}
          aria-pressed={toolPage === "mcp"}
          className={`${navItemClass} ${toolPage === "mcp" ? "bg-elev text-ink" : "text-ink2 hover:text-ink"}`}
        >
          <span data-nav-icon="true" className={navIconClass}>
            <Plug size={18} strokeWidth={1.6} className="text-ink3" />
          </span>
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
            <div className="space-y-0.5">
              {filteredSessions.map((session) => {
                const active = session.sessionId === activeSessionId;
                const isEditing = editingId === session.sessionId;
                if (isEditing) {
                  return (
                    <div key={session.sessionId} className="px-1 py-1">
                      <input
                        autoFocus
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => commitRename(session.sessionId)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(session.sessionId);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="h-[44px] w-full rounded-[9px] border border-line2 bg-well px-2.5 text-[13.5px] text-ink outline-none"
                      />
                    </div>
                  );
                }
                return (
                  <div
                    key={session.sessionId}
                    data-session-row="true"
                    className={`group relative flex min-h-[46px] items-center gap-1 rounded-[10px] px-2.5 py-[6px] transition-colors ${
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
                      className="flex min-w-0 flex-1 items-center text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span
                            data-session-title="true"
                            className={`min-w-0 flex-1 truncate text-[13.5px] leading-[18px] ${
                              active ? "font-medium text-ink" : "font-normal text-ink2 group-hover:text-ink"
                            }`}
                          >
                            {session.title}
                          </span>
                          {unreadSessionIds.includes(session.sessionId) ? (
                            <span
                              data-unread-dot="true"
                              aria-hidden="true"
                              className="h-[7px] w-[7px] shrink-0 rounded-full bg-primary"
                            />
                          ) : null}
                          <span className="shrink-0">
                            <SessionStatusDot session={session} active={active} />
                          </span>
                        </span>
                        <span
                          data-session-project="true"
                          className={`mt-0.5 block truncate font-mono text-[11px] leading-[15px] ${
                            active ? "text-ink3" : "text-disabled"
                          }`}
                        >
                          {projectLabel(session.cwd)}
                        </span>
                      </span>
                    </button>
                    <div
                      className={`relative shrink-0 transition-opacity ${
                        active || menuSessionId === session.sessionId
                          ? "opacity-100"
                          : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                      }`}
                    >
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={menuSessionId === session.sessionId}
                        aria-label={t.sidebar.sessionActions}
                        title={t.sidebar.sessionActions}
                        onClick={() => {
                          if (menuSessionId === session.sessionId) {
                            closeSessionMenu();
                          } else {
                            setMenuSessionId(session.sessionId);
                            setProjectSubmenuOpen(false);
                          }
                        }}
                        className="grid h-8 w-6 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
                      >
                        <EllipsisVertical size={15} strokeWidth={1.8} />
                      </button>
                      {menuSessionId === session.sessionId ? (
                        <>
                          <button
                            type="button"
                            aria-hidden="true"
                            tabIndex={-1}
                            onClick={closeSessionMenu}
                            className="fixed inset-0 z-20 cursor-default"
                          />
                          <div
                            role="menu"
                            aria-label={t.sidebar.sessionActions}
                            className="absolute right-0 top-[calc(100%+4px)] z-30 w-52 rounded-xl border border-line2 bg-surface p-1 shadow-lg"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                toggleSessionUnread(session.sessionId);
                                closeSessionMenu();
                              }}
                              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                            >
                              {unreadSessionIds.includes(session.sessionId) ? (
                                <MailOpen size={14} strokeWidth={1.6} className="shrink-0 text-ink3" />
                              ) : (
                                <Mail size={14} strokeWidth={1.6} className="shrink-0 text-ink3" />
                              )}
                              <span>
                                {unreadSessionIds.includes(session.sessionId)
                                  ? t.sidebar.markRead
                                  : t.sidebar.markUnread}
                              </span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                toggleSessionPinned(session.sessionId);
                                closeSessionMenu();
                              }}
                              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                            >
                              <Pin size={14} strokeWidth={1.6} className="shrink-0 text-ink3" />
                              <span>
                                {pinnedSessionIds.includes(session.sessionId)
                                  ? t.sidebar.unpin
                                  : t.sidebar.pin}
                              </span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeSessionMenu();
                                setEditingId(session.sessionId);
                                setEditTitle(session.title);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                            >
                              <Pencil size={14} strokeWidth={1.6} className="shrink-0 text-ink3" />
                              <span>{t.sidebar.rename}</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              aria-expanded={projectSubmenuOpen}
                              onClick={() => setProjectSubmenuOpen((v) => !v)}
                              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13px] leading-[18px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                            >
                              <FolderPlus size={14} strokeWidth={1.6} className="shrink-0 text-ink3" />
                              <span className="min-w-0 flex-1 truncate">{t.sidebar.addToProject}</span>
                              <ChevronRight
                                size={14}
                                strokeWidth={1.6}
                                className={`shrink-0 text-ink3 transition-transform ${projectSubmenuOpen ? "rotate-90" : ""}`}
                              />
                            </button>
                            {projectSubmenuOpen ? (
                              <div className="pb-0.5 pl-6 pt-0.5">
                                {workspaces.map((ws) => (
                                  <button
                                    key={ws.path}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      moveSessionToProject(session.sessionId, ws.path);
                                      closeSessionMenu();
                                    }}
                                    title={ws.path}
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-[6px] text-left text-[12.5px] leading-[17px] text-ink2 transition-colors hover:bg-hov hover:text-ink"
                                  >
                                    <span className="min-w-0 flex-1 truncate">
                                      <span className="font-medium text-ink">{ws.name}</span>{" "}
                                      <span className="text-ink3">{ws.path}</span>
                                    </span>
                                    {session.cwd === ws.path ? (
                                      <Check size={13} strokeWidth={1.7} className="shrink-0 text-ink3" />
                                    ) : null}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                            <div className="mx-2 my-1 border-t border-line" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeSessionMenu();
                                void deleteSession(session.sessionId);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-left text-[13px] leading-[18px] text-danger transition-colors hover:bg-danger-bg"
                            >
                              <Trash2 size={14} strokeWidth={1.6} className="shrink-0" />
                              <span>{t.sidebar.delete}</span>
                            </button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Sticky Footer: chip user (avatar inisial + username) + Settings */}
      <div className="flex h-12 shrink-0 items-center justify-between border-t border-line px-3">
        <div className="flex min-w-0 items-center gap-2.5" data-user-chip="true">
          <span
            aria-hidden="true"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-elev text-[13px] font-medium text-ink"
          >
            {username.charAt(0).toUpperCase() || "U"}
          </span>
          <span className="truncate text-[14px] text-ink2">{username}</span>
        </div>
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
