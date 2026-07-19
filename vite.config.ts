import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: resolve(import.meta.dirname, "examples/counter"),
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
  build: {
    outDir: resolve(import.meta.dirname, "example-dist"),
    emptyOutDir: true,
  },
});
