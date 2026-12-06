import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  Check,
  Circle,
  Diamond,
  Flag,
  GitBranch,
  Maximize2,
  MessageSquareText,
  Minus,
  Plus,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { GraphNode, Pt, Section } from './types'
import { m, type Lang } from './i18n'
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
  kind?: 'flow' | 'label'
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
      label?: boolean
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
  date: '#21473c',
  quit: '#7c3238',
  condition: '#f5e1b5',
  block: '#e6ddf0',
  title_badge: '#e6ddf0',
  selection: '#d5eaf0',
  option: '#e5efe0',
}

function minimapFill(kind: string): string {
  return KIND_FILL[kind] ?? '#e8eedf'
}

function NodeKindIcon({ kind }: { kind: string }) {
  const props = { className: 'node-kind-ico', size: 13, strokeWidth: 2, 'aria-hidden': true as const }
  switch (kind) {
    case 'selection':
      return <GitBranch {...props} />
    case 'condition':
      return <Diamond {...props} />
    case 'date':
      return <Calendar {...props} />
    case 'quit':
      return <Flag {...props} />
    case 'title_badge':
      return <Sparkles {...props} />
    default:
      return null
  }
}

function toChartLayout(layout: ReturnType<typeof computeLayout>, data: Section): Layout {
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
      label: node.label,
      component: node.component,
      kind: kindById.get(node.id),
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
  filter,
  visited,
  met,
  textOf,
  lang,
}: {
  data: Section
  focus: string
  zoom: number
  onZoomChange: (next: number) => void
  onSelect: (n: GraphNode) => void
  onJump: (j: GraphNode['jumps'][number]) => void
  jumpLabel: (j: GraphNode['jumps'][number]) => string
  filter: string
  visited: string[]
  met: string[]
  textOf: (node: GraphNode) => string
  lang: Lang
}) {
  const [hovered, setHovered] = useState('')
  const [measureEpoch, setMeasureEpoch] = useState(0)
  const [view, setView] = useState({ x: 0, y: 0, width: 0, height: 0 })
  const pane = useRef<HTMLDivElement>(null)
  const minimap = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)

  // The first render (server and hydration) uses deterministic fallback
  // metrics so the markup is identical in both environments. After mounting,
  // canvas metrics and the loaded webfont refine the same layout in place.
  const measureText = useMemo<TextMeasure | undefined>(() => {
    if (!measureEpoch || typeof document === 'undefined') return undefined
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return undefined
    const cache = new Map<string, number>()
    return (text, fontPx, weight) => {
      const key = weight + '|' + fontPx + '|' + text
      const cached = cache.get(key)
      if (cached !== undefined) return cached
      context.font = `${weight} ${fontPx}px 'Source Sans 3', 'Microsoft YaHei', system-ui, sans-serif`
      const width = context.measureText(text).width
      cache.set(key, width)
      return width
    }
  }, [measureEpoch])

  useEffect(() => {
    let active = true
    setMeasureEpoch((value) => value + 1)
    if (typeof document === 'undefined' || !document.fonts) {
      return () => {
        active = false
      }
    }
    document.fonts.ready.then(() => {
      if (active) setMeasureEpoch((value) => value + 1)
    })
    return () => {
      active = false
    }
  }, [])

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
      const asides = node.asideNotes ?? []
      const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
      const actions = [
        ...(node.comment ? [m.ui_note_short({}, { locale: lang }) + ' ' + node.comment.number] : []),
        ...(isDateExit ? [] : (node.jumps ?? []).map((jump) => jumpLabel(jump) + ' ↗')),
      ]
      return { meta: '', title: textOf(node), badges, asides, actions }
    },
    [lang, textOf, jumpLabel],
  )

  const layout = useMemo(() => {
    try {
      return toChartLayout(
        computeLayout(data, {
          contentOf,
          measureText,
        }),
        data,
      )
    } catch (cause) {
      console.error('custom layout failed', cause)
      return null
    }
  }, [data, contentOf, measureText])

  useLayoutEffect(() => {
    const element = pane.current
    if (!element || !layout) return
    const node = layout.nodes[focus] || layout.nodes[data.nodes[0]?.id]
    if (!node) return
    element.scrollTo({
      left: (node.x + node.width / 2) * zoom + 28 - element.clientWidth / 2,
      top: node.y * zoom - 32,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [focus, layout, data, zoom])

  useLayoutEffect(() => {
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
  }, [layout, zoom])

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

  if (!layout) return <p role="alert">{m.ui_load_failed({}, { locale: lang })}</p>
  return (
    <div className="chart-shell" data-engine="custom">
      <div
        className="viewport"
        ref={pane}
        aria-label={m.ui_chart_aria({}, { locale: lang })}
        tabIndex={0}
        onPointerDown={(e) => {
          if (
            e.pointerType !== 'mouse' ||
            e.button !== 0 ||
            (e.target as Element).closest('button')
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
            width: layout.width * zoom + 56,
            height: layout.height * zoom + 80,
            position: 'relative',
          }}
        >
          <div
            className="canvas"
            style={{
              width: layout.width,
              height: layout.height,
              transform: 'scale(' + zoom + ')',
            }}
          >
            <svg width={layout.width} height={layout.height} aria-hidden="true">
              <defs>
                <marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#7c9385" />
                </marker>
                <marker id="arrow-active" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.7 L6 3.5 L0.5 6.3 Z" fill="#c17a25" />
                </marker>
              </defs>
              {layout.paths.map((edge, index) => {
                const labelEdge = edge.kind ? edge.kind === 'label' : edge.id.startsWith('label-')
                const activeNode = hovered || focus
                const highlighted =
                  !labelEdge &&
                  !!activeNode &&
                  (edge.from === activeNode || edge.to === activeNode)
                return (
                  <path
                    key={edge.id + '-' + index}
                    data-edge={edge.id}
                    data-kind={labelEdge ? 'label' : 'flow'}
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
                    className={highlighted ? 'edge-path is-highlighted' : 'edge-path'}
                    stroke={highlighted ? '#c17a25' : labelEdge ? '#a07a4a' : '#7c9385'}
                    strokeDasharray={labelEdge ? '4 4' : undefined}
                    strokeWidth={highlighted ? '2.2' : '1.65'}
                    fill="none"
                    markerEnd={highlighted ? 'url(#arrow-active)' : 'url(#arrow)'}
                  />
                )
              })}
            </svg>
            {data.nodes.map((node) => {
              const point = layout.nodes[node.id]
              if (!point) return null
              const content = contentOf(node)
              const primary = () => {
                const jump = node.jumps?.[0]
                if (jump && !node.comment) onJump(jump)
                else onSelect(node)
              }
              const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
              const isVisited = visited.includes(node.id)
              const isMet = met.includes(node.id)
              const hasActions = Boolean(node.comment) || (!isDateExit && (node.jumps?.length ?? 0) > 0)
              return (
                <div
                  key={node.id}
                  data-node={node.id}
                  data-layer={point.layer}
                  data-order={point.order}
                  data-component={point.component}
                  data-label={point.label ? 'true' : undefined}
                  data-met={isMet ? 'true' : undefined}
                  onMouseEnter={() => setHovered(node.id)}
                  onMouseLeave={() => setHovered((cur) => (cur === node.id ? '' : cur))}
                  className={
                    'node ' +
                    node.kind +
                    (isDateExit ? ' date-exit' : '') +
                    (focus === node.id ? ' focused' : '') +
                    (isVisited ? ' visited' : '') +
                    (isMet ? ' met' : '') +
                    (filter &&
                    !(node.routeBadges ?? []).some((badge) => badge.key === filter)
                      ? ' muted'
                      : '')
                  }
                  style={{
                    left: point.x,
                    top: point.y,
                    height: point.height,
                    width: point.width,
                  }}
                >
                  <button className="node-main" onClick={primary}>
                    <span className="node-title-row">
                      <NodeKindIcon kind={node.kind} />
                      <strong>{content.title}</strong>
                      {isDateExit && (
                        <span className="node-exit-arrow" aria-hidden="true">
                          <ArrowRight size={14} strokeWidth={2.2} />
                        </span>
                      )}
                      {(isMet || isVisited) && (
                        <span className="node-marks">
                          {isMet && (
                            <span
                              className="node-met-mark"
                              title={m.ui_progress_met({}, { locale: lang })}
                              aria-label={m.ui_progress_met({}, { locale: lang })}
                            >
                              <BadgeCheck size={14} strokeWidth={2.3} aria-hidden="true" />
                            </span>
                          )}
                          {isVisited && (
                            <span
                              className="node-visited-mark"
                              title={m.ui_visited({}, { locale: lang })}
                              aria-label={m.ui_visited({}, { locale: lang })}
                            >
                              <Check size={13} strokeWidth={2.5} />
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                    {!!node.routeBadges?.length && (
                      <span className="node-badges">
                        {node.routeBadges.map((badge, badgeIndex) => {
                          const effect =
                            badge.effect === 'enter'
                              ? m.ui_enter({}, { locale: lang })
                              : badge.effect === 'exit'
                                ? m.ui_exit({}, { locale: lang })
                                : m.ui_untrigger({}, { locale: lang })
                          const label = badge.label || effect
                          return (
                            <i
                              className={badge.effect}
                              key={badgeIndex}
                              title={effect + (badge.label && badge.label !== effect ? ' · ' + badge.label : '')}
                            >
                              {badge.effect === 'enter' ? (
                                <Plus size={10} strokeWidth={2.6} aria-hidden="true" />
                              ) : badge.effect === 'exit' ? (
                                <Minus size={10} strokeWidth={2.6} aria-hidden="true" />
                              ) : (
                                <Circle size={8} strokeWidth={2.4} aria-hidden="true" />
                              )}
                              <span>{label}</span>
                            </i>
                          )
                        })}
                      </span>
                    )}
                    {node.asideNotes?.map((note) => (
                      <em key={note}>{note}</em>
                    ))}
                  </button>
                  {hasActions && (
                    <span className="node-actions">
                      {node.comment && (
                        <button
                          className="comment"
                          aria-label={m.ui_open_comment({}, { locale: lang }) + ' ' + node.comment.number}
                          onClick={() => onSelect(node)}
                        >
                          <MessageSquareText size={11} strokeWidth={2} aria-hidden="true" />
                          <span>
                            {m.ui_note_short({}, { locale: lang })} {node.comment.number}
                          </span>
                        </button>
                      )}
                      {!isDateExit &&
                        (node.jumps ?? []).map((jump, jumpIndex) => {
                          const target = jumpLabel(jump)
                          return (
                            <button
                              className="node-jump"
                              key={jumpIndex}
                              aria-label={m.ui_jump_to_page({ target }, { locale: lang })}
                              onClick={() => onJump(jump)}
                            >
                              <span>{target}</span>
                              <ArrowUpRight size={11} strokeWidth={2.2} aria-hidden="true" />
                            </button>
                          )
                        })}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="zoom">
        <button
          aria-label={m.ui_zoom_out({}, { locale: lang })}
          onClick={() => {
            const prev = [...ZOOM_STOPS].reverse().find((s) => s < zoom - 0.01)
            onZoomChange(prev ?? ZOOM_STOPS[0])
          }}
        >
          <ZoomOut size={15} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          className="zoom-reset"
          title="100%"
          onClick={() => onZoomChange(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          aria-label={m.ui_zoom_in({}, { locale: lang })}
          onClick={() => {
            const next = ZOOM_STOPS.find((s) => s > zoom + 0.01)
            onZoomChange(next ?? ZOOM_STOPS[ZOOM_STOPS.length - 1])
          }}
        >
          <ZoomIn size={15} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          className="zoom-fit"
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
      <div
        className="minimap"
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
          viewBox={'0 0 ' + layout.width + ' ' + layout.height}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {layout.paths.map((edge, index) => (
            <path
              key={'mini-' + edge.id + '-' + index}
              d={edge.d}
              fill="none"
              stroke={edge.kind === 'label' ? '#b39469' : '#9fb298'}
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              opacity="0.55"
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
              stroke="#7f9384"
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
          />
        </svg>
      </div>
    </div>
  )
}
