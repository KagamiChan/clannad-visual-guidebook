import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, ExternalLink, Info, Sparkles } from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { LightOrbMark } from '../brand'
import { m, type Lang } from '../i18n'
import { RouteIcon } from '../icons'
import { manifest, sectionLink } from '../manifest'
import { editions, type EditionId } from './editions'
import { timeline, type TimelineId } from './timeline'

const miscLogos = import.meta.glob<string>('../assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

const PREVIEW_ROUTES = [
  'public',
  'nagisa',
  'tomoyo',
  'fujibayashi',
  'kotomi',
  'fuuko',
  'after-story',
] as const

function CreditLogos({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const labels = {
    kami: m.ui_credits_logos_kami({}, locale),
    keyfc: m.ui_credits_logos_keyfc({}, locale),
    clannad: m.ui_credits_logos_clannad({}, locale),
  }

  return (
    <div className="credit-logos mt-10 flex flex-wrap items-center gap-4 rounded-xl border border-[var(--border-soft)] bg-white px-5 py-4 shadow-[var(--shadow-card)]">
      {manifest.assets?.creditLogos?.map(({ key, file }) => (
        <img
          key={key}
          className="h-7 w-auto opacity-95 transition-opacity hover:opacity-100"
          src={miscLogos['../assets/guidebook/Ori/' + file]}
          alt={labels[key as keyof typeof labels]}
        />
      ))}
    </div>
  )
}

function Callout({
  title,
  kind = 'info',
  children,
}: {
  title: string
  kind?: 'info' | 'spoiler'
  children: ReactNode
}) {
  if (kind === 'spoiler') {
    return (
      <details className="my-5 rounded-xl border border-[#efc9d5] bg-[#fff8fa] px-4 py-3 text-[0.92rem] text-[#5e2d3c] shadow-[var(--shadow-card)]">
        <summary className="cursor-pointer font-semibold text-[#8c324e]">{title}</summary>
        <div className="mt-2">{children}</div>
      </details>
    )
  }
  return (
    <aside
      className="my-5 flex gap-3 rounded-xl border border-[#ead39b] bg-[#fffcf2]/95 px-4 py-3.5 text-[0.92rem] text-[#4c3e20] shadow-[var(--shadow-card)]"
      aria-label={title}
    >
      <Info
        size={17}
        strokeWidth={2}
        className="mt-0.5 shrink-0 text-[var(--accent-gold)]"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 [&>p]:my-1 [&>p:last-child]:mb-0">
        <strong className="block text-[0.86rem] font-semibold text-[#6e4b10]">{title}</strong>
        {children}
      </div>
    </aside>
  )
}

function TimelineList({ lang, labels }: { lang: Lang; labels: Record<TimelineId, string> }) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  return (
    <ol className="release-timeline relative my-8 ml-2.5 list-none space-y-5 border-l-2 border-[#d3e4f3] pl-6 sm:pl-8">
      {timeline.map(({ id, date, source }, index) => (
        <li key={id} className="relative">
          <span
            aria-hidden="true"
            className={
              index === 0
                ? 'absolute -left-[31px] top-4 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[#d89828] bg-[#fff8e1] shadow-[0_0_0_4px_rgba(241,202,105,0.22)] sm:-left-[39px]'
                : 'absolute -left-[31px] top-4 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[var(--accent-sky)] bg-white shadow-[0_0_0_4px_rgba(142,197,240,0.18)] sm:-left-[39px]'
            }
          >
            <span
              className={
                index === 0
                  ? 'h-1.5 w-1.5 rounded-full bg-[#c47f17]'
                  : 'h-1.5 w-1.5 rounded-full bg-[var(--accent-sky)]'
              }
            />
          </span>
          <div className="rounded-xl border border-[var(--border-soft)] bg-white px-5 py-4 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)]">
            <time
              dateTime={date}
              className="inline-flex items-center rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)]/70 px-2.5 py-0.5 text-xs font-semibold tabular-nums tracking-[0.02em] text-[var(--accent-sky-deep)]"
            >
              {format.format(new Date(date))}
            </time>
            <div className="mt-2">
              <a
                href={source}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[1rem] font-medium text-[var(--ink-primary)] !no-underline transition-colors hover:text-[var(--accent-sky)]"
              >
                <span>{labels[id]}</span>
                <ExternalLink
                  size={13}
                  strokeWidth={2}
                  className="ml-1.5 inline-block align-[-2px] text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}

function EditionCard({
  id,
  storeLabel,
  children,
}: {
  id: EditionId
  storeLabel: string
  children: ReactNode
}) {
  const { platform, publisher, url } = editions[id]
  return (
    <section className="store-edition my-5 flex flex-col justify-between gap-4 rounded-2xl border border-[var(--border-soft)] bg-white p-5 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:flex-row sm:items-center sm:p-6">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 border-0 p-0 text-[1.12rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
            {platform}
          </h2>
          <span className="inline-flex items-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
            {publisher}
          </span>
        </div>
        <div className="mt-2 text-[0.92rem] text-[var(--ink-secondary)] [&>p]:my-0">
          {children}
        </div>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-sky)] bg-[var(--accent-sky)] px-4 py-2 text-[0.86rem] font-medium !text-white !no-underline shadow-xs transition-colors hover:border-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-deep)]"
      >
        <span>{storeLabel}</span>
        <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
      </a>
    </section>
  )
}

function ScrollableTable(props: ComponentPropsWithoutRef<'table'>) {
  return (
    <div className="my-6 overflow-x-auto rounded-xl border border-[var(--border-soft)] bg-white shadow-[var(--shadow-card)]">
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

export function ContentProse({
  Content,
  lang,
  variant = 'folio',
}: {
  Content: MDXContent
  lang: Lang
  variant?: 'home' | 'folio'
}) {
  const locale = { locale: lang }

  if (variant === 'home') {
    return (
      <div className="relative">
        <div className="home-hero-backdrop border-b border-[var(--border-soft)]/70">
          <div className="mx-auto max-w-3xl px-5 pt-12 pb-10 sm:px-8 sm:pt-20 sm:pb-14">
            <div className="mb-5 flex items-center gap-2.5">
              <LightOrbMark size={28} />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-3 py-0.5 text-[0.75rem] font-medium tracking-[0.06em] text-[var(--ink-muted)] shadow-xs backdrop-blur-sm">
                <span>Visual Art&apos;s / Key</span>
                <span aria-hidden="true">·</span>
                <span>2004</span>
              </span>
            </div>
            <article className="site-prose site-prose-home rounded-2xl border border-white/85 bg-white/84 px-6 py-7 shadow-[0_14px_38px_rgba(27,43,58,0.07)] backdrop-blur-md sm:px-9 sm:py-9">
              <Content lang={lang} components={mdxComponents} />
            </article>
          </div>
        </div>

        <section className="mx-auto max-w-3xl px-5 py-9 sm:px-8 sm:py-12">
          <div className="flex flex-col gap-5 rounded-2xl border border-[var(--border-soft)] bg-white p-6 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between sm:p-7">
            <div className="min-w-0 flex-1">
              <div className="mb-2.5 flex flex-wrap items-center gap-2" aria-hidden="true">
                {PREVIEW_ROUTES.map((routeId) => (
                  <span
                    key={routeId}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)]"
                  >
                    <RouteIcon routeId={routeId} size={17} />
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1.5 text-xs font-medium tracking-[0.04em] text-[var(--ink-muted)]">
                <Sparkles size={13} strokeWidth={2} className="text-[var(--accent-gold)]" aria-hidden="true" />
                <span>KamiKey / KeyFC · 2008</span>
              </div>
              <p className="mt-1 mb-0 text-[1.02rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                {m.ui_routes({}, locale)}
              </p>
            </div>
            <Link
              {...sectionLink('public/apr-14', lang)}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--accent-sky)] bg-[var(--accent-sky)] px-5 py-2.5 text-[0.9rem] font-medium text-white no-underline shadow-xs transition-colors hover:border-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-deep)]"
            >
              <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
              <span>{m.ui_site_guide({}, locale)}</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="bg-[linear-gradient(180deg,rgba(234,244,252,0.45)_0%,var(--bg-page)_200px)]">
      <article className="site-prose mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="mb-4 flex items-center gap-2" aria-hidden="true">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-gold)]" />
          <span className="h-px w-10 bg-gradient-to-r from-[var(--accent-sky-border)] to-transparent" />
        </div>
        <Content lang={lang} components={mdxComponents} />
      </article>
    </div>
  )
}
