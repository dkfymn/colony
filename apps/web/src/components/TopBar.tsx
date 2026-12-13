import {
  ChevronDown,
  FolderGit2,
  GitBranch,
  Layers,
  MessageSquarePlus,
  PanelLeft,
  Settings,
} from "lucide-react";
import { useStore, type InspectorTab } from "../store/useStore";
import { projectLabel } from "../lib/transport/types";
import { Starburst } from "./Starburst";

const DENSITY_LABEL: Record<string, string> = {
  summary: "Summary",
  normal: "Normal",
  verbose: "Verbose",
};

const INSPECTOR_TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: "diff", label: "Diff" },
  { id: "files", label: "Files" },
  { id: "terminal", label: "Terminal" },
  { id: "preview", label: "Preview" },
  { id: "checkpoints", label: "Undo" },
  { id: "logs", label: "Logs" },
];

export function TopBar() {
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const density = useStore((s) => s.density);
  const cycleDensity = useStore((s) => s.cycleDensity);
  const inspectorTab = useStore((s) => s.inspectorTab);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const setInspectorTab = useStore((s) => s.setInspectorTab);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const sideChatOpen = useStore((s) => s.sideChatOpen);
  const setSideChatOpen = useStore((s) => s.setSideChatOpen);
  const swarmBoardOpen = useStore((s) => s.swarmBoardOpen);
  const setSwarmBoardOpen = useStore((s) => s.setSwarmBoardOpen);
  const activeSwarmRunning = useStore((s) =>
    s.swarms.some((sw) => sw.status === "running" || sw.status === "integrating"),
  );
  const learnPendingCount = useStore(
    (s) => (s.autoLearnState?.pending.length ?? 0) + (s.autoLearnState?.skillPatches.length ?? 0),
  );
  const activeSession = useStore((s) =>
    s.sessions.find((x) => x.sessionId === s.activeSessionId),
  );
  const newSessionOptions = useStore((s) => s.newSessionOptions);
  const gitStatus = useStore((s) => s.gitStatus);

  const activeCwd = activeSession?.cwd || newSessionOptions.cwd || "";
  const workspaceName = activeCwd ? projectLabel(activeCwd) : "";
  const branch = gitStatus?.isGit ? gitStatus.branch : activeSession?.gitBranch;
  const changedCount = gitStatus?.isGit ? gitStatus.files.length : 0;
  const showWorktree = Boolean(newSessionOptions.worktree && !activeSession);

  const handleTabClick = (tab: InspectorTab) => {
    if (inspectorOpen && inspectorTab === tab) {
      setInspectorOpen(false);
    } else {
      setInspectorTab(tab);
    }
  };

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-side px-3">
      {/* Zona kiri */}
      <button
        type="button"
        onClick={toggleSidebar}
        title="Toggle sidebar (Ctrl+B)"
        aria-label="Toggle sidebar"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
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
          <span className="max-w-[180px] truncate text-[13px] text-ink2">{workspaceName}</span>
          {branch && (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-elev px-2 py-0.5 font-mono text-[11px] text-info">
              <GitBranch size={11} strokeWidth={1.5} />
              {branch}
            </span>
          )}
          {showWorktree && (
            <span className="hidden items-center gap-1 rounded-full border border-primary-border bg-primary-subtle px-2 py-0.5 font-mono text-[11px] text-primary lg:inline-flex">
              <FolderGit2 size={11} strokeWidth={1.5} />
              Worktree
            </span>
          )}
        </span>
      )}

      <div className="flex-1" />

      {/* Zona kanan */}
      <button
        type="button"
        onClick={() => setSwarmBoardOpen(!swarmBoardOpen)}
        title="Buka Swarm Board (agent paralel)"
        aria-pressed={swarmBoardOpen}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[12px] transition-colors ${
          swarmBoardOpen
            ? "border-primary-border bg-primary-subtle font-medium text-primary"
            : "border-line bg-elev text-ink2 hover:text-ink"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            activeSwarmRunning ? "bg-primary animate-pulse" : "bg-ink3/60"
          }`}
        />
        <span>Swarm</span>
      </button>

      <button
        type="button"
        onClick={cycleDensity}
        title="View density — klik untuk cycle (Ctrl+O)"
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line bg-elev px-2.5 text-[12px] text-ink2 transition-colors hover:text-ink"
      >
        <Layers size={13} strokeWidth={1.5} className="text-ink3" />
        <span className="hidden md:inline">{DENSITY_LABEL[density]}</span>
        <ChevronDown size={12} strokeWidth={1.5} className="text-ink3" />
      </button>

      <button
        type="button"
        onClick={() => setSideChatOpen(!sideChatOpen)}
        title="Side Chat (Ctrl+;)"
        aria-pressed={sideChatOpen}
        aria-label="Side Chat"
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors ${
          sideChatOpen ? "bg-elev text-primary" : "text-ink2 hover:bg-hov hover:text-ink"
        }`}
      >
        <MessageSquarePlus size={15} strokeWidth={1.5} />
      </button>

      <div
        className="flex shrink-0 items-center rounded-lg border border-line bg-elev p-0.5"
        role="tablist"
        aria-label="Inspector"
      >
        {INSPECTOR_TABS.map((tab) => {
          const active = inspectorOpen && inspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleTabClick(tab.id)}
              title={
                tab.id === "terminal"
                  ? "Terminal (Ctrl+J) — klik lagi untuk sembunyikan"
                  : "Klik lagi untuk sembunyikan panel"
              }
              className={`inline-flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[12px] transition-colors ${
                active ? "bg-surface font-semibold text-ink shadow-sm" : "text-ink3 hover:text-ink2"
              }`}
            >
              {tab.label}
              {tab.id === "diff" && changedCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-px font-mono text-[10px] font-semibold leading-4 text-on-primary">
                  {changedCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        title={
          learnPendingCount > 0
            ? `Settings (Ctrl+,) · ${learnPendingCount} pembelajaran menunggu tinjauan`
            : "Settings (Ctrl+,)"
        }
        aria-label="Settings"
        className="relative grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
      >
        <Settings size={15} strokeWidth={1.5} />
        {learnPendingCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary"
          />
        )}
      </button>
    </header>
  );
}
