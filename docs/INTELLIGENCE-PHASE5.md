# GitHub Skill Discovery & Gerbang Keamanan Wajib NVIDIA SkillSpector

Ringkasan arsitektur pencarian skill eksternal dari GitHub dengan lapisan keamanan berlapis (*fail-closed*):

- **Gerbang Wajib NVIDIA SkillSpector (Tanpa Opsi Bypass):**
  - Dipasang di virtual environment Python 3.12+ terisolasi (`~/.claude-gui/venvs/skillspector/bin/skillspector`), terpisah dari runtime Node/Electron, dan diperiksa kesehatannya saat startup.
  - Menggunakan flag CLI dan format JSON resmi NVIDIA SkillSpector (`skillspector scan --format json --output <file> --fail-on-incomplete [--no-llm] -- <folder-karantina>`).
  - **Dua Tahap Pemindaian:**
    1. *Static analysis* (`--no-llm`, cepat, offline, gratis) selalu dijalankan pada seluruh direktori karantina (termasuk `SKILL.md`, `scripts/`, `references/`, dan file tersembunyi).
    2. *LLM semantic evaluation* melalui endpoint OpenAI-compatible 9Router (`SKILLSPECTOR_PROVIDER=openai_compatible`, `SKILLSPECTOR_COMPAT_BASE_URL`, `SKILLSPECTOR_COMPAT_API_KEY`, `SKILLSPECTOR_MODEL`) dengan retry hingga 2 model combo dan perbaikan JSON defensif. Bila tahap LLM gagal, hasil diturunkan menjadi `static-only` sehingga auto-install dinonaktifkan dan persetujuan manual diwajibkan.
  - **Pemetaan Verdict Fail-Closed:**
    - Binary tidak ada, crash, timeout, output JSON rusak, atau analisis tidak lengkap -> **BLOCK** (skill tetap di karantina, tidak pernah dianggap lulus).
    - Temuan `critical`/`high` atau rekomendasi `DO_NOT_INSTALL` -> **BLOCK**; hanya dapat di-override manual per skill dengan alasan tertulis yang dicatat di log audit.
    - Temuan `medium`/`low` atau rekomendasi `CAUTION` -> **WARN** (wajib persetujuan eksplisit).
    - `clean` -> lanjut pemeriksaan defense-in-depth & skrip.
- **Karantina, SHA Pinning & Defense-in-Depth:**
  - Skill dari GitHub selalu diunduh dulu ke folder karantina terisolasi (`~/.claude-gui/skill-quarantine/<id>`) yang dipin ke commit SHA eksak (bukan branch mengambang), disertai hash SHA-256 seluruh file.
  - Scanner statis tambahan mendeteksi `curl/wget | sh`, prompt injection (`ignore previous instructions`), upaya menonaktifkan izin/hook, akses `.env`/keychain/SSH, serta obfuskasi base64.
  - Skill dengan file skrip/eksekusi selalu menampilkan kode skripnya di UI dan mewajibkan konfirmasi eksplisit sebelum aktif.
  - Laporan pemindaian disimpan bersama skill di `.skill-meta.json` dan di-cache berdasarkan `(contentHash, toolVersion, commitSha)` sehingga perubahan file/SHA/versi scanner otomatis memicu pemindaian ulang.
  - Konten skill disuntikkan dengan batas instruksi tak tepercaya (*subordinate* terhadap instruksi sistem dan pengguna), tidak pernah dapat menambah izin sendiri, dan mendukung `Nonaktifkan`, `Aktifkan`, `Uninstall` penuh, serta log audit keamanan.
- **Pencarian GitHub & Ketahanan Jaringan:**
  - Menghasilkan 2–3 varian kueri pencarian GitHub, memeringkat kandidat berdasarkan kecocokan deskripsi, status repo terverifikasi, bintang, kebaruan commit, kompatibilitas lisensi, README, ukuran ringkas, dan ketiadaan biner, lalu menyajikan 3 kandidat terbaik di panel **MCP & Skills** (juga dipicu via `/skills find <kueri>` dan tombol **Cari Skill di GitHub**).
  - Menangani mode offline secara halus (agent tetap bekerja tanpa crash) dan rate limit GitHub API lewat cache pencarian, backoff otomatis, serta dukungan GitHub token opsional yang disimpan terenkripsi AES-256-GCM (`0600`).
