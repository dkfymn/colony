import { useEffect, useMemo, useState } from "react";
import {
  FileCode2,
  FolderOpen,
  GitBranch,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  PanelRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { Composer } from "./components/Composer";
import { Inspector } from "./components/Inspector";
import { SessionTabBar } from "./components/SessionTabBar";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { SwarmBoard } from "./components/SwarmBoard";
import { StatusBar } from "./components/StatusBar";
import { Timeline } from "./components/Timeline";
import { TopBar } from "./components/TopBar";
import { Welcome } from "./components/Welcome";
import { useStore } from "./store/useStore";
import { resolveBackendMode } from "./lib/transport/createBackendClient";

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

/* ------------------------------------------------------------------ */
/* Command Palette (Ctrl+K)                                            */
/* ------------------------------------------------------------------ */

interface PaletteItem {
  id: string;
  group: "Actions" | "Sessions" | "Workspaces";
  label: string;
  hint?: string;
  icon: typeof Plus;
  run: () => void;
}

function CommandPalette() {
  const setOpen = useStore((s) => s.setCommandPaletteOpen);
  const sessions = useStore((s) => s.sessions);
  const workspaces = useStore((s) => s.workspaces);
  const theme = useStore((s) => s.theme);
  const density = useStore((s) => s.density);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const s = useStore.getState();
    const list: PaletteItem[] = [
      {
        id: "act-new",
        group: "Actions",
        label: "New Session",
        hint: "Ctrl+N",
        icon: Plus,
        run: () => void s.newSession(),
      },
      {
        id: "act-open-folder",
        group: "Actions",
        label: "Open Project Folder…",
        hint: "Dialog",
        icon: FolderOpen,
        run: () => void s.openFolderDialog(),
      },
      {
        id: "act-side-panel",
        group: "Actions",
        label: "Toggle Side Panel",
        hint: "Ctrl+Shift+B",
        icon: PanelRight,
        run: () => s.setInspectorOpen(!s.inspectorOpen),
      },
      {
        id: "act-diff",
        group: "Actions",
        label: "Open Diff Review",
        hint: "Side Panel",
        icon: GitBranch,
        run: () => s.setInspectorTab("diff"),
      },
      {
        id: "act-files",
        group: "Actions",
        label: "Open Files Explorer",
        hint: "Side Panel",
        icon: FileCode2,
        run: () => s.setInspectorTab("files"),
      },
      {
        id: "act-terminal",
        group: "Actions",
        label: "Open Integrated Terminal",
        hint: "Ctrl+J",
        icon: Terminal,
        run: () => s.setInspectorTab("terminal"),
      },
      {
        id: "act-checkpoints",
        group: "Actions",
        label: "Open Checkpoints / Undo Timeline",
        hint: "Side Panel",
        icon: RotateCcw,
        run: () => s.setInspectorTab("checkpoints"),
      },
      {
        id: "act-preview",
        group: "Actions",
        label: "Open Live Preview Panel",
        hint: "Side Panel",
        icon: FileCode2,
        run: () => s.setInspectorTab("preview"),
      },
      {
        id: "act-logs",
        group: "Actions",
        label: "Open Activity Logs",
        hint: "Side Panel",
        icon: Terminal,
        run: () => s.setInspectorTab("logs"),
      },
      {
        id: "act-swarm-board",
        group: "Actions",
        label: "Toggle Swarm Board (Parallel Agents)",
        hint: "Swarm",
        icon: GitBranch,
        run: () => s.setSwarmBoardOpen(!s.swarmBoardOpen),
      },
      {
        id: "act-auto-learn",
        group: "Actions",
        label: "Open Auto-Learn Review Queue (/learn)",
        hint: "Learn",
        icon: Sparkles,
        run: () => s.openSettingsRail("learn"),
      },
      {
        id: "act-discover-skills",
        group: "Actions",
        label: "Discover & Scan GitHub Skills (/skills find)",
        hint: "Skills",
        icon: Search,
        run: () => s.openSettingsRail("skills"),
      },
      {
        id: "act-compact",
        group: "Actions",
        label: "Compact Session Context",
        hint: "Context",
        icon: SlidersHorizontal,
        run: () => void s.compactActiveSession(),
      },
      {
        id: "act-verify",
        group: "Actions",
        label: "Run Project Verification Now",
        hint: "Verify",
        icon: RefreshCw,
        run: () => void s.runVerifyNow(),
      },
      {
        id: "act-sub-explorer",
        group: "Actions",
        label: "Run Explorer Subagent (Read-Only)",
        hint: "Subagent",
        icon: Search,
        run: () =>
          void s.runSubagent(
            "explorer",
            "Petakan arsitektur utama dan file kunci proyek ini secara ringkas.",
          ),
      },
      {
        id: "act-sub-reviewer",
        group: "Actions",
        label: "Run Reviewer Subagent (Read-Only)",
        hint: "Subagent",
        icon: GitBranch,
        run: () =>
          void s.runSubagent(
            "reviewer",
            "Tinjau perubahan terbaru pada proyek ini dan soroti potensi bug atau edge case.",
          ),
      },
      {
        id: "act-sidechat",
        group: "Actions",
        label: "Open Side Chat Tab",
        hint: "Ctrl+;",
        icon: MessageSquarePlus,
        run: () => s.setSideChatOpen(!(s.inspectorOpen && s.inspectorTab === "chat")),
      },
      {
        id: "act-settings",
        group: "Actions",
        label: "Open Settings & 9Router",
        hint: "Ctrl+,",
        icon: Settings,
        run: () => s.setSettingsOpen(true),
      },
      {
        id: "act-theme",
        group: "Actions",
        label: theme === "dark" ? "Switch to Warm Light Theme" : "Switch to Warm Dark Theme",
        icon: theme === "dark" ? Sun : Moon,
        run: () => s.setTheme(theme === "dark" ? "light" : "dark"),
      },
      {
        id: "act-density",
        group: "Actions",
        label: `Cycle View Density (now: ${density})`,
        hint: "Ctrl+O",
        icon: SlidersHorizontal,
        run: () => s.cycleDensity(),
      },
      {
        id: "act-refresh-router",
        group: "Actions",
        label: "Refresh 9Router Status & Models",
        icon: RefreshCw,
        run: () => {
          void s.refreshRouterStatus();
          void s.refreshModels(true);
        },
      },
    ];

    for (const sess of sessions) {
      list.push({
        id: `sess-${sess.sessionId}`,
        group: "Sessions",
        label: sess.title || "Untitled session",
        hint: sess.cwd.split("/").pop() || sess.cwd,
        icon: MessageSquare,
        run: () => s.setActiveSession(sess.sessionId),
      });
    }

    for (const ws of workspaces) {
      list.push({
        id: `ws-${ws.path}`,
        group: "Workspaces",
        label: ws.name,
        hint: ws.branch ? `${ws.branch} · ${ws.path}` : ws.path,
        icon: FolderOpen,
        run: () => s.setNewSessionOptions({ cwd: ws.path }),
      });
    }

    return list;
  }, [sessions, workspaces, theme, density]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.hint ?? "").toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const execute = (item: PaletteItem | undefined) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  return (
    <div
      className="fade-in fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-[560px] overflow-hidden rounded-[14px] border border-line2 bg-surface shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <Search size={15} strokeWidth={1.6} className="shrink-0 text-ink3" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                execute(filtered[selectedIndex]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
            }}
            placeholder="Cari perintah, sesi, atau folder proyek…"
            aria-label="Cari perintah"
            className="h-7 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink3"
          />
          <kbd className="rounded border border-line bg-elev px-1.5 py-0.5 font-mono text-[10px] text-ink3">Esc</kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12px] text-ink3">Tidak ada hasil cocok.</p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(item)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                    active ? "bg-elev text-ink" : "text-ink2 hover:bg-hov"
                  }`}
                >
                  <Icon size={14} strokeWidth={1.5} className={active ? "shrink-0 text-primary" : "shrink-0 text-ink3"} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span className="shrink-0 rounded bg-well px-1.5 py-0.5 text-[10px] text-ink3">{item.group}</span>
                  {item.hint && (
                    <span className="max-w-[160px] shrink-0 truncate font-mono text-[11px] text-ink3">
                      {item.hint}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main App                                                            */
/* ------------------------------------------------------------------ */

export default function App() {
  const theme = useStore((s) => s.theme);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const swarmBoardOpen = useStore((s) => s.swarmBoardOpen);
  const commandPaletteOpen = useStore((s) => s.commandPaletteOpen);
  const setSidebarOpen = useStore((s) => s.setSidebarOpen);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const timelineLength = useStore((s) => (s.timelines[s.activeSessionId] ?? []).length);

  const isMobile = useIsMobile();

  // Mode http/desktop: muat sesi nyata dari backend sekali saat App
  // mount (polling status router dimulai di initializeFromBackend).
  useEffect(() => {
    const mode = resolveBackendMode();
    if (mode === "http" || mode === "desktop") {
      void useStore.getState().initializeFromBackend();
    }
  }, []);

  // Terapkan tema ke <html class="dark"> + persist.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("claude-gui-theme", theme);
    } catch {
      // localStorage tidak tersedia — abaikan, tema tetap jalan in-memory.
    }
  }, [theme]);

  // Shortcut global.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.key === "Escape") {
        if (s.commandPaletteOpen) s.setCommandPaletteOpen(false);
        else if (s.settingsOpen) s.setSettingsOpen(false);
        else if (isMobile) {
          s.setSidebarOpen(false);
          s.setInspectorOpen(false);
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      switch (e.key.toLowerCase()) {
        case "k":
          e.preventDefault();
          s.setCommandPaletteOpen(!s.commandPaletteOpen);
          break;
        case "b":
          e.preventDefault();
          if (e.shiftKey) {
            s.setInspectorOpen(!s.inspectorOpen);
          } else {
            s.toggleSidebar();
          }
          break;
        case "o":
          e.preventDefault();
          s.cycleDensity();
          break;
        case "j":
          e.preventDefault();
          if (s.inspectorOpen && s.inspectorTab === "terminal") {
            s.setInspectorOpen(false);
          } else {
            s.setInspectorTab("terminal");
          }
          break;
        case ",":
          e.preventDefault();
          s.setSettingsOpen(!s.settingsOpen);
          break;
        case ";":
          e.preventDefault();
          s.setSideChatOpen(!(s.inspectorOpen && s.inspectorTab === "chat"));
          break;
        case "n":
          e.preventDefault();
          void s.newSession();
          break;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isMobile]);

  const showSidebar = sidebarOpen;
  const showInspector = inspectorOpen;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas font-sans text-ink">
      <TopBar />

      <div className="flex min-h-0 flex-1">
        {/* Sidebar: docked di desktop, slide-over di <1024px */}
        {showSidebar &&
          (isMobile ? (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/55"
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
              />
              <div className="drawer-left fixed inset-y-0 left-0 z-40 border-r border-line shadow-2xl">
                <Sidebar />
              </div>
            </>
          ) : (
            <div className="shrink-0 border-r border-line">
              <Sidebar />
            </div>
          ))}

        {/* Center */}
        <main className="flex min-w-0 flex-1 flex-col bg-canvas" aria-label="Agent stream">
          <SessionTabBar />
          {swarmBoardOpen ? (
            <SwarmBoard />
          ) : timelineLength === 0 ? (
            <Welcome />
          ) : (
            <>
              <Timeline key={activeSessionId} />
              <div className="shrink-0 px-6 pb-4 pt-2">
                <div className="mx-auto w-full max-w-[768px]">
                  <Composer />
                </div>
              </div>
            </>
          )}
        </main>

        {/* Side Panel: docked on desktop, slide-over on <1024px (Ctrl+Shift+B) */}
        {showInspector &&
          (isMobile ? (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/55"
                onClick={() => setInspectorOpen(false)}
                aria-hidden="true"
              />
              <div className="drawer-right fixed inset-y-0 right-0 z-40 border-l border-line shadow-2xl">
                <Inspector />
              </div>
            </>
          ) : (
            <div className="shrink-0 border-l border-line">
              <Inspector />
            </div>
          ))}
      </div>

      <StatusBar />

      {settingsOpen && <SettingsModal />}
      {commandPaletteOpen && <CommandPalette />}
    </div>
  );
}
