import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import { cloudflare } from '@cloudflare/vite-plugin'
import mdx from '@mdx-js/rollup'
import remarkGfm from 'remark-gfm'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { guidePlannerData } from './vite-planner-plugin.ts'
import { guideSearchIndexes } from './vite-search-plugin.ts'
import { ibmPlexFontDisplaySwap } from './vite-font-plugin.ts'
import { guideOffline } from './vite-offline-plugin.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  plugins: [
    ibmPlexFontDisplaySwap(),
    guideSearchIndexes(),
    guidePlannerData(),
    guideOffline(),
    { ...mdx({ remarkPlugins: [remarkGfm] }), enforce: 'pre' },
    // UI chrome is compiled from web/messages/*.json into one catalog module
    // per locale. Route loaders import the catalog for the active URL prefix.
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/paraglide',
      outputStructure: 'locale-modules',
      strategy: ['baseLocale'],
      emitTsDeclarations: true,
    }),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tanstackStart(),
    react(),
  ],
})
