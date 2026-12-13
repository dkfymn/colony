# P1 Cost & Token Efficiency — Panduan Singkat (F06–F10)

Dirancang khusus untuk pengguna **combo model gratis 9Router** (fokus pada kuota, rate limit, dan context window — tanpa biaya uang).

## F06 — Usage & Quota Meter
- Buka **Settings (`Ctrl+,`) → Usage & Routing** atau klik badge `Hari ini: X req · Yk tok` di atas Composer.
- Menampilkan pemakaian **Input Token**, **Output Token**, dan **Requests** per hari/sesi/model/provider.
- Status setiap provider otomatis ditandai **`healthy`**, **`rate_limited`**, atau **`exhausted`** beserta waktu reset-nya; provider yang exhausted otomatis dilewati oleh router.
- Atur **Soft Limit** (peringatan kuning) dan **Hard Limit** (blokir kirim pesan baru) harian untuk token maupun jumlah request (`0` = tanpa batas).

## F07 & F07b — Combo Fallback, Task Routing & Tool-Call Reliability
- Atur urutan **Combo Fallback** di **Settings → Usage & Routing**.
- Saat model aktif terkena `429` / `5xx` / timeout / empty response, server otomatis menandai cooldown singkat dan beralih ke model sehat berikutnya di combo dalam `< 2 detik` sambil melanjutkan turn.
- **Task-Type Routing**: tugas ringan (*rename/format/ringkas*) diarahkan ke model cepat; tugas berat (*refactor/debug/arsitektur*) diarahkan ke model terkuat di combo.
- Model aktual yang menjawab selalu tampil sebagai badge pada header tiap balasan di Timeline; kamu juga bisa melakukan **override model per pesan** langsung dari pemilih model di Composer.
- **Tool-Call Reliability (F07b)**: `PreToolUse` otomatis memperbaiki JSON tool rusak / alias field yang keliru (`filepath` → `file_path`, `cmd` → `command`, trailing comma, single quote) dan mengembalikan hint skema presisi bila field wajib kurang.

## F08 & F09 — Auto Context Compaction & Lean Context
- Bar pemakaian konteks (`Context: XX% (Yk/Zk)`) + tombol manual **Compact** tampil langsung di atas Composer (dan di `Ctrl+K` → *Compact Session Context*).
- Saat mendekati threshold (default `80%`), turn lama otomatis diringkas menjadi digest (goal, keputusan, file tersentuh, TODO terbuka, serta N turn terakhir verbatim).
- **Lean Context (F09)** memakai context window **terkecil** di dalam combo sebagai budget sesi dan memangkas output tool yang sangat panjang (`head + tail + N lines omitted`).

## F10 — Loop Detection
- Jika tool call + error identik berulang `3×` berturut-turut (atau tidak ada progres edit file setelah `8` turn tool), sesi otomatis dijeda dengan kartu peringatan **Loop Terdeteksi** lengkap dengan ringkasan percobaan terakhir dan tombol **Lanjutkan Sesi** atau **Ganti Model / Combo**.
