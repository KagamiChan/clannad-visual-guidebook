import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAtom } from 'jotai'
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Circle,
  Info,
  ListChecks,
  Menu,
  Minus,
  Plus,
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
import type { Section, GraphNode } from './types'
import { showAdditionalSkipBadge } from './types'
import { AboutPage } from './about-page'
import { Chart } from './chart'
import { CommentBody, OptionEventSection } from './comment-body'
import { GameMenu, outcomeKind } from './game-menu'
import { GuideDialog } from './guide-dialog'
import { RouteIcon } from './icons'
import { buildOptionAttribution } from './option-events'
import './style.css'
import { LANGS, LANG_LABEL, coreValue, m, routeLabel, type Lang } from './i18n'
import type { ManualData, SteamPage } from './data'
import { loadDocs, resultLimit, searchDocs, type SearchDoc } from './search'
import { computeEventStages, filterStageSection } from './event-stages'
import { manifest, sectionLink, stageLink } from './manifest'
import { ProgressPanel, type LoadedSaveReport } from './progress-panel'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  isSaveFileName,
  parseSaveBuffer,
  setOrbCount,
} from './save'
import { metNodeIds } from './progress'
import { progressAtom, ZOOM_MAX, ZOOM_MIN, zoomAtom } from './state'

type NodeIndex = Record<string, { sectionId: string; text: string }>

const sectionLookup = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map((s) => [
      s.sectionId,
      { routeId: r.id, routeCount: r.sections.length },
    ] as const),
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

export function Guide({
  lang,
  section: data,
  stage,
  about,
  node: focus,
  steamPage: selectedPage,
  nodeIndex: nodeIndexData,
}: {
  lang: Lang
  section?: Section
  stage?: string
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
  const [zoom, setZoomAtom] = useAtom(zoomAtom)
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false),
    [guideOpen, setGuideOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    data?.route ? { [data.route]: true } : {},
  )
  const activeRouteId = data?.route ?? ''
  useEffect(() => {
    if (!activeRouteId) return
    setOpenGroups((prev) => (prev[activeRouteId] ? prev : { ...prev, [activeRouteId]: true }))
  }, [activeRouteId])
  const [searchCache, setSearchCache] = useState<Partial<Record<Lang, SearchDoc[]>>>({})
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [saveReport, setSaveReport] = useState<LoadedSaveReport | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const [value, setValue] = useAtom(progressAtom)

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
    (j: GraphNode['jumps'][number]) =>
      (j.kind === 'retry' && data?.nodes.find((node) => node.id === j.target.nodeId)?.text) ||
      jumpTargetTitle(j.target.sectionId, lang),
    [data, lang],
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
    const target =
      data && section === data.sectionId && stage ? stageLink(section, stage) : sectionLink(section)
    void navigate({
      ...target,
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
    const target = stage ? stageLink(data.sectionId, stage) : sectionLink(data.sectionId)
    void navigate({
      ...target,
      search: {},
    })
  }, [data, stage, navigate])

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
  const parentCondition = useMemo(() => {
    if (!n || !data) return undefined
    const parents = data.edges.filter((edge) => edge.to === n.id).map((edge) => edge.from)
    if (parents.length !== 1) return undefined
    const parent = data.nodes.find((node) => node.id === parents[0])
    return parent?.kind === 'condition' ? parent : undefined
  }, [n, data])
  const activeConditionRef = n?.conditionRef ?? parentCondition?.conditionRef
  const eventStages = useMemo(() => (data ? computeEventStages(data) : []), [data])

  const activeStage: number | 'all' = useMemo(() => {
    if (eventStages.length <= 1) return 'all'
    if (stage === 'all') return 'all'
    const matched = eventStages.find((st) => st.slug === stage)
    return matched ? matched.index : 0
  }, [eventStages, stage])

  const chartData = useMemo(() => {
    if (!data || eventStages.length <= 1 || activeStage === 'all') return data
    const active = eventStages[activeStage]
    return active ? filterStageSection(data, active) : data
  }, [data, eventStages, activeStage])
  const conditionRefLabel = useCallback(
    (ref: { sectionId: string; nodeId: string }) => {
      const prefix = m.ui_condition_source_short({}, { locale: lang })
      if (data && ref.sectionId === data.sectionId) return prefix
      return prefix + ' · ' + jumpTargetTitle(ref.sectionId, lang)
    },
    [data, lang],
  )
  const optionAttribution = useMemo(
    () => (data ? buildOptionAttribution(data) : null),
    [data],
  )
  const attributedOptionGroups = n
    ? (optionAttribution?.attributedGroupsByNode.get(n.id) ?? [])
    : []
  const pathOptionGroups = n ? (optionAttribution?.pathGroupsByParent.get(n.id) ?? []) : []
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

  return (
    <div className="app grid h-dvh grid-cols-[248px_minmax(0,1fr)] grid-rows-[62px_minmax(0,1fr)] has-[.drawer]:min-[761px]:[&>.book]:mr-[min(365px,34vw)] max-[760px]:grid-cols-[minmax(0,1fr)] max-[760px]:grid-rows-[auto_minmax(0,1fr)]">
      <a
        className="skip-link fixed top-2 left-2 z-50 -translate-y-[200%] rounded border border-[#c5cfc1] bg-[#fffdf2] px-3 py-[7px] text-[#233b31] no-underline focus:translate-y-0"
        href="#main"
      >
        {m.ui_skip({}, { locale: lang })}
      </a>
      <header className="mast z-[4] col-span-full flex items-center gap-4 border-b border-[#d6ad56]/35 bg-[linear-gradient(180deg,#23473d_0%,var(--bg-mast)_100%)] px-6 text-[#fffdf2] shadow-[0_2px_10px_rgba(18,40,33,0.14)] max-[760px]:flex-wrap max-[760px]:gap-x-2 max-[760px]:gap-y-2 max-[760px]:px-3 max-[760px]:py-2.5">
        <Button
          variant="mast"
          size="sm"
          className="menu hidden max-[760px]:inline-flex max-[760px]:h-8 max-[760px]:px-2 max-[760px]:text-[0.78rem]"
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
        >
          <Menu size={16} strokeWidth={2} aria-hidden="true" />
          <span className="max-[420px]:sr-only">{m.ui_menu({}, { locale: lang })}</span>
        </Button>
        <Link
          to="/"
          className="brand whitespace-nowrap font-[Georgia,serif] text-[1.6rem] font-semibold tracking-[0.08em] no-underline max-[760px]:mr-auto max-[760px]:text-[1.15rem]"
        >
          CLANNAD{' '}
          <span className="text-[0.85rem] tracking-[0.14em] max-[760px]:hidden">
            {m.ui_brand_subtitle({}, { locale: lang })}
          </span>
        </Link>
        <div
          className="search relative ml-auto w-[min(330px,35vw)] max-[760px]:order-10 max-[760px]:ml-0 max-[760px]:w-full max-[760px]:min-w-0 max-[760px]:flex-[1_1_100%]"
          role="search"
        >
          <Search
            className="search-ico pointer-events-none absolute top-1/2 left-[0.72rem] -translate-y-1/2 text-[#c8d8c5]"
            size={15}
            strokeWidth={2}
            aria-hidden="true"
          />
          <input
            className="w-full rounded-md border border-[#698577] bg-[#335749] py-[0.46rem] pr-8 pl-[2.15rem] text-sm text-white placeholder:text-[#d2ddcc] max-[760px]:py-[0.42rem] max-[760px]:pl-[2.05rem] max-[760px]:text-[0.84rem]"
            aria-label={m.ui_search_label({}, { locale: lang })}
            placeholder={m.ui_search_placeholder({}, { locale: lang })}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) navigateTo(results[0].sectionId, results[0].nodeId)
            }}
          />
          {search.length > 0 && (
            <button
              type="button"
              aria-label={m.ui_clear_search({}, { locale: lang })}
              className="absolute top-1/2 right-1.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded border-0 bg-transparent p-0 text-[#c8d8c5] transition-colors hover:bg-white/15 hover:text-white"
              onClick={() => setSearch('')}
            >
              <X size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
          {terms.length > 0 && (
            <div className="results absolute top-full right-0 z-30 mt-1.5 max-h-[65dvh] w-[max(100%,300px)] overflow-auto rounded-lg border border-[#bfccbd] bg-[#fffef8] p-1.5 text-[#233b31] shadow-[0_14px_34px_rgba(23,57,38,0.18)]">
              {searchLoading || (!docs && !searchError) ? (
                <p
                  className="search-status mx-2 my-2.5 text-[0.84rem] text-[#6a796b]"
                  role="status"
                  aria-live="polite"
                >
                  {m.ui_search_index_loading({}, { locale: lang })}
                </p>
              ) : searchError ? (
                <p className="empty mx-2 my-2.5 text-[0.84rem] text-[#a02c35]" role="alert">
                  {m.ui_search_index_error({}, { locale: lang })}
                </p>
              ) : (
                <small
                  className="mb-1 block border-b border-[#e4e9db] px-2.5 py-1.5 text-[0.74rem] text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {m.ui_results_count({ count: matched.length }, { locale: lang })}
                  {matched.length > results.length
                    ? m.ui_results_cap({ count: results.length }, { locale: lang })
                    : ''}
                </small>
              )}
              {docs && matched.length === 0 && (
                <p className="empty mx-2 my-2.5 text-[0.84rem] text-[#6a796b]">
                  {m.ui_no_results({}, { locale: lang })}
                </p>
              )}
              {results.map((r) => (
                <button
                  key={r.sectionId + '/' + r.nodeId}
                  className="block w-full rounded-md border-0 bg-transparent px-2.5 py-2 text-left text-[0.88rem] text-[#233b31] transition-colors hover:bg-[#eef2e4]"
                  onClick={() => navigateTo(r.sectionId, r.nodeId)}
                >
                  <span className="result-text line-clamp-2 font-medium">{r.text}</span>
                  <small className="mt-0.5 block text-[0.72rem] text-muted-foreground">
                    {r.sectionTitle}
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="lang flex items-center">
          <span className="sr-only">{m.ui_language({}, { locale: lang })}</span>
          <NativeSelect
            tone="mast"
            className="max-[760px]:h-8 max-[760px]:max-w-[5rem] max-[760px]:px-1.5 max-[760px]:text-[0.74rem] [&_option]:bg-[#fffef8] [&_option]:text-[#233b31]"
            aria-label={m.ui_language({}, { locale: lang })}
            value={pendingLang ?? lang}
            disabled={!hydrated || !!pendingLang}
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
          className="guide-help-btn mast-btn whitespace-nowrap max-[760px]:h-8 max-[760px]:w-8 max-[760px]:p-0"
          title={m.ui_guide_overlay_btn({}, { locale: lang })}
          aria-expanded={guideOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setGuideOpen((open) => !open)
            setMenu(false)
          }}
        >
          <BookOpen size={15} strokeWidth={2} aria-hidden="true" />
          <span className="max-[760px]:sr-only">{m.ui_guide_overlay_btn({}, { locale: lang })}</span>
        </Button>
        <Button
          variant="mast"
          className="mast-btn progress-btn whitespace-nowrap max-[760px]:h-8 max-[760px]:w-8 max-[760px]:p-0"
          title={m.ui_progress({}, { locale: lang })}
          onClick={() => {
            setProgress(!progress)
            setMenu(false)
            setGuideOpen(false)
          }}
        >
          <ListChecks size={15} strokeWidth={2} aria-hidden="true" />
          <span className="max-[760px]:sr-only">{m.ui_progress({}, { locale: lang })}</span>
        </Button>
      </header>
      {menu && (
        <div
          className="fixed inset-0 z-[15] hidden bg-black/35 backdrop-blur-[1px] max-[760px]:block"
          aria-hidden="true"
          onClick={() => setMenu(false)}
        />
      )}
      <aside
        className={cn(
          'nav flex flex-col gap-0.5 overflow-auto border-r border-[var(--border-soft)] bg-[var(--bg-sidebar)] px-3 py-4 max-[760px]:hidden',
          menu &&
            'open max-[760px]:fixed max-[760px]:inset-y-0 max-[760px]:left-0 max-[760px]:z-[20] max-[760px]:flex max-[760px]:w-[min(82vw,290px)] max-[760px]:shadow-[6px_0_28px_rgba(18,40,33,0.28)]',
        )}
        aria-label={m.ui_routes({}, { locale: lang })}
      >
        <div className="mb-2 flex items-center justify-between px-2">
          <h2 className="m-0 text-[0.72rem] font-semibold tracking-[0.18em] uppercase text-[var(--ink-muted)]">
            {m.ui_routes({}, { locale: lang })}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className="hidden h-7 w-7 p-0 text-muted-foreground max-[760px]:inline-flex"
            aria-label={m.ui_close({}, { locale: lang })}
            onClick={() => setMenu(false)}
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
                {...sectionLink(r.sections[0].sectionId)}
                title={lookup(r.labelId, r.label)}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.88rem] no-underline transition-colors',
                  isCurrent
                    ? 'bg-[#dce6d2] font-semibold text-[#163329] shadow-[inset_0_0_0_1px_rgba(47,94,78,0.18)]'
                    : 'font-medium text-[var(--ink-primary)] hover:bg-[#e5eadb]',
                )}
                onClick={() => {
                  setSearch('')
                  setMenu(false)
                  setProgress(false)
                  setGuideOpen(false)
                }}
              >
                <RouteIcon routeId={r.id} size={19} className="shrink-0" />
                <span className="truncate">{lookup(r.labelId, r.label)}</span>
              </Link>
            )
          }
          const isGroupOpen = Boolean(openGroups[r.id])
          const hasActiveChild = r.id === data?.route
          return (
            <div key={r.id} className="flex flex-col">
              <button
                type="button"
                aria-expanded={isGroupOpen}
                title={lookup(r.labelId, r.label)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left text-[0.88rem] font-semibold transition-colors',
                  hasActiveChild && !isGroupOpen
                    ? 'bg-[#dce6d2] text-[#163329] shadow-[inset_0_0_0_1px_rgba(47,94,78,0.18)]'
                    : hasActiveChild
                      ? 'bg-transparent text-[#163329] hover:bg-[#e5eadb]'
                      : 'bg-transparent text-[var(--ink-primary)] hover:bg-[#e5eadb]',
                )}
                onClick={() =>
                  setOpenGroups((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
                }
              >
                <RouteIcon routeId={r.id} size={19} className="shrink-0" />
                <span className="truncate">{lookup(r.labelId, r.label)}</span>
                <span className="ml-auto rounded-full bg-[#e2e7d7] px-1.5 py-px text-[10px] font-medium text-[#546658]">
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
                <div className="my-1 ml-[19px] flex flex-col gap-0.5 border-l border-[#cfd8c6] pl-2.5">
                  {r.sections.map((s) => {
                    const isCurrent = s.sectionId === currentSection
                    return (
                      <Link
                        key={s.sectionId}
                        {...sectionLink(s.sectionId)}
                        title={lookup('section.' + s.sectionId + '.title', s.sectionId)}
                        aria-current={isCurrent ? 'page' : undefined}
                        className={cn(
                          'block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[0.84rem] no-underline transition-colors',
                          isCurrent
                            ? 'bg-[#dce6d2] font-semibold text-[#163329] shadow-[inset_0_0_0_1px_rgba(47,94,78,0.18)]'
                            : 'text-[#354c42] hover:bg-[#e5eadb]',
                        )}
                        onClick={() => {
                          setSearch('')
                          setMenu(false)
                          setProgress(false)
                          setGuideOpen(false)
                        }}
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
        <Link
          className="about-link mt-auto flex items-center gap-2 border-t border-[var(--border-soft)] px-2.5 pt-3 pb-1 text-[0.82rem] text-[var(--ink-muted)] no-underline transition-colors hover:text-[var(--ink-primary)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--ink-primary)]"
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
      <main className="book flex min-h-0 min-w-0 flex-col" id="main">
        {isAbout ? (
          <AboutPage lang={lang} />
        ) : data ? (
          <>
            <div className="chapter rapeseed-banner flex items-center justify-between gap-4 border-b border-[#c3cdb9] px-7 py-4 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-2 max-[760px]:px-4 max-[760px]:py-3">
              <div className="chapter-title min-w-0">
                <small className="chapter-eyebrow inline-flex items-center gap-1.5 text-[0.75rem] font-medium tracking-[0.04em] text-[var(--ink-muted)] max-[760px]:text-[11px]">
                  {branch && <RouteIcon routeId={branch.id} size={17} />}
                  <span>{branch ? routeLabel(lang, branch.id) : ''}</span>
                </small>
                <h1 className="my-0.5 text-[clamp(1.35rem,2.4vw,1.9rem)] leading-[1.22] font-bold tracking-[-0.015em] text-[#1a332b]">
                  {data.title}
                </h1>
                {data.subtitle && lang !== 'en' && (
                  <p
                    className="m-0 text-[0.84rem] font-medium tracking-[0.03em] text-[#556a5a] max-[760px]:text-[0.78rem]"
                    lang="en"
                  >
                    {data.subtitle}
                  </p>
                )}
              </div>
              <div className="tools flex flex-wrap items-center gap-2 rounded-lg border border-[#cbd3c2]/75 bg-[#fffef9]/80 px-2.5 py-1.5 backdrop-blur-sm">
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
                  <NativeSelect
                    value={filter}
                    disabled={!hydrated}
                    onChange={(e) => setFilter(e.target.value)}
                  >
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
                    disabled={!hydrated}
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
            {eventStages.length > 1 && (
              <nav
                className="stage-tabs flex items-center gap-1.5 overflow-x-auto border-b border-[#d4dccb] bg-[#f5f7f0] px-7 py-2 max-[760px]:px-4"
                aria-label={data.title}
              >
                {eventStages.map((st) => {
                  const selected = activeStage === st.index
                  const shortLabel = eventStages.length <= 4 ? st.title : st.slug
                  return (
                    <Link
                      key={st.badgeId}
                      {...stageLink(data.sectionId, st.slug)}
                      aria-current={selected ? 'page' : undefined}
                      title={st.title}
                      aria-label={st.title}
                      className={cn(
                        'shrink-0 rounded-full border px-3 py-1 text-[0.78rem] font-medium no-underline transition-colors',
                        selected
                          ? 'border-[#255447] bg-[#255447] text-[#fffef9] shadow-[0_1px_3px_rgba(27,66,55,0.2)]'
                          : 'border-[#cfd8c5] bg-[#fffef9] text-[#3d5244] hover:border-[#9eb39d] hover:bg-[#edf3e7]',
                      )}
                    >
                      {shortLabel}
                    </Link>
                  )
                })}
                <Link
                  {...stageLink(data.sectionId, 'all')}
                  aria-current={activeStage === 'all' ? 'page' : undefined}
                  className={cn(
                    'ml-1 shrink-0 rounded-full border px-3 py-1 text-[0.78rem] font-medium no-underline transition-colors',
                    activeStage === 'all'
                      ? 'border-[#255447] bg-[#255447] text-[#fffef9] shadow-[0_1px_3px_rgba(27,66,55,0.2)]'
                      : 'border-[#cfd8c5] bg-transparent text-[#576a5c] hover:border-[#9eb39d] hover:bg-[#edf3e7]',
                  )}
                >
                  {m.ui_all({}, { locale: lang })}
                </Link>
              </nav>
            )}
            {eventStages.length > 1 && activeStage === 'all' ? (
              <div className="stage-gallery min-h-0 flex-1 overflow-auto bg-[var(--bg-canvas)] px-7 py-6 max-[760px]:px-3.5 max-[760px]:py-4">
                <div className="mx-auto flex max-w-[1360px] flex-col gap-6">
                  {eventStages.map((st) => {
                    const stageSec = filterStageSection(data, st)
                    return (
                      <section
                        key={st.badgeId}
                        className="stage-block overflow-hidden rounded-xl border border-[#cfd8c5] bg-[#fffef9] shadow-[0_2px_10px_rgba(27,59,49,0.06)]"
                      >
                        <header className="flex items-center justify-between gap-3 border-b border-[#dde4d4] bg-[#f4f7ef] px-4 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#255447] px-2 text-[0.74rem] font-semibold text-[#fffef9]">
                              {st.slug}
                            </span>
                            <h2 className="m-0 truncate text-[0.95rem] font-semibold text-[#1d3930]">
                              {st.title}
                            </h2>
                            {st.returnSectionId && (
                              <span className="hidden rounded-full border border-[#d4decb] bg-[#fffef9] px-2 py-0.5 text-[0.72rem] text-[#556a5a] sm:inline-block">
                                {jumpTargetTitle(st.returnSectionId, lang)}
                              </span>
                            )}
                          </div>
                          <Link
                            {...stageLink(data.sectionId, st.slug)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#c6d3bc] bg-[#fffef9] px-2.5 py-1 text-[0.75rem] font-medium text-[#2c5244] no-underline transition-colors hover:bg-[#e8f0e2]"
                          >
                            <span>{st.slug} / {eventStages.length}</span>
                            <ArrowUpRight size={12} strokeWidth={2.2} aria-hidden="true" />
                          </Link>
                        </header>
                        <Chart
                          key={data.sectionId + ':block:' + st.slug}
                          data={stageSec}
                          focus={focus}
                          zoom={1}
                          onZoomChange={setZoom}
                          onSelect={(node: GraphNode) => navigateTo(data.sectionId, node.id)}
                          filter={filter}
                          visited={value}
                          met={met}
                          onJump={(j) => navigateTo(j.target.sectionId, j.target.nodeId)}
                          jumpLabel={jumpLabel}
                          onConditionRef={(ref) => navigateTo(ref.sectionId, ref.nodeId)}
                          conditionRefLabel={conditionRefLabel}
                          textOf={localizedText}
                          lang={lang}
                          embedded
                        />
                      </section>
                    )
                  })}
                </div>
              </div>
            ) : (
            <Chart
              key={data.sectionId + ':' + String(activeStage)}
              data={chartData ?? data}
              focus={focus}
              zoom={zoom}
              onZoomChange={setZoom}
              onSelect={(node: GraphNode) => navigateTo(data.sectionId, node.id)}
              filter={filter}
              visited={value}
              met={met}
              onJump={(j) => navigateTo(j.target.sectionId, j.target.nodeId)}
              jumpLabel={jumpLabel}
              onConditionRef={(ref) => navigateTo(ref.sectionId, ref.nodeId)}
              conditionRefLabel={conditionRefLabel}
              textOf={localizedText}
              lang={lang}
            />
            )}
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
            <ProgressPanel
              lang={lang}
              visitedCount={value.filter((k) => k.startsWith('p')).length}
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
                <small className="drawer-eyebrow inline-flex items-center gap-1.5 pr-9 text-[0.78rem] text-[var(--ink-muted)]">
                  <span>{data?.title}</span>
                  {c && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span>{m.ui_note_label({ number: c.number }, { locale: lang })}</span>
                    </>
                  )}
                </small>
                <h2
                  id="drawer-title"
                  className="mt-1 mb-2 pr-9 text-[1.22rem] leading-[1.3] font-bold tracking-[-0.01em] text-[#1a332b]"
                >
                  {c?.title ? c.title : localizedText(n)}
                </h2>
                {c?.title && c.title !== localizedText(n) && (
                  <p className="mt-0 mb-2.5 inline-flex max-w-full rounded-md border border-[#dde3d4] bg-[#f4f6ee] px-2.5 py-1 text-[0.8rem] text-[#4c6153]">
                    <span>{n.text}</span>
                  </p>
                )}
                {parentCondition && (
                  <p className="mt-0 mb-2.5 flex flex-wrap items-center gap-1.5 text-[0.8rem] text-[#6d5932]">
                    <span className="rounded bg-[#f7ebd1] px-1.5 py-0.5 text-[0.72rem] font-medium text-[#7a5414]">
                      {m.ui_condition_branch_of({}, { locale: lang })}
                    </span>
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 text-left text-[0.82rem] font-medium text-[#6b4f1d] underline decoration-[#d6b779] underline-offset-2 hover:text-[#4c3712]"
                      onClick={() => navigateTo(data!.sectionId, parentCondition.id)}
                    >
                      {localizedText(parentCondition)}
                    </button>
                  </p>
                )}
                {activeConditionRef && (
                  <div className="my-2.5 rounded-lg border border-[#e3cf9d] bg-[#fffaf0] px-3 py-2.5">
                    <div className="mb-1 text-[0.72rem] font-semibold tracking-[0.03em] text-[#8a611b]">
                      {m.ui_condition_source({}, { locale: lang })}
                    </div>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-[#dfca97] bg-[#fffdf7] px-2.5 py-1.5 text-left text-[0.84rem] font-medium text-[#3d311a] transition-colors hover:bg-[#fdf2d6]"
                      onClick={() =>
                        navigateTo(activeConditionRef.sectionId, activeConditionRef.nodeId)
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
                        className="shrink-0 text-[#9c6f21]"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                )}
                {n && showAdditionalSkipBadge(n) && (
                  <div className="mb-2.5">
                    <Badge variant="untrigger" title={m.ui_includes_skipped({}, { locale: lang })}>
                      <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                      <span>{m.ui_includes_skipped({}, { locale: lang })}</span>
                    </Badge>
                  </div>
                )}
                {!!n.routeBadges?.length && (
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {n.routeBadges.map((badge, badgeIndex) => {
                      const effect =
                        badge.effect === 'enter'
                          ? m.ui_enter({}, { locale: lang })
                          : badge.effect === 'exit'
                            ? m.ui_exit({}, { locale: lang })
                            : m.ui_untrigger({}, { locale: lang })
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
                    'check my-2.5 flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[0.85rem] font-medium transition-colors',
                    value.includes(n.id)
                      ? 'border-[#9ec2a4] bg-[#edf6eb] text-[#1c4b2b]'
                      : 'border-[var(--border-soft)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[#f2f5eb]',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-[15px] w-[15px] shrink-0 accent-[#2f5e4e]"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  <span>{m.ui_walked_node({}, { locale: lang })}</span>
                </label>
                {parentRetry && (
                  <button
                    className="retry-parent my-2 inline-flex items-center rounded-md border border-[var(--border-soft)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm hover:bg-[#ecefdf]"
                    onClick={() => navigateTo(data!.sectionId, parentRetry.menu.parentId)}
                  >
                    {parentRetry.kind === 'conditional-retry'
                      ? m.ui_conditional_retry({}, { locale: lang })
                      : m.ui_retry_menu({}, { locale: lang })}
                  </button>
                )}
                {scriptNoteText && (
                  <section className="script-note my-3.5 rounded border-l-[3px] border-[#8a6b39] bg-[#fff8e8] px-3 py-2">
                    <h3 className="mb-1 flex flex-wrap items-baseline gap-1.5 text-[0.95rem] font-semibold text-[#6b5129]">
                      {m.ui_script_note_title({}, { locale: lang })}
                    </h3>
                    <p className="m-0 text-[0.86rem] leading-[1.6] whitespace-pre-line text-[#4f4739]">
                      {scriptNoteText}
                    </p>
                  </section>
                )}
                {c && (
                  <CommentBody comment={c} lang={lang} optionGroups={pathOptionGroups} />
                )}
                {attributedOptionGroups.length > 0 && (
                  <OptionEventSection groups={attributedOptionGroups} lang={lang} />
                )}
                {n.asideNotes?.map((note) => (
                  <p key={note} className="mt-0 mb-2.5 text-[0.9rem] whitespace-pre-line">
                    <span>{note}</span>
                  </p>
                ))}
                {n.attachedTo && (
                  <button
                    className="my-2 inline-flex items-center rounded-md border border-[var(--border-soft)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm hover:bg-[#ecefdf]"
                    onClick={() => navigateTo(data!.sectionId, n.attachedTo!)}
                  >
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
                      className="jump my-3 block rounded-md border border-[var(--border-soft)] bg-[var(--bg-surface)] px-3 py-1.5 text-left text-sm hover:bg-[#ecefdf]"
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
                  <p className="referenced-missing my-3 rounded-[5px] border border-dashed border-[#c9bda6] bg-[#fffaf0] px-2.5 py-[0.45rem] text-[0.78rem] text-[#6b5b40]">
                    {m.ui_referenced_menu_missing({}, { locale: lang })}{' '}
                    <code>{selectedSteam.menuRefs.join(', ')}</code>
                  </p>
                )}
              </>
            )
          )}
        </SideSheet>
      )}
      <GuideDialog open={guideOpen} onOpenChange={setGuideOpen} lang={lang} />
    </div>
  )
}
