# @claude-gui/server — Backend lokal Fase 1 (Hono + Claude Agent SDK)

Server lokal satu-proses yang menjalankan satu proses SDK (`query()` dari
`@anthropic-ai/claude-agent-sdk` 0.3.346, ter-pin persis) per sesi claude,
menyajikan kontrak `packages/shared` (`BackendClient`) lewat HTTP + SSE.

## Cara menjalankan

Dari root repo (npm workspaces):

```bash
npm install
npm run dev --workspace=@claude-gui/server     # tsx watch src/index.ts
# Produksi (disarankan, dari root — shared di-build DULU lalu server):
npm run build                                  # shared dist -> server dist
npm run typecheck                              # butuh shared/dist sudah ada
npm run start --workspace=@claude-gui/server   # node dist/index.js
```

Urutan build yang benar: `packages/shared` di-build ke `dist/` (JS ESM +
`*.d.ts`) **sebelum** server di-build/di-typecheck/di-start, karena Node
runtime, `tsc` server, dan Vite web semuanya mengimpor
`@claude-gui/shared` dari `dist/` (bukan source TS). Script root
`npm run build` sudah mengurutkannya (shared → server). Bila menjalankan
`npm run build --workspace=@claude-gui/server` langsung (seperti reviewer),
pastikan `packages/shared/dist/` sudah ter-build lebih dulu
(`npm run build --workspace=@claude-gui/shared`), atau boot produksi akan
gagal resolve modul. Jalur dev (`tsx watch`) tetap membaca source TS shared
dan tidak butuh dist.

Server bind **eksklusif `127.0.0.1`** (tidak dapat dioverride) pada port
`CLAUDE_GUI_PORT` (default **4317**).

## Lingkungan (env)

| Variabel | Default | Arti |
|---|---|---|
| `CLAUDE_GUI_PORT` | `4317` | Port listen (host selalu `127.0.0.1`). |
| `CLAUDE_GUI_TOKEN` | digenerate | Token per-launch. Bila tidak diset, server generate 32 byte hex dan menulisnya ke token file. |
| `CLAUDE_GUI_TOKEN_FILE` | `~/.claude-gui/server-token` | File token (mode `0600`). FE lokal membacanya dari sini pada mode dev. |
| `CLAUDE_GUI_ALLOWED_ROOTS` | cwd server | Daftar root yang boleh menjadi `cwd` sesi. Daftar dipisah `:` (Linux path separator), contoh: `CLAUDE_GUI_ALLOWED_ROOTS=/home/pengguna/proyek:/srv/proyek2`. Di luar root → 403. |
| `CLAUDE_GUI_ALLOWED_ORIGINS` | — | Origin tambahan di luar bawaan dev (`5173`) dan origin server sendiri. |
| `CLAUDE_GUI_SESSION_DB_FILE` | `~/.claude-gui/colony.db` | Registry sesi persisten (SQLite `node:sqlite`): metadata sesi agar daftar sesi pulih setelah restart dan engine di-respawn dengan resume `sdkSessionId`. Transkrip tetap JSONL Claude. |
| `CLAUDE_PROJECTS_DIR` | `~/.claude/projects` | Direktori transkrip JSONL untuk `/v1/sessions/:id/history`. |
| `CLAUDE_GUI_LIVE_SDK` | (tidak aktif) | `1` menjalankan integration test SDK nyata (`test/live-sdk.test.ts`), selain itu test itu di-skip eksplisit. |

Token 9Router dari `~/.claude/settings.json` (`ANTHROPIC_BASE_URL`, auth)
tetap hanya di sisi server (dibaca CLI/SDK dari env proses); token itu
**tidak pernah** dikirim ke klien, dilog, atau diteruskan sebagai header.
Token HTTP per-launch juga tidak pernah diteruskan ke env SDK.

## Skema auth untuk FE lokal

Semua route (termasuk `/v1/health`) wajib header:

```
X-Claude-Gui-Token: <token>
```

- Dev: FE membaca token dari file `~/.claude-gui/server-token` (atau env
  `CLAUDE_GUI_TOKEN` bila server dijalankan dengan token tetap) lalu
  mengirimnya sebagai header di atas. Cara membaca file dari browser tidak
  ada — pada dev, token dibaca proses launcher/Electron/Tauri, bukan JS web.
- Origin: bila header `Origin` ada, harus cocok allowlist
  (`http://127.0.0.1:5173`, `http://localhost:5173`,
  `http://127.0.0.1:<port>`, plus `CLAUDE_GUI_ALLOWED_ORIGINS`) → selain itu
  `403 FORBIDDEN_ORIGIN`. Request tanpa Origin (curl/SSE lokal bertoken)
  diizinkan hanya bila token valid.
- Perbandingan token memakai `timingSafeEqual`.

Error semua memakai bentuk `{ "error": { "code", "message", "details?" } }`
tanpa stack: 400 validasi · 401 token · 403 Origin/cwd · 404 · 409 konflik · 500.

## Endpoint

| Method & path | Isi | Sukses |
|---|---|---|
| `GET /v1/health` | — (tetap wajib token) | `{ok:true}` |
| `POST /v1/sessions` | `{cwd, model?, effort?, permissionMode?, resumeSessionId?, forkSession?, worktree?, name?, systemPrompt?}` (divalidasi `startSessionInputSchema`) | `201 {sessionId, cwd}` |
| `POST /v1/sessions/:id/messages` | `{text, attachments?}` | `{accepted, queued?}` |
| `POST /v1/sessions/:id/permissions/:toolUseID/respond` | `{decision: PermissionDecision}` | `{accepted:true}` |
| `POST /v1/sessions/:id/stop` | — | `{stopped:true}` (idempoten) |
| `GET /v1/sessions` | — | `{sessions: SessionSummary[]}` (termasuk `pendingPermission` saat waiting) |
| `GET /v1/sessions/:id/history` | — | `GetSessionHistoryResult` dari JSONL nyata |
| `GET /v1/sessions/:id/events?afterSeq=N` | SSE `text/event-stream` | replay `seq > N` lalu live; heartbeat `: ping` 15s |

Catatan perilaku:

- `sessionId` hasil start adalah UUID lokal yang **stabil** (atau
  `resumeSessionId` bila diminta resume) — inilah ID publik untuk semua
  endpoint dan satu-satunya ID yang FE simpan. `session_id` dari
  `system/init` SDK disimpan internal (`sdkSessionId`) hanya untuk lookup
  file JSONL history; ia tidak pernah menjadi kunci kedua, sehingga
  `GET /v1/sessions` selalu satu baris per sesi fisik.
- `attachments`: path di luar allowed roots ditolak 400; di dalam roots
  diterima tetapi **diabaikan** pada Fase 1 (tidak disisipkan ke prompt —
  bentuk lampiran belum terbukti di spike).
- `worktree` diterima kontrak tetapi belum diteruskan ke SDK pada Fase 1.
- `permissionMode` kontrak `"manual"` dipetakan ke `"default"` SDK
  (SDK 0.3.346 tidak mengenal `"manual"`; bukti tipe `PermissionMode` di
  `sdk.d.ts`). `permissionMode` pada `system/init` selalu `"default"`
  (temuan spike) sehingga mode sesi disimpan dari input start dan
  ditampilkan di `SessionSummary`.
- `effort` diteruskan apa adanya (`EffortLevel` SDK identik dengan kontrak).
- Setiap pesan SDK diteruskan sebagai `CliEvent` lewat envelope bersek apa
  adanya (fallback `unknown` dari parser shared bila tak dikenal — tidak
  pernah di-drop diam-diam, tidak pernah throw).
- `permission_requested` / `permission_resolved` berbagi seq yang sama.
  `permission_resolved` **selalu** diemit server sebelum decision
  dikembalikan ke SDK. `stop`/abort saat kartu pending menyelesaikan kartu
  dengan deny `"Session stopped"` + `permission_resolved`.
- Event log per sesi in-memory dicap **5000 envelope** (buang dari depan).
  Klien yang tertinggal lebih dari cap harus memuat ulang dari
  `/v1/sessions/:id/history`, bukan replay.
- Metadata sesi (registry) persisten di SQLite `CLAUDE_GUI_SESSION_DB_FILE`:
  sesi pulih setelah restart; yang sebelumnya aktif mesinnya di-respawn
  dengan resume ke `sdkSessionId`, yang `stopped`/`error` pulih tanpa
  engine agar history tetap terbaca. Shutdown server (`stopAllSessions`)
  tidak menandai sesi `stopped` — sesi tetap `idle` dan bisa dilanjutkan.
- Sesi di luar registry untuk `messages`/`stop`/`history`/`events` → 404;
  pesan ke sesi stopped/error → 409.

## Contoh curl

```bash
TOKEN=$(cat ~/.claude-gui/server-token)
curl -s -H "X-Claude-Gui-Token: $TOKEN" http://127.0.0.1:4317/v1/health
curl -s -X POST -H "X-Claude-Gui-Token: $TOKEN" -H 'content-type: application/json' \
  -d '{"cwd":"/home/pengguna/proyek"}' http://127.0.0.1:4317/v1/sessions
```

## Test

```bash
npm test --workspace=@claude-gui/server
```

- `test/server.test.ts` (12 test) — fake engine di level session-manager:
  auth 401/403, cwd 403/400, seq monoton + replay `afterSeq`,
  `permission_resolved` sebelum result, toolUseID asing 404, respons kedua
  409, abort-saat-menunggu-izin, stop idempoten.
- `test/live-sdk.test.ts` (3 test, **live**) — bukti reproducible gate
  1–3 lewat SDK nyata in-process (`app.request` ke Hono app yang sama):
  gate 1 = 3 turn 1 proses (Write allow → file tertulis di cwd tmp; teks;
  Bash deny → file utuh + `permission_denials` di result;
  `permission_resolved` tiap izin, sebelum `result`); gate 2 = abort saat
  menunggu izin (stop tanpa respond → resolved deny `"Session stopped"`,
  file tidak dibuat, tanpa hang); gate 3 = 2 sesi konkuren 2 cwd berbeda,
  result masing-masing berisi teksnya sendiri tanpa kebocoran event antar-sesi.
- Test history memakai fixture repo `packages/shared/test/fixtures/` —
  `npm test` shared tidak bergantung pada homedir mesin ini.

### Testing live (SDK nyata)

```bash
CLAUDE_GUI_LIVE_SDK=1 npm test --workspace=@claude-gui/server
```

Prasyarat: binary `claude` terpasang dan router lokal (9Router) berjalan
seperti pada spike Fase 0 (model alias dari `~/.claude/settings.json`).
Tanpa env `CLAUDE_GUI_LIVE_SDK=1`, ketiga test live **di-skip eksplisit**
dan `npm test` default tetap hijau. Test live **memakan token/biaya model**
nyata (beberapa turn SDK penuh) dan timeoutnya generous (300s per fase)
karena model lokal bisa lambat. Bila SDK/router tidak tersedia saat flag
diset, test akan gagal dengan error engine apa adanya — bukan alasan untuk
mengubah skip default.
