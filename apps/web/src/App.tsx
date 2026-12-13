import { useEffect, useState } from "react";
import { ArrowUp, MessageSquarePlus, X } from "lucide-react";
import { Composer } from "./components/Composer";
import { Inspector } from "./components/Inspector";
import { SettingsModal } from "./components/SettingsModal";
import { Sidebar } from "./components/Sidebar";
import { Timeline } from "./components/Timeline";
import { TopBar } from "./components/TopBar";
import { Welcome } from "./components/Welcome";
import { Starburst } from "./components/Starburst";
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

interface SideMsg {
  role: "user" | "assistant";
  text: string;
}

/** Side Chat mock Fase 1: tanya cepat tanpa mengubah timeline sesi utama. */
function SideChatPanel() {
  const setSideChatOpen = useStore((s) => s.setSideChatOpen);
  const [messages, setMessages] = useState<SideMsg[]>([
    { role: "assistant", text: "Tanya cepat soal file atau diff — konteks sesi utama tidak berubah." },
  ]);
  const [value, setValue] = useState("");

  const submit = () => {
    const text = value.trim();
    if (!text) return;
    setValue("");
    setMessages((m) => [
      ...m,
      { role: "user", text },
      {
        role: "assistant",
        text: "Mock Fase 1: Side Chat final (fork sesi read-only) masuk Fase 2. Pertanyaanmu tercatat di rail ini saja.",
      },
    ]);
  };

  return (
    <aside className="hidden w-[320px] shrink-0 flex-col border-l border-line2 bg-surface lg:flex" aria-label="Side Chat">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <MessageSquarePlus size={14} strokeWidth={1.5} className="text-primary" />
        <span className="flex-1 text-[12px] font-semibold text-ink">Side Chat</span>
        <span className="font-mono text-[10px] text-ink3">ctx-isolated</span>
        <button
          type="button"
          onClick={() => setSideChatOpen(false)}
          aria-label="Tutup Side Chat"
          className="grid h-6 w-6 place-items-center rounded-md text-ink3 transition-colors hover:bg-hov hover:text-ink"
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`max-w-[92%] rounded-[12px] px-3 py-2 text-[12px] leading-relaxed ${
              m.role === "user"
                ? "ml-auto bg-elev text-ink"
                : "border border-line bg-well text-ink2"
            }`}
          >
            {m.role === "assistant" && (
              <span className="mb-1 flex items-center gap-1.5 font-semibold text-ink">
                <Starburst size={12} className="text-primary" /> Claude
              </span>
            )}
            {m.text}
          </div>
        ))}
      </div>
      <form
        className="flex shrink-0 items-center gap-2 border-t border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Tanya cepat…"
          aria-label="Side Chat"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-well px-3 text-[12px] text-ink outline-none placeholder:text-ink3 focus:border-primary"
        />
        <button
          type="submit"
          disabled={!value.trim()}
          aria-label="Kirim Side Chat"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-primary text-on-primary transition-colors hover:bg-primary-hover disabled:bg-elev disabled:text-ink3"
        >
          <ArrowUp size={14} strokeWidth={1.5} />
        </button>
      </form>
    </aside>
  );
}

export default function App() {
  const theme = useStore((s) => s.theme);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const sideChatOpen = useStore((s) => s.sideChatOpen);
  const setSidebarOpen = useStore((s) => s.setSidebarOpen);
  const setInspectorOpen = useStore((s) => s.setInspectorOpen);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const timelineLength = useStore((s) => (s.timelines[s.activeSessionId] ?? []).length);

  const isMobile = useIsMobile();

  // Mode http/desktop: muat sesi nyata dari backend sekali saat App
  // mount (polling status router dimulai di initializeFromBackend).
  // Mode mock (default) tidak memicu jaringan — seed tetap dipakai.
  useEffect(() => {
    const mode = resolveBackendMode();
    if (mode === "http" || mode === "desktop") {
      void useStore.getState().initializeFromBackend();
    }
  }, []);

  // Terapkan tema ke <html class="dark"> + persist.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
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
        if (s.settingsOpen) s.setSettingsOpen(false);
        else if (isMobile) {
          s.setSidebarOpen(false);
          s.setInspectorOpen(false);
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      switch (e.key.toLowerCase()) {
        case "b":
          e.preventDefault();
          s.toggleSidebar();
          break;
        case "o":
          e.preventDefault();
          s.cycleDensity();
          break;
        case "j":
          e.preventDefault();
          s.setInspectorTab("terminal");
          break;
        case ",":
          e.preventDefault();
          s.setSettingsOpen(!s.settingsOpen);
          break;
        case ";":
          e.preventDefault();
          s.setSideChatOpen(!s.sideChatOpen);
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

  const showSidebar = isMobile ? sidebarOpen : sidebarOpen;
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
          {timelineLength === 0 ? (
            <Welcome />
          ) : (
            <>
              <Timeline key={activeSessionId} />
              <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6">
                <div className="mx-auto w-full max-w-[820px]">
                  <Composer />
                </div>
              </div>
            </>
          )}
        </main>

        {sideChatOpen && <SideChatPanel />}

        {/* Inspector: docked di desktop, slide-over di <1024px */}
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

      {settingsOpen && <SettingsModal />}
    </div>
  );
}
