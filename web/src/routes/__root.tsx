import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router'
import { Provider } from 'jotai'
import type { ReactNode } from 'react'
import { DEFAULT_LANG, languageFromPath } from '../language'
import '../style.css'

export const Route = createRootRoute({
  component: RootComponent,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'CLANNAD' },
      {
        name: 'description',
        content:
          'An interactive edition of the 2008 CLANNAD guide with routes, choices, conditions and progress tracking.',
      },
    ],
    links: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Sans+JP:wght@400;500;600;700&family=IBM+Plex+Sans+SC:wght@400;500;600;700&display=swap',
      },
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
