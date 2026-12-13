# Subagents & Unified Slash Command System

Ringkasan fitur kecerdasan agen Tahap 1:

## Subagents
- **Definisi Markdown:** Letakkan file `.agent/agents/<nama>.md` (proyek) atau `~/.agent/agents/<nama>.md` (global). Definisi proyek menimpa global, dan global menimpa built-in.
- **5 Built-in Agents:** `explorer` (read-only search), `planner` (perencanaan read-only), `coder` (edit & shell terkontrol), `reviewer` (review read-only), dan `tester` (jalankan test & laporan).
- **Frontmatter didukung:** `name`, `description`, `tools: [...]` (allowlist ketat), `model: fast | strong | <model-id>`, dan `max_turns`.
- **Keamanan & Efisiensi Konteks:**
  - Setiap subagent memakai konteks terpisah, mewarisi aturan izin & sandbox proyek tanpa pernah eskalasi izin, dan menegakkan batas kedalaman nesting (`maxDepth = 2`).
  - Tool di luar allowlist diblokir dan dilaporkan pada hasil subagent.
  - Hanya ringkasan singkat (`<= maxSummaryTokens`) yang kembali ke konteks sesi utama; transkrip penuh tersimpan di panel **Logs**.

## Unified Slash Command System
- Ketik `/` di Composer untuk membuka palet perintah dengan pencarian fuzzy, deskripsi, label sumber (`built-in`, `project`, `global`, `skill`, `agent`), dan `argument-hint`.
- **15 Perintah Built-in:** `/swarm`, `/agents`, `/skills`, `/plan`, `/compact`, `/rewind`, `/undo`, `/memory`, `/learn`, `/model`, `/usage`, `/init`, `/help`, `/clear`, `/stop`.
- **Perintah Kustom Live:** Menambahkan `.agent/commands/<nama>.md` langsung memunculkan `/<nama>` tanpa restart, mendukung frontmatter `description`, `argument-hint`, `allowed-tools`, `model`, placeholder `$ARGUMENTS`/`$1`, dan referensi `@file`.
- **Perlindungan Perintah Tak Dikenal:** Perintah `/` yang tidak dikenal menampilkan saran terdekat dan tidak pernah diam-diam dikirim sebagai teks chat biasa; `/swarm` tanpa argumen menampilkan panduan penggunaan.
