import type { Plugin } from 'vite'

/**
 * Injects `font-display: swap;` into self-hosted `@ibm/plex-sans*` `@font-face`
 * declarations, which omit `font-display` upstream. Runs in both Vite dev
 * middleware and production CSS asset emission.
 */
function injectFontDisplaySwap(css: string): string {
  if (!css.includes('IBM Plex Sans')) return css
  return css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
    if (/font-display\s*:/.test(block)) return block
    return block.replace(/\{/, '{font-display:swap;')
  })
}

export function ibmPlexFontDisplaySwap(): Plugin {
  return {
    name: 'ibm-plex-font-display-swap',
    transform(code, id) {
      if (!/plex-(sans|sc|jp)\.css/.test(id) && !id.includes('@ibm/plex-sans')) return
      const next = injectFontDisplaySwap(code)
      return next === code ? undefined : { code: next, map: null }
    },
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue
        if (typeof asset.source !== 'string') continue
        const next = injectFontDisplaySwap(asset.source)
        if (next !== asset.source) asset.source = next
      }
    },
  }
}
