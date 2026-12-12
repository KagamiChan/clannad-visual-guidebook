import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { BrandWordmark, LightOrbMark } from './brand'
import { LANG_KEY, m, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import { sectionLink } from './manifest'

const navLink =
  'inline-flex items-center self-stretch shrink-0 border-b-2 border-transparent px-1 py-1 text-[0.78rem] font-medium text-[var(--ink-secondary)] no-underline hover:text-[var(--accent-sky-deep)] aria-[current=page]:border-[var(--accent-sky)] aria-[current=page]:text-[var(--accent-sky-deep)] sm:px-2 sm:py-1.5 sm:text-[0.84rem]'

export function SiteHeader({ lang, menu }: { lang: Lang; menu?: ReactNode }) {
  const params = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }
  return (
    <header className="site-header sticky top-0 z-[4] col-span-full flex flex-wrap items-center gap-x-2 border-b border-[var(--border-soft)] bg-[var(--bg-mast)] px-2 shadow-[0_1px_8px_rgba(27,43,58,0.05)] backdrop-blur-md min-[960px]:h-12 min-[960px]:flex-nowrap min-[960px]:gap-x-6 min-[960px]:px-4">
      <div className="spring-hairline absolute inset-x-0 top-0 h-[2px]" aria-hidden="true" />
      <div className="w-8 min-[960px]:hidden">{menu}</div>
      <Link to="/$lang/" params={params} activeOptions={{ exact: true }}
        aria-label={m.ui_site_home({}, locale)}
        className="site-brand brand flex h-12 shrink-0 items-center text-[var(--ink-primary)] no-underline min-[960px]:h-full">
        <BrandWordmark subtitle={m.ui_brand_subtitle({}, locale)} className="hidden min-[960px]:inline-flex" />
        <BrandWordmark compact className="min-[960px]:hidden" />
      </Link>
      <nav aria-label={m.ui_site_nav({}, locale)}
        className="order-last flex h-8 w-full items-center justify-evenly whitespace-nowrap border-t border-[var(--border-soft)] min-[960px]:order-none min-[960px]:h-full min-[960px]:w-auto min-[960px]:gap-1.5 min-[960px]:border-t-0">
        <Link {...sectionLink('public/apr-14', lang)} className={navLink} aria-current={menu ? 'page' : undefined}>
          {m.ui_site_guide({}, locale)}
        </Link>
        <Link to="/$lang/timeline" params={params} className={navLink}>
          {m.ui_site_timeline({}, locale)}
        </Link>
        <Link to="/$lang/buy" params={params} className={navLink}>
          {m.ui_site_buy({}, locale)}
        </Link>
        <Link to="/$lang/about" params={params} className={navLink}>
          {m.ui_site_about_nav({}, locale)}
        </Link>
      </nav>
      <div className="ml-auto">
        <LocaleSwitcher lang={lang} compact={false} />
      </div>
    </header>
  )
}

export function SiteShell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const params = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }
  const guideLabel = m.ui_site_guide({}, locale)
  return (
    <div className="site-shell flex min-h-dvh flex-col bg-[var(--bg-page)]">
      <a
        className="skip-link fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)] no-underline shadow-md focus:translate-y-0"
        href="#main"
      >
        {m.ui_skip({}, locale)}
      </a>
      <SiteHeader lang={lang} />
      <main id="main" className="flex flex-1 flex-col">
        {children}
      </main>
      <footer className="border-t border-[var(--border-soft)] bg-white/75 px-4 py-6 text-center text-sm text-muted-foreground">
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <div className="flex items-center gap-2 text-[0.82rem] text-[var(--ink-muted)]">
            <LightOrbMark size={15} />
            <span className="font-light tracking-[0.2em] text-[var(--ink-primary)]">CLANNAD</span>
            <span aria-hidden="true">·</span>
            <span>{m.ui_site_footer({}, locale)}</span>
          </div>
          <div className="flex flex-wrap justify-center gap-x-2 gap-y-1 text-xs text-[var(--ink-secondary)] sm:gap-x-4 [&_a:hover]:underline">
            <Link {...sectionLink('public/apr-14', lang)}>{guideLabel}</Link>
            <Link to="/$lang/timeline" params={params}>
              {m.ui_site_timeline({}, locale)}
            </Link>
            <Link to="/$lang/buy" params={params}>
              {m.ui_site_buy({}, locale)}
            </Link>
            <Link to="/$lang/about" params={params}>
              {m.ui_site_about_nav({}, locale)}
            </Link>
            <a href="https://github.com/KagamiChan/clannad.moe">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
