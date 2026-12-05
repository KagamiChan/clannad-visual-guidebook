import { correctedWires } from './corrections.mjs'
const key = (p) => p.x + ',' + p.y
const same = (a, b) => key(a) === key(b)

export function buildNetwork(page) {
  const { nodes, boards } = page
  const wires = correctedWires(page)
  const points = new Map(),
    segments = [],
    next = new Map(),
    previous = new Map()
  const remember = (p) => {
    points.set(key(p), p)
    return p
  }
  const segment = (a, b) => {
    remember(a)
    remember(b)
    if (!same(a, b)) segments.push([a, b])
  }
  for (const wire of wires) {
    for (let i = 1; i < wire.points.length; i++) {
      const a = wire.points[i - 1],
        b = wire.points[i]
      if (a.x !== b.x && a.y !== b.y) {
        const bend = { x: a.x, y: a.y - 30 },
          other = { x: b.x, y: bend.y }
        segment(a, bend)
        segment(bend, other)
        segment(other, b)
      } else segment(a, b)
    }
  }
  let crossings = 0
  for (const [a, b] of segments.filter(([a, b]) => a.y === b.y)) {
    for (const [c, d] of segments.filter(([c, d]) => c.x === d.x)) {
      if (
        c.x > Math.min(a.x, b.x) &&
        c.x < Math.max(a.x, b.x) &&
        a.y > Math.min(c.y, d.y) &&
        a.y < Math.max(c.y, d.y)
      )
        crossings++
    }
  }
  if (crossings) throw Error('Ambiguous wire crossing on page ' + page.page + ': ' + crossings)
  page.crossings = crossings
  const inputs = new Map(),
    outputs = new Map()
  for (const n of nodes) {
    const { upcenter, lowercenter } = n.legacyRect
    inputs.set(key(remember(upcenter)), n.id)
    outputs.set(key(remember(lowercenter)), n.id)
    n.boardId = boards.find((b) => upcenter.y >= b.y1 && upcenter.y <= b.y2)?.boardId
  }
  function connect(a, b) {
    for (const [map, start, end] of [
      [next, a, b],
      [previous, b, a],
    ]) {
      const k = key(start)
      if (!map.has(k)) map.set(k, new Set())
      map.get(k).add(key(end))
    }
  }
  for (const [a, b] of segments) {
    const axis = a.x === b.x ? 'y' : 'x',
      fixed = axis === 'x' ? 'y' : 'x'
    const hits = [...points.values()]
      .filter(
        (p) =>
          p[fixed] === a[fixed] &&
          p[axis] >= Math.min(a[axis], b[axis]) &&
          p[axis] <= Math.max(a[axis], b[axis]),
      )
      .sort((p, q) => p[axis] - q[axis])
    for (let i = 1; i < hits.length; i++) {
      connect(hits[i - 1], hits[i])
      if (axis === 'x') connect(hits[i], hits[i - 1])
    }
  }
  function trace(p, reverse = false) {
    const queue = [key(p)],
      parent = new Map([[key(p), null]]),
      found = new Map()
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i],
        dest = (reverse ? outputs : inputs).get(k)
      if (dest) {
        const path = []
        for (let j = k; j !== null; j = parent.get(j)) path.unshift(points.get(j))
        found.set(dest, path)
        continue
      }
      for (const v of (reverse ? previous : next).get(k) || []) {
        if (!parent.has(v)) {
          parent.set(v, k)
          queue.push(v)
        }
      }
    }
    return found
  }
  const edges = [],
    continuations = []
  const direct = new Set(wires.filter((w) => w.from && w.to).map((w) => w.from + '-' + w.to))
  for (const node of nodes) {
    for (const [to, path] of trace(node.legacyRect.lowercenter)) {
      const id = node.id + '-' + to
      edges.push({
        id,
        from: node.id,
        to,
        source: direct.has(id) ? 'direct' : 'wire_network',
        legacySegments: path,
      })
    }
  }
  for (const w of wires.filter((w) => w.jumps.length)) {
    const targetPage = w.jumps[0].toPage,
      out = targetPage > page.page
    const p = w.points[0]
    const paths = trace(p, out)
    for (const n of nodes) {
      const c = out ? n.legacyRect.lowercenter : n.legacyRect.upcenter
      if (c.x === p.x && c.y === p.y + (out ? -15 : 15)) paths.set(n.id, [p, c])
    }
    continuations.push({
      direction: out ? 'out' : 'in',
      targetPage,
      connectedNodeIds: [...paths.keys()],
      connections: [...paths].map(([nodeId, path]) => ({ nodeId, path })),
      point: p,
      title: w.title,
    })
  }
  // The original also marks entrances/exits of Board and event fragments
  // with unclickable dots. Preserve the wire to each marker in the overlay.
  const boundaries = []
  for (const w of wires.filter(
    (w) => !w.jumps.length && !w.from && !w.to && w.points.every((p) => same(p, w.points[0])),
  )) {
    const p = w.points[0]
    for (const [reverse, direction] of [
      [true, 'out'],
      [false, 'in'],
    ]) {
      const paths = trace(p, reverse)
      for (const n of nodes) {
        const port = reverse ? n.legacyRect.lowercenter : n.legacyRect.upcenter
        if (port.x === p.x && port.y === p.y + (reverse ? -15 : 15)) paths.set(n.id, [p, port])
      }
      if (paths.size)
        boundaries.push({
          point: p,
          direction,
          connections: [...paths].map(([nodeId, path]) => ({ nodeId, path })),
        })
    }
  }
  page.boundaries = boundaries
  const connected = new Set(edges.flatMap((e) => [e.from, e.to]))
  for (const n of nodes.filter((n) => !connected.has(n.id))) {
    const row = nodes.filter(
      (other) => connected.has(other.id) && other.legacyRect.upcenter.y === n.legacyRect.upcenter.y,
    )
    const left = row
      .filter((o) => o.legacyRect.x < n.legacyRect.x)
      .sort((a, b) => b.legacyRect.x - a.legacyRect.x)[0]
    if (page.page >= 48 && page.page <= 50 && left) {
      n.kind = 'aside'
      n.attachedTo = left.id
      ;(left.asideNotes ??= []).push(n.text)
    } else if (row.length && n.legacyRect.x < Math.min(...row.map((o) => o.legacyRect.x))) {
      if (n.kind !== 'block') n.kind = 'title_badge'
      n.attachedTo = row[0].id
    }
  }
  for (const w of wires.filter((w) => w.from && w.to)) {
    if (!edges.some((e) => e.from === w.from && e.to === w.to))
      throw Error('Missing direct edge ' + w.from + ' -> ' + w.to)
  }
  // Mark edges that exist because of a reviewed manuscript correction. They
  // are intentionally absent from the visible wire geometry.
  for (const correction of page.corrections ?? []) {
    if (!correction.correctedFrom) continue
    const edge = edges.find(
      (e) => e.from === correction.correctedFrom && e.to === correction.to,
    )
    if (edge) Object.assign(edge, { adjudicated: true, correction: correction.source })
  }
  Object.assign(page, { edges, continuations })
  return page
}
