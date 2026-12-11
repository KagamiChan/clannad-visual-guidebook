import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router'
import { Provider } from 'jotai'
import { useEffect, type ReactNode } from 'react'
import { DEFAULT_LANG, languageFromPath } from '../language'
import { plexSansUrl } from '../fonts'
import { activeOfflineWorker } from '../offline-client'
import '../style.css'

export const Route = createRootRoute({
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
  notFoundComponent: () => (
    <main className="book">
      <p role="alert">
        Page not found. <a href="/">CLANNAD</a>.
      </p>
    </main>
  ),
  errorComponent: ({ error }) => (
    <main className="book">
      <div className="load-error" role="alert">
        <span>{error instanceof Error ? error.message : 'The guide could not be loaded.'}</span>{' '}
        <a href="/">CLANNAD</a>
      </div>
    </main>
  ),
})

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
