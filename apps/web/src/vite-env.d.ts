/// <reference types="vite/client" />

// VITE_CLAUDE_GUI_TOKEN hanya diisi launcher yang memulai server;
// browser tidak membaca ~/.claude-gui/server-token dan tidak ada token
// placeholder/fallback di transport. Tanpa nilai itu, mode HTTP gagal
// eksplisit sebelum request dikirim.
interface ImportMetaEnv {
  readonly VITE_CLAUDE_GUI_BACKEND?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_CLAUDE_GUI_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Konteks preload desktop (Tranche B, dibuat @backend paralel; FE hanya
 * mengkonsumsi bentuk ini, TIDAK membuat preload).
 *
 * Bentuk yang dikonsumsi FE:
 *  - `token`: token HTTP server per-launch, sebagai string ATAU getter
 *    `() => string | undefined`.
 *  - `apiBaseUrl`: base URL server, sebagai string ATAU getter
 *    `() => string | undefined`.
 *
 * Token tidak pernah di-log ke console oleh FE. Token 9Router tidak
 * pernah menjadi field di sini.
 */
interface ClaudeGuiDesktopContext {
  readonly token?: string | (() => string | undefined);
  readonly apiBaseUrl?: string | (() => string | undefined);
  readonly pickFolder?: (defaultPath?: string) => Promise<string | null>;
  readonly pickFiles?: (defaultPath?: string) => Promise<string[]>;
}

interface Window {
  readonly claudeGuiDesktop?: ClaudeGuiDesktopContext;
}
