import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router'
import { Provider } from 'jotai'
import { useEffect, type ReactNode } from 'react'
import { LANG_KEY, loadUi, m, type Lang } from '../i18n'
import { DEFAULT_LANG, languageFromPath } from '../language'
import { plexSansUrl } from '../fonts'
import { activeOfflineWorker } from '../offline-client'
import '../style.css'

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    await loadUi(languageFromPath(location.pathname) ?? DEFAULT_LANG)
  },
  component: RootComponent,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'CLANNAD' },
      { name: 'theme-color', content: '#fbfcfa' },
    ],
    links: [
      { rel: 'stylesheet', href: plexSansUrl },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: () => <RootMessage missing />,
  errorComponent: () => <RootMessage />,
})

const rootFallbacks = {
  'zh-CN': { ui_not_found: '找不到这个章节', ui_load_failed: '载入失败' },
  en: { ui_not_found: 'Chapter not found', ui_load_failed: 'Could not load the chapter' },
  ja: { ui_not_found: 'この章が見つかりません', ui_load_failed: '読み込みに失敗しました' },
}

function rootMessageText(locale: Lang, key: 'ui_not_found' | 'ui_load_failed') {
  try {
    return m[key]({}, { locale })
  } catch {
    // The root boundary also handles failures to load the UI catalog itself.
    return rootFallbacks[locale][key]
  }
}

function RootMessage({ missing = false }: { missing?: boolean }) {
  const locale = useLocation({ select: ({ pathname }) => languageFromPath(pathname) ?? DEFAULT_LANG })
  return (
    <main className="book">
      <div className="load-error" role="alert">
        {rootMessageText(locale, missing ? 'ui_not_found' : 'ui_load_failed')}{' '}
        <a href={`/${LANG_KEY[locale]}/`}>CLANNAD</a>
      </div>
    </main>
  )
}

function RootComponent() {
  useEffect(() => {
    void activeOfflineWorker().catch(() => {})
  }, [])
  return (
    <Provider>
      <Outlet />
    </Provider>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  const lang = useLocation({ select: ({ pathname }) => languageFromPath(pathname) ?? DEFAULT_LANG })
  return (
    <html lang={lang}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
