import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
void here;

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
});
