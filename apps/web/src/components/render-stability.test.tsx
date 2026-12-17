// @vitest-environment jsdom
/**
 * Test mount pertama (React #185): Timeline dan Composer harus selesai
 * mount tanpa render loop saat activeSessionId belum punya entri di
 * timelines/attachments (fallback selector harus referensi stabil).
 *
 * Environment jsdom hanya untuk file ini; konfigurasi global tidak diubah.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App, { CommandPalette } from "../App";
import { client, useStore } from "../store/useStore";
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
    projectPagePath: null,
    projectsPageOpen: false,
    toolPage: null,
    swarmBoardOpen: false,
    welcomeGreeting: { status: "ready", text: "Siap berkarya?" },
    sessionContext: null,
    usageSummary: null,
    locale: "en",
    commandPaletteOpen: false,
    pinnedSessionIds: [],
    unreadSessionIds: [],
    newSessionOptions: { cwd: "/home/dkaary/my-app" },
    artifactsBySession: {},
    selectedFile: null,
    fileTree: null,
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
  try {
    localStorage.removeItem("colony-model-efforts");
  } catch {
    // localStorage unavailable
  }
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

  it("Timeline tetap di pesan terakhir saat viewport mengecil, tetapi tidak menarik pembaca pesan lama", () => {
    let notifyResize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      disconnect = disconnect;
    });
    try {
      const { container, unmount } = render(<Timeline />);
      const viewport = container.querySelector(".overflow-y-auto") as HTMLElement;
      let height = 600;
      Object.defineProperties(viewport, {
        scrollHeight: { configurable: true, get: () => 1200 },
        clientHeight: { configurable: true, get: () => height },
      });
      viewport.scrollTop = 600;
      fireEvent.scroll(viewport);
      height = 400;
      notifyResize();
      expect(viewport.scrollTop).toBeGreaterThanOrEqual(800);
      // Jangan mengubah posisi pengguna yang sedang membaca pesan lama.
      viewport.scrollTop = 200;
      fireEvent.scroll(viewport);
      height = 300;
      notifyResize();
      expect(viewport.scrollTop).toBe(200);
      unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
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

    // Header kiri (ikon + teks Colony) stationary seperti toggle kanan:
    // di luar <main> & .panel-shell, tanpa animasi opacity, posisi tetap.
    const stationarySidebarHeader = container.querySelector('[data-stationary-sidebar-header="true"]');
    expect(stationarySidebarHeader).not.toBeNull();
    expect(stationarySidebarHeader?.closest("main")).toBeNull();
    expect(stationarySidebarHeader?.closest(".panel-shell")).toBeNull();
    expect(stationarySidebarHeader?.className).not.toContain("transition-opacity");
    expect(stationarySidebarHeader?.className).not.toContain("opacity-0");
    expect(stationarySidebarHeader?.textContent).toContain("Colony");
    // Wordmark diturunkan 3px agar pusat tinggi kapital sejajar pusat ikon panel.
    expect(Array.from(stationarySidebarHeader?.querySelectorAll("span") ?? []).some((s) => s.className.includes("translate-y-[3px]"))).toBe(true);
    const sidebarToggleBtn = screen.getByLabelText(/Toggle sidebar/i);
    expect(stationarySidebarHeader?.contains(sidebarToggleBtn)).toBe(true);
    expect(sidebarToggleBtn.querySelector('[data-panel-filled="true"]')).not.toBeNull();
    fireEvent.click(sidebarToggleBtn);
    expect(sidebarToggleBtn.querySelector('[data-panel-filled="false"]')).not.toBeNull();
    // Elemen yang sama, tetap di tempat yang sama setelah sidebar tertutup.
    expect(container.querySelector('[data-stationary-sidebar-header="true"]')).toBe(stationarySidebarHeader);
    expect(stationarySidebarHeader?.className).not.toContain("opacity-0");
  });

  it("Sidebar dengan hideHeader tidak menggambar header Colony sendiri (dipakai header stationary App)", () => {
    const { container } = render(<Sidebar hideHeader />);
    expect(screen.queryByText("Colony")).toBeNull();
    expect(screen.queryByLabelText(/Toggle sidebar/i)).toBeNull();
    expect(screen.getByLabelText("Sidebar navigation")).not.toBeNull();
    // Spacer setinggi header + jarak ekstra di bawah teks Colony.
    expect(Array.from(container.querySelectorAll("div")).some((d) => d.className.includes("h-[56px]"))).toBe(true);
  });

  it("Sidebar menampilkan header Colony (font-display lebih besar) dan urutan menu New session, Search, Projects, Skills, MCP", () => {
    render(<Sidebar />);
    const title = screen.getByText("Colony");
    expect(title.className).toContain("font-display");
    expect(title.className).toContain("text-[24px]");
    expect(title.className).toContain("translate-y-[3px]");
    expect(screen.getByLabelText(/Toggle sidebar/i)).not.toBeNull();
    const nav = screen.getByLabelText("Sidebar navigation");
    expect(nav).not.toBeNull();
    // Projects adalah item nav berikon Folder seperti Skills/MCP (bukan label seksi).
    const projectsBtn = screen.getByRole("button", { name: "Projects" });
    expect(projectsBtn.querySelector("svg")).not.toBeNull();
    expect(screen.queryByText("PROJECTS")).toBeNull();
    expect(screen.getByRole("button", { name: "Skills" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "MCP" })).not.toBeNull();
    // Jarak antara header Colony dan item nav pertama diperbesar (pb header mobile).
    expect(title.parentElement?.className).toContain("pb-[14px]");
    const newSessionBtn = screen.getByRole("button", { name: "New session" });
    expect(newSessionBtn.className).toContain("bg-transparent");
    expect(newSessionBtn.className).toContain("text-ink");
    expect(newSessionBtn.className).toContain("text-[15px]");
    expect(newSessionBtn.className).not.toContain("primary");
    expect(screen.queryByRole("button", { name: /Start a session/i })).toBeNull();
  });

  it("Projects: item nav berikon membuka halaman daftar proyek; baris proyek membuka halaman proyeknya", () => {
    useStore.setState({
      workspaces: [
        { name: "claude-GUI", path: "/home/dkaary/Documents/Code/claude-GUI", isGit: true, branch: "main" },
        { name: "lain", path: "/tmp/lain", isGit: false },
      ],
      sessions: [
        {
          sessionId: "s1",
          cwd: "/home/dkaary/Documents/Code/claude-GUI",
          title: "Sesi proyek aktif",
          status: "idle",
          updatedLabel: "now",
        },
        {
          sessionId: "s2",
          cwd: "/tmp/lain",
          title: "Sesi proyek lain",
          status: "idle",
          updatedLabel: "now",
        },
      ],
      activeSessionId: "s1",
      toolPage: "skills",
      sidebarOpen: true,
    });
    render(<App />);
    const navEl = screen.getByLabelText("Sidebar navigation");
    // Sidebar hanya punya item Projects berikon (tanpa daftar folder / label PROJECTS).
    const projectsBtn = screen.getByRole("button", { name: "Projects" });
    expect(projectsBtn.querySelector("svg")).not.toBeNull();
    expect(navEl.querySelector('[data-project-list="true"]')).toBeNull();
    expect(Array.from(navEl.querySelectorAll("button")).some((b) => b.textContent?.trim() === "lain")).toBe(false);
    // Urutan nav: New session, Search, Projects, Skills, MCP.
    const navLabels = Array.from(navEl.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(navLabels.indexOf("Projects")).toBeGreaterThan(navLabels.indexOf("Search"));
    expect(navLabels.indexOf("Projects")).toBeLessThan(navLabels.indexOf("Skills"));
    // Klik Projects membuka halaman daftar semua proyek (dan menutup halaman alat).
    fireEvent.click(projectsBtn);
    expect(useStore.getState().projectsPageOpen).toBe(true);
    expect(useStore.getState().toolPage).toBeNull();
    expect(screen.getByRole("heading", { name: "Projects" })).not.toBeNull();
    const mainEl = screen.getByRole("main");
    const rowBtn = (name: string) =>
      Array.from(mainEl.querySelectorAll("button")).find((b) => b.textContent?.includes(name))!;
    expect(rowBtn("lain")).not.toBeUndefined();
    expect(rowBtn("claude-GUI")).not.toBeUndefined();
    expect(mainEl.querySelector('[data-projects-list="true"]')).not.toBeNull();
    // Klik baris "lain" membuka halaman proyeknya.
    fireEvent.click(rowBtn("lain"));
    expect(useStore.getState().projectPagePath).toBe("/tmp/lain");
    expect(useStore.getState().projectsPageOpen).toBe(false);
    expect(screen.getByRole("heading", { name: "lain" })).not.toBeNull();
    expect(screen.getByText("/tmp/lain")).not.toBeNull();
    // Halaman proyek hanya memuat sesi proyek itu, bukan sesi proyek lain.
    expect(Array.from(mainEl.querySelectorAll("button")).some((b) => b.textContent?.includes("Sesi proyek lain"))).toBe(true);
    expect(Array.from(mainEl.querySelectorAll("button")).some((b) => b.textContent?.includes("Sesi proyek aktif"))).toBe(false);
    // Klik sesi di halaman proyek membukanya dan menutup halaman.
    const pageSessionBtn = Array.from(screen.getByRole("main").querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Sesi proyek lain"),
    );
    fireEvent.click(pageSessionBtn!);
    expect(useStore.getState().activeSessionId).toBe("s2");
    expect(useStore.getState().projectPagePath).toBeNull();
    expect(screen.queryByRole("heading", { name: "lain" })).toBeNull();
    // Kembali ke daftar proyek, lalu halaman proyek git menampilkan branch-nya.
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(useStore.getState().projectsPageOpen).toBe(true);
    fireEvent.click(rowBtn("claude-GUI"));
    expect(screen.getByRole("heading", { name: "claude-GUI" })).not.toBeNull();
    expect(screen.getByText("main")).not.toBeNull();
  });

  it("startup pertama: langsung Welcome dan klik diblokir sampai greeting ready", async () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi lama", status: "idle", updatedLabel: "now" },
      ],
      // Boot nyata: belum ada sesi aktif -> canvas Welcome (bukan timeline sesi terakhir).
      activeSessionId: "",
      timelines: { s1: [{ kind: "user", id: "u1", text: "halo lama" }] },
      welcomeGreeting: { status: "loading", text: null },
      sidebarOpen: true,
    });
    const { container } = render(<App />);
    // Halaman Welcome + headline Connecting, bukan timeline sesi lama.
    expect(screen.getByText("Connecting to 9Router…")).not.toBeNull();
    expect(screen.queryByText("halo lama")).toBeNull();
    // Blocker menutupi seluruh app sampai greeting ready.
    const blocker = container.querySelector('[data-startup-blocker="true"]');
    expect(blocker).not.toBeNull();
    expect(blocker?.className).toContain("fixed");
    // Greeting ready: blocker hilang, tetap di Welcome.
    useStore.setState({ welcomeGreeting: { status: "ready", text: "Siap berkarya?" } });
    await waitFor(() => expect(container.querySelector('[data-startup-blocker="true"]')).toBeNull());
    expect(screen.getByText("Siap berkarya?")).not.toBeNull();
  });

  it("startup: greeting gagal/tanpa teks tidak mengunci app selamanya (blocker lepas setelah timeout, Welcome tetap Connecting)", async () => {
    vi.useFakeTimers();
    try {
      useStore.setState({
        sessions: [],
        activeSessionId: "",
        timelines: {},
        welcomeGreeting: { status: "error", text: null, error: "9Router tidak dapat dijangkau" },
        sidebarOpen: true,
        newSessionOptions: { cwd: "/tmp/proj-a" },
        drafts: { "__welcome__": "" },
      });
      const { container } = render(<App />);
      expect(container.querySelector('[data-startup-blocker="true"]')).not.toBeNull();
      // Lewati batas startup: blocker harus lepas walau greeting tetap tanpa teks.
      await vi.advanceTimersByTimeAsync(13_000);
      expect(container.querySelector('[data-startup-blocker="true"]')).toBeNull();
      expect(screen.getByText("Connecting to 9Router…")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Skills dan MCP membuka halaman penuh di canvas utama, bukan Pengaturan", () => {
    useStore.setState({ sessions: [], activeSessionId: "", toolPage: null, settingsOpen: false, sidebarOpen: true });
    cleanup();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Skills" }));
    expect(useStore.getState().toolPage).toBe("skills");
    expect(useStore.getState().settingsOpen).toBe(false);
    expect(screen.getByRole("heading", { name: "Skills" })).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "MCP" }));
    expect(useStore.getState().toolPage).toBe("mcp");
    expect(screen.getByRole("heading", { name: "MCP" })).not.toBeNull();

    // Klik lagi item aktif menutup halaman kembali ke chat.
    fireEvent.click(screen.getByRole("button", { name: "MCP" }));
    expect(useStore.getState().toolPage).toBeNull();
    expect(useStore.getState().settingsOpen).toBe(false);
  });

  it("ikon nav sidebar disejajarkan dalam kotak ikon 20px yang sama (sejajar ikon header)", () => {
    render(<Sidebar hideHeader />);
    const navEl = screen.getByLabelText("Sidebar navigation");
    const navButtons = Array.from(navEl.querySelectorAll("button"));
    expect(navButtons).toHaveLength(5);
    const iconBoxes = navButtons.map((b) => b.querySelector('[data-nav-icon="true"]'));
    for (const box of iconBoxes) {
      expect(box).not.toBeNull();
      // Semua ikon berada di kotak 20x20 dengan perataan center: titik tengah
      // ikon identik walau lebar visual glyph lucide berbeda.
      expect(box!.className).toContain("h-5");
      expect(box!.className).toContain("w-5");
      expect(box!.className).toContain("place-items-center");
    }
    const classNames = new Set(iconBoxes.map((b) => b!.className));
    expect(classNames.size).toBe(1);
    // Padding kiri baris nav menyamakan pusat ikon dengan ikon header stationary.
    for (const b of navButtons) {
      expect(b.className).toContain("pl-2");
    }
  });

  it("container sesi: kartu dua baris judul + folder mono dengan ellipsis vertikal", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi satu", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      workspaces: [
        { name: "proj-a", path: "/tmp/proj-a", isGit: false },
        { name: "proj-b", path: "/tmp/proj-b", isGit: false },
      ],
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<Sidebar hideHeader />);
    const row = container.querySelector('[data-session-row="true"]');
    expect(row).not.toBeNull();
    // Baris dua baris: judul di atas, label folder mono di bawah (tanpa separator "•").
    const title = row!.querySelector('[data-session-title="true"]');
    const project = row!.querySelector('[data-session-project="true"]');
    expect(title?.textContent).toBe("Sesi satu");
    expect(project?.textContent).toBe("proj-a");
    expect(project?.className).toContain("font-mono");
    expect(row!.textContent).not.toContain("•");
    // Ellipsis vertikal (3 titik) di kanan, bukan horizontal.
    const trigger = row!.querySelector('[aria-haspopup="menu"]');
    expect(trigger).not.toBeNull();
    expect(trigger!.querySelectorAll("circle").length).toBe(3);
    expect((trigger as HTMLElement).parentElement?.className ?? "").not.toContain("opacity-0");
    fireEvent.click(trigger!);
    expect(screen.getByRole("menu")).not.toBeNull();
    for (const label of ["Mark as unread", "Pin", "Rename", "Add to project", "Delete"]) {
      expect(screen.getByRole("menuitem", { name: label })).not.toBeNull();
    }
    expect(screen.queryByText(/Archive|Arsipkan|Move to section|Pindahkan ke bagian/)).toBeNull();
  });

  it("container sesi: titik tiga hanya muncul saat hover/fokus dan pada sesi aktif; jarak antar sesi rapat", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi aktif", status: "idle", updatedLabel: "now" },
        { sessionId: "s2", cwd: "/tmp/proj-b", title: "Sesi lain", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      workspaces: [
        { name: "proj-a", path: "/tmp/proj-a", isGit: false },
        { name: "proj-b", path: "/tmp/proj-b", isGit: false },
      ],
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<Sidebar hideHeader />);
    const rows = container.querySelectorAll('[data-session-row="true"]');
    expect(rows).toHaveLength(2);
    // Jarak antar kartu rapat: gap list 0.5 dan padding vertikal kartu kecil.
    const list = rows[0]!.parentElement;
    expect(list?.className).toContain("space-y-0.5");
    for (const row of Array.from(rows)) {
      expect(row.className).toContain("py-[6px]");
      expect(row.className).not.toContain("min-h-[54px]");
      expect(row.className).not.toContain("py-[9px]");
    }
    // Sesi aktif: titik tiga terlihat tanpa hover.
    const activeTrigger = rows[0]!.querySelector('[aria-haspopup="menu"]');
    expect((activeTrigger as HTMLElement).parentElement?.className ?? "").not.toContain("opacity-0");
    // Sesi tidak aktif: titik tiga tersembunyi sampai hover/fokus baris.
    const inactiveWrap = (rows[1]!.querySelector('[aria-haspopup="menu"]') as HTMLElement).parentElement;
    expect(inactiveWrap?.className).toContain("opacity-0");
    expect(inactiveWrap?.className).toContain("group-hover:opacity-100");
    expect(inactiveWrap?.className).toContain("group-focus-within:opacity-100");
  });

  it("bottom bar dihapus: App tanpa footer status / 9Router Ready (konteks hanya di indikator pojok kanan atas)", () => {
    useStore.setState({
      sidebarOpen: true,
      inspectorOpen: false,
      sessionContext: {
        sessionId: "s1",
        estimatedTokens: 12000,
        contextBudget: 64000,
        usagePct: 19,
        compactionCount: 0,
        loopAlert: null,
        lastVerification: null,
      },
      routerStatus: { online: true, baseUrl: "http://127.0.0.1:20128", latencyMs: 12, tokenConfigured: true, aliases: {} },
    });
    const { container } = render(<App />);
    expect(container.querySelector("footer")).toBeNull();
    expect(container.textContent).not.toContain("9Router Ready");
    // Tanpa spacer bawah: footer profil sidebar menempel ke tepi bawah window
    // (sebelumnya pita canvas 10px membuat footer tampak melayang).
    expect(container.querySelector('[data-bottom-spacer="true"]')).toBeNull();
    // Indikator konteks pojok kanan atas tetap ada sebagai satu-satunya permukaan konteks.
    expect(container.querySelector('[data-context-token-indicator="true"]')).not.toBeNull();
  });

  it("New Session di sidebar hanya membuka draft: tidak membuat sesi sampai pesan pertama dikirim", async () => {
    const { client } = await import("../store/useStore");
    const startSpy = vi.spyOn(client, "startSession").mockResolvedValue({ sessionId: "s-baru", cwd: "/tmp/proj-a" });
    useStore.setState({
      sidebarOpen: true,
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi lama", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [{ kind: "user", id: "u1", text: "halo" }] },
      newSessionOptions: { cwd: "/tmp/proj-a" },
    });
    render(<Sidebar hideHeader />);
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(startSpy).not.toHaveBeenCalled();
    expect(useStore.getState().activeSessionId).toBe("");
    expect(useStore.getState().sessions.map((s) => s.sessionId)).toEqual(["s1"]);
    startSpy.mockRestore();
  });

  it("chat room: konten tenggelam dengan fade di 10px atas viewport chat (di bawah header)", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi fade", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: {
        s1: [
          { kind: "user", id: "u1", text: "halo" },
          { kind: "text", id: "t1", text: "jawaban" },
        ],
      },
    });
    const { container } = render(<Timeline />);
    const fade = container.querySelector('[data-chat-top-fade="true"]');
    expect(fade).not.toBeNull();
    expect(fade!.className).toContain("h-[10px]");
    expect(fade!.className).toContain("top-0");
    expect(fade!.className).not.toContain("bottom-0");
    expect(fade!.className).toContain("pointer-events-none");
    expect((fade as HTMLElement).style.background).toContain("linear-gradient(to bottom, var(--bg-app), transparent)");
    // Fade bawah milik App (terpasang di atas tepi composer);
    // Timeline hanya punya fade atas.
    expect(container.querySelector('[data-chat-bottom-fade="true"]')).toBeNull();
  });

  it("chat room: composer melayang di atas area chat dengan fade dan padding aman", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi fade", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: {
        s1: [
          { kind: "user", id: "u1", text: "halo" },
          { kind: "text", id: "t1", text: "jawaban" },
        ],
      },
    });
    const { container } = render(<App />);
    expect(container.querySelector('[data-bottom-spacer="true"]')).toBeNull();
    const shell = container.querySelector(".composer-shell")!;
    const dock = shell.closest('[data-chat-composer-dock="true"]') as HTMLElement;
    expect(dock).not.toBeNull();
    // Composer melayang: dock tidak mengambil ruang di flex column.
    expect(dock.classList.contains("absolute")).toBe(true);
    expect(dock.classList.contains("bottom-0")).toBe(true);
    expect(dock.classList.contains("pointer-events-none")).toBe(true);
    expect(dock.classList.contains("shrink-0")).toBe(false);
    const room = container.querySelector('[data-chat-room="true"]') as HTMLElement;
    expect(room).not.toBeNull();
    expect(dock.parentElement).toBe(room);
    expect(room.classList.contains("relative")).toBe(true);
    expect(room.classList.contains("flex-col")).toBe(true);
    // Area scroll mengisi penuh tinggi kolom dan berada di room yang sama.
    const viewport = container.querySelector('[data-chat-scroll="true"]') as HTMLElement;
    expect(viewport).not.toBeNull();
    expect(viewport.classList.contains("overflow-y-auto")).toBe(true);
    expect(viewport.closest('[data-chat-room="true"]')).toBe(room);
    // Padding bawah = tinggi composer + inset 16px + jarak aman 24px,
    // supaya pesan terakhir tidak tertutup.
    const content = container.querySelector('[data-chat-scroll-content="true"]') as HTMLElement;
    expect(content.style.paddingBottom).toContain("calc(var(--composer-h");
    expect(content.style.paddingBottom).toContain("16px + 24px");
    // Overlay fade: pointer-events none, menutup composer + gap bawah, gradasi
    // selesai tepat di dasar jarak aman supaya pesan terakhir tidak ikut pudar.
    const fade = container.querySelector('[data-chat-bottom-fade="true"]') as HTMLElement;
    expect(fade).not.toBeNull();
    expect(fade.classList.contains("pointer-events-none")).toBe(true);
    expect(fade.classList.contains("absolute")).toBe(true);
    expect(fade.classList.contains("bottom-0")).toBe(true);
    expect(fade.style.height).toContain("calc(var(--composer-h");
    expect(fade.style.height).toContain("40px");
    expect(fade.style.background).toContain("linear-gradient(to bottom, transparent 0px, var(--bg-app) 24px)");
    // Tanpa bar solid atau garis di atas composer: hanya gradasi.
    expect(fade.className).not.toContain("border");
    expect(fade.style.backgroundColor).toBe("");
    // Slot composer mendapat ref untuk mengukur tinggi ke --composer-h.
    expect(container.querySelector('[data-chat-composer-slot="true"]')).not.toBeNull();
  });

  it("chat room: tombol bulat scroll ke bawah hanya muncul saat pembaca di atas", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi scroll", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: {
        s1: [
          { kind: "user", id: "u1", text: "halo" },
          { kind: "text", id: "t1", text: "jawaban" },
        ],
      },
    });
    const { container } = render(<Timeline />);
    const viewport = container.querySelector('[data-chat-scroll="true"]') as HTMLElement;
    let scrollTop = 0;
    Object.defineProperties(viewport, {
      scrollHeight: { configurable: true, get: () => 1200 },
      clientHeight: { configurable: true, get: () => 600 },
      scrollTop: {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
        },
      },
    });
    fireEvent.scroll(viewport);
    const button = container.querySelector('[data-chat-scroll-bottom="true"]') as HTMLElement;
    expect(button).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBeTruthy();
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", { configurable: true, value: scrollTo });
    fireEvent.click(button);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    scrollTop = 600;
    fireEvent.scroll(viewport);
    expect(container.querySelector('[data-chat-scroll-bottom="true"]')).toBeNull();
  });

  it("room chat: top bar berisi judul sesi dengan warna menyatu background canvas", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi topbar", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: {
        s1: [
          { kind: "user", id: "u1", text: "halo" },
          { kind: "text", id: "t1", text: "jawaban" },
        ],
      },
    });
    const { container } = render(<App />);
    const topbar = container.querySelector('[data-chat-topbar="true"]');
    expect(topbar).not.toBeNull();
    expect(topbar!.textContent).toContain("Sesi topbar");
    expect(topbar!.className).toContain("h-11");
    expect((topbar as HTMLElement).style.backgroundColor).toContain("var(--bg-app)");
    // Composer melayang di atas area chat, tidak mengambil ruang flex.
    const composerShell = container.querySelector(".composer-shell");
    const dock = composerShell?.closest('[data-chat-composer-dock="true"]');
    expect(dock?.classList.contains("absolute")).toBe(true);
    expect(dock?.classList.contains("bottom-0")).toBe(true);
    expect(dock?.classList.contains("shrink-0")).toBe(false);
  });

  it("top bar kiri menampilkan jumlah token hari ini, bukan token konteks sesi", () => {
    useStore.setState({
      sessions: [{ sessionId: "s1", cwd: "/tmp/proj-a", title: "Token harian", status: "idle", updatedLabel: "now" }],
      activeSessionId: "s1",
      timelines: { s1: [{ kind: "user", id: "u1", text: "halo" }] },
      usageSummary: {
        date: "2026-12-16",
        today: { inputTokens: 120_000, outputTokens: 42_000, requests: 12 },
        bySession: {}, byModel: {}, byProvider: {},
        limits: { dailySoftTokenLimit: 0, dailyHardTokenLimit: 0, dailySoftRequestLimit: 0, dailyHardRequestLimit: 0 },
        softLimitReached: false, hardLimitReached: false,
      },
    });
    const { container } = render(<App />);
    const tokens = container.querySelector('[data-chat-topbar-tokens="true"]');
    expect(tokens?.textContent).toContain("162k");
    expect(tokens?.textContent).toContain("tokens");
    expect(tokens?.getAttribute("title")).toContain("today");
    expect(tokens?.getAttribute("title")).toContain("162,000");
    expect(tokens?.closest('[data-chat-topbar="true"]')).not.toBeNull();
    expect(tokens?.className).toContain("left-6");
  });

  it("footer turn: aksi Copy/Retry/Fork hanya tampil saat hover turn; durasi format mnt-dtk dan model ikut tampil", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi footer", status: "idle", updatedLabel: "now", model: "top-models" },
      ],
      activeSessionId: "s1",
      timelines: {
        s1: [
          { kind: "user", id: "u1", text: "Halo" },
          { kind: "text", id: "t1", text: "Jawaban", model: "meta/muse-ember-1.1:free" },
          {
            kind: "result",
            id: "r1",
            durationMs: 450_000,
            inputTokens: 21_200,
            outputTokens: 152,
            isError: false,
            permissionDenials: [],
          },
        ],
      },
    });
    const { container } = render(<Timeline />);
    // Durasi panjang diformat menit-detik (bukan 450.0s), model turn ikut di footer.
    expect(container.textContent).toContain("7m 30s");
    expect(container.textContent).not.toContain("450.0s");
    expect(container.querySelector('[data-result-model="true"]')?.textContent).toBe("meta/muse-ember-1.1:free");
    // Aksi turn hanya muncul saat hover turn (named group), urutan Copy → Retry → Fork.
    const turn = container.querySelector(".group\\/turn");
    expect(turn).not.toBeNull();
    const actions = container.querySelector('[data-result-actions="true"]');
    expect(actions).not.toBeNull();
    expect(actions!.className).toContain("opacity-0");
    expect(actions!.className).toContain("group-hover/turn:opacity-100");
    expect(actions!.className).toContain("group-focus-within/turn:opacity-100");
    const labels = Array.from(actions!.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(labels).toEqual(["Copy", "Retry", "Fork"]);
    // Hover menarget seluruh turn: turn membungkus pesan user sampai footer result.
    expect(turn!.contains(actions)).toBe(true);
    expect(turn!.textContent).toContain("Halo");
  });

  it("sidebar: tombol Cari membuka popup pencarian tengah (bukan filter inline)", () => {
    useStore.setState({
      locale: "id",
      commandPaletteOpen: false,
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi satu", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "",
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    render(<Sidebar hideHeader />);
    const navEl = screen.getByLabelText("Sidebar navigation");
    const searchBtn = Array.from(navEl.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Cari"),
    );
    expect(searchBtn).toBeDefined();
    fireEvent.click(searchBtn!);
    expect(useStore.getState().commandPaletteOpen).toBe(true);
    // Tidak ada lagi input filter inline di sidebar.
    expect(screen.queryByPlaceholderText("Cari sesi…")).toBeNull();
    expect(screen.queryByPlaceholderText(/Cari sesi atau proyek/)).toBeNull();
  });

  it("popup pencarian: tab Semua/Sesi/Proyek, Enter membuka sesi, klik proyek membuka halamannya", () => {
    useStore.setState({
      locale: "id",
      commandPaletteOpen: true,
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Fitur AI coding agent", status: "idle", updatedLabel: "now" },
        { sessionId: "s2", cwd: "/tmp/proj-b", title: "CapCut versi Linux Mint", status: "idle", updatedLabel: "now" },
      ],
      workspaces: [
        { name: "proj-a", path: "/tmp/proj-a", isGit: false },
        { name: "proj-b", path: "/tmp/proj-b", isGit: false },
      ],
      activeSessionId: "",
      projectPagePath: null,
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<CommandPalette />);
    expect(container.querySelector('[data-search-palette="true"]')).not.toBeNull();
    // Tab ala gambar: Semua / Sesi / Proyek; default Semua menampilkan sesi + proyek + aksi Sesi Baru.
    expect(screen.getByRole("tab", { name: "Semua" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Sesi" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "Proyek" })).toBeDefined();
    expect(container.textContent).toContain("Fitur AI coding agent");
    expect(container.textContent).toContain("proj-a");
    expect(container.textContent).toContain("Sesi baru");

    // Tab Proyek: hanya baris proyek.
    fireEvent.click(screen.getByRole("tab", { name: "Proyek" }));
    expect(container.textContent).not.toContain("Fitur AI coding agent");
    expect(container.textContent).toContain("proj-b");

    // Klik proyek membuka halaman proyek itu.
    fireEvent.click(screen.getByText("proj-a"));
    expect(useStore.getState().projectPagePath).toBe("/tmp/proj-a");
    expect(useStore.getState().commandPaletteOpen).toBe(false);
  });

  it("popup pencarian: ketik memfilter, panah + Enter membuka sesi terpilih dan menutup popup", async () => {
    useStore.setState({
      locale: "id",
      commandPaletteOpen: true,
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Fitur AI coding agent", status: "idle", updatedLabel: "now" },
        { sessionId: "s2", cwd: "/tmp/proj-b", title: "CapCut versi Linux Mint", status: "idle", updatedLabel: "now" },
      ],
      workspaces: [{ name: "proj-a", path: "/tmp/proj-a", isGit: false }],
      activeSessionId: "",
      projectPagePath: null,
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<CommandPalette />);
    const input = screen.getByPlaceholderText(/Cari sesi atau proyek/);
    fireEvent.change(input, { target: { value: "capcut" } });
    expect(container.textContent).toContain("CapCut versi Linux Mint");
    expect(container.textContent).not.toContain("Fitur AI coding agent");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useStore.getState().activeSessionId).toBe("s2");
    expect(useStore.getState().commandPaletteOpen).toBe(false);
  });

  it("container sesi: ikon rename/delete diganti menu titik tiga tanpa Arsipkan/Pindahkan ke bagian", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi satu", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      workspaces: [
        { name: "proj-a", path: "/tmp/proj-a", isGit: false },
        { name: "proj-b", path: "/tmp/proj-b", isGit: false },
      ],
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<Sidebar hideHeader />);
    // Ikon rename/delete lama tidak lagi tampil sebagai tombol tersendiri.
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    const trigger = container.querySelector('[aria-haspopup="menu"]');
    expect(trigger).not.toBeNull();
    // Kartu dua baris judul + folder; tombol titik tiga selalu terlihat (bukan hanya saat hover).
    expect(container.querySelector('[data-session-row="true"]')?.textContent).toContain("Sesi satu");
    expect(container.querySelector('[data-session-row="true"]')?.textContent).toContain("proj-a");
    expect((trigger as HTMLElement).parentElement?.className ?? "").not.toContain("opacity-0");
    fireEvent.click(trigger!);
    expect(screen.getByRole("menu")).not.toBeNull();
    for (const label of ["Mark as unread", "Pin", "Rename", "Add to project", "Delete"]) {
      expect(screen.getByRole("menuitem", { name: label })).not.toBeNull();
    }
    expect(screen.queryByText(/Archive|Arsipkan|Move to section|Pindahkan ke bagian/)).toBeNull();
  });

  it("menu sesi: Pin menaikkan sesi, Mark as unread menandai, Add to project memindah cwd, Rename membuka editor, Delete menghapus", async () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi pertama", status: "idle", updatedLabel: "now" },
        { sessionId: "s2", cwd: "/tmp/proj-a", title: "Sesi kedua", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      workspaces: [
        { name: "proj-a", path: "/tmp/proj-a", isGit: false },
        { name: "proj-b", path: "/tmp/proj-b", isGit: false },
      ],
      pinnedSessionIds: [],
      unreadSessionIds: [],
    });
    const { container } = render(<Sidebar hideHeader />);
    const currentOrder = () => {
      const text = container.textContent ?? "";
      return ["Sesi pertama", "Sesi kedua"].sort((a, b) => text.indexOf(a) - text.indexOf(b));
    };
    const openMenuFor = (title: string) => {
      const triggers = Array.from(container.querySelectorAll('[aria-haspopup="menu"]'));
      fireEvent.click(triggers[currentOrder().indexOf(title)]!);
    };

    // Menu rapi: wadah lebar konsisten, radius besar, dan item sejajar satu slot ikon.
    openMenuFor("Sesi kedua");
    const menuTidy = screen.getByRole("menu");
    expect(menuTidy.className).toContain("w-[220px]");
    expect(menuTidy.className).toContain("rounded-[14px]");
    expect(menuTidy.querySelectorAll('[data-menu-icon-slot="true"]').length).toBeGreaterThanOrEqual(4);

    // Pin menaikkan sesi ke atas daftar (menu masih terbuka dari cek kerapian).
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
    expect(useStore.getState().pinnedSessionIds).toContain("s2");
    expect(currentOrder()[0]).toBe("Sesi kedua");

    // Mark as unread menandai sesi dengan titik penanda.
    openMenuFor("Sesi kedua");
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark as unread" }));
    expect(useStore.getState().unreadSessionIds).toContain("s2");
    expect(container.querySelector('[data-unread-dot="true"]')).not.toBeNull();

    // Add to project > proj-b memindah cwd sesi.
    openMenuFor("Sesi kedua");
    fireEvent.click(screen.getByRole("menuitem", { name: "Add to project" }));
    const menuEl = screen.getByRole("menu");
    const projBBtn = Array.from(menuEl.querySelectorAll("button")).find((b) => b.textContent?.includes("proj-b"))!;
    fireEvent.click(projBBtn);
    expect(useStore.getState().sessions.find((s) => s.sessionId === "s2")?.cwd).toBe("/tmp/proj-b");

    // Rename membuka editor inline.
    openMenuFor("Sesi kedua");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const editInput = screen.getByDisplayValue("Sesi kedua");
    fireEvent.keyDown(editInput, { key: "Escape" });

    // Delete menghapus sesi.
    openMenuFor("Sesi kedua");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => {
      expect(useStore.getState().sessions.map((s) => s.sessionId)).not.toContain("s2");
    });
  });

  it("ikon header tidak punya animasi orbit walau sesi running/waiting (animasi dihapus)", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/x", title: "Berjalan", status: "running", updatedLabel: "now" },
        { sessionId: "s2", cwd: "/tmp/y", title: "Menunggu", status: "waiting_approval", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
    });
    const { container } = render(<Sidebar />);
    expect(container.querySelector('[data-colony-orbit="true"]')).toBeNull();
    expect(container.querySelector(".colony-orbit")).toBeNull();
  });

  it("footer kiri bawah menampilkan chip username+avatar, tanpa tombol tema", () => {
    // Fallback sebelum profil termuat: username "user".
    useStore.setState({ userProfile: null });
    const fallback = render(<Sidebar hideHeader />);
    expect(fallback.container.querySelector('[data-user-chip="true"]')?.textContent).toContain("user");
    cleanup();

    useStore.setState({ userProfile: { username: "dkaary" } });
    const { container } = render(<Sidebar hideHeader />);
    const chip = container.querySelector('[data-user-chip="true"]');
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain("dkaary");
    expect(chip?.textContent).toContain("D");
    expect(screen.queryByRole("button", { name: /Light mode/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mode terang/i })).toBeNull();
    // Gear Pengaturan tetap ada.
    expect(screen.getByRole("button", { name: /Settings|Pengaturan/i })).not.toBeNull();
    useStore.setState({ userProfile: null });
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
    // Kebijakan baru: selama greeting pertama belum ready, headline tetap
    // Connecting (bukan Offline), tanpa pesan error dan tanpa Retry.
    useStore.setState({
      welcomeGreeting: {
        status: "error",
        text: null,
        error: "9Router mengembalikan teks greeting kosong",
      },
    });
    render(<Welcome />);
    expect(screen.getByText("Connecting to 9Router…")).not.toBeNull();
    expect(screen.queryByText("9Router Offline")).toBeNull();
    expect(screen.queryByText("9Router mengembalikan teks greeting kosong")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();

    cleanup();
    // Greeting yang sempat ready tetap ditampilkan walau refresh berikutnya gagal.
    useStore.setState({
      welcomeGreeting: {
        status: "error",
        text: "Ready to craft something sharp?",
        error: "9Router tidak dapat dijangkau",
      },
    });
    render(<Welcome />);
    expect(screen.getByText("Ready to craft something sharp?")).not.toBeNull();
    expect(screen.queryByText("Connecting to 9Router…")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("Welcome: chip proyek dari riwayat buka, sejajar No Project, tanpa More", () => {
    useStore.setState({
      workspaces: [
        { name: "proj1", path: "/tmp/proj1", isGit: false },
        { name: "proj2", path: "/tmp/proj2", isGit: false },
        { name: "proj3", path: "/tmp/proj3", isGit: false },
        { name: "proj4", path: "/tmp/proj4", isGit: false },
        { name: "proj5", path: "/tmp/proj5", isGit: false },
      ],
      recentProjects: [],
      sessions: [
        { sessionId: "w1", cwd: "/tmp/proj1", title: "S1", status: "idle", updatedLabel: "3d", lastActivityAt: "2026-12-11T00:00:00.000Z" },
        { sessionId: "w2", cwd: "/tmp/proj2", title: "S2", status: "idle", updatedLabel: "4d", lastActivityAt: "2026-12-10T00:00:00.000Z" },
        { sessionId: "w3", cwd: "/tmp/proj3", title: "S3", status: "idle", updatedLabel: "now", lastActivityAt: "2026-12-14T00:00:00.000Z" },
        { sessionId: "w5", cwd: "/tmp/proj5", title: "S5", status: "idle", updatedLabel: "1d", lastActivityAt: "2026-12-13T00:00:00.000Z" },
      ],
      newSessionOptions: { cwd: "" },
    });
    const { container } = render(<Welcome />);
    const row = container.querySelector('[data-welcome-project-chips="true"]');
    expect(row).not.toBeNull();
    // Baris chip berada setelah kerang Composer di DOM (di bawah baris High).
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    expect(shell!.compareDocumentPosition(row!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No Project dan seluruh chip proyek berada di baris yang sama.
    const noProject = screen.getByRole("button", { name: "No Project" });
    expect(row!.contains(noProject)).toBe(true);
    const chipNames = Array.from(row!.querySelectorAll("button"))
      .map((b) => b.textContent?.trim())
      .filter((t) => t && t !== "No Project");
    // Hanya proyek yang pernah dibuka (punya sesi), urut aktivitas terbaru.
    // proj4 ada di disk tapi belum pernah dibuka, jadi tidak tampil.
    expect(chipNames).toEqual(["proj3", "proj5", "proj1", "proj2"]);
    expect(screen.queryByRole("button", { name: /More/ })).toBeNull();
    // Klik chip memilih proyek itu.
    fireEvent.click(screen.getByRole("button", { name: "proj3" }));
    expect(useStore.getState().newSessionOptions.cwd).toBe("/tmp/proj3");
  });

  it("Welcome: tanpa riwayat buka hanya ada pill No Project, folder di disk tidak dipakai", () => {
    useStore.setState({
      workspaces: [
        { name: "disk-only", path: "/tmp/disk-only", isGit: true, branch: "main" },
      ],
      recentProjects: [],
      sessions: [],
      newSessionOptions: { cwd: "" },
    });
    const { container } = render(<Welcome />);
    const row = container.querySelector('[data-welcome-project-chips="true"]');
    expect(row).not.toBeNull();
    const names = Array.from(row!.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(names).toEqual(["No Project"]);
    expect(screen.queryByRole("button", { name: "disk-only" })).toBeNull();
  });

  it("Welcome: chip proyek ikut urutan riwayat buka meski tanpa sesi", () => {
    useStore.setState({
      workspaces: [
        { name: "b-proj", path: "/tmp/b-proj", isGit: false },
        { name: "a-proj", path: "/tmp/a-proj", isGit: false },
      ],
      recentProjects: ["/tmp/a-proj", "/tmp/b-proj"],
      sessions: [],
      newSessionOptions: { cwd: "" },
    });
    const { container } = render(<Welcome />);
    const row = container.querySelector('[data-welcome-project-chips="true"]');
    const chipNames = Array.from(row!.querySelectorAll("button"))
      .map((b) => b.textContent?.trim())
      .filter((t) => t && t !== "No Project");
    expect(chipNames).toEqual(["a-proj", "b-proj"]);
  });

  it("Composer: menu folder proyek hanya dari riwayat buka, bukan scan disk", () => {
    useStore.setState({
      workspaces: [
        { name: "opened", path: "/tmp/opened", isGit: false },
        { name: "never-opened", path: "/tmp/never-opened", isGit: false },
      ],
      recentProjects: ["/tmp/opened"],
      sessions: [],
      newSessionOptions: { cwd: "" },
    });
    render(<Composer />);
    fireEvent.click(screen.getByRole("button", { name: "No Project" }));
    const dialog = screen.getByRole("dialog", { name: /Pilih folder proyek/i });
    expect(dialog.textContent).toContain("opened");
    expect(dialog.textContent).not.toContain("never-opened");
  });

  it("Composer: proyek di atas, Ask di kiri tombol kirim, model hanya combo tanpa [1m] dan menu ke bawah", () => {
    useStore.setState({
      newSessionOptions: { cwd: "/home/dkaary/ai-short", model: "top-models[1m]" },
      routerModels: {
        aliases: {},
        models: [
          { id: "top-models[1m]", ownedBy: "combo" },
          { id: "beta-models", ownedBy: "combo" },
          { id: "ordinary-model", ownedBy: "gemini" },
        ],
        fetchedAt: "2026-12-15T00:00:00.000Z",
      },
    });
    const { container } = render(<Composer />);
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    // Shell berkonteks stacking z-20 (di atas chips Welcome z-auto di DOM
    // sesudahnya) agar popover model/permission tidak pernah tertimpa chips.
    expect(shell!.className).toContain("z-20");
    expect(container.textContent).toContain("ai-short");
    // Proyek di LUAR container composer: pill proyek tidak berada di dalam
    // .composer-shell, tetapi muncul sesudah shell di dokumen (di bawah composer).
    // Placeholder textarea disesuaikan dengan layout baru di dalam container.
    // Teks [1m] tidak ditampilkan pada pill (id asli tetap tersimpan utuh).
    const modelBtn = screen.getByRole("button", { name: "top-models · High" });
    const folderBtn = screen.getByRole("button", { name: "ai-short" });
    expect(modelBtn.compareDocumentPosition(folderBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Ikon dihapus dari pill model & proyek.
    expect(modelBtn.querySelector(".lucide-cpu")).toBeNull();
    expect(folderBtn.querySelector(".lucide-folder")).toBeNull();
    // Proyek asli berwarna normal (text-ink2), tidak redup seperti No Project.
    expect(folderBtn.className).toContain("text-ink2");
    expect(folderBtn.className).not.toContain("text-ink3");
    // Di luar .composer-shell, tepat sesudah container di urutan dokumen.
    expect(shell?.contains(folderBtn)).toBe(false);
    expect(shell!.compareDocumentPosition(folderBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Placeholder disesuaikan: teks selalu di dalam container, bukan teks lama.
    const textarea = screen.getByLabelText("Message Colony");
    expect(textarea.getAttribute("placeholder")).toBe("Ask anything, @ to mention, / for actions");
    expect(shell?.contains(textarea)).toBe(true);
    expect(shell?.textContent).toContain("Ask");
    expect(shell?.textContent).not.toContain("Worktree");
    // Effort tidak lagi pill terpisah di baris bawah.
    expect(screen.queryByRole("button", { name: "High" })).toBeNull();
    const askBtn = screen.getByRole("button", { name: "Ask" });
    expect(askBtn).not.toBeNull();
    // Ask di dalam container, tepat di KIRI tombol kirim (Send).
    expect(shell?.contains(askBtn)).toBe(true);
    const sendBtn = screen.getByRole("button", { name: "Send" });
    expect(askBtn.compareDocumentPosition(sendBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Worktree/i })).toBeNull();

    // Popover proyek: tidak nembus (solid di atas shell) dan tanpa input path absolut.
    fireEvent.click(folderBtn);
    const projectDialog = screen.getByRole("dialog", { name: "Pilih folder proyek" });
    expect(projectDialog.className).toContain("z-50");
    expect((projectDialog as HTMLElement).style.backgroundColor).not.toBe("");
    expect(container.querySelector("#composer-cwd")).toBeNull();
    expect(projectDialog.textContent).not.toContain("Atau ketik path absolut");
    expect(projectDialog.textContent).toContain("No Project");
    fireEvent.click(folderBtn);

    // Klik pill model: menu dropdown SELALU terbuka ke BAWAH (top-full).
    fireEvent.click(modelBtn);
    const modelDialog = screen.getByRole("dialog", { name: /Pilih model/i });
    expect(modelDialog.className).toContain("top-full");
    expect(modelDialog.className).not.toContain("bottom-full");

    // Hanya model combo yang tampil; model biasa disembunyikan.
    expect(modelDialog.textContent).not.toContain("ordinary-model");
    expect(modelDialog.textContent).not.toContain("[1m]");
    // Search bar dihapus dari popup model.
    expect(screen.queryByPlaceholderText(/Cari model/i)).toBeNull();
    expect(screen.queryByLabelText("Cari model")).toBeNull();
    // Header popup: 9Router Combo dengan jumlah combo yang tampil.
    expect(modelDialog.textContent).toContain("9Router Combo (2)");

    // Hover baris model: Thinking effort muncul sebagai submenu DI SEBELAH kanan menu.
    const modelRow = Array.from(modelDialog.querySelectorAll('[role="option"]')).find((b) =>
      b.textContent?.includes("top-models"),
    );
    expect(modelRow).toBeTruthy();
    // Baris model: nama + effort + chevron. Teks combo di samping effort dihapus.
    expect(modelRow!.textContent).not.toContain("combo");
    expect(modelRow!.textContent).not.toContain("[1m]");
    fireEvent.mouseEnter(modelRow!);
    const effortMenu = screen.getByRole("listbox", { name: /Thinking effort/i });
    expect(effortMenu.className).toContain("left-full");
    // Ikon i di sebelah judul Thinking effort dihapus.
    expect(effortMenu.querySelector(".lucide-info")).toBeNull();
    expect(effortMenu.textContent).toContain("Thinking effort");
    // Flyout sejajar dengan baris yang di-hover (top di-set dari posisi baris).
    expect(effortMenu.style.top).not.toBe("");
    const maxOpt = Array.from(effortMenu.querySelectorAll('[role="option"]')).find(
      (b) => b.textContent?.trim() === "Max",
    );
    expect(maxOpt).toBeTruthy();
    fireEvent.click(maxOpt!);
    // Effort dari submenu diterapkan bersama model yang di-hover.
    expect(useStore.getState().newSessionOptions.model).toBe("top-models[1m]");
    expect(useStore.getState().newSessionOptions.effort).toBe("max");
    expect(screen.getByRole("button", { name: "top-models · Max" })).not.toBeNull();

    // Effort berbeda per combo (FE-only): beta-models tetap High, bukan Max milik top-models.
    fireEvent.click(screen.getByRole("button", { name: "top-models · Max" }));
    const dialog2 = screen.getByRole("dialog", { name: /Pilih model/i });
    const betaRow = Array.from(dialog2.querySelectorAll('[role="option"]')).find((b) =>
      b.textContent?.includes("beta-models"),
    );
    expect(betaRow).toBeTruthy();
    expect(betaRow!.textContent).toContain("High");
    expect(betaRow!.textContent).not.toContain("Max");
    expect(betaRow!.textContent).not.toContain("combo");
    fireEvent.mouseEnter(betaRow!);
    const effortMenu2 = screen.getByRole("listbox", { name: /Thinking effort/i });
    const lowOpt = Array.from(effortMenu2.querySelectorAll('[role="option"]')).find(
      (b) => b.textContent?.trim() === "Low",
    );
    expect(lowOpt).toBeTruthy();
    fireEvent.click(lowOpt!);
    expect(useStore.getState().newSessionOptions.model).toBe("beta-models");
    expect(useStore.getState().newSessionOptions.effort).toBe("low");
    expect(screen.getByRole("button", { name: "beta-models · Low" })).not.toBeNull();

    // Effort top-models tetap Max setelah pindah ke beta-models dan kembali lagi.
    fireEvent.click(screen.getByRole("button", { name: "beta-models · Low" }));
    const dialog3 = screen.getByRole("dialog", { name: /Pilih model/i });
    const topRowAgain = Array.from(dialog3.querySelectorAll('[role="option"]')).find((b) =>
      b.textContent?.includes("top-models"),
    );
    expect(topRowAgain).toBeTruthy();
    expect(topRowAgain!.textContent).toContain("Max");
    // Klik badan baris: model + effort terakhir model itu diterapkan bersama.
    fireEvent.click(topRowAgain!);
    expect(useStore.getState().newSessionOptions.model).toBe("top-models[1m]");
    expect(useStore.getState().newSessionOptions.effort).toBe("max");
    expect(screen.getByRole("button", { name: "top-models · Max" })).not.toBeNull();

    // Dropdown Ask tetap terbuka ke BAWAH (top-full) secara default
    fireEvent.click(askBtn);
    const modeDialog = screen.getByRole("dialog", { name: /Mode/i });
    expect(modeDialog.className).toContain("top-full");
    expect(modeDialog.className).not.toContain("bottom-full");
  });

  it("di room chat (sesi aktif ada) popover proyek/model/Ask membuka ke ATAS; di sesi baru tetap ke bawah", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s-room", cwd: "/tmp/proj-a", title: "Room chat", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s-room",
      timelines: { "s-room": [{ kind: "user", id: "u1", text: "halo" }] },
      allowedRoots: ["/tmp"],
      recentProjects: [],
      newSessionOptions: { cwd: "/tmp/proj-a", model: "top-models[1m]" },
      routerModels: {
        aliases: {},
        models: [{ id: "top-models[1m]", ownedBy: "combo" }],
        fetchedAt: "2026-12-15T00:00:00.000Z",
      },
    });
    render(<Composer />);

    const folderPill = screen.getByRole("button", { name: "proj-a" });
    fireEvent.click(folderPill);
    const projectDialog = screen.getByRole("dialog", { name: "Pilih folder proyek" });
    expect(projectDialog.className).toContain("bottom-full");
    expect(projectDialog.className).not.toContain("top-full");
    fireEvent.click(folderPill);

    fireEvent.click(screen.getByRole("button", { name: "top-models · High" }));
    const modelDialog = screen.getByRole("dialog", { name: /Pilih model/i });
    expect(modelDialog.className).toContain("bottom-full");
    expect(modelDialog.className).not.toContain("top-full");
    // Latar popover model solid eksplisit (tidak nembus).
    expect((modelDialog as HTMLElement).style.backgroundColor).not.toBe("");
    fireEvent.click(screen.getByRole("button", { name: "top-models · High" }));

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const modeDialog = screen.getByRole("dialog", { name: /Mode/i });
    expect(modeDialog.className).toContain("bottom-full");
    expect(modeDialog.className).not.toContain("top-full");
    expect((modeDialog as HTMLElement).style.backgroundColor).not.toBe("");
  });

  it("Composer Welcome tanpa folder: pill proyek No Project tanpa ikon folder", () => {
    useStore.setState({
      sessions: [],
      activeSessionId: "",
      allowedRoots: ["/tmp"],
      newSessionOptions: { cwd: "" },
    });
    const { container } = render(<Composer />);
    const pill = screen.getByRole("button", { name: "No Project" });
    expect(pill.querySelector(".lucide-folder")).toBeNull();
    // No Project tampil lebih redup (text-ink3) seperti di foto, berbeda dari nama proyek asli.
    expect(pill.className).toContain("text-ink3");
    // No Project berada di luar container composer, di bawah .composer-shell.
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    expect(shell?.contains(pill)).toBe(false);
    expect(shell!.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText("Message Colony").getAttribute("placeholder")).toBe(
      "Ask anything, @ to mention, / for actions",
    );
    // Menu proyek menawarkan No Project sebagai pilihan eksplisit, terbuka ke BAWAH dari baris bawah.
    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: /Pilih folder proyek/i });
    expect(dialog.className).toContain("top-full");
    expect(dialog.className).not.toContain("bottom-full");
    expect(
      Array.from(dialog.querySelectorAll("button")).some((b) => b.textContent?.includes("No Project")),
    ).toBe(true);
  });

  it("App: bar konteks di atas Composer dihapus, indikator 162k di pojok kanan atas sebelah kiri toggle panel", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi konteks", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [{ kind: "user", id: "u1", text: "Halo" }] },
      sessionContext: {
        sessionId: "s1",
        estimatedTokens: 162_000,
        contextBudget: 200_000,
        usagePct: 81,
        compactionCount: 0,
        loopAlert: null,
        lastVerification: null,
      },
      usageSummary: {
        date: "2026-12-15",
        today: { inputTokens: 1000, outputTokens: 500, requests: 3 },
        bySession: {},
        byModel: {},
        byProvider: {},
        limits: {
          dailySoftTokenLimit: 0,
          dailyHardTokenLimit: 0,
          dailySoftRequestLimit: 0,
          dailyHardRequestLimit: 0,
        },
        softLimitReached: false,
        hardLimitReached: false,
      },
      inspectorOpen: false,
    });
    const { container } = render(<App />);
    // Indikator token compact di header kanan atas, di luar <main>, sebelum toggle panel.
    const indicator = container.querySelector('[data-context-token-indicator="true"]');
    expect(indicator).not.toBeNull();
    expect(indicator?.textContent).toContain("162k");
    expect(indicator?.closest("main")).toBeNull();
    expect(indicator?.closest(".panel-shell")).toBeNull();
    const toggle = container.querySelector('[data-stationary-sidepanel-toggle="true"]');
    expect(indicator!.compareDocumentPosition(toggle!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Berada di sebelah kiri toggle panel saat panel tertutup (right: 46px).
    expect((indicator!.parentElement as HTMLElement | null)?.style.right).toBe("46px");
    // Bar lama di atas Composer sudah tidak ada: tanpa tombol Compact / teks Hari ini yang selalu tampil.
    expect(screen.queryByRole("button", { name: /Compact/ })).toBeNull();
    expect(container.textContent).not.toContain("Hari ini:");
    // Klik indikator langsung membuka tab Compact di Right Side Panel.
    fireEvent.click(indicator!.querySelector("button")!);
    expect(useStore.getState().inspectorOpen).toBe(true);
    expect(useStore.getState().inspectorTab).toBe("compact");
    expect(screen.queryByRole("dialog", { name: /Context/i })).toBeNull();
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

  it("menyelaraskan redesign Figma: ikon sidebar terisi, tanpa bottom bar, bubble user rata kanan, header Colony, dan sesi satu baris", () => {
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

    // 1. Sidebar: ikon left pane filled + kartu sesi dua baris (judul + folder)
    const { container: sbContainer } = render(<Sidebar />);
    const sbToggle = screen.getByLabelText(/Toggle sidebar/i);
    expect(sbToggle.querySelector('[data-panel-filled="true"]')).not.toBeNull();
    expect(sbContainer.textContent).toContain("Refactor auth middleware");
    expect(sbContainer.textContent).toContain("ai-short");
    cleanup();

    // 2. Bottom bar dihapus: tidak ada footer status sama sekali di App.
    expect(sbContainer.querySelector("footer")).toBeNull();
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
    // Pill model di header turn: tanpa bg/border, teks digeser naik sejajar Colony.
    const modelPill = screen.getByText("top-models[1m]");
    expect(modelPill.className).not.toContain("border");
    expect(modelPill.className).not.toContain("bg-surface");
    expect(modelPill.className).toContain("translate-y-[1px]");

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

    // 2. Thinking selesai: gaya screenshot — frasa ringkasan + durasi + chevron expand,
    //    tanpa spinner; durationMs=0 tidak menampilkan 0.0s, 78s tampil "1m 18s".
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
          {
            id: "th-real",
            kind: "thinking",
            text: "Tracing startup dan 9Router connecting latency bottlenecks yang panjang sekali melebihi batas ringkasan baris thinking",
            done: true,
            durationMs: 78_000,
          },
        ],
      },
    });
    const { container } = render(<Timeline />);
    expect(screen.queryByText(/0\.0s/)).toBeNull();
    // Frasa ringkasan terpotong dari baris pertama teks thinking.
    expect(container.textContent).toContain("Tracing startup dan 9Router connecting latency bottlenecks");
    expect(container.textContent).not.toContain("Thought for");
    // Durasi format menit-detik ala screenshot, di elemen durasi tersendiri, tanpa spinner.
    const durations = Array.from(container.querySelectorAll('[data-thinking-duration="true"]')).map(
      (el) => el.textContent,
    );
    expect(durations).toContain("1m 18s");
    expect(container.querySelector('[data-thinking-line="true"] .animate-spin')).toBeNull();
    // Chevron expand membuka isi thinking penuh.
    const expandBtn = Array.from(
      container.querySelectorAll('[data-thinking-line="true"] button[aria-expanded="false"]'),
    ).find((b) => b.textContent?.includes("Tracing"));
    expect(expandBtn).not.toBeNull();
    fireEvent.click(expandBtn!);
    expect(container.textContent).toContain("melebihi batas ringkasan baris thinking");
  });

  it("Composer: Enter mengirim pesan pada sesi idle (item user muncul di timeline)", async () => {
    useStore.setState({
      sessions: [
        {
          sessionId: "sess-enter",
          title: "Sesi enter",
          cwd: "/tmp/proj-a",
          status: "idle",
          updatedLabel: "now",
        },
      ],
      activeSessionId: "sess-enter",
      timelines: { "sess-enter": [] },
      drafts: { "sess-enter": "" },
      attachments: {},
      imageAttachments: {},
      resolvedReferences: {},
    });
    render(<Composer />);
    const textarea = screen.getByLabelText("Message Colony");
    fireEvent.change(textarea, { target: { value: "halo dari enter" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      const items = useStore.getState().timelines["sess-enter"] ?? [];
      expect(items.some((i) => i.kind === "user" && i.text.includes("halo dari enter"))).toBe(true);
    });
  });

  it("Composer: Enter dari Welcome (tanpa sesi aktif) membuat sesi lalu mengirim", async () => {
    useStore.setState({
      sessions: [],
      activeSessionId: "",
      timelines: {},
      drafts: { "__welcome__": "" },
      attachments: {},
      imageAttachments: {},
      resolvedReferences: {},
      newSessionOptions: { cwd: "/tmp/proj-a" },
    });
    render(<Composer />);
    const textarea = screen.getByLabelText("Message Colony");
    fireEvent.change(textarea, { target: { value: "pesan pertama dari welcome" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      const state = useStore.getState();
      expect(state.activeSessionId).not.toBe("");
      const items = state.timelines[state.activeSessionId] ?? [];
      expect(items.some((i) => i.kind === "user")).toBe(true);
    });
  });
  it("side panel Welcome: tanpa sesi aktif tidak memakai badge/badge proyek pertama", () => {
    useStore.setState({
      sessions: [],
      activeSessionId: "",
      workspaces: [{ path: "/tmp/ai-short", name: "ai-short" }],
      gitStatus: {
        cwd: "/tmp/ai-short",
        isGit: true,
        branch: "main",
        ahead: 0,
        behind: 0,
        files: Array.from({ length: 120 }, (_, i) => ({
          path: `src/file-${i}.ts`,
          status: "M" as const,
          staged: false,
          additions: 1,
          deletions: 0,
        })),
      },
      fileTree: {
        cwd: "/tmp/ai-short",
        entries: [
          { kind: "file", name: "README.md", path: "README.md" },
          { kind: "file", name: "AGENTS.md", path: "AGENTS.md" },
        ],
        truncated: false,
      },
      transparentLogs: [
        { id: "log-1", kind: "tool", title: "npm test", sessionId: "sesi-lama", at: "2026-01-01T00:00:00.000Z" },
      ],
      inspectorTab: "home",
    } as never);
    const { container } = render(<Inspector />);
    const review = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.trim().startsWith("Review"),
    );
    expect(review).toBeDefined();
    expect(review!.textContent?.trim()).toBe("Review");
    expect(container.querySelector('[aria-label="Artifacts"]')!.textContent).toContain("0");
    expect(container.querySelector('[aria-label="Background Tasks"]')!.textContent).toContain("0");
    expect(container.querySelector('[aria-label="Side Questions"]')!.textContent).toContain("0");
  });

  it("side panel: tab dan Side Questions disimpan per sesi, tidak bocor antar sesi", () => {
    useStore.setState({
      sessions: [
        { sessionId: "sA", cwd: "/tmp/proj-a", title: "Sesi A", status: "idle", updatedLabel: "now" },
        { sessionId: "sB", cwd: "/tmp/proj-b", title: "Sesi B", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "sA",
      timelines: { sA: [], sB: [] },
      inspectorTab: "home",
    });
    const { container } = render(<Inspector />);
    const quickAction = (label: string) =>
      [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
    fireEvent.click(quickAction("Terminal"));
    const tabs = () => container.querySelector('[aria-label="Side panel tabs"]')!.textContent ?? "";
    const questions = () => container.querySelector('[aria-label="Side Questions"]')!.textContent ?? "";
    expect(tabs()).toContain("Terminal");
    act(() => useStore.getState().setInspectorTab("home"));
    fireEvent.click(quickAction("Side Question"));
    expect(tabs()).toContain("Side Question");
    act(() => useStore.getState().setInspectorTab("home"));
    expect(questions()).toContain("1");

    act(() => useStore.getState().setActiveSession("sB"));
    expect(tabs()).not.toContain("Terminal");
    expect(questions()).toContain("0");

    act(() => useStore.getState().setActiveSession("sA"));
    expect(tabs()).toContain("Terminal");
    act(() => useStore.getState().setInspectorTab("home"));
    expect(questions()).toContain("1");
  });
});

describe("side panel artifacts per sesi", () => {
  const artifact = (sessionId: string, path: string, title: string) => ({
    id: `${sessionId}:${path}`,
    sessionId,
    path,
    relativePath: path.replace("/tmp/proj-a/", ""),
    title,
    updatedAt: "2026-01-01T00:00:00.000Z",
    exists: true,
  });

  it("Welcome tidak memakai artifact sesi lain; sesi baru mulai dari 0", () => {
    useStore.setState({
      sessions: [],
      activeSessionId: "",
      workspaces: [{ path: "/tmp/ai-short", name: "ai-short" }],
      artifactsBySession: {
        "sesi-lama": [artifact("sesi-lama", "/tmp/proj-a/docs/plan.md", "Plan Lama")],
      },
      inspectorTab: "home",
    } as never);
    const { container, unmount } = render(<Inspector />);
    expect(container.querySelector('[aria-label="Artifacts"]')!.textContent).toContain("0");
    expect(container.textContent).not.toContain("Plan Lama");
    unmount();

    useStore.setState({
      sessions: [
        { sessionId: "sesi-baru", cwd: "/tmp/proj-b", title: "Baru", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "sesi-baru",
      artifactsBySession: {
        "sesi-lama": [artifact("sesi-lama", "/tmp/proj-a/docs/plan.md", "Plan Lama")],
      },
      inspectorTab: "home",
    } as never);
    const second = render(<Inspector />);
    expect(second.container.querySelector('[aria-label="Artifacts"]')!.textContent).toContain("0");
    expect(second.container.textContent).not.toContain("Plan Lama");
  });

  it("menampilkan artifact sesi aktif dan membuka kontennya lewat readSessionArtifact", async () => {
    const readSessionArtifact = vi.fn().mockResolvedValue({
      sessionId: "s1",
      path: "/tmp/proj-a/docs/plan.md",
      relativePath: "docs/plan.md",
      title: "Plan",
      content: "# Plan\nlangkah satu",
      size: 20,
    });
    const original = client.readSessionArtifact;
    client.readSessionArtifact = readSessionArtifact;
    const originalList = client.listSessionArtifacts;
    client.listSessionArtifacts = vi.fn().mockResolvedValue({
      sessionId: "s1",
      artifacts: [artifact("s1", "/tmp/proj-a/docs/plan.md", "Plan")],
    });
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj-a", title: "Sesi 1", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [] },
      artifactsBySession: { s1: [artifact("s1", "/tmp/proj-a/docs/plan.md", "Plan")] },
      inspectorTab: "home",
    } as never);
    const { container } = render(<Inspector />);
    const section = container.querySelector('[aria-label="Artifacts"]')!;
    expect(section.textContent).toContain("1");
    const button = [...section.querySelectorAll("button")].find((b) =>
      b.textContent?.trim().startsWith("Plan"),
    )!;
    fireEvent.click(button);
    await waitFor(() => {
      expect(readSessionArtifact).toHaveBeenCalledWith("s1", "/tmp/proj-a/docs/plan.md");
      expect(container.textContent).toContain("langkah satu");
    });
    client.readSessionArtifact = original;
    client.listSessionArtifacts = originalList;
  });
});

describe("compact context di side panel", () => {
  const context = () => ({
    sessionId: "s1",
    estimatedTokens: 162_000,
    contextBudget: 200_000,
    usagePct: 81,
    compactionCount: 1,
    lastCompactedAt: "2026-01-02T03:04:00.000Z",
    compactedSummary:
      "# Objective\nRingkas riwayat sesi.\n\n# Progress\n- Selesai\n\n# Key Findings\n- Temuan\n\n# Files Touched\n- `src/app.ts`\n\n# Errors & Fixes\n- Tidak ada\n\n# Next Steps\n- Lanjut",
    compactions: [
      {
        id: "c2",
        summary: "# Objective\nRingkas riwayat sesi.",
        beforeTokens: 162_000,
        afterTokens: 4_200,
        keptTurns: 3,
        method: "llm" as const,
        createdAt: "2026-01-02T03:04:00.000Z",
      },
      {
        id: "c1",
        summary: "Ringkasan fallback lama",
        beforeTokens: 44_000,
        afterTokens: 9_000,
        keptTurns: 2,
        method: "fallback" as const,
        createdAt: "2026-01-01T01:02:00.000Z",
      },
    ],
    loopAlert: null,
    lastVerification: null,
  });

  it("klik indikator Context membuka tab Compact di Right Side Panel, bukan popover chat", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi konteks", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [{ kind: "user", id: "u1", text: "Halo" }] },
      sessionContext: context(),
      inspectorOpen: false,
      inspectorTab: "home",
    } as never);
    const { container } = render(<App />);
    fireEvent.click(container.querySelector('[data-context-token-indicator="true"] button')!);
    expect(useStore.getState().inspectorOpen).toBe(true);
    expect(useStore.getState().inspectorTab).toBe("compact");
    expect(screen.queryByRole("dialog", { name: /Context/i })).toBeNull();
    expect(container.textContent).toContain("Compact Now");
  });

  it("tab Compact menampilkan meter, summary Markdown, dan riwayat LLM/Fallback", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi konteks", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [] },
      sessionContext: context(),
      compacting: false,
      inspectorOpen: true,
      inspectorTab: "compact",
    } as never);
    const { container } = render(<Inspector />);
    const tab = container.querySelector('[data-compact-tab="true"]');
    expect(tab).not.toBeNull();
    expect(container.textContent).toContain("81%");
    expect(container.textContent).toContain("162k");
    expect(container.textContent).toContain("200k");
    expect(container.textContent).toContain("Compact Now");
    const summary = container.querySelector('[data-compact-summary="true"]')!;
    expect(summary.textContent).toContain("Objective");
    expect(summary.textContent).toContain("Next Steps");
    expect(summary.textContent).toContain("src/app.ts");
    const history = container.querySelector('[data-compact-history="true"]')!;
    expect(history.textContent).toContain("Fallback");
    expect(history.textContent).toContain("44k");
    expect(history.textContent).toContain("9k");
    expect(container.querySelector('[data-compact-copy="true"]')).not.toBeNull();
  });

  it("tab Compact menampilkan empty state pada sesi tanpa riwayat compact", () => {
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi konteks", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [] },
      sessionContext: {
        sessionId: "s1",
        estimatedTokens: 1_000,
        contextBudget: 200_000,
        usagePct: 1,
        compactionCount: 0,
        loopAlert: null,
        lastVerification: null,
      },
      inspectorOpen: true,
      inspectorTab: "compact",
    } as never);
    const { container } = render(<Inspector />);
    expect(container.querySelector('[data-compact-empty="true"]')?.textContent).toContain(
      "Belum ada ringkasan compact",
    );
  });

  it("Compact Now memperbarui konteks tanpa menyuntik pesan ke timeline chat", async () => {
    const compactSession = vi.fn().mockResolvedValue({
      ok: true,
      sessionId: "s1",
      beforeTokens: 162_000,
      afterTokens: 4_200,
      summaryPreview: "Ringkas riwayat sesi.",
      summary: "# Objective\nRingkas riwayat sesi.",
      keptTurns: 3,
      method: "llm",
      compactionId: "c2",
      createdAt: "2026-01-02T03:04:00.000Z",
    });
    const getSessionContextState = vi.fn().mockResolvedValue(context());
    const originalCompact = client.compactSession;
    const originalContext = client.getSessionContextState;
    client.compactSession = compactSession;
    client.getSessionContextState = getSessionContextState;
    useStore.setState({
      sessions: [
        { sessionId: "s1", cwd: "/tmp/proj", title: "Sesi konteks", status: "idle", updatedLabel: "now" },
      ],
      activeSessionId: "s1",
      timelines: { s1: [{ kind: "user", id: "u1", text: "Halo" }] },
      sessionContext: { ...context(), compactedSummary: undefined, compactions: [], compactionCount: 0 },
      compacting: false,
      inspectorOpen: false,
      inspectorTab: "home",
    } as never);
    await act(async () => {
      await useStore.getState().compactActiveSession();
    });
    expect(useStore.getState().timelines.s1).toHaveLength(1);
    expect(useStore.getState().sessionContext?.compactedSummary).toContain("Objective");
    expect(useStore.getState().inspectorTab).toBe("compact");
    expect(useStore.getState().inspectorOpen).toBe(true);
    client.compactSession = originalCompact;
    client.getSessionContextState = originalContext;
  });
});

describe("SettingsModal pengaturan global vs per-proyek", () => {
  it("tab Verify & Hooks tampil sebagai global: tanpa placeholder 'Pilih proyek' dan tanpa label 'Tambah Hook Proyek'", () => {
    useStore.setState({ settingsOpen: true, settingsRail: "verify", verifyConfig: null, hooks: [] });
    const { container } = render(<SettingsModal />);
    const text = container.textContent ?? "";
    expect(text).toContain("Auto-Verify Setelah Edit");
    expect(text).toContain("Global");
    expect(text).not.toContain("Pilih proyek untuk mengatur");
    expect(text).not.toContain("Tambah Hook Proyek");
    expect(text).toContain("Tambah Hook");
  });

  it("tab Permissions & Safety tampil sebagai global tanpa teks per-proyek", () => {
    useStore.setState({ settingsOpen: true, settingsRail: "permissions", projectSafetyPolicy: null });
    const { container } = render(<SettingsModal />);
    const text = container.textContent ?? "";
    expect(text).toContain("Secret Protection");
    expect(text).toContain("Workspace Sandbox");
    expect(text).toContain("Global");
    expect(text).not.toContain("Pilih proyek untuk mengatur kebijakan");
    expect(text).not.toContain("khusus untuk proyek ini");
    expect(text).not.toContain("Aturan Persisten Proyek");
    expect(text).not.toContain("Aturan Proyek");
  });

  it("tab Memory & Context Files tetap mempertahankan scope Proyek ini & Global", () => {
    useStore.setState({ settingsOpen: true, settingsRail: "memory" });
    const { container } = render(<SettingsModal />);
    const text = container.textContent ?? "";
    expect(text).toContain("CLAUDE.md");
    expect(text).toContain("Proyek ini");
    expect(text).toContain("Global (semua proyek)");
  });
});
