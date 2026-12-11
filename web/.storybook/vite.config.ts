import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mdx from '@mdx-js/rollup'
import remarkGfm from 'remark-gfm'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { guidePlannerData } from '../vite-planner-plugin.ts'
import { guideSearchIndexes } from '../vite-search-plugin.ts'
import { ibmPlexFontDisplaySwap } from '../vite-font-plugin.ts'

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
  plugins: [
    ibmPlexFontDisplaySwap(),
    guideSearchIndexes(),
    guidePlannerData(),
    { ...mdx({ remarkPlugins: [remarkGfm] }), enforce: 'pre' },
    tailwindcss(),
  ],
  server: {
    fs: {
      allow: [webRoot, repoRoot],
    },
  },
})
