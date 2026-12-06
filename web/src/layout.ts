import type { GraphNode, Pt, Section } from './types'

/**
 * Deterministic grid-DAG layout for the guidebook chart.
 *
 * Chart geometry:
 * - Cards live on a fixed column pitch (CARD_W + CARD_GAP_X).  The 28px gutter
 *   between every pair of columns is therefore a card-free vertical rail, which
 *   lets multi-layer edges bypass intermediate layers without touching cards.
 * - Every layer is a band whose height is the tallest card in that layer.  All
 *   horizontal routing happens in the gap between bands, on interval-coloured
 *   tracks, so unrelated bus segments never visually merge.
 * - Layer order is seeded from the canonical section order and never reordered;
 *   only the *slot* (x position) is relaxed towards parent/child centres.
 *   Sibling choices such as 是/否 keep their in-game left-to-right order.
 * - Attached labels (attachedTo) are detached from the flow DAG and pinned
 *   immediately to the right of their target card.
 */

export const CARD_W = 224
export const CARD_PAD_X = 13
export const CARD_GAP_X = 28
export const MIN_LAYER_GAP = 56
export const TRACK_PAD = 14
export const TRACK_STEP = 9
export const COMPONENT_GAP = 72
export const CORNER_RADIUS = 6
export const SHELF_WIDTH = 2200

export type TextMeasure = (text: string, fontPx: number, weight: number) => number

export interface CardContent {
  meta: string
  title: string
  badges: string[]
  asides: string[]
  actions: string[]
}

export interface LayoutOptions {
  cardWidth?: number
  componentGap?: number
  contentOf?: (node: GraphNode) => CardContent
  measureText?: TextMeasure

}

export interface PlacedNode {
  id: string
  x: number
  y: number
  width: number
  height: number
  layer: number
  slot: number
  component: number
  order: number
  label: boolean
}

export interface RoutedEdge {
  id: string
  from: string
  to: string
  kind: 'flow' | 'label'
  points: Pt[]
}

export interface LayoutResult {
  width: number
  height: number
  nodes: Record<string, PlacedNode>
  edges: RoutedEdge[]
  layers: { layer: number; component: number; ids: string[] }[]
  components: { x: number; y: number; width: number; height: number; ids: string[] }[]
  stats: {
    nodeCount: number
    edgeCount: number
    labelCount: number
    componentCount: number
    layerCount: number
    trackCount: number
  }
}

/* ------------------------------------------------------------------ *
 * Text measurement / card height
 * ------------------------------------------------------------------ */

const WIDE_RE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uffef]/

function isWide(ch: string): boolean {
  return WIDE_RE.test(ch)
}

function charWidth(ch: string, fontPx: number, weight: number): number {
  if (ch === '\t') return fontPx * 2
  if (ch === ' ') return fontPx * 0.28
  if (isWide(ch)) return fontPx
  if ('iljtfrI.,:;!|\\\'"`()[]{}'.includes(ch)) return fontPx * 0.3
  if ('WM@%&mw'.includes(ch)) return fontPx * (weight >= 600 ? 0.9 : 0.84)
  if (ch >= 'A' && ch <= 'Z') return fontPx * 0.68
  if (ch >= '0' && ch <= '9') return fontPx * 0.58
  return fontPx * (weight >= 600 ? 0.57 : 0.54)
}

/** Deterministic fallback used by tests / SSR. The browser supplies a canvas
 *  measurement so real font metrics are used in production. */
export function fallbackMeasure(text: string, fontPx: number, weight = 400): number {
  let width = 0
  for (const ch of text) width += charWidth(ch, fontPx, weight)
  return width
}

function tokenize(text: string): string[] {
  const tokens: string[] = []
  let buffer = ''
  for (const ch of text) {
    if (isWide(ch) || /\s/.test(ch) || '，。！？；：、（）【】「」『』…—·'.includes(ch)) {
      if (buffer) {
        tokens.push(buffer)
        buffer = ''
      }
      tokens.push(ch)
    } else buffer += ch
  }
  if (buffer) tokens.push(buffer)
  return tokens
}

export function measureLines(
  text: string,
  fontPx: number,
  maxWidth: number,
  measure: TextMeasure = fallbackMeasure,
  weight = 400,
): string[] {
  const source = text ?? ''
  const out: string[] = []
  for (const paragraph of source.split(/\r?\n/)) {
    if (!paragraph) {
      out.push('')
      continue
    }
    let line = ''
    let width = 0
    const push = () => {
      out.push(line)
      line = ''
      width = 0
    }
    for (const token of tokenize(paragraph)) {
      const tokenWidth = measure(token, fontPx, weight)
      if (width + tokenWidth <= maxWidth + 0.01) {
        line += token
        width += tokenWidth
        continue
      }
      if (!token.trim()) {
        if (line) push()
        continue
      }
      if (line) push()
      if (tokenWidth <= maxWidth + 0.01) {
        line = token
        width = tokenWidth
        continue
      }
      for (const ch of token) {
        const chWidth = measure(ch, fontPx, weight)
        if (line && width + chWidth > maxWidth + 0.01) push()
        line += ch
        width += chWidth
      }
    }
    out.push(line)
  }
  return out.length ? out : ['']
}

/** Card height in CSS pixels. Kept in sync with the chart's card markup and
 *  the chart stylesheet. */
export function measureCardHeight(
  content: CardContent,
  options: { width?: number; measureText?: TextMeasure } = {},
): number {
  const width = options.width ?? CARD_W
  const measure = options.measureText ?? fallbackMeasure
  const inner = width - CARD_PAD_X * 2 - 2 // borders

  const metaLines = measureLines(content.meta ?? '', 11, inner, measure).length
  const titleLines = Math.max(1, measureLines(content.title ?? '', 16, inner, measure, 600).length)
  const asides = (content.asides ?? []).map(
    (text) => measureLines(text, 11, inner, measure).length,
  )

  let badgeRows = 0
  if (content.badges?.length) {
    badgeRows = 1
    let rowWidth = 0
    for (const badge of content.badges) {
      const badgeWidth = Math.min(inner, measure(badge, 11, 400) + 10)
      if (rowWidth === 0) rowWidth = badgeWidth
      else if (rowWidth + 4 + badgeWidth <= inner) rowWidth += 4 + badgeWidth
      else {
        badgeRows += 1
        rowWidth = badgeWidth
      }
    }
  }

  let actionRows = 0
  if (content.actions?.length) {
    actionRows = 1
    let rowWidth = 0
    for (const action of content.actions) {
      const actionWidth = Math.min(inner, measure(action, 10, 400) + 14)
      if (rowWidth === 0) rowWidth = actionWidth
      else if (rowWidth + 4 + actionWidth <= inner) rowWidth += 4 + actionWidth
      else {
        actionRows += 1
        rowWidth = actionWidth
      }
    }
  }

  // border-top 4 + border-bottom 1 + padding 9*2
  let height = 23
  height += metaLines * 14.85 + titleLines * 21.6
  let children = 2
  if (badgeRows) {
    height += badgeRows * 18.85
    children += 1
  }
  for (const lines of asides) {
    height += lines * 14.85
    children += 1
  }
  height += (children - 1) * 3
  if (actionRows) {
    height += 3 + 3 + actionRows * 19 + (actionRows - 1) * 4
  }
  return Math.ceil(height + 2)
}

export function defaultCardContent(node: GraphNode): CardContent {
  const badgeEffect = (effect: string) =>
    effect === 'enter' ? 'enter' : effect === 'exit' ? 'exit' : 'untrigger'
  return {
    meta: node.kind,
    title: node.text ?? '',
    badges: (node.routeBadges ?? []).map((badge) => {
      const effect = badgeEffect(badge.effect)
      return effect + (badge.label && badge.label !== effect ? ' · ' + badge.label : '')
    }),
    asides: node.asideNotes ?? [],
    actions: [
      ...(node.comment ? ['note ' + node.comment.number] : []),
      ...(node.jumps ?? []).map((jump) => '→ P' + jump.target.page),
    ],
  }
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

const key = (a: string, b: string) => a + '\u0000' + b

function mean(values: number[]): number {
  if (!values.length) return 0
  let sum = 0
  for (const value of values) sum += value
  return sum / values.length
}

class DisjointSet {
  private parent = new Map<string, string>()

  add(id: string) {
    if (!this.parent.has(id)) this.parent.set(id, id)
  }

  find(id: string): string {
    let root = id
    while (this.parent.get(root) !== root) root = this.parent.get(root)!
    let cursor = id
    while (cursor !== root) {
      const next = this.parent.get(cursor)!
      this.parent.set(cursor, root)
      cursor = next
    }
    return root
  }

  union(a: string, b: string) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }
}

/* ------------------------------------------------------------------ *
 * Layering
 * ------------------------------------------------------------------ */

interface ComponentLayout {
  ids: string[]
  labels: string[]
  layer: Map<string, number>
  layerIds: string[][]
  slots: Map<string, number>
  rects: Map<string, { x: number; y: number; width: number; height: number; layer: number; slot: number }>
  edges: RoutedEdge[]
  width: number
  height: number
  layerCount: number
  trackCount: number
}

function assignLayers(
  ids: string[],
  edges: { from: string; to: string }[],
  order: Map<string, number>,
): Map<string, number> {
  const idSet = new Set(ids)
  const children = new Map<string, string[]>(ids.map((id) => [id, []]))
  const indegree = new Map<string, number>(ids.map((id) => [id, 0]))
  for (const edge of edges) {
    if (!idSet.has(edge.from) || !idSet.has(edge.to)) continue
    const list = children.get(edge.from)!
    if (!list.includes(edge.to)) {
      list.push(edge.to)
      indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1)
    }
  }
  for (const list of children.values()) list.sort((a, b) => order.get(a)! - order.get(b)!)

  const layer = new Map<string, number>(ids.map((id) => [id, 0]))
  const queue = ids
    .filter((id) => (indegree.get(id) ?? 0) === 0)
    .sort((a, b) => order.get(a)! - order.get(b)!)
  const topo: string[] = []
  while (queue.length) {
    const id = queue.shift()!
    topo.push(id)
    for (const child of children.get(id)!) {
      layer.set(child, Math.max(layer.get(child) ?? 0, (layer.get(id) ?? 0) + 1))
      const next = (indegree.get(child) ?? 0) - 1
      indegree.set(child, next)
      if (next === 0) queue.push(child)
    }
  }
  if (topo.length !== ids.length) throw new Error('Cycle in chart edges')

  // Root ranking: bottom-align independent roots by the height of their branch.
  // A second root that only joins an ongoing branch late must start as many
  // layers above the shared sink as its own branch is tall, instead of running
  // as a full-height parallel rail beside the main spine.
  let maxLayer = 0
  for (const id of ids) maxLayer = Math.max(maxLayer, layer.get(id) ?? 0)
  const height = new Map<string, number>()
  for (let index = topo.length - 1; index >= 0; index -= 1) {
    const id = topo[index]
    const next = children.get(id)!
    height.set(id, next.length ? 1 + Math.max(...next.map((child) => height.get(child)!)) : 0)
  }
  const nonRoots = new Set(edges.map((edge) => edge.to))
  for (const id of ids) {
    if (nonRoots.has(id)) continue
    layer.set(id, maxLayer - (height.get(id) ?? 0))
  }
  for (const id of topo) {
    for (const child of children.get(id)!) {
      layer.set(child, Math.max(layer.get(child) ?? 0, (layer.get(id) ?? 0) + 1))
    }
  }
  return layer
}

function placeSlots(order: string[][], desiredOf: (id: string) => number, divisions: number): Map<string, number> {
  const slots = new Map<string, number>()
  for (const ids of order) {
    const desired = ids.map((id) => desiredOf(id))
    // Order-preserving least-squares placement with a minimum 1-slot gap:
    // isotonic regression on (desired - index).
    const values = desired.map((value, index) => value - index)
    const means: number[] = []
    const counts: number[] = []
    for (const value of values) {
      means.push(value)
      counts.push(1)
      while (
        means.length > 1 &&
        means[means.length - 2] > means[means.length - 1] + 1e-9
      ) {
        const lastMean = means.pop()!
        const lastCount = counts.pop()!
        const prevCount = counts[counts.length - 1]
        means[means.length - 1] =
          (means[means.length - 1] * prevCount + lastMean * lastCount) / (prevCount + lastCount)
        counts[counts.length - 1] = prevCount + lastCount
      }
    }
    let index = 0
    for (let block = 0; block < means.length; block += 1) {
      for (let n = 0; n < counts[block]; n += 1) {
        slots.set(ids[index], Math.round(means[block] * divisions) / divisions + index)
        index += 1
      }
    }
  }
  return slots
}

function routeComponent(
  ids: string[],
  labelsByTarget: Map<string, string[]>,
  nodeById: Map<string, GraphNode>,
  order: Map<string, number>,
  edges: Section['edges'],
  heights: Map<string, number>,
  options: Required<Pick<LayoutOptions, 'cardWidth'>>,
): ComponentLayout {
  const cardWidth = options.cardWidth
  const pitch = Math.ceil((cardWidth + CARD_GAP_X) / 16) * 16
  const mainIds = ids
  const labelIds: string[] = []
  for (const id of mainIds) {
    for (const label of labelsByTarget.get(id) ?? []) labelIds.push(label)
  }

  const layer = assignLayers(mainIds, edges, order)
  let maxLayer = 0
  for (const id of mainIds) maxLayer = Math.max(maxLayer, layer.get(id) ?? 0)
  for (const label of labelIds) {
    const target = nodeById.get(label)?.attachedTo!
    const targetLayer = layer.get(target)
    if (targetLayer === undefined) maxLayer = Math.max(maxLayer, 0)
    else {
      layer.set(label, targetLayer)
      maxLayer = Math.max(maxLayer, targetLayer)
    }
  }

  const children = new Map<string, string[]>(mainIds.map((id) => [id, []]))
  const parents = new Map<string, string[]>(mainIds.map((id) => [id, []]))
  for (const edge of edges) {
    if (!children.has(edge.from) || !parents.has(edge.to)) continue
    const childList = children.get(edge.from)!
    const parentList = parents.get(edge.to)!
    if (!childList.includes(edge.to)) childList.push(edge.to)
    if (!parentList.includes(edge.from)) parentList.push(edge.from)
  }

  const isLabel = (id: string) => !children.has(id)

  const mainByLayer: string[][] = Array.from({ length: maxLayer + 1 }, () => [])
  for (const id of mainIds) mainByLayer[layer.get(id) ?? 0].push(id)
  for (const idsInLayer of mainByLayer) idsInLayer.sort((a, b) => order.get(a)! - order.get(b)!)

  const layerIds: string[][] = Array.from({ length: maxLayer + 1 }, () => [])
  for (let li = 0; li <= maxLayer; li += 1) {
    for (const id of mainByLayer[li]) {
      layerIds[li].push(id)
      for (const label of labelsByTarget.get(id) ?? []) {
        if (nodeById.has(label)) layerIds[li].push(label)
      }
    }
  }

  const slots = new Map<string, number>()
  for (const idsInLayer of layerIds) {
    idsInLayer.forEach((id, index) => slots.set(id, index))
  }

  const targetOfLabel = (id: string) => nodeById.get(id)?.attachedTo ?? ''

  const desiredFrom = (useChildren: boolean) => (id: string) => {
    if (isLabel(id)) {
      const target = targetOfLabel(id)
      return (slots.get(target) ?? 0) + 1
    }
    const neighbours = (useChildren ? children.get(id) : parents.get(id)) ?? []
    if (!neighbours.length) return slots.get(id) ?? 0
    const positions = neighbours.map(neighbour => slots.get(neighbour) ?? 0)
    return useChildren ? (Math.min(...positions) + Math.max(...positions)) / 2 : mean(positions)
  }

  // Bottom-up (children -> parent), top-down (parent -> children), bottom-up.
  // Rows crossed by a bypass retain full columns so their intervening rails
  // stay clear. Other rows may centre a parent on the finer 16px grid.
  const bypassRows = new Set<number>()
  for (const edge of edges) {
    for (let row = layer.get(edge.from)! + 1; row < layer.get(edge.to)!; row++) bypassRows.add(row)
  }
  const passes: ('up' | 'down')[] = ['up', 'down', 'up']
  for (const direction of passes) {
    const desiredOf = desiredFrom(direction === 'up')
    const layersToVisit =
      direction === 'up'
        ? Array.from({ length: maxLayer + 1 }, (_, index) => maxLayer - index)
        : Array.from({ length: maxLayer + 1 }, (_, index) => index)
    for (const li of layersToVisit) {
      const idsInLayer = layerIds[li]
      const placed = placeSlots([idsInLayer], desiredOf, bypassRows.has(li) ? 1 : pitch / 16)
      for (const [id, slot] of placed) slots.set(id, slot)
    }
  }

  // Keep attached labels in the gutter immediately right of their target.
  for (const idsInLayer of layerIds) {
    let previous = -Infinity
    for (const id of idsInLayer) {
      let slot = Math.max(slots.get(id) ?? 0, previous + 1)
      if (isLabel(id)) {
        slot = previous + 1
      }
      slots.set(id, slot)
      previous = slot
    }
  }

  let minSlot = Infinity
  for (const slot of slots.values()) minSlot = Math.min(minSlot, slot)
  if (!Number.isFinite(minSlot)) minSlot = 0
  for (const [id, slot] of slots) slots.set(id, slot - Math.floor(minSlot))

  const maxSlot = Math.max(0, ...Array.from(slots.values()))

  /* -------- y, tracks and rails -------- */

  const bandHeight = new Map<number, number>()
  for (const id of [...mainIds, ...labelIds]) {
    if (!nodeById.has(id)) continue
    const li = layer.get(id) ?? 0
    bandHeight.set(li, Math.max(bandHeight.get(li) ?? 0, heights.get(id) ?? 56))
  }

  interface TrackSegment {
    gap: number
    x1: number
    x2: number
    track: number
    route: Route
  }
  interface Route {
    index: number
    edge: Section['edges'][number]
    from: string
    to: string
    sx: number
    tx: number
    fromLayer: number
    toLayer: number
    railBoundary?: number
    railLane?: number
    railOffset?: number
    sourceSeg?: TrackSegment
    targetSeg?: TrackSegment
  }

  const boundaryX = (boundary: number) => boundary * pitch + cardWidth + CARD_GAP_X / 2
  const slotCenter = (id: string) => ((slots.get(id) ?? 0) * pitch + cardWidth / 2)
  const rectX = (id: string) => (slots.get(id) ?? 0) * pitch

  // Distinct connection ports inside every card edge. Source ports sit on the
  // +3px phase, target ports on the -3px phase, so a source trunk and an
  // unrelated target drop can never share the same x in an inter-layer gap
  // (which would look like a false connection between two cards).
  const outgoingByNode = new Map<string, number[]>()
  const incomingByNode = new Map<string, number[]>()
  edges.forEach((edge, index) => {
    const out = outgoingByNode.get(edge.from) ?? []
    out.push(index)
    outgoingByNode.set(edge.from, out)
    const incoming = incomingByNode.get(edge.to) ?? []
    incoming.push(index)
    incomingByNode.set(edge.to, incoming)
  })
  const portOffset = (node: string, edgeIndex: number, isSource: boolean) => {
    const list = (isSource ? outgoingByNode : incomingByNode).get(node) ?? [edgeIndex]
    const position = Math.max(0, list.indexOf(edgeIndex))
    const base = isSource ? 3 : -3
    const raw = base + (position - (list.length - 1) / 2) * 8
    return Math.max(-100, Math.min(100, raw))
  }

  const routes: Route[] = edges.map((edge, index) => ({
    index,
    edge,
    from: edge.from,
    to: edge.to,
    sx: rectX(edge.from) + cardWidth / 2 + portOffset(edge.from, index, true),
    tx: rectX(edge.to) + cardWidth / 2 + portOffset(edge.to, index, false),
    fromLayer: layer.get(edge.from) ?? 0,
    toLayer: layer.get(edge.to) ?? 0,
  }))

  /* -------- Stage 4: rails for multi-layer bypass edges -------- */

  const railUsage = new Map<number, { start: number; end: number }[]>()
  const longRoutes = routes.filter((route) => route.toLayer > route.fromLayer + 1)
  for (const route of longRoutes) {
    const center = (route.sx + route.tx) / 2
    const candidates: number[] = []
    for (let boundary = -1; boundary <= maxSlot; boundary += 1) candidates.push(boundary)
    candidates.sort((a, b) => {
      const da = Math.abs(boundaryX(a) - center)
      const db = Math.abs(boundaryX(b) - center)
      return da - db || a - b
    })
    let chosen = candidates[0]
    let bestScore = Infinity
    for (const boundary of candidates) {
      const usage = railUsage.get(boundary) ?? []
      let overlap = 0
      for (const span of usage) {
        if (route.fromLayer <= span.end && route.toLayer - 1 >= span.start) overlap += 1
      }
      const score = overlap * 100000 + Math.abs(boundaryX(boundary) - center)
      if (score < bestScore) {
        bestScore = score
        chosen = boundary
      }
      if (overlap === 0) break
    }
    const usage = railUsage.get(chosen) ?? []
    usage.push({ start: route.fromLayer, end: route.toLayer - 1 })
    railUsage.set(chosen, usage)
    route.railBoundary = chosen
  }

  // Interval-colour rail spans that share a gutter boundary.
  const maxLaneByBoundary = new Map<number, number>()
  for (const [boundary, spans] of railUsage) {
    const laneEnds: number[] = []
    const laneBySpan: number[] = []
    let maxLane = 0
    spans.forEach((span) => {
      let lane = 0
      while (lane < laneEnds.length && laneEnds[lane] > span.start) lane += 1
      laneEnds[lane] = span.end
      laneBySpan.push(lane)
      maxLane = Math.max(maxLane, lane)
    })
    maxLaneByBoundary.set(boundary, maxLane)
    let cursor = 0
    for (const route of longRoutes) {
      if (route.railBoundary !== boundary) continue
      route.railLane = laneBySpan[cursor++] ?? 0
    }
  }

  for (const route of longRoutes) {
    const boundary = route.railBoundary ?? 0
    const maxLane = maxLaneByBoundary.get(boundary) ?? 0
    const spread = Math.min(CARD_GAP_X - 8, maxLane * 5)
    route.railOffset =
      maxLane === 0 ? 0 : ((route.railLane ?? 0) / maxLane - 0.5) * spread
  }
  const railXOf = (route: Route) =>
    boundaryX(route.railBoundary ?? 0) + (route.railOffset ?? 0)

  /* -------- Stage 5a: interval-coloured horizontal tracks -------- */

  const segments: TrackSegment[] = []
  for (const route of routes) {
    if (route.toLayer === route.fromLayer + 1) {
      if (Math.abs(route.sx - route.tx) > 0.5) {
        const segment: TrackSegment = {
          gap: route.fromLayer,
          x1: Math.min(route.sx, route.tx),
          x2: Math.max(route.sx, route.tx),
          track: 0,
          route,
        }
        route.sourceSeg = segment
        segments.push(segment)
      }
    } else if (route.toLayer > route.fromLayer + 1) {
      const railX = railXOf(route)
      if (Math.abs(route.sx - railX) > 0.5) {
        const segment: TrackSegment = {
          gap: route.fromLayer,
          x1: Math.min(route.sx, railX),
          x2: Math.max(route.sx, railX),
          track: 0,
          route,
        }
        route.sourceSeg = segment
        segments.push(segment)
      }
      if (Math.abs(railX - route.tx) > 0.5) {
        const segment: TrackSegment = {
          gap: route.toLayer - 1,
          x1: Math.min(railX, route.tx),
          x2: Math.max(railX, route.tx),
          track: 0,
          route,
        }
        route.targetSeg = segment
        segments.push(segment)
      }
    }
  }

  const segmentsByGap = new Map<number, TrackSegment[]>()
  for (const segment of segments) {
    const list = segmentsByGap.get(segment.gap) ?? []
    list.push(segment)
    segmentsByGap.set(segment.gap, list)
  }
  for (const [gap, list] of segmentsByGap) {
    list.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2 || a.route.index - b.route.index)
    const occupied: [number, number][][] = []
    for (const segment of list) {
      let track = 0
      while (true) {
        const intervals = occupied[track] ?? []
        const clash = intervals.some(
          ([start, end]) => segment.x1 < end - 0.5 && segment.x2 > start + 0.5,
        )
        if (!clash) break
        track += 1
      }
      if (!occupied[track]) occupied[track] = []
      occupied[track].push([segment.x1, segment.x2])
      segment.track = track
    }
    segmentsByGap.set(gap, list)
  }

  let maxTracks = 0
  const gapHeight: number[] = []
  for (let gap = 0; gap < maxLayer; gap += 1) {
    const tracks = segmentsByGap.get(gap)
    const count = tracks ? Math.max(...tracks.map((entry) => entry.track)) + 1 : 0
    maxTracks = Math.max(maxTracks, count)
    const needed = TRACK_PAD * 2 + Math.max(0, count - 1) * TRACK_STEP
    gapHeight[gap] = Math.max(MIN_LAYER_GAP, Math.ceil(needed / 4) * 4)
  }

  const layerY: number[] = []
  layerY[0] = 0
  for (let li = 1; li <= maxLayer; li += 1) {
    layerY[li] = layerY[li - 1] + (bandHeight.get(li - 1) ?? 0) + (gapHeight[li - 1] ?? MIN_LAYER_GAP)
  }
  const totalHeight = layerY[maxLayer] + (bandHeight.get(maxLayer) ?? 0)

  const trackY = (gap: number, track: number) =>
    layerY[gap] + (bandHeight.get(gap) ?? 0) + TRACK_PAD + track * TRACK_STEP

  /* -------- card rects + paths -------- */

  const rects = new Map<
    string,
    { x: number; y: number; width: number; height: number; layer: number; slot: number }
  >()
  for (const id of [...mainIds, ...labelIds]) {
    if (!nodeById.has(id)) continue
    const li = layer.get(id) ?? 0
    rects.set(id, {
      x: (slots.get(id) ?? 0) * pitch,
      y: layerY[li],
      width: cardWidth,
      height: heights.get(id) ?? 56,
      layer: li,
      slot: slots.get(id) ?? 0,
    })
  }

  const paths: RoutedEdge[] = []
  for (const route of routes) {
    const from = rects.get(route.from)
    const to = rects.get(route.to)
    if (!from || !to) continue
    const sx = route.sx
    const tx = route.tx
    const sy = from.y + from.height
    const ty = to.y
    const start: Pt = { x: sx, y: sy }
    const end: Pt = { x: tx, y: ty }
    let points: Pt[]
    if (route.toLayer === route.fromLayer) {
      // Defensive fallback for a non-DAG input.
      const railX = boundaryX(maxSlot) + CARD_GAP_X / 2
      const midY = sy + 18
      points = [
        start,
        { x: sx, y: midY },
        { x: railX, y: midY },
        { x: railX, y: ty - 18 },
        { x: tx, y: ty - 18 },
        end,
      ]
    } else if (route.toLayer < route.fromLayer) {
      // Back-edge fallback (malformed data only).
      const railX = boundaryX(maxSlot) + CARD_GAP_X / 2
      points = [
        start,
        { x: sx, y: sy + 18 },
        { x: railX, y: sy + 18 },
        { x: railX, y: ty - 18 },
        { x: tx, y: ty - 18 },
        end,
      ]
    } else if (route.toLayer === route.fromLayer + 1) {
      if (!route.sourceSeg) points = [start, end]
      else {
        const y = trackY(route.fromLayer, route.sourceSeg.track)
        points = [start, { x: sx, y }, { x: tx, y }, end]
      }
    } else {
      const railX = railXOf(route)
      const sourceY = trackY(route.fromLayer, route.sourceSeg?.track ?? 0)
      const targetY = trackY(route.toLayer - 1, route.targetSeg?.track ?? 0)
      points = [
        start,
        { x: sx, y: sourceY },
        { x: railX, y: sourceY },
        { x: railX, y: targetY },
        { x: tx, y: targetY },
        end,
      ]
    }
    paths.push({ id: route.edge.id, from: route.from, to: route.to, kind: 'flow', points })
  }

  // Attached labels: a dashed orthogonal connector through the 28px gutter.
  for (const label of labelIds) {
    const rect = rects.get(label)
    const target = rects.get(targetOfLabel(label))
    if (!rect || !target) continue
    const left = { x: rect.x, y: rect.y + rect.height / 2 }
    const right = { x: target.x + target.width, y: target.y + target.height / 2 }
    const gutterX = target.x + target.width + CARD_GAP_X / 2
    let points: Pt[]
    if (rect.slot === target.slot + 1) {
      points = [left, { x: gutterX, y: left.y }, { x: gutterX, y: right.y }, right]
    } else {
      // Defensive fallback (only reachable with malformed data): go around the
      // top of the layer through the inter-layer gutter.
      const laneY = target.y - 14
      points = [
        { x: left.x + rect.width / 2, y: rect.y },
        { x: left.x + rect.width / 2, y: laneY },
        { x: right.x, y: laneY },
        { x: right.x, y: right.y },
      ]
    }
    paths.push({ id: 'label-' + label, from: label, to: targetOfLabel(label), kind: 'label', points })
  }

  /* -------- component bounds -------- */

  let minX = Infinity
  let maxX = -Infinity
  for (const rect of rects.values()) {
    minX = Math.min(minX, rect.x)
    maxX = Math.max(maxX, rect.x + rect.width)
  }
  for (const path of paths) {
    for (const point of path.points) {
      minX = Math.min(minX, point.x)
      maxX = Math.max(maxX, point.x)
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    maxX = 0
  }
  // Keep a symmetric 16px canvas inset on both sides. The graph extents can
  // start slightly left of the first card because bypass rails live in the
  // gutter, so the shift is derived from the true extent rather than slot 0.
  const shiftX = 16 - minX
  for (const rect of rects.values()) rect.x += shiftX
  for (const path of paths) for (const point of path.points) point.x += shiftX
  const width = maxX + shiftX + 16

  return {
    ids: [...mainIds, ...labelIds],
    labels: labelIds,
    layer,
    layerIds,
    slots,
    rects,
    edges: paths,
    width,
    height: totalHeight,
    layerCount: maxLayer + 1,
    trackCount: maxTracks,
  }
}

/* ------------------------------------------------------------------ *
 * Public entry point
 * ------------------------------------------------------------------ */

export function computeLayout(section: Section, options: LayoutOptions = {}): LayoutResult {
  const cardWidth = options.cardWidth ?? CARD_W
  const componentGap = options.componentGap ?? COMPONENT_GAP
  const contentOf = options.contentOf ?? defaultCardContent
  const measureText = options.measureText ?? fallbackMeasure

  const nodeById = new Map<string, GraphNode>()
  const order = new Map<string, number>()
  ;(section.nodes ?? []).forEach((node, index) => {
    if (!node || nodeById.has(node.id)) return
    nodeById.set(node.id, node)
    order.set(node.id, index)
  })

  const ids = Array.from(nodeById.keys())
  const labelIds = new Set<string>()
  for (const id of ids) {
    const node = nodeById.get(id)!
    if (node.attachedTo && nodeById.has(node.attachedTo) && node.attachedTo !== id) {
      const target = nodeById.get(node.attachedTo)!
      if (!target.attachedTo) labelIds.add(id)
    }
  }
  const mainIds = ids.filter((id) => !labelIds.has(id))
  const labelsByTarget = new Map<string, string[]>()
  for (const id of ids) {
    if (!labelIds.has(id)) continue
    const target = nodeById.get(id)!.attachedTo!
    const list = labelsByTarget.get(target) ?? []
    list.push(id)
    labelsByTarget.set(target, list)
  }
  for (const list of labelsByTarget.values()) list.sort((a, b) => order.get(a)! - order.get(b)!)

  const sectionEdges = (section.edges ?? []).filter((edge) => {
    return (
      edge &&
      edge.from !== edge.to &&
      nodeById.has(edge.from) &&
      nodeById.has(edge.to) &&
      !labelIds.has(edge.from) &&
      !labelIds.has(edge.to)
    )
  })

  const heights = new Map<string, number>()
  for (const id of ids) {
    heights.set(id, measureCardHeight(contentOf(nodeById.get(id)!), { width: cardWidth, measureText }))
  }

  // Weakly connected components of the flow graph. Labels follow their target.
  const dsu = new DisjointSet()
  for (const id of mainIds) dsu.add(id)
  for (const edge of sectionEdges) dsu.union(edge.from, edge.to)
  const componentIds = new Map<string, string[]>()
  for (const id of mainIds) {
    const root = dsu.find(id)
    const list = componentIds.get(root) ?? []
    list.push(id)
    componentIds.set(root, list)
  }
  const components = Array.from(componentIds.values())
  for (const list of components) list.sort((a, b) => order.get(a)! - order.get(b)!)
  components.sort((a, b) => order.get(a[0])! - order.get(b[0])!)

  const edgeByComponent = new Map<number, Section['edges']>(
    components.map((_, index) => [index, []]),
  )
  const componentOf = new Map<string, number>()
  components.forEach((list, index) => {
    for (const id of list) componentOf.set(id, index)
  })
  for (const edge of sectionEdges) {
    const index = componentOf.get(edge.from)
    if (index !== undefined) edgeByComponent.get(index)!.push(edge)
  }

  const laidOut: ComponentLayout[] = []
  components.forEach((list, index) => {
    const labelsHere = new Map<string, string[]>()
    for (const id of list) {
      const labels = labelsByTarget.get(id)
      if (labels) labelsHere.set(id, labels)
    }
    laidOut.push(
      routeComponent(
        list,
        labelsHere,
        nodeById,
        order,
        edgeByComponent.get(index) ?? [],
        heights,
        { cardWidth },
      ),
    )
  })

  // Shelf-pack components in source order. This keeps multi-board sections
  // (events/25, events/48, events/56, after-story/62) compact and readable.
  let cursorX = 0
  let cursorY = 0
  let rowHeight = 0
  let width = 0
  const componentInfo: LayoutResult['components'] = []
  const placedComponents: { layout: ComponentLayout; x: number; y: number }[] = []
  for (const layout of laidOut) {
    const gap = cursorX === 0 ? 0 : componentGap
    if (cursorX > 0 && cursorX + gap + layout.width > SHELF_WIDTH) {
      cursorY += rowHeight + componentGap
      cursorX = 0
      rowHeight = 0
    }
    if (cursorX > 0) cursorX = Math.ceil((cursorX + componentGap) / 16) * 16
    placedComponents.push({ layout, x: cursorX, y: cursorY })
    componentInfo.push({
      x: cursorX,
      y: cursorY,
      width: layout.width,
      height: layout.height,
      ids: layout.ids,
    })
    cursorX += layout.width
    rowHeight = Math.max(rowHeight, layout.height)
    width = Math.max(width, cursorX)
  }
  if (!placedComponents.length) {
    return {
      width: 0,
      height: 0,
      nodes: {},
      edges: [],
      layers: [],
      components: [],
      stats: {
        nodeCount: 0,
        edgeCount: 0,
        labelCount: 0,
        componentCount: 0,
        layerCount: 0,
        trackCount: 0,
      },
    }
  }

  const nodes: Record<string, PlacedNode> = {}
  const edges: RoutedEdge[] = []
  const layers: LayoutResult['layers'] = []
  let trackCount = 0
  placedComponents.forEach((placed, componentIndex) => {
    const { layout, x: offsetX, y: offsetY } = placed
    for (const [id, rect] of layout.rects) {
      nodes[id] = {
        id,
        x: rect.x + offsetX,
        y: rect.y + offsetY,
        width: rect.width,
        height: rect.height,
        layer: rect.layer,
        slot: rect.slot,
        component: componentIndex,
        order: order.get(id) ?? 0,
        label: labelIds.has(id),
      }
    }
    for (const edge of layout.edges) {
      edges.push({
        ...edge,
        points: edge.points.map((point) => ({ x: point.x + offsetX, y: point.y + offsetY })),
      })
    }
    for (let li = 0; li < layout.layerIds.length; li += 1) {
      const layerNodeIds = layout.layerIds[li].filter((id) => layout.rects.has(id))
      if (layerNodeIds.length) layers.push({ layer: li, component: componentIndex, ids: layerNodeIds })
    }
    trackCount = Math.max(trackCount, layout.trackCount)
  })

  return {
    width: Math.ceil(width),
    height: Math.ceil(
      placedComponents.reduce(
        (max, placed) => Math.max(max, placed.y + placed.layout.height),
        0,
      ),
    ),
    nodes,
    edges,
    layers,
    components: componentInfo,
    stats: {
      nodeCount: Object.keys(nodes).length,
      edgeCount: sectionEdges.length,
      labelCount: labelIds.size,
      componentCount: components.length,
      layerCount: placedComponents.reduce((max, placed) => Math.max(max, placed.layout.layerCount), 0),
      trackCount,
    },
  }
}

/* ------------------------------------------------------------------ *
 * SVG helpers (used by chart.tsx)
 * ------------------------------------------------------------------ */

export function roundedPath(points: Pt[], radius = CORNER_RADIUS): string {
  if (!points.length) return ''
  const fmt = (value: number) => {
    const rounded = Math.round(value * 10) / 10
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  }
  if (points.length === 1) return `M${fmt(points[0].x)} ${fmt(points[0].y)}`
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    if (index === points.length - 1) {
      d += ` L${fmt(current.x)} ${fmt(current.y)}`
      continue
    }
    const next = points[index + 1]
    const inLength = Math.hypot(current.x - previous.x, current.y - previous.y)
    const outLength = Math.hypot(next.x - current.x, next.y - current.y)
    const r = Math.max(0, Math.min(radius, inLength / 2, outLength / 2))
    if (r < 0.5) {
      d += ` L${fmt(current.x)} ${fmt(current.y)}`
      continue
    }
    const before = {
      x: current.x - ((current.x - previous.x) / (inLength || 1)) * r,
      y: current.y - ((current.y - previous.y) / (inLength || 1)) * r,
    }
    const after = {
      x: current.x + ((next.x - current.x) / (outLength || 1)) * r,
      y: current.y + ((next.y - current.y) / (outLength || 1)) * r,
    }
    d += ` L${fmt(before.x)} ${fmt(before.y)} Q${fmt(current.x)} ${fmt(current.y)} ${fmt(after.x)} ${fmt(after.y)}`
  }
  return d
}

/** Convenience for debug overlays / tests. */
export function layoutBounds(layout: LayoutResult): { left: number; top: number; right: number; bottom: number } {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const node of Object.values(layout.nodes)) {
    left = Math.min(left, node.x)
    top = Math.min(top, node.y)
    right = Math.max(right, node.x + node.width)
    bottom = Math.max(bottom, node.y + node.height)
  }
  for (const edge of layout.edges) {
    for (const point of edge.points) {
      left = Math.min(left, point.x)
      top = Math.min(top, point.y)
      right = Math.max(right, point.x)
      bottom = Math.max(bottom, point.y)
    }
  }
  return {
    left: Number.isFinite(left) ? left : 0,
    top: Number.isFinite(top) ? top : 0,
    right: Number.isFinite(right) ? right : 0,
    bottom: Number.isFinite(bottom) ? bottom : 0,
  }
}
