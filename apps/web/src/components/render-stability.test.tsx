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
  it("App tanpa TopBar, memiliki Colony + toggle sidebar, toggle Side Panel melayang, resize handle, dan animasi panel", () => {
    useStore.setState({ sidebarOpen: true, inspectorOpen: true });
    const { container } = render(<App />);
    expect(container.querySelector("header")).toBeNull();
    expect(screen.getAllByText("Colony").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText(/Toggle side panel/i)).not.toBeNull();
    expect(screen.getByLabelText("Close side panel")).not.toBeNull();
    expect(screen.getByRole("separator", { name: "Resize left sidebar" })).not.toBeNull();
    expect(screen.getByRole("separator", { name: "Resize side panel" })).not.toBeNull();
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
    fireEvent.click(screen.getByLabelText("New panel tab"));
    expect(screen.getByPlaceholderText("Search or enter a URL")).not.toBeNull();
  });
});
