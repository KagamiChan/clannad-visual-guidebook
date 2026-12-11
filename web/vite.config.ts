import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import { cloudflare } from '@cloudflare/vite-plugin'
import mdx from '@mdx-js/rollup'
import remarkGfm from 'remark-gfm'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function ibmPlexFontDisplaySwap(): Plugin {
  return {
    name: 'ibm-plex-font-display-swap',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue
        const source = typeof asset.source === 'string' ? asset.source : ''
        if (!source.includes('IBM Plex Sans')) continue
        asset.source = source.replace(/@font-face\{(?![^}]*font-display:)/g, '@font-face{font-display:swap;')
      }
    },
  }
}

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  plugins: [
    ibmPlexFontDisplaySwap(),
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
