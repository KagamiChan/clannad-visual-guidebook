import { useEffect, useState } from 'react'
import type { LegacyPage } from './types'

const files = import.meta.glob<LegacyPage>('../../generated/pages/*.json', { import: 'default' })
export default function DebugPage({ page }: { page: number }) {
  const [data, setData] = useState<LegacyPage>(),
    [error, setError] = useState(''),
    [scale, setScale] = useState(0.46)
  useEffect(() => {
    let live = true
    const load = files['../../generated/pages/' + page + '.json']
    if (!load) {
      setError('找不到这一页')
      return
    }
    load()
      .then((d) => {
        if (live) setData(d)
      })
      .catch((e) => setError(String(e)))
    return () => {
      live = false
    }
  }, [page])
  if (error || !data) return <p>{error || '正在载入页面…'}</p>
  const nodes = [...data.metadataNodes, ...data.nodes],
    height = Math.max(300, ...nodes.map((n) => n.legacyRect.y + 100))
  return (
    <main className="debug">
      <header>
        <a href="/">攻略手册</a>
        <label>
          核对页{' '}
          <select value={page} onChange={(e) => location.assign('/debug/page/' + e.target.value)}>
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
        <span>绿色 · 直接连线　橙色 · 导线还原　紫色 · 跳转</span>
      </header>
      <div className="comparison">
        <div>
          <h2>重建图 · {data.header.dateC}</h2>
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
              {data.edges.map((e) => (
                <polyline
                  key={e.id}
                  data-source={e.source}
                  points={e.legacySegments?.map((p) => p.x + ',' + p.y).join(' ')}
                  fill="none"
                  strokeDasharray={e.source === 'restored' ? '8 4' : undefined}
                  stroke={e.source === 'direct' ? '#26775f' : '#c7641d'}
                  strokeWidth="5"
                >
                  <title>{e.id}</title>
                </polyline>
              ))}
              {[...data.boundaries, ...data.continuations].map((b, i) => (
                <g key={i}>
                  {b.connections.map((c) => (
                    <polyline
                      key={c.nodeId}
                      points={c.path.map((p) => p.x + ',' + p.y).join(' ')}
                      fill="none"
                      stroke={'targetPage' in b ? '#8254a2' : '#c7641d'}
                      strokeWidth="4"
                      strokeDasharray={'targetPage' in b ? '8 4' : undefined}
                    />
                  ))}
                  <circle cx={b.point.x} cy={b.point.y} r="5" fill="#8254a2" />
                </g>
              ))}
              {nodes.map((n) => {
                const r = n.legacyRect
                return (
                  <g key={n.id} data-node={n.id}>
                    <rect
                      x={r.x}
                      y={r.y}
                      width={r.width || 350}
                      height={r.height}
                      rx="8"
                      fill="#fffaf1"
                      stroke={n.jumps.length ? '#8254a2' : '#57735e'}
                      strokeWidth="3"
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
              {data.continuations.map((c) => (
                <a key={c.targetPage} href={'/debug/page/' + c.targetPage}>
                  <circle {...{ cx: c.point.x, cy: c.point.y }} r="13" fill="#8254a2" />
                  <text x={c.point.x + 16} y={c.point.y}>
                    P{c.targetPage}
                  </text>
                </a>
              ))}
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
        <details>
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

