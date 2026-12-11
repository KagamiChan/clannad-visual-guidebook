import { Link } from '@tanstack/react-router'
import { useAtomValue } from 'jotai'
import { ArrowRight, BookOpen, CheckCircle2, CornerDownRight, ExternalLink } from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { loadNodeIndex } from '../data'
import { coreValue, loadCore, m, type Lang } from '../i18n'
import { manifest, sectionLink } from '../manifest'
import { progressAtom } from '../state'
import { editions, type Edition, type EditionId, type TextLanguage } from './editions'
import { timeline, type TimelineCategory, type TimelineId } from './timeline'

const miscLogos = import.meta.glob<string>('../assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

const CATEGORY_LABELS: Record<Lang, Record<TimelineCategory, string>> = {
  'zh-CN': {
    pc: 'PC 版',
    console: '主机版',
    anime: '动画',
    update: '官方更新',
  },
  en: {
    pc: 'PC',
    console: 'Console',
    anime: 'Anime',
    update: 'Update',
  },
  ja: {
    pc: 'PC',
    console: 'コンシューマー',
    anime: 'アニメ',
    update: '公式アップデート',
  },
}

const CATEGORY_STYLES: Record<TimelineCategory, string> = {
  pc: 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)]',
  console: 'border-[#b9dec9] bg-[var(--accent-leaf-soft)] text-[var(--accent-leaf)]',
  anime: 'border-[#efc4d1] bg-[var(--accent-sakura-soft)] text-[#8f2f4d]',
  update: 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[#7d500a]',
}

const TIMELINE_SOURCE_LABEL: Record<Lang, string> = {
  'zh-CN': '官方页面',
  en: 'Official page',
  ja: '公式ページ',
}

const TEXT_LANG_LABELS: Record<Lang, Record<TextLanguage, string>> = {
  'zh-CN': { 'zh-Hans': '简体中文', en: '英语', ja: '日语' },
  en: { 'zh-Hans': 'Simplified Chinese', en: 'English', ja: 'Japanese' },
  ja: { 'zh-Hans': '簡体字中国語', en: '英語', ja: '日本語' },
}

const EDITION_UI: Record<
  Lang,
  {
    textLabel: string
    saveLabel: string
    saveSupported: string
    saveUnsupported: string
    separator: string
  }
> = {
  'zh-CN': {
    textLabel: '文本语言',
    saveLabel: '本站 .sav 读档',
    saveSupported: '支持当前中文 Steam 版',
    saveUnsupported: '不支持（主机存档格式）',
    separator: '、',
  },
  en: {
    textLabel: 'Text languages',
    saveLabel: 'Browser .sav reader',
    saveSupported: 'Current Chinese Steam build',
    saveUnsupported: 'Not supported (console saves)',
    separator: ', ',
  },
  ja: {
    textLabel: 'テキスト言語',
    saveLabel: '.sav 読み込み',
    saveSupported: '現行の中国語 Steam 版に対応',
    saveUnsupported: '非対応（コンシューマー版形式）',
    separator: '・',
  },
}

const EDITORIAL_UI = {
  'zh-CN': {
    guideCta: '打开攻略流程图',
    continuePrefix: '继续上次标记的章节',
    hint: '初见游玩建议先凭直觉走完第一条路线；攻略流程图包含场景标题、分支条件与各路线结局。',
    caption: '2008 原版徽标归档',
  },
  en: {
    guideCta: 'Open Walkthrough',
    continuePrefix: 'Continue from last marked chapter',
    hint: 'First playthrough? Consider playing one route blind—the walkthrough includes scene titles, branch conditions, and endings.',
    caption: 'Original 2008 emblems',
  },
  ja: {
    guideCta: '攻略チャートを開く',
    continuePrefix: '前回マークした章から続ける',
    hint: '初見プレイではまず直感のまま一周目を進めるのがおすすめです。攻略チャートには場面名・分岐条件・各エンディングが含まれます。',
    caption: '2008年 原版ロゴアーカイブ',
  },
}

function CreditLogos({ lang }: { lang: Lang }) {
  const locale = { locale: lang }
  const labels = {
    kami: m.ui_credits_logos_kami({}, locale),
    keyfc: m.ui_credits_logos_keyfc({}, locale),
    clannad: m.ui_credits_logos_clannad({}, locale),
  }

  return (
    <figure className="mt-10 rounded-xl border border-[var(--border-soft)] bg-[#f7fafd]/85 px-5 py-4">
      <div className="credit-logos flex flex-wrap items-center gap-4">
        {manifest.assets?.creditLogos?.map(({ key, file }) => (
          <img
            key={key}
            className="h-7 w-auto opacity-95 transition-opacity hover:opacity-100"
            src={miscLogos['../assets/guidebook/Ori/' + file]}
            alt={labels[key as keyof typeof labels]}
          />
        ))}
      </div>
      <figcaption className="mt-3 text-xs text-[var(--ink-muted)]">
        {EDITORIAL_UI[lang].caption}
      </figcaption>
    </figure>
  )
}

const eras = [
  {
    start: '2004', end: '2010',
    'zh-CN': '2004–2010 · 原作与动画时代',
    en: '2004–2010 · Original & Anime Era',
    ja: '2004–2010 · 原作・アニメ展開期',
  },
  {
    start: '2011', end: '2019',
    'zh-CN': '2011–2019 · 高清与全球化时代',
    en: '2011–2019 · HD & Global Era',
    ja: '2011–2019 · HD・グローバル展開期',
  },
]

export type TimelineItemCopy = {
  title: string
  summary: string
  sourceLabel?: string
}

function TimelineList({
  lang,
  items,
}: {
  lang: Lang
  items: Record<TimelineId, TimelineItemCopy>
}) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  const categoryLabels = CATEGORY_LABELS[lang]

  return (
    <div className="release-timeline my-8 space-y-10">
      {eras.map((era) => (
        <section key={era.start}>
          <h2 className="mb-4 text-lg font-semibold text-[var(--ink-primary)]">{era[lang]}</h2>
          <ol className="relative my-0 ml-2 list-none space-y-3.5 border-l-2 border-[#d3e4f3] pl-[var(--rail-gap)] [--rail-gap:1.375rem] sm:ml-2.5 sm:space-y-4 sm:[--rail-gap:2rem]">
            {timeline
              .filter(({ date }) => date >= era.start && date.slice(0, 4) <= era.end)
              .map((milestone) => {
                const { id, date, category } = milestone
                const source = 'source' in milestone ? milestone.source : undefined
                const copy = items[id]
                return (
                  <li key={id} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute top-[1.15rem] left-[calc(-1*var(--rail-gap)-1px)] flex h-3.5 w-3.5 -translate-x-1/2 items-center justify-center rounded-full border-2 ${id === 'windows' ? 'border-[#d89828] bg-[#fff8e1] shadow-[0_0_0_4px_rgba(241,202,105,0.22)]' : 'border-[var(--accent-sky)] bg-white shadow-[0_0_0_4px_rgba(142,197,240,0.18)]'}`}
                    >
                      <span
                        className={
                          id === 'windows'
                            ? 'h-1.5 w-1.5 rounded-full bg-[#c47f17]'
                            : 'h-1.5 w-1.5 rounded-full bg-[var(--accent-sky)]'
                        }
                      />
                    </span>
                    <div className="rounded-xl border border-[var(--border-soft)] bg-white px-4 py-4 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:px-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <time
                          dateTime={date}
                          className="text-[0.8rem] font-medium tabular-nums tracking-[0.02em] text-[var(--ink-muted)]"
                        >
                          {format.format(new Date(date))}
                        </time>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.72rem] font-medium ${CATEGORY_STYLES[category]}`}
                        >
                          {categoryLabels[category]}
                        </span>
                      </div>
                      <h3 className="mt-2.5 mb-0 border-0 p-0 text-[1.02rem] font-semibold leading-snug text-[var(--ink-primary)]">
                        {copy.title}
                      </h3>
                      <p className="mt-1.5 mb-0 text-[0.91rem] leading-relaxed text-[var(--ink-secondary)]">
                        {copy.summary}
                      </p>
                      {source && (
                        <div className="mt-2.5">
                          <a
                            href={source}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[0.82rem] font-medium text-[var(--accent-sky)] !no-underline transition-colors hover:text-[var(--accent-sky-deep)]"
                          >
                            <span>{copy.sourceLabel ?? TIMELINE_SOURCE_LABEL[lang]}</span>
                            <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
                          </a>
                        </div>
                      )}
                    </div>
                  </li>
                )
              })}
          </ol>
        </section>
      ))}
    </div>
  )
}

function EditionCard({ id, lang, children }: { id: EditionId; lang: Lang; children: ReactNode }) {
  const edition: Edition = editions[id]
  const ui = EDITION_UI[lang]
  const languagesText = edition.textLanguages
    .map((code) => TEXT_LANG_LABELS[lang][code])
    .join(ui.separator)

  return (
    <section className="store-edition my-5 rounded-2xl border border-[var(--border-soft)] bg-white p-5 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 border-0 p-0 text-[1.14rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          {edition.platform}
        </h2>
        <span className="inline-flex items-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
          {edition.publisher}
        </span>
        {edition.compatNote && (
          <span className="ml-auto text-xs text-[var(--ink-muted)]">
            {edition.compatNote[lang]}
          </span>
        )}
      </div>
      <div className="mt-2 text-[0.93rem] leading-relaxed text-[var(--ink-secondary)] [&>p]:my-0">
        {children}
      </div>
      <dl className="edition-specs mt-4 grid grid-cols-1 gap-2.5 border-t border-[#ebf1f7] pt-3.5 text-[0.84rem] sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-[0.74rem] font-medium text-[var(--ink-muted)]">{ui.textLabel}</dt>
          <dd className="mt-0.5 ml-0 font-medium text-[var(--ink-primary)]">{languagesText}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[0.74rem] font-medium text-[var(--ink-muted)]">{ui.saveLabel}</dt>
          <dd className="mt-0.5 ml-0">
            {edition.saveReader === 'steam-zh' ? (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-leaf)]">
                <CheckCircle2 size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span>{ui.saveSupported}</span>
              </span>
            ) : (
              <span className="text-[var(--ink-muted)]">{ui.saveUnsupported}</span>
            )}
          </dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f4f8] pt-3.5">
        <div className="flex flex-wrap gap-2">
          {edition.stores.map(({ region, url, label }) => (
            <a
              key={region}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-medium !no-underline ${region === 'global' ? 'border-transparent bg-[var(--accent-sky)] !text-white hover:bg-[var(--accent-sky-deep)]' : 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/70 hover:border-[var(--accent-sky)]'}`}
            >
              {label[lang]} <ExternalLink size={12} aria-hidden="true" />
            </a>
          ))}
        </div>
        {edition.officialUrl && (
          <a
            href={edition.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[0.8rem] !text-[var(--ink-muted)] !no-underline hover:!text-[var(--accent-sky-deep)]"
          >
            {
              {
                'zh-CN': 'PROTOTYPE 官方介绍',
                en: 'PROTOTYPE official page',
                ja: 'プロトタイプ公式ページ',
              }[lang]
            }
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  )
}

function ScrollableTable(props: ComponentPropsWithoutRef<'table'>) {
  return (
    <div className="my-6 overflow-x-auto rounded-xl border border-[var(--border-soft)] bg-white shadow-[var(--shadow-card)]">
      <table {...props} className="max-sm:has-[th:nth-child(4)]:min-w-[520px] sm:min-w-0" />
    </div>
  )
}

export const mdxComponents = {
  table: ScrollableTable,
  CreditLogos,
  EditionCard,
  TimelineList,
} satisfies MDXComponents

function ContinueLastChapter({ lang }: { lang: Lang }) {
  const progress = useAtomValue(progressAtom)
  const [resume, setResume] = useState<{ sectionId: string; title: string } | null>(null)

  useEffect(() => {
    setResume(null)
    if (!progress.length) return
    let active = true
    Promise.all([loadNodeIndex(lang), loadCore(lang)])
      .then(([index]) => {
        if (!active) return
        const last = [...progress].reverse().find((id) => index.has(id))
        const sectionId = last && index.get(last)?.sectionId
        if (sectionId)
          setResume({
            sectionId,
            title: coreValue(lang, 'section.' + sectionId + '.title', sectionId),
          })
      })
      .catch(() => {
        if (active) setResume(null)
      })
    return () => {
      active = false
    }
  }, [lang, progress])

  if (!resume) return null

  return (
    <Link
      {...sectionLink(resume.sectionId, lang)}
      className="home-continue-link inline-flex max-w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/70 px-4 py-2 text-center text-[0.86rem] font-medium !text-[var(--accent-sky-deep)] !no-underline transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]"
    >
      <CornerDownRight size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
      <span>
        {EDITORIAL_UI[lang].continuePrefix} · {resume.title}
      </span>
    </Link>
  )
}

export function ContentProse({
  Content,
  lang,
  variant = 'folio',
}: {
  Content: MDXContent
  lang: Lang
  variant?: 'home' | 'folio'
}) {
  const home = EDITORIAL_UI[lang]
  if (variant === 'home') {
    return (
      <div className="home-hero-backdrop flex flex-1 items-center justify-center px-4 py-10 sm:px-8 sm:py-14">
        <article className="site-prose site-prose-home w-full max-w-[660px] rounded-2xl border border-white/85 bg-white/84 px-6 py-8 shadow-[0_18px_48px_rgba(27,43,58,0.08)] backdrop-blur-md sm:px-11 sm:py-10">
          <p className="mb-2 mt-0 text-[0.74rem] font-medium tracking-[0.14em] uppercase text-[var(--ink-muted)]">
            Visual Art&apos;s / Key · 2004
          </p>
          <Content lang={lang} components={mdxComponents} />
          <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-[#e8eff6]/90 pt-6">
            <Link
              {...sectionLink('public/apr-14', lang)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--accent-sky)] bg-[var(--accent-sky)] px-5 py-2.5 text-[0.9rem] font-medium !text-white !no-underline shadow-xs transition-colors hover:border-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-deep)]"
            >
              <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
              <span>{home.guideCta}</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
            <ContinueLastChapter lang={lang} />
          </div>
          <p className="mt-4 mb-0 text-[0.78rem] leading-relaxed text-[var(--ink-muted)]">
            {home.hint}
          </p>
        </article>
      </div>
    )
  }

  return (
    <div className="bg-[linear-gradient(180deg,rgba(234,244,252,0.45)_0%,var(--bg-page)_200px)]">
      <article className="site-prose mx-auto max-w-3xl px-4 py-9 sm:px-8 sm:py-14">
        <Content lang={lang} components={mdxComponents} />
      </article>
    </div>
  )
}
