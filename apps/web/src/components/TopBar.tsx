import { useState } from "react";
import {
  FileCode2,
  FolderGit2,
  GitBranch,
  History,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeft,
  ScrollText,
  Settings,
  Terminal,
  Eye,
  Folder,
} from "lucide-react";
import { useStore, type InspectorTab } from "../store/useStore";
import { getLocaleStrings } from "../lib/i18n";
import { projectLabel } from "../lib/transport/types";
import { Starburst } from "./Starburst";

export function TopBar() {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const inspectorTab = useStore((s) => s.inspectorTab);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const sideChatOpen = useStore((s) => s.sideChatOpen);
  const setSideChatOpen = useStore((s) => s.setSideChatOpen);
  const learnPendingCount = useStore(
    (s) => (s.autoLearnState?.pending.length ?? 0) + (s.autoLearnState?.skillPatches.length ?? 0),
  );
  const activeSession = useStore((s) =>
    s.sessions.find((x) => x.sessionId === s.activeSessionId),
  );
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const gitStatus = useStore((s) => s.gitStatus);
  const locale = useStore((s) => s.locale);
  const t = getLocaleStrings(locale);

  const [moreOpen, setMoreOpen] = useState(false);

  const activeCwd = activeSession?.cwd || newSessionOptions.cwd || "";
  const workspaceName = activeCwd ? projectLabel(activeCwd) : "";
  const branch = gitStatus?.isGit ? gitStatus.branch : activeSession?.gitBranch;
  const changedCount = gitStatus?.isGit ? gitStatus.files.length : 0;
  const changedBadge = changedCount > 99 ? "99+" : String(changedCount);
  const showWorktree = Boolean(newSessionOptions.worktree && !activeSession);

  const PANEL_SEGMENTS: Array<{ id: InspectorTab; label: string; icon: typeof FileCode2 }> = [
    { id: "diff", label: t.topbar.diff, icon: FileCode2 },
    { id: "files", label: t.topbar.files, icon: Folder },
    { id: "terminal", label: t.topbar.terminal, icon: Terminal },
    { id: "preview", label: t.topbar.preview, icon: Eye },
  ];

  const handleTabClick = (tab: InspectorTab) => {
    if (inspectorOpen && inspectorTab === tab) {
      setInspectorOpen(false);
    } else {
      setInspectorTab(tab);
    }
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-side px-3">
      {/* Kiri: sidebar toggle + Claude Code + workspace + branch */}
      <button
        type="button"
        onClick={toggleSidebar}
        title={t.topbar.toggleSidebar}
        aria-label={t.topbar.toggleSidebar}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
      >
        <PanelLeft size={16} strokeWidth={1.5} />
      </button>

      <span className="flex shrink-0 items-center gap-2">
        <Starburst size={18} className="text-primary" />
        <span className="text-[13px] font-semibold text-ink">Claude Code</span>
      </span>

      {workspaceName && (
        <span
          className="hidden items-center gap-1.5 sm:flex"
          aria-label={`Workspace ${workspaceName}`}
          title={activeCwd}
        >
          <span className="text-ink3">/</span>
          <span className="max-w-[160px] truncate text-[13px] text-ink2">{workspaceName}</span>
          {branch && (
            <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink2">
              <GitBranch size={11} strokeWidth={1.5} className="text-ink3" />
              <span className="max-w-[90px] truncate">{branch}</span>
            </span>
          )}
          {showWorktree && (
            <span className="hidden items-center gap-1 rounded-md bg-primary-subtle px-1.5 py-0.5 font-mono text-[11px] text-primary lg:inline-flex">
              <FolderGit2 size={11} strokeWidth={1.5} />
              Worktree
            </span>
          )}
        </span>
      )}

      {/* Tengah kosong agar tenang */}
      <div className="flex-1" />

      {/* Kanan: segmented panel [Diff | Files | Terminal | Preview] + SideChat + Logs + ... + Settings */}
      <div
        className="flex shrink-0 items-center rounded-lg border border-line bg-well p-0.5"
        role="tablist"
        aria-label="Side panel"
      >
        {PANEL_SEGMENTS.map((tab) => {
          const active = inspectorOpen && inspectorTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleTabClick(tab.id)}
              className={`relative inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${
                active ? "bg-elev font-medium text-ink" : "text-ink2 hover:text-ink"
              }`}
            >
              <Icon size={13} strokeWidth={1.5} className={active ? "text-primary" : "text-ink3"} />
              <span className="hidden sm:inline">{tab.label}</span>
              {tab.id === "diff" && changedCount > 0 && (
                <span className="rounded-full bg-surface px-1.5 font-mono text-[10px] leading-4 text-ink2 tabular-nums">
                  {changedBadge}
                </span>
              )}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full bg-primary"
                />
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => handleTabClick("logs")}
        title={t.topbar.logs}
        aria-label={t.topbar.logs}
        aria-pressed={inspectorOpen && inspectorTab === "logs"}
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors ${
          inspectorOpen && inspectorTab === "logs"
            ? "bg-elev text-primary"
            : "text-ink2 hover:bg-hov hover:text-ink"
        }`}
      >
        <ScrollText size={15} strokeWidth={1.5} />
      </button>

      {/* Side chat tetap di kanan */}
      <button
        type="button"
        onClick={() => setSideChatOpen(!sideChatOpen)}
        title={t.topbar.sideChat}
        aria-pressed={sideChatOpen}
        aria-label={t.topbar.sideChat}
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors ${
          sideChatOpen ? "bg-elev text-primary" : "text-ink2 hover:bg-hov hover:text-ink"
        }`}
      >
        <MessageSquarePlus size={15} strokeWidth={1.5} />
      </button>

      {/* Overflow "..." untuk Undo/Checkpoints & Logs */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          title={t.topbar.moreActions}
          aria-label={t.topbar.moreActions}
          aria-expanded={moreOpen}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <MoreHorizontal size={15} strokeWidth={1.5} />
        </button>

        {moreOpen && (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setMoreOpen(false)}
              className="fixed inset-0 z-20 cursor-default"
            />
            <div
              role="menu"
              className="absolute right-0 top-full z-30 mt-1.5 w-[200px] rounded-xl border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setInspectorTab("checkpoints");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-ink2 hover:bg-hov hover:text-ink"
              >
                <History size={14} strokeWidth={1.5} className="text-ink3" />
                <span>{t.topbar.checkpoints}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setInspectorTab("logs");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-ink2 hover:bg-hov hover:text-ink"
              >
                <ScrollText size={14} strokeWidth={1.5} className="text-ink3" />
                <span>{t.topbar.logs}</span>
              </button>
            </div>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        title={t.topbar.settings}
        aria-label="Settings"
        className="relative grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink2 transition-colors hover:bg-hov hover:text-ink"
      >
        <Settings size={15} strokeWidth={1.5} />
        {learnPendingCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary"
          />
        )}
      </button>
    </header>
  );
}
