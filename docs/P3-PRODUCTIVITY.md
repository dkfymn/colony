# Produktivitas & GUI

Ringkasan fitur produktivitas dan antarmuka desktop yang tersedia di Claude GUI:

- **`@` References Autocomplete:** Ketik `@` di Composer untuk memilih `@file`, `@folder`, `@url`, `@git-diff`, atau `@terminal-last` dengan fuzzy search. Setiap referensi dibungkus batas jelas (`<<<BEGIN ...>>>` / `<<<END ...>>>`), disensor dari secret, dan menampilkan peringatan bila konten dipotong karena melebihi batas ukuran.
- **Image Input & Vision Check:** Paste (`Ctrl+V`), drag & drop, atau pilih screenshot langsung di Composer. Bila model aktif terdeteksi tidak mendukung vision, UI menampilkan peringatan sebelum pesan dikirim.
- **Custom Slash Commands & On-Demand Skills:** File markdown di `.agent/commands/*.md` (atau `.claude/commands/*.md`) otomatis menjadi perintah `/nama` dengan dukungan argumen `$ARGUMENTS` / `$1`. Folder skill di `.agent/skills/<nama>/SKILL.md` beserta `scripts/` dimuat hanya saat diminta (`/skill:<nama>`), tidak pernah memenuhi konteks sesi secara default.
- **Visual Diff Review Per-Hunk:** Panel **Diff** mendukung tampilan Unified dan Side-by-Side (Split) dengan tombol **Accept** (stage) dan **Reject** (revert) per hunk, per file, maupun seluruh proyek.
- **Live Preview & 1-Klik Kirim Console Error:** Panel **Preview** memuat dev server lokal (`localhost` / `127.0.0.1`), mendukung auto-reload setelah edit, switch viewport (Desktop/Tablet/Mobile), serta menangkap `console.error` / uncaught error agar bisa dikirim ke agent dalam 1 klik.
- **Parallel Session Tabs:** Tab bar di atas timeline memungkinkan membuka beberapa sesi/proyek sekaligus secara paralel, masing-masing dengan checkpoints, permissions, dan stream SSE terpisah.
- **Always-Responsive Stop (`< 1s`):** Tombol Stop langsung menghentikan stream model, mematikan child process terkait, dan mengambil snapshot checkpoint konsistensi agar state tetap bisa di-undo.
- **Desktop Notification & Sound:** Notifikasi desktop native (Electron) + chime lembut saat tugas panjang selesai atau saat agent menunggu persetujuan izin; dapat diatur di **Settings → General & Appearance**.
- **Transparent Logs & Copy Error Details:** Panel **Logs** menampilkan seluruh request model (secret disensor), tool calls, output, dan durasi (`ms`), lengkap dengan tombol **Export JSON** serta tombol **Copy details** pada pesan error.
