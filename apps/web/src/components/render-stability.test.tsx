// @vitest-environment jsdom
/**
 * Test mount pertama (React #185): Timeline dan Composer harus selesai
 * mount tanpa render loop saat activeSessionId belum punya entri di
 * timelines/attachments (fallback selector harus referensi stabil).
 *
 * Environment jsdom hanya untuk file ini; konfigurasi global tidak diubah.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    projectPagePath: null,
    projectsPageOpen: false,
    toolPage: null,
    swarmBoardOpen: false,
    welcomeGreeting: { status: "ready", text: "Siap berkarya?" },
    pinnedSessionIds: [],
    unreadSessionIds: [],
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

  it("StatusBar: context tampil sebagai ring mini ala OpenCode (ring + persen, tanpa label/bar lebar)", () => {
    useStore.setState({
      sessionContext: {
        sessionId: "s1",
        estimatedTokens: 12000,
        contextBudget: 64000,
        usagePct: 19,
        compactionCount: 0,
        loopAlert: null,
        lastVerification: null,
      },
      routerStatus: null,
    });
    const { container } = render(<StatusBar />);
    const ring = container.querySelector('[data-context-ring="true"]');
    expect(ring).not.toBeNull();
    expect(container.textContent).toContain("19%");
    expect(container.textContent).not.toContain("w-14");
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

    // Pin menaikkan sesi ke atas daftar.
    openMenuFor("Sesi kedua");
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

  it("Welcome: chips proyek di bawah Composer (di bawah High), hanya 3 terbaru, More membuka proyek", () => {
    useStore.setState({
      workspaces: [
        { name: "proj1", path: "/tmp/proj1", isGit: false },
        { name: "proj2", path: "/tmp/proj2", isGit: false },
        { name: "proj3", path: "/tmp/proj3", isGit: false },
        { name: "proj4", path: "/tmp/proj4", isGit: false },
        { name: "proj5", path: "/tmp/proj5", isGit: false },
      ],
      sessions: [
        { sessionId: "w1", cwd: "/tmp/proj1", title: "S1", status: "idle", updatedLabel: "3d", lastActivityAt: "2026-12-11T00:00:00.000Z" },
        { sessionId: "w2", cwd: "/tmp/proj2", title: "S2", status: "idle", updatedLabel: "4d", lastActivityAt: "2026-12-10T00:00:00.000Z" },
        { sessionId: "w3", cwd: "/tmp/proj3", title: "S3", status: "idle", updatedLabel: "now", lastActivityAt: "2026-12-14T00:00:00.000Z" },
        { sessionId: "w5", cwd: "/tmp/proj5", title: "S5", status: "idle", updatedLabel: "1d", lastActivityAt: "2026-12-13T00:00:00.000Z" },
      ],
      newSessionOptions: { cwd: "" },
    });
    const { container } = render(<Welcome />);
    const chips = container.querySelector('[data-welcome-project-chips="true"]');
    expect(chips).not.toBeNull();
    // Chips berada setelah kerang Composer di DOM (di bawah baris High).
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    expect(shell!.compareDocumentPosition(chips!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const chipNames = Array.from(chips!.querySelectorAll("button"))
      .map((b) => b.textContent?.trim())
      .filter((t) => t && !t.startsWith("More"));
    expect(chipNames).toEqual(["proj3", "proj5", "proj1"]);
    // More membuka menu; itemnya membuka halaman proyek.
    fireEvent.click(screen.getByRole("button", { name: /More…/ }));
    const moreItem = Array.from(chips!.querySelectorAll("button")).find((b) => b.textContent?.trim() === "proj2")!;
    fireEvent.click(moreItem);
    expect(useStore.getState().projectPagePath).toBe("/tmp/proj2");
  });

  it("Composer menaruh hanya +, folder, dan model di dalam container serta Effort di kiri dan Ask di kanan bawah container", () => {
    useStore.setState({ newSessionOptions: { cwd: "/home/dkaary/ai-short", model: "top-models[1m]" } });
    const { container } = render(<Composer />);
    const shell = container.querySelector(".composer-shell");
    expect(shell).not.toBeNull();
    expect(shell?.textContent).toContain("ai-short");
    // Urutan di dalam container: model (top-models) sebelum folder (ai-short).
    const modelBtn = screen.getByRole("button", { name: "top-models[1m]" });
    const folderBtn = screen.getByRole("button", { name: "ai-short" });
    expect(modelBtn.compareDocumentPosition(folderBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it("menyelaraskan redesign Figma: ikon sidebar terisi, StatusBar tanpa model di tengah, bubble user rata kanan, header Colony, dan sesi satu baris", () => {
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
