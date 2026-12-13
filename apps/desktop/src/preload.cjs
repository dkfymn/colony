"use strict";
/**
 * Preload sandboxed — kontrak FE final, TANPA race (perbaikan layar hitam):
 *
 *   window.claudeGuiDesktop = {
 *     token: "…",
 *     apiBaseUrl: "http://127.0.0.1:<port>",
 *   }
 *   // atau setara getter sinkron bila nilai awal belum terisi:
 *   token: () => cachedToken ?? undefined
 *
 *   interface ClaudeGuiDesktopContext {
 *     token?: string | (() => string | undefined);
 *     apiBaseUrl?: string | (() => string | undefined);
 *   }
 *
 * Urutan anti-race (WAJIB — FE membaca field SEKALI sinkron saat init
 * store, sebelum bundle selesai dieksekusi; push async `did-finish-load`
 * TERLAMBAT untuk itu dan menyebabkan jendela hitam):
 *  - Jalur primer: preload mengambil nilai awal secara SINKRON saat ia
 *    dieksekusi — jauh sebelum script halaman pertama jalan — lewat
 *    `ipcRenderer.sendSync("claude-gui:server-info-sync")`; main menjawab
 *    dengan `ipcMain.on` + `event.returnValue = {token, apiBaseUrl}`.
 *    Getter kemudi mengembalikan string nyata pada bacaan pertama FE.
 *  - Jalur cadangan: push async `claude-gui:server-info` dari main
 *    (did-finish-load) memperbarui cache yang sama untuk reload/navigasi.
 *  Token tidak pernah lewat URL query, argv (additionalArguments terlihat
 *  via ps), env renderer, file yang dapat dibaca renderer, atau log.
 *  Getter sinkron; token kosong = MissingBackendTokenError eksplisit.
 *
 * Preload ini sandbox: hanya modul terbatas electron/events/timers/url.
 * TIDAK membaca fs, TIDAK membaca argv, TIDAK membaca env berisi token
 * selain nilai yang main kirim lewat IPC sync. Token tidak pernah di-log.
 */
const { contextBridge, ipcRenderer } = require("electron");

let cachedToken = null;
let cachedServerUrl = null;

function applyPayload(payload) {
  if (payload && typeof payload === "object") {
    if (typeof payload.token === "string" && payload.token !== "") cachedToken = payload.token;
    if (typeof payload.apiBaseUrl === "string" && payload.apiBaseUrl !== "") {
      cachedServerUrl = payload.apiBaseUrl;
    }
  }
}

// Jalur primer anti-race: nilai awal diambil sinkron SAAT preload jalan,
// sebelum script halaman dieksekusi. Main menjawab via event.returnValue.
try {
  const initial = ipcRenderer.sendSync("claude-gui:server-info-sync");
  applyPayload(initial);
} catch {
  // Main lama/tidak menjawab: getter tetap undefined sampai push async.
}

// Cadangan: push async dari main (did-finish-load / navigasi ulang).
ipcRenderer.on("claude-gui:server-info", (_event, payload) => {
  applyPayload(payload);
});

contextBridge.exposeInMainWorld("claudeGuiDesktop", {
  token: () => cachedToken ?? undefined,
  apiBaseUrl: () => cachedServerUrl ?? undefined,
  pickFolder: (defaultPath) => ipcRenderer.invoke("claude-gui:pick-folder", defaultPath),
  pickFiles: (defaultPath) => ipcRenderer.invoke("claude-gui:pick-files", defaultPath),
  notify: (payload) => ipcRenderer.invoke("claude-gui:notify", payload),
});
