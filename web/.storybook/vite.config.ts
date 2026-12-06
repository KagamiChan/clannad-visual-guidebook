import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const repoRoot = path.dirname(webRoot)

// Storybook-only Vite config: Tailwind v4, the app's `@/*` alias and read
// access to the shared locale data. No Cloudflare or TanStack Start plugins.
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(webRoot, 'src'),
    },
  },
  plugins: [tailwindcss()],
  server: {
    fs: {
      allow: [webRoot, repoRoot],
    },
  },
})
