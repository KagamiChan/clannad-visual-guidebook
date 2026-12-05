import { useEffect, useMemo, useState } from 'react'
import manifestData from '../../generated/guide/manifest.json'
import type { LegacyPage, Manifest } from './types'

const manifest: Manifest = manifestData
const files = import.meta.glob<LegacyPage>('../../generated/pages/*.json', { import: 'default' })

function debugHref(page: number, node?: string, anchor?: string) {
  const query = new URLSearchParams()
  if (node) query.set('node', node)
  if (anchor) query.set('anchor', anchor)
  const suffix = query.toString()
  return '/debug/page/' + page + (suffix ? '?' + suffix : '')
}

export default function DebugPage({ page }: { page: number }) {
  const [data, setData] = useState<LegacyPage>(),
    [error, setError] = useState(''),
    [scale, setScale] = useState(0.46),
    [focus, setFocus] = useState('')
  const params = useMemo(() => new URLSearchParams(location.search), [])
  const requestedAnchor = params.get('anchor') ?? ''
  const anchorTarget = requestedAnchor ? manifest.anchorIndex[requestedAnchor] : undefined
  const requestedNode = params.get('node') ?? ''
  useEffect(() => {
    let live = true
    const load = files['../../generated/pages/' + page + '.json']
    if (!load) {
      setError('找不到这一页')
      return
    }
    load()
      .then((d) => {
        if (!live) return
        setData(d)
        const initial =
          requestedNode ||
          (anchorTarget && anchorTarget.page === page ? anchorTarget.nodeId : '')
        setFocus(initial)
      })
      .catch((e) => setError(String(e)))
    return () => {
      live = false
    }
  }, [page, requestedNode, anchorTarget])
  useEffect(() => {
    if (!data || !focus) return
    document.getElementById('dbg-' + focus)?.scrollIntoView({ block: 'center' })
  }, [data, focus])
  if (error || !data) return <p>{error || '正在载入页面…'}</p>
  const nodes = [...data.metadataNodes, ...data.nodes]
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const anchorNodes = new Map<string, string>()
  for (const n of nodes) for (const anchor of n.anchors) anchorNodes.set(anchor, n.id)
  for (const anchor of data.headerAnchors) {
    if (!anchorNodes.has(anchor) && data.nodes[0]) anchorNodes.set(anchor, data.nodes[0].id)
  }
  const gotolink = nodes.flatMap((n) =>
    n.jumps
      .filter((j) => j.kind === 'gotolink' && j.toAnchor)
      .map((j) => ({ from: n.id, anchor: j.toAnchor!, to: anchorNodes.get(j.toAnchor!) })),
  )
  const gotopage = nodes.flatMap((n) =>
    n.jumps
      .filter((j) => j.kind === 'gotopage')
      .map((j) => ({
        from: n.id,
        page: j.toPage!,
        anchor: j.toAnchor,
        node:
          (j.toAnchor && manifest.anchorIndex[j.toAnchor]?.nodeId) ||
          manifest.pageEntry[j.toPage!] ||
          undefined,
      })),
  )
  const boundary =
    data.page === 1 && data.metadataNodes.length && data.nodes.length
      ? Math.min(...data.nodes.map((n) => n.legacyRect.y)) - 18
      : undefined
  const ports = [
    ...data.boundaries.map((port) => ({
      ...port,
      targetPage: undefined as number | undefined,
      targetNodeIds: undefined as string[] | undefined,
    })),
    ...data.continuations.map((port) => ({
      ...port,
      targetPage: port.targetPage as number | undefined,
      targetNodeIds: port.targetNodeIds,
    })),
  ]
  // Ports, continuation stubs, jump labels and dashed lines can extend below
  // the last node; the drawing surface and scroll area must include all of them.
  const height = Math.max(
    300,
    ...nodes.map((n) => n.legacyRect.y + (n.legacyRect.height || 0) + 80),
    ...ports.map((port) => port.point.y + 80),
    ...data.edges.flatMap((edge) =>
      (edge.legacySegments ?? []).map((point) => point.y + 80),
    ),
    ...gotopage.map(({ from }) => (byId.get(from)?.legacyRect.y ?? 0) + 80),
  )
  return (
    <main className="debug">
      <header>
        <a href="/">攻略手册</a>
        <label>
          核对页{' '}
          <select value={page} onChange={(e) => location.assign(debugHref(+e.target.value))}>
            {Array.from({ length: 69 }, (_, i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <label>
          比例{' '}
          <input
            type="range"
            min=".25"
            max="1"
            step=".05"
            value={scale}
            onChange={(e) => setScale(+e.target.value)}
          />
        </label>
        <span>绿色 · 直接连线　橙色 · 导线还原　紫色虚线 · 跳转</span>
        {focus && (
          <button onClick={() => setFocus('')} aria-label="清除定位">
            清除定位：{focus}
          </button>
        )}
      </header>
      {requestedAnchor && anchorTarget && anchorTarget.page !== page && (
        <p className="debug-note">
          锚点 {requestedAnchor} 位于 P{anchorTarget.page}：
          <a href={debugHref(anchorTarget.page, anchorTarget.nodeId, requestedAnchor)}>前往</a>
        </p>
      )}
      {data.page === 0 && <p className="debug-note">P0 目录页：所有条目都在左侧面板。</p>}
      {data.page === 1 && (
        <p className="debug-note">
          P1：图例 {data.metadataNodes.length} 个节点；4月14日序章 {data.nodes.length} 个节点。
        </p>
      )}
      <div className="comparison">
        <div>
          <h2>
            重建图 · {data.header?.dateC}
            {focus ? ' · 定位 ' + focus : ''}
          </h2>
          <div className="sheet">
            <svg
              role="img"
              aria-label="原坐标流程图"
              width={2450 * scale}
              height={height * scale}
              viewBox={'0 0 2450 ' + height}
            >
              {data.boards.map((b) => (
                <rect
                  key={b.boardId}
                  x="5"
                  width="1580"
                  y={b.y1 - 25}
                  height={b.y2 - b.y1 + 65}
                  fill="#e7edef"
                />
              ))}
              {boundary !== undefined && (
                <g>
                  <line
                    x1="0"
                    x2="2450"
                    y1={boundary}
                    y2={boundary}
                    stroke="#8254a2"
                    strokeDasharray="10 6"
                  />
                  <text x="10" y={boundary - 6} fontSize="18" fill="#8254a2">
                    图例 / 4月14日序章
                  </text>
                </g>
              )}
              {gotolink.map(({ from, to, anchor }) => {
                const source = byId.get(from),
                  target = to && byId.get(to)
                if (!source || !target) return null
                const x1 = source.legacyRect.x + source.legacyRect.width / 2,
                  y1 = source.legacyRect.y + source.legacyRect.height,
                  x2 = target.legacyRect.x + target.legacyRect.width / 2,
                  y2 = target.legacyRect.y
                return (
                  <g
                    key={from + '-' + anchor}
                    className="golink"
                    onClick={() => setFocus(target.id)}
                    role="button"
                    aria-label={'页内跳转 ' + anchor}
                    style={{ cursor: 'pointer' }}
                  >
                    <path
                      className="golink-hit"
                      d={'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="22"
                      pointerEvents="stroke"
                    />
                    <path
                      d={'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2}
                      fill="none"
                      stroke="#8254a2"
                      strokeWidth="4"
                      strokeDasharray="8 4"
                      markerEnd="url(#dbg-arrow)"
                      pointerEvents="none"
                    />
                    <text
                      x={(x1 + x2) / 2}
                      y={(y1 + y2) / 2}
                      fontSize="16"
                      fill="#8254a2"
                      pointerEvents="none"
                    >
                      ↩ {anchor}
                    </text>
                    <title>
                      页内跳转 {from} → {target.id}
                    </title>
                  </g>
                )
              })}
              {data.edges.map((e) => (
                <polyline
                  key={e.id}
                  data-source={e.adjudicated ? 'adjudicated' : e.source}
                  points={e.legacySegments?.map((p) => p.x + ',' + p.y).join(' ')}
                  fill="none"
                  strokeDasharray={e.adjudicated ? '3 3' : undefined}
                  stroke={
                    e.adjudicated
                      ? '#b03a48'
                      : e.source === 'direct'
                        ? '#26775f'
                        : '#c7641d'
                  }
                  strokeWidth="5"
                >
                  <title>{e.id + (e.correction ? '（修正 ' + e.correction + '）' : '')}</title>
                </polyline>
              ))}
              {ports.map((b, i) => (
                <g key={i}>
                  {b.connections.map((c) => (
                    <polyline
                      key={c.nodeId}
                      points={c.path.map((p) => p.x + ',' + p.y).join(' ')}
                      fill="none"
                      stroke={b.targetPage !== undefined ? '#8254a2' : '#c7641d'}
                      strokeWidth="4"
                      strokeDasharray={b.targetPage !== undefined ? '8 4' : undefined}
                    />
                  ))}
                  {b.targetPage !== undefined ? (
                    <a
                      href={debugHref(
                        b.targetPage,
                        b.targetNodeIds?.[0] ?? manifest.pageEntry[b.targetPage] ?? undefined,
                      )}
                      aria-label={'转到第' + b.targetPage + '页'}
                    >
                      <rect
                        x={b.point.x - 24}
                        y={b.point.y - 24}
                        width={260}
                        height={48}
                        fill="transparent"
                        pointerEvents="all"
                      />
                      <circle cx={b.point.x} cy={b.point.y} r="13" fill="#8254a2" />
                      <text
                        x={b.point.x + 16}
                        y={b.point.y}
                        fill="#8254a2"
                        fontSize="18"
                        pointerEvents="none"
                      >
                        P{b.targetPage}
                        {b.targetNodeIds?.[0] ? ' · ' + b.targetNodeIds[0] : ''}
                      </text>
                    </a>
                  ) : (
                    <circle cx={b.point.x} cy={b.point.y} r="5" fill="#8254a2" />
                  )}
                </g>
              ))}
              {nodes.map((n) => {
                const r = n.legacyRect
                return (
                  <g
                    key={n.id}
                    id={'dbg-' + n.id}
                    data-node={n.id}
                    className={focus === n.id ? 'focused' : ''}
                  >
                    <rect
                      x={r.x}
                      y={r.y}
                      width={r.width || 350}
                      height={r.height}
                      rx="8"
                      fill="#fffaf1"
                      stroke={n.jumps.length ? '#8254a2' : '#57735e'}
                      strokeWidth={focus === n.id ? 6 : 3}
                      strokeDasharray={n.jumps.length ? '6 3' : undefined}
                    />
                    <text x={r.x + 8} y={r.y + 24} fontSize="16">
                      {n.text.slice(0, 30)}
                    </text>
                    <title>
                      {n.text} {n.jumps.map((j) => j.toAnchor || j.toPage).join(' ')}
                    </title>
                  </g>
                )
              })}
              {gotopage.map(({ from, page: target, anchor, node }) => {
                const source = byId.get(from)
                if (!source) return null
                const x = source.legacyRect.x + source.legacyRect.width + 8,
                  y = source.legacyRect.y + 8
                return (
                  <a
                    key={from + '-' + target + '-' + (anchor ?? '')}
                    href={debugHref(target, node, anchor)}
                  >
                    <rect x={x} y={y} width={90} height={24} rx="4" fill="#efe3f5" />
                    <text x={x + 6} y={y + 17} fontSize="15" fill="#6b3d8a">
                      → P{target}
                    </text>
                    <title>
                      跳转到 P{target}
                      {anchor ? ' · ' + anchor : ''}
                    </title>
                  </a>
                )
              })}
              <defs>
                <marker
                  id="dbg-arrow"
                  markerWidth="6"
                  markerHeight="6"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0 0 L6 3 L0 6" fill="#8254a2" />
                </marker>
              </defs>
            </svg>
          </div>
        </div>
        <div>
          <h2>原版 · P{page}</h2>
          <div className="sheet">
            <iframe
              title="原版攻略"
              style={{
                width: 2450,
                height: height + 300,
                transform: 'scale(' + scale + ')',
                transformOrigin: '0 0',
              }}
              src={'/guidebook/cvg.html?page=' + page}
            />
          </div>
        </div>
      </div>
      {data.corrections.length > 0 && (
        <details open>
          <summary>已核实的原稿修正（{data.corrections.length}）</summary>
          {data.corrections.map((c) => (
            <p key={c.from + c.to}>
              {c.from} → {c.to}　
              {c.added ? '补回原稿缺失出口' : c.correctedFrom ? '父节点修正为 ' + c.correctedFrom : '忽略入口自连'}
              {c.source && <small>（{c.source}）</small>}
            </p>
          ))}
        </details>
      )}
    </main>
  )
}
