import { paraglideVitePlugin } from '@inlang/paraglide-js'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    // UI chrome is compiled from web/messages/*.json into one catalog module
    // per locale. The adapter imports only the active locale's catalog, so
    // inactive UI strings never enter the initial document. Locale selection
    // stays explicit in web/src/i18n.ts; there are no locale URL prefixes, so
    // the existing hash routes are unchanged.
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/paraglide',
      outputStructure: 'locale-modules',
      // Every message call passes its locale explicitly. Keeping only the
      // base-locale fallback means no request can inherit a mutable active
      // locale, URL prefix, cookie or localStorage value from another one.
      strategy: ['baseLocale'],
      emitTsDeclarations: true,
    }),
  ],
})
