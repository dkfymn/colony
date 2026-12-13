# Auto Skill Selection (Progressive Disclosure)

Ringkasan fitur seleksi skill otomatis:

- **Progressive Disclosure Index:** Hanya metadata ringan (`name`, `description`, `tags`, dan daftar path `scripts/` & `references/`) yang diindeks secara baseline dengan batas ketat default `2.000` token (tetap di bawah budget walau terpasang 50+ skill). Isi penuh `SKILL.md` baru dimuat setelah skill terpilih, dan dibatasi oleh hard token cap per turn (`3.000` token default).
- **Pipeline Seleksi Murah-Dulu:**
  1. Invokasi eksplisit (`/skill:<nama>`) dan override sesi (**Swap**) selalu menang.
  2. Pencocokan cepat berbasis nama, `tags`, dan kata kunci deskripsi.
  3. Bila hasil ambigu, menjalankan maksimal 1 panggilan model kecil (`fast`) hanya dengan indeks ringkas; degradasi lembut ke skor keyword bila model sedang rate-limit/offline.
  4. Ambang batas (`threshold = 0.45`): permintaan yang tidak relevan tidak memuat skill apa pun dan menandai `suggestDiscovery` untuk pencarian skill baru.
- **Kontrol UI & Feedback Sesi:** Banner **Using skill: `<nama>`** di atas Composer menampilkan alasan pemilihan, perkiraan token, dropdown **Swap** untuk mengganti/menonaktifkan skill, dan tombol **Tolak** agar skill tidak disarankan ulang pada tugas/sesi yang sama sekaligus mencatat feedback ke `~/.claude-gui/skill-feedback.json`.
