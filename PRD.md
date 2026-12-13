# Product Requirements Document (PRD) — Claude Code Local GUI (9Router Edition)

> **Status:** v1.1 — Arsitektur Terkunci (**Start with Hono → Optional Tauri Later**)
> **Target Pengguna:** Developer lokal yang menggunakan `claude` CLI (`v2.1.x`) dengan custom model router lokal **`9router`** (`http://127.0.0.1:20128/v1`) dan menginginkan pengalaman visual setara **Claude Code Desktop GUI** tanpa memerlukan langganan Claude Pro/Max.
> **Platform Target Utama:** Linux Desktop (Ubuntu / Linux Mint, Wayland & X11); arsitektur lintas platform (macOS & Windows kompatibel).

---

## 1. Latar Belakang & Pernyataan Masalah

Saat ini workflow coding dengan **Claude Code CLI** di terminal (TUI) memiliki beberapa keterbatasan UX dibanding aplikasi GUI resmi **Claude Code Desktop**:
1. **Navigasi multi-sesi & paralel sulit dipantau:** Sulit melihat sesi mana yang sedang bekerja, selesai, atau menunggu persetujuan izin (*Waiting on you*) saat menjalankan 2–3 proyek sekaligus.
2. **Code diff & review terbatas di terminal:** Membaca perubahan multi-file di TUI melelahkan, sulit memberi komentar per baris, dan tidak ada tampilan *side-by-side diff* yang nyaman.
3. **Kontrol sesi & konfigurasi 9router tersebar:** Memilih model (`opus`/`sonnet`/`haiku`/`fable`/model 9router), tingkat *effort* (`low`–`max`), *permission mode*, folder proyek, dan git worktree harus diingat lewat flag CLI atau mengedit `~/.claude/settings.json` secara manual.
4. **Aplikasi resmi Claude Desktop terkunci pada akun/plan Anthropic:** Pengguna dengan endpoint router lokal (`9router`) membutuhkan GUI lokal mandiri yang tetap memanfaatkan kekuatan penuh `claude` CLI lokal (tools, MCP, skills, hooks, `CLAUDE.md`, dan riwayat sesi).

---

## 2. Tujuan Produk (Goals), Non-Goals & Anti-Goals

### Goals (Harus Dicapai)
- **Pengalaman Visual & Ergonomi Setara Claude Code Desktop:** Layout multi-pane (Sidebar Sesi + Chat/Agent Stream + Panel Diff/Files/Terminal), estetika hangat khas Claude (warm charcoal/parchment + aksen Terracotta Orange `#D97757`).
- **100% Native CLI Engine (Tanpa Menulis Ulang Agent Loop):** Menggunakan binary `claude` CLI lokal melalui protokol terstruktur **`--input-format stream-json` + `--output-format stream-json`** sehingga seluruh fitur Claude Code (tools `Read/Edit/Write/Bash/Grep/Glob`, MCP servers, skills, hooks, `CLAUDE.md`, subagents, compaction) bekerja persis sama dengan CLI.
- **Integrasi Mulus dengan `9router`:** Membaca konfigurasi dari `~/.claude/settings.json` (`ANTHROPIC_BASE_URL=http://127.0.0.1:20128/v1`), mengecek status kesehatan `9router` secara live, dan memungkinkan pemilihan model/alias per sesi secara visual.
- **Sinkronisasi 2 Arah dengan Sesi TUI:** Membaca langsung riwayat sesi dari `~/.claude/projects/<encoded-cwd>/*.jsonl` dan mendukung `--resume <session-id>` serta `--fork-session`. Sesi yang dimulai di TUI bisa dilanjutkan di GUI, dan sebaliknya.
- **Keamanan & Kontrol Izin Interaktif:** Menampilkan kartu persetujuan (*Permission Approval Card*) yang jelas untuk setiap eksekusi tool (`Bash`, `Edit`, `Write`, dll.) lewat `--permission-prompts host`, tanpa memaksa bypass permission secara berbahaya.

### Non-Goals (Di Luar Cakupan v1)
- Tidak membangun ulang agentic runtime / tool-calling LLM sendiri dari nol (kita membungkus `claude` CLI, bukan menggantikannya).
- Tidak membangun fitur cloud sync, akun multi-user, atau kolaborasi tim jarak jauh (100% *local-first*).
- Tidak menggantikan full-featured IDE seperti VS Code/JetBrains (editor file cukup read/quick-edit ringan + diff review).

### Anti-Goals (Kegagalan Meskipun Secara Teknis Jalan)
- **Screen-scraping ANSI dari TUI** untuk merender chat (rapuh, rusak tiap CLI update, tidak bisa memisahkan *thinking*, *tool call*, dan *diff* secara akurat).
- **Membocorkan `ANTHROPIC_AUTH_TOKEN` atau API key** ke sisi frontend/webview/browser.
- **UI berat/lemot** yang membuat fan berisik atau lag saat streaming token panjang & diff besar.
- **Auto-approve berbahaya secara diam-diam** (`--dangerously-skip-permissions` tidak boleh aktif secara default).

---

## 3. Rekomendasi Tech Stack & Analisis Jujur (Rust vs Hono)

### 3.1 Fakta Teknis tentang Rust untuk Web/Desktop App
1. **Ukuran binary & konsumsi RAM (BENAR sangat kecil untuk Desktop App):**
   - Menggunakan **Tauri v2 (Rust backend + WebView bawaan OS)** menghasilkan aplikasi desktop berukuran **~8–20 MB** dengan RAM idle **~40–90 MB** dan startup **< 300 ms** — jauh lebih kecil dibanding Electron (~150 MB–1 GB) karena tidak membundel Chromium & Node.js.
2. **Kecepatan runtime (BENAR sangat cepat, tapi perlu konteks):**
   - Proses backend (parsing NDJSON `stream-json`, membaca `git diff`, spawn PTY, membaca JSONL `~/.claude/projects/`) berjalan nyaris instan dan hemat memori di Rust.
   - Namun **kecepatan respon AI tetap ditentukan oleh latensi `9router`/LLM dan proses `claude` CLI**, bukan oleh bahasa backend lokal.
3. **Trade-off yang jarang disebut (WAJIB diketahui sebelum memilih):**
   - **Waktu *compile* Rust jauh lebih lambat** daripada TypeScript/Node (build awal Tauri/Rust 1–3 menit; incremental 2–10 detik).
   - Di Linux (Ubuntu/Mint), Tauri menggunakan **`WebKitGTK 4.1`** (`libwebkit2gtk-4.1-dev` belum terpasang di mesin Anda dan perlu di-install via `apt`). Render CSS/Wayland di WebKitGTK kadang memiliki perbedaan kecil dibanding Chromium.

### 3.2 Keputusan Arsitektur Final: **Start with Hono → Optional Tauri Later**

> **Keputusan Terpilih:** Mulai dengan **Hono (Node.js v26) + React 19** (dijalankan sebagai app-window desktop lokal lewat `.desktop` launcher) sambil memisahkan seluruh komunikasi FE ↔ BE di balik **Transport Abstraction Layer (`BackendClient`)**, sehingga jika nanti ingin dibungkus menjadi desktop binary **Tauri v2 (Rust) ~15 MB**, seluruh UI React dan `DESIGN.md` tetap 100% utuh tanpa ditulis ulang.

#### Perbandingan Opsi yang Dipertimbangkan

| Aspek | **Opsi A: Tauri v2 (Rust) + React** *(Target Opsional Fase 4)* | **Opsi B: Hono (Node.js v26) + React** *(DIPILIH untuk MVP–V1)* | **Hybrid Tauri + Sidecar Hono** *(Ditolak)* |
| :--- | :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Zustand | Sama |
| **Backend** | Rust (Tauri v2 IPC, `tokio::process`, `portable-pty`) | **Hono** di Node.js v26 (`@hono/node-server`, `@hono/node-ws`, `node-pty`) | Tauri + bundled Node/Bun sidecar |
| **Ukuran & RAM** | **~10–20 MB** installer, **~50–90 MB** RAM, startup <300 ms | 0 MB installer (app-window `--app=http://127.0.0.1:3456`) | ~70–110 MB (hilang keunggulan ukuran kecil Rust) |
| **Kesiapan Mesin** | `rustc 1.100.1` ada; perlu `libwebkit2gtk-4.1-dev` | **`node v26.5.0` & `npm` siap 100%** | Perlu keduanya |
| **Kecepatan Dev** | Sedang (compile Rust + WebKitGTK Linux quirks) | **Sangat Cepat** (TypeScript end-to-end, Hono RPC type-safe) | Paling rumit (2 lifecycle runtime) |

#### Kontrak Pemisahan agar Migrasi ke Tauri di Masa Depan Mulus (0% Rewrite UI)
1. **Strict `BackendClient` Interface (`apps/web/src/lib/transport/`):** Komponen React dilarang memanggil `fetch()` atau `WebSocket` secara langsung; semua panggilan melewati satu interface (`listSessions`, `startSession`, `sendMessage`, `respondPermission`, `getGitDiff`, `openTerminal`, `subscribeEvents`).
   - Implementasi MVP: `HonoHttpWsTransport` (HTTP + WebSocket ke `127.0.0.1`).
   - Implementasi Opsional Fase 4: `TauriIpcTransport` (`invoke()` + `listen()` ke Rust).
2. **Skema Event Bersama (`packages/shared`):** Seluruh tipe TypeScript/JSON (event stream, tool card payload, permission request/response, git diff, 9router health) didefinisikan sebagai kontrak JSON murni yang mudah dimirror ke `serde` structs di Rust nanti.
3. **Desktop-Like Experience Sejak Hari Pertama:** Menyediakan skrip launcher + file `~/.local/share/applications/claude-code-local.desktop` yang otomatis menyalakan server Hono lokal (jika belum hidup) dan membuka window mandiri tanpa address bar/tab browser (`--app=http://127.0.0.1:3456`).

### 3.3 Library Frontend yang Direkomendasikan (Berlaku untuk Opsi A maupun Opsi B)
- **Framework UI:** React 19 + TypeScript (strict) + Vite
- **Styling:** Tailwind CSS v4 (CSS custom properties langsung sinkron dengan token `DESIGN.md`)
- **State Management:** Zustand (state sesi, streaming chunk, layout pane, permission queue)
- **Layout Multi-Pane Resizable:** `react-resizable-panels` (ringan, aksesibel, drag-to-resize mulus)
- **Markdown & Syntax Highlighting:** `react-markdown` + `remark-gfm` + `shiki` (tema warm dark/light serasi Claude)
- **Visual Diff Viewer:** `@pierre/diffs` atau `codemirror` (`@codemirror/merge`) — mendukung *side-by-side*, *unified*, dan komentar per baris tanpa lag pada diff besar
- **Integrated Terminal:** `@xterm/xterm` + `@xterm/addon-fit` + `@xterm/addon-web-links`
- **Icons:** `lucide-react` (ikon SVG garis tipis 1.5px konsisten; **dilarang memakai emoji sebagai ikon UI**)

---

## 4. Arsitektur Sistem & Protokol Integrasi Claude Code CLI

### 4.1 Diagram Arsitektur High-Level

```mermaid
flowchart LR
    subgraph UI["Frontend UI (React + Tailwind v4)"]
        SB["Session Sidebar"]
        CHAT["Chat & Tool Stream"]
        DIFF["Diff Review & Files"]
        TERM["xterm.js Terminal"]
        PERM["Permission Approval Card"]
    end

    subgraph BE["Local Backend (MVP: Hono Node.js  |  Optional Phase 4: Tauri Rust)"]
        SM["Session Manager"]
        BR["Claude CLI Bridge (NDJSON)"]
        PM["Permission Broker"]
        GIT["Git & File Watcher"]
        PTY["PTY Manager"]
        NR["9Router Health & Models Client"]
        HIST["JSONL Session Scanner"]
    end

    subgraph LOCAL["Local Machine"]
        CLI["claude CLI (v2.1.x)\n--input-format stream-json\n--output-format stream-json"]
        FS["~/.claude/projects/*.jsonl\n~/.claude/settings.json"]
        REPO["Project Workspace\n(Git Repo / Worktree)"]
        R9["9Router\nhttp://127.0.0.1:20128/v1"]
    end

    UI <-->|"BackendClient (Hono HTTP/WS -> Optional Tauri IPC)"| BE
    SM --> BR
    SM --> PM
    BR <-->|"stdin/stdout NDJSON"| CLI
    PM <-->|"approve / deny JSON"| BR
    CLI <-->|"Anthropic API"| R9
    CLI <-->|"Read/Edit/Bash"| REPO
    GIT <-->|"git status/diff"| REPO
    HIST -->|"Read-only scan"| FS
    NR -->|"GET /v1/models"| R9
    PTY <-->|"Interactive Shell"| REPO
```

### 4.2 Protokol Komunikasi dengan `claude` CLI (Terverifikasi pada `claude 2.1.331`)

Setiap sesi aktif di GUI mengelola 1 child process `claude` dengan flag resmi berikut:

```bash
claude \
  --print \
  --input-format stream-json \
  --output-format stream-json \
  --verbose \
  --include-partial-messages \
  --replay-user-messages \
  --forward-subagent-text \
  --include-hook-events \
  --permission-prompts host \
  --permission-mode <manual|acceptEdits|plan|auto|dontAsk> \
  --model <opus|sonnet|haiku|fable|custom-model> \
  --effort <low|medium|high|xhigh|max> \
  [--resume <session_id>] \
  [--fork-session] \
  [--worktree <name>] \
  [--name <display_name>]
```

#### Mekanisme Alur Data (Zero Screen-Scraping):
1. **Env & 9Router:** Child process mewarisi `~/.claude/settings.json` secara otomatis (`ANTHROPIC_BASE_URL=http://127.0.0.1:20128/v1`, `ANTHROPIC_AUTH_TOKEN`, hooks, MCP servers, skills). Jika user mengubah model/alias sementara di GUI, backend hanya meng-override flag `--model` atau env spesifik per proses tanpa merusak `settings.json` kecuali user menekan "Save as Default".
2. **Streaming Output (`stdout` NDJSON):** Backend membaca baris demi baris JSON dan menerjemahkannya ke event internal GUI:
   - `stream_event` (`text_delta`, `thinking_delta`) → render live token & blok *Thinking* yang bisa dibuka-tutup (*collapsible*).
   - `assistant` / `tool_use` → render **Tool Call Card** terstruktur (`Read`, `Edit`, `Write`, `Bash`, `Glob`, `Grep`, `MCP tool`) lengkap dengan argumen & preview diff.
   - `user` / `tool_result` → perbarui status Tool Call Card (sukses / gagal / durasi / output ringkas).
   - `parent_tool_use_id` → kelompokkan aktivitas subagent ke dalam nested card yang rapi.
   - `result` → tampilkan ringkasan akhir turn (jumlah token, durasi, status stop, estimasi usage).
   - `prompt_suggestion` (opsional lewat `--prompt-suggestions true`) → tampilkan chip saran prompt lanjutan di atas composer.
3. **Interactive Permission Flow (`--permission-prompts host`):**
   - Ketika Claude memerlukan izin (misal menjalankan perintah `Bash` atau mengedit file di mode `manual`), CLI mengirimkan control/permission request melalui stream host.
   - Backend mengubah status sesi menjadi **`waiting_approval`** → sidebar langsung menaikkan sesi tersebut ke grup **"Waiting on you"** dengan badge Terracotta Orange + notifikasi desktop opsional.
   - User klik **Allow Once**, **Allow for Session**, atau **Deny** (dengan opsi catatan penolakan) → backend mengirim respons JSON ke `stdin` proses `claude`.
4. **Pembatalan / Interupsi (Stop Generation):**
   - Menekan tombol **Stop** (`Esc` dua kali / tombol Stop di composer) mengirim sinyal interupsi terstruktur (`SIGINT` / control cancel) ke turn aktif tanpa mematikan seluruh riwayat sesi.

### 4.3 Sinkronisasi Riwayat Sesi (`~/.claude/projects/`)
- Backend memindai `~/.claude/projects/<encoded-path>/*.jsonl` secara *read-only* untuk mengisi sidebar sesi.
- Metadata yang diekstrak dari JSONL: `sessionId`, `cwd`, `gitBranch`, `permissionMode`, `last-prompt`, timestamp terakhir, dan ringkasan pesan `user`/`assistant`.
- Saat user mengklik sesi lama dari TUI atau sesi GUI sebelumnya, GUI memuat transkripnya secara instan dan memanggil `claude --resume <sessionId>` ketika user mengirim pesan baru.

---

## 5. Kebutuhan Fungsional (Functional Requirements)

### P0 — MVP Wajib (Harus Ada di Rilis Pertama)
| ID | Fitur | Spesifikasi Detail |
| :--- | :--- | :--- |
| **FR-01** | **Multi-Project & Multi-Session Sidebar** | Daftar sesi dikelompokkan per folder proyek (`cwd`) + grup prioritas **"Waiting on you"** di bagian atas. Mendukung filter status (All / Active / Waiting), pencarian judul sesi, tombol `+ New Session`, rename sesi, dan hapus/arsip. |
| **FR-02** | **Rich Streaming Chat & Agent Timeline** | Render Markdown + code block ber-syntax highlighting (`shiki`), tombol copy code, *collapsible Thinking block* (durasi & ringkasan), serta **Tool Call Cards** yang bisa di-expand (menampilkan file yang dibaca, diff edit inline, dan stdout/stderr `Bash`). |
| **FR-03** | **Prompt Composer Bar (Gaya Claude Code)** | Textarea auto-grow (`Enter` kirim / `Shift+Enter` baris baru), dukungan drag-and-drop / attach file & gambar, `@file` autocomplete dari workspace aktif, `/` slash command picker (`/compact`, `/clear`, `/review`, skills lokal), serta kontrol di bawah input: **Folder Picker**, **Model Selector (9Router)**, **Effort Selector**, dan **Permission Mode Selector**. |
| **FR-04** | **Interactive Permission Approval** | Kartu persetujuan izin yang muncul in-stream (dan disorot di sidebar) dengan preview perintah/diff yang akan dieksekusi, tombol `Allow Once`, `Allow for Session`, `Deny` + shortcut keyboard (`Y`/`A`/`N`). |
| **FR-05** | **Visual Diff Review Panel (Right Pane)** | Menampilkan daftar file berubah (`git status`) dengan jumlah baris `+N / -M`, tampilan **Side-by-Side** dan **Unified Diff**, tombol Revert File / Stage File, serta fitur **Add Line Comment** yang mengirim komentar review langsung ke prompt sesi aktif. |
| **FR-06** | **9Router Status & Model Switcher** | Indikator status koneksi `9router` (`http://127.0.0.1:20128/v1`) di footer sidebar (Hijau = Online, Merah = Offline + tombol Retry). Mengambil daftar model live dari `GET /v1/models` serta menampilkan mapping alias (`opus`, `sonnet`, `haiku`, `fable`) dari `~/.claude/settings.json`. |
| **FR-07** | **Session Resume & TUI Interoperability** | Membaca sesi eksisting dari `~/.claude/projects/*/*.jsonl` dan melanjutkan sesi menggunakan `--resume <id>`. |
| **FR-08** | **Dual Theme (Warm Dark Default & Warm Light)** | Mengikuti palet hangat khas Claude (Dark `#141413` + Terracotta `#D97757`; Light `#FAF9F5` + Terracotta `#D97757`) dengan toggle cepat di Settings & shortcut. |

### P1 — V1 (Pengalaman Lengkap Setara Claude Code Desktop)
| ID | Fitur | Spesifikasi Detail |
| :--- | :--- | :--- |
| **FR-09** | **Parallel Sessions dengan Git Worktree** | Toggle **"Isolate in Git Worktree"** saat membuat sesi baru (`claude --worktree <name>`) sehingga beberapa sesi di repo yang sama bisa berjalan paralel tanpa konflik edit, lengkap dengan aksi Merge / Discard Worktree. |
| **FR-10** | **Integrated Terminal Pane (`xterm.js`)** | Terminal shell nyata di panel bawah/kanan untuk menjalankan dev server, test, atau membuka `claude attach` secara manual di direktori kerja sesi aktif. |
| **FR-11** | **File Explorer & Quick File Inspector** | Tree view file proyek di panel kanan (menghormati `.gitignore`) untuk membuka dan melihat kode dengan syntax highlighting tanpa keluar aplikasi. |
| **FR-12** | **View Density Mode (`Ctrl+O`)** | 3 mode kepadatan stream: **Summary** (ringkas, tool call dilipat), **Normal** (default), dan **Verbose** (tampilkan raw tool input/output, hook events, dan detail subagent). |
| **FR-13** | **Side Chat (`Ctrl+;`)** | Rail chat samping untuk bertanya cepat tentang file/kode/diff tanpa mengotori konteks utama sesi coding (dijalankan dengan `--fork-session` atau sesi read-only terpisah). |
| **FR-14** | **MCP & Settings Manager Modal** | UI visual untuk melihat status MCP servers (`claude mcp list`), mengelola default `9router` base URL & mapping model alias, serta melihat daftar skills & `CLAUDE.md` yang aktif di proyek. |

### P2 — V2 (Ekspansi Masa Depan)
| ID | Fitur | Spesifikasi Detail |
| :--- | :--- | :--- |
| **FR-15** | **Built-in Localhost App Preview** | Panel iframe/webview untuk melihat live preview dev server (`http://localhost:3000`, `5173`, dll.) berdampingan dengan chat & diff. |
| **FR-16** | **Context & Token Usage Meter** | Visualisasi pemakaian context window per sesi + tombol satu klik `/compact` saat konteks mendekati ambang batas. |
| **FR-17** | **Desktop Notifications & Sound Cues** | Notifikasi OS Linux (`notify-send` / Tauri notification) saat sesi selesai atau menunggu izin ketika jendela aplikasi sedang di background. |

---

## 6. Kebutuhan Non-Fungsional (Non-Functional Requirements)

- **Performa Streaming:** Render streaming token pada 60fps tanpa *jank* (batch update delta per `requestAnimationFrame` / 16–32ms, virtualisasi list pesan untuk sesi > 200 pesan).
- **Waktu Startup:** < 500ms (Tauri) atau < 1 detik (Hono + browser lokal).
- **Stabilitas Proses (Zero Orphan Processes):** Saat aplikasi ditutup atau sesi dihentikan, seluruh child process `claude` dan PTY yang dimiliki GUI wajib dihentikan bersih (`SIGTERM` → grace 3 detik → `SIGKILL`).
- **Keamanan Lokal:**
  - Jika memakai **Opsi B (Hono)**, server **WAJIB** bind eksklusif ke `127.0.0.1` (bukan `0.0.0.0`) + validasi header `Origin` / token sesi acak per-launch agar website lain di browser tidak bisa mengakses API lokal (proteksi CSRF/DNS rebinding!).
  - Token/secret dari `~/.claude/settings.json` (`ANTHROPIC_AUTH_TOKEN`) **tidak pernah** dikirim dalam response API ke frontend (selalu di-mask sebagai `configured: true`).
  - Seluruh akses baca/tulis file dari endpoint File Explorer dibatasi ketat ke direktori proyek yang diizinkan (validasi *path traversal* `..`).
- **Aksesibilitas:** Kontras teks minimal WCAG AA (`>= 4.5:1`), navigasi penuh lewat keyboard (`Cmd/Ctrl+K` command palette, `Ctrl+N` new session, `Ctrl+O` view density, `Ctrl+B` toggle sidebar, `Ctrl+J` toggle terminal), serta menghormati `prefers-reduced-motion`.

---

## 7. Data Model & Penyimpanan Lokal

Aplikasi bersifat *local-first* tanpa server eksternal:
1. **Source of Truth Sesi & Transkrip:** `~/.claude/projects/<encoded-cwd>/*.jsonl` (dikelola oleh `claude` CLI; GUI hanya membaca + meluncurkan `--resume`).
2. **Metadata Tambahan GUI (SQLite lokal atau JSON di `~/.config/claude-code-gui/`):**
   - `workspaces`: daftar folder proyek yang dipin, ikon/warna proyek, default branch, preferensi model per proyek.
   - `session_meta`: judul kustom, status pin/arsip, layout pane terakhir, draft prompt yang belum terkirim.
   - `app_preferences`: tema (`dark` / `light` / `system`), font size, view density, pengaturan notifikasi, URL `9router` health check.

---

## 8. Risiko Teknis & Mitigasi

| Risiko | Dampak | Mitigasi |
| :--- | :--- | :--- |
| **Perubahan format `stream-json` saat `claude` CLI auto-update** | Parser event gagal menampilkan pesan/tool card | Buat *adapter layer* parser yang defensif: event dengan `type` tidak dikenal tetap ditampilkan sebagai fallback raw JSON collapsible (tidak pernah crash UI), plus unit test snapshot terhadap sampel NDJSON real dari `claude 2.1.331`. |
| **Protokol `--permission-prompts host` memiliki skema control packet khusus** | Approval card tidak merespons atau timeout | **WAJIB lakukan 1 spike kecil (1–2 jam) di Fase 0** untuk menangkap payload stdin/stdout aktual dari `claude --print --input-format stream-json --output-format stream-json --permission-prompts host` sebelum menulis UI penuh! |
| **Koneksi `9router` (`127.0.0.1:20128`) mati atau model rate-limited** | Sesi menggantung tanpa pesan error jelas | Pasang health polling ringan tiap 15 detik + deteksi `system/api_retry` / error stream dari CLI lalu tampilkan banner status yang jelas + tombol ganti model fallback (`all-models` / model lain di `9router`). |
| **Konflik edit saat menjalankan 2 sesi paralel di repo sama** | File saling menimpa | Sediakan peringatan visual jika 2 sesi aktif menunjuk ke `cwd` yang sama, dan tawarkan tombol satu klik **"Run in Git Worktree"**. |
| **WebKitGTK rendering quirks di Linux Wayland (jika pilih Opsi A Tauri)** | Blank screen / flicker GPU di driver tertentu | Uji di Spike Fase 0 dengan env fallback `WEBKIT_DISABLE_DMABUF_RENDERER=1` bila perlu; jika bermasalah, Opsi B (Hono + Chromium app window) bebas dari isu ini. |

---

## 9. Roadmap Implementasi Bertahap

- **Fase 0 — Technical Spike (1–2 hari):**
  - Verifikasi paket JSON aktual dari `claude --print --input-format stream-json --output-format stream-json --include-partial-messages --permission-prompts host` terhadap `9router` lokal di Node.js + Hono.
  - Kunci kontrak JSON bersama (`packages/shared`) dan interface `BackendClient`.
- **Fase 1 — Core MVP di Hono + React (Minggu 1–2):**
  - Monorepo ringan (`apps/web` React 19 + Tailwind v4, `apps/server` Hono + WebSocket + `child_process`, `packages/shared`).
  - Shell layout 3-pane sesuai `DESIGN.md` (Sidebar + Chat Stream + Diff Panel).
  - Engine `Claude CLI Bridge` (start, stream, stop, resume, permission approval card).
  - Integrasi `9router` status + model switcher + session scanner `~/.claude/projects/` + launcher `.desktop` app-window.
- **Fase 2 — Developer Ergonomics V1 (Minggu 3):**
  - Integrated Terminal (`xterm.js` + `node-pty`), File Explorer, Git Worktree isolation, Inline Diff Comments, View Density (`Ctrl+O`), dan Side Chat (`Ctrl+;`).
- **Fase 3 — Polish & Hardening (Minggu 4):**
  - Settings & MCP modal, desktop notifications, keyboard shortcuts lengkap, virtualisasi chat panjang, dan audit keamanan lokal (`127.0.0.1` + CSRF/Origin token).
- **Fase 4 (Opsional) — Native Desktop Packaging dengan Tauri v2 (Rust):**
  - Tambahkan `TauriIpcTransport` dan port backend layer ke Rust (`tokio::process` + `portable-pty`) menggunakan kontrak JSON yang sama tanpa mengubah komponen UI React — menghasilkan binary desktop `.AppImage`/`.deb` ~15 MB bila diinginkan.
