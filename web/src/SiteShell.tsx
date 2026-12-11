import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { LANG_KEY, m, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import { sectionLink } from './manifest'

export function SiteShell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const params = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }
  return (
    <div className="site-shell flex min-h-dvh flex-col">
      <a className="skip-link" href="#main">{m.ui_skip({}, locale)}</a>
      <header className="topbar sticky top-0 z-10">
        <div className="mx-auto grid min-h-14 max-w-6xl grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-2 min-[400px]:px-4 sm:grid-cols-[1fr_auto_1fr] sm:px-8">
          <Link
            to="/$lang/"
            params={params}
            activeOptions={{ exact: true }}
            aria-label={m.ui_site_home({}, locale)}
            className="wordmark justify-self-start"
          >
            CLANNAD
          </Link>
          <nav
            aria-label={m.ui_site_nav({}, locale)}
            className="col-span-full row-start-2 flex flex-wrap items-center justify-between gap-x-0.5 sm:col-span-1 sm:row-auto sm:gap-1"
          >
            <Link to="/$lang/timeline" params={params} className="site-nav-link">
              {m.ui_site_timeline({}, locale)}
            </Link>
            <Link to="/$lang/buy" params={params} className="site-nav-link">
              {m.ui_site_buy({}, locale)}
            </Link>
            <Link to="/$lang/about" params={params} className="site-nav-link">
              {m.ui_about_title({}, locale)}
            </Link>
            <Link {...sectionLink('public/apr-14', lang)} className="site-nav-link inline-flex items-center gap-1 text-primary">
              {m.ui_site_guide({}, locale)}
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </nav>
          <div className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
            <LocaleSwitcher lang={lang} />
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 scroll-mt-28">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <div className="border-t border-border py-5 text-xs text-muted-foreground">
          CLANNAD · KamiKey / KeyFC
        </div>
      </footer>
    </div>
  )
}
