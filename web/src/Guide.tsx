import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { atom, useAtom } from 'jotai'
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Circle,
  ListChecks,
  Menu,
  Minus,
  Plus,
  Route,
  Search,
  X,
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
import { NativeSelect } from '@/components/ui/native-select'
import { SideSheet } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { BrandWordmark } from './brand'
import type { Section, GraphNode } from './types'
import { showAdditionalSkipBadge } from './types'
import { ChapterReading } from './chapter-reading'
import type { ChapterContent } from './chapter-types'
import { Chart } from './chart'
import { CommentBody, OptionEventSection } from './comment-body'
import { GameMenu, outcomeKind } from './game-menu'
import { GuideDialog } from './guide-dialog'
import { RouteIcon } from './icons'
import { buildOptionAttribution } from './option-events'
import './style.css'
import { LANG_KEY, coreValue, kindLabel, m, routeLabel, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import type { SteamMenus } from './data'
import { loadSearch, resultLimit } from './search'
import { manifest, sectionLink } from './manifest'
import { ProgressPanel, type LoadedSaveReport } from './progress-panel'
import { activeOfflineWorker } from './offline-client'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  isSaveFileName,
  parseSaveBuffer,
  setOrbCount,
} from './save'
import { metNodeIds, visitedCount } from './progress'
import {
  plannerHistoryAtom, plannerModuleAtom, plannerOverlayAtom, plannerTargetAtom,
  progressAtom, ZOOM_MAX, ZOOM_MIN, zoomAtom,
} from './state'

type NodeIndex = Record<string, { sectionId: string; text: string }>

const sectionLookup = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map(
      (s) =>
        [
          s.sectionId,
          { routeId: r.id, routeCount: r.sections.length },
        ] as const,
    ),
  ),
)
function jumpTargetTitle(sectionId: string, lang: Lang) {
  const info = sectionLookup.get(sectionId)
  if (!info) return sectionId
  if (info.routeCount === 1) return routeLabel(lang, info.routeId)
  return coreValue(lang, 'section.' + sectionId + '.title', sectionId)
}
const assets = manifest.assets!
const marks = assets.eventMarks ?? []

const mastNavLink =
  'inline-flex items-center rounded-lg px-2 py-1 text-[0.8rem] font-medium text-[var(--ink-secondary)] no-underline transition-colors hover:bg-[var(--accent-sky-soft)] hover:text-[var(--accent-sky-deep)]'

// The two guide routes mount different components. Keep a single sequence across both.
const focusRequestAtom = atom<{ id: string; seq: number; mode: 'select' | 'jump' }>({
  id: '', seq: 0, mode: 'jump',
})

type Panel = 'menu' | 'progress' | 'planner' | 'help' | 'reading' | null

function highlight(text: string, query: string) {
  const terms = query.trim().split(/\s+/).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.split(new RegExp('(' + terms.join('|') + ')', 'gi')).map((part, i) =>
    i % 2 ? <mark className="bg-amber-100 text-inherit" key={i}>{part}</mark> : part)
}

export function Guide({
  chapter,
  lang,
  section: data,
  node: focus,
  steamMenus,
  nodeIndex: nodeIndexData,
}: {
  lang: Lang
  chapter: ChapterContent
  section: Section
  node: string
  steamMenus?: SteamMenus | null
  nodeIndex?: NodeIndex | null
}) {
  const navigate = useNavigate()
  const router = useRouter()
  const hydrated = useHydrated()
  const canGoBack = useCanGoBack()
  const canBack = hydrated && canGoBack
  const [zoom, setZoomAtom] = useAtom(zoomAtom)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const menu = panel === 'menu'
  const progress = panel === 'progress'
  const guideOpen = panel === 'help'
  const plannerOpen = panel === 'planner'
  const reading = useRef<HTMLDetailsElement>(null)
  const [request, setRequest] = useAtom(focusRequestAtom)
  // Keep the previous card stable until the router commits the requested node.
  const [arrival, setArrival] = useState(request)
  if (request.id === focus && arrival !== request) setArrival(request)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({
    [data.route]: true,
  }))
  const sectionId = data.sectionId
  useEffect(() => {
    let current = true
    const key = LANG_KEY[lang]
    void activeOfflineWorker().then(worker => {
      if (!current || !worker) return
      // The first page may have loaded these files before the worker took control.
      const resources = performance.getEntriesByType('resource').map(entry => entry.name)
      worker.postMessage({ type: 'visit', lang: key, path: '/' + key + '/guide/' + sectionId, resources })
    }).catch(() => {})
    return () => { current = false }
  }, [lang, sectionId])
  const activeRouteId = data.route
  useEffect(() => {
    setOpenGroups((prev) => (prev[activeRouteId] ? prev : { ...prev, [activeRouteId]: true }))
  }, [activeRouteId])
  const [searchCache, setSearchCache] = useState<Partial<Record<Lang, Awaited<ReturnType<typeof loadSearch>>>>>({})
  const [failedSearchLang, setFailedSearchLang] = useState<Lang>()
  const [activeResult, setActiveResult] = useState(-1)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchList = useId()
  const hasQuery = !!search.trim()
  const searcher = searchCache[lang]
  const [saveReport, setSaveReport] = useState<LoadedSaveReport | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const [value, setValue] = useAtom(progressAtom)
  const [plannerError, setPlannerError] = useState(false)
  const [planner, setPlanner] = useAtom(plannerModuleAtom)
  const [target, setTarget] = useAtom(plannerTargetAtom)
  const [history, setHistory] = useAtom(plannerHistoryAtom)
  const [overlay, setOverlay] = useAtom(plannerOverlayAtom)
  const plan = useMemo(() => target ? planner?.pathPlanner.plan(target, value, history) : undefined,
    [planner, target, value, history])

  function openPlanner() {
    switchPanel(plannerOpen ? null : 'planner')
    if (!planner && !plannerOpen) {
      setPlannerError(false)
      void import('./planner-panel').then(setPlanner, () => setPlannerError(true))
    }
  }

  function toggle(key: string) {
    setValue((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  }

  function replace(update: (old: string[]) => string[]) {
    setValue(update)
  }

  const setZoom = useCallback(
    (next: number) => {
      const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next * 100) / 100))
      setZoomAtom(clamped)
    },
    [setZoomAtom],
  )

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

  const currentSection = data.sectionId
  const nodeIndex = useMemo(() => new Map(Object.entries(nodeIndexData ?? {})), [nodeIndexData])
  const lookup = useCallback(
    (id: string | undefined, fallback = '') => coreValue(lang, id || '', fallback),
    [lang],
  )
  const localizedText = useCallback((node: GraphNode) => node.text, [])
  const jumpLabel = useCallback(
    (j: GraphNode['jumps'][number]) =>
      (j.kind === 'retry' && data.nodes.find((node) => node.id === j.target.nodeId)?.text) ||
      jumpTargetTitle(j.target.sectionId, lang),
    [data, lang],
  )

  const clearSearch = useCallback(() => {
    setSearch('')
    setActiveResult(-1)
    setFailedSearchLang(undefined)
  }, [])

  const switchPanel = useCallback((next: Panel) => {
    clearSearch()
    if (next !== 'reading' && reading.current) reading.current.open = false
    setPanel(next)
  }, [clearSearch])

  function jumpToNode(section: string, id: string, mode: 'jump' | 'select' = 'jump') {
    switchPanel(null)
    if (section === 'guide') {
      setPanel('help')
      return
    }
    setRequest(old => ({ id, seq: old.seq + 1, mode }))
    if (section === currentSection && id === focus) return
    void navigate({ ...sectionLink(section, lang), search: { node: id }, resetScroll: false })
  }

  function navigateNode(nodeId: string) {
    const target = nodeIndex.get(nodeId)
    if (target) jumpToNode(target.sectionId, nodeId)
  }
  const n = data.nodes.find((node) => node.id === focus)
  const close = useCallback(() => {
    if (panel) switchPanel(null)
    else if (focus) void navigate({ ...sectionLink(currentSection, lang), search: {}, resetScroll: false })
  }, [panel, switchPanel, focus, currentSection, lang, navigate])

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k' && !guideOpen) {
        e.preventDefault()
        searchInput.current?.focus()
        searchInput.current?.select()
      }
      if (e.key === 'Escape' && !guideOpen) {
        if (hasQuery) clearSearch()
        else if (panel || n) close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [clearSearch, close, guideOpen, panel, n, hasQuery])

  useEffect(() => {
    if (!hasQuery || searcher) return
    let live = true
    loadSearch(lang)
      .then((next) => {
        if (live) setSearchCache((old) => ({ ...old, [lang]: next }))
      })
      .catch(() => {
        if (live) setFailedSearchLang(lang)
      })
    return () => {
      live = false
    }
  }, [hasQuery, lang, searcher])

  const c = n?.comment
  const parentCondition = useMemo(() => {
    if (!n) return undefined
    const parents = data.edges.filter((edge) => edge.to === n.id).map((edge) => edge.from)
    if (parents.length !== 1) return undefined
    const parent = data.nodes.find((node) => node.id === parents[0])
    return parent?.kind === 'condition' ? parent : undefined
  }, [n, data])
  const choiceRef = n?.choiceRef
  const activeConditionRef = n?.conditionRef ?? parentCondition?.conditionRef
  const conditionRefLabel = useCallback(
    (ref: { sectionId: string; nodeId: string }) => {
      const prefix = m.ui_condition_source_short({}, { locale: lang })
      if (ref.sectionId === data.sectionId) return prefix
      return prefix + ' · ' + jumpTargetTitle(ref.sectionId, lang)
    },
    [data, lang],
  )
  const optionAttribution = useMemo(() => buildOptionAttribution(data), [data])
  const attributedOptionGroups = n
    ? (optionAttribution.attributedGroupsByNode.get(n.id) ?? [])
    : []
  const pathOptionGroups = n ? (optionAttribution.pathGroupsByParent.get(n.id) ?? []) : []
  const met = useMemo(() => metNodeIds(data.nodes, value), [data, value])
  const orbCount = countOrbs(value)
  const branch = manifest.routes.find((r) => r.id === data.route)
  const eyebrow = data.route === 'after-story'
    ? m.ui_epilogue({}, { locale: lang })
    : routeLabel(lang, data.route)
  const routeFilterOptions = useMemo(() => {
    const options = new Map<string, string>()
    for (const node of data.nodes) {
      for (const badge of node.routeBadges ?? []) {
        if (badge.key && !options.has(badge.key)) options.set(badge.key, badge.label)
      }
    }
    return [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], lang))
  }, [data, lang])
  useEffect(() => {
    if (!filter) return
    if (!data.nodes.some((node) => (node.routeBadges ?? []).some((badge) => badge.key === filter)))
      setFilter('')
  }, [data, filter])

  const selectedSteam = n ? steamMenus?.nodes[n.id] : undefined
  const scriptNoteText = selectedSteam?.scriptNote || ''
  const referencedMenus = useMemo(() => {
    const refs = selectedSteam?.menuRefs
    if (!steamMenus || !refs?.length) return []
    const wanted = new Set(refs)
    return steamMenus.menus.filter(
      (menu) => menu.role === 'live-choice' && wanted.has(menu.scriptMenuId),
    )
  }, [steamMenus, selectedSteam])
  const selectedMenus = useMemo(
    () => (n ? (steamMenus?.menus ?? []).filter((menu) => menu.parentId === n.id) : []),
    [n, steamMenus],
  )
  const contextMenus = useMemo(() => {
    if (!n || !steamMenus) return []
    const containing = steamMenus.menus.filter((menu) =>
      menu.choices.some((choice) => choice.nodeId === n.id),
    )
    return [...selectedMenus, ...containing.filter((menu) => !selectedMenus.includes(menu))]
  }, [n, steamMenus, selectedMenus])
  const parentRetry = useMemo(() => {
    if (!n) return undefined
    for (const menu of contextMenus) {
      const choice = menu.choices.find((item) => item.nodeId === n.id)
      const kind = choice ? outcomeKind(choice) : ''
      if (kind === 'retry' || kind === 'conditional-retry') return { menu, kind }
    }
    return undefined
  }, [n, contextMenus])

  const matched = useMemo(() => searcher?.(search) ?? [], [search, searcher])
  const results = matched.slice(0, resultLimit)
  const selectedResult = results[activeResult]
  const searchError = !searcher && failedSearchLang === lang

  function searchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) {
      if (e.key === 'Escape') e.stopPropagation()
      return
    }
    if (e.key === 'Escape' && search) {
      e.preventDefault()
      e.stopPropagation()
      clearSearch()
      return
    }
    if (e.key === 'Enter') {
      const result = selectedResult ?? results[0]
      if (result) jumpToNode(result.sectionId, result.nodeId)
      return
    }
    if (!results.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    e.preventDefault()
    const next = e.key === 'ArrowDown'
      ? (activeResult + 1) % results.length
      : (activeResult <= 0 ? results.length - 1 : activeResult - 1)
    setActiveResult(next)
    document.getElementById(searchList + '-' + next)?.scrollIntoView({ block: 'nearest' })
  }

  const langParams = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }

  return (
    <div className="app grid h-dvh grid-cols-[272px_minmax(0,1fr)] grid-rows-[56px_minmax(0,1fr)] has-[.drawer]:min-[761px]:[&>.book]:mr-[min(372px,34vw)] guide-mobile:grid-cols-[minmax(0,1fr)] guide-mobile:grid-rows-[auto_minmax(0,1fr)]">
      <a
        className="skip-link fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)] no-underline shadow-md focus:translate-y-0"
        href="#main"
      >
        {m.ui_skip({}, locale)}
      </a>
      <header className="mast relative z-[4] has-[.results]:z-[15] col-span-full flex items-center gap-3 border-b border-[var(--border-soft)] bg-[var(--bg-mast)] px-4 pt-[2px] text-[var(--ink-primary)] shadow-[0_1px_8px_rgba(27,43,58,0.05)] backdrop-blur-md guide-mobile:flex-wrap guide-mobile:gap-x-1.5 guide-mobile:gap-y-2 guide-mobile:px-3 guide-mobile:pt-2.5 guide-mobile:pb-2.5 max-[380px]:gap-x-1 max-[380px]:px-2">
        <div
          className="spring-hairline pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          aria-hidden="true"
        />
        <Button
          variant="mast"
          size="sm"
          className="menu hidden guide-mobile:inline-flex guide-mobile:h-8 guide-mobile:px-2 guide-mobile:text-[0.76rem]"
          onClick={() => switchPanel(menu ? null : 'menu')}
          aria-expanded={menu}
          aria-label={m.ui_menu({}, locale)}
        >
          <Menu size={16} strokeWidth={2} aria-hidden="true" />
          <span className="max-[480px]:sr-only">{m.ui_menu({}, locale)}</span>
        </Button>
        <Link
          to="/$lang/"
          params={langParams}
          aria-label={m.ui_site_home({}, locale)}
          className="brand inline-flex shrink-0 items-center whitespace-nowrap text-[var(--ink-primary)] no-underline guide-mobile:mr-auto"
        >
          <BrandWordmark
            subtitle={m.ui_brand_subtitle({}, locale)}
            className="hidden min-[761px]:inline-flex"
          />
          <BrandWordmark compact className="inline-flex min-[761px]:hidden" />
        </Link>
        <nav
          aria-label={m.ui_site_nav({}, locale)}
          className="hidden items-center gap-0.5 border-l border-[var(--border-soft)] pl-3 lg:flex"
        >
          <Link to="/$lang/timeline" params={langParams} className={mastNavLink}>
            {m.ui_site_timeline({}, locale)}
          </Link>
          <Link to="/$lang/buy" params={langParams} className={mastNavLink}>
            {m.ui_site_buy({}, locale)}
          </Link>
          <Link to="/$lang/about" params={langParams} className={mastNavLink}>
            {m.ui_about_title({}, locale)}
          </Link>
        </nav>
        <div
          className="search relative ml-auto w-[min(300px,28vw)] max-[1023px]:w-[min(280px,34vw)] guide-mobile:order-10 guide-mobile:ml-0 guide-mobile:w-full guide-mobile:min-w-0 guide-mobile:flex-[1_1_100%]"
          role="search"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) clearSearch()
          }}
          onMouseDown={event => {
            if ((event.target as Element).closest('button')) event.preventDefault()
          }}
        >
          <Search
            className="search-ico pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--ink-muted)]"
            size={14}
            strokeWidth={2}
            aria-hidden="true"
          />
          <input
            className="h-8 w-full rounded-lg border border-[var(--border-soft)] bg-[#f4f8fc] py-1 pr-7 pl-8 text-[0.83rem] text-[var(--ink-primary)] transition-colors placeholder:text-[var(--ink-muted)]/85 hover:border-[var(--border-strong)] focus:border-[var(--accent-sky)] focus:bg-white guide-mobile:h-9 guide-mobile:text-[0.84rem]"
            ref={searchInput}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={hasQuery}
            aria-controls={hasQuery ? searchList : undefined}
            aria-activedescendant={selectedResult ? searchList + '-' + activeResult : undefined}
            aria-keyshortcuts="Control+K Meta+K"
            aria-label={m.ui_search_label({}, locale)}
            placeholder={m.ui_search_placeholder({}, locale)}
            value={search}
            onChange={(e) => {
              if (panel) switchPanel(null)
              setSearch(e.target.value)
              setActiveResult(-1)
              if (!e.target.value.trim()) setFailedSearchLang(undefined)
            }}
            onKeyDown={searchKeyDown}
          />
          {search.length > 0 && (
            <button
              type="button"
              aria-label={m.ui_clear_search({}, locale)}
              className="absolute top-1/2 right-1.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-sky-soft)] hover:text-[var(--ink-primary)]"
              onClick={() => {
                clearSearch()
                searchInput.current?.focus()
              }}
            >
              <X size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
          {hasQuery && (
            <div className="results absolute top-full right-0 z-30 mt-1.5 max-h-[65dvh] w-[max(100%,300px)] overflow-auto rounded-xl border border-[var(--border-strong)] bg-white p-1.5 text-[var(--ink-primary)] shadow-[0_16px_40px_rgba(27,43,58,0.16)] guide-mobile:w-full">
              {!searcher && !searchError ? (
                <p
                  className="search-status mx-2 my-2.5 text-[0.84rem] text-[var(--ink-muted)]"
                  role="status"
                  aria-live="polite"
                >
                  {m.ui_search_index_loading({}, locale)}
                </p>
              ) : searchError ? (
                <p className="empty mx-2 my-2.5 text-[0.84rem] text-[#a53352]" role="alert">
                  {m.ui_search_index_error({}, locale)}
                </p>
              ) : (
                <small
                  className="mb-1 block border-b border-[var(--border-soft)] px-2.5 py-1.5 text-[0.74rem] text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {m.ui_results_count({ count: matched.length }, locale)}
                  {matched.length > results.length
                    ? m.ui_results_cap({ count: results.length }, locale)
                    : ''}
                </small>
              )}
              {searcher && matched.length === 0 && (
                <p className="empty mx-2 my-2.5 text-[0.84rem] text-[var(--ink-muted)]">
                  {m.ui_no_results({}, locale)}
                </p>
              )}
              <div id={searchList} role="listbox" aria-label={m.ui_search_label({}, locale)}>
                {results.map((r, index) => (
                  <button
                    key={r.sectionId + '/' + r.nodeId}
                    id={searchList + '-' + index}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={activeResult === index}
                    className="block w-full rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[0.86rem] break-words text-[var(--ink-primary)] transition-colors hover:bg-[var(--accent-sky-soft)] aria-selected:bg-[var(--accent-sky-soft)]"
                    onClick={() => jumpToNode(r.sectionId, r.nodeId)}
                  >
                    <span className="result-text line-clamp-2 font-medium">{highlight(r.text, search)}</span>
                    <small className="result-context mt-0.5 block text-[0.72rem] text-muted-foreground">
                      <span className="mr-1 rounded bg-sky-100 px-1 text-sky-900">{kindLabel(lang, r.kind)}</span>
                      {[r.routeLabel, r.date ?? r.sectionTitle, r.parent].filter((part, index, context) => part && context.indexOf(part) === index).join(' · ')}
                    </small>
                    {r.snippet && (
                      <span className="result-snippet mt-0.5 line-clamp-2 text-[0.76rem] text-[var(--ink-secondary)]">
                        {highlight(r.snippet, search)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <LocaleSwitcher lang={lang} />
        <Button
          variant="mast"
          size="sm"
          className="guide-help-btn mast-btn whitespace-nowrap guide-mobile:h-8 guide-mobile:w-8 guide-mobile:p-0"
          title={m.ui_guide_overlay_btn({}, locale)}
          aria-expanded={guideOpen}
          aria-haspopup="dialog"
          onClick={() => switchPanel(guideOpen ? null : 'help')}
        >
          <BookOpen size={15} strokeWidth={2} aria-hidden="true" />
          <span className="guide-mobile:sr-only">{m.ui_guide_overlay_btn({}, locale)}</span>
        </Button>
        <Button
          variant="mast"
          size="sm"
          className="mast-btn progress-btn whitespace-nowrap guide-mobile:h-8 guide-mobile:w-8 guide-mobile:p-0"
          title={m.ui_progress({}, locale)}
          aria-expanded={progress}
          onClick={() => switchPanel(progress ? null : 'progress')}
        >
          <ListChecks size={15} strokeWidth={2} aria-hidden="true" />
          <span className="guide-mobile:sr-only">{m.ui_progress({}, locale)}</span>
        </Button>
        <Button
          variant="mast"
          size="sm"
          className="planner-btn mast-btn whitespace-nowrap guide-mobile:h-8 guide-mobile:w-8 guide-mobile:p-0"
          title={m.ui_plan_title({}, locale)}
          aria-expanded={plannerOpen}
          aria-haspopup="dialog"
          onClick={openPlanner}
        >
          <Route size={15} strokeWidth={2} aria-hidden="true" />
          <span className="guide-mobile:sr-only">{m.ui_plan_title({}, locale)}</span>
        </Button>
      </header>
      {menu && (
        <div
          className="fixed inset-0 z-[15] hidden bg-[#172635]/35 backdrop-blur-[1px] guide-mobile:block"
          aria-hidden="true"
          onClick={() => switchPanel(null)}
        />
      )}
      <aside
        className={cn(
          'nav flex flex-col gap-0.5 overflow-auto border-r border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-2.5 py-3.5 guide-mobile:hidden',
          menu &&
            'open guide-mobile:fixed guide-mobile:inset-y-0 guide-mobile:left-0 guide-mobile:z-[20] guide-mobile:flex guide-mobile:w-[min(82vw,286px)] guide-mobile:shadow-[8px_0_32px_rgba(23,38,53,0.22)]',
        )}
        aria-label={m.ui_routes({}, locale)}
      >
        <div className="mb-1.5 flex items-center justify-between px-2">
          <h2 className="m-0 text-[0.7rem] font-semibold tracking-[0.16em] uppercase text-[var(--ink-muted)]">
            {m.ui_routes({}, locale)}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className="hidden h-7 w-7 p-0 text-muted-foreground guide-mobile:inline-flex"
            aria-label={m.ui_close({}, locale)}
            onClick={() => switchPanel(null)}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
        {manifest.routes.map((r) => {
          if (r.sections.length === 1) {
            const isCurrent = r.sections[0].sectionId === currentSection
            return (
              <Link
                key={r.id}
                {...sectionLink(r.sections[0].sectionId, lang)}
                title={lookup(r.labelId, r.label)}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[0.86rem] no-underline transition-colors',
                  isCurrent
                    ? 'bg-[var(--accent-sky-soft)] font-semibold text-[var(--accent-sky-deep)] shadow-[inset_0_0_0_1px_var(--accent-sky-border)]'
                    : 'font-medium text-[var(--ink-primary)] hover:bg-[#e8f0f8]',
                )}
                resetScroll={false}
                onClick={() => switchPanel(null)}
              >
                <RouteIcon routeId={r.id} size={18} className="shrink-0" />
                <span className="min-w-0">{lookup(r.labelId, r.label)}</span>
              </Link>
            )
          }
          const isGroupOpen = Boolean(openGroups[r.id])
          const hasActiveChild = r.id === data.route
          return (
            <div key={r.id} className="flex flex-col">
              <button
                type="button"
                aria-expanded={isGroupOpen}
                title={lookup(r.labelId, r.label)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 py-[7px] text-left text-[0.86rem] font-semibold transition-colors',
                  hasActiveChild && !isGroupOpen
                    ? 'bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)] shadow-[inset_0_0_0_1px_var(--accent-sky-border)]'
                    : hasActiveChild
                      ? 'bg-transparent text-[var(--accent-sky-deep)] hover:bg-[#e8f0f8]'
                      : 'bg-transparent text-[var(--ink-primary)] hover:bg-[#e8f0f8]',
                )}
                onClick={() => setOpenGroups((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
              >
                <RouteIcon routeId={r.id} size={18} className="shrink-0" />
                <span className="min-w-0">{lookup(r.labelId, r.label)}</span>
                <span className="ml-auto rounded-full bg-[#e4edf6] px-1.5 py-px text-[10px] font-medium text-[var(--ink-muted)]">
                  {r.sections.length}
                </span>
                <ChevronRight
                  size={14}
                  strokeWidth={2}
                  aria-hidden="true"
                  className={cn(
                    'shrink-0 text-[var(--ink-muted)] transition-transform duration-150',
                    isGroupOpen && 'rotate-90',
                  )}
                />
              </button>
              {isGroupOpen && (
                <div className="my-1 ml-[18px] flex flex-col gap-0.5 border-l border-[#d1dfec] pl-2.5">
                  {r.sections.map((s) => {
                    const isCurrent = s.sectionId === currentSection
                    return (
                      <Link
                        key={s.sectionId}
                        {...sectionLink(s.sectionId, lang)}
                        title={lookup('section.' + s.sectionId + '.title', s.sectionId)}
                        aria-current={isCurrent ? 'page' : undefined}
                        className={cn(
                          'block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[0.83rem] no-underline transition-colors',
                          isCurrent
                            ? 'bg-[var(--accent-sky-soft)] font-semibold text-[var(--accent-sky-deep)] shadow-[inset_0_0_0_1px_var(--accent-sky-border)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[#e8f0f8]',
                        )}
                        resetScroll={false}
                        onClick={() => switchPanel(null)}
                      >
                        {lookup('section.' + s.sectionId + '.title', s.sectionId)}
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
        <div className="mt-auto border-t border-[var(--border-soft)] pt-3 lg:hidden">
          <div className="flex flex-wrap gap-1 px-1">
            <Link
              to="/$lang/timeline"
              params={langParams}
              className={mastNavLink}
              onClick={() => switchPanel(null)}
            >
              {m.ui_site_timeline({}, locale)}
            </Link>
            <Link
              to="/$lang/buy"
              params={langParams}
              className={mastNavLink}
              onClick={() => switchPanel(null)}
            >
              {m.ui_site_buy({}, locale)}
            </Link>
            <Link
              to="/$lang/about"
              params={langParams}
              className={mastNavLink}
              onClick={() => switchPanel(null)}
            >
              {m.ui_about_title({}, locale)}
            </Link>
          </div>
        </div>
      </aside>
      <main className="book flex min-h-0 min-w-0 flex-col" id="main">
        <div className="chapter rapeseed-banner flex items-center justify-between gap-3 border-b border-[var(--border-soft)] px-6 py-2.5 guide-mobile:flex-col guide-mobile:items-start guide-mobile:gap-2 guide-mobile:px-3.5 guide-mobile:py-2.5">
          <div className="chapter-title min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 empty:hidden">
              {eyebrow !== data.title && <small className="chapter-eyebrow inline-flex items-center gap-1.5 text-[0.74rem] font-medium tracking-[0.03em] text-[var(--ink-muted)] guide-mobile:text-[11px]">
                {branch && <RouteIcon routeId={branch.id} size={15} />}
                <span>{eyebrow}</span>
              </small>}
              {branch?.id !== 'after-story' && data.subtitle && lang !== 'en' && (
                <span
                  className="text-[0.74rem] font-normal tracking-[0.02em] text-[var(--ink-muted)]/85 guide-mobile:hidden"
                  lang="en"
                >
                  · {data.subtitle}
                </span>
              )}
            </div>
            <h1 className="my-0.5 text-[clamp(1.2rem,2vw,1.55rem)] leading-[1.22] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
              {data.title}
            </h1>
          </div>
          <div className="tools flex flex-wrap items-center gap-2 rounded-xl border border-white/85 bg-white/84 px-2.5 py-1.5 shadow-[0_2px_10px_rgba(27,43,58,0.05)]">
            <ChapterReading key={currentSection} chapter={chapter} detailsRef={reading}
              onJump={jumpToNode}
              onToggle={open => {
                if (open) switchPanel('reading')
                else setPanel(old => old === 'reading' ? null : old)
              }} />
            {overlay && plan?.overlay && (
              <Button variant="outline" size="sm" className="planner-clear-overlay" onClick={() => setOverlay(false)}>
                <X size={13} aria-hidden="true" />
                {m.ui_plan_clear_overlay({}, locale)}
              </Button>
            )}
            {canBack && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  router.history.back()
                  switchPanel(null)
                }}
              >
                {m.ui_back({}, locale)}
              </Button>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="max-[1150px]:sr-only">{m.ui_route_highlight({}, locale)}</span>
              <NativeSelect
                value={filter}
                disabled={!hydrated}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">{m.ui_all({}, locale)}</option>
                {routeFilterOptions.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {data.subgraphs.length > 0 && (
              <NativeSelect
                aria-label={m.ui_jump_block_aria({}, locale)}
                value=""
                disabled={!hydrated}
                onChange={(e) => jumpToNode(data.sectionId, e.target.value)}
              >
                <option value="">{m.ui_jump_block({}, locale)}</option>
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
          focusSeq={arrival.seq}
          mode={arrival.id === focus ? arrival.mode : 'jump'}
          zoom={zoom}
          onZoomChange={setZoom}
          onSelect={(node: GraphNode) => jumpToNode(data.sectionId, node.id, 'select')}
          filter={filter}
          visited={value}
          met={met}
          onJump={(j) => jumpToNode(j.target.sectionId, j.target.nodeId)}
          jumpLabel={jumpLabel}
          onConditionRef={(ref) => jumpToNode(ref.sectionId, ref.nodeId)}
          conditionRefLabel={conditionRefLabel}
          textOf={localizedText}
          lang={lang}
          overlay={overlay ? plan?.overlay : undefined}
        />
      </main>
      {plannerOpen && (
        <SideSheet label={m.ui_plan_title({}, locale)} closeLabel={m.ui_close({}, locale)} onClose={close}>
          {planner ? <planner.PlannerPanel
            lang={lang}
            focus={focus}
            target={target}
            onTarget={id => {
              setTarget(id)
              setOverlay(true)
            }}
            plan={plan}
            progress={value}
            onToggle={toggle}
            history={history}
            onHistory={setHistory}
            onJump={jumpToNode}
            onProgress={() => switchPanel('progress')}
            overlay={overlay}
            onOverlay={setOverlay}
          /> : <p role={plannerError ? 'alert' : 'status'}>{(plannerError ? m.ui_load_failed : m.ui_plan_loading)({}, locale)}</p>}
        </SideSheet>
      )}
      {(progress || (!panel && !hasQuery && n)) && (
        <SideSheet
          key={progress ? 'progress' : focus}
          label={progress ? m.ui_progress_title({}, locale) : m.ui_drawer_label({}, locale)}
          closeLabel={m.ui_close({}, locale)}
          onClose={close}
        >
          {progress ? (
            <ProgressPanel
              lang={lang}
              visitedCount={visitedCount(value, nodeIndex)}
              orbCount={orbCount}
              onOrbCountChange={(next) => replace((old) => setOrbCount(old, next))}
              marks={marks}
              checkedKeys={value}
              onToggleEvent={toggle}
              saveBusy={saveBusy}
              saveError={saveError}
              saveReport={saveReport}
              onImportSave={importSave}
            />
          ) : (
            n && (
              <>
                <small className="drawer-eyebrow inline-flex items-center gap-1.5 pr-9 text-[0.76rem] font-medium text-[var(--ink-muted)]">
                  <span>{data.title}</span>
                  {c && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span>{m.ui_note_label({ number: c.number }, locale)}</span>
                    </>
                  )}
                </small>
                <h2
                  id="drawer-title"
                  className="mt-1 mb-2 pr-9 text-[1.22rem] leading-[1.3] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]"
                >
                  {c?.title ? c.title : localizedText(n)}
                </h2>
                {c?.title && c.title !== localizedText(n) && (
                  <p className="mt-0 mb-2.5 inline-flex max-w-full rounded-lg border border-[var(--border-soft)] bg-[#f4f8fc] px-2.5 py-1 text-[0.8rem] text-[var(--ink-secondary)]">
                    <span>{n.text}</span>
                  </p>
                )}
                {parentCondition && (
                  <p className="mt-0 mb-2.5 flex flex-wrap items-center gap-1.5 text-[0.8rem] text-[#6d5426]">
                    <span className="rounded-md bg-[#fdf3d7] px-1.5 py-0.5 text-[0.72rem] font-medium text-[#805612]">
                      {m.ui_condition_branch_of({}, locale)}
                    </span>
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 text-left text-[0.82rem] font-medium text-[#755016] underline decoration-[#e0bf73] underline-offset-2 hover:text-[#4e340c]"
                      onClick={() => jumpToNode(data.sectionId, parentCondition.id)}
                    >
                      {localizedText(parentCondition)}
                    </button>
                  </p>
                )}
                {choiceRef && (
                  <Button variant="outline" size="sm" className="my-2 h-auto whitespace-normal text-left"
                    onClick={() => jumpToNode(choiceRef.sectionId, choiceRef.nodeId)}>
                    {m.ui_choice_target({}, locale)} · {nodeIndex.get(choiceRef.nodeId)?.text || choiceRef.nodeId}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Button>
                )}
                {activeConditionRef && (
                  <div className="my-2.5 rounded-xl border border-[#e7d196] bg-[#fffcf2] px-3 py-2.5">
                    <div className="mb-1 text-[0.72rem] font-semibold tracking-[0.03em] text-[#8a5d14]">
                      {m.ui_condition_source({}, locale)}
                    </div>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#e3cb8e] bg-white px-2.5 py-1.5 text-left text-[0.84rem] font-medium text-[#3d311a] transition-colors hover:bg-[#fdf4db]"
                      onClick={() =>
                        jumpToNode(activeConditionRef.sectionId, activeConditionRef.nodeId)
                      }
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">
                          {nodeIndex.get(activeConditionRef.nodeId)?.text ||
                            activeConditionRef.nodeId}
                        </span>
                        <span className="block text-[0.74rem] font-normal text-[#7a643b]">
                          {jumpTargetTitle(activeConditionRef.sectionId, lang)}
                        </span>
                      </span>
                      <ArrowUpRight
                        size={15}
                        strokeWidth={2.2}
                        className="shrink-0 text-[#b07418]"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                )}
                {n && showAdditionalSkipBadge(n) && (
                  <div className="mb-2.5">
                    <Badge variant="untrigger" title={m.ui_includes_skipped({}, locale)}>
                      <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                      <span>{m.ui_includes_skipped({}, locale)}</span>
                    </Badge>
                  </div>
                )}
                {!!n.routeBadges?.length && (
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {n.routeBadges.map((badge, badgeIndex) => {
                      const effect =
                        badge.effect === 'enter'
                          ? m.ui_enter({}, locale)
                          : badge.effect === 'exit'
                            ? m.ui_exit({}, locale)
                            : m.ui_untrigger({}, locale)
                      const variant =
                        badge.effect === 'enter'
                          ? 'enter'
                          : badge.effect === 'exit'
                            ? 'exit'
                            : 'untrigger'
                      return (
                        <Badge key={badgeIndex} variant={variant}>
                          {badge.effect === 'enter' ? (
                            <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                          ) : badge.effect === 'exit' ? (
                            <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                          ) : (
                            <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                          )}
                          <span>{badge.label || effect}</span>
                        </Badge>
                      )
                    })}
                  </div>
                )}
                <label
                  className={cn(
                    'check my-2.5 flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-[0.85rem] font-medium transition-colors',
                    value.includes(n.id)
                      ? 'border-[#9ed0b3] bg-[#effaf3] text-[#1b4f34]'
                      : 'border-[var(--border-soft)] bg-white text-[var(--ink-primary)] hover:border-[var(--accent-sky-border)] hover:bg-[#f6fafe]',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-[15px] w-[15px] shrink-0 accent-[var(--accent-sky)]"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  <span>{m.ui_walked_node({}, locale)}</span>
                </label>
                {parentRetry && (
                  <button
                    className="retry-parent my-2 inline-flex items-center rounded-lg border border-[var(--border-soft)] bg-white px-3 py-1.5 text-sm text-[var(--ink-primary)] transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]"
                    onClick={() => jumpToNode(data.sectionId, parentRetry.menu.parentId)}
                  >
                    {parentRetry.kind === 'conditional-retry'
                      ? m.ui_conditional_retry({}, locale)
                      : m.ui_retry_menu({}, locale)}
                  </button>
                )}
                {scriptNoteText && (
                  <section className="script-note my-3.5 rounded-r-xl border-l-[3px] border-[var(--accent-gold)] bg-[#fffbf0] px-3.5 py-2.5">
                    <h3 className="mb-1 flex flex-wrap items-baseline gap-1.5 text-[0.88rem] font-semibold text-[#7a5414]">
                      {m.ui_script_note_title({}, locale)}
                    </h3>
                    <p className="m-0 text-[0.86rem] leading-[1.6] whitespace-pre-line text-[#4e3f22]">
                      {scriptNoteText}
                    </p>
                  </section>
                )}
                {c && <CommentBody comment={c} lang={lang} optionGroups={pathOptionGroups} />}
                {attributedOptionGroups.length > 0 && (
                  <OptionEventSection groups={attributedOptionGroups} lang={lang} />
                )}
                {n.asideNotes?.map((note) => (
                  <p
                    key={note}
                    className="mt-0 mb-2.5 text-[0.88rem] whitespace-pre-line text-[var(--ink-secondary)]"
                  >
                    <span>{note}</span>
                  </p>
                ))}
                {n.jumps.map((j, i) => {
                  const secName = jumpTargetTitle(j.target.sectionId, lang)
                  const nodeText = nodeIndex.get(j.target.nodeId)?.text || ''
                  const target =
                    nodeText && nodeText !== secName ? nodeText + ' · ' + secName : secName
                  return (
                    <button
                      className="jump my-3 block rounded-lg border border-[var(--border-soft)] bg-white px-3 py-1.5 text-left text-sm text-[var(--ink-primary)] shadow-xs transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]"
                      key={i}
                      onClick={() => jumpToNode(j.target.sectionId, j.target.nodeId)}
                    >
                      {m.ui_go_to({ target }, locale)}
                    </button>
                  )
                })}
                {selectedMenus.length > 0 && (
                  <GameMenu
                    menus={selectedMenus}
                    lang={lang}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => jumpToNode(data.sectionId, n.id)}
                  />
                )}
                {referencedMenus.length > 0 && (
                  <GameMenu
                    mode="referenced"
                    menus={referencedMenus}
                    lang={lang}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => jumpToNode(data.sectionId, n.id)}
                  />
                )}
                {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
                  <p className="referenced-missing my-3 rounded-lg border border-dashed border-[#dcc99c] bg-[#fffcf2] px-2.5 py-2 text-[0.78rem] text-[#6d5426]">
                    {m.ui_referenced_menu_missing({}, locale)}{' '}
                    <code>{selectedSteam.menuRefs.join(', ')}</code>
                  </p>
                )}
              </>
            )
          )}
        </SideSheet>
      )}
      <GuideDialog open={guideOpen} onOpenChange={open => switchPanel(open ? 'help' : null)} lang={lang} />
    </div>
  )
}
