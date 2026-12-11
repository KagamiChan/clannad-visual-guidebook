import { Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { m, type Lang } from '../i18n'
import { manifest, sectionLink } from '../manifest'
import rapeseed from '../rapeseed.jpg'
import { editions, type EditionId } from './editions'
import { timeline, type TimelineId } from './timeline'

const miscLogos = import.meta.glob<string>('../assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

function CreditLogos({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const labels = {
    kami: m.ui_credits_logos_kami({}, locale),
    keyfc: m.ui_credits_logos_keyfc({}, locale),
    clannad: m.ui_credits_logos_clannad({}, locale),
  }

  return (
    <div className="credit-logos mt-8 flex flex-wrap items-center gap-3 border-t border-border pt-5">
      {manifest.assets?.creditLogos?.map(({ key, file }) => (
        <img
          key={key}
          className="h-7 w-auto"
          src={miscLogos['../assets/guidebook/Ori/' + file]}
          alt={labels[key as keyof typeof labels]}
        />
      ))}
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
      <summary className="font-semibold">{title}</summary>
      {children}
    </details>
  ) : (
    <aside className="editorial-callout" aria-label={title}>
      <strong>{title}</strong>
      {children}
    </aside>
  )
}

function TimelineList({ lang, labels }: { lang: Lang; labels: Record<TimelineId, string> }) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  return (
    <ol className="release-timeline" role="list">
      {timeline.map(({ id, date, source }) => (
        <li key={id}>
          <time dateTime={date}>{format.format(new Date(date))}</time>
          <a href={source}>{labels[id]}</a>
        </li>
      ))}
    </ol>
  )
}

function EditionCard({ id, storeLabel, children }: {
  id: EditionId
  storeLabel: string
  children: ReactNode
}) {
  const { platform, publisher, url } = editions[id]
  return (
    <section className="store-edition">
      <h2 className="text-xl font-semibold">{platform}</h2>
      <p className="text-sm text-muted-foreground">{publisher}</p>
      {children}
      <a href={url} className="store-link">
        {storeLabel}
        <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </section>
  )
}

function ScrollableTable(props: ComponentPropsWithoutRef<'table'>) {
  return (
    <div className="my-4 overflow-x-auto rounded-lg border border-border">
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
  const article = (
    <article className="site-prose" lang={lang}>
      <Content lang={lang} components={mdxComponents} />
      {home && (
        <Link {...sectionLink('public/apr-14', lang)} className="inline-flex items-center gap-2 font-semibold">
          {m.ui_site_guide({}, { locale: lang })}
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      )}
    </article>
  )
  return home ? (
    <div className="site-home">
      {article}
      <img src={rapeseed} alt="" className="site-home-photo" />
    </div>
  ) : article
}
