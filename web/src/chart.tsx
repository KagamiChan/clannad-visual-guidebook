import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GraphNode, Pt, Section } from './types'
import { kindLabel, m, type Lang } from './i18n'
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

const KIND_FILL: Record<string, string> = {
  date: '#2b5045',
  quit: '#2b5045',
  condition: '#f3e3bd',
  block: '#e6ddf0',
  title_badge: '#e6ddf0',
  selection: '#dcecf0',
  option: '#eef3e6',
}

function minimapFill(kind: string): string {
  return KIND_FILL[kind] ?? '#e8eedf'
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
  onSelect,
  onJump,
  filter,
  visited,
  textOf,
  lang,
}: {
  data: Section
  focus: string
  onSelect: (n: GraphNode) => void
  onJump: (j: GraphNode['jumps'][number]) => void
  filter: string
  visited: string[]
  textOf: (node: GraphNode) => string
  lang: Lang
}) {
  const [zoom, setZoom] = useState(0.85)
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
      const blockLabel = node.boardId
        ? data.subgraphs?.find((board) => board.boardId === node.boardId)?.label || ''
        : ''
      const meta =
        kindLabel(lang, node.kind) +
        (node.boardId ? ' · ' + m.ui_block_label({}, { locale: lang }) + ' ' + blockLabel : '') +
        (visited.includes(node.id) ? '　' + m.ui_visited({}, { locale: lang }) : '') +
        (node.comment ? '　' + m.ui_note_short({}, { locale: lang }) + ' ' + node.comment.number : '')
      const badges = (node.routeBadges ?? []).map((badge) => {
        const effect =
          badge.effect === 'enter'
            ? m.ui_enter({}, { locale: lang })
            : badge.effect === 'exit'
              ? m.ui_exit({}, { locale: lang })
              : m.ui_untrigger({}, { locale: lang })
        const label = badge.label
        return effect + (label && label !== effect ? ' · ' + label : '')
      })
      const asides = node.asideNotes ?? []
      const actions = [
        ...(node.comment ? [m.ui_note_short({}, { locale: lang }) + ' ' + node.comment.number] : []),
        ...(node.jumps ?? []).map((jump) => '→ P' + jump.target.page),
      ]
      return { meta, title: textOf(node), badges, asides, actions }
    },
    [data.subgraphs, visited, lang, textOf],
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
                <marker id="arrow" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto">
                  <path d="M0 0 L6 3 L0 6" fill="#7f9384" />
                </marker>
              </defs>
              {layout.paths.map((edge, index) => {
                const labelEdge = edge.kind ? edge.kind === 'label' : edge.id.startsWith('label-')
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
                    stroke={labelEdge ? '#a07a4a' : '#7f9384'}
                    strokeDasharray={labelEdge ? '4 4' : undefined}
                    strokeWidth="1.6"
                    fill="none"
                    markerEnd="url(#arrow)"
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
              return (
                <div
                  key={node.id}
                  data-node={node.id}
                  data-layer={point.layer}
                  data-order={point.order}
                  data-component={point.component}
                  data-label={point.label ? 'true' : undefined}
                  className={
                    'node ' +
                    node.kind +
                    (focus === node.id ? ' focused' : '') +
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
                    <small>{content.meta}</small>
                    <strong>{content.title}</strong>
                    {!!node.routeBadges?.length && (
                      <span>
                        {node.routeBadges.map((badge, badgeIndex) => {
                          const effect =
                            badge.effect === 'enter'
                              ? m.ui_enter({}, { locale: lang })
                              : badge.effect === 'exit'
                                ? m.ui_exit({}, { locale: lang })
                                : m.ui_untrigger({}, { locale: lang })
                          const label = badge.label
                          return (
                            <i className={badge.effect} key={badgeIndex}>
                              {effect}
                              {label && label !== effect ? ' · ' + label : ''}
                            </i>
                          )
                        })}
                      </span>
                    )}
                    {node.asideNotes?.map((note) => (
                      <em key={note}>{note}</em>
                    ))}
                  </button>
                  {(node.comment || (node.jumps?.length ?? 0) > 0) && (
                    <span className="node-actions">
                      {node.comment && (
                        <button
                          className="comment"
                          aria-label={m.ui_open_comment({}, { locale: lang }) + ' ' + node.comment.number}
                          onClick={() => onSelect(node)}
                        >
                          {m.ui_note_short({}, { locale: lang })} {node.comment.number}
                        </button>
                      )}
                      {(node.jumps ?? []).map((jump, jumpIndex) => (
                        <button
                          className="node-jump"
                          key={jumpIndex}
                          aria-label={m.ui_jump_to_page(
                            { page: jump.target.page },
                            { locale: lang },
                          )}
                          onClick={() => onJump(jump)}
                        >
                          → P{jump.target.page}
                        </button>
                      ))}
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
          onClick={() => setZoom((value) => Math.max(0.15, value - 0.1))}
        >
          −
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          aria-label={m.ui_zoom_in({}, { locale: lang })}
          onClick={() => setZoom((value) => Math.min(1.8, value + 0.1))}
        >
          ＋
        </button>
        <button
          onClick={() => {
            const element = pane.current
            if (element)
              setZoom(
                Math.min(
                  (element.clientWidth - 64) / layout.width,
                  (element.clientHeight - 64) / layout.height,
                  1,
                ),
              )
          }}
        >
          {m.ui_fit({}, { locale: lang })}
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
