import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
import type { Manifest, Section, GraphNode } from './types'
import { Chart } from './chart'
import manifestData from '../../generated/guide/manifest.json'
import './style.css'
import {
  UI,
  LANGS,
  LANG_LABEL,
  buildChoiceLookup,
  buildChoicePairs,
  buildSectionChoiceMap,
  isLang,
  isTranslated,
  langKey,
  localizeNodeText,
  localizeProse,
  normalizeEnglishTokens,
  officialChoiceText,
  officialSummaryChoice,
  tr,
  type ChoiceLookup,
  type ChoiceRef,
  type Editorial,
  type Lang,
} from './i18n'
import {
  loadEditorial,
  loadSection,
  loadSteamPage,
  loadSteamPages,
  loadSteamUi,
  type SteamMenu,
  type SteamNode,
  type SteamOutcome,
  type SteamPage,
} from './data'
import { buildSearchDocs, type SearchDoc } from './search'

const manifest: Manifest = manifestData
const resultLimit = 60
const sectionMeta = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map((s) => [s.sectionId, { title: s.title, route: r.label }] as const),
  ),
)
const nodeIndex = new Map(manifest.searchIndex.map((entry) => [entry.nodeId, entry]))
type Comment = NonNullable<GraphNode['comment']>
type Legacy = { label: string; candidates: string[] }

const marks = ['64HIT', 'Spell', 'Basketball', 'FakeGF', 'Master', 'Impression', 'Baseball', 'Graduation']
const events = [
  '智代64HIT',
  '有纪宁的咒语/体育仓库',
  '3对3篮球赛',
  '伪女友事件',
  '风子大师',
  '琴美好感度',
  '枪战游戏/业余棒球',
  '毕业典礼',
]
const legendEvents = [
  '智代64HIT',
  '有纪宁的咒语/体育仓库事件',
  '3对3篮球赛',
  '伪女友事件',
  '风子大师',
  '琴美好感度',
  '枪战游戏/业余棒球',
  '毕业典礼（AFTER STORY）',
]
const icons = import.meta.glob('../../guidebook/Ori/Comment/Comment_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const routeIcons = import.meta.glob('../../guidebook/Ori/Title/Title_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const miscLogos = import.meta.glob('../../guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const creditLogos = [
  {
    key: 'kami',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_01.png'],
    match: /神创|kamikey/i,
  },
  {
    key: 'keyfc',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_02.png'],
    match: /Key Fans Club|keyfc\.net/i,
  },
  {
    key: 'clannad',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_03.png'],
    match: /中文化|光坂高校中文部|Chinese localization/i,
  },
]
const contents = manifestData.contents as {
  id: string
  text: string
  credits?: string
  labelC?: string
  labelE?: string
  pageNumber?: string
  jumps: { kind: string; toPage?: number; toAnchor?: string }[]
}[]

function linkify(line: string) {
  return line.split(/(https?:\/\/[^\s]+)/g).map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  )
}
function routeIcon(id: string) {
  const name =
    id === 'after-story' ? 'Nagisa' : id === 'events' ? 'Public' : id[0].toUpperCase() + id.slice(1)
  return routeIcons['../../guidebook/Ori/Title/Title_Mark_' + name + '.png']
}
function eventIcon(mark: string, active: boolean) {
  return icons['../../guidebook/Ori/Comment/Comment_Mark_' + mark + '[' + (active ? 'A' : 'B') + '].png']
}
function locationState() {
  const p = new URLSearchParams(location.hash.slice(1))
  return { section: p.get('section') || 'public/1', node: p.get('node') || '' }
}
function legacyDayKey() {
  const match = location.pathname.match(/^\/day\/([^/]+)\/?$/)
  if (!match) return ''
  const raw = decodeURIComponent(match[1])
  const parts = raw.match(/^(\d{1,2})-(\d{1,2})$/)
  return parts ? parts[1].padStart(2, '0') + '-' + parts[2].padStart(2, '0') : raw
}
function go(section: string, node = '') {
  location.hash = new URLSearchParams(node ? { section, node } : { section }).toString()
}
function canonical(section: string, node = '') {
  history.replaceState(null, '', '/')
  go(section, node)
}
function initialLang(): Lang {
  try {
    const stored = localStorage.getItem('clannad:lang')
    if (isLang(stored)) return stored
  } catch {}
  return 'zh-CN'
}
function useProgress() {
  const [value, setValue] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  function toggle(key: string) {
    setValue((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  }
  useEffect(() => {
    try {
      localStorage.setItem('clannad:progress', JSON.stringify(value))
    } catch {}
  }, [value])
  return { value, toggle }
}
function EventFlags({
  flags,
  note,
  lang,
  editorial,
}: {
  flags: boolean[]
  note: string
  lang: Lang
  editorial: Editorial
}) {
  const ui = UI[lang]
  return (
    <div className="eventflags" role="group" aria-label={ui.eventFlagsLabel}>
      {events.map((name, i) => {
        const label = tr(name, lang, editorial)
        const state = flags[i] ? ui.eventActive : ui.eventInactive
        return (
          <span
            key={name}
            className={flags[i] ? 'active' : ''}
            role="img"
            aria-label={label + ' — ' + state}
          >
            <img
              alt=""
              aria-hidden="true"
              src={
                icons[
                  '../../guidebook/Ori/Comment/Comment_Mark_' +
                    marks[i] +
                    '[' +
                    (flags[i] ? 'A' : 'B') +
                    '].png'
                ]
              }
            />
            <span aria-hidden="true">{label}</span>
          </span>
        )
      })}
      {note && <p>{tr(note, lang, editorial)}</p>}
    </div>
  )
}
function Text({ value, lang, editorial }: { value: string; lang: Lang; editorial: Editorial }) {
  const translated = tr(value, lang, editorial)
  return <span lang={isTranslated(value, lang, editorial) ? undefined : 'zh-CN'}>{translated}</span>
}
function CommentBody({
  comment,
  lang,
  editorial,
  contextChoices,
  sectionMap,
  lookup,
}: {
  comment: Comment
  lang: Lang
  editorial: Editorial
  contextChoices: ChoiceRef[]
  sectionMap: Map<string, ChoiceRef>
  lookup?: ChoiceLookup | null
}) {
  const choicePairs = useMemo(
    () => buildChoicePairs(lang, editorial, contextChoices, sectionMap, lookup),
    [lang, editorial, contextChoices, sectionMap, lookup],
  )
  const tokens = comment.selectTokens.map((token) =>
    token.color === 'red'
      ? officialChoiceText(token.text, lang, editorial, contextChoices, lookup)
      : localizeProse(token.text, lang, editorial, choicePairs),
  )
  const renderedTokens = lang === 'en' ? normalizeEnglishTokens(tokens) : tokens
  return (
    <>
      {comment.summary && (
        <p>
          <Text value={comment.summary} lang={lang} editorial={editorial} />
        </p>
      )}
      {comment.selectTokens.length > 0 && (
        <section>
          <h3>{lang === 'zh-CN' ? '选择提示' : lang === 'ja' ? '選択のヒント' : 'Choice hint'}</h3>
          <p>
            {comment.selectTokens.map((t, i) => (
              <span key={i} className={t.color}>
                {renderedTokens[i]}
              </span>
            ))}
          </p>
        </section>
      )}
      {comment.caution && (
        <section>
          <h3>{lang === 'zh-CN' ? '注意事项' : lang === 'ja' ? '注意' : 'Caution'}</h3>
          <p>
            <Text value={comment.caution} lang={lang} editorial={editorial} />
          </p>
        </section>
      )}
      {comment.optionGroups.map((g, i) => (
        <section key={i}>
          <h3>{lang === 'zh-CN' ? '选项路径' : lang === 'ja' ? '選択の流れ' : 'Choice path'}</h3>
          <p className="choices">
            {g.choices.map((t, j) => (
              <span
                key={j}
                className={'choice ' + (t.style === '+' ? 'a' : t.style === '-' ? 'b' : '')}
                title={
                  t.style === '+'
                    ? lang === 'zh-CN'
                      ? '原版箭头向右'
                      : lang === 'ja'
                        ? '原稿の矢印は右'
                        : 'Original arrow points right'
                    : t.style === '-'
                      ? lang === 'zh-CN'
                        ? '原版箭头向下'
                        : lang === 'ja'
                          ? '原稿の矢印は下'
                          : 'Original arrow points down'
                      : ''
                }
              >
                <b aria-hidden="true">{t.style === '+' ? '→' : t.style === '-' ? '↓' : '·'}</b>
                {officialSummaryChoice(t.text, lang, editorial, contextChoices, sectionMap, lookup)}
              </span>
            ))}
          </p>
          {g.events.length > 0 && (
            <EventFlags flags={g.events} note={g.eventNote} lang={lang} editorial={editorial} />
          )}
        </section>
      ))}
      {!comment.optionGroups.length && (comment.events.some(Boolean) || comment.eventNote) && (
        <EventFlags flags={comment.events} note={comment.eventNote} lang={lang} editorial={editorial} />
      )}
    </>
  )
}
function outcomeKind(choice: { outcome?: SteamOutcome | null }) {
  return choice.outcome?.kind ?? ''
}
function GameMenu({
  menus,
  lang,
  editorial,
  lookup,
  onNavigate,
  onClose,
  onRetry,
  mode = 'current',
}: {
  menus: SteamMenu[]
  lang: Lang
  editorial: Editorial
  lookup?: ChoiceLookup | null
  onNavigate: (nodeId: string) => void
  onClose: () => void
  onRetry: () => void
  mode?: 'current' | 'referenced'
}) {
  const ui = UI[lang]
  const current = mode === 'current' ? menus.filter((menu) => menu.role === 'live-choice') : []
  const historical =
    mode === 'current' ? menus.filter((menu) => menu.role !== 'live-choice') : []
  const key = langKey(lang)
  if (!menus.length) return null
  function renderMenu(menu: SteamMenu, kindOfMenu: 'current' | 'historical' | 'referenced') {
    const currentMenu = kindOfMenu === 'current'
    const choices = [...menu.choices].sort((a, b) => a.index - b.index)
    return (
      <div className={'menu-block ' + kindOfMenu} key={menu.id}>
        <p className="menu-note">
          {menu.note
            ? menu.note[key]
            : currentMenu
              ? ui.gameMenuOrder
              : kindOfMenu === 'referenced'
                ? ui.referencedMenuHint
                : ui.historicalMenuHint}
        </p>
        {menu.scene && (
          <small className="menu-meta">{ui.menuScene(menu.scene, menu.menuLine ?? 0)}</small>
        )}
        <ol className="menu-choices">
          {choices.map((choice) => {
            const kind = outcomeKind(choice)
            const accessible = [
              choice[key],
              choice.extra ? ui.choiceExtra : '',
              kind === 'exit' ? ui.choiceExit : '',
              kind === 'retry' ? ui.choiceRetry : '',
              kind === 'conditional-retry' ? ui.choiceConditional : '',
              choice.outcome?.[key] ?? '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li
                className={'menu-choice' + (choice.extra ? ' extra' : '')}
                key={choice.index}
                aria-label={accessible}
              >
                <div className="menu-choice-text">
                  <b aria-hidden="true">{choice.index + 1}.</b> <span>{choice[key]}</span>
                  {choice.extra && (
                    <>
                      {' '}
                      <span className="menu-tag">{ui.choiceExtra}</span>
                    </>
                  )}
                  {kind === 'exit' && (
                    <>
                      {' '}
                      <span className="menu-tag exit">{ui.choiceExit}</span>
                    </>
                  )}
                  {kind === 'retry' && (
                    <>
                      {' '}
                      <span className="menu-tag retry">{ui.choiceRetry}</span>
                    </>
                  )}
                  {kind === 'conditional-retry' && (
                    <>
                      {' '}
                      <span className="menu-tag retry">{ui.choiceConditional}</span>
                    </>
                  )}
                </div>
                {choice.outcome && <small>{choice.outcome[key]}</small>}
                {currentMenu && (
                  <span className="menu-actions">
                    {choice.nodeId && (
                      <button onClick={() => onNavigate(choice.nodeId!)}>{ui.choiceTarget}</button>
                    )}
                    {kind === 'retry' && <button onClick={onRetry}>{ui.retryMenu}</button>}
                    {kind === 'conditional-retry' && (
                      <button onClick={onRetry}>{ui.conditionalRetry}</button>
                    )}
                    {kind === 'exit' && <button onClick={onClose}>{ui.continueChapter}</button>}
                    {!choice.nodeId &&
                      kind !== 'retry' &&
                      kind !== 'conditional-retry' &&
                      kind !== 'exit' && (
                        <span className="menu-no-target">{ui.menuNoTarget}</span>
                      )}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
        {!!menu.variants?.length && (
          <details className="menu-variants" open>
            <summary>{ui.variantsTitle}</summary>
            <p>{menu.variantNote?.[key] ?? ui.variantReference}</p>
            <ul>
              {menu.variants.map((variant) => (
                <li className={variant.active ? 'active' : ''} key={variant.id}>
                  <strong>
                    {variant.partner[key]}
                    {variant.active ? ' · ' + ui.variantActive : ''}
                  </strong>
                  <ol>
                    {[...variant.choices]
                      .sort((a, b) => a.index - b.index)
                      .map((choice) => (
                        <li key={choice.serial ?? choice.index}>
                          {choice[key]}
                          {choice.serial && <small> · {choice.serial}</small>}
                        </li>
                      ))}
                  </ol>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    )
  }
  if (mode === 'referenced')
    return (
      <section className="game-menu referenced" aria-label={ui.referencedMenuTitle}>
        <h3>
          {ui.referencedMenuTitle} <small>{ui.referencedMenuSource}</small>
        </h3>
        <p className="menu-reference-hint">{ui.referencedMenuHint}</p>
        {menus.map((menu) => renderMenu(menu, 'referenced'))}
      </section>
    )
  return (
    <>
      {current.length > 0 && (
        <section className="game-menu current" aria-label={ui.gameMenuTitle}>
          <h3>
            {ui.gameMenuTitle} <small>{ui.gameMenuSource}</small>
            <span className="menu-tag current">{ui.currentMenuTag}</span>
          </h3>
          {current.map((menu) => renderMenu(menu, 'current'))}
        </section>
      )}
      {historical.length > 0 && (
        <details className="game-menu historical">
          <summary>
            {ui.historicalMenuTitle} <small>{ui.historicalMenuHint}</small>
          </summary>
          {historical.map((menu) => renderMenu(menu, 'historical'))}
        </details>
      )}
    </>
  )
}
function Guide() {
  const [lang, setLang] = useState<Lang>(initialLang)
  const [editorial, setEditorial] = useState<Editorial>({})
  const [lookup, setLookup] = useState<ChoiceLookup>()
  const ui = UI[lang]
  const [loc, setLoc] = useState(locationState),
    [data, setData] = useState<Section>(),
    [error, setError] = useState('')
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false)
  const [back, setBack] = useState<string[]>([])
  const [legacy, setLegacy] = useState<Legacy>()
  const [steamPages, setSteamPages] = useState<Map<number, SteamPage>>(new Map())
  const [searchDocs, setSearchDocs] = useState<Partial<Record<Lang, SearchDoc[]>>>({})
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const { value, toggle } = useProgress()

  const t = useCallback((text: string) => tr(text, lang, editorial), [lang, editorial])
  const localizedText = useCallback(
    (node: GraphNode) => {
      const steam = steamPages.get(node.page)?.nodes[node.id]
      return localizeNodeText(node, lang, editorial, steam)
    },
    [lang, editorial, steamPages],
  )

  useEffect(() => {
    loadEditorial().then(setEditorial).catch(() => {})
  }, [])
  const lookupStarted = useRef(false)
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = 'CLANNAD ' + ui.brandSubtitle
    try {
      localStorage.setItem('clannad:lang', lang)
    } catch {}
  }, [lang, ui.brandSubtitle])
  useEffect(() => {
    // The retired app's public URLs were /day/:dayKey?anchor=... . Anchor
    // targets are exact, so prefer them; otherwise open the best-matching
    // route section and offer the other same-day routes.
    const day = legacyDayKey()
    const anchor = new URLSearchParams(location.search).get('anchor')
    const target = anchor ? manifest.anchorIndex[anchor] : undefined
    if (target) return canonical(target.sectionId, target.nodeId)
    if (!day) return
    const entry = manifest.legacyDays[day]
    if (!entry || !entry.candidates.length) return canonical('manual')
    canonical(entry.candidates[0])
    if (entry.candidates.length > 1) setLegacy({ label: entry.label, candidates: entry.candidates })
  }, [])
  useEffect(() => {
    const update = () => setLoc(locationState())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    let live = true
    setData(undefined)
    setError('')
    setSteamPages(new Map())
    if (loc.section === 'manual') return
    const load = loadSection(loc.section)
    if (!load) {
      setError('notfound')
      return
    }
    load
      .then((s) => {
        if (live) setData(s)
      })
      .catch((e) => {
        if (live) setError(String(e))
      })
    return () => {
      live = false
    }
  }, [loc.section])
  useEffect(() => {
    if (!data) return
    let live = true
    loadSteamPages(data.sourcePages).then((pages) => {
      if (live) setSteamPages(pages)
    })
    return () => {
      live = false
    }
  }, [data])
  useEffect(() => {
    setSearchDocs({})
    setSearchError('')
  }, [editorial])
  const n = data?.nodes.find((node) => node.id === loc.node),
    c = n?.comment
  const branch = manifest.routes.find((r) => r.id === data?.route)
  const selectedPage = n ? steamPages.get(n.page) : undefined
  const selectedSteam = n ? selectedPage?.nodes[n.id] : undefined
  const scriptNoteText = selectedSteam?.scriptNote
    ? selectedSteam.scriptNote[langKey(lang)] ||
      tr(selectedSteam.scriptNote.zh, lang, editorial)
    : ''
  const referencedMenus = useMemo(() => {
    const refs = selectedSteam?.menuRefs
    if (!selectedPage || !refs?.length) return []
    const wanted = new Set(refs)
    const seen = new Set<string>()
    return [...(selectedPage.referencedMenus ?? []), ...selectedPage.menus].filter((menu) => {
      if (seen.has(menu.id)) return false
      const matches = wanted.has(menu.scriptMenuId ?? '') || wanted.has(menu.id)
      if (matches) seen.add(menu.id)
      return matches
    })
  }, [selectedPage, selectedSteam])
  const selectedMenus = useMemo(
    () => (n ? (selectedPage?.menus ?? []).filter((m) => m.parentId === n.id) : []),
    [n, selectedPage],
  )
  const contextMenus = useMemo(() => {
    if (!n || !selectedPage) return []
    const containing = selectedPage.menus.filter((m) => m.choices.some((ch) => ch.nodeId === n.id))
    return [...selectedMenus, ...containing.filter((m) => !selectedMenus.includes(m))]
  }, [n, selectedPage, selectedMenus])
  const parentRetry = useMemo(() => {
    if (!n) return undefined
    for (const menu of contextMenus) {
      const choice = menu.choices.find((item) => item.nodeId === n.id)
      const kind = choice ? outcomeKind(choice) : ''
      if (kind === 'retry' || kind === 'conditional-retry') return { menu, kind }
    }
    return undefined
  }, [n, contextMenus])
  const contextChoices = useMemo(
    () =>
      contextMenus.flatMap((m) =>
        m.choices.map((choice) => ({ ...choice, role: m.role }) as ChoiceRef),
      ),
    [contextMenus],
  )
  const sectionChoiceMap = useMemo(() => {
    if (!data) return new Map<string, ChoiceRef>()
    return buildSectionChoiceMap(
      data.nodes.map((node) => ({
        text: node.text,
        kind: node.kind,
        steam: steamPages.get(node.page)?.nodes[node.id],
      })),
    )
  }, [data, steamPages])
  function navigate(section: string, node = '') {
    if (section !== loc.section || node !== loc.node) setBack((v) => [...v, location.hash])
    setLegacy(undefined)
    go(section, node)
    setSearch('')
    setMenu(false)
    setProgress(false)
  }
  function navigateNode(nodeId: string) {
    const target = nodeIndex.get(nodeId)
    if (target) navigate(target.sectionId, nodeId)
  }
  function showContents() {
    navigate('manual')
  }
  function close() {
    go(loc.section)
    setProgress(false)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearch('')
        setMenu(false)
        close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [loc.section])
  useEffect(() => {
    if (loc.section === 'manual' && loc.node)
      document.getElementById('entry-' + loc.node)?.scrollIntoView({ block: 'center' })
  }, [loc.section, loc.node])
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean)
  useEffect(() => {
    if ((!n && !terms.length) || lookupStarted.current) return
    lookupStarted.current = true
    loadSteamUi()
      .then((steam) => setLookup(buildChoiceLookup(steam.menus, steam.nodes)))
      .catch(() => {})
  }, [n, terms.length])
  useEffect(() => {
    if (!terms.length || searchDocs[lang] || !Object.keys(editorial).length) return
    let live = true
    setSearchLoading(true)
    setSearchError('')
    buildSearchDocs(lang, editorial)
      .then((docs) => {
        if (live) setSearchDocs((old) => ({ ...old, [lang]: docs }))
      })
      .catch((e) => {
        if (live) setSearchError(String(e))
      })
      .finally(() => {
        if (live) setSearchLoading(false)
      })
    return () => {
      live = false
    }
  }, [terms.length, lang, editorial, searchDocs])
  const docs = searchDocs[lang]
  const phrase = search.trim().toLowerCase()
  const matched =
    terms.length && docs
      ? docs
          .map((doc, index) => {
            const text = doc.text.toLowerCase()
            const rank = text === phrase ? 0 : text.startsWith(phrase) ? 1 : 2
            return { doc, index, rank }
          })
          .filter(({ doc }) => terms.every((t) => doc.haystack.includes(t)))
          .sort((a, b) => a.rank - b.rank || a.index - b.index)
          .map(({ doc }) => doc)
      : []
  const results = matched.slice(0, resultLimit)
  const credits = contents.at(-1)
  const creditBlock = credits ? credits.credits || credits.text : ''
  const creditText = tr(creditBlock, lang, editorial)
  const creditLines = creditText.split('\n').filter((line) => line.trim())
  const placedCreditLogos = new Set<string>()
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        {ui.skip}
      </a>
      <header className="mast">
        <button className="menu" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          {ui.menu}
        </button>
        <a href="/" className="brand">
          CLANNAD <span>{ui.brandSubtitle}</span>
        </a>
        <div className="search" role="search">
          <input
            aria-label={ui.searchLabel}
            placeholder={ui.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) navigate(results[0].sectionId, results[0].nodeId)
            }}
          />
          {terms.length > 0 && (
            <div className="results">
              {searchLoading || (!docs && !searchError) ? (
                <p className="search-status" role="status" aria-live="polite">
                  {ui.searchIndexLoading}
                </p>
              ) : searchError ? (
                <p className="empty" role="alert">
                  {ui.searchIndexError}
                </p>
              ) : (
                <small role="status" aria-live="polite">
                  {ui.resultsCount(matched.length)}
                  {matched.length > results.length ? ui.resultsCap(results.length) : ''}
                </small>
              )}
              {docs && matched.length === 0 && <p className="empty">{ui.noResults}</p>}
              {results.map((r) => (
                <button key={r.sectionId + '/' + r.nodeId} onClick={() => navigate(r.sectionId, r.nodeId)}>
                  <span className="result-text">{r.text}</span>
                  <small>{r.sectionTitle || ui.manualInResults}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="lang">
          <span className="sr-only">{ui.language}</span>
          <select
            aria-label={ui.language}
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
          >
            {LANGS.map((value) => (
              <option value={value} key={value}>
                {LANG_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            setProgress(!progress)
            setMenu(false)
          }}
        >
          {ui.progress}
        </button>
      </header>
      <aside className={'nav ' + (menu ? 'open' : '')} aria-label={ui.routes}>
        <h2>{ui.routes}</h2>
        <button className="manual-link" onClick={showContents}>
          {ui.manualLink}
        </button>
        {manifest.routes.map((r) => (
          <details key={r.id} open={r.id === (data?.route || 'public') || undefined}>
            <summary>
              <img src={routeIcon(r.id)} alt="" width="23" height="23" /> {t(r.label)}
            </summary>
            {r.sections.map((s) => (
              <button
                key={s.sectionId}
                aria-current={s.sectionId === loc.section ? 'page' : undefined}
                onClick={() => navigate(s.sectionId)}
              >
                {t(s.title)}
              </button>
            ))}
          </details>
        ))}
      </aside>
      <main className="book" id="main">
        {loc.section === 'manual' ? (
          <article className="manual">
            <h1 id="entry-manual">{ui.manualTitle}</h1>
            {manifest.legendHeader && (
              <p>
                {t(manifest.legendHeader.dateC)} ·{' '}
                <span lang="en">{manifest.legendHeader.dateE}</span>
              </p>
            )}
            {manifestData.legend
              .filter((node) => node.kind === 'text')
              .map((node) => (
                <p key={node.id} id={'entry-' + node.id}>
                  <Text value={node.text} lang={lang} editorial={editorial} />
                </p>
              ))}
            <div className="legend-key" aria-label={ui.legendKeyLabel}>
              <span>
                <b className="badge enter">{ui.badgeEnter}</b> {ui.badgeEnterDesc}
              </span>
              <span>
                <b className="badge exit">{ui.badgeExit}</b> {ui.badgeExitDesc}
              </span>
              <span>
                <b className="badge untrigger">{ui.badgeUntrigger}</b> {ui.badgeUntriggerDesc}
              </span>
              <span>{ui.arrowsDesc}</span>
              <span>{ui.boardDesc}</span>
            </div>
            <div className="event-legend" aria-label={ui.eventLegendLabel}>
              {legendEvents.map((name, index) => (
                <div key={name}>
                  <img src={eventIcon(marks[index], true)} alt="" />
                  <img src={eventIcon(marks[index], false)} alt="" />
                  <span>{t(name)}</span>
                </div>
              ))}
            </div>
            <p className="editorial-notice">{ui.editorialNotice}</p>
            {manifestData.legend
              .filter((node) => node.comment)
              .map((node) => {
                const comment = node.comment
                if (!comment) return null
                return (
                  <section className="legend-comment" id={'entry-' + node.id} key={node.id}>
                    <h3>
                      {ui.legendExample} {comment.number}
                      {comment.title ? ' · ' + t(comment.title) : ''}
                    </h3>
                    <CommentBody
                      comment={comment as Comment}
                      lang={lang}
                      editorial={editorial}
                      contextChoices={[]}
                      sectionMap={new Map()}
                      lookup={lookup}
                    />
                  </section>
                )
              })}
            <h2>{ui.originalContents}</h2>
            {contents
              .filter((node) => node.jumps.length)
              .map((node) => {
                const j = node.jumps[0]
                const anchor = j.toAnchor ? String(j.toAnchor) : ''
                const target = manifest.anchorIndex[anchor]
                const label =
                  lang === 'en'
                    ? node.labelE || t(node.labelC || node.text)
                    : t(node.labelC || node.text)
                return (
                  <button
                    className="toc-entry"
                    id={'entry-' + node.id}
                    key={node.id}
                    onClick={() =>
                      navigate(
                        target?.sectionId ||
                          (node.id === 'p0_box_0_0' ? 'manual' : manifest.pageIndex[j.toPage!]),
                        target?.nodeId || '',
                      )
                    }
                  >
                    <span>{label}</span>
                    {lang !== 'en' && node.labelE && <small lang="en">{node.labelE}</small>}
                    {node.pageNumber && (
                      <b>
                        {node.pageNumber}
                        {ui.pageSuffix}
                      </b>
                    )}
                  </button>
                )
              })}
            <h2>{ui.credits}</h2>
            {credits && (
              <div className="credits" id={'entry-' + credits.id}>
                {creditLines.map((line, index) => {
                  const logos = creditLogos.filter(
                    (logo) => !placedCreditLogos.has(logo.key) && logo.match.test(line),
                  )
                  for (const logo of logos) placedCreditLogos.add(logo.key)
                  return (
                    <p key={index}>
                      {linkify(line)}
                      {logos.length > 0 && (
                        <span className="credit-logos">
                          {logos.map((logo) => (
                            <img
                              key={logo.key}
                              src={logo.src}
                              alt={ui.creditsLogos[logo.key]}
                            />
                          ))}
                        </span>
                      )}
                    </p>
                  )
                })}
              </div>
            )}
          </article>
        ) : error ? (
          <p role="alert">
            {error === 'notfound' ? ui.notFound : error}{' '}
            <a href="/">
              {lang === 'zh-CN' ? '回到序章' : lang === 'ja' ? '序章へ' : 'Back to the prologue'}
            </a>
          </p>
        ) : !data ? (
          <p role="status">{ui.loadingSection}</p>
        ) : (
          <>
            <div className="chapter">
              <div className="chapter-title">
                <small>
                  {branch ? t(branch.label) : ''}　 /　P{data.sourcePages.join(' · ')}
                </small>
                <h1>{t(data.title)}</h1>
                <p lang="en">{data.subtitle}</p>
              </div>
              <div className="tools">
                {back.length > 0 && (
                  <button
                    onClick={() => {
                      location.hash = back.at(-1)!
                      setBack((v) => v.slice(0, -1))
                      setProgress(false)
                    }}
                  >
                    {ui.back}
                  </button>
                )}
                <label>
                  {ui.routeHighlight}{' '}
                  <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">{ui.all}</option>
                    {Array.from(
                      new Set([
                        ...data.nodes.flatMap((node) => node.routeBadges.map((badge) => badge.label)),
                        ...(filter ? [filter] : []),
                      ]),
                    )
                      .sort()
                      .map((s) => (
                        <option key={s} value={s}>
                          {t(s)}
                        </option>
                      ))}
                  </select>
                </label>
                {data.subgraphs.length > 0 && (
                  <select
                    aria-label={ui.jumpBlockAria}
                    value=""
                    onChange={(e) => navigate(loc.section, e.target.value)}
                  >
                    <option value="">{ui.jumpBlock}</option>
                    {data.subgraphs.map((b) => (
                      <option
                        key={b.boardId}
                        value={manifest.anchorIndex[b.anchor || '']?.nodeId || b.members[0]}
                      >
                        {b.label ? t(b.label) : b.boardId}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {legacy && (
              <div className="legacy" role="note">
                <span>{ui.legacyOpened(t(legacy.label))}</span>
                {legacy.candidates.map((id) => (
                  <button
                    key={id}
                    aria-current={id === loc.section ? 'page' : undefined}
                    onClick={() => navigate(id)}
                  >
                    {t(sectionMeta.get(id)?.route || '')} · {t(sectionMeta.get(id)?.title || id)}
                  </button>
                ))}
                <button aria-label={ui.closeLegacy} onClick={() => setLegacy(undefined)}>
                  ×
                </button>
              </div>
            )}
            <Chart
              key={data.sectionId}
              data={data}
              focus={loc.node}
              onSelect={(node: GraphNode) => {
                const j = node.jumps[0]
                if (j && !node.comment) navigate(j.target.sectionId, j.target.nodeId)
                else navigate(data.sectionId, node.id)
              }}
              filter={filter}
              visited={value}
              onJump={(j) => navigate(j.target.sectionId, j.target.nodeId)}
              textOf={localizedText}
              lang={lang}
              editorial={editorial}
            />
          </>
        )}
      </main>
      {(progress || n) && (
        <aside
          className="drawer"
          role="dialog"
          aria-modal="false"
          aria-label={progress ? ui.progressLabel : ui.drawerLabel}
        >
          <button className="close" aria-label={ui.close} onClick={close}>
            ×
          </button>
          {progress ? (
            <>
              <small>{ui.progress}</small>
              <h2>{ui.progressTitle}</h2>
              <p>{ui.progressCount(value.filter((k) => k.startsWith('p')).length)}</p>
              {[
                [
                  ui.lightOrbs,
                  Array.from({ length: 13 }, (_, i) => ({
                    key: '光玉 ' + (i + 1),
                    label: lang === 'zh-CN' ? '光玉 ' + (i + 1) : ui.lightOrbs + ' ' + (i + 1),
                  })),
                ],
                [
                  ui.specialEvents,
                  events.map((event) => ({ key: event, label: t(event) })),
                ],
              ].map(([label, items]) => (
                <section key={String(label)}>
                  <h3>{label as string}</h3>
                  {(items as { key: string; label: string }[]).map((item) => (
                    <label className="check" key={item.key}>
                      <input
                        type="checkbox"
                        checked={value.includes(item.key)}
                        onChange={() => toggle(item.key)}
                      />
                      {item.label}
                    </label>
                  ))}
                </section>
              ))}
            </>
          ) : (
            n && (
              <>
                <small>
                  P{n.page}
                  {c ? '　 /　' + ui.noteLabel(c.number) : ''}
                </small>
                <h2 id="drawer-title">{c?.title ? t(c.title) : localizedText(n)}</h2>
                {c?.title && t(c.title) !== localizedText(n) && (
                  <p>
                    <Text value={n.text} lang={lang} editorial={editorial} />
                  </p>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  {ui.walkedNode}
                </label>
                {selectedSteam && (
                  <p className="node-source">
                    {selectedSteam.status === 'confirmed' || selectedSteam.status === 'ambiguous'
                      ? ui.officialChoice
                      : ui.authorNote}
                  </p>
                )}
                {parentRetry && (
                  <button
                    className="retry-parent"
                    onClick={() => navigate(loc.section, parentRetry.menu.parentId)}
                  >
                    {parentRetry.kind === 'conditional-retry'
                      ? ui.conditionalRetry
                      : ui.retryMenu}
                  </button>
                )}
                {scriptNoteText && (
                  <section className="script-note">
                    <h3>
                      {ui.scriptNoteTitle} <small>{ui.scriptNoteSource}</small>
                    </h3>
                    <p>{scriptNoteText}</p>
                  </section>
                )}
                {c && (
                  <CommentBody
                    comment={c}
                    lang={lang}
                    editorial={editorial}
                    contextChoices={contextChoices}
                    sectionMap={sectionChoiceMap}
                    lookup={lookup}
                  />
                )}
                {n.asideNotes?.map((note) => (
                  <p key={note}>
                    <Text value={note} lang={lang} editorial={editorial} />
                  </p>
                ))}
                {n.attachedTo && (
                  <button onClick={() => navigate(loc.section, n.attachedTo!)}>
                    {ui.locateAttached}
                  </button>
                )}
                {n.jumps.map((j, i) => (
                  <button
                    className="jump"
                    key={i}
                    onClick={() => navigate(j.target.sectionId, j.target.nodeId)}
                  >
                    {ui.goTo(
                      t(nodeIndex.get(j.target.nodeId)?.text || ''),
                      j.target.page,
                    )}
                  </button>
                ))}
                {selectedMenus.length > 0 && (
                  <GameMenu
                    menus={selectedMenus}
                    lang={lang}
                    editorial={editorial}
                    lookup={lookup}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigate(loc.section, n.id)}
                  />
                )}
                {referencedMenus.length > 0 && (
                  <GameMenu
                    mode="referenced"
                    menus={referencedMenus}
                    lang={lang}
                    editorial={editorial}
                    lookup={lookup}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigate(loc.section, n.id)}
                  />
                )}
                {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
                  <p className="referenced-missing">
                    {ui.referencedMenuMissing}{' '}
                    <code>{selectedSteam.menuRefs.join(', ')}</code>
                  </p>
                )}
              </>
            )
          )}
        </aside>
      )}
    </div>
  )
}
const match = import.meta.env.DEV && location.pathname.match(/^\/debug\/page\/(\d+)\/?$/)
const Debug = import.meta.env.DEV ? lazy(() => import('./debug')) : null
createRoot(document.getElementById('root')!).render(
  match && Debug ? (
    <Suspense fallback="正在载入…">
      <Debug page={Number(match[1])} />
    </Suspense>
  ) : (
    <Guide />
  ),
)
