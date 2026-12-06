import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Circle,
  GitBranch,
  Info,
  ListChecks,
  Menu,
  MessageSquareText,
  Minus,
  Plus,
  Search,
} from 'lucide-react'
import {
  Link,
  useCanGoBack,
  useHydrated,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/native-select'
import { SideSheet } from '@/components/ui/sheet'
import type { CommentTokenRef, Section, GraphNode } from './types'
import { Chart } from './chart'
import { EventIcon, RouteIcon } from './icons'
import './style.css'
import { LANGS, LANG_LABEL, coreValue, m, routeLabel, type Lang } from './i18n'
import type { ManualData, SteamMenu, SteamOutcome, SteamPage } from './data'
import { loadDocs, resultLimit, searchDocs, type SearchDoc } from './search'
import { manifest, routeEntry, sectionRoute } from './manifest'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  isSaveFileName,
  parseSaveBuffer,
  setOrbCount,
  type SaveFactKey,
  type SaveReport,
} from './save'
import { metNodeIds } from './progress'

type Comment = NonNullable<GraphNode['comment']>
type NodeIndex = Record<string, { sectionId: string; text: string }>

const sectionLookup = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map((s) => [
      s.sectionId,
      { routeId: r.id, routeCount: r.sections.length, titleId: s.titleId, title: s.title },
    ] as const),
  ),
)
function jumpTargetTitle(sectionId: string, lang: Lang) {
  const info = sectionLookup.get(sectionId)
  if (!info) return sectionId
  if (info.routeCount === 1) return routeLabel(lang, info.routeId)
  return info.titleId ? coreValue(lang, info.titleId, info.title || sectionId) : info.title || sectionId
}
const assets = manifest.assets!
const marks = assets.eventMarks ?? []
const miscLogos = import.meta.glob('./assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const creditLogos = (assets.creditLogos ?? []).map(logo => ({
  key: logo.key,
  src: miscLogos['./assets/guidebook/Ori/' + logo.file],
  match: new RegExp(logo.match, 'i'),
}))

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
function readProgress(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
    if (!Array.isArray(stored)) return []
    return stored.filter((value): value is string => typeof value === 'string')
  } catch {
    return []
  }
}
function useProgress() {
  // Start empty on both the server and the first client render so hydration is
  // deterministic, then load the browser's saved progress after mounting.
  const [value, setValue] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    setValue(readProgress())
    setReady(true)
  }, [])
  useEffect(() => {
    if (!ready) return
    try {
      localStorage.setItem('clannad:progress', JSON.stringify(value))
    } catch {
      // Storage can be unavailable in private/embedded contexts.
    }
  }, [value, ready])
  function toggle(key: string) {
    setValue((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  }
  function replace(update: (old: string[]) => string[]) {
    setValue(update)
  }
  return { value, toggle, replace }
}
function EventFlags({ flags, note, lang }: { flags: boolean[]; note: string; lang: Lang }) {
  return (
    <div
      className="eventflags"
      role="group"
      aria-label={m.ui_event_flags_label({}, { locale: lang })}
    >
      {marks.map((mark, i) => {
        const label = coreValue(lang, 'event.' + mark + '.label', mark)
        const state = flags[i]
          ? m.ui_event_active({}, { locale: lang })
          : m.ui_event_inactive({}, { locale: lang })
        return (
          <span
            key={mark}
            className={flags[i] ? 'active' : ''}
            role="img"
            aria-label={label + ' — ' + state}
          >
            <EventIcon mark={mark} active={flags[i]} size={20} />
            <span aria-hidden="true">{label}</span>
          </span>
        )
      })}
      {note && <p>{note}</p>}
    </div>
  )
}
function commentRefTarget(ref: CommentTokenRef): { sectionId: string; node: string } | null {
  if (ref.kind === 'node') {
    return ref.sectionId && ref.nodeId ? { sectionId: ref.sectionId, node: ref.nodeId } : null
  }
  const sectionId = routeEntry(ref.routeId)
  return sectionId ? { sectionId, node: '' } : null
}
function CommentBody({ comment, lang }: { comment: Comment; lang: Lang }) {
  return (
    <>
      {comment.summary && (
        <p>
          <span>{comment.summary}</span>
        </p>
      )}
      {comment.selectTokens.length > 0 && (
        <section>
          <h3>{m.ui_choice_hint({}, { locale: lang })}</h3>
          <p>
            {comment.selectTokens.map((token, i) => {
              const target = token.ref ? commentRefTarget(token.ref) : null
              const className = [token.color, target ? 'token-ref' : ''].filter(Boolean).join(' ')
              return target ? (
                <Link
                  key={i}
                  to="/guide/$route/$page"
                  params={sectionRoute(target.sectionId)}
                  search={target.node ? { node: target.node } : {}}
                  className={className}
                >
                  {token.text}
                </Link>
              ) : (
                <span key={i} className={token.color}>
                  {token.text}
                </span>
              )
            })}
          </p>
        </section>
      )}
      {comment.caution && (
        <section>
          <h3>{m.ui_caution({}, { locale: lang })}</h3>
          <p>
            <span>{comment.caution}</span>
          </p>
        </section>
      )}
      {comment.optionGroups.map((g, i) => (
        <section key={i}>
          <h3>{m.ui_choice_path({}, { locale: lang })}</h3>
          <p className="choices">
            {g.choices.map((choice, j) => (
              <span
                key={j}
                className={'choice ' + (choice.style === '+' ? 'a' : choice.style === '-' ? 'b' : '')}
                title={
                  choice.style === '+'
                    ? m.ui_arrow_right({}, { locale: lang })
                    : choice.style === '-'
                      ? m.ui_arrow_down({}, { locale: lang })
                      : ''
                }
              >
                <b aria-hidden="true">{choice.style === '+' ? '→' : choice.style === '-' ? '↓' : '·'}</b>
                {choice.text}
              </span>
            ))}
          </p>
          {g.events.length > 0 && <EventFlags flags={g.events} note={g.eventNote} lang={lang} />}
        </section>
      ))}
      {!comment.optionGroups.length && (comment.events.some(Boolean) || comment.eventNote) && (
        <EventFlags flags={comment.events} note={comment.eventNote} lang={lang} />
      )}
    </>
  )
}
function outcomeKind(choice: { outcome?: SteamOutcome | null }) {
  return choice.outcome?.kind ?? ''
}

function saveFactLabel(lang: Lang, key: SaveFactKey): string {
  if (key === 'orbs') return m.ui_save_fact_orbs({}, { locale: lang })
  if (key === 'master') return m.ui_save_fact_master({}, { locale: lang })
  if (key === 'hit64') return m.ui_save_fact_hit64({}, { locale: lang })
  if (key === 'savedAt') return m.ui_save_fact_saved_at({}, { locale: lang })
  if (key === 'title') return m.ui_save_fact_title({}, { locale: lang })
  return m.ui_save_fact_scene({}, { locale: lang })
}

function saveFactValue(lang: Lang, key: SaveFactKey, value: string): string {
  if ((key === 'master' || key === 'hit64') && (value === 'true' || value === 'false')) {
    return value === 'true'
      ? m.ui_save_yes({}, { locale: lang })
      : m.ui_save_no({}, { locale: lang })
  }
  return value
}

function GameMenu({
  menus,
  lang,
  onNavigate,
  onClose,
  onRetry,
  mode = 'current',
}: {
  menus: SteamMenu[]
  lang: Lang
  onNavigate: (nodeId: string) => void
  onClose: () => void
  onRetry: () => void
  mode?: 'current' | 'referenced'
}) {
  const current = mode === 'current' ? menus.filter((menu) => menu.role === 'live-choice') : []
  const historical =
    mode === 'current' ? menus.filter((menu) => menu.role !== 'live-choice') : []
  if (!menus.length) return null
  function renderMenu(menu: SteamMenu, kindOfMenu: 'current' | 'historical' | 'referenced') {
    const currentMenu = kindOfMenu === 'current'
    const choices = [...menu.choices].sort((a, b) => a.index - b.index)
    return (
      <div className={'menu-block ' + kindOfMenu} key={menu.id}>
        {menu.note && <p className="menu-note">{menu.note}</p>}
        <ol className="menu-choices">
          {choices.map((choice) => {
            const kind = outcomeKind(choice)
            const accessible = [
              choice.text,
              choice.extra ? m.ui_choice_extra({}, { locale: lang }) : '',
              kind === 'exit' ? m.ui_choice_exit({}, { locale: lang }) : '',
              kind === 'retry' ? m.ui_choice_retry({}, { locale: lang }) : '',
              kind === 'conditional-retry'
                ? m.ui_choice_conditional({}, { locale: lang })
                : '',
              choice.outcome?.text ?? '',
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
                  <b aria-hidden="true">{choice.index + 1}.</b> <span>{choice.text}</span>
                  {choice.extra && (
                    <>
                      {' '}
                      <span className="menu-tag">{m.ui_choice_extra({}, { locale: lang })}</span>
                    </>
                  )}
                  {kind === 'exit' && (
                    <>
                      {' '}
                      <span className="menu-tag exit">{m.ui_choice_exit({}, { locale: lang })}</span>
                    </>
                  )}
                  {kind === 'retry' && (
                    <>
                      {' '}
                      <span className="menu-tag retry">{m.ui_choice_retry({}, { locale: lang })}</span>
                    </>
                  )}
                  {kind === 'conditional-retry' && (
                    <>
                      {' '}
                      <span className="menu-tag retry">{m.ui_choice_conditional({}, { locale: lang })}</span>
                    </>
                  )}
                </div>
                {choice.outcome && <small>{choice.outcome.text}</small>}
                {currentMenu && (
                  <span className="menu-actions">
                    {choice.nodeId && (
                      <button onClick={() => onNavigate(choice.nodeId!)}>
                        {m.ui_choice_target({}, { locale: lang })}
                      </button>
                    )}
                    {kind === 'retry' && (
                      <button onClick={onRetry}>{m.ui_retry_menu({}, { locale: lang })}</button>
                    )}
                    {kind === 'conditional-retry' && (
                      <button onClick={onRetry}>
                        {m.ui_conditional_retry({}, { locale: lang })}
                      </button>
                    )}
                    {kind === 'exit' && (
                      <button onClick={onClose}>
                        {m.ui_continue_chapter({}, { locale: lang })}
                      </button>
                    )}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
        {!!menu.variants?.length && (
          <details className="menu-variants" open>
            <summary>{m.ui_variants_title({}, { locale: lang })}</summary>
            <p>{menu.variantNote ?? m.ui_variant_reference({}, { locale: lang })}</p>
            <ul>
              {menu.variants.map((variant) => (
                <li className={variant.active ? 'active' : ''} key={variant.id}>
                  <strong>
                    {variant.partner}
                    {variant.active ? ' · ' + m.ui_variant_active({}, { locale: lang }) : ''}
                  </strong>
                  <ol>
                    {[...variant.choices]
                      .sort((a, b) => a.index - b.index)
                      .map((choice) => (
                        <li key={choice.serial ?? choice.index}>{choice.text}</li>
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
      <section
        className="game-menu referenced"
        aria-label={m.ui_referenced_menu_title({}, { locale: lang })}
      >
        <h3>{m.ui_referenced_menu_title({}, { locale: lang })}</h3>
        {menus.map((menu) => renderMenu(menu, 'referenced'))}
      </section>
    )
  return (
    <>
      {current.length > 0 && (
        <section
          className="game-menu current"
          aria-label={m.ui_game_menu_title({}, { locale: lang })}
        >
          <h3>{m.ui_game_menu_title({}, { locale: lang })}</h3>
          {current.map((menu) => renderMenu(menu, 'current'))}
        </section>
      )}
      {historical.length > 0 && (
        <details className="game-menu historical">
          <summary>{m.ui_historical_menu_title({}, { locale: lang })}</summary>
          {historical.map((menu) => renderMenu(menu, 'historical'))}
        </details>
      )}
    </>
  )
}
export function Guide({
  lang,
  section: data,
  about,
  node: focus,
  steamPage: selectedPage,
  nodeIndex: nodeIndexData,
}: {
  lang: Lang
  section?: Section
  about?: ManualData
  node: string
  steamPage?: SteamPage | null
  nodeIndex?: NodeIndex | null
}) {
  const navigate = useNavigate()
  const router = useRouter()
  const hydrated = useHydrated()
  const canGoBack = useCanGoBack()
  const canBack = hydrated && canGoBack
  const [pendingLang, setPendingLang] = useState<Lang | null>(null)
  const [zoom, setZoomState] = useState(1)
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false),
    [guideOpen, setGuideOpen] = useState(false)
  const [searchCache, setSearchCache] = useState<Partial<Record<Lang, SearchDoc[]>>>({})
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [saveReport, setSaveReport] = useState<(SaveReport & { fileName: string }) | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const { value, toggle, replace } = useProgress()

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem('clannad:zoom'))
      if (Number.isFinite(saved) && saved >= 0.15 && saved <= 2) setZoomState(saved)
    } catch {
      // ignore storage errors
    }
  }, [])

  const setZoom = useCallback((next: number) => {
    const clamped = Math.min(2, Math.max(0.15, Math.round(next * 100) / 100))
    setZoomState(clamped)
    try {
      localStorage.setItem('clannad:zoom', String(clamped))
    } catch {
      // ignore storage errors
    }
  }, [])

  async function importSave(file: File) {
    if (!isSaveFileName(file.name)) {
      setSaveBusy(false)
      setSaveReport(null)
      setSaveError(true)
      return
    }
    setSaveBusy(true)
    setSaveError(false)
    setSaveReport(null)
    try {
      const parsed = parseSaveBuffer(new Uint8Array(await file.arrayBuffer()))
      const report = describeSave(parsed)
      if (!report.import.inspectOnly) {
        replace((old) => applySaveImport(old, report.import))
      }
      setSaveReport({ ...report, fileName: file.name })
    } catch {
      setSaveError(true)
    } finally {
      setSaveBusy(false)
    }
  }

  const isAbout = !data && !!about
  const currentSection = data?.sectionId ?? (isAbout ? 'about' : '')
  const nodeIndex = useMemo(
    () => new Map(Object.entries(nodeIndexData ?? {})),
    [nodeIndexData],
  )
  const lookup = useCallback(
    (id: string | undefined, fallback = '') => coreValue(lang, id || '', fallback),
    [lang],
  )
  const localizedText = useCallback((node: GraphNode) => node.text, [])
  const jumpLabel = useCallback(
    (j: GraphNode['jumps'][number]) => jumpTargetTitle(j.target.sectionId, lang),
    [lang],
  )

  function changeLang(next: Lang) {
    if (next === lang || pendingLang) return
    setPendingLang(next)
    document.cookie =
      'clannad:lang=' +
      encodeURIComponent(next) +
      '; path=/; max-age=31536000; SameSite=Lax'
    // The route loader reads the language cookie, reloads the active UI
    // catalog and the localized section, then re-renders with fresh data.
    router
      .invalidate()
      .catch((cause) => {
        console.error(cause)
      })
      .finally(() => {
        setPendingLang(null)
      })
  }

  function navigateTo(section: string, node = '') {
    setSearch('')
    setMenu(false)
    setProgress(false)
    if (section === 'guide') {
      setGuideOpen(true)
      return
    }
    setGuideOpen(false)
    if (section === 'about') {
      void navigate({ to: '/about' })
      return
    }
    void navigate({
      to: '/guide/$route/$page',
      params: sectionRoute(section),
      search: node ? { node } : {},
    })
  }
  function navigateNode(nodeId: string) {
    const target = nodeIndex.get(nodeId)
    if (target) navigateTo(target.sectionId, nodeId)
  }
  const close = useCallback(() => {
    setProgress(false)
    if (!data) return
    void navigate({
      to: '/guide/$route/$page',
      params: sectionRoute(data.sectionId),
      search: {},
    })
  }, [data, navigate])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (guideOpen) {
          setGuideOpen(false)
          return
        }
        setSearch('')
        setMenu(false)
        close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, guideOpen])

  const terms = search.toLowerCase().split(/\s+/).filter(Boolean)
  useEffect(() => {
    if (!terms.length || searchCache[lang]) return
    let live = true
    setSearchLoading(true)
    setSearchError('')
    loadDocs(lang)
      .then((docs) => {
        if (live) setSearchCache((old) => ({ ...old, [lang]: docs }))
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
  }, [terms.length, lang, searchCache])

  const n = data?.nodes.find((node) => node.id === focus)
  const c = n?.comment
  const met = useMemo(
    () => (data ? metNodeIds(data.sectionId, data.nodes, value) : []),
    [data, value],
  )
  const orbCount = countOrbs(value)
  const branch = manifest.routes.find((r) => r.id === data?.route)
  const routeFilterOptions = useMemo(() => {
    const options = new Map<string, string>()
    for (const node of data?.nodes ?? []) {
      for (const badge of node.routeBadges ?? []) {
        if (badge.key && !options.has(badge.key)) options.set(badge.key, badge.label)
      }
    }
    return [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], lang))
  }, [data, lang])
  useEffect(() => {
    if (!filter || !data) return
    if (!data.nodes.some((node) => (node.routeBadges ?? []).some((badge) => badge.key === filter)))
      setFilter('')
  }, [data, filter])

  const selectedSteam = n ? selectedPage?.nodes[n.id] : undefined
  const scriptNoteText = selectedSteam?.scriptNote || ''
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
    () => (n ? (selectedPage?.menus ?? []).filter((menu) => menu.parentId === n.id) : []),
    [n, selectedPage],
  )
  const contextMenus = useMemo(() => {
    if (!n || !selectedPage) return []
    const containing = selectedPage.menus.filter((menu) =>
      menu.choices.some((choice) => choice.nodeId === n.id),
    )
    return [...selectedMenus, ...containing.filter((menu) => !selectedMenus.includes(menu))]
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

  const docs = searchCache[lang]
  const matched = docs ? searchDocs(docs, search) : []
  const results = matched.slice(0, resultLimit)
  const creditLines = about?.credits
    ? about.credits.text.split('\n').filter((line) => line.trim())
    : []
  const placedCreditLogos = new Set<string>()
  const creditLogoAlt = {
    kami: m.ui_credits_logos_kami({}, { locale: lang }),
    keyfc: m.ui_credits_logos_keyfc({}, { locale: lang }),
    clannad: m.ui_credits_logos_clannad({}, { locale: lang }),
  }

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        {m.ui_skip({}, { locale: lang })}
      </a>
      <header className="mast">
        <Button
          variant="mast"
          size="sm"
          className="menu"
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
        >
          <Menu size={16} strokeWidth={2} aria-hidden="true" />
          <span>{m.ui_menu({}, { locale: lang })}</span>
        </Button>
        <Link to="/" className="brand">
          CLANNAD <span>{m.ui_brand_subtitle({}, { locale: lang })}</span>
        </Link>
        <div className="search" role="search">
          <Search className="search-ico" size={15} strokeWidth={2} aria-hidden="true" />
          <input
            aria-label={m.ui_search_label({}, { locale: lang })}
            placeholder={m.ui_search_placeholder({}, { locale: lang })}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) navigateTo(results[0].sectionId, results[0].nodeId)
            }}
          />
          {terms.length > 0 && (
            <div className="results">
              {searchLoading || (!docs && !searchError) ? (
                <p className="search-status" role="status" aria-live="polite">
                  {m.ui_search_index_loading({}, { locale: lang })}
                </p>
              ) : searchError ? (
                <p className="empty" role="alert">
                  {m.ui_search_index_error({}, { locale: lang })}
                </p>
              ) : (
                <small role="status" aria-live="polite">
                  {m.ui_results_count({ count: matched.length }, { locale: lang })}
                  {matched.length > results.length
                    ? m.ui_results_cap({ count: results.length }, { locale: lang })
                    : ''}
                </small>
              )}
              {docs && matched.length === 0 && (
                <p className="empty">{m.ui_no_results({}, { locale: lang })}</p>
              )}
              {results.map((r) => (
                <button
                  key={r.sectionId + '/' + r.nodeId}
                  onClick={() => navigateTo(r.sectionId, r.nodeId)}
                >
                  <span className="result-text">{r.text}</span>
                  <small>{r.sectionTitle}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="lang">
          <span className="sr-only">{m.ui_language({}, { locale: lang })}</span>
          <NativeSelect
            tone="mast"
            aria-label={m.ui_language({}, { locale: lang })}
            value={pendingLang ?? lang}
            disabled={!!pendingLang}
            onChange={(e) => changeLang(e.target.value as Lang)}
          >
            {LANGS.map((value) => (
              <option value={value} key={value}>
                {LANG_LABEL[value]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button
          variant="mast"
          className="guide-help-btn mast-btn"
          aria-expanded={guideOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setGuideOpen((open) => !open)
            setMenu(false)
          }}
        >
          <BookOpen size={15} strokeWidth={2} aria-hidden="true" />
          <span>{m.ui_guide_overlay_btn({}, { locale: lang })}</span>
        </Button>
        <Button
          variant="mast"
          className="mast-btn progress-btn"
          onClick={() => {
            setProgress(!progress)
            setMenu(false)
            setGuideOpen(false)
          }}
        >
          <ListChecks size={15} strokeWidth={2} aria-hidden="true" />
          <span>{m.ui_progress({}, { locale: lang })}</span>
        </Button>
      </header>
      <aside className={'nav ' + (menu ? 'open' : '')} aria-label={m.ui_routes({}, { locale: lang })}>
        <h2>{m.ui_routes({}, { locale: lang })}</h2>
        {manifest.routes.map((r) => (
          <details key={r.id} open={r.id === (data?.route || 'public') || undefined}>
            <summary>
              <RouteIcon routeId={r.id} size={20} />
              <span>{lookup(r.labelId, r.label)}</span>
            </summary>
            {r.sections.map((s) => (
              <Link
                key={s.sectionId}
                to="/guide/$route/$page"
                params={sectionRoute(s.sectionId)}
                aria-current={s.sectionId === currentSection ? 'page' : undefined}
                onClick={() => {
                  setSearch('')
                  setMenu(false)
                  setProgress(false)
                  setGuideOpen(false)
                }}
              >
                {lookup(s.titleId, s.title || s.sectionId)}
              </Link>
            ))}
          </details>
        ))}
        <Link
          className="about-link"
          to="/about"
          aria-current={isAbout ? 'page' : undefined}
          onClick={() => {
            setSearch('')
            setMenu(false)
            setProgress(false)
            setGuideOpen(false)
          }}
        >
          <Info size={15} strokeWidth={2} aria-hidden="true" />
          <span>{m.ui_about_title({}, { locale: lang })}</span>
        </Link>
      </aside>
      <main className="book" id="main">
        {isAbout ? (
          <article className="about">
            <h1 id="entry-about">{m.ui_about_title({}, { locale: lang })}</h1>
            <h2>{m.ui_credits({}, { locale: lang })}</h2>
            {about?.credits && (
              <div className="credits" id={'entry-' + about.credits.id}>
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
                              alt={creditLogoAlt[logo.key as keyof typeof creditLogoAlt]}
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
        ) : data ? (
          <>
            <div className="chapter">
              <div className="chapter-title">
                <small className="chapter-eyebrow">
                  {branch && <RouteIcon routeId={branch.id} size={18} />}
                  <span>{branch ? routeLabel(lang, branch.id) : ''}</span>
                </small>
                <h1>{data.title}</h1>
                <p lang="en">{data.subtitle}</p>
              </div>
              <div className="tools">
                {canBack && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      router.history.back()
                      setProgress(false)
                    }}
                  >
                    {m.ui_back({}, { locale: lang })}
                  </Button>
                )}
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  {m.ui_route_highlight({}, { locale: lang })}
                  <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">{m.ui_all({}, { locale: lang })}</option>
                    {routeFilterOptions.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                {data.subgraphs.length > 0 && (
                  <NativeSelect
                    aria-label={m.ui_jump_block_aria({}, { locale: lang })}
                    value=""
                    onChange={(e) => navigateTo(data.sectionId, e.target.value)}
                  >
                    <option value="">{m.ui_jump_block({}, { locale: lang })}</option>
                    {data.subgraphs.map((b) => (
                      <option key={b.boardId} value={b.members[0]}>
                        {b.label || b.boardId}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </div>
            </div>
            <Chart
              key={data.sectionId}
              data={data}
              focus={focus}
              zoom={zoom}
              onZoomChange={setZoom}
              onSelect={(node: GraphNode) => {
                const j = node.jumps[0]
                if (j && !node.comment) navigateTo(j.target.sectionId, j.target.nodeId)
                else navigateTo(data.sectionId, node.id)
              }}
              filter={filter}
              visited={value}
              met={met}
              onJump={(j) => navigateTo(j.target.sectionId, j.target.nodeId)}
              jumpLabel={jumpLabel}
              textOf={localizedText}
              lang={lang}
            />
          </>
        ) : null}
      </main>
      {(progress || n) && (
        <SideSheet
          label={
            progress
              ? m.ui_progress_label({}, { locale: lang })
              : m.ui_drawer_label({}, { locale: lang })
          }
          closeLabel={m.ui_close({}, { locale: lang })}
          onClose={close}
        >
          {progress ? (
            <>
              <small>{m.ui_progress({}, { locale: lang })}</small>
              <h2>{m.ui_progress_title({}, { locale: lang })}</h2>
              <p>
                {m.ui_progress_count(
                  { count: value.filter((k) => k.startsWith('p')).length },
                  { locale: lang },
                )}
              </p>
              <section className="save-import">
                <h3>{m.ui_save_import_title({}, { locale: lang })}</h3>
                <p>{m.ui_save_import_hint({}, { locale: lang })}</p>
                <label className="save-file">
                  <span>{m.ui_save_import_button({}, { locale: lang })}</span>
                  <input
                    type="file"
                    accept=".sav"
                    aria-label={m.ui_save_import_button({}, { locale: lang })}
                    disabled={saveBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void importSave(file)
                    }}
                  />
                </label>
                {saveBusy && (
                  <p className="save-status" role="status">
                    {m.ui_save_import_reading({}, { locale: lang })}
                  </p>
                )}
                {saveError && (
                  <p className="save-error" role="alert">
                    {m.ui_save_import_error({}, { locale: lang })}
                  </p>
                )}
                {saveReport && (
                  <div
                    className="save-result"
                    data-kind={saveReport.kind}
                    data-file={saveReport.fileName}
                  >
                    <h4>{m.ui_save_import_result({}, { locale: lang })}</h4>
                    <p className="save-file-name">
                      {m.ui_save_import_file({}, { locale: lang })}: {saveReport.fileName}
                    </p>
                    <p className="save-kind">
                      {saveReport.kind === 'global'
                        ? m.ui_save_import_kind_global({}, { locale: lang })
                        : m.ui_save_import_kind_slot({}, { locale: lang })}
                    </p>
                    <dl className="save-facts">
                      {saveReport.facts.map((fact) => (
                        <div key={fact.key} data-fact={fact.key} data-value={fact.value}>
                          <dt>{saveFactLabel(lang, fact.key)}</dt>
                          <dd>{saveFactValue(lang, fact.key, fact.value)}</dd>
                        </div>
                      ))}
                    </dl>
                    <h5>{m.ui_save_import_applied({}, { locale: lang })}</h5>
                    {saveReport.import.inspectOnly ? (
                      <p>{m.ui_save_import_inspect_only({}, { locale: lang })}</p>
                    ) : (
                      <>
                        {saveReport.import.orbs !== undefined && (
                          <p>
                            {m.ui_save_import_applied_orbs(
                              { count: saveReport.import.orbs },
                              { locale: lang },
                            )}
                          </p>
                        )}
                        {saveReport.import.events.map((event) => (
                          <p key={event}>
                            {m.ui_save_import_applied_event(
                              { event: lookup('event.' + event + '.label', event) },
                              { locale: lang },
                            )}
                          </p>
                        ))}
                        {saveReport.import.orbs === undefined &&
                          saveReport.import.events.length === 0 && (
                            <p>{m.ui_save_import_none({}, { locale: lang })}</p>
                          )}
                        <p className="save-note">
                          {m.ui_save_import_merge_note({}, { locale: lang })}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </section>
              <section>
                <h3>{m.ui_light_orbs({}, { locale: lang })}</h3>
                <label className="orb-count">
                  <span>{m.ui_light_orbs_count_label({}, { locale: lang })}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={13}
                    step={1}
                    value={orbCount}
                    aria-label={m.ui_light_orbs_count_label({}, { locale: lang })}
                    aria-describedby="orb-count-hint"
                    onChange={(event) => {
                      const next = Number(event.currentTarget.value)
                      if (Number.isFinite(next)) replace((old) => setOrbCount(old, next))
                    }}
                  />
                  <span aria-hidden="true">/ 13</span>
                </label>
                <p className="orb-count-hint" id="orb-count-hint">
                  {m.ui_light_orbs_count_hint({}, { locale: lang })}
                </p>
              </section>
              <section>
                <h3>{m.ui_special_events({}, { locale: lang })}</h3>
                {marks.map((mark) => (
                  <label className="check" key={mark}>
                    <input
                      type="checkbox"
                      checked={value.includes(mark)}
                      onChange={() => toggle(mark)}
                    />
                    {lookup('event.' + mark + '.label', mark)}
                  </label>
                ))}
              </section>
            </>
          ) : (
            n && (
              <>
                <small>
                  {data?.title}
                  {c ? '　 /　' + m.ui_note_label({ number: c.number }, { locale: lang }) : ''}
                </small>
                <h2 id="drawer-title">{c?.title ? c.title : localizedText(n)}</h2>
                {c?.title && c.title !== localizedText(n) && (
                  <p>
                    <span>{n.text}</span>
                  </p>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  {m.ui_walked_node({}, { locale: lang })}
                </label>
                {parentRetry && (
                  <button
                    className="retry-parent"
                    onClick={() => navigateTo(data!.sectionId, parentRetry.menu.parentId)}
                  >
                    {parentRetry.kind === 'conditional-retry'
                      ? m.ui_conditional_retry({}, { locale: lang })
                      : m.ui_retry_menu({}, { locale: lang })}
                  </button>
                )}
                {scriptNoteText && (
                  <section className="script-note">
                    <h3>{m.ui_script_note_title({}, { locale: lang })}</h3>
                    <p>{scriptNoteText}</p>
                  </section>
                )}
                {c && <CommentBody comment={c} lang={lang} />}
                {n.asideNotes?.map((note) => (
                  <p key={note}>
                    <span>{note}</span>
                  </p>
                ))}
                {n.attachedTo && (
                  <button onClick={() => navigateTo(data!.sectionId, n.attachedTo!)}>
                    {m.ui_locate_attached({}, { locale: lang })}
                  </button>
                )}
                {n.jumps.map((j, i) => {
                  const secName = jumpTargetTitle(j.target.sectionId, lang)
                  const nodeText = nodeIndex.get(j.target.nodeId)?.text || ''
                  const target =
                    nodeText && nodeText !== secName ? nodeText + ' · ' + secName : secName
                  return (
                    <button
                      className="jump"
                      key={i}
                      onClick={() => navigateTo(j.target.sectionId, j.target.nodeId)}
                    >
                      {m.ui_go_to({ target }, { locale: lang })}
                    </button>
                  )
                })}
                {selectedMenus.length > 0 && (
                  <GameMenu
                    menus={selectedMenus}
                    lang={lang}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigateTo(data!.sectionId, n.id)}
                  />
                )}
                {referencedMenus.length > 0 && (
                  <GameMenu
                    mode="referenced"
                    menus={referencedMenus}
                    lang={lang}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigateTo(data!.sectionId, n.id)}
                  />
                )}
                {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
                  <p className="referenced-missing">
                    {m.ui_referenced_menu_missing({}, { locale: lang })}{' '}
                    <code>{selectedSteam.menuRefs.join(', ')}</code>
                  </p>
                )}
              </>
            )
          )}
        </SideSheet>
      )}
      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent
          className="guide-dialog"
          closeLabel={m.ui_guide_overlay_close({}, { locale: lang })}
        >
          <DialogHeader>
            <DialogTitle id="guide-overlay-title">
              {m.ui_manual_title({}, { locale: lang })}
            </DialogTitle>
          </DialogHeader>
          <div className="guide-dialog-body">
            <section className="guide-section">
              <h3>{m.ui_guide_nodes_title({}, { locale: lang })}</h3>
              <div className="guide-node-grid">
                <div className="guide-node-item">
                  <span className="guide-swatch swatch-date">
                    {m.ui_kinds_date({}, { locale: lang })}
                  </span>
                  <span>{m.ui_guide_node_date({}, { locale: lang })}</span>
                </div>
                <div className="guide-node-item">
                  <span className="guide-swatch swatch-selection">
                    {m.ui_kinds_selection({}, { locale: lang })}
                  </span>
                  <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
                </div>
                <div className="guide-node-item">
                  <span className="guide-swatch swatch-option">
                    {m.ui_kinds_option({}, { locale: lang })}
                  </span>
                  <span>{m.ui_guide_node_option({}, { locale: lang })}</span>
                </div>
                <div className="guide-node-item">
                  <span className="guide-swatch swatch-condition">
                    {m.ui_kinds_condition({}, { locale: lang })}
                  </span>
                  <span>{m.ui_guide_node_condition({}, { locale: lang })}</span>
                </div>
                <div className="guide-node-item">
                  <span className="guide-swatch swatch-quit">
                    {m.ui_kinds_quit({}, { locale: lang })}
                  </span>
                  <span>{m.ui_guide_node_quit({}, { locale: lang })}</span>
                </div>
              </div>
            </section>

            <section className="guide-section">
              <h3>{m.ui_guide_badges_title({}, { locale: lang })}</h3>
              <div className="legend-key" aria-label={m.ui_legend_key_label({}, { locale: lang })}>
                <span className="inline-flex items-center gap-1.5">
                  <Badge variant="enter">
                    <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                    {m.ui_badge_enter({}, { locale: lang })}
                  </Badge>
                  {m.ui_badge_enter_desc({}, { locale: lang })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Badge variant="exit">
                    <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                    {m.ui_badge_exit({}, { locale: lang })}
                  </Badge>
                  {m.ui_badge_exit_desc({}, { locale: lang })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Badge variant="untrigger">
                    <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                    {m.ui_badge_untrigger({}, { locale: lang })}
                  </Badge>
                  {m.ui_badge_untrigger_desc({}, { locale: lang })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Badge variant="note">
                    <MessageSquareText size={10} strokeWidth={2.2} aria-hidden="true" />
                    {m.ui_note_short({}, { locale: lang })}
                  </Badge>
                  {m.ui_guide_note_desc({}, { locale: lang })}
                </span>
                <span className="legend-arrows">{m.ui_arrows_desc({}, { locale: lang })}</span>
              </div>
            </section>

            <section className="guide-section">
              <h3>{m.ui_guide_events_title({}, { locale: lang })}</h3>
              <div
                className="event-legend"
                aria-label={m.ui_event_legend_label({}, { locale: lang })}
              >
                {marks.map((mark) => (
                  <div key={mark}>
                    <EventIcon mark={mark} active={true} size={20} />
                    <EventIcon mark={mark} active={false} size={20} />
                    <span>{lookup('event.' + mark + '.legendLabel', mark)}</span>
                  </div>
                ))}
              </div>
            </section>

            <details className="guide-example" open>
              <summary>{m.ui_guide_example_toggle({}, { locale: lang })}</summary>
              <div className="guide-anatomy">
                <div className="anatomy-row anatomy-row-first">
                  <div className="anatomy-card-part anatomy-part-head">
                    <span className="anatomy-title-line">
                      <GitBranch
                        className="node-kind-ico"
                        size={13}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <strong>{m.ui_anatomy_sample_branch({}, { locale: lang })}</strong>
                      <span className="node-visited-mark" aria-hidden="true">
                        <Check size={13} strokeWidth={2.5} />
                      </span>
                    </span>
                  </div>
                  <div className="anatomy-callout">
                    <span className="anatomy-leader" aria-hidden="true" />
                    <span>{m.ui_guide_node_selection({}, { locale: lang })}</span>
                  </div>
                </div>
                <div className="anatomy-row">
                  <div className="anatomy-card-part anatomy-part-badges">
                    <span className="anatomy-badges">
                      <Badge variant="enter">
                        <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                        <span>{m.ui_anatomy_sample_badge({}, { locale: lang })}</span>
                      </Badge>
                      <Badge variant="exit">
                        <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                        <span>{m.ui_badge_exit({}, { locale: lang })}</span>
                      </Badge>
                    </span>
                  </div>
                  <div className="anatomy-callout">
                    <span className="anatomy-leader" aria-hidden="true" />
                    <span>{m.ui_anatomy_call_badge({}, { locale: lang })}</span>
                  </div>
                </div>
                <div className="anatomy-row anatomy-row-last">
                  <div className="anatomy-card-part anatomy-part-actions">
                    <span className="anatomy-action-pills">
                      <span className="pill-note">
                        <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
                        <span>{m.ui_note_short({}, { locale: lang })} 8</span>
                      </span>
                      <span className="pill-jump">
                        <span>{m.ui_anatomy_sample_opt2({}, { locale: lang })}</span>
                        <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
                      </span>
                    </span>
                  </div>
                  <div className="anatomy-callout">
                    <span className="anatomy-leader" aria-hidden="true" />
                    <span>{m.ui_guide_note_desc({}, { locale: lang })}</span>
                  </div>
                </div>
              </div>
            </details>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
