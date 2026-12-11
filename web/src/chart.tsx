import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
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
      d: roundedPath(edge.points),
      kind: edge.kind,
      from: edge.from,
      to: edge.to,
      points: edge.points,
    })),
  }
}

export function Chart({
  data,
  focus,
  zoom,
  onZoomChange,
  onSelect,
  onJump,
  jumpLabel,
  onConditionRef,
  conditionRefLabel,
  filter,
  visited,
  met,
  textOf,
  lang,
  embedded = false,
  overlay,
}: {
  data: Section
  focus: string
  zoom: number
  onZoomChange: (next: number) => void
  onSelect: (n: GraphNode) => void
  onJump: (j: GraphNode['jumps'][number]) => void
  jumpLabel: (j: GraphNode['jumps'][number]) => string
  onConditionRef?: (ref: { sectionId: string; nodeId: string }) => void
  conditionRefLabel?: (ref: { sectionId: string; nodeId: string }) => string
  filter: string
  visited: string[]
  met: string[]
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

  const conditionBranchIds = useMemo(() => {
    const kindById = new Map(data.nodes.map((node) => [node.id, node.kind]))
    const incoming = new Map<string, string[]>()
    for (const edge of data.edges) {
      const list = incoming.get(edge.to)
      if (list) list.push(edge.from)
      else incoming.set(edge.to, [edge.from])
    }
    const result = new Set<string>()
    for (const [nodeId, parents] of incoming) {
      if (parents.length > 0 && parents.every((p) => kindById.get(p) === 'condition')) {
        result.add(nodeId)
      }
    }
    return result
  }, [data])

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
        return prefix + (badge.label || fallback)
      })
      const eventLabels = (nodeEvents.get(node.id) ?? []).map(
        (mark) => '★ ' + coreValue(lang, 'event.' + mark + '.label', mark),
      )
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
        badges: [...badges, ...eventLabels, ...(skippedLabel ? [skippedLabel] : [])],
        asides,
        actions,
      }
    },
    [lang, textOf, jumpLabel, conditionRefLabel, nodeEvents, attribution],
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

  const lastScrolledKey = useRef('')

  useLayoutEffect(() => {
    if (embedded) return
    const element = pane.current
    if (!element || !layout) return
    const targetId = focus || data.nodes[0]?.id || ''
    const scrollKey = data.sectionId + '|' + targetId
    if (!targetId || lastScrolledKey.current === scrollKey) return
    const node = layout.nodes[targetId]
    if (!node) return
    lastScrolledKey.current = scrollKey

    // If the clicked node is already comfortably inside the visible viewport,
    // don't yank the canvas around under the user's cursor.
    if (focus) {
      const cardLeft = node.x * zoom + CANVAS_LEFT
      const cardRight = (node.x + node.width) * zoom + CANVAS_LEFT
      const cardTop = node.y * zoom + CANVAS_TOP
      const cardBottom = (node.y + node.height) * zoom + CANVAS_TOP
      const pad = 32
      const visibleX =
        cardLeft >= element.scrollLeft + pad &&
        cardRight <= element.scrollLeft + element.clientWidth - pad
      const visibleY =
        cardTop >= element.scrollTop + pad &&
        cardBottom <= element.scrollTop + element.clientHeight - pad
      if (visibleX && visibleY) return
    }

    element.scrollTo({
      left: (node.x + node.width / 2) * zoom + CANVAS_LEFT - element.clientWidth / 2,
      top: Math.max(0, node.y * zoom - 32),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [focus, layout, data, zoom, embedded])

  useLayoutEffect(() => {
    if (embedded) return
    const element = pane.current
    if (!element || !layout) return
    const update = () => {
      const left = (element.scrollLeft - CANVAS_LEFT) / zoom
      const top = (element.scrollTop - CANVAS_TOP) / zoom
      const width = element.clientWidth / zoom
      const height = element.clientHeight / zoom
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
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [layout, zoom, embedded])

  const focusMinimap = (clientX: number, clientY: number) => {
    const svg = minimap.current
    const element = pane.current
    if (!svg || !element || !layout) return
    const rect = svg.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const graphX = ((clientX - rect.left) / rect.width) * layout.width
    const graphY = ((clientY - rect.top) / rect.height) * layout.height
    element.scrollTo({
      left: graphX * zoom + CANVAS_LEFT - element.clientWidth / 2,
      top: graphY * zoom + CANVAS_TOP - element.clientHeight / 2,
      behavior: 'auto',
    })
  }

  const zoomBtnClass =
    'inline-flex items-center justify-center gap-1 rounded-lg border-0 bg-transparent px-2 py-[0.34rem] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--accent-sky-soft)] hover:text-[var(--accent-sky-deep)] max-[420px]:px-1.5 max-[420px]:py-1'

  if (!layout) return <p role="alert">{m.ui_load_failed({}, { locale: lang })}</p>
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
        onPointerDown={(e) => {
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
            height: embedded ? layout.height + 40 : layout.height * effectiveZoom + 160,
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
                    strokeDasharray={trap ? '5 4' : undefined}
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
                if (jump && !node.comment) onJump(jump)
                else onSelect(node)
              }
              const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
              const isVisited = visited.includes(node.id)
              const isMet = met.includes(node.id)
              const showComment = hasRemainingCommentBody(
                node,
                attribution.pathGroupsByParent.get(node.id) ?? [],
              )
              return (
                <FlowchartNodeCard
                  key={node.id}
                  title={content.title}
                  kind={node.kind}
                  lang={lang}
                  conditionBranch={conditionBranchIds.has(node.id)}
                  dateExit={isDateExit}
                  includesSkipped={showAdditionalSkipBadge(node)}
                  visited={isVisited}
                  met={isMet}
                  focused={focus === node.id}
                  planner={overlay?.critical.has(node.id) ? 'critical'
                    : overlay?.nodes.has(node.id) ? 'path' : overlay?.traps.has(node.id) ? 'trap' : undefined}
                  muted={
                    !overlay?.nodes.has(node.id) && !overlay?.traps.has(node.id) && !!filter && !(node.routeBadges ?? []).some((badge) => badge.key === filter)
                  }
                  badges={node.routeBadges}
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
        <div className="zoom absolute bottom-4 left-4 flex items-center gap-0.5 rounded-xl border border-[var(--border-soft)] bg-white/92 px-1.5 py-1 text-[0.8rem] shadow-[var(--shadow-float)] backdrop-blur-md max-[760px]:bottom-2.5 max-[760px]:left-2.5 max-[420px]:px-1 max-[420px]:py-0.5 max-[420px]:text-[0.74rem]">
          <button
            className={zoomBtnClass}
            aria-label={m.ui_zoom_out({}, { locale: lang })}
            onClick={() => {
              const prev = [...ZOOM_STOPS].reverse().find((s) => s < zoom - 0.01)
              onZoomChange(prev ?? ZOOM_STOPS[0])
            }}
          >
            <Minus size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            className={'zoom-reset tabular-nums ' + zoomBtnClass}
            title="100%"
            onClick={() => onZoomChange(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className={zoomBtnClass}
            aria-label={m.ui_zoom_in({}, { locale: lang })}
            onClick={() => {
              const next = ZOOM_STOPS.find((s) => s > zoom + 0.01)
              onZoomChange(next ?? ZOOM_STOPS[ZOOM_STOPS.length - 1])
            }}
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-[var(--border-soft)]" aria-hidden="true" />
          <button
            className={'zoom-fit ' + zoomBtnClass}
            onClick={() => {
              const element = pane.current
              if (element)
                onZoomChange(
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
          className="minimap absolute right-4 bottom-4 z-[2] h-[138px] w-[182px] cursor-crosshair touch-none rounded-xl border border-[var(--border-soft)] bg-white/92 p-1 shadow-[var(--shadow-float)] backdrop-blur-md focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-gold)] max-[760px]:right-2.5 max-[760px]:bottom-2.5 max-[760px]:h-[96px] max-[760px]:w-[126px] max-[420px]:h-[78px] max-[420px]:w-[100px]"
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
            element.scrollBy({ left: move[0], top: move[1], behavior: 'auto' })
          }}
        >
          <svg
            ref={minimap}
            className="block size-full rounded-lg"
            viewBox={'0 0 ' + layout.width + ' ' + layout.height}
            preserveAspectRatio="none"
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
          </svg>
        </div>
      )}
    </div>
  )
}
