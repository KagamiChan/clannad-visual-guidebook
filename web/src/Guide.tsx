import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAtom } from 'jotai'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Circle,
  Crosshair,
  Highlighter,
  ListChecks,
  Menu,
  Minus,
  Plus,
} from 'lucide-react'
import {
  Link,
  useCanGoBack,
  useHydrated,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { SideSheet } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import type { Section, GraphNode } from './types'
import { showAdditionalSkipBadge } from './types'
import { Chart } from './chart'
import { CommentBody, OptionEventSection } from './comment-body'
import { GameMenu, outcomeKind } from './game-menu'
import { GuideDialog } from './guide-dialog'
import { RouteIcon } from './icons'
import { buildOptionAttribution } from './option-events'
import './style.css'
import { LANG_KEY, coreValue, m, routeLabel, type Lang } from './i18n'
import { LocaleSwitcher } from './locale-switcher'
import type { SteamMenus } from './data'
import { SearchPalette } from './search-palette'
import { manifest, sectionLink } from './manifest'
import { ProgressPanel, type LoadedSaveReport } from './progress-panel'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  isSaveFileName,
  parseSaveBuffer,
  setOrbCount,
} from './save'
import { metNodeIds, visitedCount } from './progress'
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
  node: focus,
  steamMenus,
  nodeIndex: nodeIndexData,
}: {
  lang: Lang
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
  const [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false),
    [guideOpen, setGuideOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({ [data.route]: true }))
  const activeRouteId = data.route
  useEffect(() => {
    setOpenGroups((prev) => (prev[activeRouteId] ? prev : { ...prev, [activeRouteId]: true }))
  }, [activeRouteId])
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

  const currentSection = data.sectionId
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
      (j.kind === 'retry' && data.nodes.find((node) => node.id === j.target.nodeId)?.text) ||
      jumpTargetTitle(j.target.sectionId, lang),
    [data, lang],
  )

  function navigateTo(section: string, node = '') {
    setMenu(false)
    setProgress(false)
    if (section === 'guide') {
      setGuideOpen(true)
      return
    }
    setGuideOpen(false)
    const target = sectionLink(section, lang)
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
    const target = sectionLink(data.sectionId, lang)
    void navigate({
      ...target,
      search: {},
    })
  }, [data, lang, navigate])

  const n = data.nodes.find((node) => node.id === focus)
  useEffect(() => {
    if (!n && !progress) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, n, progress])

  useEffect(() => {
    if (!menu) return
    const desktop = matchMedia('(min-width: 960px)')
    if (desktop.matches) setMenu(false)
    const onResize = () => { if (desktop.matches) setMenu(false) }
    desktop.addEventListener('change', onResize)
    return () => desktop.removeEventListener('change', onResize)
  }, [menu])

  const c = n?.comment
  const parentCondition = useMemo(() => {
    if (!n) return undefined
    const parents = data.edges.filter((edge) => edge.to === n.id).map((edge) => edge.from)
    if (parents.length !== 1) return undefined
    const parent = data.nodes.find((node) => node.id === parents[0])
    return parent?.kind === 'condition' ? parent : undefined
  }, [n, data])
  const activeConditionRef = n?.conditionRef ?? parentCondition?.conditionRef
  const conditionRefLabel = useCallback(
    (ref: { sectionId: string; nodeId: string }) => {
      const prefix = m.ui_condition_source_short({}, { locale: lang })
      if (ref.sectionId === data.sectionId) return prefix
      return prefix + ' · ' + jumpTargetTitle(ref.sectionId, lang)
    },
    [data, lang],
  )
  const optionAttribution = useMemo(
    () => buildOptionAttribution(data),
    [data],
  )
  const attributedOptionGroups = n
    ? (optionAttribution.attributedGroupsByNode.get(n.id) ?? [])
    : []
  const pathOptionGroups = n ? (optionAttribution.pathGroupsByParent.get(n.id) ?? []) : []
  const met = useMemo(
    () => metNodeIds(data.nodes, value),
    [data, value],
  )
  const orbCount = countOrbs(value)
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
    return steamMenus.menus.filter(menu => menu.role === 'live-choice' && wanted.has(menu.scriptMenuId))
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

  const locale = { locale: lang }
  const routesLabel = m.ui_routes({}, locale)
  const backLabel = m.ui_back({}, locale)
  const highlightLabel = m.ui_route_highlight({}, locale)
  const jumpLabelText = m.ui_jump_block_aria({}, locale)
  const routes = (
    <>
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
                'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm no-underline transition-colors',
                isCurrent
                  ? 'route-item-active'
                  : 'font-medium text-foreground/90 hover:bg-white/70 hover:text-primary',
              )}
              onClick={() => {
                setMenu(false)
                setProgress(false)
                setGuideOpen(false)
              }}
            >
              <RouteIcon routeId={r.id} size={19} className="shrink-0" />
              <span className="min-w-0 break-words">{lookup(r.labelId, r.label)}</span>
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
                'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 py-2 text-left text-sm font-semibold transition-colors',
                hasActiveChild && !isGroupOpen
                  ? 'route-item-active'
                  : hasActiveChild
                    ? 'text-primary hover:bg-white/70'
                    : 'text-foreground/90 hover:bg-white/70 hover:text-primary',
              )}
              onClick={() =>
                setOpenGroups((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
              }
            >
              <RouteIcon routeId={r.id} size={19} className="shrink-0" />
              <span className="min-w-0 break-words">{lookup(r.labelId, r.label)}</span>
              <ChevronRight
                size={14}
                strokeWidth={2}
                aria-hidden="true"
                className={cn(
                  'route-chevron ml-auto shrink-0 text-muted-foreground transition-transform duration-150',
                  isGroupOpen && 'rotate-90',
                )}
              />
            </button>
            {isGroupOpen && (
              <div className="my-1 ml-4 flex flex-col gap-0.5 border-l-2 border-[#ccd8e2] pl-2.5">
                {r.sections.map((s) => {
                  const isCurrent = s.sectionId === currentSection
                  return (
                    <Link
                      key={s.sectionId}
                      {...sectionLink(s.sectionId, lang)}
                      title={lookup('section.' + s.sectionId + '.title', s.sectionId)}
                      aria-current={isCurrent ? 'page' : undefined}
                      className={cn(
                        'block w-full min-w-0 break-words rounded-md px-2.5 py-1.5 text-left text-[0.84rem] no-underline transition-colors',
                        isCurrent
                          ? 'route-item-active'
                          : 'text-muted-foreground hover:bg-white/70 hover:text-foreground',
                      )}
                      onClick={() => {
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
    </>
  )

  return (
    <div className="app guide-workspace grid h-dvh overflow-hidden">
      <a className="skip-link" href="#main">{m.ui_skip({}, locale)}</a>
      <header className="mast topbar guide-mast z-[4] col-span-full flex items-center">
        <Dialog open={menu} onOpenChange={setMenu}>
          <DialogTrigger asChild>
            <Button
              variant="mast"
              className="menu h-10 w-9 px-0 min-[960px]:hidden"
              title={routesLabel}
              aria-label={routesLabel}
            >
              <Menu size={19} aria-hidden="true" />
            </Button>
          </DialogTrigger>
          <DialogContent
            className="route-drawer inset-y-0 left-0 h-dvh max-h-none w-[min(22rem,88vw)] translate-none rounded-none rounded-r-2xl border-l-0 bg-card"
            closeLabel={m.ui_close({}, locale)}
            aria-describedby={undefined}
            lang={lang}
          >
            <DialogTitle className="border-b border-border px-5 py-4 pr-14">{routesLabel}</DialogTitle>
            <nav aria-label={routesLabel} className="nav flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto p-3">
              {routes}
            </nav>
          </DialogContent>
        </Dialog>
        <Link
          to="/$lang/"
          params={{ lang: LANG_KEY[lang] }}
          aria-label={m.ui_site_home({}, locale)}
          className="brand wordmark"
        >
          <span className="wordmark-orb" aria-hidden="true" />
          <span>CLANNAD</span>
        </Link>
        <span className="hidden rounded-full border border-border bg-secondary/75 px-2.5 py-0.5 text-xs font-medium text-muted-foreground min-[960px]:inline">
          {m.ui_brand_subtitle({}, locale)}
        </span>
        <SearchPalette lang={lang} onSelect={navigateTo} shortcutEnabled={!menu && !guideOpen} />
        <GuideDialog
          open={guideOpen}
          onOpenChange={setGuideOpen}
          lang={lang}
          trigger={(
            <Button
              variant="mast"
              className="guide-help-btn h-10 px-2 sm:h-9"
              title={m.ui_guide_overlay_btn({}, locale)}
            >
              <BookOpen size={17} aria-hidden="true" />
              <span className="max-[1023px]:sr-only">{m.ui_guide_overlay_btn({}, locale)}</span>
            </Button>
          )}
        />
        <Button
          variant="mast"
          className="progress-btn h-10 px-2 sm:h-9"
          title={m.ui_progress({}, locale)}
          aria-expanded={progress}
          aria-haspopup="dialog"
          onClick={() => setProgress(!progress)}
        >
          <ListChecks size={18} aria-hidden="true" />
          <span className="max-[1023px]:sr-only">{m.ui_progress({}, locale)}</span>
        </Button>
        <LocaleSwitcher lang={lang} />
      </header>
      <nav
        className="nav hidden min-h-0 flex-col gap-0.5 overflow-auto border-r border-border bg-secondary px-3 py-3.5 min-[960px]:flex"
        aria-label={routesLabel}
      >
        <h2 className="mb-2 border-b border-border/80 px-2.5 pb-2 text-[0.72rem] font-semibold tracking-[0.08em] uppercase text-muted-foreground">
          {routesLabel}
        </h2>
        {routes}
      </nav>
      <main className="book @container flex min-h-0 min-w-0 flex-col" id="main" tabIndex={-1}>
        <div className="chapter flex min-h-13 items-center justify-between gap-2 border-b border-border px-2.5 py-2 sm:min-h-15 sm:gap-4 sm:px-5">
          <div className="chapter-title flex min-w-0 items-center gap-2 sm:gap-3">
            {canBack && (
              <Button
                className="chapter-back h-9 w-9 px-0"
                aria-label={backLabel}
                title={backLabel}
                onClick={() => {
                  router.history.back()
                  setProgress(false)
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span className="sr-only">{backLabel}</span>
              </Button>
            )}
            <div className="min-w-0">
              <small className="flex min-w-0 items-center gap-1.5 text-[0.72rem] leading-tight font-medium text-muted-foreground sm:text-xs">
                <RouteIcon routeId={data.route} size={15} />
                <span className="truncate">{routeLabel(lang, data.route)}</span>
              </small>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="m-0 text-[clamp(1rem,2.4vw,1.32rem)] leading-tight font-semibold tracking-[-0.015em] text-foreground [overflow-wrap:anywhere]">
                  {data.title}
                </h1>
                {data.subtitle && lang !== 'en' && (
                  <p lang="en" className="m-0 hidden text-xs font-medium tracking-wide text-muted-foreground @min-[34rem]:block">
                    {data.subtitle}
                  </p>
                )}
              </div>
            </div>
          </div>
          <div className="tools flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="chapter-select relative flex items-center" data-active={Boolean(filter)}>
              <Highlighter
                size={14}
                className={cn(
                  'pointer-events-none z-[1] @min-[33rem]:absolute @min-[33rem]:left-2.5',
                  filter ? 'text-primary' : 'text-muted-foreground',
                )}
                aria-hidden="true"
              />
              <NativeSelect
                className={cn(
                  'h-9 w-38 truncate @min-[33rem]:pl-8',
                  filter
                    ? 'border-[#96c2dc] bg-[#eaf5fb] font-medium text-primary hover:bg-[#dfeef7]'
                    : 'bg-background/70 hover:bg-card',
                )}
                aria-label={highlightLabel}
                title={highlightLabel}
                value={filter}
                disabled={!hydrated}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">{filter ? m.ui_all({}, locale) : highlightLabel}</option>
                {routeFilterOptions.map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </NativeSelect>
            </div>
            {data.subgraphs.length > 0 && (
              <div className="chapter-select relative flex items-center">
                <Crosshair
                  size={14}
                  className="pointer-events-none z-[1] text-muted-foreground @min-[33rem]:absolute @min-[33rem]:left-2.5"
                  aria-hidden="true"
                />
                <NativeSelect
                  className="h-9 w-38 truncate bg-background/70 hover:bg-card @min-[33rem]:pl-8"
                  aria-label={jumpLabelText}
                  title={jumpLabelText}
                  value=""
                  disabled={!hydrated}
                  onChange={(e) => navigateTo(data.sectionId, e.target.value)}
                >
                  <option value="">{m.ui_jump_block({}, locale)}</option>
                  {data.subgraphs.map((b) => (
                    <option key={b.boardId} value={b.members[0]}>{b.label || b.boardId}</option>
                  ))}
                </NativeSelect>
              </div>
            )}
          </div>
        </div>
        <Chart
          key={data.sectionId}
          data={data}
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
                <small className="drawer-eyebrow flex flex-wrap items-center gap-1.5 pr-9 text-xs font-medium text-muted-foreground">
                  <span>{data.title}</span>
                  {c && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span>{m.ui_note_label({ number: c.number }, { locale: lang })}</span>
                    </>
                  )}
                </small>
                <h2
                  id="drawer-title"
                  className="mt-1 mb-3 pr-9 text-[1.35rem] leading-snug font-semibold text-foreground [overflow-wrap:anywhere]"
                >
                  {c?.title ? c.title : localizedText(n)}
                </h2>
                {c?.title && c.title !== localizedText(n) && (
                  <p className="mt-0 mb-2.5 inline-flex max-w-full rounded-md border border-border bg-background px-2.5 py-1 text-[0.8rem] text-muted-foreground">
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
                      onClick={() => navigateTo(data.sectionId, parentCondition.id)}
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
                      ? 'border-[#8ec5a8] bg-[#ebf7f0] text-[#174f39]'
                      : 'border-border bg-background/60 text-foreground hover:border-[#9ec4da] hover:bg-[#f2f8fc]',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-[15px] w-[15px] shrink-0 accent-[#195b7d]"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  <span>{m.ui_walked_node({}, { locale: lang })}</span>
                </label>
                {parentRetry && (
                  <button
                    className="retry-parent my-2 inline-flex items-center rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-[#9ec4da] hover:bg-[#f2f8fc]"
                    onClick={() => navigateTo(data.sectionId, parentRetry.menu.parentId)}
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
                {n.jumps.map((j, i) => {
                  const secName = jumpTargetTitle(j.target.sectionId, lang)
                  const nodeText = nodeIndex.get(j.target.nodeId)?.text || ''
                  const target =
                    nodeText && nodeText !== secName ? nodeText + ' · ' + secName : secName
                  return (
                    <button
                      className="jump my-3 block rounded-lg border border-border bg-card px-3 py-1.5 text-left text-sm font-medium text-foreground transition-colors hover:border-[#9ec4da] hover:bg-[#f2f8fc] hover:text-primary"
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
                    onRetry={() => navigateTo(data.sectionId, n.id)}
                  />
                )}
                {referencedMenus.length > 0 && (
                  <GameMenu
                    mode="referenced"
                    menus={referencedMenus}
                    lang={lang}
                    onNavigate={navigateNode}
                    onClose={close}
                    onRetry={() => navigateTo(data.sectionId, n.id)}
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
    </div>
  )
}
