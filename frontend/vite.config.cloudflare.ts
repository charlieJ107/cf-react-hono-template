import path from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Cloudflare build and dev server: one Vite run serves and builds the SPA together with the
// Worker (backend/src/runtime/cloudflare/entry.ts, configured by backend/wrangler.jsonc), so `/api`
// needs no proxy. Local D1 state is kept where `wrangler d1 ... --local` in backend/ keeps it. The Node counterpart is vite.config.ts, which also holds the test configuration.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ configPath: '../backend/wrangler.jsonc', persistState: { path: '../backend/.wrangler/state' } })],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    // Fixed: the OIDC redirect URI registered at auth.zhuoling.space includes this port.
    port: 5173,
    strictPort: true,
  },
})
