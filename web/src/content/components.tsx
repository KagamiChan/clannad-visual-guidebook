import { Link } from '@tanstack/react-router'
import { useAtomValue } from 'jotai'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  CornerDownRight,
  ExternalLink,
  Info,
  ShoppingBag,
  Sparkles,
} from 'lucide-react'
import type { MDXComponents, MDXContent } from 'mdx/types'
import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { LightOrbMark } from '../brand'
import { coreValue, LANG_KEY, loadCore, m, type Lang } from '../i18n'
import { RouteIcon } from '../icons'
import { manifest, sectionLink } from '../manifest'
import { progressAtom } from '../state'
import {
  editions,
  editionStoreUrl,
  type Edition,
  type EditionId,
  type TextLanguage,
} from './editions'
import { timeline, type TimelineCategory, type TimelineId } from './timeline'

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

const prefixToSection = new Map<string, string>(
  manifest.routes.flatMap((route) =>
    route.sections.map(({ sectionId }) => [
      sectionId.replace('public/apr-', 'apr').replaceAll('-', '_'),
      sectionId,
    ]),
  ),
)

function lastVisitedSection(progress: readonly string[]): string | null {
  for (let i = progress.length - 1; i >= 0; i--) {
    const match = /^(.+)_([0-9]{4})$/.exec(progress[i] ?? '')
    if (!match) continue
    const sectionId = prefixToSection.get(match[1] ?? '')
    if (sectionId) return sectionId
  }
  return null
}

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
    voiceLabel: string
    voiceValue: string
    saveLabel: string
    saveSupported: string
    saveUnsupported: string
    separator: string
  }
> = {
  'zh-CN': {
    textLabel: '文本语言',
    voiceLabel: '语音',
    voiceValue: '日语全程语音（不含主角）',
    saveLabel: '本站 .sav 读档',
    saveSupported: '支持当前中文 Steam 版',
    saveUnsupported: '不支持（主机存档格式）',
    separator: '、',
  },
  en: {
    textLabel: 'Text languages',
    voiceLabel: 'Voice acting',
    voiceValue: 'Japanese full voice (excl. protagonist)',
    saveLabel: 'Browser .sav reader',
    saveSupported: 'Current Chinese Steam build',
    saveUnsupported: 'Not supported (console saves)',
    separator: ', ',
  },
  ja: {
    textLabel: 'テキスト言語',
    voiceLabel: '音声',
    voiceValue: '日本語フルボイス（主人公を除く）',
    saveLabel: '.sav 読み込み',
    saveSupported: '現行の中国語 Steam 版に対応',
    saveUnsupported: '非対応（コンシューマー版形式）',
    separator: '・',
  },
}

const HOME_UI: Record<
  Lang,
  {
    guideTitle: string
    guideCaption: string
    guideCta: string
    continuePrefix: string
    timelineTitle: string
    timelineCaption: string
    buyTitle: string
    buyCaption: string
  }
> = {
  'zh-CN': {
    guideTitle: '交互式攻略流程图',
    guideCaption: '从 4 月 14 日序章到 After Story，逐日查看分支条件、选项影响与本地存档进度。',
    guideCta: '从 4 月 14 日开始',
    continuePrefix: '继续上次标记的章节',
    timelineTitle: '发行时间线',
    timelineCaption: '从 2004 年 PC 初版、京阿尼动画到 Steam、PS4 与 Switch，梳理主要官方里程碑。',
    buyTitle: '版本与购买指南',
    buyCaption: '对照 Steam、Switch 与 PS4 的官方支持语言、语音与浏览器 .sav 读档兼容情况。',
  },
  en: {
    guideTitle: 'Interactive Walkthrough',
    guideCaption:
      'Follow every branch from April 14 through After Story, with Lean 4–verified conditions and local progress tracking.',
    guideCta: 'Start from April 14',
    continuePrefix: 'Continue from last marked chapter',
    timelineTitle: 'Release Timeline',
    timelineCaption:
      'Key verified milestones from the 2004 Windows original and anime adaptations to Steam, PS4, and Switch.',
    buyTitle: 'Editions & Where to Buy',
    buyCaption:
      'Compare text languages, voice acting, and browser .sav save-reader support across legal modern editions.',
  },
  ja: {
    guideTitle: 'インタラクティブ攻略チャート',
    guideCaption:
      '4月14日の序章から After Story まで、分岐条件や選択肢の影響、ローカル進行記録をまとめて確認できます。',
    guideCta: '4月14日から見る',
    continuePrefix: '前回マークした章から続ける',
    timelineTitle: '発売年表',
    timelineCaption:
      '2004年の Windows 初回版やアニメ化から Steam・PS4・Switch まで、主な公式記録をたどります。',
    buyTitle: '対応機種・購入ガイド',
    buyCaption:
      'Steam・Switch・PS4 の公式対応言語や音声、ブラウザ内 .sav 読み込み対応の違いを整理しています。',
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
      <details className="spoiler-callout my-5 rounded-xl border border-[#efc9d5] bg-[#fff8fa] px-4 py-3 text-[0.92rem] text-[#5e2d3c] shadow-[var(--shadow-card)]">
        <summary className="cursor-pointer font-semibold text-[#8c324e] select-none">{title}</summary>
        <div className="mt-2.5 border-t border-[#f3d6df] pt-2.5 [&>p]:my-1.5 [&>p:last-child]:mb-0">
          {children}
        </div>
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
    <ol className="release-timeline relative my-8 ml-2 list-none space-y-4 border-l-2 border-[#d3e4f3] pl-5 sm:ml-2.5 sm:space-y-5 sm:pl-8">
      {timeline.map((milestone, index) => {
        const { id, date, category } = milestone
        const source = 'source' in milestone ? milestone.source : undefined
        const copy = items[id]
        return (
          <li key={id} className="relative">
            <span
              aria-hidden="true"
              className={
                index === 0
                  ? 'absolute -left-[27px] top-4 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[#d89828] bg-[#fff8e1] shadow-[0_0_0_4px_rgba(241,202,105,0.22)] sm:-left-[39px]'
                  : 'absolute -left-[27px] top-4 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[var(--accent-sky)] bg-white shadow-[0_0_0_4px_rgba(142,197,240,0.18)] sm:-left-[39px]'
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
            <div className="rounded-xl border border-[var(--border-soft)] bg-white px-4 py-4 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <time
                  dateTime={date}
                  className="inline-flex items-center rounded-full border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)]/70 px-2.5 py-0.5 text-xs font-semibold tabular-nums tracking-[0.02em] text-[var(--accent-sky-deep)]"
                >
                  {format.format(new Date(date))}
                </time>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.72rem] font-medium ${CATEGORY_STYLES[category]}`}
                >
                  {categoryLabels[category]}
                </span>
              </div>
              <h2 className="mt-2.5 mb-0 border-0 p-0 text-[1.02rem] font-semibold leading-snug text-[var(--ink-primary)]">
                {copy.title}
              </h2>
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
  )
}

function EditionCard({
  id,
  lang,
  storeLabel,
  officialLabel,
  children,
}: {
  id: EditionId
  lang: Lang
  storeLabel: string
  officialLabel?: string
  children: ReactNode
}) {
  const edition: Edition = editions[id]
  const ui = EDITION_UI[lang]
  const storeUrl = editionStoreUrl(id, lang)
  const languagesText = edition.textLanguages
    .map((code) => TEXT_LANG_LABELS[lang][code])
    .join(ui.separator)

  return (
    <section className="store-edition my-5 rounded-2xl border border-[var(--border-soft)] bg-white p-5 shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)] sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 border-0 p-0 text-[1.14rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              {edition.platform}
            </h2>
            <span className="inline-flex items-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]">
              {edition.publisher}
            </span>
          </div>
          <div className="mt-2 text-[0.93rem] leading-relaxed text-[var(--ink-secondary)] [&>p]:my-0">
            {children}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-sky)] bg-[var(--accent-sky)] px-4 py-2 text-[0.86rem] font-medium !text-white !no-underline shadow-xs transition-colors hover:border-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-deep)]"
          >
            <span>{storeLabel}</span>
            <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
          </a>
          {edition.officialUrl && officialLabel && (
            <a
              href={edition.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[0.8rem] font-medium text-[var(--ink-muted)] !no-underline transition-colors hover:text-[var(--accent-sky-deep)]"
            >
              <span>{officialLabel}</span>
              <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <dl className="edition-specs mt-4 grid grid-cols-1 gap-2.5 border-t border-[#ebf1f7] pt-3.5 text-[0.84rem] sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-[0.74rem] font-medium text-[var(--ink-muted)]">{ui.textLabel}</dt>
          <dd className="mt-0.5 ml-0 font-medium text-[var(--ink-primary)]">{languagesText}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[0.74rem] font-medium text-[var(--ink-muted)]">{ui.voiceLabel}</dt>
          <dd className="mt-0.5 ml-0 text-[var(--ink-secondary)]">{ui.voiceValue}</dd>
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

function ContinueLastChapter({ lang }: { lang: Lang }) {
  const progress = useAtomValue(progressAtom)
  const [resume, setResume] = useState<{ sectionId: string; title: string } | null>(null)

  useEffect(() => {
    const sectionId = lastVisitedSection(progress)
    if (!sectionId) {
      setResume(null)
      return
    }
    let active = true
    loadCore(lang)
      .then(() => {
        if (!active) return
        const title = coreValue(lang, 'section.' + sectionId + '.title', sectionId)
        setResume({ sectionId, title })
      })
      .catch(() => {
        if (!active) return
        setResume({ sectionId, title: sectionId })
      })
    return () => {
      active = false
    }
  }, [lang, progress])

  if (!resume) return null

  return (
    <Link
      {...sectionLink(resume.sectionId, lang)}
      className="home-continue-link inline-flex max-w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/70 px-4 py-2 text-center text-[0.86rem] font-medium text-[var(--accent-sky-deep)] no-underline transition-colors hover:border-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]"
    >
      <CornerDownRight size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
      <span>
        {HOME_UI[lang].continuePrefix} · {resume.title}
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
  const home = HOME_UI[lang]
  const langParams = { lang: LANG_KEY[lang] }

  if (variant === 'home') {
    return (
      <div className="relative">
        <div className="home-hero-backdrop border-b border-[var(--border-soft)]/70">
          <div className="mx-auto max-w-3xl px-4 pt-10 pb-9 sm:px-8 sm:pt-16 sm:pb-12">
            <div className="mb-4 flex items-center gap-2.5 sm:mb-5">
              <LightOrbMark size={28} />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-3 py-0.5 text-[0.75rem] font-medium tracking-[0.06em] text-[var(--ink-muted)] shadow-xs backdrop-blur-sm">
                <span>Visual Art&apos;s / Key</span>
                <span aria-hidden="true">·</span>
                <span>2004</span>
              </span>
            </div>
            <article className="site-prose site-prose-home rounded-2xl border border-white/85 bg-white/86 px-5 py-6 shadow-[0_14px_38px_rgba(27,43,58,0.07)] backdrop-blur-md sm:px-9 sm:py-9">
              <Content lang={lang} components={mdxComponents} />
            </article>
          </div>
        </div>

        <section className="mx-auto max-w-3xl space-y-4 px-4 py-8 sm:px-8 sm:py-11">
          <div className="flex flex-col gap-5 rounded-2xl border border-[var(--border-soft)] bg-white p-5 shadow-[var(--shadow-card)] sm:p-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5 sm:gap-2" aria-hidden="true">
                  {PREVIEW_ROUTES.map((routeId) => (
                    <span
                      key={routeId}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-soft)] bg-[var(--bg-sidebar)] sm:h-8 sm:w-8"
                    >
                      <RouteIcon routeId={routeId} size={16} />
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 text-xs font-medium tracking-[0.04em] text-[var(--ink-muted)]">
                  <Sparkles size={13} strokeWidth={2} className="text-[var(--accent-gold)]" aria-hidden="true" />
                  <span>KamiKey / KeyFC 2008 · Lean 4 · Steam 6751983</span>
                </div>
                <h2 className="mt-1.5 mb-0 text-[1.1rem] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                  {home.guideTitle}
                </h2>
                <p className="mt-1 mb-0 text-[0.9rem] leading-relaxed text-[var(--ink-secondary)]">
                  {home.guideCaption}
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                <Link
                  {...sectionLink('public/apr-14', lang)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--accent-sky)] bg-[var(--accent-sky)] px-5 py-2.5 text-[0.9rem] font-medium text-white no-underline shadow-xs transition-colors hover:border-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-deep)]"
                >
                  <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
                  <span>{home.guideCta}</span>
                  <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </Link>
                <ContinueLastChapter lang={lang} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Link
              to="/$lang/timeline"
              params={langParams}
              className="group flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-soft)] bg-white p-5 no-underline shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)]"
            >
              <div>
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--accent-sky-border)]/70 bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)]">
                  <Clock size={17} strokeWidth={2} aria-hidden="true" />
                </span>
                <h2 className="mt-3 mb-0 text-[1.02rem] font-semibold text-[var(--ink-primary)] group-hover:text-[var(--accent-sky-deep)]">
                  {home.timelineTitle}
                </h2>
                <p className="mt-1.5 mb-0 text-[0.88rem] leading-relaxed text-[var(--ink-secondary)]">
                  {home.timelineCaption}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[0.84rem] font-medium text-[var(--accent-sky)]">
                <span>{m.ui_site_timeline({}, { locale: lang })}</span>
                <ArrowRight
                  size={14}
                  strokeWidth={2}
                  className="transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>

            <Link
              to="/$lang/buy"
              params={langParams}
              className="group flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-soft)] bg-white p-5 no-underline shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--accent-sky-border)] hover:shadow-[var(--shadow-card-hover)]"
            >
              <div>
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[#8c5a0b]">
                  <ShoppingBag size={17} strokeWidth={2} aria-hidden="true" />
                </span>
                <h2 className="mt-3 mb-0 text-[1.02rem] font-semibold text-[var(--ink-primary)] group-hover:text-[var(--accent-sky-deep)]">
                  {home.buyTitle}
                </h2>
                <p className="mt-1.5 mb-0 text-[0.88rem] leading-relaxed text-[var(--ink-secondary)]">
                  {home.buyCaption}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[0.84rem] font-medium text-[var(--accent-sky)]">
                <span>{m.ui_site_buy({}, { locale: lang })}</span>
                <ArrowRight
                  size={14}
                  strokeWidth={2}
                  className="transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="bg-[linear-gradient(180deg,rgba(234,244,252,0.45)_0%,var(--bg-page)_200px)]">
      <article className="site-prose mx-auto max-w-3xl px-4 py-9 sm:px-8 sm:py-14">
        <div className="mb-4 flex items-center gap-2" aria-hidden="true">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-gold)]" />
          <span className="h-px w-10 bg-gradient-to-r from-[var(--accent-sky-border)] to-transparent" />
        </div>
        <Content lang={lang} components={mdxComponents} />
      </article>
    </div>
  )
}
