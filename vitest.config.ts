import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@streamable/core": resolve(
        import.meta.dirname,
        "packages/core/src/index.ts",
      ),
      "@streamable/dom": resolve(
        import.meta.dirname,
        "packages/dom/src/index.ts",
      ),
    },
  },
  test: {
    environment: "happy-dom",
    include: ["packages/*/test/**/*.test.ts"],
  },
});
