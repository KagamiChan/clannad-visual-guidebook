import { conditionBranches } from './presentation'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MapIcon, Maximize2, Minus, Plus } from 'lucide-react'
import type { PathOverlay } from './planner-types'
import type { GraphNode, Pt, Section } from './types'
import { showAdditionalSkipBadge } from './types'
import { coreValue, m, type Lang } from './i18n'
import { FlowchartNodeCard } from './flowchart-node-card'
import { buildOptionAttribution, hasRemainingCommentBody } from './option-events'
import {
  computeLayout,
  roundedPath,
  type CardContent,
  type PlacedNode,
  type TextMeasure,
} from './layout'

type LayoutPath = {
  id: string
  bypass: boolean
  d: string
  kind?: 'flow'
  from?: string
  to?: string
  points?: Pt[]
}

type Layout = {
  width: number
  height: number
  nodes: Record<
    string,
    Pt & {
      width: number
      height: number
      layer?: number
      order?: number
      component?: number
      kind?: string
    }
  >
  paths: LayoutPath[]
}

const CANVAS_LEFT = 28
const CANVAS_TOP = 18
const ZOOM_STOPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]

const KIND_FILL: Record<string, string> = {
  date: '#254d73',
  quit: '#7c3548',
  condition: '#f7e2b0',
  condition_branch: '#faf0d4',
  block: '#e5ddf5',
  selection: '#d8ebf9',
  option: '#e7f4ec',
}

function minimapFill(kind: string): string {
  return KIND_FILL[kind] ?? '#e8f1f8'
}

function toChartLayout(
  layout: ReturnType<typeof computeLayout>,
  data: Section,
  conditionBranchIds: Set<string>,
): Layout {
  const nodes: Layout['nodes'] = {}
  const bypasses = new Set(data.nodes.flatMap(node => node.nextPaths?.slice(1).map(p => p.id) ?? []))
  const kindById = new Map(data.nodes.map((node) => [node.id, node.kind]))
  for (const node of Object.values(layout.nodes) as PlacedNode[]) {
    nodes[node.id] = {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      layer: node.layer,
      order: node.order,
      component: node.component,
      kind: conditionBranchIds.has(node.id) ? 'condition_branch' : kindById.get(node.id),
    }
  }
  return {
    width: layout.width,
    height: layout.height,
    nodes,
    paths: layout.edges.map((edge) => ({
      id: edge.id,
      bypass: bypasses.has(edge.id),
      d: roundedPath(edge.points),
      kind: edge.kind,
      from: edge.from,
      to: edge.to,
      points: edge.points,
    })),
  }
}

function canvasLeft(element: HTMLElement, width: number, zoom: number) {
  return Math.max(CANVAS_LEFT, (element.clientWidth - width * zoom) / 2)
}

export function Chart({
  data,
  focus,
  focusSeq = 0,
  mode = 'jump',
  zoom,
  onZoomChange,
  onSelect,
  onJump,
  jumpLabel,
  onConditionRef,
  conditionRefLabel,
  filters,
  visited,
  met,
  textOf,
  badgeLabel,
  lang,
  embedded = false,
  overlay,
}: {
  data: Section
  focus: string
  focusSeq?: number
  mode?: 'jump' | 'select'
  zoom: number
  onZoomChange: (next: number) => void
  onSelect: (n: GraphNode) => void
  onJump: (j: GraphNode['jumps'][number]) => void
  jumpLabel: (j: GraphNode['jumps'][number]) => string
  onConditionRef?: (ref: { sectionId: string; nodeId: string }) => void
  conditionRefLabel?: (ref: { sectionId: string; nodeId: string }) => string
  filters: readonly string[]
  visited: string[]
  met: string[]
  badgeLabel: (key: string, text: string) => string
  textOf: (node: GraphNode) => string
  lang: Lang
  embedded?: boolean
  overlay?: PathOverlay
}) {
  const markerPrefix = useId().replace(/:/g, '')
  const effectiveZoom = embedded ? 1 : zoom
  const [hovered, setHovered] = useState('')
  const [measureEpoch, setMeasureEpoch] = useState(0)
  const [view, setView] = useState({ x: 0, y: 0, width: 0, height: 0 })
  const pane = useRef<HTMLDivElement>(null)
  const minimap = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)

  // The first render (server and hydration) uses deterministic fallback
  // metrics so the markup is identical in both environments. After mounting,
  // canvas metrics and self-hosted IBM Plex webfonts refine the layout in place
  // as unicode-range subsets finish loading.
  const measureText = useMemo<TextMeasure | undefined>(() => {
    if (!measureEpoch || typeof document === 'undefined') return undefined
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return undefined
    const fontFamily =
      lang === 'ja'
        ? "'IBM Plex Sans', 'IBM Plex Sans JP', 'IBM Plex Sans SC', system-ui, sans-serif"
        : "'IBM Plex Sans', 'IBM Plex Sans SC', 'IBM Plex Sans JP', system-ui, sans-serif"
    const cache = new Map<string, number>()
    return (text, fontPx, weight) => {
      const key = weight + '|' + fontPx + '|' + text
      const cached = cache.get(key)
      if (cached !== undefined) return cached
      context.font = `${weight} ${fontPx}px ${fontFamily}`
      const width = context.measureText(text).width
      cache.set(key, width)
      return width
    }
  }, [measureEpoch, lang])

  useEffect(() => {
    let active = true
    let frame = 0
    const bump = () => {
      if (!active) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (active) setMeasureEpoch((value) => value + 1)
      })
    }

    setMeasureEpoch((value) => value + 1)
    if (typeof document === 'undefined' || !document.fonts) {
      return () => {
        active = false
        cancelAnimationFrame(frame)
      }
    }

    void document.fonts.ready.then(bump)
    document.fonts.addEventListener?.('loadingdone', bump)
    return () => {
      active = false
      cancelAnimationFrame(frame)
      document.fonts.removeEventListener?.('loadingdone', bump)
    }
  }, [lang])

  const attribution = useMemo(() => buildOptionAttribution(data), [data])
  const nodeEvents = attribution.eventMarksByNode
  const activeFilters = useMemo(() => new Set(filters), [filters])
  const hasFilterMatch = useMemo(
    () =>
      activeFilters.size > 0 &&
      data.nodes.some((node) =>
        (node.routeBadges ?? []).some((badge) => activeFilters.has(badge.key)),
      ),
    [data, activeFilters],
  )

  const conditionBranchIds = useMemo(() => conditionBranches(data), [data])

  const contentOf = useCallback(
    (node: GraphNode): CardContent => {
      const badges = (node.routeBadges ?? []).map((badge) => {
        const prefix = badge.effect === 'enter' ? '+ ' : badge.effect === 'exit' ? '− ' : '○ '
        const fallback =
          badge.effect === 'enter'
            ? m.ui_enter({}, { locale: lang })
            : badge.effect === 'exit'
              ? m.ui_exit({}, { locale: lang })
              : m.ui_untrigger({}, { locale: lang })
        return prefix + badgeLabel(badge.key, badge.label || fallback)
      })
      const events = nodeEvents.get(node.id) ?? []
      const eventLabels = events.slice(0, 2).map(
        (mark) => '★ ' + coreValue(lang, 'event.' + mark + '.label', mark).split(' / ')[0],
      )
      if (events.length > 2) eventLabels.push(m.ui_event_count({ count: events.length - 2 }, { locale: lang }))
      const skippedLabel = showAdditionalSkipBadge(node)
        ? '○ ' + m.ui_includes_skipped({}, { locale: lang })
        : ''
      const asides = node.asideNotes ?? []
      const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
      const showComment = hasRemainingCommentBody(
        node,
        attribution.pathGroupsByParent.get(node.id) ?? [],
      )
      const actions = [
        ...(showComment && node.comment
          ? [m.ui_note_short({}, { locale: lang }) + ' ' + node.comment.number]
          : []),
        ...(node.conditionRef && conditionRefLabel ? [conditionRefLabel(node.conditionRef)] : []),
        ...(isDateExit ? [] : (node.jumps ?? []).map((jump) => jumpLabel(jump))),
      ]
      return {
        meta: '',
        title: textOf(node),
        badges: [...(skippedLabel ? [skippedLabel] : []), ...badges, ...eventLabels],
        asides,
        actions,
      }
    },
    [lang, textOf, badgeLabel, jumpLabel, conditionRefLabel, nodeEvents, attribution],
  )

  const layout = useMemo(() => {
    try {
      return toChartLayout(
        computeLayout(data, {
          contentOf,
          measureText,
        }),
        data,
        conditionBranchIds,
      )
    } catch (cause) {
      console.error('custom layout failed', cause)
      return null
    }
  }, [data, contentOf, measureText, conditionBranchIds])

  const [showMap, setShowMap] = useState(false)
  const pendingFocus = useRef<{ id: string; smooth: boolean; select: boolean } | null>(null)
  const firstNode = data.nodes[0]?.id
  const mounted = useRef(false)
  const zoomAnchor = useRef<Pt | null>(null)
  const cancelFocus = () => {
    if (pendingFocus.current?.smooth) {
      const el = pane.current
      el?.scrollTo({ top: el.scrollTop, left: el.scrollLeft, behavior: 'instant' })
    }
    pendingFocus.current = null
  }

  // A keyed chart mounts once per section. Clearing a selection never starts a jump.
  useLayoutEffect(() => {
    const initial = !mounted.current
    mounted.current = true
    const id = focus || (initial && firstNode)
    pendingFocus.current = id ? {
      id,
      smooth: !initial && mode === 'jump' && !matchMedia('(prefers-reduced-motion: reduce)').matches,
      select: !initial && mode === 'select',
    } : null
  }, [focus, focusSeq, mode, lang, firstNode])

  function visibleHeight(element: HTMLElement) {
    const drawer = element.closest('.app')?.querySelector('.drawer')
    if (!drawer || !matchMedia('(max-width: 760px)').matches) return element.clientHeight
    return Math.max(0, drawer.getBoundingClientRect().top - element.getBoundingClientRect().top)
  }

  function changeZoom(next: number) {
    const el = pane.current
    if (!el || !layout || next === zoom) return
    cancelFocus()
    zoomAnchor.current = {
      x: (el.scrollLeft + el.clientWidth / 2 - canvasLeft(el, layout.width, zoom)) / zoom,
      y: (el.scrollTop + visibleHeight(el) / 2 - CANVAS_TOP) / zoom,
    }
    onZoomChange(next)
  }

  useLayoutEffect(() => {
    const el = pane.current
    if (embedded || !el || !layout) return
    const center = () => {
      const request = pendingFocus.current
      const node = request && layout.nodes[request.id]
      const anchor = zoomAnchor.current
      if (!anchor && !node) return
      const width = el.clientWidth
      const height = visibleHeight(el)
      if (!width || !height) return
      const x = anchor ? anchor.x : node!.x + node!.width / 2
      const y = anchor ? anchor.y : node!.y + node!.height / 2
      const left = x * zoom + canvasLeft(el, layout.width, zoom) - width / 2
      const top = y * zoom + CANVAS_TOP - height / 2
      zoomAnchor.current = null
      if (request?.select && node &&
          Math.abs(left - el.scrollLeft) + node.width * zoom / 2 <= width / 2 &&
          Math.abs(top - el.scrollTop) + node.height * zoom / 2 <= height / 2) return
      el.scrollTo({ left, top, behavior: request?.smooth ? 'smooth' : 'instant' })
    }
    center()
    const frame = requestAnimationFrame(center)
    const observer = new ResizeObserver(center)
    observer.observe(el)
    const app = el.closest('.app')
    let drawer: Element | null = null
    const observeSheet = () => {
      const current = app?.querySelector('.drawer') ?? null
      if (current === drawer) return
      if (drawer) observer.unobserve(drawer)
      drawer = current
      if (drawer) observer.observe(drawer)
      center()
    }
    observeSheet()
    const sheets = new MutationObserver(observeSheet)
    if (app) sheets.observe(app, { childList: true })
    return () => {
      cancelAnimationFrame(frame)
      sheets.disconnect()
      observer.disconnect()
    }
  }, [layout, zoom, embedded, focus, focusSeq, mode, lang])

  useLayoutEffect(() => {
    if (embedded) return
    const element = pane.current
    if (!element || !layout) return
    const update = () => {
      const left = (element.scrollLeft - canvasLeft(element, layout.width, zoom)) / zoom
      const top = (element.scrollTop - CANVAS_TOP) / zoom
      const width = element.clientWidth / zoom
      const height = visibleHeight(element) / zoom
      const x0 = Math.max(0, left)
      const y0 = Math.max(0, top)
      const x1 = Math.min(layout.width, left + width)
      const y1 = Math.min(layout.height, top + height)
      setView({
        x: x0,
        y: y0,
        width: Math.max(0, x1 - x0),
        height: Math.max(0, y1 - y0),
      })
    }
    update()
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    const observer = new ResizeObserver(onScroll)
    observer.observe(element)
    const drawer = element.closest('.app')?.querySelector('.drawer')
    if (drawer) observer.observe(drawer)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('scroll', onScroll)
      observer.disconnect()
    }
  }, [layout, zoom, embedded, focus])

  const focusMinimap = (clientX: number, clientY: number) => {
    const svg = minimap.current
    const element = pane.current
    if (!svg || !element || !layout) return
    cancelFocus()
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const { x: graphX, y: graphY } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
    element.scrollTo({
      left: graphX * zoom + canvasLeft(element, layout.width, zoom) - element.clientWidth / 2,
      top: graphY * zoom + CANVAS_TOP - visibleHeight(element) / 2,
      behavior: 'auto',
    })
  }

  const zoomBtnClass =
    'inline-flex items-center justify-center gap-1 rounded-lg border-0 bg-transparent px-2 py-[0.34rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--accent-sky-soft)] hover:text-[var(--accent-sky-deep)] max-[420px]:px-1.5 max-[420px]:py-1'

  if (!layout) return <p role="alert">{m.ui_load_failed({}, { locale: lang })}</p>
  const marker = layout.nodes[focus]
  const arrowId = markerPrefix + '-arrow'
  const arrowActiveId = markerPrefix + '-arrow-active'
  const arrowPlanId = markerPrefix + '-arrow-plan'
  const arrowTrapId = markerPrefix + '-arrow-trap'
  return (
    <div
      className={embedded ? 'chart-shell relative w-full' : 'chart-shell relative min-h-0 flex-1'}
      data-engine="custom"
    >
      <div
        className={
          embedded
            ? 'viewport chart-canvas-bg w-full overflow-x-auto'
            : 'viewport chart-canvas-bg size-full cursor-grab overflow-auto overscroll-contain active:cursor-grabbing'
        }
        ref={pane}
        aria-label={m.ui_chart_aria({}, { locale: lang })}
        tabIndex={embedded ? undefined : 0}
        onFocus={cancelFocus}
        onWheel={cancelFocus}
        onTouchMove={cancelFocus}
        onKeyDown={event => {
          if (/^(Arrow|Page|Home|End| )/.test(event.key)) cancelFocus()
        }}
        onPointerDown={(e) => {
          cancelFocus()
          if (
            embedded ||
            e.pointerType !== 'mouse' ||
            e.button !== 0 ||
            (e.target as Element).closest('.node, button')
          )
            return
          const element = e.currentTarget
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            left: element.scrollLeft,
            top: element.scrollTop,
          }
          element.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const current = drag.current
          if (current) {
            e.currentTarget.scrollLeft = current.left + current.x - e.clientX
            e.currentTarget.scrollTop = current.top + current.y - e.clientY
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        <div
          style={{
            width: layout.width * effectiveZoom + 56,
            marginInline: 'auto',
            overflow: 'clip',
            height: embedded ? layout.height + 40 : `calc(${layout.height * effectiveZoom + CANVAS_TOP}px + 50% + var(--sheet-space, 0px))`,
            position: 'relative',
          }}
        >
          <div
            className="canvas absolute top-[18px] left-[28px] origin-top-left"
            style={{
              width: layout.width,
              height: layout.height,
              transform: 'scale(' + effectiveZoom + ')',
            }}
          >
            <svg
              className="pointer-events-none absolute inset-0 overflow-visible"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              <defs>
                <marker id={arrowId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#89a0b6" />
                </marker>
                {overlay && <>
                  <marker id={arrowPlanId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                    <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#31745b" />
                  </marker>
                  <marker id={arrowTrapId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                    <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#af5163" />
                  </marker>
                </>}
                <marker id={arrowActiveId} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#c47f17" />
                </marker>
              </defs>
              {layout.paths.map((edge, index) => {
                const activeNode = hovered || focus
                const highlighted =
                  !!activeNode && (edge.from === activeNode || edge.to === activeNode)
                const onPath = overlay?.edges.has(edge.id)
                const trap = !onPath && overlay?.trapEdges.has(edge.id)
                return (
                  <path
                    key={edge.id + '-' + index}
                    data-edge={edge.id}
                    data-planner-edge={onPath ? 'path' : trap ? 'trap' : undefined}
                    data-kind="flow"
                    data-from={edge.from}
                    data-to={edge.to}
                    data-points={
                      edge.points
                        ? edge.points
                            .map(
                              (point) =>
                                Math.round(point.x * 10) / 10 + ',' + (Math.round(point.y * 10) / 10),
                            )
                            .join(';')
                        : undefined
                    }
                    d={edge.d}
                    className={
                      (highlighted ? 'edge-path is-highlighted' : 'edge-path') +
                      ' transition-[stroke,stroke-width] duration-150'
                    }
                    shapeRendering="geometricPrecision"
                    stroke={onPath ? '#31745b' : trap ? '#af5163' : highlighted ? '#c47f17' : '#89a0b6'}
                    strokeWidth={onPath || trap ? '2.8' : highlighted ? '2.2' : '1.6'}
                    strokeDasharray={trap ? '5 4' : edge.bypass ? '7 4' : undefined}
                    fill="none"
                    markerEnd={`url(#${onPath ? arrowPlanId : trap ? arrowTrapId : highlighted ? arrowActiveId : arrowId})`}
                  />
                )
              })}
            </svg>
            {data.nodes.map((node) => {
              const point = layout.nodes[node.id]
              if (!point) return null
              const content = contentOf(node)
              const primary = () => {
                const jump = node.jumps?.find((link) => link.kind !== 'retry')
                if (jump && isDateExit && node.jumps.length === 1) onJump(jump)
                else onSelect(node)
              }
              const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
              const isVisited = visited.includes(node.id)
              const isMet = met.includes(node.id)
              const showComment = hasRemainingCommentBody(
                node,
                attribution.pathGroupsByParent.get(node.id) ?? [],
              )
              const isOnPath = Boolean(overlay?.nodes.has(node.id) || overlay?.traps.has(node.id))
              const isFilterMatched =
                hasFilterMatch &&
                (node.routeBadges ?? []).some((badge) => activeFilters.has(badge.key))
              const isMuted =
                focus !== node.id &&
                !isOnPath &&
                hasFilterMatch &&
                !isFilterMatched
              return (
                <FlowchartNodeCard
                  key={node.id}
                  title={content.title}
                  kind={node.kind}
                  lang={lang}
                  conditionBranch={conditionBranchIds.has(node.id)}
                  dateExit={isDateExit}
                  replay={node.jumps.some(jump => jump.kind === 'menuReturn')}
                  includesSkipped={showAdditionalSkipBadge(node)}
                  visited={isVisited}
                  met={isMet}
                  focusSeq={focusSeq}
                  focused={focus === node.id}
                  planner={overlay?.critical.has(node.id) ? 'critical'
                    : overlay?.nodes.has(node.id) ? 'path' : overlay?.traps.has(node.id) ? 'trap' : undefined}
                  filterMatch={isFilterMatched}
                  muted={isMuted ? (overlay ? 'strong' : true) : false}
                  badges={node.routeBadges.map((badge) => ({
                    ...badge,
                    label: badgeLabel(badge.key, badge.label),
                  }))}
                  events={nodeEvents.get(node.id)}
                  asideNotes={node.asideNotes}
                  commentNumber={showComment ? node.comment?.number : undefined}
                  sourceLink={
                    node.conditionRef && onConditionRef && conditionRefLabel
                      ? {
                          label: conditionRefLabel(node.conditionRef),
                          onJump: () => onConditionRef(node.conditionRef!),
                        }
                      : undefined
                  }
                  jumps={(node.jumps ?? []).map((jump) => ({
                    label: jumpLabel(jump),
                    onJump: () => onJump(jump),
                  }))}
                  onPrimary={primary}
                  onComment={showComment && node.comment ? () => onSelect(node) : undefined}
                  onMouseEnter={() => setHovered(node.id)}
                  onMouseLeave={() => setHovered((cur) => (cur === node.id ? '' : cur))}
                  style={{
                    left: point.x,
                    top: point.y,
                    height: point.height,
                    width: point.width,
                  }}
                  data={{
                    node: node.id,
                    layer: point.layer,
                    order: point.order,
                    component: point.component,
                    met: isMet,
                  }}
                />
              )
            })}
          </div>
        </div>
      </div>
      {!embedded && (
        <div className="zoom absolute bottom-4 left-4 z-[2] flex items-center gap-0.5 rounded-xl border border-[var(--border-soft)] bg-white/92 px-1.5 py-1 text-[0.8rem] shadow-[var(--shadow-float)] backdrop-blur-md guide-mobile:bottom-2.5 guide-mobile:left-2.5 max-[420px]:px-1 max-[420px]:py-0.5 max-[420px]:text-[0.74rem]">
          <button
            type="button"
            className={zoomBtnClass}
            aria-label={m.ui_zoom_out({}, { locale: lang })}
            onClick={() => {
              const prev = [...ZOOM_STOPS].reverse().find((s) => s < zoom - 0.01)
              changeZoom(prev ?? ZOOM_STOPS[0])
            }}
          >
            <Minus size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={'zoom-reset tabular-nums ' + zoomBtnClass}
            title="100%"
            onClick={() => changeZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className={zoomBtnClass}
            aria-label={m.ui_zoom_in({}, { locale: lang })}
            onClick={() => {
              const next = ZOOM_STOPS.find((s) => s > zoom + 0.01)
              changeZoom(next ?? ZOOM_STOPS[ZOOM_STOPS.length - 1])
            }}
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={zoomBtnClass + ' min-[641px]:hidden'}
            aria-pressed={showMap}
            aria-label={m.ui_minimap_label({}, { locale: lang })}
            onClick={() => setShowMap(!showMap)}
          >
            <MapIcon size={14} aria-hidden="true" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-[var(--border-soft)]" aria-hidden="true" />
          <button
            type="button"
            className={'zoom-fit ' + zoomBtnClass}
            onClick={() => {
              const element = pane.current
              if (element)
                changeZoom(
                  Math.min(
                    (element.clientWidth - 64) / layout.width,
                    (element.clientHeight - 64) / layout.height,
                    1,
                  ),
                )
            }}
          >
            <Maximize2 size={13} strokeWidth={2} aria-hidden="true" />
            <span>{m.ui_fit({}, { locale: lang })}</span>
          </button>
        </div>
      )}
      {!embedded && (
        <div
          className="minimap absolute right-4 bottom-4 z-[2] h-[138px] w-[182px] cursor-crosshair touch-none rounded-xl border border-[var(--border-soft)] bg-white/92 p-1 shadow-[var(--shadow-float)] backdrop-blur-md focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-gold)] guide-mobile:right-2.5 guide-mobile:bottom-2.5 guide-mobile:h-[96px] guide-mobile:w-[126px] max-[420px]:h-[78px] max-[420px]:w-[100px]"
          data-mobile-open={showMap}
          role="group"
          aria-label={m.ui_minimap_label({}, { locale: lang })}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            focusMinimap(event.clientX, event.clientY)
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              focusMinimap(event.clientX, event.clientY)
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId)
          }}
          onKeyDown={(event) => {
            const element = pane.current
            if (!element) return
            const step = event.shiftKey ? 240 : 80
            const moves: Record<string, [number, number]> = {
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              PageUp: [0, -step * 3],
              PageDown: [0, step * 3],
              Home: [-element.scrollLeft, -element.scrollTop],
            }
            const move = moves[event.key]
            if (!move) return
            event.preventDefault()
            cancelFocus()
            element.scrollBy({ left: move[0], top: move[1], behavior: 'auto' })
          }}
        >
          <svg
            ref={minimap}
            className="block size-full rounded-lg"
            viewBox={'0 0 ' + layout.width + ' ' + layout.height}
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            {layout.paths.map((edge, index) => (
              <path
                key={'mini-' + edge.id + '-' + index}
                d={edge.d}
                fill="none"
                stroke="#9fb4c8"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
                opacity="0.58"
              />
            ))}
            {Object.values(layout.nodes).map((node) => (
              <rect
                key={'mini-' + node.x + '-' + node.y}
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx="4"
                fill={minimapFill(node.kind ?? '')}
                stroke="#7f97ad"
                strokeWidth="0.6"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <rect
              className="minimap-view"
              x={view.x}
              y={view.y}
              width={view.width}
              height={view.height}
              fill="#c47f1722"
              stroke="#c47f17"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
            {marker && <circle cx={marker.x + marker.width / 2} cy={marker.y + marker.height / 2}
              r={Math.max(layout.width / 160, layout.height / 118) * 5}
              fill="#ffad00" stroke="#1b5386" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          </svg>
        </div>
      )}
    </div>
  )
}
