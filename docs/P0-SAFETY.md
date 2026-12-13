# P0 Safety & Recovery — Panduan Singkat (F01–F05)

## F01 — Checkpoint / Undo Otomatis
- Sebelum setiap giliran (turn) agent dijalankan, server mengambil snapshot penuh working tree ke repositori shadow-git terisolasi (`~/.claude-gui/checkpoints/<hash>/repo.git`).
- Bekerja baik pada proyek Git maupun folder non-Git tanpa menyentuh `.git/` milik proyek.
- Buka tab **Undo** di TopBar / Inspector (atau `Ctrl+K` → *Open Checkpoints / Undo Timeline*) lalu klik **Restore** pada checkpoint mana pun.
- Perubahan uncommitted milik user otomatis di-snapshot sebagai **Auto-backup** sebelum restore dijalankan, sehingga tidak pernah hilang.

## F02 — Rewind (Chat / Code / Both)
- Klik tombol **Rewind** di bawah bubble pesan user mana pun di Timeline, lalu pilih:
  - **Chat + Code (`both`)**: mengembalikan file proyek ke kondisi sebelum pesan tersebut dan memotong riwayat percakapan.
  - **Code Only (`code`)**: hanya mengembalikan file proyek tanpa menghapus percakapan.
  - **Chat Only (`chat`)**: hanya memotong riwayat percakapan tanpa mengubah file proyek.

## F03 — Per-action Permission & Dangerous Command Guard
- Setiap aksi tool diklasifikasikan ke `read`, `write`, `shell`, `network`, atau `delete`.
- Pola perintah berbahaya (`rm -rf`, `git push --force`, `git reset --hard`, `DROP TABLE`, `curl | sh`, `chmod 777`, `sudo`) **selalu meminta konfirmasi eksplisit** di `PermissionCard` dengan peringatan merah dan menonaktifkan opsi *Always Allow*, bahkan pada mode `acceptEdits`/`auto`.
- Aturan **Always Allow** / **Always Deny** per proyek disimpan di `~/.claude-gui/project-rules.json` (bertahan setelah restart) dan dapat dikelola dari **Settings (`Ctrl+,`) → Permissions & Safety**.

## F04 — Secret Protection
- Akses baca/lampiran file rahasia (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `*credentials*`, `secrets.*`) diblokir secara default oleh `PreToolUse` guard.
- String yang cocok dengan pola API key / token (`sk-*`, `ghp_*`, `AIza*`, `AKIA*`, `Bearer *`, `API_KEY=...`, private key PEM) direduksi menjadi `[REDACTED_SECRET]` sebelum payload dikirim keluar ke model maupun saat ditulis ke event log.
- Penyimpanan secret lokal (`EncryptedSecretStore`) dienkripsi AES-256-GCM (`~/.claude-gui/secrets.enc`, mode `0600`), bukan plain text.

## F05 — Workspace Sandbox
- Seluruh operasi file dan perintah yang mencoba path traversal (`../`), path absolut di luar root proyek, atau symlink escape keluar folder workspace diblokir secara default.
- Pengaturan override per proyek (nonaktif secara default) tersedia di **Settings → Permissions & Safety**.
