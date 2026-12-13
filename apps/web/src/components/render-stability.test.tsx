// @vitest-environment jsdom
/**
 * Test mount pertama (React #185): Timeline dan Composer harus selesai
 * mount tanpa render loop saat activeSessionId belum punya entri di
 * timelines/attachments (fallback selector harus referensi stabil).
 *
 * Environment jsdom hanya untuk file ini; konfigurasi global tidak diubah.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useStore } from "../store/useStore";
import { Timeline } from "./Timeline";
import { Composer } from "./Composer";
import { TopBar } from "./TopBar";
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

    const textarea = screen.getByLabelText("Message Claude Code");
    expect(textarea).not.toBeNull();
    expect(container.contains(textarea)).toBe(true);
    // Kontrol utama Composer (kirim) ikut ter-render.
    expect(screen.getByLabelText("Send")).not.toBeNull();
  });

  it("TopBar, Sidebar, Welcome, Inspector, dan SettingsModal mount stabil tanpa loop", () => {
    expect(() => render(<TopBar />)).not.toThrow();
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
