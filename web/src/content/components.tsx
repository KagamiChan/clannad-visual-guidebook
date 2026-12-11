import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Gamepad2,
  Info,
  Monitor,
  ShoppingBag,
} from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { LANG_KEY, m, type Lang } from '../i18n'
import { RouteIcon } from '../icons'
import { manifest, sectionLink } from '../manifest'
import rapeseed from '../rapeseed.webp'
import { editions, type EditionId } from './editions'
import { timeline, type TimelineId } from './timeline'

const miscLogos = import.meta.glob<string>('../assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

const PREVIEW_ROUTES = ['public', 'nagisa', 'tomoyo', 'fujibayashi', 'kotomi', 'fuuko', 'after-story']

function CreditLogos({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const labels = {
    kami: m.ui_credits_logos_kami({}, locale),
    keyfc: m.ui_credits_logos_keyfc({}, locale),
    clannad: m.ui_credits_logos_clannad({}, locale),
  }

  return (
    <div className="credit-logos mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-[#f5f9fc] px-5 py-4">
      <div className="flex flex-wrap items-center gap-4">
        {manifest.assets?.creditLogos?.map(({ key, file }) => (
          <img
            key={key}
            className="h-7 w-auto"
            src={miscLogos['../assets/guidebook/Ori/' + file]}
            alt={labels[key as keyof typeof labels]}
          />
        ))}
      </div>
      <span className="text-xs font-medium tracking-wide text-muted-foreground">
        2008 · KamiKey / KeyFC
      </span>
    </div>
  )
}

function Callout({ title, kind = 'info', children }: {
  title: string
  kind?: 'info' | 'spoiler'
  children: ReactNode
}) {
  return kind === 'spoiler' ? (
    <details className="editorial-callout">
      <summary>{title}</summary>
      {children}
    </details>
  ) : (
    <aside className="editorial-callout" aria-label={title}>
      <strong>
        <Info size={14} strokeWidth={2.1} aria-hidden="true" />
        <span>{title}</span>
      </strong>
      {children}
    </aside>
  )
}

function TimelineList({ lang, labels }: { lang: Lang; labels: Record<TimelineId, string> }) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  return (
    <ol className="release-timeline" role="list">
      {timeline.map(({ id, date, source }) => {
        const year = date.slice(0, 4)
        const host = new URL(source).hostname.replace(/^www\./, '')
        return (
          <li key={id}>
            <div className="release-timeline-card">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-md border border-[#c5dceb] bg-[#ebf5fb] px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                    {year}
                  </span>
                  <time dateTime={date}>{format.format(new Date(date))}</time>
                </div>
                <a
                  href={source}
                  className="text-base font-semibold text-foreground no-underline decoration-primary/40 underline-offset-4 hover:text-primary hover:underline"
                >
                  {labels[id]}
                </a>
                <span className="text-xs text-muted-foreground">{host}</span>
              </div>
              <a
                href={source}
                aria-hidden="true"
                tabIndex={-1}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground no-underline transition-colors hover:border-primary/40 hover:text-primary"
              >
                <ArrowUpRight size={15} />
              </a>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function EditionCard({ id, storeLabel, children }: {
  id: EditionId
  storeLabel: string
  children: ReactNode
}) {
  const { platform, publisher, url } = editions[id]
  const host = new URL(url).hostname.replace(/^www\./, '')
  const Icon = id === 'steam' ? Monitor : Gamepad2
  return (
    <section className="store-edition">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#c5dceb] bg-[#ebf5fb] text-primary">
            <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="m-0 border-0 p-0 text-lg font-semibold leading-snug text-foreground [overflow-wrap:normal]">{platform}</h2>
            <p className="m-0 text-xs font-medium text-muted-foreground [overflow-wrap:normal]">{publisher}</p>
          </div>
        </div>
        <span className="max-w-full truncate rounded-full border border-border bg-background px-2.5 py-0.5 text-[0.7rem] font-medium text-muted-foreground">
          {host}
        </span>
      </div>
      <div className="mb-4 text-sm leading-relaxed text-[#364d5d] [&>p]:m-0">{children}</div>
      <a href={url} className="store-link">
        <span>{storeLabel}</span>
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </section>
  )
}

function ScrollableTable(props: ComponentPropsWithoutRef<'table'>) {
  return (
    <div className="my-5 overflow-x-auto rounded-xl border border-border bg-card shadow-2xs">
      <table {...props} />
    </div>
  )
}

export const mdxComponents = {
  table: ScrollableTable,
  Callout,
  CreditLogos,
  EditionCard,
  TimelineList,
} satisfies MDXComponents

export function ContentProse({ Content, lang, home = false }: {
  Content: MDXContent
  lang: Lang
  home?: boolean
}) {
  const locale = { locale: lang }
  const params = { lang: LANG_KEY[lang] }

  if (!home) {
    return (
      <div className="site-editorial-wrap flex-1 px-4 py-8 sm:px-8 sm:py-12">
        <div className="mx-auto max-w-4xl">
          <div className="site-editorial-folio">
            <article className="site-prose" lang={lang}>
              <Content lang={lang} components={mdxComponents} />
            </article>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="site-frontispiece flex-1">
      <section className="mx-auto max-w-6xl px-4 pt-7 pb-8 sm:px-8 sm:pt-11 sm:pb-10">
        <div className="site-home-grid">
          <div className="flex flex-col">
            <div className="mb-2.5 inline-flex w-fit items-center gap-2 rounded-full border border-[#d0e2ee] bg-white/85 px-3 py-1 text-xs font-medium tracking-wide text-muted-foreground shadow-2xs">
              <span className="wordmark-orb h-2 w-2" aria-hidden="true" />
              <span>Visual Art&apos;s / Key · 2004</span>
            </div>
            <article className="site-prose site-home-prose" lang={lang}>
              <Content lang={lang} components={mdxComponents} />
            </article>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                {...sectionLink('public/apr-14', lang)}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground no-underline shadow-[0_6px_18px_-6px_rgba(25,91,125,0.55)] transition-colors hover:bg-[#144a66]"
              >
                <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
                <span>{m.ui_site_guide({}, locale)}</span>
                <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>
            <div className="mt-5 flex items-center gap-2 border-t border-border/80 pt-3.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                {PREVIEW_ROUTES.map((routeId) => (
                  <RouteIcon key={routeId} routeId={routeId} size={17} />
                ))}
              </span>
              <span className="ml-1 tabular-nums">KamiKey / KeyFC · 2008</span>
            </div>
          </div>

          <div className="site-home-frame">
            <img
              src={rapeseed}
              alt=""
              width={1280}
              height={853}
              className="site-home-photo"
            />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-10 sm:px-8 sm:pb-12">
        <div className="grid grid-cols-1 gap-4 border-t border-border/80 pt-6 md:grid-cols-3">
          <Link
            to="/$lang/timeline"
            params={params}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card/92 p-5 no-underline shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-[#9ec4da] hover:shadow-[var(--shadow-card-hover)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#c8dfee] bg-[#ecf6fb] text-primary">
                <Calendar size={17} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="text-xs font-medium tabular-nums text-muted-foreground">2004 — 2019</span>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-foreground group-hover:text-primary">
                  {m.ui_site_timeline({}, locale)}
                </span>
                <ArrowRight size={15} className="text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
              </div>
              <p className="mt-1 mb-0 text-xs text-muted-foreground">Windows · Steam · Nintendo Switch</p>
            </div>
          </Link>

          <Link
            to="/$lang/buy"
            params={params}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card/92 p-5 no-underline shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-[#9ec4da] hover:shadow-[var(--shadow-card-hover)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#eedbb0] bg-[#fdf6e2] text-[#9b6614]">
                <ShoppingBag size={17} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-muted-foreground">PC · Switch</span>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-foreground group-hover:text-primary">
                  {m.ui_site_buy({}, locale)}
                </span>
                <ArrowRight size={15} className="text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
              </div>
              <p className="mt-1 mb-0 text-xs text-muted-foreground">Steam · Nintendo eShop</p>
            </div>
          </Link>

          <Link
            to="/$lang/about"
            params={params}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-card/92 p-5 no-underline shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-[#e6bfd0] hover:shadow-[var(--shadow-card-hover)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#f0cdd7] bg-[#fdf2f5] text-[#b04b68]">
                <Info size={17} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="text-xs font-medium tabular-nums text-muted-foreground">2008</span>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-foreground group-hover:text-primary">
                  {m.ui_about_title({}, locale)}
                </span>
                <ArrowRight size={15} className="text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
              </div>
              <p className="mt-1 mb-0 text-xs text-muted-foreground">KamiKey · KeyFC · RLdev</p>
            </div>
          </Link>
        </div>
      </section>
    </div>
  )
}
