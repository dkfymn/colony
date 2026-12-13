# Kualitas Hasil Agent — Panduan Singkat

## Plan Mode (Read-Only → Approve-to-Execute)
- Saat sesi dibuat dengan mode **Plan**, seluruh tool pengubah file (`Write`, `Edit`, `MultiEdit`) maupun perintah shell mutating diblokir keras oleh guard server sampai rencana disetujui.
- Setelah Claude menyajikan rencana di Timeline, klik **Setujui & Jalankan (Ask)** atau **Setujui & Accept Edits** untuk beralih ke mode eksekusi sambil mempertahankan konteks rencana.

## Auto-Verify Setelah Edit
- Buka **Settings (`Ctrl+,`) → Verify & Hooks** untuk mengaktifkan verifikasi otomatis dan mengatur perintah (`npm run typecheck`, `npm run test`, `cargo test`, `pytest`, dll. — dideteksi otomatis dari file proyek).
- Setiap kali agent selesai mengedit file, check dijalankan otomatis. Jika gagal, error dikirim kembali ke agent hingga batas `max auto-fix retry`; jika tetap gagal, kegagalan dilaporkan secara jujur di Timeline.
- Bisa juga dijalankan manual kapan saja lewat tombol **Jalankan Sekarang** atau `Ctrl+K` → *Run Project Verification Now*.

## Instruksi Proyek (`CLAUDE.md` & `AGENTS.md`)
- Kedua nama file (`CLAUDE.md` dan `AGENTS.md`) dimuat otomatis dari folder proyek, parent folder, dan `~/.claude/` pada setiap sesi baru.
- Buka **Settings → Context & Memory** untuk melihat daftar file aktif, men-generate draf awal lewat **Generate CLAUDE.md** / **Generate AGENTS.md**, atau mengeditnya langsung.

## Cross-Session Memory
- Preferensi user (**Global**) dan keputusan proyek (**Proyek ini**) disimpan sebagai file markdown ringan di `~/.claude-gui/memory/` dan otomatis disuntikkan ke sesi berikutnya.
- Dapat dilihat, ditambahkan, dan dihapus permanen dari **Settings → Context & Memory**.

## Hooks Otomatis
- Tambah skrip kustom di **Settings → Verify & Hooks** untuk event `before_tool` (exit non-zero memblokir aksi, stdout menyuntikkan konteks), `after_edit` (mis. auto-formatter pada `*.ts`), `on_finish`, dan `on_error`.
- Variabel environment tersedia untuk skrip: `CLAUDE_HOOK_EVENT`, `CLAUDE_HOOK_TOOL`, `CLAUDE_HOOK_FILE`, `CLAUDE_HOOK_CWD`, `CLAUDE_HOOK_ERROR`.

## Subagent Terisolasi (Read-Only)
- Jalankan subagent `Explorer`, `Planner`, atau `Reviewer` secara terisolasi lewat `Ctrl+K` (*Run Explorer Subagent* / *Run Reviewer Subagent*) — hanya ringkasan akhir yang masuk ke sesi utama tanpa memenuhi context window dengan output mentah.
