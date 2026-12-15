import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { Composer } from "./components/Composer";
import { Inspector } from "./components/Inspector";
import { PanelLeftToggleButton, PanelRightIcon } from "./components/PanelToggleIcons";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { SwarmBoard } from "./components/SwarmBoard";
import { McpPage, ProjectPage, ProjectsPage, SkillsPage } from "./components/ToolPages";
import { StatusBar } from "./components/StatusBar";
import { Timeline } from "./components/Timeline";
import { Welcome } from "./components/Welcome";
import { useStore } from "./store/useStore";
import { getLocaleStrings } from "./lib/i18n";
import { resolveBackendMode } from "./lib/transport/createBackendClient";

const LEFT_DEFAULT_WIDTH = 276;
const LEFT_MIN_WIDTH = 220;
const LEFT_MAX_WIDTH = 420;
const RIGHT_DEFAULT_WIDTH = 460;
const RIGHT_MIN_WIDTH = 320;
const RIGHT_MAX_WIDTH = 780;

function readSavedWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n)) return Math.max(min, Math.min(max, n));
  } catch {
    // localStorage unavailable
  }
  return fallback;
}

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
        label: "Review Changes",
        hint: "Side Panel",
        icon: GitBranch,
        run: () => s.setInspectorTab("diff"),
      },
      {
        id: "act-files",
        group: "Actions",
        label: "Open File",
        hint: "Side Panel",
        icon: FileCode2,
        run: () => s.setInspectorTab("files"),
      },
      {
        id: "act-terminal",
        group: "Actions",
        label: "Open Terminal",
        hint: "Ctrl+J",
        icon: Terminal,
        run: () => s.setInspectorTab("terminal"),
      },
      {
        id: "act-preview",
        group: "Actions",
        label: "Open Browser",
        hint: "Side Panel",
        icon: FileCode2,
        run: () => s.setInspectorTab("preview"),
      },
      {
        id: "act-logs",
        group: "Actions",
        label: "Background Tasks",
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
  const locale = useStore((s) => s.locale);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const swarmBoardOpen = useStore((s) => s.swarmBoardOpen);
  const toolPage = useStore((s) => s.toolPage);
  const projectPagePath = useStore((s) => s.projectPagePath);
  const projectsPageOpen = useStore((s) => s.projectsPageOpen);
  const welcomeGreeting = useStore((s) => s.welcomeGreeting);
  const commandPaletteOpen = useStore((s) => s.commandPaletteOpen);
  const toggleSidebar = useStore((s) => s.toggleSidebar);
  const setSidebarOpen = useStore((s) => s.setSidebarOpen);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const timelineLength = useStore((s) => (s.timelines[s.activeSessionId] ?? []).length);
  const t = getLocaleStrings(locale);

  const isMobile = useIsMobile();

  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readSavedWidth("colony-sidebar-width", LEFT_DEFAULT_WIDTH, LEFT_MIN_WIDTH, LEFT_MAX_WIDTH),
  );
  const [inspectorWidth, setInspectorWidth] = useState(() =>
    readSavedWidth("colony-sidepanel-width", RIGHT_DEFAULT_WIDTH, RIGHT_MIN_WIDTH, RIGHT_MAX_WIDTH),
  );
  const [resizingPanel, setResizingPanel] = useState<"left" | "right" | null>(null);
  const [inspectorMounted, setInspectorMounted] = useState(inspectorOpen);
  const [inspectorMaximized, setInspectorMaximized] = useState(false);
  const dragRef = useRef<{
    panel: "left" | "right";
    startX: number;
    startWidth: number;
    latestWidth: number;
  } | null>(null);

  const effectiveInspectorWidth = inspectorMaximized
    ? Math.max(
        RIGHT_DEFAULT_WIDTH,
        Math.min(
          1040,
          typeof window !== "undefined" ? Math.floor(window.innerWidth * 0.7) : 780,
        ),
      )
    : inspectorWidth;

  useEffect(() => {
    if (inspectorOpen) {
      setInspectorMounted(true);
      return;
    }
    if (inspectorMounted) return;
    // Pre-mount after initial paint so the first Side Panel open glides at 60fps without mount hitch
    const timer = window.setTimeout(() => setInspectorMounted(true), 250);
    return () => window.clearTimeout(timer);
  }, [inspectorOpen, inspectorMounted]);

  const startResize = useCallback(
    (panel: "left" | "right", clientX: number) => {
      if (panel === "right" && inspectorMaximized) {
        setInspectorMaximized(false);
      }
      const startWidth = panel === "left" ? sidebarWidth : effectiveInspectorWidth;
      dragRef.current = {
        panel,
        startX: clientX,
        startWidth,
        latestWidth: startWidth,
      };
      setResizingPanel(panel);
    },
    [sidebarWidth, effectiveInspectorWidth, inspectorMaximized],
  );

  useEffect(() => {
    if (!resizingPanel) return;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = e.clientX - drag.startX;
      if (drag.panel === "left") {
        const maxLeft = Math.min(LEFT_MAX_WIDTH, Math.floor(window.innerWidth * 0.45));
        const next = Math.max(LEFT_MIN_WIDTH, Math.min(maxLeft, drag.startWidth + delta));
        drag.latestWidth = next;
        setSidebarWidth(next);
      } else {
        const maxRight = Math.min(RIGHT_MAX_WIDTH, Math.floor(window.innerWidth * 0.65));
        const next = Math.max(RIGHT_MIN_WIDTH, Math.min(maxRight, drag.startWidth - delta));
        drag.latestWidth = next;
        setInspectorWidth(next);
      }
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      setResizingPanel(null);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      if (!drag) return;
      try {
        if (drag.panel === "left") {
          localStorage.setItem("colony-sidebar-width", String(drag.latestWidth));
        } else {
          localStorage.setItem("colony-sidepanel-width", String(drag.latestWidth));
        }
      } catch {
        // localStorage unavailable
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [resizingPanel]);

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
  // Startup pertama: halaman Welcome langsung tampil, tetapi seluruh klik
  // diblokir sampai teks greeting pertama berhasil dimuat (ready).
  const startupBlocked = !welcomeGreeting.text?.trim();

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas font-sans text-ink">
      <div className="relative flex min-h-0 flex-1">
        {/* Stationary top-left Colony header + sidebar toggle: stays locked in place
            (no fade/slide animation) while the Left Sidebar glides open/closed,
            mirroring the stationary top-right Side Panel toggle below. */}
        <div
          data-stationary-sidebar-header="true"
          className="absolute left-3 top-2.5 z-30 flex items-center gap-[7px]"
        >
          <PanelLeftToggleButton
            filled={showSidebar}
            onClick={toggleSidebar}
            title={t.topbar.toggleSidebar}
            ariaPressed={showSidebar}
          />
          <span className="translate-y-[3px] truncate font-display text-[24px] font-normal leading-[28px] tracking-[-0.01em] text-ink">
            Colony
          </span>
        </div>
        {/* Stationary top-right Side Panel toggle: stays locked in place while the Side Panel glides open/closed */}
        <button
          type="button"
          onClick={() => setInspectorOpen(!inspectorOpen)}
          title={showInspector ? "Close side panel (Ctrl+Shift+B)" : t.topbar.toggleSidePanel}
          aria-label={showInspector ? "Close side panel" : t.topbar.toggleSidePanel}
          aria-pressed={inspectorOpen}
          data-stationary-sidepanel-toggle="true"
          className="absolute right-2.5 top-2 z-30 grid h-7 w-7 place-items-center rounded-md text-ink2 transition-colors hover:bg-hov hover:text-ink"
        >
          <PanelRightIcon size={18} filled={showInspector} />
        </button>
        {/* Left Sidebar: smoothly animated + resizable on desktop, slide-over on <1024px */}
        {isMobile ? (
          <>
            <div
              className={`fixed inset-0 z-30 bg-black/55 transition-opacity duration-200 ${
                showSidebar ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <div
              className={`panel-drawer fixed inset-y-0 left-0 z-40 border-r border-line shadow-2xl ${
                showSidebar ? "translate-x-0 opacity-100" : "-translate-x-full opacity-0 pointer-events-none"
              }`}
              style={{ width: Math.min(sidebarWidth, 320) }}
              aria-hidden={!showSidebar}
            >
              <Sidebar />
            </div>
          </>
        ) : (
          <div
            className={`relative h-full shrink-0 overflow-hidden border-r bg-side ${
              showSidebar ? "border-line" : "border-transparent"
            } ${resizingPanel === "left" ? "panel-shell-dragging" : "panel-shell"}`}
            style={{ width: showSidebar ? sidebarWidth : 0 }}
            aria-hidden={!showSidebar}
          >
            <div
              className={`panel-content absolute inset-y-0 right-0 ${
                showSidebar ? "panel-content-open" : "panel-content-closed"
              }`}
              style={{ width: sidebarWidth }}
            >
              <Sidebar hideHeader />
            </div>
            {showSidebar && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize left sidebar"
                title="Drag to resize · Double-click to reset"
                onPointerDown={(e) => {
                  e.preventDefault();
                  startResize("left", e.clientX);
                }}
                onDoubleClick={() => {
                  setSidebarWidth(LEFT_DEFAULT_WIDTH);
                  try {
                    localStorage.setItem("colony-sidebar-width", String(LEFT_DEFAULT_WIDTH));
                  } catch {
                    // ignore
                  }
                }}
                className={`group absolute bottom-0 right-0 top-0 z-30 w-1.5 cursor-col-resize transition-colors ${
                  resizingPanel === "left" ? "bg-line2" : "bg-transparent hover:bg-line2/80"
                }`}
              />
            )}
          </div>
        )}

        {/* Center canvas (no top bar — clean floating toggles at corners) */}
        <main className="relative flex min-w-0 flex-1 flex-col bg-canvas" aria-label="Agent stream">
          {toolPage === "skills" ? (
            <SkillsPage />
          ) : toolPage === "mcp" ? (
            <McpPage />
          ) : projectsPageOpen ? (
            <ProjectsPage />
          ) : projectPagePath ? (
            <ProjectPage path={projectPagePath} />
          ) : swarmBoardOpen ? (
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

        {/* Right Side Panel (Inspector): smoothly animated + resizable on desktop, slide-over on <1024px */}
        {isMobile ? (
          inspectorMounted && (
            <>
              <div
                className={`fixed inset-0 z-30 bg-black/55 transition-opacity duration-200 ${
                  showInspector ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
                onClick={() => setInspectorOpen(false)}
                aria-hidden="true"
              />
              <div
                className={`panel-drawer fixed inset-y-0 right-0 z-40 max-w-[92vw] border-l border-line shadow-2xl ${
                  showInspector ? "translate-x-0 opacity-100" : "translate-x-full opacity-0 pointer-events-none"
                }`}
                style={{ width: Math.min(inspectorWidth, 460) }}
                aria-hidden={!showInspector}
              >
                <Inspector />
              </div>
            </>
          )
        ) : (
          <div
            className={`relative h-full shrink-0 overflow-hidden border-l bg-well ${
              showInspector ? "border-line" : "border-transparent"
            } ${resizingPanel === "right" ? "panel-shell-dragging" : "panel-shell"}`}
            style={{ width: showInspector ? effectiveInspectorWidth : 0 }}
            aria-hidden={!showInspector}
          >
            {showInspector && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                title="Drag to resize · Double-click to reset"
                onPointerDown={(e) => {
                  e.preventDefault();
                  startResize("right", e.clientX);
                }}
                onDoubleClick={() => {
                  setInspectorMaximized(false);
                  setInspectorWidth(RIGHT_DEFAULT_WIDTH);
                  try {
                    localStorage.setItem("colony-sidepanel-width", String(RIGHT_DEFAULT_WIDTH));
                  } catch {
                    // ignore
                  }
                }}
                className={`group absolute bottom-0 left-0 top-0 z-30 w-1.5 cursor-col-resize transition-colors ${
                  resizingPanel === "right" ? "bg-line2" : "bg-transparent hover:bg-line2/80"
                }`}
              />
            )}
            <div
              className={`panel-content absolute inset-y-0 left-0 ${
                showInspector ? "panel-content-open" : "panel-content-closed"
              }`}
              style={{ width: effectiveInspectorWidth }}
            >
              {inspectorMounted && (
                <Inspector
                  hideCloseButton
                  maximized={inspectorMaximized}
                  onToggleMaximize={() => setInspectorMaximized((v) => !v)}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <StatusBar />

      {settingsOpen && <SettingsModal />}
      {commandPaletteOpen && <CommandPalette />}

      {/* Blocker startup: transparan di atas seluruh app (termasuk modal/palette)
          sampai greeting pertama ready. Halaman Welcome tetap terlihat di bawahnya. */}
      {startupBlocked && (
        <div
          data-startup-blocker="true"
          aria-hidden="true"
          className="fixed inset-0 z-[70] cursor-wait"
        />
      )}
    </div>
  );
}
