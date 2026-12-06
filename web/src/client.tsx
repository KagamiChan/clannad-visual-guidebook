import { StartClient } from '@tanstack/react-start/client'
import { hydrateRoot } from 'react-dom/client'
import { isLang, loadCore, loadUi } from './i18n'

async function start() {
  // The server already decided the locale and wrote it to <html lang>. Reading
  // that attribute keeps the pre-hydration catalog load on the same locale.
  const lang = isLang(document.documentElement.lang) ? document.documentElement.lang : 'zh-CN'
  try {
    await Promise.all([loadCore(lang), loadUi(lang)])
  } catch (cause) {
    console.error(cause)
  }
  hydrateRoot(document, <StartClient />)
}

void start()
