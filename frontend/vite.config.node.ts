import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// The SPA alone, for the Node server (backend/dist/node/entry.node.js serves ../client).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@client": path.resolve(__dirname, "src"),
      "@server": path.resolve(__dirname, "../backend/src"),
    },
  },
  build: {
    outDir: "../backend/dist/client",
    emptyOutDir: true,
  },
});
