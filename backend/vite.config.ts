import { defineConfig } from "vite";
import path from "node:path";

export default defineConfig({
  publicDir: false,
  resolve: {
    alias: {
      "@server": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir: "dist/node",
    emptyOutDir: true,
    ssr: "src/entry.node.ts",
    rollupOptions: {
      output: {
        entryFileNames: "entry.node.js",
        format: "es",
      },
    },
  },
  ssr: {
    target: "node",
  },
});
