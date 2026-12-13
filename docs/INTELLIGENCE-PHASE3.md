# Swarm (Parallel Agents & Live Swarm Board UI)

Ringkasan arsitektur dan fitur eksekusi paralel multi-agent melalui `/swarm <tujuan>` atau tombol **Swarm** di Top Bar:

- **DAG Orchestrator & Approval Mode:**
  - Model `strong` menyusun graf tugas (DAG) berisi daftar subtask, dependensi (`dependsOn`), jenis agent (`explorer`, `planner`, `coder`, `reviewer`, `tester`, atau custom `.agent/agents/*.md`), daftar file yang diperkirakan disentuh (`expectedFiles`), dan kriteria verifikasi.
  - Mendukung mode persetujuan `confirm` (default — pengguna meninjau DAG sebelum dijalankan) atau `auto-approve`.
  - Analisis konflik otomatis saat perencanaan mendeteksi dua tugas independen yang mencantumkan `expectedFiles` sama dan otomatis menyerialisasikannya beserta peringatan jelas.
- **Adaptive Concurrency & Rate-Limit Protection:**
  - Batas paralel default `maxConcurrency = 3` (dapat diatur live `1..8`).
  - Menyebar beban worker ke provider berbeda dalam urutan combo 9Router berdasarkan beban in-flight terkecil.
  - Saat terjadi HTTP `429` / rate limit, `currentConcurrency` langsung diturunkan, provider ditandai cooldown di `ModelRouter`, dan worker di-retry otomatis maksimal 2x menggunakan model cadangan berbeda dengan exponential backoff + jitter. Setelah 2 penyelesaian sukses berturut-turut, concurrency naik perlahan hingga batas.
  - Batas budget global (request, token, durasi) otomatis menjeda swarm dengan ringkasan sementara bila tercapai; `LoopDetector` berjalan per worker.
- **Isolasi File & Keamanan Merge:**
  - Setiap worker yang mengedit file berjalan di git worktree terisolasi (`git worktree add --detach`) atau salinan direktori terisolasi untuk folder non-git.
  - Fase Integrator menggabungkan patch bersih dan menjalankan verifikasi proyek (`QualityManager`) bila dikonfigurasi.
  - Konflik pada file yang sama tidak pernah menimpa secara diam-diam — konflik ditampilkan pada Swarm Board lengkap dengan preview diff dan tombol 1-klik untuk menyelesaikannya di chat.
  - Checkpoint shadow-git dibuat sebelum swarm mulai sehingga tombol **Undo Swarm** mengembalikan workspace secara penuh.
- **Failure Isolation & Stop `< 1s`:**
  - Kegagalan satu worker hanya memblokir task dependennya (`blocked`); cabang independen tetap berjalan sampai selesai.
  - Tombol **Stop All** (dan tombol Stop global) segera menghentikan semua worker, timer retry, serta proses anak dalam `< 1` detik.
- **Swarm Board UI:**
  - Tampilan DAG per lapisan dependensi, kartu status per agent (status, model, aksi berjalan, durasi, token/request, file tersentuh), strip kesehatan provider, kontrol per-agent (`Pause`, `Resume`, `Stop`, `Retry`, `Reassign Model`), kontrol global (`Approve`, `Pause`, `Resume`, `Stop All`, `Undo Swarm`, stepper concurrency), tab **Live Logs & Diff** per kartu, serta layar hasil akhir berisi ringkasan, verifikasi, dan tombol tinjau diff per-hunk.
