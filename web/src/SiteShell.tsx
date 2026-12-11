import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { LANG_KEY, m, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import { sectionLink } from './manifest'

const navLink =
  'rounded px-2 py-1 hover:underline aria-[current=page]:font-bold aria-[current=page]:underline'

export function SiteShell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const params = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }
  return (
    <div className="site-shell flex min-h-dvh flex-col">
      <a
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-card focus:p-2"
        href="#main"
      >
        {m.ui_skip({}, locale)}
      </a>
      <header className="bg-[var(--bg-mast)] text-primary-foreground">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <Link
            to="/$lang/"
            params={params}
            activeOptions={{ exact: true }}
            aria-label={m.ui_site_home({}, locale)}
            className="font-serif text-2xl font-semibold"
          >
            CLANNAD
          </Link>
          <nav aria-label={m.ui_site_nav({}, locale)} className="order-last flex flex-wrap gap-y-2 text-sm sm:order-none">
            <Link to="/$lang/timeline" params={params} className={navLink}>
              {m.ui_site_timeline({}, locale)}
            </Link>
            <Link to="/$lang/buy" params={params} className={navLink}>
              {m.ui_site_buy({}, locale)}
            </Link>
            <Link to="/$lang/about" params={params} className={navLink}>
              {m.ui_about_title({}, locale)}
            </Link>
            <Link {...sectionLink('public/apr-14', lang)} className={navLink}>
              {m.ui_site_guide({}, locale)}
            </Link>
          </nav>
          <LocaleSwitcher lang={lang} />
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="border-t border-border px-5 py-4 text-center text-sm text-muted-foreground">
        CLANNAD · KamiKey / KeyFC
      </footer>
    </div>
  )
}
