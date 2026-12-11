import { Link } from '@tanstack/react-router'
import { BookOpen } from 'lucide-react'
import type { ReactNode } from 'react'
import { BrandWordmark, LightOrbMark } from './brand'
import { LANG_KEY, m, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import { sectionLink } from './manifest'

const navLink =
  'inline-flex items-center rounded-lg px-2.5 py-1.5 text-[0.84rem] font-medium text-[var(--ink-secondary)] no-underline transition-colors hover:bg-[var(--accent-sky-soft)] hover:text-[var(--accent-sky-deep)] aria-[current=page]:bg-[var(--accent-sky-soft)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--accent-sky-deep)] max-[639px]:px-2 max-[639px]:py-1 max-[639px]:text-[0.8rem]'

const guideNavLink =
  'inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/80 px-2.5 py-1.5 text-[0.84rem] font-medium text-[var(--accent-sky-deep)] no-underline transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)] max-[639px]:px-2 max-[639px]:py-1 max-[639px]:text-[0.8rem]'

export function SiteShell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const params = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }
  return (
    <div className="site-shell flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <a
        className="skip-link fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)] no-underline shadow-md focus:translate-y-0"
        href="#main"
      >
        {m.ui_skip({}, locale)}
      </a>
      <header className="site-header sticky top-0 z-30 border-b border-[var(--border-soft)] bg-[var(--bg-mast)] backdrop-blur-md">
        <div className="spring-hairline h-[2px] w-full" aria-hidden="true" />
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-0 px-4 sm:min-h-[54px] sm:flex-nowrap sm:px-6">
          <Link
            to="/$lang/"
            params={params}
            activeOptions={{ exact: true }}
            aria-label={m.ui_site_home({}, locale)}
            className="flex h-12 shrink-0 items-center no-underline sm:h-[54px]"
          >
            <BrandWordmark className="hidden sm:inline-flex" />
            <BrandWordmark compact className="inline-flex sm:hidden" />
          </Link>
          <div className="flex items-center sm:order-last">
            <LocaleSwitcher lang={lang} />
          </div>
          <nav
            aria-label={m.ui_site_nav({}, locale)}
            className="order-last flex w-full flex-wrap items-center gap-1 border-t border-[#e8eff6] py-1.5 sm:order-none sm:ml-auto sm:w-auto sm:flex-nowrap sm:gap-1.5 sm:border-t-0 sm:py-0"
          >
            <Link to="/$lang/timeline" params={params} className={navLink}>
              {m.ui_site_timeline({}, locale)}
            </Link>
            <Link to="/$lang/buy" params={params} className={navLink}>
              {m.ui_site_buy({}, locale)}
            </Link>
            <Link to="/$lang/about" params={params} className={navLink}>
              {m.ui_about_title({}, locale)}
            </Link>
            <Link {...sectionLink('public/apr-14', lang)} className={guideNavLink}>
              <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
              <span>{m.ui_site_guide({}, locale)}</span>
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-[var(--border-soft)] bg-white/75 px-4 py-6 text-center text-sm text-muted-foreground sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-center gap-2 text-[0.82rem] text-[var(--ink-muted)]">
          <LightOrbMark size={16} />
          <span className="font-light tracking-[0.2em] text-[var(--ink-primary)]">CLANNAD</span>
          <span aria-hidden="true">·</span>
          <span>KamiKey / KeyFC</span>
        </div>
      </footer>
    </div>
  )
}
