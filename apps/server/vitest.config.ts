import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

// Shared package diekspor sebagai source TS (packages/shared/src/index.ts);
// alias membuat vitest (dan tsx lewat tsconfig tidak diperlukan) membaca
// source yang sama persis dengan yang di-typecheck oleh workspace shared.
const sharedSrc = resolve(here, "..", "..", "packages", "shared", "src", "index.ts");

export default defineConfig({
  resolve: {
    alias: {
      "@claude-gui/shared": sharedSrc,
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
