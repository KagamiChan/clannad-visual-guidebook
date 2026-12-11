import { StartClient } from '@tanstack/react-start/client'
import { hydrateRoot } from 'react-dom/client'
import { loadCore, loadUi } from './i18n'
import { languageFromPath } from './language'

async function start() {
  const pathname = window.location.pathname
  const lang = languageFromPath(pathname)
  if (lang) {
    try {
      // The initial SSR render already has the locale imports in memory.
      // Prepare the same catalogs before React hydrates the browser.
      await Promise.all([
        loadUi(lang),
        /^\/[^/]+\/guide\//.test(pathname) ? loadCore(lang) : undefined,
      ])
    } catch (cause) {
      console.error(cause)
    }
  }
  hydrateRoot(document, <StartClient />)
}

void start()
