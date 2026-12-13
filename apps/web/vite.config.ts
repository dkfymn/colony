import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Proxy dev /v1 -> server nyata lokal. Token TIDAK ditulis, dibaca,
    // atau disuntikkan config ini: browser mengirim header
    // X-Claude-Gui-Token dari HttpBackendClient, yang sumbernya hanya
    // VITE_CLAUDE_GUI_TOKEN dari launcher (tanpa token, client gagal
    // sebelum fetch). Browser tidak membaca ~/.claude-gui/server-token.
    // Origin browser (localhost:5173) dibiarkan apa adanya — server
    // punya allowlist dev untuknya. Proxy meneruskan respons streaming
    // (SSE/fetch reader) apa adanya tanpa buffering khusus di config ini.
    proxy: {
      "/v1": {
        target: "http://127.0.0.1:4317",
        changeOrigin: true,
      },
    },
  },
});
