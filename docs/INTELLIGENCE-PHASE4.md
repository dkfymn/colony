# Auto-Learn (Refleksi Background, Memori Terstruktur & Self-Improving Skills)

Ringkasan arsitektur dan fitur pembelajaran otomatis yang aman dan transparan:

- **Pemicu Pembelajaran (Non-Blocking):**
  - Tugas selesai dan verifikasi proyek lulus -> refleksi latar belakang tanpa memblokir UI (paling banyak 1 panggilan model kecil `fast`).
  - Koreksi eksplisit pengguna di chat, penolakan hunk diff, atau penolakan saran skill -> refleksi latar belakang.
  - Alur multi-langkah berulang (`>= 2x`) -> otomatis mengusulkan kandidat skill prosedural baru.
  - Kegagalan verifikasi melewati batas retry -> refleksi post-mortem.
- **Format Terstruktur & Penyimpanan:**
  - Setiap hasil refleksi berbentuk ringkas (`type`: `fact | preference | procedure | pitfall`, `scope`: `project | global`, `content`, `evidence`, `confidence`, `createdAt`, `lastUsedAt`, `usageCount`).
  - `fact`, `preference`, dan `pitfall` yang disetujui disimpan ke file memori lintas sesi (`QualityManager`) sehingga otomatis diterapkan di sesi berikutnya.
  - `procedure` yang disetujui menghasilkan draft skill di `.agent/skills-learned/<nama>/SKILL.md` (`status: draft`) dan otomatis naik menjadi `status: active` setelah dipakai sukses `N` kali (default `3`) atau dipromosikan manual.
- **Keamanan & Kualitas:**
  - **Redaksi Rahasia & PII:** Semua input dan output refleksi melewati sanitasi rahasia (kunci API, token, password, JWT, email, code dump) dan filter anti prompt-injection; konten tak tepercaya tidak pernah dipelajari sebagai instruksi.
  - **Antrean Tinjauan (`/learn`):** Default mode `always_ask` (atau opsional `auto_accept` di atas ambang confidence). Mendukung `Setujui`, `Edit`, `Tolak`, dan 1-klik `Lupakan` (*forget this*).
  - **Deduplikasi, Blocklist Penolakan & Kontradiksi:** Entri serupa digabung otomatis, pembelajaran yang ditolak tidak pernah diusulkan ulang, dan kontradiksi dengan catatan lama selalu meminta keputusan pengguna (*Gunakan yang Baru* vs *Pertahankan yang Lama*).
  - **Self-Improving Skills & Decay:** Koreksi saat skill aktif menghasilkan usulan patch unified diff untuk `SKILL.md` yang memerlukan persetujuan pengguna; catatan yang tidak terpakai melampaui ambang hari decay diusulkan untuk dibersihkan.
