import { Link } from '@tanstack/react-router'
import { useAtomValue, useSetAtom } from 'jotai'
import { ArrowRight, BookOpen, CheckCircle2, CornerDownRight, ExternalLink } from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { loadNodeIndex } from '../data'
import { LANG_KEY, coreValue, loadCore, m, type Lang } from '../i18n'
import { manifest, sectionLink } from '../manifest'
import { maskNodeTitle } from '../ending-meta'
import { companionTabAtom, guidePanelAtom, lastSaveSyncAtom, plannerTargetAtom, progressAtom, spoilerShieldAtom } from '../state'
import { companions, editions, type Edition, type EditionId, type TextLanguage } from './editions'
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
    audio: '广播剧与音乐',
    print: '小说与漫画',
    update: '官方更新',
  },
  en: {
    pc: 'PC',
    console: 'Console',
    anime: 'Anime',
    audio: 'Drama & Music',
    print: 'Novels & Manga',
    update: 'Update',
  },
  ja: {
    pc: 'PC',
    console: 'コンシューマー',
    anime: 'アニメ',
    audio: 'ドラマ・音楽',
    print: '小説・漫画',
    update: '公式アップデート',
  },
}

const CATEGORY_STYLES: Record<TimelineCategory, string> = {
  audio: 'border-[#d7c7eb] bg-[#f5effc] text-[#64478b]',
  print: 'border-[#eac9ae] bg-[#fff3e9] text-[#844622]',
  pc: 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)]',
  console: 'border-[#b9dec9] bg-[var(--accent-leaf-soft)] text-[#1f6140]',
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
    saveSupported: '仅支持当前简体中文 Steam 版',
    saveUnsupported: '不支持（主机存档格式）',
    separator: '、',
  },
  en: {
    textLabel: 'Text languages',
    saveLabel: 'Browser .sav reader',
    saveSupported: 'Current Simplified Chinese Steam build only',
    saveUnsupported: 'Not supported (console saves)',
    separator: ', ',
  },
  ja: {
    textLabel: 'テキスト言語',
    saveLabel: '.sav 読み込み',
    saveSupported: '現行の簡体字中国語 Steam 版のみ対応',
    saveUnsupported: '非対応（コンシューマー版形式）',
    separator: '・',
  },
}

const EDITORIAL_UI = {
  'zh-CN': {
    guideCta: '打开攻略手册',
    buy: '购买指南',
    continuePrefix: '继续上次标记的章节',
    hint: '初次游玩？可以先凭直觉走完一条路线。攻略手册默认开启防剧透保护。',
    caption: '2008 原版徽标归档',
  },
  en: {
    guideCta: 'Open Walkthrough',
    buy: 'Where to Buy',
    continuePrefix: 'Resume',
    hint: 'First playthrough? Try a route on your own. Spoiler Shield is on by default.',
    caption: 'Original 2008 emblems',
  },
  ja: {
    guideCta: '攻略チャートを開く',
    buy: '購入ガイド',
    continuePrefix: '続きから',
    hint: '初めての方は、まず直感で一周してみませんか。ネタバレ防止は初期状態でオンです。',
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
    <figure className="mt-10 rounded-xl border border-[var(--border-soft)] bg-white px-5 py-4">
      <div className="credit-logos flex flex-wrap items-center justify-center sm:justify-start gap-4">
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
    start: '2011', end: '2020',
    'zh-CN': '2011–2020 · 高清与全球化时代',
    en: '2011–2020 · HD & Global Era',
    ja: '2011–2020 · HD・グローバル展開期',
  },
]

export type TimelineItemCopy = {
  title: string
  summary: string
  sourceLabel?: string
}

const filterLabels = {
  all: { 'zh-CN': '全部', en: 'All', ja: 'すべて' },
  games: { 'zh-CN': '游戏', en: 'Games', ja: 'ゲーム' },
  group: { 'zh-CN': '按类别筛选', en: 'Filter by category', ja: 'ジャンルで絞り込む' },
}

const filters = ['all', 'games', 'anime', 'audio', 'print'] as const

function TimelineList({
  lang,
  items,
}: {
  lang: Lang
  items: Record<TimelineId, TimelineItemCopy>
}) {
  const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' })
  const issueMonth = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' })
  const categoryLabels = CATEGORY_LABELS[lang]
  const [filter, setFilter] = useState<(typeof filters)[number]>('all')
  const visible = timeline.filter(({ category }) => {
    const group = category === 'pc' || category === 'console' || category === 'update' ? 'games' : category
    return filter === 'all' || filter === group
  })

  return (
    <div className="release-timeline my-8 space-y-10">
      <div role="group" aria-label={filterLabels.group[lang]} className="flex flex-wrap gap-2 [@media(scripting:none)]:hidden">
        {filters.map(key => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className="min-h-9 cursor-pointer rounded-full border border-[var(--border-soft)] bg-white px-3 text-sm font-medium text-[var(--ink-secondary)] hover:border-[var(--accent-sky)] aria-pressed:border-[var(--accent-sky-deep)] aria-pressed:bg-[var(--accent-sky-deep)] aria-pressed:text-white"
          >
            {key === 'all' || key === 'games' ? filterLabels[key][lang] : categoryLabels[key]}
          </button>
        ))}
      </div>
      {eras.map(era => {
        const releases = visible.filter(({ date }) => date >= era.start && date.slice(0, 4) <= era.end)
        if (!releases.length) return null
        return (
          <section key={era.start}>
            <h2 className="mb-4 text-lg font-semibold text-[var(--ink-primary)]">{era[lang]}</h2>
            <ol className="relative my-0 ml-2 list-none pl-[var(--rail-gap)] [--rail-gap:1.375rem] sm:ml-2.5 sm:[--rail-gap:2rem]">
              {releases.map((milestone) => {
                const { id, date, category } = milestone
                const source = 'source' in milestone ? milestone.source : undefined
                const copy = items[id]
                return (
                  <li key={id} className="relative pb-4 last:pb-0">
                    <span aria-hidden="true" className="timeline-dot" data-category={category} />
                    <div className="rounded-xl border border-[var(--border-soft)] bg-white px-4 py-4 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:px-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <time
                          dateTime={date}
                          className="text-[0.8rem] font-medium tabular-nums tracking-[0.02em] text-[var(--ink-muted)]"
                        >
                          {(date.length === 7 ? issueMonth : format).format(new Date(date))}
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
        )
      })}
    </div>
  )
}

const companionHeading: Record<Lang, string> = {
  'zh-CN': 'Steam 番外篇、衍生游戏与原声带',
  en: 'Side stories, spin-offs and music on Steam',
  ja: 'Steam の外伝・スピンオフ・サウンドトラック',
}

function RelatedReleases({ lang }: { lang: Lang }) {
  return (
    <section>
      <h2>{companionHeading[lang]}</h2>
      <div className="divide-y divide-[var(--border-soft)] rounded-xl border border-[var(--border-soft)] bg-white px-4">
        {companions.map(({ title, url }) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 py-3 text-sm font-medium !no-underline">
            {title}<ExternalLink size={14} className="shrink-0" aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  )
}

function EditionCard({ id, lang, children }: { id: EditionId; lang: Lang; children: ReactNode }) {
  const edition: Edition = editions[id]
  const ui = EDITION_UI[lang]
  const regions = new Intl.DisplayNames(lang, { type: 'region', style: 'short' })
  const languagesText = edition.textLanguages
    .map((code) => TEXT_LANG_LABELS[lang][code])
    .join(ui.separator)

  return (
    <section className="store-edition my-5 rounded-2xl border border-[var(--border-soft)] bg-white p-5 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="m-0 border-0 p-0 text-[1.14rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          {edition.platform}
        </h2>
        <span className="inline-flex items-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
          {edition.publisher}
        </span>
        {edition.compatNote && (
          <span className="text-xs text-[var(--ink-muted)]">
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
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {edition.stores.map(({ region, url, label }) => (
            <a
              key={region}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/70 px-2.5 py-1.5 text-[0.82rem] font-medium !no-underline hover:border-[var(--accent-sky)]"
            >
              {label?.[lang] ?? regions.of(region)} {label && <ExternalLink size={12} aria-hidden="true" />}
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
    <div className="editorial-table my-6 overflow-x-auto rounded-xl border border-[var(--border-soft)] bg-white shadow-[var(--shadow-card)]">
      <table {...props} className="max-sm:has-[th:nth-child(4)]:min-w-[520px] sm:min-w-0" />
    </div>
  )
}

export const mdxComponents = {
  table: ScrollableTable,
  CreditLogos,
  EditionCard,
  RelatedReleases,
  TimelineList,
} satisfies MDXComponents

const homeAction =
  'inline-flex h-12 min-w-0 items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-[0.9rem] font-medium !no-underline transition-colors'
const secondaryAction =
  homeAction + ' border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/70 !text-[var(--accent-sky-deep)] hover:border-[var(--accent-sky)]'

function ContinueLastChapter({ lang }: { lang: Lang }) {
  const progress = useAtomValue(progressAtom)
  const target = useAtomValue(plannerTargetAtom)
  const setPanel = useSetAtom(guidePanelAtom)
  const setTab = useSetAtom(companionTabAtom)
  const synced = useAtomValue(lastSaveSyncAtom)
  const shield = useAtomValue(spoilerShieldAtom)
  const [resume, setResume] = useState<{ sectionId: string; title: string; openPlan?: boolean } | null>(null)

  useEffect(() => {
    setResume(null)
    if (!progress.length && !target && !synced) return
    let active = true
    Promise.all([loadNodeIndex(lang), loadCore(lang)])
      .then(([index]) => {
        if (!active) return
        const planned = index.get(target)
        const last = [...progress].reverse().find((id) => index.has(id))
        const sectionId = (last && index.get(last)?.sectionId) || 'public/apr-14'
        if (planned) {
          setResume({
            sectionId,
            openPlan: true,
            title: m.ui_plan_resume({ target: maskNodeTitle(target, planned.text, lang, shield) }, { locale: lang }),
          })
        } else if (last || synced) {
          setResume({
            sectionId,
            openPlan: !last,
            title: last
              ? EDITORIAL_UI[lang].continuePrefix + ' · ' + coreValue(lang, 'section.' + sectionId + '.title', sectionId)
              : m.ui_companion_title({}, { locale: lang }) + ' · ' + synced?.fileName,
          })
        }
      })
      .catch(() => {
        if (active) setResume(null)
      })
    return () => {
      active = false
    }
  }, [lang, progress, target, synced, shield])

  if (!resume) return null

  return (
    <Link
      {...sectionLink(resume.sectionId, lang)}
      onClick={event => {
        if (resume.openPlan && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          setTab('plan')
          setPanel('companion')
        }
      }}
      className={secondaryAction + ' home-continue-link'}
    >
      <CornerDownRight size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
      <span className="truncate">
        {resume.title}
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
      <div className="home-hero-backdrop flex flex-1 items-center justify-center px-3 py-10 sm:px-8 sm:py-8 lg:py-12">
        <article className="site-prose site-prose-home w-full max-w-[660px] rounded-2xl border border-white/85 bg-white/88 px-5 py-5 max-sm:flex max-sm:flex-col shadow-[0_18px_48px_rgba(27,43,58,0.08)] backdrop-blur-md sm:px-10 sm:py-8">
          <p className="mb-2 mt-0 text-[0.74rem] font-medium tracking-[0.14em] uppercase text-[var(--ink-muted)]">
            Visual Art&apos;s / Key · 2004
          </p>
          <Content lang={lang} components={mdxComponents} />
          <div className="home-actions mt-4 flex flex-col gap-2 border-t border-[#e8eff6]/90 pt-4 sm:flex-row sm:gap-3">
            <Link
              {...sectionLink('public/apr-14', lang)}
              className={homeAction + ' border-[var(--accent-sky)] bg-[var(--accent-sky)] !text-white shadow-xs hover:bg-[var(--accent-sky-deep)]'}
            >
              <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
              <span>{home.guideCta}</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
            <ContinueLastChapter lang={lang} />
            <Link to="/$lang/buy" params={{ lang: LANG_KEY[lang] }} className={secondaryAction}>
              {home.buy}
            </Link>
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
