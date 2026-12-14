// @vitest-environment jsdom
/**
 * Test mount pertama (React #185): Timeline dan Composer harus selesai
 * mount tanpa render loop saat activeSessionId belum punya entri di
 * timelines/attachments (fallback selector harus referensi stabil).
 *
 * Environment jsdom hanya untuk file ini; konfigurasi global tidak diubah.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { useStore } from "../store/useStore";
import { Timeline } from "./Timeline";
import { Composer } from "./Composer";
import { Sidebar } from "./Sidebar";
import { Welcome } from "./Welcome";
import { Inspector } from "./Inspector";
import { SettingsModal } from "./SettingsModal";
import { StatusBar } from "./StatusBar";

const EMPTY_ID = "session-belum-ada";

function resetStoreToEmptySession(): void {
  useStore.setState({
    sessions: [],
    activeSessionId: EMPTY_ID,
    timelines: {},
    drafts: {},
    attachments: {},
    routerStatus: null,
    routerModels: null,
    routerLoading: false,
    routerError: null,
    newSessionOptions: { cwd: "/home/dkaary/my-app" },
  });
}

beforeAll(() => {
  // jsdom tidak menyediakan matchMedia; komponen lain/store tidak boleh
  // bergantung padanya di test ini. Mock lokal file ini saja.
  if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  // jsdom tidak punya scrollTo/scrollHeight nyata; Timeline hanya
  // membaca/menulis properti tersebut, nilai default 0 cukup.
});

beforeEach(() => {
  resetStoreToEmptySession();
});

afterEach(() => {
  cleanup();
  resetStoreToEmptySession();
});

describe("render mount pertama dengan store kosong (React #185)", () => {
  it("Timeline selesai mount dan kontainer scroll ada", () => {
    const { container } = render(<Timeline />);

    expect(container.firstElementChild).not.toBeNull();
    const scrollContainer = container.querySelector("div.overflow-y-auto");
    expect(scrollContainer).not.toBeNull();
    // Kontainer dalam (kolom timeline) ikut ter-render: root tidak kosong.
    expect(scrollContainer?.firstElementChild).not.toBeNull();
  });

  it("Composer selesai mount dan textarea utama ada", () => {
    const { container } = render(<Composer />);

    const textarea = screen.getByLabelText("Message Colony");
    expect(textarea).not.toBeNull();
    expect(container.contains(textarea)).toBe(true);
    // Kontrol utama Composer (kirim) ikut ter-render.
    expect(screen.getByLabelText("Send")).not.toBeNull();
  });

  it("App, Sidebar, Welcome, Inspector, dan SettingsModal mount stabil tanpa loop", () => {
    expect(() => render(<App />)).not.toThrow();
    cleanup();
    expect(() => render(<Sidebar />)).not.toThrow();
    cleanup();
    expect(() => render(<Welcome />)).not.toThrow();
    cleanup();
    expect(() => render(<Inspector />)).not.toThrow();
    cleanup();
    expect(() => render(<SettingsModal />)).not.toThrow();
  });
});

describe("clean UI layout verification", () => {
  it("App tanpa TopBar dan tanpa SessionTabBar, memiliki Colony + toggle sidebar, toggle Side Panel melayang, resize handle, dan animasi panel", () => {
    useStore.setState({
      sidebarOpen: true,
      inspectorOpen: true,
      activeSessionId: "s-tab",
      openTabIds: ["s-tab"],
      sessions: [
        {
          sessionId: "s-tab",
          title: "tes",
          cwd: "/home/dkaary/claude-GUI",
          status: "idle",
          updatedLabel: "now",
        },
      ],
    });
    const { container } = render(<App />);
    expect(container.querySelector("header")).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Session tabs" })).toBeNull();
    expect(screen.getAllByText("Colony").length).toBeGreaterThanOrEqual(1);
    // Satu tombol Side Panel stationary di luar <main> & .panel-shell agar tidak ikut animasi
    const stationaryToggle = container.querySelector('[data-stationary-sidepanel-toggle="true"]');
    expect(stationaryToggle).not.toBeNull();
    expect(stationaryToggle?.closest("main")).toBeNull();
    expect(stationaryToggle?.closest(".panel-shell")).toBeNull();
    expect(screen.getByLabelText("Close side panel")).toBe(stationaryToggle);
    expect(stationaryToggle?.querySelector('[data-panel-filled="true"]')).not.toBeNull();
    fireEvent.click(stationaryToggle!);
    expect(screen.getByLabelText(/Toggle side panel/i)).toBe(stationaryToggle);
    expect(stationaryToggle?.querySelector('[data-panel-filled="false"]')).not.toBeNull();
    expect(screen.getByRole("separator", { name: "Resize left sidebar" })).not.toBeNull();
    expect(container.querySelectorAll(".panel-shell").length).toBe(2);
  });

  it("Sidebar menampilkan header Colony (font-display lebih besar) dan urutan menu New session, Search, Projects, Skills, MCP", () => {
    render(<Sidebar />);
    const title = screen.getByText("Colony");
    expect(title.className).toContain("font-display");
    expect(title.className).toContain("text-[24px]");
    expect(screen.getByLabelText(/Toggle sidebar/i)).not.toBeNull();
    const nav = screen.getByLabelText("Sidebar navigation");
    const buttons = Array.from(nav.querySelectorAll("button")).map((b) =>
      b.textContent?.trim(),
    );
    expect(buttons).toEqual(["New session", "Search", "Projects", "Skills", "MCP"]);
    const newSessionBtn = screen.getByRole("button", { name: "New session" });
    expect(newSessionBtn.className).toContain("bg-transparent");
    expect(newSessionBtn.className).toContain("text-ink");
    expect(newSessionBtn.className).toContain("text-[15px]");
    expect(newSessionBtn.className).not.toContain("primary");
    expect(screen.queryByRole("button", { name: /Start a session/i })).toBeNull();
  });

  it("Welcome memakai logo L2, tidak menampilkan Open Folder / starter chips, dan menampilkan status/greeting live 9Router", () => {
    useStore.setState({
      workspaces: [{ name: "claude-GUI", path: "/home/dkaary/Documents/Code/claude-GUI", isGit: true, branch: "main" }],
      welcomeGreeting: { status: "ready", text: "Ready to craft something sharp?" },
    });
    const { container } = render(<Welcome />);
    expect(screen.queryByText(/Open Folder/i)).toBeNull();
    expect(screen.queryByText(/Inspect codebase/i)).toBeNull();
    expect(screen.queryByText(/Fix a failing test/i)).toBeNull();
    expect(screen.getByText("Ready to craft something sharp?")).not.toBeNull();
    const heroMark = container.querySelector('svg[viewBox="0 0 128 128"]');
    expect(heroMark).not.toBeNull();
    expect(heroMark?.querySelectorAll("circle").length).toBe(7);
    expect(heroMark?.querySelectorAll("line").length).toBe(0);

    cleanup();
    useStore.setState({
      welcomeGreeting: { status: "error", text: null, error: "9Router tidak dapat dijangkau" },
    });
    render(<Welcome />);
    expect(screen.getByText("9Router Offline")).not.toBeNull();
    expect(screen.getByText("9Router tidak dapat dijangkau")).not.toBeNull();
  });

  it("Composer menaruh hanya +, folder, dan model di dalam container serta Effort di kiri dan Ask di kanan bawah container", () => {
    const { container } = render(<Composer />);
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    expect(shell?.textContent).toContain("my-app");
    expect(shell?.textContent).not.toContain("High");
    expect(shell?.textContent).not.toContain("Ask");
    expect(shell?.textContent).not.toContain("Worktree");
    const highBtn = screen.getByRole("button", { name: "High" });
    const askBtn = screen.getByRole("button", { name: "Ask" });
    expect(highBtn).not.toBeNull();
    expect(askBtn).not.toBeNull();
    // Ask berada dalam baris justify-between di kanan bawah kontainer
    const bottomRow = askBtn.closest("div.justify-between");
    expect(bottomRow).not.toBeNull();
    expect(bottomRow?.contains(highBtn)).toBe(true);
    expect(screen.queryByRole("button", { name: /Worktree/i })).toBeNull();

    // Dropdown Effort dan Ask terbuka ke BAWAH (top-full) secara default
    fireEvent.click(highBtn);
    const effortDialog = screen.getByRole("dialog", { name: /effort/i });
    expect(effortDialog.className).toContain("top-full");
    expect(effortDialog.className).not.toContain("bottom-full");

    fireEvent.click(askBtn);
    const modeDialog = screen.getByRole("dialog", { name: /Mode/i });
    expect(modeDialog.className).toContain("top-full");
    expect(modeDialog.className).not.toContain("bottom-full");
  });

  it("Side Panel (Inspector) bergaya Antigravity: tanpa tab statis Diff/Preview/Logs/Undo, dengan launcher & tab dinamis", () => {
    useStore.setState({ inspectorTab: "home" });
    render(<Inspector />);
    // Tidak ada tab statis Diff, Preview, Logs, Undo di tab bar
    expect(screen.queryByRole("tab", { name: "Diff" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Preview" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Logs" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Undo" })).toBeNull();

    // Halaman launcher menampilkan search/URL bar, aksi cepat, dan 3 section
    expect(screen.getByPlaceholderText("Search or enter a URL")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Review/i })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Open File" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Terminal" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Browser" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Side Question" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Plugins" })).not.toBeNull();
    expect(screen.getByText("Artifacts")).not.toBeNull();
    expect(screen.getByText("Side Questions")).not.toBeNull();
    expect(screen.getByText("Background Tasks")).not.toBeNull();

    // Klik Open File membuka tab dinamis, dan klik + kembali ke launcher
    fireEvent.click(screen.getByRole("button", { name: "Open File" }));
    expect(screen.getByRole("tab", { name: /Files/i })).not.toBeNull();
    const plusBtn = screen.getByLabelText("New panel tab");
    expect(plusBtn.className).toContain("bg-transparent");
    expect(plusBtn.className).not.toContain("bg-elev");
    fireEvent.click(plusBtn);
    expect(screen.getByPlaceholderText("Search or enter a URL")).not.toBeNull();

    // Ikon tutup Right Side Panel menggunakan pane kanan terisi (filled)
    const closeBtn = screen.getByLabelText("Close side panel");
    expect(closeBtn.querySelector('[data-panel-filled="true"]')).not.toBeNull();
  });

  it("menyelaraskan redesign Figma: ikon sidebar terisi, StatusBar tanpa model di tengah, bubble user rata kanan, header Colony, dan sesi 2 baris", () => {
    useStore.setState({
      sidebarOpen: true,
      inspectorOpen: false,
      activeSessionId: "sess-1",
      newSessionOptions: { cwd: "/home/dkaary/ai-short", model: "top-models[1m]" },
      routerStatus: {
        online: true,
        baseUrl: "http://127.0.0.1:20128",
        latencyMs: 12,
        tokenConfigured: true,
        aliases: { opus: "top-models[1m]" },
      },
      sessions: [
        {
          sessionId: "sess-1",
          title: "Refactor auth middleware",
          cwd: "/home/dkaary/ai-short",
          status: "idle",
          updatedLabel: "2m ago",
          model: "top-models[1m]",
        },
      ],
      timelines: {
        "sess-1": [
          {
            id: "u1",
            kind: "user",
            text: "tes'",
          },
          {
            id: "t0",
            kind: "tool",
            toolUseId: "tool-0",
            name: "Read",
            input: { file_path: "/home/dkaary/ai-short/src/Composer.tsx" },
            status: "done",
            durationMs: 18,
            result: "export function Composer() {}",
          },
          {
            id: "t1",
            kind: "tool",
            toolUseId: "tool-1",
            name: "Edit",
            input: {
              file_path: "src/middleware/auth.ts",
              additions: 18,
              deletions: 7,
              old_string: "return oldFn();",
              new_string: "return newFn();",
            },
            status: "done",
            durationMs: 42,
          },
          {
            id: "t2",
            kind: "tool",
            toolUseId: "tool-2",
            name: "Bash",
            input: {
              description: "Build HTML preview of the logo concepts",
              command: "mkdir -p /tmp/preview && python3 build.py",
            },
            status: "done",
            durationMs: 120,
            result: "preview built",
          },
          {
            id: "a1",
            kind: "text",
            text: "Updated verifyAccessToken().",
            model: "top-models[1m]",
          },
        ],
      },
    });

    // 1. Sidebar: ikon left pane filled + kartu sesi 2 baris
    const { container: sbContainer } = render(<Sidebar />);
    const sbToggle = screen.getByLabelText(/Toggle sidebar/i);
    expect(sbToggle.querySelector('[data-panel-filled="true"]')).not.toBeNull();
    expect(sbContainer.textContent).toContain("Refactor auth middleware");
    expect(sbContainer.textContent).toContain("ai-short · 2m ago");
    cleanup();

    // 2. StatusBar: tidak ada nama model di tengah
    const { container: statusContainer } = render(<StatusBar />);
    expect(statusContainer.textContent).toContain("9Router Ready");
    expect(statusContainer.textContent).not.toContain("top-models[1m]");
    cleanup();

    // 3. Timeline: bubble user pas dengan isi (w-fit) rata kanan, header Colony, dan proses tool 3 tingkat
    render(<Timeline />);
    const userMsg = screen.getByText("tes'");
    expect(userMsg.className).toContain("text-left");
    const bubbleBox = userMsg.parentElement;
    expect(bubbleBox?.className).toContain("w-fit");
    expect(userMsg.closest("div.items-end")).not.toBeNull();
    expect(screen.getByText("Colony")).not.toBeNull();
    expect(screen.queryByText("Claude")).toBeNull();

    // Level 1 (default): 1 baris ringkasan hening, langkah detail & kode belum tampil
    const summaryBtn = screen.getByRole("button", {
      name: /Edited 1 file, read 1 file, ran 1 command/i,
    });
    expect(summaryBtn).not.toBeNull();
    expect(screen.queryByText("Build HTML preview of the logo concepts")).toBeNull();
    expect(screen.queryByText(/python3 build\.py/)).toBeNull();

    // Level 2 (klik ringkasan): daftar langkah ringkas tampil, kode penuh masih tersembunyi
    fireEvent.click(summaryBtn);
    const bashStepBtn = screen.getByRole("button", {
      name: /Build HTML preview of the logo concepts/i,
    });
    expect(bashStepBtn).not.toBeNull();
    expect(screen.getByText("+18 −7")).not.toBeNull();
    expect(screen.queryByText(/python3 build\.py/)).toBeNull();

    // Level 3 (klik langkah): tampilkan kode perintah & output penuh
    fireEvent.click(bashStepBtn);
    expect(screen.getByText(/mkdir -p \/tmp\/preview && python3 build\.py/)).not.toBeNull();
    expect(screen.getByText("preview built")).not.toBeNull();
  });

  it("banner Cari Skill di GitHub hanya muncul pada tugas teknis khusus dan bisa ditutup dengan tombol X", () => {
    const prevBridge = window.claudeGuiDesktop;
    Object.defineProperty(window, "claudeGuiDesktop", {
      configurable: true,
      writable: true,
      value: { token: "tok", apiBaseUrl: "http://127.0.0.1:4317" },
    });
    try {
      localStorage.removeItem("colony-skill-discovery-dismissed-until");
    } catch {
      // ignore
    }

    try {
      // Prompt singkat/kasual -> banner TIDAK muncul meski suggestDiscovery=true
      useStore.setState({
        activeSessionId: "sess-skill",
        sessions: [
          {
            sessionId: "sess-skill",
            title: "tes",
            cwd: "/home/dkaary/my-app",
            status: "idle",
            updatedLabel: "now",
          },
        ],
        sessionSkillState: {
          sessionId: "sess-skill",
          autoSelectEnabled: true,
          feedbackCount: 0,
          forcedSkill: null,
          rejectedSkills: [],
          activeSelection: {
            skillName: null,
            reason: "No match",
            score: 0,
            method: "none",
            noMatch: true,
            suggestDiscovery: true,
            tokensLoaded: 0,
            tokenBudget: 4000,
            candidates: [],
            taskQuery: "tes coba cek ini sebentar",
          },
        },
      });
      render(<Composer />);
      expect(screen.queryByText("Cari Skill di GitHub")).toBeNull();
      cleanup();

      // Tugas teknis/workflow khusus -> banner muncul dengan tombol X dan menghilang setelah diklik
      useStore.setState({
        sessionSkillState: {
          sessionId: "sess-skill",
          autoSelectEnabled: true,
          feedbackCount: 0,
          forcedSkill: null,
          rejectedSkills: [],
          activeSelection: {
            skillName: null,
            reason: "No match",
            score: 0,
            method: "none",
            noMatch: true,
            suggestDiscovery: true,
            tokensLoaded: 0,
            tokenBudget: 4000,
            candidates: [],
            taskQuery: "Buatkan pipeline deploy Docker dan Kubernetes lengkap untuk produksi",
          },
        },
      });
      render(<Composer />);
      expect(screen.getByText("Cari Skill di GitHub")).not.toBeNull();
      const closeBtn = screen.getByLabelText("Tutup saran cari skill");
      fireEvent.click(closeBtn);
      expect(screen.queryByText("Cari Skill di GitHub")).toBeNull();
    } finally {
      Object.defineProperty(window, "claudeGuiDesktop", {
        configurable: true,
        writable: true,
        value: prevBridge,
      });
      try {
        localStorage.removeItem("colony-skill-discovery-dismissed-until");
      } catch {
        // ignore
      }
    }
  });

  it("Timeline langsung menampilkan Thinking… saat pesan baru dikirim dan tidak pernah menampilkan Thought for 0.0s", () => {
    // 1. Sesi baru mulai running setelah pesan user dikirim -> langsung muncul Thinking…
    useStore.setState({
      activeSessionId: "sess-think",
      sessions: [
        {
          sessionId: "sess-think",
          title: "Tes thinking",
          cwd: "/home/dkaary/ai-short",
          status: "running",
          updatedLabel: "now",
          model: "top-models[1m]",
        },
      ],
      timelines: {
        "sess-think": [{ id: "u-think", kind: "user", text: "halo" }],
      },
    });
    render(<Timeline />);
    expect(screen.getByText(/Thinking…/)).not.toBeNull();
    cleanup();

    // 2. Thinking selesai dengan durationMs=0/undefined -> tidak menampilkan 0.0s; dengan durationMs=2400 -> Thought for 2.4s
    useStore.setState({
      sessions: [
        {
          sessionId: "sess-think",
          title: "Tes thinking",
          cwd: "/home/dkaary/ai-short",
          status: "idle",
          updatedLabel: "now",
          model: "top-models[1m]",
        },
      ],
      timelines: {
        "sess-think": [
          { id: "u-think", kind: "user", text: "halo" },
          { id: "th-zero", kind: "thinking", text: "plan A", done: true, durationMs: 0 },
          { id: "th-real", kind: "thinking", text: "plan B", done: true, durationMs: 2400 },
        ],
      },
    });
    render(<Timeline />);
    expect(screen.queryByText(/0\.0s/)).toBeNull();
    expect(screen.getByText("Thought")).not.toBeNull();
    expect(screen.getByText("Thought for 2.4s")).not.toBeNull();
  });
});
