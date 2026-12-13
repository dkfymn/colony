/**
 * Factory/selektor client untuk store.
 *
 * Mode (urutan prioritas):
 *  - Konteks desktop `window.claudeGuiDesktop` ADA -> mode `"desktop"`:
 *    SELALU HttpBackendClient dengan token/baseUrl dari konteks itu.
 *    Tidak pernah fallback mock; token kosong di konteks desktop =
 *    Http client yang gagal eksplisit (`MissingBackendTokenError`),
 *    sama seperti jalur env. Bentuk dikonsumsi: `{token?, apiBaseUrl?}`
 *    string atau getter function.
 *  - `VITE_CLAUDE_GUI_BACKEND=http` -> HttpBackendClient (base
 *    `VITE_API_BASE_URL`, default `http://127.0.0.1:4317`). Token hanya
 *    dari `VITE_CLAUDE_GUI_TOKEN` yang diisi launcher; tidak ada token
 *    placeholder/fallback. Bila mode http dipilih tanpa token, factory
 *    tetap menghasilkan HttpBackendClient (TIDAK diam-diam mock) yang
 *    gagal eksplisit pada pemanggilan method sebelum fetch — lihat
 *    `MissingBackendTokenError` di HttpBackendClient.
 *  - `VITE_CLAUDE_GUI_BACKEND=mock` (atau nilai lain) -> MockBackendClient.
 *  - Tanpa `VITE_CLAUDE_GUI_BACKEND`: mock secara default agar test/dev
 *    tanpa server tetap stabil; otomatis http hanya bila
 *    `VITE_CLAUDE_GUI_TOKEN` tersedia eksplisit di env. Import store
 *    pada jalur default ini tidak memicu jaringan.
 *
 * Store SELALU memakai factory ini; MockBackendClient tetap fallback dan
 * test double (tidak diubah perilakunya).
 */
import type { BackendClient } from "@claude-gui/shared";
import { HttpBackendClient, type TokenProvider } from "./HttpBackendClient";
import { MockBackendClient } from "./MockBackendClient";

export type BackendMode = "http" | "mock" | "desktop";

export interface BackendEnv {
  VITE_CLAUDE_GUI_BACKEND?: string;
  VITE_API_BASE_URL?: string;
  VITE_CLAUDE_GUI_TOKEN?: string;
}

export interface CreateBackendClientOverrides {
  env?: BackendEnv;
  baseUrl?: string;
  token?: TokenProvider;
  fetchFn?: typeof fetch;
  /**
   * Konteks desktop eksplisit untuk test/kontrol. `undefined` = baca
   * `window.claudeGuiDesktop`; `null` = paksa tanpa konteks desktop.
   */
  desktop?: ClaudeGuiDesktopContext | null;
}

function readDesktopField(
  value: ClaudeGuiDesktopContext["token"],
): string | undefined {
  try {
    const resolved = typeof value === "function" ? value() : value;
    return typeof resolved === "string" && resolved.trim() !== ""
      ? resolved
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Konteks desktop efektif. Objek apa pun (termasuk `{}`) berarti konteks
 * ADA. Bukan objek/null/undefined berarti tidak ada konteks.
 */
export function resolveDesktopContext(
  explicit?: ClaudeGuiDesktopContext | null,
): ClaudeGuiDesktopContext | undefined {
  const source =
    explicit !== undefined
      ? explicit
      : typeof window !== "undefined"
        ? window.claudeGuiDesktop
        : undefined;
  return source !== null && typeof source === "object" ? source : undefined;
}

function currentEnv(): BackendEnv {
  try {
    return (import.meta.env as BackendEnv | undefined) ?? {};
  } catch {
    return {};
  }
}

export function resolveBackendMode(
  env?: BackendEnv,
  desktop?: ClaudeGuiDesktopContext | null,
): BackendMode {
  // Desktop-first: konteks preload menang atas env apa pun.
  if (resolveDesktopContext(desktop) !== undefined) return "desktop";
  const source = env ?? currentEnv();
  const backend = source.VITE_CLAUDE_GUI_BACKEND?.trim().toLowerCase();
  if (backend === "http") return "http";
  if (backend !== undefined && backend !== "") return "mock";
  // Auto-http hanya bila token tersedia eksplisit; selain itu default mock.
  if (source.VITE_CLAUDE_GUI_TOKEN?.trim()) return "http";
  return "mock";
}

export function createBackendClient(
  overrides?: CreateBackendClientOverrides,
): BackendClient {
  const env = overrides?.env ?? currentEnv();
  const mode = resolveBackendMode(env, overrides?.desktop);
  if (mode === "desktop") {
    const desktop = resolveDesktopContext(overrides?.desktop);
    const desktopToken = readDesktopField(desktop?.token);
    return new HttpBackendClient({
      baseUrl:
        overrides?.baseUrl ??
        readDesktopField(desktop?.apiBaseUrl) ??
        env.VITE_API_BASE_URL,
      // Token getter desktop diteruskan apa adanya sebagai provider;
      // tanpa token string "" eksplisit agar gagal eksplisit, bukan mock
      // dan bukan fallback env lain.
      token:
        overrides?.token ??
        (typeof desktop?.token === "function"
          ? () => {
              const getter = desktop.token as () => string | undefined;
              try {
                return getter() ?? "";
              } catch {
                return "";
              }
            }
          : (desktopToken ?? "")),
      fetchFn: overrides?.fetchFn,
    });
  }
  if (mode === "http") {
    return new HttpBackendClient({
      baseUrl: overrides?.baseUrl ?? env.VITE_API_BASE_URL,
      // String kosong eksplisit (bukan undefined) agar konstruktor tidak
      // jatuh ke env global lain: tanpa token dari launcher, method HTTP
      // gagal eksplisit sebelum fetch.
      token: overrides?.token ?? env.VITE_CLAUDE_GUI_TOKEN ?? "",
      fetchFn: overrides?.fetchFn,
    });
  }
  return new MockBackendClient();
}
