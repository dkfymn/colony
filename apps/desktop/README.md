# @claude-gui/desktop — Electron Fase 2B

Launcher desktop lokal: proses Electron menjalankan server
`@claude-gui/server` **in-process** (`startServer({ port: 0 })`) dan membuka
window ke origin server sendiri (`http://127.0.0.1:<port>`). Token per-launch
server tidak pernah muncul di URL, argv, log, atau renderer secara langsung —
hanya lewat kontrak preload di bawah.

## Cara menjalankan (dev)

Prasyarat build berurutan (shared dist dibutuhkan server & desktop):

```bash
npm install
npm run build --workspace=@claude-gui/shared
npm run build --workspace=@claude-gui/server
npm run build --workspace=@claude-gui/web
npm run build --workspace=@claude-gui/desktop
npx electron apps/desktop    # atau: npm run start di folder ini bila ada
```

Jalur utama boot adalah **in-process `startServer`** (dynamic import
`@claude-gui/server`). Fallback spawn `node apps/server/dist/index.js`
(port eksplisit 4317, token diteruskan lewat env child, tunggu
`/v1/health` 200 maks 15s) hanya dipakai bila import in-process gagal —
mis. workspace belum ter-build saat dev. Laporkan jalur mana yang terpakai
saat verifikasi.

## Pack & AppImage

```bash
npm run pack --workspace=@claude-gui/desktop   # electron-builder --dir -> release/linux-unpacked/
npm run dist --workspace=@claude-gui/desktop   # AppImage -> release/*.AppImage
# dari root:
npm run dist:desktop
```

Script `prepack`/`predist` menjalankan build berurutan
**shared → server → web → desktop** dari root sebelum electron-builder,
karena `extraResources: ../web/dist` mewajibkan `apps/web/dist` ter-build.
Bila build web gagal (FE belum selesai), pack/dist gagal pada tahap itu —
jangan edit `apps/web` untuk mengakalinya; tunggu FE atau buat fixture
sementara hanya untuk smoke (bukan AppImage final).

`pathToClaudeCodeExecutable`: di dalam AppImage, `PATH` tidak dapat
diandalkan. Launcher packaged meneruskan binary instalasi pengguna
`~/.local/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe`
(bila ada) ke SDK lewat `ServerConfig.claudeExecutable`. Dev membiarkan
SDK memakai `PATH`.

## Entry desktop GNOME

```bash
bash apps/desktop/scripts/install-desktop-entry.sh [path/AppImage]
```

Idempoten (`set -euo pipefail`): menulis
`~/.local/share/applications/claude-code-gui.desktop` (`Icon=claude-code-gui`
nama tema, `Exec` path AppImage absolut, `Categories=Development;`,
`Terminal=false`, `StartupWMClass=ai.claudecode.gui`) dan menyalin ikon
512/256 ke `~/.local/share/icons/hicolor/<size>/apps/claude-code-gui.png`.
Default argumen: AppImage terbaru di `apps/desktop/release/`.

## Kontrak preload untuk @front-end (apps/web)

Window preload sandboxed (`contextIsolation: true`, `nodeIntegration: false`,
`sandbox: true`) **hanya** mengekspos bentuk persis yang dikonsumsi FE
(`apps/web/src/vite-env.d.ts`):

```ts
interface ClaudeGuiDesktopContext {
  token?: string | (() => string | undefined);
  apiBaseUrl?: string | (() => string | undefined);
}
declare global {
  interface Window {
    claudeGuiDesktop?: ClaudeGuiDesktopContext;
  }
}
```

Implementasi preload: `token: () => cachedToken ?? undefined` dan
`apiBaseUrl: () => cachedServerUrl ?? undefined` — getter **sinkron**
(tanpa Promise/async) yang membaca cache closure dari IPC.

**Anti-race (perbaikan jendela hitam):** FE membaca field desktop sekali
sinkron saat init store. Karena itu preload **mengambil nilai awal secara
sinkron saat ia dieksekusi** — sebelum script halaman pertama jalan —
lewat `ipcRenderer.sendSync("claude-gui:server-info-sync")`; main menjawab
`ipcMain.on` + `event.returnValue = { token, apiBaseUrl }`. Push async
`"claude-gui:server-info"` (setelah `did-finish-load`, hanya ke frame
utama) dipertahankan sebagai cadangan untuk reload/navigasi. Tanpa jalur
sinkron ini, bacaan pertama FE selalu kosong → fallback port 4317 →
`ECONNREFUSED` → loop → root kosong. Token tidak pernah lewat URL/argv/
env renderer/file/log.

- FE boleh membaca `window.claudeGuiDesktop.token` / `.apiBaseUrl`
  berkali-kali (factory desktop-first memanggilnya sinkron sebelum fetch);
  pada bacaan pertama setelah preload jalan nilainya sudah terisi dari
  jalur sinkron. Getter sebelum IPC apa pun mengembalikan `undefined`.
- Token kosong/`undefined` berarti mode desktop gagal eksplisit
  (`MissingBackendTokenError` di HttpBackendClient) — **tidak** fallback
  diam-diam ke mock.
- Di browser biasa (tanpa Electron) bridge tidak ada → `undefined`;
  FE tetap memakai jalur env/dev seperti sekarang.
- Token 9Router **tidak pernah** sampai ke renderer dengan cara apa pun:
  renderer hanya menerima token server per-launch lokal ini. Token
  9Router hanya hidup di server sebagai header Bearer ke router
  (response status hanya `tokenConfigured: boolean`).

## Batas yang diketahui

- Navigasi window dibatasi ke origin server sendiri; link http/https lain
  dibuka di browser sistem (`shell.openExternal`) dan navigasi internal
  ditolak. Semua permission request Electron di-deny.
- Single-instance lock: instance kedua hanya memfokuskan window pertama.
- `before-quit` menunggu `close()` server (semua sesi dihentikan) dengan
  timeout paksa 5s; SIGINT/SIGTERM terminal dev juga menutup server.
