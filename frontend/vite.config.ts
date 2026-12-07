import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { cloudflare } from "@cloudflare/vite-plugin";

// The Cloudflare build: the SPA and the Worker (backend/src/entry.cloudflare.ts) in one Vite run.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({ configPath: "../backend/wrangler.jsonc" }),
  ],
  resolve: {
    alias: {
      '@client': path.resolve(__dirname, 'src'),
      '@server': path.resolve(__dirname, '../backend/src'),
    },
  },
})
