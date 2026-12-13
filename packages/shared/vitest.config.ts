import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@claude-gui/shared": resolve(here, "src/index.ts"),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
