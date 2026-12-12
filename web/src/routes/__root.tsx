import { HeadContent, Outlet, Scripts, createRootRoute, useLocation } from '@tanstack/react-router'
import { Provider } from 'jotai'
import { use, useEffect, type ReactNode } from 'react'
import { LANG_KEY, loadUi, m } from '../i18n'
import { DEFAULT_LANG, languageFromPath } from '../language'
import { plexSansUrl } from '../fonts'
import { activeOfflineWorker } from '../offline-client'
import { SiteShell } from '../SiteShell'
import { BrandWordmark } from '../brand'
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

const rootCopy = {
  'zh-CN': { missing: '找不到这个页面', error: '页面加载失败', home: '返回首页', guide: '打开攻略手册' },
  en: { missing: 'Page not found', error: 'Could not load this page', home: 'Back to Home', guide: 'Open Walkthrough' },
  ja: { missing: 'ページが見つかりません', error: 'ページを読み込めませんでした', home: 'ホームへ戻る', guide: '攻略チャートを開く' },
}

function RootMessage({ missing = false }: { missing?: boolean }) {
  const lang = useLocation({ select: ({ pathname }) => languageFromPath(pathname) })
  const locale = lang ?? DEFAULT_LANG
  // The client entry preloads catalogs only for URLs with a language prefix.
  if (missing && !lang && typeof window !== 'undefined') use(loadUi(locale))
  const copy = rootCopy[locale]
  const home = `/${LANG_KEY[locale]}/`
  const card = (
    <div className="flex flex-1 items-center justify-center px-4">
      <div className="load-error w-full max-w-md" role="alert">
        {missing && <span className="tracking-widest text-[var(--ink-muted)]">404</span>}
        <h1 className="text-xl font-medium text-[var(--ink-primary)]">{missing ? copy.missing : copy.error}</h1>
        <div className="mt-2 flex flex-wrap justify-center gap-2 font-medium">
          <a className="rounded-lg bg-[var(--accent-sky)] px-4 py-2 text-white hover:bg-[var(--accent-sky-deep)]" href={home}>
            {copy.home}
          </a>
          <a className="rounded-lg border border-[var(--accent-sky-border)] px-4 py-2 text-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-soft)]" href={home + 'guide/public/apr-14'}>
            {copy.guide}
          </a>
        </div>
      </div>
    </div>
  )
  try {
    // The root boundary can run before the shell's UI catalog is available.
    m.ui_site_home({}, { locale })
  } catch {
    return (
      <div className="site-shell flex min-h-dvh flex-col">
        <header className="border-b border-[var(--border-soft)] p-4"><a href={home}><BrandWordmark /></a></header>
        <main id="main" className="flex flex-1">{card}</main>
      </div>
    )
  }
  return <SiteShell lang={locale}>{card}</SiteShell>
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
