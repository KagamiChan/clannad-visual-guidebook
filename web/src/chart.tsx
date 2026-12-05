import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ELK from 'elkjs/lib/elk-api.js'
import workerUrl from 'elkjs/lib/elk-worker.min.js?url'
import type { ElkNode } from 'elkjs/lib/elk-api'
import type { GraphNode, Pt, Section } from './types'
import { UI, tr, type Editorial, type Lang } from './i18n'

const elk = new ELK({ workerUrl })
type Layout = {
  width: number
  height: number
  nodes: Record<string, Pt & { height: number }>
  paths: { id: string; d: string }[]
}
async function arrange(data: Section, textOf: (node: GraphNode) => string): Promise<Layout> {
  const graph = await elk.layout<ElkNode>({
    id: data.sectionId,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '26',
      'elk.layered.spacing.nodeNodeBetweenLayers': '48',
    },
    children: data.nodes.map((n) => ({
      id: n.id,
      width: 224,
      height:
        65 +
        Math.ceil(textOf(n).length / 12) * 22 +
        Math.ceil(n.routeBadges.length / 3) * 24 +
        (n.asideNotes?.length || 0) * 40 +
        (n.comment || n.jumps.length ? 30 : 0),
    })),
    edges: [
      ...data.edges.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
      ...data.nodes
        .filter((n) => n.attachedTo)
        .map((n) => ({ id: 'label-' + n.id, sources: [n.id], targets: [n.attachedTo!] })),
    ],
  })
  const nodes: Layout['nodes'] = {}
  for (const n of graph.children || []) nodes[n.id] = { x: n.x!, y: n.y!, height: n.height! }
  return {
    width: graph.width!,
    height: graph.height!,
    nodes,
    paths: (graph.edges || []).flatMap((e) =>
      (e.sections || []).map((s) => ({
        id: e.id,
        d: [s.startPoint, ...(s.bendPoints || []), s.endPoint]
          .map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y)
          .join(' '),
      })),
    ),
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
  editorial,
}: {
  data: Section
  focus: string
  onSelect: (n: GraphNode) => void
  onJump: (j: GraphNode['jumps'][number]) => void
  filter: string
  visited: string[]
  textOf: (node: GraphNode) => string
  lang: Lang
  editorial: Editorial
}) {
  const ui = UI[lang]
  const [layout, setLayout] = useState<Layout>(),
    [error, setError] = useState(''),
    [zoom, setZoom] = useState(0.85)
  const pane = useRef<HTMLDivElement>(null),
    drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  useEffect(() => {
    let active = true
    arrange(data, textOf)
      .then((g) => {
        if (active) setLayout(g)
      })
      .catch((e) => {
        if (active) setError(String(e))
      })
    return () => {
      active = false
    }
  }, [data, textOf])
  useLayoutEffect(() => {
    const el = pane.current
    if (!el || !layout) return
    const n = layout.nodes[focus] || layout.nodes[data.nodes[0].id]
    el.scrollTo({
      left: (n.x + 112) * zoom + 28 - el.clientWidth / 2,
      top: n.y * zoom - 32,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [focus, layout, data, zoom])
  if (error) return <p role="alert">{error}</p>
  if (!layout) return <p role="status">{ui.loadingLayout}</p>
  return (
    <div className="chart-shell">
      <div
        className="viewport"
        ref={pane}
        aria-label={ui.chartAria}
        tabIndex={0}
        onPointerDown={(e) => {
          if (
            e.pointerType !== 'mouse' ||
            e.button !== 0 ||
            (e.target as Element).closest('button')
          )
            return
          const el = e.currentTarget
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
          el.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d) {
            e.currentTarget.scrollLeft = d.left + d.x - e.clientX
            e.currentTarget.scrollTop = d.top + d.y - e.clientY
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
            style={{ width: layout.width, height: layout.height, transform: 'scale(' + zoom + ')' }}
          >
            <svg width={layout.width} height={layout.height} aria-hidden="true">
              <defs>
                <marker id="arrow" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto">
                  <path d="M0 0 L6 3 L0 6" fill="#7f9384" />
                </marker>
              </defs>
              {layout.paths.map((e) => {
                const labelEdge = e.id.startsWith('label-')
                return (
                  <path
                    key={e.id}
                    data-edge={e.id}
                    data-kind={labelEdge ? 'label' : 'flow'}
                    d={e.d}
                    stroke={labelEdge ? '#a07a4a' : '#7f9384'}
                    strokeDasharray={labelEdge ? '4 4' : undefined}
                    strokeWidth="1.6"
                    fill="none"
                    markerEnd="url(#arrow)"
                  />
                )
              })}
            </svg>
            {data.nodes.map((n) => {
              const p = layout.nodes[n.id]
              const primary = () => {
                const jump = n.jumps[0]
                if (jump && !n.comment) onJump(jump)
                else onSelect(n)
              }
              return (
                <div
                  key={n.id}
                  data-node={n.id}
                  className={
                    'node ' +
                    n.kind +
                    (focus === n.id ? ' focused' : '') +
                    (filter && !n.routeBadges.some((b) => b.label === filter) ? ' muted' : '')
                  }
                  style={{ left: p.x, top: p.y, height: p.height }}
                >
                  <button className="node-main" onClick={primary}>
                    <small>
                      {ui.kinds[n.kind] ?? n.kind}
                      {n.boardId
                        ? ' · ' +
                          ui.blockLabel +
                          ' ' +
                          (data.subgraphs.find((b) => b.boardId === n.boardId)?.label || '')
                        : ''}
                      {visited.includes(n.id) ? '　' + ui.visited : ''}
                      {n.comment ? '　' + ui.noteShort + ' ' + n.comment.number : ''}
                    </small>
                    <strong>{textOf(n)}</strong>
                    {!!n.routeBadges.length && (
                      <span>
                        {n.routeBadges.map((b, i) => {
                          const effect =
                            b.effect === 'enter'
                              ? ui.enter
                              : b.effect === 'exit'
                                ? ui.exit
                                : ui.untrigger
                          const label = tr(b.label, lang, editorial)
                          return (
                            <i className={b.effect} key={i}>
                              {effect}
                              {label && label !== effect ? ' · ' + label : ''}
                            </i>
                          )
                        })}
                      </span>
                    )}
                    {n.asideNotes?.map((note) => (
                      <em key={note}>{tr(note, lang, editorial)}</em>
                    ))}
                  </button>
                  {(n.comment || n.jumps.length > 0) && (
                    <span className="node-actions">
                      {n.comment && (
                        <button
                          className="comment"
                          aria-label={ui.openComment + ' ' + n.comment.number}
                          onClick={() => onSelect(n)}
                        >
                          {ui.noteShort} {n.comment.number}
                        </button>
                      )}
                      {n.jumps.map((jump, i) => (
                        <button
                          className="node-jump"
                          key={i}
                          aria-label={ui.jumpToPage(jump.target.page)}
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
        <button aria-label={ui.zoomOut} onClick={() => setZoom((v) => Math.max(0.15, v - 0.1))}>
          −
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button aria-label={ui.zoomIn} onClick={() => setZoom((v) => Math.min(1.8, v + 0.1))}>
          ＋
        </button>
        <button
          onClick={() => {
            const el = pane.current
            if (el)
              setZoom(
                Math.min(
                  (el.clientWidth - 64) / layout.width,
                  (el.clientHeight - 64) / layout.height,
                  1,
                ),
              )
          }}
        >
          {ui.fit}
        </button>
      </div>
    </div>
  )
}
