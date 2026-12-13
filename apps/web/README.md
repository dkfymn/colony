# @claude-gui/web

## Mode backend

- Default: mock (`MockBackendClient`). Tanpa env backend, aplikasi tidak
  memicu jaringan saat import/store dibuat; mock tetap fallback dan test double.
- HTTP ke server nyata: pilih eksplisit lewat env yang diisi launcher:

```env
VITE_CLAUDE_GUI_BACKEND=http
VITE_CLAUDE_GUI_TOKEN=<token-dari-launcher-server>
# opsional, default http://127.0.0.1:4317
VITE_API_BASE_URL=http://127.0.0.1:4317
```

Token hanya berasal dari `VITE_CLAUDE_GUI_TOKEN` yang diisi launcher.
Tidak ada token placeholder/fallback di `apps/web/src` maupun
`vite.config.ts`, dan browser tidak membaca
`~/.claude-gui/server-token`. Proxy Vite `/v1` hanya meneruskan request
ke server lokal; proxy tidak menyuntik token dan config tidak menyimpan
kredensial. Header `Origin` browser dibiarkan; server allowlist dev
menerima origin Vite lokal.

Bila mode HTTP dipilih tanpa token, client gagal eksplisit sebelum
request dikirim (`MissingBackendTokenError`, pesan menyebut
`VITE_CLAUDE_GUI_TOKEN`); factory tidak diam-diam jatuh ke mock setelah
mode HTTP dipilih. `subscribeEvents` tanpa token tidak membuka koneksi
sama sekali.

Jangan menulis token nyata di repo, README, atau config. Contoh di atas
hanya nama variabel, bukan kredensial.

## Test

```sh
npm test --workspace=@claude-gui/web
npm run typecheck --workspace=@claude-gui/web
npm run build --workspace=@claude-gui/web
```

Smoke test `src/lib/transport/vite-proxy.smoke.test.ts` membuktikan
bentuk proxy `/v1` di `vite.config.ts` (target lokal, tanpa header paksa)
dan jalur token uji sintetis melewati Vite dev server ephemeral menuju
upstream stub lokal. Ia tidak menjalankan server nyata atau Claude SDK.
