import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "./components/Composer";
import { Inspector } from "./components/Inspector";
import { PanelLeftToggleButton, PanelRightIcon } from "./components/PanelToggleIcons";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { SwarmBoard } from "./components/SwarmBoard";
import { McpPage, ProjectPage, ProjectsPage, SkillsPage } from "./components/ToolPages";
import { ContextTokenIndicator } from "./components/ContextTokenIndicator";
import { formatCompactTokens } from "./components/ContextRing";
import { SearchPalette } from "./components/SearchPalette";

export { SearchPalette as CommandPalette };
import { Timeline } from "./components/Timeline";
import { Welcome } from "./components/Welcome";
import { useStore } from "./store/useStore";
import { getLocaleStrings } from "./lib/i18n";
import { resolveBackendMode } from "./lib/transport/createBackendClient";

/** Batas blocker startup: setelah ini app bebas dipakai walau greeting belum ready. */
const STARTUP_BLOCKER_TIMEOUT_MS = 12_000;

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

/* Command Palette (Ctrl+K): lihat components/SearchPalette.tsx (re-export di bawah). */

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
  const usageSummary = useStore((s) => s.usageSummary);
  const activeSessionTitle = useStore((s) => s.sessions.find((x) => x.sessionId === s.activeSessionId)?.title);
  const timelineLength = useStore((s) => (s.timelines[s.activeSessionId] ?? []).length);
  const t = getLocaleStrings(locale);
  const chatTitle =
    activeSessionTitle && activeSessionTitle !== "New session" ? activeSessionTitle : t.sidebar.newSession;
  const todayTokens = usageSummary
    ? usageSummary.today.inputTokens + usageSummary.today.outputTokens
    : 0;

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
  const chatRoomRef = useRef<HTMLDivElement>(null);
  const composerSlotRef = useRef<HTMLDivElement>(null);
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
    const room = chatRoomRef.current;
    const slot = composerSlotRef.current;
    if (!room || !slot) return;
    // Tinggi composer dipublikasikan sebagai --composer-h: dipakai padding
    // bawah area scroll dan tinggi fade, sehingga keduanya tumbuh bersama.
    const apply = () => {
      const height = Math.round(slot.getBoundingClientRect().height);
      if (height > 0) room.style.setProperty("--composer-h", `${height}px`);
    };
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(apply);
    observer.observe(slot);
    return () => observer.disconnect();
  }, [timelineLength === 0, activeSessionId]);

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
  // Mode mock: tetap muat ringkasan token hari ini agar top bar kiri
  // menampilkan bentuk yang sama saat dev/preview.
  useEffect(() => {
    const mode = resolveBackendMode();
    if (mode === "http" || mode === "desktop") {
      void useStore.getState().initializeFromBackend();
    } else {
      void useStore.getState().refreshUsageSummary();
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
          // Draft tertunda: sesi server dibuat saat pesan pertama dikirim.
          s.openDraftSession();
          break;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isMobile]);

  const showSidebar = sidebarOpen;
  const showInspector = inspectorOpen;
  // Startup pertama: halaman Welcome langsung tampil, tetapi seluruh klik
  // diblokir sampai teks greeting pertama berhasil dimuat (ready) — dengan
  // batas waktu. Greeting yang gagal/gantung tidak boleh mengunci app
  // selamanya (klik New Session dan fokus Composer ikut mati di balik
  // overlay); setelah batas lewat, overlay lepas walau Welcome tetap
  // menampilkan Connecting sampai greeting ready.
  const [startupTimedOut, setStartupTimedOut] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setStartupTimedOut(true), STARTUP_BLOCKER_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const startupBlocked = !startupTimedOut && !welcomeGreeting.text?.trim();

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
        {/* Indikator token konteks (mis. 162k) di pojok kanan atas: sebelah kiri
            toggle Side Panel saat panel tertutup, dan tepat di kiri tepi panel
            saat panel terbuka di desktop. */}
        <div
          className="absolute top-2 z-30"
          style={{ right: !isMobile && showInspector ? effectiveInspectorWidth + 8 : 46 }}
        >
          <ContextTokenIndicator />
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
              className={`panel-drawer fixed inset-y-0 left-0 z-40 border-r border-line pop-shadow ${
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

        {/* Center canvas: top bar chat (judul sesi) menyatu dengan background canvas;
            toggle melayang di pojok tetap di atasnya. */}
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
              {/* Top bar room chat: judul sesi di tengah, warna sama dengan background
                  canvas (--bg-app) sehingga menyatu tanpa garis pemisah. */}
              <div
                data-chat-topbar="true"
                className="relative flex h-11 shrink-0 items-center justify-center px-6"
                style={{ backgroundColor: "var(--bg-app)" }}
              >
                {usageSummary && (
                  <span
                    data-chat-topbar-tokens="true"
                    title={`${usageSummary.today.requests} ${t.statusBar.requestsToday} · ${todayTokens.toLocaleString()} ${t.statusBar.tokensToday} ${t.sidebar.today.toLowerCase()}`}
                    className="absolute left-6 inline-flex items-center gap-1.5 font-mono text-[11px] text-ink3"
                  >
                    <span className="text-ink2">{formatCompactTokens(todayTokens)}</span>
                    <span>{t.statusBar.tokensToday}</span>
                  </span>
                )}
                <span
                  className="min-w-0 max-w-[768px] truncate text-[13px] font-medium text-ink"
                  title={chatTitle}
                >
                  {chatTitle}
                </span>
              </div>
              <div
                data-chat-room="true"
                ref={chatRoomRef}
                className="relative flex min-h-0 flex-1 flex-col"
              >
                <Timeline key={activeSessionId} />
                {/* Composer melayang di atas area chat. Timpa timeline,
                    viewport scroll mengisi kolom penuh di belakangnya. */}
                <div
                  data-chat-composer-dock="true"
                  className="pointer-events-none absolute bottom-0 inset-x-0 z-20 px-6 pb-4"
                >
                  {/* Fade pesan di atas composer, lalu opak sampai tepi bawah
                      kolom supaya tidak ada teks menembus di bawah chatbox. */}
                  <div
                    data-chat-bottom-fade="true"
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 right-2.5 z-0"
                    style={{
                      height: "calc(var(--composer-h, 96px) + 40px)",
                      background:
                        "linear-gradient(to bottom, transparent 0px, var(--bg-app) 24px)",
                    }}
                  />
                  <div
                    data-chat-composer-slot="true"
                    ref={composerSlotRef}
                    className="pointer-events-auto relative z-10 mx-auto w-full max-w-[768px]"
                  >
                    <Composer />
                  </div>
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
                className={`panel-drawer fixed inset-y-0 right-0 z-40 max-w-[92vw] border-l border-line pop-shadow ${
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

      {/* Tanpa spacer bawah: footer profil sidebar menempel ke tepi bawah window
          supaya tidak terlihat melayang di atas pita canvas. */}

      {settingsOpen && <SettingsModal />}
      {commandPaletteOpen && <SearchPalette />}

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
