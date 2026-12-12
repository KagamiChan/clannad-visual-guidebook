import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { atom, useAtom, useStore } from 'jotai'
import {
  ArrowLeft,
  ArrowUpRight,
  CircleHelp,
  ChevronRight,
  ChevronUp,
  Circle,
  Eye,
  Filter,
  Menu,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shield,
  ShieldOff,
  Sparkles,
  Target,
  X,
} from 'lucide-react'
import {
  Link,
  useCanGoBack,
  useLocation,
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
import { loadNodeIndex, type SteamMenus } from './data'
import { loadSearch, resultLimit } from './search'
import { manifest, sectionExists, sectionLink } from './manifest'
import type { LoadedSaveReport } from './companion-panel'
import { getEndingMeta, isSpoilerMaskedTitle, maskNodeTitle } from './ending-meta'
import { activeOfflineWorker } from './offline-client'
import { ProgressPanel } from './progress-panel'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  isSaveFileName,
  parseSaveBuffer,
  setOrbCount,
  summarizeSaveSync,
} from './save'
import { metNodeIds, visitedCount } from './progress'
import {
  companionModuleAtom,
  companionTabAtom,
  guidePanelAtom,
  type Panel,
  lastSaveSyncAtom,
  saveRequestSeqAtom,
  saveReportAtom,
  saveBusyAtom,
  saveErrorAtom,
  plannerChecklistAtom,
  plannerHistoryAtom,
  plannerOverlayAtom,
  plannerReplayAtom,
  plannerTargetAtom,
  progressAtom,
  routeFiltersAtom,
  sidebarCollapsedAtom,
  spoilerShieldAtom,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomAtom,
  type CompanionTab,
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

const BADGE_ROUTE_ICON: Record<string, string> = {
  misae: 'misae',
  tomoyo: 'tomoyo',
  yukine: 'yukine',
  kyou: 'fujibayashi',
  ryou: 'fujibayashi',
  kappei: 'kappei',
  mei: 'sunohara',
  kotomi: 'kotomi',
  fuko: 'fuuko',
  nagisa: 'nagisa',
  koumura: 'nagisa',
  akio: 'after-story',
  yoshino: 'after-story',
  kouko: 'after-story',
  naoyuki: 'after-story',
  'naoyuki-minus': 'after-story',
  ushio: 'after-story',
}

function badgeRouteIcon(key: string): string {
  return BADGE_ROUTE_ICON[key] ?? 'public'
}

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

const LAST_PUBLIC_KEY = 'clannad:lastPublicSection'

// The two guide routes mount different components. Keep a single sequence across both.
const focusRequestAtom = atom<{ id: string; seq: number; mode: 'select' | 'jump' }>({
  id: '',
  seq: 0,
  mode: 'jump',
})

const visitedSectionsAtom = atom<Record<number, string>>({})
const suppressNodeDrawerAtom = atom<{ id: string; index: number } | null>(null)
const mobileCompanionBarAtom = atom(false)

function highlight(text: string, query: string) {
  const terms = query
    .trim()
    .split(/\s+/)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text
    .split(new RegExp('(' + terms.join('|') + ')', 'gi'))
    .map((part, i) =>
      i % 2 ? (
        <mark className="rounded-[2px] bg-amber-200/85 px-0.5 font-semibold text-[#1b2b3a]" key={i}>
          {part}
        </mark>
      ) : (
        part
      ),
    )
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
  const locationIndex = useLocation({ select: location => location.state.__TSR_index })
  const [visitedSections, setVisitedSections] = useAtom(visitedSectionsAtom)
  useEffect(() => {
    setVisitedSections(old => ({ ...old, [locationIndex]: data.sectionId }))
  }, [data.sectionId, locationIndex, setVisitedSections])

  const [zoom, setZoomAtom] = useAtom(zoomAtom)
  const [value, setValue] = useAtom(progressAtom)
  const [spoilerShield, setSpoilerShield] = useAtom(spoilerShieldAtom)
  const [storedFilters, setRouteFilters] = useAtom(routeFiltersAtom)
  const routeFilters = useMemo(() => storedFilters.filter(key => key !== 'not-triggered' &&
    coreValue(lang, 'badge.' + key + '.label')), [lang, storedFilters])
  const [sidebarCollapsed, setSidebarCollapsed] = useAtom(sidebarCollapsedAtom)
  const [companionTab, setCompanionTab] = useAtom(companionTabAtom)
  const [companion, setCompanion] = useAtom(companionModuleAtom)
  const [replayTarget, setReplayTarget] = useAtom(plannerReplayAtom)
  const [target, setTarget] = useAtom(plannerTargetAtom)
  const showReplay = !!target && replayTarget === target
  const [history, setHistory] = useAtom(plannerHistoryAtom)
  const [overlay, setOverlay] = useAtom(plannerOverlayAtom)
  const [, setChecklist] = useAtom(plannerChecklistAtom)

  const [search, setSearch] = useState('')
  const [panel, setPanel] = useAtom(guidePanelAtom)
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false)
  const [railPublicOpen, setRailPublicOpen] = useState(false)
  const [isMediumDesktop, setIsMediumDesktop] = useState(false)
  const [lastPublicSection, setLastPublicSection] = useState('')
  const [suppressedStep, setSuppressedStep] = useAtom(suppressNodeDrawerAtom)
  const [mobileBarOpen, setMobileBarOpen] = useAtom(mobileCompanionBarAtom)
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(() => new Set())
  const [afterBannerDismissed, setAfterBannerDismissed] = useState(false)
  const [afterChapterRevealed, setAfterChapterRevealed] = useState(false)
  const [companionError, setCompanionError] = useState(false)

  const menu = panel === 'menu'
  const companionOpen = panel === 'companion'
  const guideOpen = panel === 'help'
  const reading = useRef<HTMLDetailsElement>(null)
  const filterButtonRef = useRef<HTMLButtonElement>(null)
  const filterPopoverRef = useRef<HTMLDivElement>(null)
  const railButtonRef = useRef<HTMLButtonElement>(null)
  const railPopoverRef = useRef<HTMLDivElement>(null)
  const [filterPopoverPos, setFilterPopoverPos] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)
  const [loadedNodeIndex, setLoadedNodeIndex] = useState<{
    lang: Lang
    map: Map<string, { sectionId: string; text: string }>
  } | null>(null)
  const navRef = useRef<HTMLElement>(null)

  const [request, setRequest] = useAtom(focusRequestAtom)
  // Keep the previous card stable until the router commits the requested node.
  const [arrival, setArrival] = useState(request)
  if (request.id === focus && arrival !== request) setArrival(request)

  const [publicOpen, setPublicOpen] = useState(data.route === 'public')

  const sectionId = data.sectionId
  useEffect(() => {
    let current = true
    const key = LANG_KEY[lang]
    void activeOfflineWorker()
      .then((worker) => {
        if (!current || !worker) return
        const resources = performance.getEntriesByType('resource').map((entry) => entry.name)
        worker.postMessage({
          type: 'visit',
          lang: key,
          path: '/' + key + '/guide/' + sectionId,
          resources,
        })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [lang, sectionId])

  const activeRouteId = data.route
  useEffect(() => {
    setPublicOpen(activeRouteId === 'public')
  }, [activeRouteId])

  // Track last visited Common Route day in sessionStorage for "← 返回公共路线".
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      if (data.route === 'public') {
        window.sessionStorage.setItem(LAST_PUBLIC_KEY, data.sectionId)
        setLastPublicSection(data.sectionId)
      } else {
        const stored = window.sessionStorage.getItem(LAST_PUBLIC_KEY)
        setLastPublicSection(stored?.startsWith('public/') && sectionExists(stored) ? stored : '')
      }
    } catch {
      // Ignore storage access errors.
    }
  }, [data.route, data.sectionId])

  // Auto-collapse sidebar temporarily on 761–1120px when a right drawer opens.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 761px) and (max-width: 1120px)')
    const sync = () => setIsMediumDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Close popovers on outside click.
  useEffect(() => {
    if (!filterPopoverOpen && !railPublicOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const targetNode = event.target as Node | null
      if (
        filterPopoverOpen &&
        filterPopoverRef.current &&
        !filterPopoverRef.current.contains(targetNode) &&
        !filterButtonRef.current?.contains(targetNode)
      ) {
        setFilterPopoverOpen(false)
      }
      if (
        railPublicOpen &&
        railPopoverRef.current &&
        !railPopoverRef.current.contains(targetNode) &&
        !railButtonRef.current?.contains(targetNode)
      ) {
        setRailPublicOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [filterPopoverOpen, railPublicOpen])

  // Position the character filter popover relative to the viewport so it is never
  // clipped on mobile or trapped inside .book's container-type stacking context.
  useLayoutEffect(() => {
    if (!filterPopoverOpen) {
      setFilterPopoverPos(null)
      return
    }
    const updatePosition = () => {
      const button = filterButtonRef.current
      if (!button) return
      const rect = button.getBoundingClientRect()
      const width = Math.min(280, window.innerWidth - 16)
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
      const top = Math.min(rect.bottom + 6, window.innerHeight - 120)
      setFilterPopoverPos({ top, left, width })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [filterPopoverOpen])

  // Lazy-load node index whenever an active planner target needs a title and the
  // route loader did not include nodeIndex (no ?node= query parameter).
  useEffect(() => {
    if (!target) return
    if (nodeIndexData?.[target] || loadedNodeIndex?.lang === lang) return
    let active = true
    void loadNodeIndex(lang).then(
      (map) => {
        if (active) setLoadedNodeIndex({ lang, map })
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [target, lang, nodeIndexData, loadedNodeIndex])

  const [searchCache, setSearchCache] = useState<
    Partial<Record<Lang, Awaited<ReturnType<typeof loadSearch>>>>
  >({})
  const [failedSearchLang, setFailedSearchLang] = useState<Lang>()
  const [activeResult, setActiveResult] = useState(-1)
  useEffect(() => setActiveResult(-1), [lang, search])
  const searchInput = useRef<HTMLInputElement>(null)
  const searchList = useId()
  const hasQuery = !!search.trim()
  const searcher = searchCache[lang]

  const store = useStore()
  const [saveReport, setSaveReport] = useAtom(saveReportAtom)
  const [saveError, setSaveError] = useAtom(saveErrorAtom)
  const [saveBusy, setSaveBusy] = useAtom(saveBusyAtom)
  const [, setLastSync] = useAtom(lastSaveSyncAtom)

  const plan = useMemo(
    () => (target ? companion?.buildActivePlan(target, value, history, showReplay) : undefined),
    [companion, target, value, history, showReplay],
  )

  const ensureCompanionLoaded = useCallback(() => {
    if (companion) return
    setCompanionError(false)
    void import('./companion-panel').then(setCompanion, () => setCompanionError(true))
  }, [companion, setCompanion])

  useEffect(() => {
    if (target || companionOpen) ensureCompanionLoaded()
  }, [target, companionOpen, ensureCompanionLoaded])

  const clearSearch = useCallback(() => {
    setSearch('')
    setFailedSearchLang(undefined)
  }, [])

  const switchPanel = useCallback(
    (next: Panel) => {
      clearSearch()
      setFilterPopoverOpen(false)
      setRailPublicOpen(false)
      if (next !== 'reading' && reading.current) reading.current.open = false
      if (next === 'companion') setMobileBarOpen(false)
      if (next === null) {
        setSuppressedStep(null)
        setMobileBarOpen(false)
      }
      setPanel(next)
    },
    [clearSearch, setMobileBarOpen, setPanel, setSuppressedStep],
  )

  useEffect(() => {
    const reset = () => switchPanel(null)
    window.addEventListener('popstate', reset)
    window.addEventListener('hashchange', reset)
    return () => {
      window.removeEventListener('popstate', reset)
      window.removeEventListener('hashchange', reset)
    }
  }, [switchPanel])

  useEffect(() => () => {
    setPanel(old => old === 'reading' ? null : old)
  }, [sectionId, setPanel])

  const openCompanion = useCallback(
    (tab?: CompanionTab) => {
      if (tab) setCompanionTab(tab)
      if (companionOpen && (!tab || tab === companionTab)) {
        switchPanel(null)
        return
      }
      switchPanel('companion')
    },
    [companionOpen, companionTab, setCompanionTab, switchPanel],
  )

  function toggle(key: string) {
    setValue((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  }

  function replace(update: (old: string[]) => string[]) {
    setValue(update)
  }

  function resetAllProgress() {
    store.set(saveRequestSeqAtom, seq => seq + 1)
    setSaveBusy(false)
    setLastSync(null)
    setReplayTarget('')
    setValue([])
    setHistory({})
    setChecklist([])
    setSaveReport(null)
    setSaveError(false)
  }

  const setZoom = useCallback(
    (next: number) => {
      const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next * 100) / 100))
      setZoomAtom(clamped)
    },
    [setZoomAtom],
  )

  async function importSave(file: File) {
    const seq = store.get(saveRequestSeqAtom) + 1
    store.set(saveRequestSeqAtom, seq)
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
      const bytes = await file.arrayBuffer()
      if (store.get(saveRequestSeqAtom) !== seq) return
      const parsed = parseSaveBuffer(new Uint8Array(bytes))
      const report = describeSave(parsed)
      let sync: LoadedSaveReport['sync']
      if (!report.import.inspectOnly) {
        setValue(current => {
          const next = applySaveImport(current, report.import)
          sync = summarizeSaveSync(current, next, report.import)
          return next
        })
        if (sync?.orbsAfter !== undefined && sync.schoolClearsCount !== undefined && sync.clearedTotal !== undefined) {
          setLastSync({
            fileName: file.name,
            syncedAt: Date.now(),
            orbs: sync.orbsAfter,
            schoolClears: sync.schoolClearsCount,
          })
        }
      }
      setSaveReport({ ...report, fileName: file.name, sync })
    } catch {
      if (store.get(saveRequestSeqAtom) === seq) setSaveError(true)
    } finally {
      if (store.get(saveRequestSeqAtom) === seq) setSaveBusy(false)
    }
  }

  const currentSection = data.sectionId
  const nodeIndex = useMemo(() => {
    if (nodeIndexData) return new Map(Object.entries(nodeIndexData))
    if (loadedNodeIndex?.lang === lang) return loadedNodeIndex.map
    return new Map<string, { sectionId: string; text: string }>()
  }, [nodeIndexData, loadedNodeIndex, lang])
  const lookup = useCallback(
    (id: string | undefined, fallback = '') => coreValue(lang, id || '', fallback),
    [lang],
  )

  const revealAfter = data.sectionId === 'after-story' && afterChapterRevealed
  useEffect(() => {
    if (data.sectionId !== 'after-story') setAfterChapterRevealed(false)
  }, [data.sectionId])
  const effectiveSpoilerShield = spoilerShield && !revealAfter
  const shieldFor = useCallback((id: string) =>
    spoilerShield && !(revealAfter && data.nodes.some(node => node.id === id)),
  [spoilerShield, revealAfter, data.nodes])

  const badgeLabel = useCallback(
    (key: string, text: string) =>
      key === 'ushio' && effectiveSpoilerShield
        ? m.ui_spoiler_hidden_character({}, { locale: lang })
        : text,
    [effectiveSpoilerShield, lang],
  )

  const revealSpoiler = useCallback((id: string) => {
    setRevealedSpoilers((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }, [])

  const localizedText = useCallback(
    (node: GraphNode) =>
      maskNodeTitle(node.id, node.text, lang, effectiveSpoilerShield, revealedSpoilers),
    [lang, effectiveSpoilerShield, revealedSpoilers],
  )

  const jumpLabel = useCallback(
    (j: GraphNode['jumps'][number]) => {
      if (j.kind === 'menuReturn') return m.ui_chapter_return({}, { locale: lang })
      const retry = j.kind === 'retry' && data.nodes.find(node => node.id === j.target.nodeId)
      return retry ? retry.text : jumpTargetTitle(j.target.sectionId, lang)
    },
    [data, lang],
  )

  function jumpToNode(section: string, id: string, mode: 'jump' | 'select' = 'jump') {
    switchPanel(null)
    if (section === 'guide') {
      setPanel('help')
      return
    }
    setRequest((old) => ({ id, seq: old.seq + 1, mode }))
    if (section === currentSection && id === focus) return
    void navigate({ ...sectionLink(section, lang), search: { node: id }, resetScroll: false })
  }

  function jumpToStep(section: string, id: string) {
    const isMobile =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches
    setSuppressedStep({ id, index: locationIndex + (section === currentSection && id === focus ? 0 : 1) })
    if (isMobile) {
      setPanel(null)
      setMobileBarOpen(true)
    }
    setRequest((old) => ({ id, seq: old.seq + 1, mode: 'jump' }))
    if (section === currentSection && id === focus) return
    void navigate({ ...sectionLink(section, lang), search: { node: id }, resetScroll: false })
  }

  function navigateNode(nodeId: string) {
    const dest = nodeIndex.get(nodeId)
    if (dest) jumpToNode(dest.sectionId, nodeId)
  }

  const n = data.nodes.find((node) => node.id === focus)
  const atStep = suppressedStep?.id === focus && suppressedStep.index === locationIndex
  const nodeDrawerOpen = !panel && !hasQuery && Boolean(n) && !atStep

  const close = useCallback(() => {
    if (panel) {
      switchPanel(null)
    } else if (focus) {
      setSuppressedStep(null)
      void navigate({ ...sectionLink(currentSection, lang), search: {}, resetScroll: false })
    }
  }, [panel, switchPanel, focus, currentSection, lang, navigate, setSuppressedStep])

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k' && !guideOpen) {
        e.preventDefault()
        setFilterPopoverOpen(false)
        setRailPublicOpen(false)
        searchInput.current?.focus()
        searchInput.current?.select()
      }
      if (e.key === 'Escape' && !guideOpen) {
        if (e.target instanceof HTMLSelectElement && CSS.supports('selector(:open)') && e.target.matches(':open')) return
        if (filterPopoverOpen) {
          setFilterPopoverOpen(false)
          filterButtonRef.current?.focus()
        } else if (railPublicOpen) {
          setRailPublicOpen(false)
          railButtonRef.current?.focus()
        } else if (hasQuery) clearSearch()
        else if (panel || nodeDrawerOpen) close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [
    clearSearch,
    close,
    guideOpen,
    panel,
    nodeDrawerOpen,
    hasQuery,
    filterPopoverOpen,
    railPublicOpen,
  ])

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
  const sourceOwner = n?.conditionRef ? n : parentCondition
  const sourceLabel = chapter.nodes.find(node => node.id === sourceOwner?.id)?.groups.find(group => group.kind === 'source')?.label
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
  const met = useMemo(() => metNodeIds(data.nodes, value), [data, value])
  const orbCount = countOrbs(value)
  const branch = manifest.routes.find((r) => r.id === data.route)

  // Chapter header typography: real route name as H1 on single-section personal routes
  // with calibrated localized era/date eyebrow; zero English subtitle on non-EN locales.
  const isSingleSectionRoute = Boolean(branch && branch.sections.length === 1)
  const localizedRouteName = routeLabel(lang, data.route)
  const chapterHeading = isSingleSectionRoute ? localizedRouteName : data.title
  const chapterEyebrow = useMemo(() => {
    const loc = { locale: lang }
    if (data.route === 'after-story') return m.ui_route_era_after({}, loc)
    if (isSingleSectionRoute) {
      const era = m.ui_route_era_school({}, loc)
      if (data.title && data.title !== localizedRouteName) return `${era} · ${data.title}`
      return era
    }
    return localizedRouteName
  }, [data.route, data.title, isSingleSectionRoute, lang, localizedRouteName])

  // Cross-page multi-select character filter options (current chapter + any cross-chapter selected keys).
  const namedBlocks = data.subgraphs.filter(block => block.label && !/^[A-Za-z]$/.test(block.label.trim()))
  const chapterBadgeKeys = useMemo(() => {
    const keys = new Map<string, string>()
    for (const node of data.nodes) {
      for (const badge of node.routeBadges ?? []) {
        if (badge.effect !== 'untrigger' && badge.key && !keys.has(badge.key)) keys.set(badge.key, badge.label)
      }
    }
    return keys
  }, [data])

  const routeFilterOptions = useMemo(() => {
    const merged = new Map(chapterBadgeKeys)
    for (const key of routeFilters) {
      if (!merged.has(key)) merged.set(key, coreValue(lang, 'badge.' + key + '.label', key))
    }
    for (const [key, text] of merged) merged.set(key, badgeLabel(key, text))
    return [...merged.entries()].sort((a, b) => a[1].localeCompare(b[1], lang))
  }, [chapterBadgeKeys, routeFilters, lang, badgeLabel])

  const hasFilterMatchOnPage = useMemo(
    () =>
      routeFilters.length > 0 &&
      routeFilters.some((key) => chapterBadgeKeys.has(key)),
    [routeFilters, chapterBadgeKeys],
  )

  const toggleRouteFilter = (key: string) => {
    setRouteFilters(
      routeFilters.includes(key) ? routeFilters.filter((item) => item !== key) : [...routeFilters, key],
    )
  }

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
  const order = selectedMenus.flatMap(menu => menu.choices.map(choice => choice.nodeId))
  const pathOptionGroups = [...(optionAttribution.pathGroupsByParent.get(focus) ?? [])]
  if (pathOptionGroups.every(group => group.choices.length === 1)) {
    pathOptionGroups.sort((a, b) => order.indexOf(a.choices[0].ref?.nodeId) - order.indexOf(b.choices[0].ref?.nodeId))
  }
  const destination = (id: string, exit: boolean) => {
    const dest = nodeIndex.get(id)
    if (!dest) return m.ui_choice_target({}, locale)
    const title = maskNodeTitle(id, dest.text, lang, shieldFor(id), revealedSpoilers)
    if (exit) return m.ui_continue_to({}, locale) + ' · ' + title
    return dest.sectionId === currentSection ? m.ui_choice_target({}, locale)
      : m.ui_go_to({ target: jumpTargetTitle(dest.sectionId, lang) + ' · ' + title }, locale)
  }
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
      if (kind === 'retry' || kind === 'conditional-retry') return { menu, kind, trigger: choice?.outcome?.text }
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
    const next =
      e.key === 'ArrowDown'
        ? (activeResult + 1) % results.length
        : activeResult <= 0
          ? results.length - 1
          : Math.min(activeResult - 1, results.length - 1)
    setActiveResult(next)
    document.getElementById(searchList + '-' + next)?.scrollIntoView({ block: 'nearest' })
  }

  const langParams = { lang: LANG_KEY[lang] }
  const locale = { locale: lang }

  const hasRightDrawer = companionOpen || nodeDrawerOpen
  const effectiveSidebarCollapsed =
    hydrated && (sidebarCollapsed || (isMediumDesktop && hasRightDrawer))
  const showMiniRail = effectiveSidebarCollapsed && !menu

  useLayoutEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
    active?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    if (menu) active?.focus({ preventScroll: true })
  }, [currentSection, menu, showMiniRail, publicOpen])

  useLayoutEffect(() => {
    if (!railPublicOpen || !showMiniRail) return
    const button = railButtonRef.current!
    const popover = railPopoverRef.current!
    const chapter = document.querySelector('.chapter')!
    const position = () => {
      const rect = button.getBoundingClientRect()
      const top = Math.max(rect.bottom, chapter.getBoundingClientRect().bottom) + 6
      Object.assign(popover.style, { top: top + 'px', left: rect.right + 10 + 'px', maxHeight: 'calc(100dvh - ' + (top + 8) + 'px)' })
    }
    const observer = new ResizeObserver(position)
    observer.observe(chapter)
    observer.observe(button)
    position()
    popover.querySelector('a')?.focus({ preventScroll: true })
    window.addEventListener('scroll', position, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
    }
  }, [railPublicOpen, showMiniRail])

  const filterVisible = filterPopoverOpen && !!filterPopoverPos
  useLayoutEffect(() => {
    if (filterVisible) filterPopoverRef.current?.focus({ preventScroll: true })
  }, [filterVisible])

  useLayoutEffect(() => {
    if (!menu) return
    const opener = document.querySelector<HTMLElement>('.mast .menu')
    return () => opener?.focus({ preventScroll: true })
  }, [menu])

  const activeTargetTitle = useMemo(() => {
    if (!target) return ''
    const raw =
      nodeIndex.get(target)?.text ||
      data.nodes.find((node) => node.id === target)?.text ||
      target
    return maskNodeTitle(target, raw, lang, shieldFor(target), revealedSpoilers)
  }, [target, nodeIndex, data.nodes, lang, shieldFor, revealedSpoilers])

  const publicRoute = manifest.routes.find((r) => r.id === 'public')
  const returnPublicSection = lastPublicSection || 'public/apr-14'
  const canBack = hydrated && canGoBack &&
    (data.route === 'public' || visitedSections[locationIndex - 1] !== returnPublicSection)
  const returnPublicLabel =
    data.route === 'after-story'
      ? m.ui_return_school({}, locale)
      : lastPublicSection
        ? m.ui_return_public_day(
            { day: coreValue(lang, 'section.' + lastPublicSection + '.title', lastPublicSection) },
            locale,
          )
        : m.ui_return_public({}, locale)

  const nodeEndingMeta = n ? getEndingMeta(n.id, lang) : undefined
  const nodeSpoilerMasked = n
    ? isSpoilerMaskedTitle(n.id, effectiveSpoilerShield, revealedSpoilers)
    : false
  const nodeSpoilerNoteMasked = Boolean(
    n &&
      nodeEndingMeta?.spoilerNote &&
      effectiveSpoilerShield &&
      !revealedSpoilers.has(n.id),
  )

  return (
    <div
      className={cn(
        'app grid h-dvh grid-rows-[56px_minmax(0,1fr)] has-[.drawer]:min-[761px]:[&>.book]:mr-[min(372px,34vw)] guide-mobile:grid-cols-[minmax(0,1fr)] guide-mobile:grid-rows-[auto_minmax(0,1fr)]',
        effectiveSidebarCollapsed
          ? 'grid-cols-[52px_minmax(0,1fr)]'
          : 'grid-cols-[272px_minmax(0,1fr)]',
      )}
      data-sidebar-collapsed={effectiveSidebarCollapsed ? 'true' : 'false'}
    >
      <a
        className="skip-link fixed top-2 left-2 z-50 -translate-y-[200%] rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm font-medium text-[var(--ink-primary)] no-underline shadow-md focus:translate-y-0"
        href="#main"
      >
        {m.ui_skip({}, locale)}
      </a>

      {/* Unified Guide Header: 2 rows max on mobile (Row 1: Menu + Brand + 4 compact controls; Row 2: Search) */}
      <header className="mast relative z-[4] has-[.results]:z-[15] col-span-full flex items-center gap-2.5 border-b border-[var(--border-soft)] bg-[var(--bg-mast)] px-4 pt-[2px] text-[var(--ink-primary)] shadow-[0_1px_8px_rgba(27,43,58,0.05)] backdrop-blur-md guide-mobile:flex-wrap guide-mobile:gap-x-1.5 guide-mobile:gap-y-1.5 guide-mobile:px-2.5 guide-mobile:py-1.5">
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
          <span className="guide-mobile:sr-only">{m.ui_menu({}, locale)}</span>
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
            {m.ui_site_about_nav({}, locale)}
          </Link>
        </nav>

        <div
          className="search relative ml-auto w-[min(280px,26vw)] max-[1023px]:w-[min(260px,32vw)] guide-mobile:order-10 guide-mobile:ml-0 guide-mobile:w-full guide-mobile:min-w-0 guide-mobile:flex-[1_1_100%]"
          role="search"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) clearSearch()
          }}
          onMouseDown={(event) => {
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
            className="h-8 w-full rounded-lg border border-[var(--border-soft)] bg-[#f4f8fc] py-1 pr-7 pl-8 text-[0.83rem] text-[var(--ink-primary)] transition-colors placeholder:text-[var(--ink-muted)] hover:border-[var(--border-strong)] focus:border-[var(--accent-sky)] focus:bg-white guide-mobile:h-9 guide-mobile:text-[0.84rem]"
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
            onFocus={() => {
              setFilterPopoverOpen(false)
              setRailPublicOpen(false)
            }}
            onChange={(e) => {
              setFilterPopoverOpen(false)
              setRailPublicOpen(false)
              if (panel) switchPanel(null)
              setSearch(e.target.value)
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
                {results.map((r, index) => {
                  const masked = isSpoilerMaskedTitle(r.nodeId, shieldFor(r.nodeId), revealedSpoilers)
                  const safeTitle = (id: string | undefined, text?: string) =>
                    id && text ? maskNodeTitle(id, text, lang, shieldFor(id), revealedSpoilers) : text
                  const titleText = safeTitle(r.nodeId, r.text)!
                  const snippet = r.sourceBadgeKey === 'ushio' && shieldFor(r.nodeId)
                    ? m.ui_spoiler_hidden_character({}, locale)
                    : safeTitle(r.sourceNodeId, r.snippet)
                  return (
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
                      <span className="result-text line-clamp-2 font-medium">
                        {masked ? titleText : highlight(titleText, search)}
                      </span>
                      <small className="result-context mt-0.5 block text-[0.72rem] text-muted-foreground">
                        <span className="mr-1 rounded bg-sky-100 px-1 text-sky-900">
                          {kindLabel(lang, r.kind)}
                        </span>
                        {[
                          r.routeLabel,
                          safeTitle(r.dateNodeId, r.date ?? r.sectionTitle),
                          safeTitle(r.parentNodeId, r.parent),
                        ]
                          .filter((part, idx, ctx) => part && ctx.indexOf(part) === idx)
                          .join(' · ')}
                      </small>
                      {snippet && !masked && (
                        <span className="result-snippet mt-0.5 line-clamp-2 text-[0.76rem] text-[var(--ink-secondary)]">
                          {highlight(snippet, search)}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* 4 compact header controls on the right */}
        <Button
          variant="mast"
          size="sm"
          className={cn(
            'spoiler-btn mast-btn mast-icon-btn whitespace-nowrap guide-mobile:h-8 guide-mobile:w-8 guide-mobile:p-0',
            spoilerShield && 'border-[#9ed0b3] bg-[#effaf3] text-[#1b4f34]',
          )}
          title={
            spoilerShield
              ? m.ui_spoiler_shield_on({}, locale)
              : m.ui_spoiler_shield_off({}, locale)
          }
          aria-pressed={spoilerShield}
          aria-label={m.ui_spoiler_shield({}, locale)}
          onClick={() => {
            setSpoilerShield((old) => {
              const next = !old
              if (next) {
                setRevealedSpoilers(new Set())
                setAfterChapterRevealed(false)
              }
              return next
            })
          }}
        >
          {spoilerShield ? (
            <Shield size={15} strokeWidth={2} aria-hidden="true" />
          ) : (
            <ShieldOff size={15} strokeWidth={2} aria-hidden="true" />
          )}
          <span className="guide-mobile:sr-only">{m.ui_spoiler_shield({}, locale)}</span>
        </Button>

        <GuideDialog open={guideOpen} onOpenChange={open => switchPanel(open ? 'help' : null)} lang={lang}>
          <Button
            variant="mast"
            size="sm"
            className="guide-help-btn mast-btn mast-icon-btn whitespace-nowrap guide-mobile:h-8 guide-mobile:w-8 guide-mobile:p-0"
            title={m.ui_guide_overlay_btn({}, locale)}
            aria-expanded={guideOpen}
            aria-haspopup="dialog"
          >
            <CircleHelp size={15} strokeWidth={2} aria-hidden="true" />
            <span className="guide-mobile:sr-only">{m.ui_guide_overlay_btn({}, locale)}</span>
          </Button>
        </GuideDialog>

        <LocaleSwitcher lang={lang} />

        <Button
          variant="mast"
          size="sm"
          className="companion-btn mast-btn relative whitespace-nowrap guide-mobile:h-8 guide-mobile:px-2"
          title={m.ui_companion_title({}, locale)}
          aria-expanded={companionOpen}
          aria-haspopup="dialog"
          aria-label={m.ui_companion_btn_aria({ count: orbCount }, locale)}
          onClick={() => openCompanion()}
        >
          <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums text-[#9c6510]">
            <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>{orbCount}</span>
            <span className="companion-orb-cap">/13</span>
          </span>
          <span className="companion-short hidden">{m.ui_plan_short({}, locale)}</span>
          <span className="companion-label guide-mobile:sr-only">
            {m.ui_companion_title({}, locale)}
          </span>
          {Boolean(target && overlay) && (
            <span
              className="companion-active-dot pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-emerald-500 ring-2 ring-white"
              aria-hidden="true"
            />
          )}
        </Button>
      </header>

      {menu && (
        <div
          className="fixed inset-0 z-[15] hidden bg-[#172635]/35 backdrop-blur-[1px] guide-mobile:block"
          aria-hidden="true"
          onClick={() => switchPanel(null)}
        />
      )}

      {/* Left Route Sidebar: full 272px OR collapsed 52px desktop icon mini-rail */}
      <aside ref={navRef}
        className={cn(
          'nav relative flex flex-col gap-0.5 overflow-x-hidden overflow-y-auto border-r border-[var(--border-soft)] bg-[var(--bg-sidebar)] py-3.5 guide-mobile:hidden',
          showMiniRail ? 'items-center px-1.5' : 'px-2.5',
          menu &&
            'open guide-mobile:fixed guide-mobile:inset-y-0 guide-mobile:left-0 guide-mobile:z-[20] guide-mobile:flex guide-mobile:w-[min(82vw,286px)] guide-mobile:items-stretch guide-mobile:px-2.5 guide-mobile:shadow-[8px_0_32px_rgba(23,38,53,0.22)]',
        )}
        aria-label={m.ui_routes({}, locale)}
      >
        <div
          className={cn(
            'mb-1.5 flex items-center',
            showMiniRail ? 'justify-center' : 'justify-between px-2',
          )}
        >
          {!showMiniRail && (
            <h2 className="m-0 text-[0.7rem] font-semibold tracking-[0.16em] uppercase text-[var(--ink-muted)]">
              {m.ui_routes({}, locale)}
            </h2>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="sidebar-collapse-btn hidden h-7 w-7 p-0 text-muted-foreground hover:bg-[#e4edf6] hover:text-[var(--ink-primary)] min-[761px]:inline-flex"
            aria-expanded={!effectiveSidebarCollapsed}
            aria-label={
              effectiveSidebarCollapsed
                ? m.ui_sidebar_expand({}, locale)
                : m.ui_sidebar_collapse({}, locale)
            }
            title={
              effectiveSidebarCollapsed
                ? m.ui_sidebar_expand({}, locale)
                : m.ui_sidebar_collapse({}, locale)
            }
            onClick={() => {
              setRailPublicOpen(false)
              if (effectiveSidebarCollapsed) {
                setSidebarCollapsed(false)
                if (isMediumDesktop && hasRightDrawer) {
                  switchPanel(null)
                  if (focus) void navigate({ ...sectionLink(currentSection, lang), search: {}, resetScroll: false })
                }
              } else {
                setSidebarCollapsed(true)
              }
            }}
          >
            {effectiveSidebarCollapsed ? (
              <PanelLeftOpen size={15} strokeWidth={2} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={15} strokeWidth={2} aria-hidden="true" />
            )}
          </Button>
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

        {showMiniRail ? (
          /* 52px desktop icon mini-rail */
          <div className="flex w-full flex-col items-center gap-1">
            {manifest.routes.map((r) => {
              const isCurrentRoute = r.id === data.route
              if (r.sections.length === 1) {
                return (
                  <Link
                    key={r.id}
                    {...sectionLink(r.sections[0].sectionId, lang)}
                    title={lookup(r.labelId, r.label)}
                    aria-label={lookup(r.labelId, r.label)}
                    aria-current={isCurrentRoute ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-9 w-9 items-center justify-center rounded-lg no-underline transition-colors',
                      isCurrentRoute
                        ? 'bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)] shadow-[inset_0_0_0_1px_var(--accent-sky-border)]'
                        : 'text-[var(--ink-primary)] hover:bg-[#e8f0f8]',
                    )}
                    resetScroll={false}
                    onClick={() => switchPanel(null)}
                  >
                    <RouteIcon routeId={r.id} size={19} />
                  </Link>
                )
              }
              return (
                <button
                  ref={railButtonRef}
                  key={r.id}
                  type="button"
                  title={lookup(r.labelId, r.label)}
                  aria-label={lookup(r.labelId, r.label)}
                  aria-expanded={railPublicOpen}
                  aria-haspopup="dialog"
                  className={cn(
                    'rail-public-btn inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border-0 transition-colors',
                    isCurrentRoute || railPublicOpen
                      ? 'bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)] shadow-[inset_0_0_0_1px_var(--accent-sky-border)]'
                      : 'bg-transparent text-[var(--ink-primary)] hover:bg-[#e8f0f8]',
                  )}
                  onClick={() => setRailPublicOpen((old) => !old)}
                >
                  <RouteIcon routeId={r.id} size={19} />
                </button>
              )
            })}
          </div>
        ) : (
          /* Full route sidebar */
          <>
            {manifest.routes.map((r, index) => {
              if (r.sections.length === 1) {
                const isCurrent = r.sections[0].sectionId === currentSection
                return (
                  <Fragment key={r.id}>
                    {(index === 1 || r.id === 'after-story') && (
                      <h3 className="mt-2 border-t px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                        {(index === 1 ? m.ui_personal_routes : m.ui_part_two)({}, locale)}
                      </h3>
                    )}
                    <Link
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
                      {r.id === 'gunfight' && <small className="ml-auto shrink-0 text-muted-foreground">{m.ui_side_arc({}, locale)}</small>}
                    </Link>
                  </Fragment>
                )
              }
              const isGroupOpen = publicOpen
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
                    onClick={() => setPublicOpen(old => !old)}
                  >
                    <RouteIcon routeId={r.id} size={18} className="shrink-0" />
                    <span className="min-w-0">{lookup(r.labelId, r.label)}</span>
                    <span className="ml-auto rounded-full bg-[#e4edf6] px-1.5 py-px text-[10px] font-medium text-[var(--ink-secondary)]">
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
                  {m.ui_site_about_nav({}, locale)}
                </Link>
              </div>
            </div>
          </>
        )}
      </aside>

      {/* Floating Common Route Day Popover for 52px Mini-Rail */}
      {showMiniRail && railPublicOpen && publicRoute && (
        <div
          ref={railPopoverRef}
          className="rail-public-popover fixed z-[25] w-[200px] overflow-auto rounded-xl border border-[var(--border-strong)] bg-white p-2 shadow-[0_12px_32px_rgba(27,43,58,0.16)] guide-mobile:hidden"
          role="dialog"
          aria-label={lookup(publicRoute.labelId, publicRoute.label)}
        >
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
              <RouteIcon routeId="public" size={14} />
              <span>{lookup(publicRoute.labelId, publicRoute.label)}</span>
            </span>
            <button
              type="button"
              aria-label={m.ui_close({}, locale)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted"
              onClick={() => {
                setRailPublicOpen(false)
                railButtonRef.current?.focus()
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-col gap-0.5">
            {publicRoute.sections.map((s) => {
              const isCurrent = s.sectionId === currentSection
              return (
                <Link
                  key={s.sectionId}
                  {...sectionLink(s.sectionId, lang)}
                  className={cn(
                    'block rounded-md px-2.5 py-1.5 text-xs no-underline transition-colors',
                    isCurrent
                      ? 'bg-[var(--accent-sky-soft)] font-semibold text-[var(--accent-sky-deep)]'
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
        </div>
      )}

      <main className="book flex min-h-0 min-w-0 flex-col" id="main">
        {/* Chapter Header — aligned eyebrow, real localized H1, flat clean tools, permanent return button */}
        <div className="chapter-header relative shrink-0">
          <div className="chapter rapeseed-banner flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-soft)] px-6 py-2.5 guide-mobile:gap-1 guide-mobile:px-2.5 guide-mobile:py-1.5">
            <div className="chapter-title min-w-0 shrink-0 max-w-full">
              {chapterEyebrow !== chapterHeading && (
                <small className="chapter-eyebrow inline-flex items-center gap-1.5 text-[0.75rem] leading-none font-medium tracking-[0.02em] text-[var(--ink-muted)] guide-mobile:text-[11px]">
                  {branch && <RouteIcon routeId={branch.id} size={15} className="shrink-0" />}
                  <span>{chapterEyebrow}</span>
                </small>
              )}
              <h1 className="my-0.5 text-[clamp(1.2rem,2vw,1.55rem)] leading-[1.22] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                {chapterHeading}
              </h1>
            </div>

            <div className="tools flex flex-wrap items-center gap-2">
              {/* Permanent Return to Common Route / School Life link on personal routes */}
              {data.route !== 'public' && (
                <Link
                  {...sectionLink(returnPublicSection, lang)}
                  resetScroll={false}
                  onClick={() => switchPanel(null)}
                  className="return-public-link inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-soft)] bg-white/92 px-2.5 text-xs font-medium text-[var(--ink-secondary)] no-underline shadow-2xs transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)] hover:text-[var(--accent-sky-deep)]"
                >
                  <ArrowLeft size={13} strokeWidth={2} aria-hidden="true" />
                  <span className="max-[359px]:sr-only">{returnPublicLabel}</span>
                  <span className="hidden max-[359px]:inline" aria-hidden="true">
                    {coreValue(lang, 'section.' + returnPublicSection + '.title', returnPublicLabel)}
                  </span>
                </Link>
              )}

              <ChapterReading
                key={currentSection}
                chapter={chapter}
                spoilerShield={spoilerShield}
                detailsRef={reading}
                badgeLabel={badgeLabel}
                maskTitle={(id, title) =>
                  maskNodeTitle(id, title, lang, shieldFor(id), revealedSpoilers)
                }
                onJump={jumpToNode}
                onToggle={(open) => {
                  if (open) switchPanel('reading')
                  else setPanel((old) => (old === 'reading' ? null : old))
                }}
              />

              {/* Independent emerald Target Path status pill */}
              {overlay && plan?.overlay && target && (
                <div className="planner-target-pill inline-flex h-8 items-center overflow-hidden rounded-lg border border-[#8fc9ab] bg-[#ebf8f1] text-xs font-semibold text-[#1b5a3c] shadow-2xs">
                  <button
                    type="button"
                    className="inline-flex h-full items-center gap-1.5 border-0 bg-transparent px-2.5 text-inherit hover:bg-[#ddf2e6]"
                    onClick={() => openCompanion('plan')}
                  >
                    <Target size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span className="max-w-[14rem] truncate">
                      {m.ui_target_path_pill({ target: activeTargetTitle }, locale)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="planner-clear-overlay inline-flex h-full items-center justify-center border-0 border-l border-[#a8d8be] bg-transparent px-1.5 text-inherit hover:bg-[#d2ecde]"
                    aria-label={m.ui_plan_clear_overlay({}, locale)}
                    title={m.ui_plan_clear_overlay({}, locale)}
                    onClick={() => setOverlay(false)}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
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

              {/* Cross-page Multi-Select Character Filter trigger */}
              {(routeFilterOptions.length > 0 || routeFilters.length > 0) && (
                <div className="relative max-w-full min-w-0">
                  <Button
                    ref={filterButtonRef}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hydrated}
                    aria-expanded={filterPopoverOpen}
                    aria-haspopup="dialog"
                    className={cn(
                      'char-filter-btn h-8 max-w-full min-w-0 gap-1.5 text-xs',
                      routeFilters.length > 0 &&
                        hasFilterMatchOnPage &&
                        'border-[var(--accent-sky)] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)]',
                      routeFilters.length > 0 &&
                        !hasFilterMatchOnPage &&
                        'border-[#d9c48c] bg-[#fffaf0] text-[#7a5414]',
                    )}
                    onClick={() => setFilterPopoverOpen((old) => !old)}
                  >
                    <Filter size={13} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {routeFilters.length === 0
                        ? m.ui_char_filter({}, locale)
                        : hasFilterMatchOnPage
                          ? m.ui_char_filter_selected({ count: routeFilters.length }, locale)
                          : m.ui_char_filter_no_match({ count: routeFilters.length }, locale)}
                    </span>
                  </Button>
                </div>
              )}

              {namedBlocks.length > 0 && (
                <NativeSelect
                  aria-label={m.ui_jump_block_aria({}, locale)}
                  value=""
                  disabled={!hydrated}
                  onChange={(e) => jumpToNode(data.sectionId, e.target.value)}
                >
                  <option value="">{m.ui_jump_block({}, locale)}</option>
                  {namedBlocks.map((b) => (
                    <option key={b.boardId} value={b.members[0]}>
                      {b.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
          </div>

          {/* Soft dismissible Spoiler Shield banner on AFTER STORY */}
          {data.sectionId === 'after-story' &&
            spoilerShield &&
            !afterBannerDismissed && (
              <div
                className="spoiler-banner flex items-start gap-2 border-b border-[#d4e3f0] bg-[#f3f8fd] px-6 py-1.5 text-xs text-[var(--ink-secondary)] guide-mobile:px-3.5"
                role="region"
                aria-label={m.ui_spoiler_shield({}, locale)}
              >
                <span className="flex flex-1 flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <Shield size={13} className="shrink-0 text-[var(--accent-sky)]" aria-hidden="true" />
                    <span>{afterChapterRevealed ? 'AFTER STORY' : m.ui_spoiler_banner_after({}, locale)}</span>
                  </span>
                  <button
                    type="button"
                    className="rounded-md border border-[var(--accent-sky-border)] bg-white px-2 py-0.5 text-xs font-medium text-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-soft)]"
                    onClick={() => setAfterChapterRevealed(old => !old)}
                  >
                    {(afterChapterRevealed ? m.ui_spoiler_rehide : m.ui_spoiler_banner_reveal)({}, locale)}
                  </button>
                </span>
                <button
                  type="button"
                  hidden={afterChapterRevealed}
                  aria-label={m.ui_spoiler_banner_dismiss({}, locale)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-white/70"
                  onClick={() => setAfterBannerDismissed(true)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}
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
          filters={routeFilters}
          visited={value}
          met={met}
          onJump={(j) => jumpToNode(j.target.sectionId, j.target.nodeId)}
          jumpLabel={jumpLabel}
          onConditionRef={(ref) => jumpToNode(ref.sectionId, ref.nodeId)}
          conditionRefLabel={conditionRefLabel}
          badgeLabel={badgeLabel}
          textOf={localizedText}
          lang={lang}
          overlay={overlay ? plan?.overlay : undefined}
        />
      </main>

      {/* Viewport-clamped Character Filter popover (outside .book to escape container-type stacking context) */}
      {filterPopoverOpen && filterPopoverPos && (
        <div
          ref={filterPopoverRef}
          tabIndex={-1}
          role="dialog"
          aria-label={m.ui_char_filter({}, locale)}
          style={{
            top: filterPopoverPos.top,
            left: filterPopoverPos.left,
            width: filterPopoverPos.width,
          }}
          className="char-filter-popover fixed z-[30] max-h-[calc(100dvh-120px)] overflow-auto rounded-xl border border-[var(--border-strong)] bg-white p-2.5 shadow-[0_14px_34px_rgba(27,43,58,0.16)]"
        >
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-1.5">
            <span className="text-xs font-semibold text-[var(--ink-primary)]">
              {m.ui_char_filter({}, locale)}
            </span>
            {routeFilters.length > 0 && (
              <button
                type="button"
                className="char-filter-clear rounded px-1.5 py-0.5 text-xs font-medium text-[var(--accent-sky-deep)] hover:bg-[var(--accent-sky-soft)]"
                onClick={() => setRouteFilters([])}
              >
                {m.ui_char_filter_clear({}, locale)}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {routeFilters.some(key => !chapterBadgeKeys.has(key)) && (
              <p className="w-full text-xs text-muted-foreground">{m.ui_other_chips({}, locale)}</p>
            )}
            {routeFilterOptions.map(([key, label]) => {
              const selected = routeFilters.includes(key)
              const presentOnPage = chapterBadgeKeys.has(key)
              return (
                <button
                  key={key}
                  type="button"
                  data-filter-key={key}
                  aria-pressed={selected}
                  onClick={() => toggleRouteFilter(key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                    selected
                      ? 'border-[var(--accent-sky)] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-deep)]'
                      : 'border-[var(--border-soft)] bg-white text-[var(--ink-secondary)] hover:border-[var(--accent-sky-border)] hover:bg-[#f6fafe]',
                    !presentOnPage && 'border-dashed opacity-75',
                  )}
                >
                  <RouteIcon routeId={badgeRouteIcon(key)} size={13} className="shrink-0" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Mobile Slim Bottom Bar when Companion collapsed after clicking a step */}
      {mobileBarOpen && atStep && !panel && !nodeDrawerOpen && target && (
        <div className="mobile-companion-bar fixed inset-x-0 bottom-0 z-[12] hidden items-center justify-between gap-2 border-t border-[var(--border-strong)] bg-white/96 px-3.5 py-2.5 shadow-[0_-6px_22px_rgba(27,43,58,0.12)] backdrop-blur-md guide-mobile:flex">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left text-xs font-semibold text-[var(--ink-primary)]"
            onClick={() => {
              setMobileBarOpen(false)
              openCompanion('plan')
            }}
          >
            <Target size={14} className="shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="min-w-0 truncate">{activeTargetTitle}</span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-sky-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-sky-deep)]">
              <span>{m.ui_companion_expand_checklist({}, locale)}</span>
              <ChevronUp size={13} aria-hidden="true" />
            </span>
          </button>
          <button
            type="button"
            aria-label={m.ui_close({}, locale)}
            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted"
            onClick={() => setMobileBarOpen(false)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Unified Right-Side Player Companion Drawer */}
      {companionOpen && (
        <SideSheet
          key="companion"
          label={m.ui_companion_title({}, locale)}
          closeLabel={m.ui_close({}, locale)}
          onClose={close}
        >
          {companion ? (
            <companion.CompanionPanel
              lang={lang}
              tab={companionTab}
              onTabChange={setCompanionTab}
              focus={focus}
              target={target}
              onTarget={(id) => {
                if (id !== target) setReplayTarget('')
                setTarget(id)
                setOverlay(true)
              }}
              plan={plan}
              progress={value}
              visitedCount={visitedCount(value, nodeIndex)}
              orbCount={orbCount}
              onOrbCountChange={(next) => replace((old) => setOrbCount(old, next))}
              marks={marks}
              onToggle={(key) => setValue(old => companion.toggleProgress(old, key))}
              onResetProgress={resetAllProgress}
              history={history}
              onHistory={setHistory}
              onJumpStep={jumpToStep}
              overlay={overlay}
              onOverlay={setOverlay}
              spoilerShield={spoilerShield}
              revealAfter={revealAfter}
              revealedSpoilers={revealedSpoilers}
              onRevealSpoiler={revealSpoiler}
              saveBusy={saveBusy}
              saveError={saveError}
              saveReport={saveReport}
              onImportSave={importSave}
              initialNodeIndex={nodeIndex.size > 0 ? nodeIndex : undefined}
            />
          ) : (
            <ProgressPanel
              lang={lang}
              tab={companionTab}
              onTabChange={setCompanionTab}
              progress={value}
              visitedCount={visitedCount(value, nodeIndex)}
              orbCount={orbCount}
              onOrbCountChange={(next) => replace((old) => setOrbCount(old, next))}
              marks={marks}
              onToggle={toggle}
              onResetProgress={resetAllProgress}
              saveBusy={saveBusy}
              saveError={saveError}
              saveReport={saveReport}
              onImportSave={importSave}
            >
              {companionError ? (
                <>
                  <p role="alert" className="m-0 text-xs text-rose-800">
                    {m.ui_planner_offline({}, locale)}
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={ensureCompanionLoaded}>
                    {m.ui_planner_retry({}, locale)}
                  </Button>
                </>
              ) : (
                <p role="status">{m.ui_plan_loading({}, locale)}</p>
              )}
            </ProgressPanel>
          )}
        </SideSheet>
      )}

      {/* Node Details Drawer (with back-strip to My Guide whenever a target is active) */}
      {nodeDrawerOpen && n && (
        <SideSheet
          key={focus}
          label={m.ui_drawer_label({}, locale)}
          closeLabel={m.ui_close({}, locale)}
          onClose={close}
        >
          {target && (
            <button
              type="button"
              className="back-to-companion mb-3 flex w-full items-center gap-1.5 rounded-lg border border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]/80 px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--accent-sky-deep)] transition-colors hover:bg-[var(--accent-sky-soft)]"
              onClick={() => openCompanion('plan')}
            >
              <ArrowLeft size={13} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {m.ui_companion_back_to_plan({ target: activeTargetTitle }, locale)}
              </span>
            </button>
          )}
          {target && n.id !== history.start && companion?.sameEra(n.id, target) && (
            <button
              type="button"
              data-start-plan
              className="mb-3 block rounded-lg border border-sky-200 px-3 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-50"
              onClick={() => {
                setHistory({ start: n.id, school: history.school })
                openCompanion('plan')
              }}
            >
              {m.ui_plan_start_here({}, locale)}
            </button>
          )}
          <small className="drawer-eyebrow inline-flex items-center gap-1.5 text-[0.76rem] font-medium text-[var(--ink-muted)]">
            <span>{chapterHeading}</span>
            {c && (
              <>
                <span aria-hidden="true">/</span>
                <span>{m.ui_note_label({ number: c.number }, locale)}</span>
              </>
            )}
          </small>
          <h2
            id="drawer-title"
            className="mt-1 mb-2 text-[1.22rem] leading-[1.3] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]"
          >
            {c?.title ? c.title : localizedText(n)}
          </h2>
          {c?.title && c.title !== localizedText(n) && (
            <p className="mt-0 mb-2.5 inline-flex max-w-full rounded-lg border border-[var(--border-soft)] bg-[#f4f8fc] px-2.5 py-1 text-[0.8rem] text-[var(--ink-secondary)]">
              <span>{localizedText(n)}</span>
            </p>
          )}

          {selectedMenus.length > 0 && (
            <GameMenu
              menus={selectedMenus}
              lang={lang}
              onNavigate={navigateNode}
              destination={destination}
            />
          )}
          {referencedMenus.length > 0 && (
            <GameMenu
              mode="referenced"
              menus={referencedMenus}
              lang={lang}
              onNavigate={navigateNode}
              destination={destination}
            />
          )}
          {n.jumps.some(jump => jump.kind !== 'transition') && (
            <div className="my-3 grid gap-2">
              {n.jumps.filter(jump => jump.kind === 'menuReturn').map(({ target }) => (
                <button key={target.nodeId} className="replay rounded-lg border border-violet-200 bg-violet-50 p-2 text-left text-sm text-violet-900"
                  onClick={() => jumpToNode(target.sectionId, target.nodeId)}>
                  {m.ui_replay_from({}, locale)} · {nodeIndex.get(target.nodeId)?.text}
                </button>
              ))}
              {data.edges.filter(edge => edge.from === n.id && edge.source !== 'retry').map(({ to }) => (
                <button key={to} className="continue rounded-lg border border-sky-200 bg-sky-50 p-2 text-left text-sm text-sky-900"
                  onClick={() => navigateNode(to)}>
                  {destination(to, true)}
                </button>
              ))}
            </div>
          )}

          {/* Ending differentiation metadata + Spoiler Shield veil */}
          {(nodeEndingMeta || nodeSpoilerMasked) && (
            <div className="ending-meta-box mb-2.5 space-y-1.5 rounded-xl border border-[var(--border-soft)] bg-[#f8fbfe] px-3 py-2">
              {nodeEndingMeta?.safeTag && (
                <p className="m-0 text-xs font-medium text-[var(--ink-primary)]">
                  {nodeEndingMeta.safeTag}
                </p>
              )}
              {(nodeSpoilerMasked || nodeSpoilerNoteMasked) ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#c7d5e4] bg-white px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--accent-sky)] hover:text-[var(--accent-sky-deep)]"
                  onClick={() => revealSpoiler(n.id)}
                >
                  <Shield size={12} aria-hidden="true" />
                  <span>{m.ui_spoiler_peek({}, locale)}</span>
                  <Eye size={12} aria-hidden="true" />
                </button>
              ) : (
                nodeEndingMeta?.spoilerNote && (
                  <p className="m-0 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {nodeEndingMeta.spoilerNote}
                  </p>
                )
              )}
            </div>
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
            <Button
              variant="outline"
              size="sm"
              className="my-2 h-auto whitespace-normal text-left"
              onClick={() => jumpToNode(choiceRef.sectionId, choiceRef.nodeId)}
            >
              {m.ui_condition_source({}, locale)} · {jumpTargetTitle(choiceRef.sectionId, lang)} ·{' '}
              {maskNodeTitle(choiceRef.nodeId, nodeIndex.get(choiceRef.nodeId)?.text || choiceRef.nodeId,
                lang, shieldFor(choiceRef.nodeId), revealedSpoilers)}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Button>
          )}
          {activeConditionRef && activeConditionRef.nodeId !== choiceRef?.nodeId && (
            <div className="my-2.5 rounded-xl border border-[#e7d196] bg-[#fffcf2] px-3 py-2.5">
              <div className="mb-1 text-[0.72rem] font-semibold tracking-[0.03em] text-[#8a5d14]">
                {sourceLabel ?? m.ui_condition_source({}, locale)}
              </div>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#e3cb8e] bg-white px-2.5 py-1.5 text-left text-[0.84rem] font-medium text-[#3d311a] transition-colors hover:bg-[#fdf4db]"
                onClick={() =>
                  jumpToNode(activeConditionRef.sectionId, activeConditionRef.nodeId)
                }
              >
                <span className="min-w-0 flex-1">
                  <span className="block whitespace-normal">
                    {maskNodeTitle(activeConditionRef.nodeId, nodeIndex.get(activeConditionRef.nodeId)?.text || activeConditionRef.nodeId,
                      lang, shieldFor(activeConditionRef.nodeId), revealedSpoilers)}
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
                    <span>{badgeLabel(badge.key, badge.label || effect)}</span>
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
                : m.ui_retry_menu({}, locale)} · {parentRetry.trigger}
            </button>
          )}
          {scriptNoteText && (
            <details open={!selectedMenus.length && !referencedMenus.length} className="script-note my-3.5 rounded-r-xl border-l-[3px] border-[var(--accent-gold)] bg-[#fffbf0] px-3.5 py-2.5">
              <summary className="cursor-pointer text-sm font-semibold text-[#7a5414]">
                {m.ui_script_note_title({}, locale)}
              </summary>
              <p className="m-0 text-[0.86rem] leading-[1.6] whitespace-pre-line text-[#4e3f22]">
                {scriptNoteText}
              </p>
            </details>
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
          {n.jumps.filter(j => j.kind !== 'menuReturn' && j.target.nodeId !== parentRetry?.menu.parentId).map((j, i) => {
            const secName = jumpTargetTitle(j.target.sectionId, lang)
            const nodeText = nodeIndex.get(j.target.nodeId)?.text || ''
            const jumpTarget =
              nodeText && nodeText !== secName ? nodeText + ' · ' + secName : secName
            return (
              <button
                className="jump my-3 block rounded-lg border border-[var(--border-soft)] bg-white px-3 py-1.5 text-left text-sm text-[var(--ink-primary)] shadow-xs transition-colors hover:border-[var(--accent-sky-border)] hover:bg-[var(--accent-sky-soft)]"
                key={i}
                onClick={() => jumpToNode(j.target.sectionId, j.target.nodeId)}
              >
                {j.kind === 'retry' ? m.ui_replay_from({}, locale) + ' · ' + jumpTarget
                  : m.ui_continue_to({}, locale) + ' · ' + jumpTarget}
              </button>
            )
          })}
          {!referencedMenus.length && !!selectedSteam?.menuRefs?.length && (
            <p className="referenced-missing my-3 rounded-lg border border-dashed border-[#dcc99c] bg-[#fffcf2] px-2.5 py-2 text-[0.78rem] text-[#6d5426]">
              {m.ui_referenced_menu_missing({}, locale)}{' '}
              <code>{selectedSteam.menuRefs.join(', ')}</code>
            </p>
          )}
        </SideSheet>
      )}

    </div>
  )
}
