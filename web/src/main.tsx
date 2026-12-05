import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
import type { Manifest, Section, GraphNode } from './types'
import { Chart } from './chart'
import manifestData from '../../generated/guide/manifest.json'
import './style.css'

const manifest: Manifest = manifestData
const searchDocs = manifest.searchIndex.map((r) => ({ ...r, haystack: r.keywords.toLowerCase() }))
const resultLimit = 60
const sections = import.meta.glob<Section>('../../generated/guide/sections/*/*.json', {
  import: 'default',
})
const events = [
  '智代64HIT',
  '有纪宁的咒语/体育仓库',
  '3对3篮球赛',
  '伪女友事件',
  '风子大师',
  '琴美好感度',
  '枪战游戏/业余棒球',
  '毕业典礼',
]
const legendEvents = [
  '智代64HIT',
  '有纪宁的咒语/体育仓库事件',
  '3对3篮球赛',
  '伪女友事件',
  '风子大师',
  '琴美好感度',
  '枪战游戏/业余棒球',
  '毕业典礼（AFTER STORY）',
]
function linkify(line: string) {
  return line.split(/(https?:\/\/[^\s]+)/g).map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  )
}
type TocEntry = {
  id: string
  text: string
  credits?: string
  labelC?: string
  labelE?: string
  pageNumber?: string
  jumps: { kind: string; toPage?: number; toAnchor?: string }[]
}
const contents = manifestData.contents as TocEntry[]
const marks = [
  '64HIT',
  'Spell',
  'Basketball',
  'FakeGF',
  'Master',
  'Impression',
  'Baseball',
  'Graduation',
]
const icons = import.meta.glob('../../guidebook/Ori/Comment/Comment_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const routeIcons = import.meta.glob('../../guidebook/Ori/Title/Title_Mark_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const miscLogos = import.meta.glob('../../guidebook/Ori/Misc/Misc_Logo_*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const creditLogos = [
  {
    key: 'kami',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_01.png'],
    alt: '神创工程组标志',
    match: /神创|kamikey\.com/i,
  },
  {
    key: 'keyfc',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_02.png'],
    alt: 'Key Fans Club 标志',
    match: /Key Fans Club|keyfc\.net/i,
  },
  {
    key: 'clannad',
    src: miscLogos['../../guidebook/Ori/Misc/Misc_Logo_03.png'],
    alt: 'CLANNAD 中文化标志',
    match: /中文化|光坂高校中文部/,
  },
]
function routeIcon(id: string) {
  const name =
    id === 'after-story' ? 'Nagisa' : id === 'events' ? 'Public' : id[0].toUpperCase() + id.slice(1)
  return routeIcons['../../guidebook/Ori/Title/Title_Mark_' + name + '.png']
}
function eventIcon(mark: string, active: boolean) {
  return icons['../../guidebook/Ori/Comment/Comment_Mark_' + mark + '[' + (active ? 'A' : 'B') + '].png']
}
function locationState() {
  const p = new URLSearchParams(location.hash.slice(1))
  return { section: p.get('section') || 'public/1', node: p.get('node') || '' }
}
function legacyDayKey() {
  const match = location.pathname.match(/^\/day\/([^/]+)\/?$/)
  if (!match) return ''
  const raw = decodeURIComponent(match[1])
  const parts = raw.match(/^(\d{1,2})-(\d{1,2})$/)
  return parts ? parts[1].padStart(2, '0') + '-' + parts[2].padStart(2, '0') : raw
}
function go(section: string, node = '') {
  location.hash = new URLSearchParams(node ? { section, node } : { section }).toString()
}
function canonical(section: string, node = '') {
  history.replaceState(null, '', '/')
  go(section, node)
}
const sectionMeta = new Map(
  manifest.routes.flatMap((r) =>
    r.sections.map((s) => [s.sectionId, { title: s.title, route: r.label }] as const),
  ),
)
function useProgress() {
  const [value, setValue] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  function toggle(key: string) {
    setValue((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  }
  useEffect(() => {
    try {
      localStorage.setItem('clannad:progress', JSON.stringify(value))
    } catch {}
  }, [value])
  return { value, toggle }
}
function EventFlags({ flags, note }: { flags: boolean[]; note: string }) {
  return (
    <div className="eventflags">
      {events.map((name, i) => (
        <span key={name} className={flags[i] ? 'active' : ''}>
          <img
            alt=""
            src={
              icons[
                '../../guidebook/Ori/Comment/Comment_Mark_' +
                  marks[i] +
                  '[' +
                  (flags[i] ? 'A' : 'B') +
                  '].png'
              ]
            }
          />
          {name}
        </span>
      ))}
      {note && <p>{note}</p>}
    </div>
  )
}
function CommentBody({ comment }: { comment: NonNullable<GraphNode['comment']> }) {
  return (
    <>
      {comment.summary && <p>{comment.summary}</p>}
      {comment.selectTokens.length > 0 && (
        <section>
          <h3>选择提示</h3>
          <p>
            {comment.selectTokens.map((t, i) => (
              <span key={i} className={t.color}>
                {t.text}
              </span>
            ))}
          </p>
        </section>
      )}
      {comment.caution && (
        <section>
          <h3>注意事项</h3>
          <p>{comment.caution}</p>
        </section>
      )}
      {comment.optionGroups.map((g, i) => (
        <section key={i}>
          <h3>选项路径</h3>
          <p className="choices">
            {g.choices.map((t, j) => (
              <span
                key={j}
                className={'choice ' + (t.style === '+' ? 'a' : t.style === '-' ? 'b' : '')}
                title={t.style === '+' ? '原版箭头向右' : t.style === '-' ? '原版箭头向下' : ''}
              >
                <b aria-hidden="true">{t.style === '+' ? '→' : t.style === '-' ? '↓' : '·'}</b>
                {t.text}
              </span>
            ))}
          </p>
          {g.events.length > 0 && <EventFlags flags={g.events} note={g.eventNote} />}
        </section>
      ))}
      {!comment.optionGroups.length &&
        (comment.events.some(Boolean) || comment.eventNote) && (
          <EventFlags flags={comment.events} note={comment.eventNote} />
        )}
    </>
  )
}
function Guide() {
  const [loc, setLoc] = useState(locationState),
    [data, setData] = useState<Section>(),
    [error, setError] = useState('')
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [menu, setMenu] = useState(false),
    [progress, setProgress] = useState(false)
  const [back, setBack] = useState<string[]>([])
  const [legacy, setLegacy] = useState<{ label: string; candidates: string[] }>()
  const { value, toggle } = useProgress()
  useEffect(() => {
    // The retired app's public URLs were /day/:dayKey?anchor=... . Anchor
    // targets are exact, so prefer them; otherwise open the best-matching
    // route section and offer the other same-day routes.
    const day = legacyDayKey()
    const anchor = new URLSearchParams(location.search).get('anchor')
    const target = anchor ? manifest.anchorIndex[anchor] : undefined
    if (target) return canonical(target.sectionId, target.nodeId)
    if (!day) return
    const entry = manifest.legacyDays[day]
    if (!entry || !entry.candidates.length) return canonical('manual')
    canonical(entry.candidates[0])
    if (entry.candidates.length > 1)
      setLegacy({ label: entry.label, candidates: entry.candidates })
  }, [])
  useEffect(() => {
    const update = () => setLoc(locationState())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    let live = true
    setData(undefined)
    setError('')
    if (loc.section === 'manual') return
    const load = sections['../../generated/guide/sections/' + loc.section + '.json']
    if (!load) {
      setError('找不到这个章节')
      return
    }
    load()
      .then((s) => {
        if (live) setData(s)
      })
      .catch((e) => {
        if (live) setError(String(e))
      })
    return () => {
      live = false
    }
  }, [loc.section])
  const n = data?.nodes.find((n) => n.id === loc.node),
    c = n?.comment
  const branch = manifest.routes.find((r) => r.id === data?.route)
  function navigate(section: string, node = '') {
    if (section !== loc.section || node !== loc.node) setBack((v) => [...v, location.hash])
    setLegacy(undefined)
    go(section, node)
    setSearch('')
    setMenu(false)
    setProgress(false)
  }
  function showContents() {
    navigate('manual')
  }
  function close() {
    go(loc.section)
    setProgress(false)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearch('')
        setMenu(false)
        close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [loc.section])
  useEffect(() => {
    if (loc.section === 'manual' && loc.node)
      document.getElementById('entry-' + loc.node)?.scrollIntoView({ block: 'center' })
  }, [loc.section, loc.node])
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean)
  const matched = terms.length
    ? searchDocs.filter((r) => terms.every((t) => r.haystack.includes(t)))
    : []
  const results = matched.slice(0, resultLimit)
  const credits = contents.at(-1)
  const creditLines = credits
    ? (credits.credits || credits.text).split('\n').filter((line) => line.trim())
    : []
  const placedCreditLogos = new Set<string>()
  return (
    <div className="app">
      <header className="mast">
        <button className="menu" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          目录
        </button>
        <a href="/" className="brand">
          CLANNAD <span>攻略手册</span>
        </a>
        <div className="search">
          <input
            aria-label="搜索攻略"
            placeholder="搜索剧情、选项或注释…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) navigate(results[0].sectionId, results[0].nodeId)
            }}
          />
          {terms.length > 0 && (
            <div className="results">
              <small>
                {matched.length} 条结果
                {matched.length > results.length ? `（显示前 ${results.length} 条，请继续输入缩小范围）` : ''}
              </small>
              {matched.length === 0 && <p className="empty">没有找到匹配的剧情、选项或注释</p>}
              {results.map((r) => (
                <button key={r.nodeId} onClick={() => navigate(r.sectionId, r.nodeId)}>
                  <span className="result-text">{r.text}</span>
                  <small>
                    {
                      manifest.routes
                        .flatMap((b) => b.sections)
                        .find((s) => s.sectionId === r.sectionId)?.title || '使用指南'
                    }
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={() => {
            setProgress(!progress)
            setMenu(false)
          }}
        >
          游玩记录
        </button>
      </header>
      <aside className={'nav ' + (menu ? 'open' : '')}>
        <h2>路线目录</h2>
        <button className="manual-link" onClick={showContents}>
          使用指南与原版目录
        </button>
        {manifest.routes.map((r) => (
          <details key={r.id} open={r.id === (data?.route || 'public') || undefined}>
            <summary>
              <img src={routeIcon(r.id)} alt="" width="23" height="23" /> {r.label}
            </summary>
            {r.sections.map((s) => (
              <button
                key={s.sectionId}
                aria-current={s.sectionId === loc.section ? 'page' : undefined}
                onClick={() => navigate(s.sectionId)}
              >
                {s.title}
              </button>
            ))}
          </details>
        ))}
      </aside>
      <main className="book">
        {loc.section === 'manual' ? (
          <article className="manual">
            <h1 id="entry-manual">使用指南</h1>
            {manifest.legendHeader && (
              <p>
                {manifest.legendHeader.dateC} · <span lang="en">{manifest.legendHeader.dateE}</span>
              </p>
            )}
            {manifestData.legend
              .filter((n) => n.kind === 'text')
              .map((n) => (
                <p key={n.id} id={'entry-' + n.id}>
                  {n.text}
                </p>
              ))}
            <div className="legend-key" aria-label="角标与箭头图例">
              <span>
                <b className="badge enter">进入</b> 必选，进入该路线
              </span>
              <span>
                <b className="badge exit">退出</b> 选择后退出该路线
              </span>
              <span>
                <b className="badge untrigger">未触发</b> 未触发该路线
              </span>
              <span>
                选项箭头按原稿位图显示：<b>→</b> / <b>↓</b>（两者均为有效选项）
              </span>
              <span>褐色虚线：Board 入口 / 事件标题关联；旁注直接显示在卡片内</span>
            </div>
            <div className="event-legend" aria-label="特殊事件亮灰图标图例">
              {legendEvents.map((name, index) => (
                <div key={name}>
                  <img src={eventIcon(marks[index], true)} alt="" />
                  <img src={eventIcon(marks[index], false)} alt="" />
                  <span>{name}</span>
                </div>
              ))}
            </div>
            {manifestData.legend
              .filter((n) => n.comment)
              .map((n) => {
                const comment = n.comment
                if (!comment) return null
                return (
                  <section className="legend-comment" id={'entry-' + n.id} key={n.id}>
                    <h3>
                      图例示例注释 {comment.number}
                      {comment.title ? ' · ' + comment.title : ''}
                    </h3>
                    <CommentBody comment={comment} />
                  </section>
                )
              })}
            <h2>原版目录</h2>
            {contents
              .filter((n) => n.jumps.length)
              .map((n) => {
                const j = n.jumps[0]
                const anchor = j.toAnchor ? String(j.toAnchor) : ''
                const target = manifest.anchorIndex[anchor]
                return (
                  <button
                    className="toc-entry"
                    id={'entry-' + n.id}
                    key={n.id}
                    onClick={() =>
                      navigate(
                        target?.sectionId ||
                          (n.id === 'p0_box_0_0' ? 'manual' : manifest.pageIndex[j.toPage!]),
                        target?.nodeId || '',
                      )
                    }
                  >
                    <span>{n.labelC || n.text}</span>
                    {n.labelE && <small>{n.labelE}</small>}
                    {n.pageNumber && <b>{n.pageNumber}</b>}
                  </button>
                )
              })}
            <h2>制作人员与版权</h2>
            {credits && (
              <div className="credits" id={'entry-' + credits.id}>
                {creditLines.map((line, index) => {
                  const logos = creditLogos.filter(
                    (logo) => !placedCreditLogos.has(logo.key) && logo.match.test(line),
                  )
                  for (const logo of logos) placedCreditLogos.add(logo.key)
                  return (
                    <p key={index}>
                      {linkify(line)}
                      {logos.length > 0 && (
                        <span className="credit-logos">
                          {logos.map((logo) => (
                            <img key={logo.key} src={logo.src} alt={logo.alt} />
                          ))}
                        </span>
                      )}
                    </p>
                  )
                })}
              </div>
            )}
          </article>
        ) : error ? (
          <p role="alert">
            {error} <a href="/">回到序章</a>
          </p>
        ) : !data ? (
          <p>正在载入章节…</p>
        ) : (
          <>
            <div className="chapter">
              <div className="chapter-title">
                <small>
                  {branch?.label}　 /　P{data.sourcePages.join(' · ')}
                </small>
                <h1>{data.title}</h1>
                <p lang="en">{data.subtitle}</p>
              </div>
              <div className="tools">
                {back.length > 0 && (
                  <button
                    onClick={() => {
                      location.hash = back.at(-1)!
                      setBack((v) => v.slice(0, -1))
                      setProgress(false)
                    }}
                  >
                    ← 返回上一处
                  </button>
                )}
                <label>
                  路线高亮{' '}
                  <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">全部</option>
                    {Array.from(
                      new Set([
                        ...data.nodes.flatMap((n) => n.routeBadges.map((b) => b.label)),
                        ...(filter ? [filter] : []),
                      ]),
                    )
                      .sort()
                      .map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                  </select>
                </label>
                {data.subgraphs.length > 0 && (
                  <select
                    aria-label="跳转到区块"
                    value=""
                    onChange={(e) => navigate(loc.section, e.target.value)}
                  >
                    <option value="">页内区块</option>
                    {data.subgraphs.map((b) => (
                      <option
                        key={b.boardId}
                        value={manifest.anchorIndex[b.anchor || '']?.nodeId || b.members[0]}
                      >
                        {b.label || b.boardId}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {legacy && (
              <div className="legacy" role="note">
                <span>
                  旧链接「{legacy.label}」对应多条路线，已打开第一条：
                </span>
                {legacy.candidates.map((id) => (
                  <button
                    key={id}
                    aria-current={id === loc.section ? 'page' : undefined}
                    onClick={() => navigate(id)}
                  >
                    {sectionMeta.get(id)?.route} · {sectionMeta.get(id)?.title || id}
                  </button>
                ))}
                <button aria-label="关闭旧链接提示" onClick={() => setLegacy(undefined)}>
                  ×
                </button>
              </div>
            )}
            <Chart
              key={data.sectionId}
              data={data}
              focus={loc.node}
              onSelect={(n: GraphNode) => {
                const j = n.jumps[0]
                if (j && !n.comment) navigate(j.target.sectionId, j.target.nodeId)
                else navigate(data.sectionId, n.id)
              }}
              filter={filter}
              visited={value}
              onJump={(j) => navigate(j.target.sectionId, j.target.nodeId)}
            />
          </>
        )}
      </main>
      {(progress || n) && (
        <aside className="drawer" aria-label={progress ? '游玩记录' : '节点详情'}>
          <button className="close" aria-label="关闭详情" onClick={close}>
            ×
          </button>
          {progress ? (
            <>
              <small>游玩记录</small>
              <h2>我的进度</h2>
              <p>已走过 {value.filter((k) => k.startsWith('p')).length} 个节点</p>
              {[
                ['光玉', Array.from({ length: 13 }, (_, i) => '光玉 ' + (i + 1))],
                ['特殊事件', events],
              ].map(([label, items]) => (
                <section key={String(label)}>
                  <h3>{label}</h3>
                  {(items as string[]).map((t) => (
                    <label className="check" key={t}>
                      <input
                        type="checkbox"
                        checked={value.includes(t)}
                        onChange={() => toggle(t)}
                      />
                      {t}
                    </label>
                  ))}
                </section>
              ))}
            </>
          ) : (
            n && (
              <>
                <small>
                  P{n.page}
                  {c ? '　 /　注释 ' + c.number : ''}
                </small>
                <h2>{c?.title || n.text}</h2>
                {c?.title && c.title !== n.text && <p>{n.text}</p>}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={value.includes(n.id)}
                    onChange={() => toggle(n.id)}
                  />
                  已走过这个节点
                </label>
                {c && <CommentBody comment={c} />}
                {n.asideNotes?.map((t) => (
                  <p key={t}>{t}</p>
                ))}
                {n.attachedTo && (
                  <button onClick={() => navigate(loc.section, n.attachedTo!)}>定位关联节点</button>
                )}
                {n.jumps.map((j, i) => (
                  <button
                    className="jump"
                    key={i}
                    onClick={() => navigate(j.target.sectionId, j.target.nodeId)}
                  >
                    前往 {manifest.searchIndex.find((r) => r.nodeId === j.target.nodeId)?.text} · P
                    {j.target.page} →
                  </button>
                ))}
              </>
            )
          )}
        </aside>
      )}
    </div>
  )
}
const match = import.meta.env.DEV && location.pathname.match(/^\/debug\/page\/(\d+)\/?$/)
const Debug = import.meta.env.DEV ? lazy(() => import('./debug')) : null
createRoot(document.getElementById('root')!).render(
  match && Debug ? (
    <Suspense fallback="正在载入…">
      <Debug page={Number(match[1])} />
    </Suspense>
  ) : (
    <Guide />
  ),
)
