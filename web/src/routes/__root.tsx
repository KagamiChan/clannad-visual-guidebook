import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router'
import { Provider } from 'jotai'
import { useEffect, type ReactNode } from 'react'
import { LANG_KEY, loadUi, m } from '../i18n'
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

function RootMessage({ missing = false }: { missing?: boolean }) {
  const locale = useLocation({ select: ({ pathname }) => languageFromPath(pathname) ?? DEFAULT_LANG })
  return (
    <main className="book">
      <div className="load-error" role="alert">
        {missing ? m.ui_not_found({}, { locale }) : m.ui_load_failed({}, { locale })}{' '}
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
