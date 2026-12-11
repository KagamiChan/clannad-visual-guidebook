import type { MDXComponents, MDXContent } from 'mdx/types'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { m, type Lang } from '../i18n'
import { manifest } from '../manifest'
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
  const className = 'my-4 rounded-md border-l-4 border-border bg-muted px-4 py-3'
  return kind === 'spoiler' ? (
    <details className={className}>
      <summary className="font-semibold">{title}</summary>
      {children}
    </details>
  ) : (
    <aside className={className} aria-label={title}>
      <strong>{title}</strong>
      {children}
    </aside>
  )
}

function TimelineList({ lang, labels }: { lang: Lang; labels: Record<TimelineId, string> }) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  return (
    <ol className="release-timeline">
      {timeline.map(({ id, date, source }) => (
        <li key={id}>
          <time dateTime={date} className="font-semibold">{format.format(new Date(date))}</time>
          {' · '}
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
    <section className="store-edition my-4 rounded-lg border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">{platform}</h2>
      <p className="text-sm text-muted-foreground">{publisher}</p>
      {children}
      <a href={url}>{storeLabel}</a>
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

export function ContentProse({ Content, lang }: { Content: MDXContent; lang: Lang }) {
  return (
    <article className="site-prose mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
      <Content lang={lang} components={mdxComponents} />
    </article>
  )
}
