import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Manifest, Section, GraphNode } from './types'
import { Chart } from './chart'
import manifestData from '../../data/manifest.json'
import './style.css'
import {
  LANGS,
  LANG_LABEL,
  coreValue,
  initialLang,
  loadCore,
  loadUi,
  m,
  routeLabel,
  type Lang,
} from './i18n'
import {
  loadManual,
  loadNodeIndex,
  loadSection,
  loadSteamPage,
  type ManualData,
  type SteamMenu,
  type SteamOutcome,
  type SteamPage,
} from './data'
import { loadDocs, resultLimit, searchDocs, type SearchDoc } from './search'

const manifest: Manifest = manifestData as Manifest
const sectionMeta = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map((s) => [s.sectionId, { titleId: s.titleId, routeId: r.id }] as const),
  ),
)
type Comment = NonNullable<GraphNode['comment']>
type Legacy = { labelId: string; candidates: string[] }

const assets = manifestData.assets
const marks = assets.eventMarks
const icons = import.meta.glob('./assets/guidebook/Ori/Comment/Comment_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const routeIcons = import.meta.glob('./assets/guidebook/Ori/Title/Title_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const miscLogos = import.meta.glob('./assets/guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const creditLogos = assets.creditLogos.map(logo => ({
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
function routeIcon(id: string) {
  return routeIcons['./assets/guidebook/Ori/' + (assets.routeIcons as Record<string, string>)[id]]
}
function eventIcon(mark: string, active: boolean) {
  return icons[
    './assets/guidebook/Ori/Comment/Comment_Mark_' + mark + '[' + (active ? 'A' : 'B') + '].png'
  ]
}
function redirectLocation(section: string, node: string) {
  let nextSection = section
  let nextNode = node
  const redirects = manifest.legacyRedirects
  const nodeTarget = nextNode ? redirects?.nodes?.[nextNode] : undefined
  if (nodeTarget) {
    nextSection = nodeTarget.sectionId
    nextNode = nodeTarget.nodeId || ''
  }
  const sectionTarget = redirects?.sections?.[nextSection]
  if (sectionTarget) {
    if (!nextNode && sectionTarget.nodeId) nextNode = sectionTarget.nodeId
    nextSection = sectionTarget.sectionId
  }
  return { section: nextSection, node: nextNode }
}
function locationState() {
  const fragment = location.hash.slice(1)
  const hash = new URLSearchParams(fragment)
  const query = new URLSearchParams(location.search)
  const anchor = hash.get('anchor') || query.get('anchor') || fragment
  const target = manifest.anchorIndex[anchor]
  if (target) return { section: target.sectionId, node: target.nodeId }
  const node = hash.get('node') || query.get('node') ||
    (manifest.legacyRedirects?.nodes?.[fragment] ? fragment : '')
  return redirectLocation(hash.get('section') || query.get('section') || 'public/1', node)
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
function migrateProgress(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const redirects = manifest.legacyRedirects
  const out: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const target = redirects?.nodes?.[value]
    out.push(target?.nodeId || manifest.legacyRedirects.progress[value] || value)
  }
  return [...new Set(out)]
}
function useProgress() {
  const [value, setValue] = useState<string[]>(() => {
    try {
      return migrateProgress(JSON.parse(localStorage.getItem('clannad:progress') || '[]'))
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
            <img alt="" aria-hidden="true" src={eventIcon(mark, flags[i])} />
            <span aria-hidden="true">{label}</span>
          </span>
        )
      })}
      {note && <p>{note}</p>}
    </div>
  )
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
            {comment.selectTokens.map((token, i) => (
              <span key={i} className={token.color}>
                {token.text}
              </span>
            ))}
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
        <p className="menu-note">
          {menu.note
            ? menu.note
            : currentMenu
              ? m.ui_game_menu_order({}, { locale: lang })
              : kindOfMenu === 'referenced'
                ? m.ui_referenced_menu_hint({}, { locale: lang })
                : m.ui_historical_menu_hint({}, { locale: lang })}
        </p>
        {menu.scene && (
          <small className="menu-meta">
            {m.ui_menu_scene(
              { scene: menu.scene, line: menu.menuLine ?? 0 },
              { locale: lang },
            )}
          </small>
        )}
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
                    {!choice.nodeId &&
                      kind !== 'retry' &&
                      kind !== 'conditional-retry' &&
                      kind !== 'exit' && (
                        <span className="menu-no-target">{m.ui_menu_no_target({}, { locale: lang })}</span>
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
                        <li key={choice.serial ?? choice.index}>
                          {choice.text}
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
      <section
        className="game-menu referenced"
        aria-label={m.ui_referenced_menu_title({}, { locale: lang })}
      >
        <h3>
          {m.ui_referenced_menu_title({}, { locale: lang })}{' '}
          <small>{m.ui_referenced_menu_source({}, { locale: lang })}</small>
        </h3>
        <p className="menu-reference-hint">{m.ui_referenced_menu_hint({}, { locale: lang })}</p>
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
          <h3>
            {m.ui_game_menu_title({}, { locale: lang })}{' '}
            <small>{m.ui_game_menu_source({}, { locale: lang })}</small>
            <span className="menu-tag current">{m.ui_current_menu_tag({}, { locale: lang })}</span>
          </h3>
          {current.map((menu) => renderMenu(menu, 'current'))}
        </section>
      )}
      {historical.length > 0 && (
        <details className="game-menu historical">
          <summary>
            {m.ui_historical_menu_title({}, { locale: lang })}{' '}
            <small>{m.ui_historical_menu_hint({}, { locale: lang })}</small>
          </summary>
          {historical.map((menu) => renderMenu(menu, 'historical'))}
        </details>
      )}
    </>
  )
}
function Guide({ initialLang: startLang }: { initialLang: Lang }) {
  const [lang, setLang] = useState<Lang>(startLang)
  const requestedLang = useRef<Lang>(startLang)
  const [loc, setLoc] = useState(locationState),
    [data, setData] = useState<Section>(),
    [error, setError] = useState('')
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false)
  const [back, setBack] = useState<string[]>([])
  const [legacy, setLegacy] = useState<Legacy>()
  const [manual, setManual] = useState<ManualData>()
  const [manualError, setManualError] = useState('')
  const [pageError, setPageError] = useState('')
  const [selectedPage, setSelectedPage] = useState<SteamPage>()
  const [nodeIndex, setNodeIndex] = useState<Map<string, { sectionId: string; text: string }>>(
    new Map(),
  )
  const [nodeIndexError, setNodeIndexError] = useState('')
  const [searchCache, setSearchCache] = useState<Partial<Record<Lang, SearchDoc[]>>>({})
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const { value, toggle } = useProgress()

  const lookup = useCallback(
    (id: string | undefined, fallback = '') => coreValue(lang, id || '', fallback),
    [lang],
  )
  const localizedText = useCallback((node: GraphNode) => node.text, [])

  function changeLang(next: Lang) {
    requestedLang.current = next
    if (next === lang) return
    Promise.all([loadCore(next), loadUi(next)])
      .then(() => {
        // Rapid selections may resolve out of order; only the latest wins.
        if (requestedLang.current === next) setLang(next)
      })
      .catch((cause) => {
        if (requestedLang.current === next) {
          requestedLang.current = lang
          console.error(cause)
        }
      })
  }

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = 'CLANNAD ' + m.ui_brand_subtitle({}, { locale: lang })
    try {
      localStorage.setItem('clannad:lang', lang)
    } catch {}
  }, [lang])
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
    if (entry.candidates.length > 1)
      setLegacy({ labelId: entry.labelId || 'legacy.' + day + '.label', candidates: entry.candidates })
  }, [lookup])
  useEffect(() => {
    const update = () => {
      const next = locationState()
      const raw = new URLSearchParams(location.hash.slice(1))
      if (
        raw.get('section') !== next.section ||
        (raw.get('node') || '') !== next.node
      ) {
        canonical(next.section, next.node)
        return
      }
      setLoc(next)
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    const raw = new URLSearchParams(location.hash.slice(1))
    const next = locationState()
    if (raw.get('section') !== next.section || (raw.get('node') || '') !== next.node)
      canonical(next.section, next.node)
  }, [])
  useEffect(() => {
    let live = true
    setData(undefined)
    setError('')
    if (loc.section === 'manual') return
    const load = loadSection(loc.section, lang)
    if (!load) {
      setError('notfound')
      return
    }
    load
      .then((s) => {
        if (live) {
          if (s) setData(s)
          else setError('notfound')
        }
      })
      .catch((e) => {
        console.error(e)
        if (live) setError('load')
      })
    return () => {
      live = false
    }
  }, [loc.section, lang])
  const n = data?.nodes.find((node) => node.id === loc.node)
  const selectedPageNumber = n?.page
  useEffect(() => {
    setSelectedPage(undefined)
    setPageError('')
    if (selectedPageNumber === undefined) return
    let live = true
    loadSteamPage(selectedPageNumber, lang)
      .then((page) => {
        if (live) setSelectedPage(page)
      })
      .catch((cause) => {
        console.error(cause)
        if (live) setPageError('load')
      })
    return () => {
      live = false
    }
  }, [selectedPageNumber, lang, loc.node])
  useEffect(() => {
    if (!loc.node) return
    let live = true
    setNodeIndexError('')
    loadNodeIndex(lang)
      .then((index) => {
        if (live) setNodeIndex(index)
      })
      .catch((cause) => {
        console.error(cause)
        if (live) setNodeIndexError('load')
      })
    return () => {
      live = false
    }
  }, [lang, loc.node])
  useEffect(() => {
    if (loc.section !== 'manual') return
    let live = true
    setManual(undefined)
    setManualError('')
    loadManual(lang)
      .then((value) => {
        if (live) setManual(value)
      })
      .catch((cause) => {
        console.error(cause)
        if (live) setManualError('load')
      })
    return () => {
      live = false
    }
  }, [loc.section, loc.node, lang])
  const c = n?.comment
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
  }, [loc.section, loc.node, manual])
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
  const docs = searchCache[lang]
  const matched = docs ? searchDocs(docs, search) : []
  const results = matched.slice(0, resultLimit)
  const creditLines = manual?.credits ? manual.credits.text.split('\n').filter((line) => line.trim()) : []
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
        <button className="menu" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          {m.ui_menu({}, { locale: lang })}
        </button>
        <a href="/" className="brand">
          CLANNAD <span>{m.ui_brand_subtitle({}, { locale: lang })}</span>
        </a>
        <div className="search" role="search">
          <input
            aria-label={m.ui_search_label({}, { locale: lang })}
            placeholder={m.ui_search_placeholder({}, { locale: lang })}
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
              {docs && matched.length === 0 && <p className="empty">{m.ui_no_results({}, { locale: lang })}</p>}
              {results.map((r) => (
                <button key={r.sectionId + '/' + r.nodeId} onClick={() => navigate(r.sectionId, r.nodeId)}>
                  <span className="result-text">{r.text}</span>
                  <small>{r.sectionTitle || m.ui_manual_in_results({}, { locale: lang })}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="lang">
          <span className="sr-only">{m.ui_language({}, { locale: lang })}</span>
          <select
            aria-label={m.ui_language({}, { locale: lang })}
            value={lang}
            onChange={(e) => changeLang(e.target.value as Lang)}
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
          {m.ui_progress({}, { locale: lang })}
        </button>
      </header>
      <aside className={'nav ' + (menu ? 'open' : '')} aria-label={m.ui_routes({}, { locale: lang })}>
        <h2>{m.ui_routes({}, { locale: lang })}</h2>
        <button className="manual-link" onClick={showContents}>
          {m.ui_manual_link({}, { locale: lang })}
        </button>
        {manifest.routes.map((r) => (
          <details key={r.id} open={r.id === (data?.route || 'public') || undefined}>
            <summary>
              <img src={routeIcon(r.id)} alt="" width="23" height="23" />{' '}
              {lookup(r.labelId, r.label)}
            </summary>
            {r.sections.map((s) => (
              <button
                key={s.sectionId}
                aria-current={s.sectionId === loc.section ? 'page' : undefined}
                onClick={() => navigate(s.sectionId)}
              >
                {lookup(s.titleId, s.title || s.sectionId)}
              </button>
            ))}
          </details>
        ))}
      </aside>
      <main className="book" id="main">
        {loc.section === 'manual' ? (
          <article className="manual">
            <h1 id="entry-manual">{m.ui_manual_title({}, { locale: lang })}</h1>
            {manualError && (
              <p className="load-error" role="alert">
                {m.ui_load_failed({}, { locale: lang })}
              </p>
            )}
            {manual?.header && (
              <p>
                {manual.header.date} · <span lang="en">{manual.header.dateE}</span>
              </p>
            )}
            {(manual?.legendText ?? []).map((node) => (
              <p key={node.id} id={'entry-' + node.id}>
                <span>{node.text}</span>
              </p>
            ))}
            <div className="legend-key" aria-label={m.ui_legend_key_label({}, { locale: lang })}>
              <span>
                <b className="badge enter">{m.ui_badge_enter({}, { locale: lang })}</b> {m.ui_badge_enter_desc({}, { locale: lang })}
              </span>
              <span>
                <b className="badge exit">{m.ui_badge_exit({}, { locale: lang })}</b> {m.ui_badge_exit_desc({}, { locale: lang })}
              </span>
              <span>
                <b className="badge untrigger">{m.ui_badge_untrigger({}, { locale: lang })}</b> {m.ui_badge_untrigger_desc({}, { locale: lang })}
              </span>
              <span>{m.ui_arrows_desc({}, { locale: lang })}</span>
              <span>{m.ui_board_desc({}, { locale: lang })}</span>
            </div>
            <div className="event-legend" aria-label={m.ui_event_legend_label({}, { locale: lang })}>
              {marks.map((mark) => (
                <div key={mark}>
                  <img src={eventIcon(mark, true)} alt="" />
                  <img src={eventIcon(mark, false)} alt="" />
                  <span>{lookup('event.' + mark + '.legendLabel', mark)}</span>
                </div>
              ))}
            </div>
            <p className="editorial-notice">{m.ui_editorial_notice({}, { locale: lang })}</p>
            {(manual?.legendComments ?? []).map((node) => (
              <section className="legend-comment" id={'entry-' + node.id} key={node.id}>
                <h3>
                  {m.ui_legend_example({}, { locale: lang })} {node.comment.number}
                  {node.comment.title ? ' · ' + node.comment.title : ''}
                </h3>
                <CommentBody comment={node.comment} lang={lang} />
              </section>
            ))}
            <h2>{m.ui_original_contents({}, { locale: lang })}</h2>
            {(manual?.contents ?? [])
              .filter((node) => node.jumps.length)
              .map((node) => {
                const j = node.jumps[0]
                const anchor = j.toAnchor ? String(j.toAnchor) : ''
                const target = manifest.anchorIndex[anchor]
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
                    <span>{node.label}</span>
                    {lang !== 'en' && node.labelE && <small lang="en">{node.labelE}</small>}
                    {node.pageNumber && (
                      <b>
                        {node.pageNumber}
                        {m.ui_page_suffix({}, { locale: lang })}
                      </b>
                    )}
                  </button>
                )
              })}
            <h2>{m.ui_credits({}, { locale: lang })}</h2>
            {manual?.credits && (
              <div className="credits" id={'entry-' + manual.credits.id}>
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
        ) : error ? (
          <p role="alert">
            {error === 'notfound'
              ? m.ui_not_found({}, { locale: lang })
              : error === 'load'
                ? m.ui_load_failed({}, { locale: lang })
                : error}{' '}
            <a href="/">
              {m.ui_back_to_prologue({}, { locale: lang })}
            </a>
          </p>
        ) : !data ? (
          <p role="status">{m.ui_loading_section({}, { locale: lang })}</p>
        ) : (
          <>
            <div className="chapter">
              <div className="chapter-title">
                <small>
                  {branch ? routeLabel(lang, branch.id) : ''}　 /　P{data.sourcePages.join(' · ')}
                </small>
                <h1>{data.title}</h1>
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
                    {m.ui_back({}, { locale: lang })}
                  </button>
                )}
                <label>
                  {m.ui_route_highlight({}, { locale: lang })}{' '}
                  <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">{m.ui_all({}, { locale: lang })}</option>
                    {routeFilterOptions.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {data.subgraphs.length > 0 && (
                  <select
                    aria-label={m.ui_jump_block_aria({}, { locale: lang })}
                    value=""
                    onChange={(e) => navigate(loc.section, e.target.value)}
                  >
                    <option value="">{m.ui_jump_block({}, { locale: lang })}</option>
                    {data.subgraphs.map((b) => (
                      <option
                        key={b.boardId}
                        value={manifest.anchorIndex[b.anchor || '']?.nodeId || b.members[0]}
                      >
                        {b.label || b.boardId}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {legacy && (
              <div className="legacy" role="note">
                <span>{m.ui_legacy_opened({ label: lookup(legacy.labelId) }, { locale: lang })}</span>
                {legacy.candidates.map((id) => (
                  <button
                    key={id}
                    aria-current={id === loc.section ? 'page' : undefined}
                    onClick={() => navigate(id)}
                  >
                    {routeLabel(lang, sectionMeta.get(id)?.routeId || '')} ·{' '}
                    {lookup(sectionMeta.get(id)?.titleId, sectionMeta.get(id)?.titleId || id)}
                  </button>
                ))}
                <button aria-label={m.ui_close_legacy({}, { locale: lang })} onClick={() => setLegacy(undefined)}>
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
            />
          </>
        )}
      </main>
      {(progress || n) && (
        <aside
          className="drawer"
          role="dialog"
          aria-modal="false"
          aria-label={progress ? m.ui_progress_label({}, { locale: lang }) : m.ui_drawer_label({}, { locale: lang })}
        >
          <button className="close" aria-label={m.ui_close({}, { locale: lang })} onClick={close}>
            ×
          </button>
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
              {[
                [
                  m.ui_light_orbs({}, { locale: lang }),
                  Array.from({ length: 13 }, (_, i) => ({
                    key: '光玉 ' + (i + 1),
                    label: m.ui_light_orbs({}, { locale: lang }) + ' ' + (i + 1),
                  })),
                ],
                [
                  m.ui_special_events({}, { locale: lang }),
                  marks.map((mark) => ({ key: mark, label: lookup('event.' + mark + '.label', mark) })),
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
                {selectedSteam && (
                  <p className="node-source">
                    {selectedSteam.status === 'confirmed' || selectedSteam.status === 'ambiguous'
                      ? m.ui_official_choice({}, { locale: lang })
                      : m.ui_author_note({}, { locale: lang })}
                  </p>
                )}
                {parentRetry && (
                  <button
                    className="retry-parent"
                    onClick={() => navigate(loc.section, parentRetry.menu.parentId)}
                  >
                    {parentRetry.kind === 'conditional-retry'
                      ? m.ui_conditional_retry({}, { locale: lang })
                      : m.ui_retry_menu({}, { locale: lang })}
                  </button>
                )}
                {scriptNoteText && (
                  <section className="script-note">
                    <h3>
                      {m.ui_script_note_title({}, { locale: lang })} <small>{m.ui_script_note_source({}, { locale: lang })}</small>
                    </h3>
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
                  <button onClick={() => navigate(loc.section, n.attachedTo!)}>
                    {m.ui_locate_attached({}, { locale: lang })}
                  </button>
                )}
                {nodeIndexError && (
                  <p className="load-error" role="alert">
                    {m.ui_load_failed({}, { locale: lang })}
                  </p>
                )}
                {pageError && (
                  <p className="load-error" role="alert">
                    {m.ui_load_failed({}, { locale: lang })}
                  </p>
                )}
                {n.jumps.map((j, i) => (
                  <button
                    className="jump"
                    key={i}
                    onClick={() => navigate(j.target.sectionId, j.target.nodeId)}
                  >
                    {m.ui_go_to(
                      {
                        text: nodeIndex.get(j.target.nodeId)?.text || '',
                        page: j.target.page,
                      },
                      { locale: lang },
                    )}
                  </button>
                ))}
                {selectedMenus.length > 0 && (
                  <GameMenu
                    menus={selectedMenus}
                    lang={lang}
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
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigate(loc.section, n.id)}
                  />
                )}
                {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
                  <p className="referenced-missing">
                    {m.ui_referenced_menu_missing({}, { locale: lang })} <code>{selectedSteam.menuRefs.join(', ')}</code>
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
// The active UI catalog and domain core are fetched before the first render.
// Switching languages loads the next pair before swapping the explicit `lang`
// state, so `m` never has to fall back to another locale's strings.
async function start() {
  const root = createRoot(document.getElementById('root')!)
  const lang = initialLang()
  try {
    await Promise.all([loadCore(lang), loadUi(lang)])
    root.render(<Guide initialLang={lang} />)
  } catch (cause) {
    console.error(cause)
    let notice = 'ui_interface_load_error'
    try {
      const catalog = await loadUi(lang).catch(() => loadUi('zh-CN'))
      notice = catalog.ui_interface_load_error({})
    } catch {}
    root.render(<p role="alert">{notice}</p>)
  }
}
void start()
