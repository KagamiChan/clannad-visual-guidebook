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
 * - Menu order is fixed. Other branches and virtual rail vertices are
 *   ordered together to minimize crossings.
 */

/** Retries use the source card's return link. Inactive final-shot options
 * appear in the menu's formation list instead of the active choice diagram. */
export function isDrawnEdge(edge: Section['edges'][number]): boolean {
  return edge.source !== 'retry' && edge.source !== 'variant'
}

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

export function hasTitleIcon(node: GraphNode) {
  return !!node.optionStyle || ['date', 'selection', 'condition', 'quit'].includes(node.kind)
    || node.jumps.some(jump => jump.kind === 'menuReturn')
}

export interface CardContent {
  hasIcon?: boolean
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
}

export interface RoutedEdge {
  id: string
  from: string
  to: string
  kind: 'flow'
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
  const inner = width - CARD_PAD_X * 2 - 6 // left accent bar + borders

  const metaLines = content.meta ? measureLines(content.meta, 11, inner, measure).length : 0
  const titleInner = Math.max(80, inner - (content.hasIcon ? 18 : 0)) // room for micro kind icon / exit arrow
  const titleLines = Math.max(1, measureLines(content.title ?? '', 14, titleInner, measure, 600).length)
  const asides = (content.asides ?? []).map(
    (text) => measureLines(text, 11, inner, measure).length,
  )

  let badgeRows = 0
  let badgeExtraLines = 0
  if (content.badges?.length) {
    badgeRows = 1
    let rowWidth = 0
    for (const badge of content.badges) {
      const rawWidth = measure(badge, 11, 500) + 22
      const linesInPill =
        rawWidth > inner ? measureLines(badge, 11, Math.max(40, inner - 22), measure, 500).length : 1
      const badgeWidth = Math.min(inner, rawWidth)
      if (rowWidth === 0) {
        rowWidth = badgeWidth
        badgeExtraLines += Math.max(0, linesInPill - 1)
      } else if (rowWidth + 4 + badgeWidth <= inner && linesInPill === 1) {
        rowWidth += 4 + badgeWidth
      } else {
        badgeRows += 1
        rowWidth = badgeWidth
        badgeExtraLines += Math.max(0, linesInPill - 1)
      }
    }
  }

  let actionRows = 0
  if (content.actions?.length) {
    actionRows = 1
    let rowWidth = 0
    for (const action of content.actions) {
      // Action pills render an 11px icon, a 4px gap, 8px side padding and a
      // 1px border around the measured label (33px of chrome in total).
      const actionWidth = Math.min(inner, measure(action, 11, 500) + 33)
      if (rowWidth === 0) rowWidth = actionWidth
      else if (rowWidth + 5 + actionWidth <= inner) rowWidth += 5 + actionWidth
      else {
        actionRows += 1
        rowWidth = actionWidth
      }
    }
  }

  // border-top 1 + border-bottom 1 + padding 9*2
  let height = 20
  height += metaLines * 14.5 + titleLines * 20.5
  let children = metaLines ? 2 : 1
  if (badgeRows) {
    height += badgeRows * 19 + (badgeRows - 1) * 4 + badgeExtraLines * 15
    children += 1
  }
  for (const lines of asides) {
    height += lines * 14.85
    children += 1
  }
  height += Math.max(0, children - 1) * 4
  if (actionRows) {
    height += 6 + actionRows * 21 + (actionRows - 1) * 4
  }
  return Math.ceil(height + 2)
}

export function defaultCardContent(node: GraphNode): CardContent {
  const badgePrefix = (effect: string) =>
    effect === 'enter' ? '+ ' : effect === 'exit' ? '− ' : '○ '
  const isDateExit = node.kind === 'date' && node.dateRole === 'exit'
  return {
    meta: '',
    hasIcon: hasTitleIcon(node),
    title: node.text ?? '',
    badges: (node.routeBadges ?? []).map((badge) => {
      const label = badge.label || badge.effect
      return badgePrefix(badge.effect) + label
    }),
    asides: node.asideNotes ?? [],
    actions: [
      ...(node.comment ? ['注 ' + node.comment.number] : []),
      ...(isDateExit ? [] : (node.jumps ?? []).map((jump) => jump.target.sectionId)),
    ],
  }
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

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
  nodeById: Map<string, GraphNode>,
  order: Map<string, number>,
  edges: Section['edges'],
  heights: Map<string, number>,
  options: Required<Pick<LayoutOptions, 'cardWidth'>>,
): ComponentLayout {
  const cardWidth = options.cardWidth
  const pitch = Math.ceil((cardWidth + CARD_GAP_X) / 16) * 16
  const mainIds = ids
  const ranks = assignLayers(mainIds, edges, order)
  const layer = new Map(ranks)
  let maxLayer = 0
  for (const id of mainIds) maxLayer = Math.max(maxLayer, layer.get(id) ?? 0)
  const children = new Map<string, string[]>(mainIds.map((id) => [id, []]))
  const parents = new Map<string, string[]>(mainIds.map((id) => [id, []]))
  for (const edge of edges) {
    if (!children.has(edge.from) || !parents.has(edge.to)) continue
    const childList = children.get(edge.from)!
    const parentList = parents.get(edge.to)!
    if (!childList.includes(edge.to)) childList.push(edge.to)
    if (!parentList.includes(edge.from)) parentList.push(edge.from)
  }


  // A leaf next to a merge can strand a bypass on the wrong side of
  // the leaf. End that branch in an earlier band of the same graph rank,
  // leaving the whole gap below it available for incoming merge wires.
  const ranked: string[][] = Array.from({ length: maxLayer + 1 }, () => [])
  for (const id of mainIds) ranked[ranks.get(id)!].push(id)
  const mainByLayer = ranked.flatMap(row => {
    const leaves = row.filter(id => !children.get(id)!.length && parents.get(id)!.length === 1)
    if (!leaves.length || !row.some(id => children.get(id)!.length && parents.get(id)!.length > 1)) return [row]
    return [leaves, row.filter(id => !leaves.includes(id))]
  })
  mainByLayer.forEach((row, i) => row.forEach(id => layer.set(id, i)))
  maxLayer = mainByLayer.length - 1

  // Split bypasses into virtual vertices, one per intervening row. A rail can
  // then pass between any two cards, even when the gutter moves between rows.
  const rows = mainByLayer.map(row => [...row])
  const gaps = Array.from({ length: maxLayer }, () => [] as { top: string; bottom: string; edge: Section['edges'][number] }[])
  for (const edge of edges) {
    const start = layer.get(edge.from)!
    const end = layer.get(edge.to)!
    for (let g = start; g < end; g++) {
      if (g !== start) rows[g].push(edge.id)
      gaps[g].push({ top: g === start ? edge.from : edge.id, bottom: g + 1 === end ? edge.to : edge.id, edge })
    }
  }
  // Menu prompts own ordered options. Condition branches and automatic
  // continuations may trade places when that removes inversions.
  const locked = (a: string, b: string) => parents.get(a)?.some(p =>
    nodeById.get(p)?.kind === 'selection' && parents.get(b)?.includes(p))
  const cost = (g: number) => {
    const steps = gaps[g]
    if (!steps) return 0
    let count = 0
    for (let i = 0; i < steps.length; i++) {
      const a = steps[i]
      for (let j = 0; j < i; j++) {
        const b = steps[j]
        if ((rows[g].indexOf(a.top) - rows[g].indexOf(b.top)) *
            (rows[g + 1].indexOf(a.bottom) - rows[g + 1].indexOf(b.bottom)) < 0) {
          count += a.edge.from === b.edge.from || a.edge.to === b.edge.to ? 1000 : 1
        }
      }
    }
    return count
  }
  const best = rows.map(row => [...row])
  // A singleton row separates independent ordering problems. Keep the
  // best arrangement for each interval, including both tie directions.
  const cuts = rows.flatMap((row, i) => row.length === 1 || !i || i === maxLayer ? [i] : [])
  const minima = cuts.map(() => Infinity)
  for (let pass = 0; pass < 12; pass++) {
    const down = pass % 2 === 0
    for (let i = 1; i <= maxLayer; i++) {
      const li = down ? i : maxLayer - i
      const row = rows[li]
      const adjacent = rows[down ? li - 1 : li + 1]
      const steps = gaps[down ? li - 1 : li]
      const bary = new Map(row.map((id, pos) => {
        const neighbours = steps.filter(s => (down ? s.bottom : s.top) === id)
          .map(s => adjacent.indexOf(down ? s.top : s.bottom))
        return [id, neighbours.length ? mean(neighbours) : pos]
      }))
      // Adjacent moves keep even partially overlapping menu groups ordered.
      for (let n = 1; n < row.length; n++) {
        for (let j = n; j > 0; j--) {
          const a = row[j - 1], b = row[j]
          if (locked(a, b) || bary.get(a)! < bary.get(b)! || (bary.get(a) === bary.get(b) && !(pass & 2))) break
          row[j - 1] = b
          row[j] = a
        }
      }
    }
    for (let li = 0; li <= maxLayer; li++) {
      const row = rows[li]
      let score = cost(li - 1) + cost(li)
      for (let j = 1; score && j < row.length; j++) {
        const a = row[j - 1], b = row[j]
        if (locked(a, b)) continue
        row[j - 1] = b
        row[j] = a
        const next = cost(li - 1) + cost(li)
        if (next < score) {
          score = next
          j = 0
        } else {
          row[j - 1] = a
          row[j] = b
        }
      }
    }
    for (let i = 1; i < cuts.length; i++) {
      const start = cuts[i - 1], end = cuts[i]
      let score = 0
      for (let g = start; g < end; g++) score += cost(g)
      if (score >= minima[i]) continue
      minima[i] = score
      for (let li = start; li <= end; li++) best[li] = [...rows[li]]
    }
    if (minima.slice(1).every(n => !n)) break
  }
  // Move a bypass as one unit. Moving a single virtual vertex would add
  // two crossings with the next rail just to get past it. Dynamic programming
  // finds the cheapest insertion in each successive row of the span.
  for (let li = 0; li <= maxLayer; li++) rows[li] = best[li]
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (const edge of edges) {
      const parent = parents.get(edge.from)!
      const extend = parent.length === 1 && children.get(edge.from)!.length === 1 &&
        nodeById.get(parent[0])!.kind !== 'selection' && layer.get(parent[0]) === layer.get(edge.from)! - 1
      const start = layer.get(edge.from)! - Number(extend)
      const end = layer.get(edge.to)!
      if (end <= start + 1) continue
      const key = (li: number) => li === layer.get(edge.from) ? edge.from : edge.id
      let states = [{ score: 0, path: [] as number[] }]
      let original = 0
      for (let g = start; g < end; g++) {
        const link = gaps[g].find(s => s.edge === edge || s.bottom === edge.from)!
        const top = rows[g], bottom = rows[g + 1]
        const x = top.indexOf(link.top), y = bottom.indexOf(link.bottom)
        const pairs = gaps[g].filter(s => s !== link).map(s => ({
          a: top.indexOf(s.top), b: bottom.indexOf(s.bottom),
          weight: link.edge.from === s.edge.from || link.edge.to === s.edge.to ? 1000 : 1,
        }))
        for (const { a, b, weight } of pairs) if ((x - a) * (y - b) < 0) original += weight
        const count = g + 1 === end ? 1 : bottom.length
        states = Array.from({ length: count }, (_, j) => {
          let score = Infinity, path: number[] = []
          for (const [i, prev] of states.entries()) {
            let total = prev.score
            for (const { a, b, weight } of pairs) {
              // Compare insertion positions in the row with this vertex removed.
              const dx = g === start ? x - a : i - a + (a > x ? 0.5 : -0.5)
              const dy = g + 1 === end ? y - b : j - b + (b > y ? 0.5 : -0.5)
              if (dx * dy < 0) total += weight
            }
            if (total < score) {
              score = total
              path = prev.path
            }
          }
          return { score, path: [...path, j] }
        })
      }
      if (states[0].score >= original) continue
      changed = true
      for (let li = start + 1; li < end; li++) {
        const row = rows[li], id = key(li)
        row.splice(row.indexOf(id), 1)
        row.splice(states[0].path[li - start - 1], 0, id)
      }
    }
    if (!changed) break
  }
  const layerIds = best.map(row => row.filter(id => nodeById.has(id)))
  for (const kids of children.values()) {
    kids.sort((a, b) => layer.get(a)! - layer.get(b)! ||
      layerIds[layer.get(a)!].indexOf(a) - layerIds[layer.get(b)!].indexOf(b))
  }
  const slots = new Map<string, number>()
  for (const idsInLayer of layerIds) {
    idsInLayer.forEach((id, index) => slots.set(id, index))
  }


  const desiredFrom = (useChildren: boolean, preserveMultiParents: boolean) => (id: string) => {
    const neighbours = (useChildren ? children.get(id) : parents.get(id)) ?? []
    if (!neighbours.length) return slots.get(id) ?? 0
    // Keep a fork on its parent's column when it is the only continuation.
    // Otherwise centering over its children can block a sibling's bypass.
    if (!useChildren && preserveMultiParents && (children.get(id)?.length ?? 0) >= 2 &&
        !(neighbours.length === 1 && children.get(neighbours[0])?.length === 1)) {
      return slots.get(id) ?? 0
    }
    const li = layer.get(id) ?? 0
    const direct = neighbours.filter((n) => Math.abs((layer.get(n) ?? 0) - li) === 1)
    const active = direct.length ? direct : neighbours
    if (!useChildren && active.length === 1) {
      // Top-down single-parent expansion: fan siblings symmetrically around
      // their parent so consecutive diamonds stay on a vertical spine with zero
      // diagonal rightward drift.
      const p = active[0]
      const pSlot = slots.get(p) ?? 0
      const pKids = (children.get(p) ?? []).filter((c) => (layer.get(c) ?? 0) === li)
      const idx = pKids.indexOf(id)
      if (idx >= 0) return pSlot + idx - (pKids.length - 1) / 2
    }
    if (!useChildren && direct.length > 0 && neighbours.length > direct.length) {
      // At merge nodes, blend direct parents (weight 1.0) with rejoining
      // long-edge parents (weight 0.35) so the spine re-centers instead of
      // ratcheting rightward over long routes.
      let wSum = 0
      let totalW = 0
      for (const n of neighbours) {
        const w = Math.abs((layer.get(n) ?? 0) - li) === 1 ? 1 : 0.35
        wSum += (slots.get(n) ?? 0) * w
        totalW += w
      }
      return wSum / totalW
    }
    const positions = active.map((neighbour) => slots.get(neighbour) ?? 0)
    return useChildren ? (Math.min(...positions) + Math.max(...positions)) / 2 : mean(positions)
  }

  // Top-down first so roots stay anchored near the left edge, then bottom-up
  // to center parents over their subtrees, then a final top-down pass that
  // settles single-child/leaf nodes without undoing multi-child parent centering.
  // Use consistent half-slot precision (divisions = 2) on all rows so 1-to-1
  // continuations never suffer +0.5 upward rounding drift on bypass rows.
  const passes: ('up' | 'down')[] = ['down', 'up', 'down']
  passes.forEach((direction, passIdx) => {
    const desiredOf = desiredFrom(direction === 'up', passIdx === 2)
    const layersToVisit =
      direction === 'up'
        ? Array.from({ length: maxLayer + 1 }, (_, index) => maxLayer - index)
        : Array.from({ length: maxLayer + 1 }, (_, index) => index)
    for (const li of layersToVisit) {
      const idsInLayer = layerIds[li]
      const placed = placeSlots([idsInLayer], desiredOf, 2)
      for (const [id, slot] of placed) slots.set(id, slot)
    }
  })

  // Pull pure 1-to-1 single-parent/single-child chains straight vertically
  // when their target sits in a clean column (fixes sideways 1-to-1 steps
  // caused by preserving multi-child parents in the final down pass).
  for (let li = maxLayer - 1; li >= 0; li -= 1) {
    const idsInLayer = layerIds[li]
    for (let idx = 0; idx < idsInLayer.length; idx += 1) {
      const id = idsInLayer[idx]
      const kids = children.get(id) ?? []
      if (kids.length !== 1) continue
      const kid = kids[0]
      if ((parents.get(kid)?.length ?? 0) !== 1) continue
      const targetSlot = slots.get(kid)
      if (targetSlot === undefined) continue
      const leftBound = idx > 0 ? (slots.get(idsInLayer[idx - 1]) ?? -Infinity) + 1 : -Infinity
      const rightBound = idx + 1 < idsInLayer.length ? (slots.get(idsInLayer[idx + 1]) ?? Infinity) - 1 : Infinity
      if (targetSlot >= leftBound && targetSlot <= rightBound) {
        slots.set(id, targetSlot)
      }
    }
  }

  // Preserve one grid column between adjacent centers.
  for (const idsInLayer of layerIds) {
    let previous = -Infinity
    for (const id of idsInLayer) {
      const slot = Math.max(slots.get(id) ?? 0, previous + 1)
      slots.set(id, slot)
      previous = slot
    }
  }

  // Leave the column below a terminal open. Move the leaf outwards when
  // possible so that a continuing branch can stay on its own spine.
  for (let li = 0; li < maxLayer; li++) {
    const row = layerIds[li]
    for (const [i, id] of row.entries()) {
      if (children.get(id)!.length || !layerIds[li + 1].some(next =>
        children.get(next)!.length && slots.get(next) === slots.get(id))) continue
      if (i === 0 || i === row.length - 1) slots.set(id, slots.get(id)! + (i === 0 ? -1 : 1))
    }
  }
  for (const row of best) {
    let left = -1
    for (const [i, id] of row.entries()) {
      if (!nodeById.has(id)) continue
      if (left >= 0) slots.set(id, Math.max(slots.get(id)!, slots.get(row[left])! + Math.ceil((cardWidth + 8 + 5 * (i - left)) / pitch * 2) / 2))
      left = i
    }
  }
  const center = (id: string) => slots.get(id)! * pitch + cardWidth / 2
  const bandHeight = layerIds.map(row => Math.max(0, ...row.map(id => heights.get(id)!)))

  // Intersect successive free intervals to keep each rail straight as long
  // as possible. The virtual order puts outer spans beyond nested departures.
  const rails = best.map(() => new Map<string, number>())
  const spans = edges.filter(e => layer.get(e.to)! - layer.get(e.from)! > 1)
  const span = (e: Section['edges'][number]) => layer.get(e.to)! - layer.get(e.from)!
  for (const edge of spans.sort((a, b) => span(b) - span(a))) {
    const end = layer.get(edge.to)!
    let start = layer.get(edge.from)! + 1
    let preferred = center(edge.from)
    while (start < end) {
      let lo = -Infinity, hi = Infinity
      let li = start
      for (; li < end; li++) {
        const row = best[li]
        const index = row.indexOf(edge.id)
        let left = lo, right = hi
        for (const [j, id] of row.entries()) {
          const card = nodeById.has(id)
          const x = card ? center(id) : rails[li].get(id)
          if (x === undefined) continue
          const clearance = (card ? cardWidth / 2 + 4 : 0) + 5 * Math.abs(index - j)
          if (j < index) left = Math.max(left, x + clearance)
          if (j > index) right = Math.min(right, x - clearance)
        }
        if (left > right) break
        lo = left
        hi = right
      }
      if (li === start) throw new Error('Insufficient rail clearance for ' + edge.id)
      const x = Math.max(lo, Math.min(hi, preferred))
      for (; start < li; start++) rails[start].set(edge.id, x)
      preferred = x
    }
  }

  type Step = { edge: Section['edges'][number]; sx: number; tx: number; track: number }
  const pathsById = new Map(edges.map(edge => [edge.id, [] as Pt[]]))
  const layerY = [0]
  let maxTracks = 0
  for (const [g, links] of gaps.entries()) {
    const port = (link: typeof links[number], source: boolean) => {
      const id = source ? link.top : link.bottom
      const li = source ? g : g + 1
      if (!nodeById.has(id)) return rails[li].get(id)!
      const opposite = best[source ? g + 1 : g]
      const rank = (s: typeof link) => opposite.indexOf(source ? s.bottom : s.top)
      const group = links.filter(s => (source ? s.top : s.bottom) === id)
        .sort((a, b) => rank(a) - rank(b))
      const step = Math.min(18, Math.floor(140 / Math.max(1, group.length - 1)))
      return center(id) + (group.indexOf(link) - (group.length - 1) / 2) * step + (source ? 3 : -3)
    }
    const steps: Step[] = links.map(link => {
      let sx = port(link, true), tx = port(link, false)
      if (Math.abs(sx - tx) < cardWidth / 3) {
        if (children.get(link.top)?.length === 1) sx = tx
        else if (parents.get(link.bottom)?.length === 1) tx = sx
      }
      return { edge: link.edge, sx, tx, track: 0 }
    })
    // Turn the outermost stem first, mirroring the order for rightward
    // moves. Only disjoint horizontal runs can reuse a track.
    const bars = steps.filter(s => s.sx !== s.tx).sort((a, b) => {
      const left = a.sx > a.tx
      if (left !== (b.sx > b.tx)) return left ? -1 : 1
      return left ? a.sx - b.sx : b.sx - a.sx
    })
    let tracks = 0
    for (const [i, bar] of bars.entries()) {
      for (let j = 0; j < i; j++) {
        const prior = bars[j]
        if (Math.min(bar.sx, bar.tx) <= Math.max(prior.sx, prior.tx) &&
            Math.max(bar.sx, bar.tx) >= Math.min(prior.sx, prior.tx)) {
          bar.track = Math.max(bar.track, prior.track + 1)
        }
      }
      tracks = Math.max(tracks, bar.track + 1)
    }
    maxTracks = Math.max(maxTracks, tracks)
    const bottom = layerY[g] + bandHeight[g]
    layerY.push(bottom + Math.max(MIN_LAYER_GAP, TRACK_PAD * 2 + (tracks - 1) * TRACK_STEP))
    for (const { edge, sx, tx, track } of steps) {
      const points = pathsById.get(edge.id)!
      if (!points.length) points.push({ x: sx, y: layerY[g] + heights.get(edge.from)! })
      if (sx !== tx) {
        const y = bottom + TRACK_PAD + track * TRACK_STEP
        points.push({ x: sx, y }, { x: tx, y })
      }
      if (g + 1 === layer.get(edge.to)) points.push({ x: tx, y: layerY[g + 1] })
    }
  }
  const totalHeight = layerY[maxLayer] + bandHeight[maxLayer]
  const paths: RoutedEdge[] = edges.map(({ id, from, to }) => ({
    id, from, to, kind: 'flow', points: pathsById.get(id)!,
  }))

  /* -------- card rects + paths -------- */

  const rects = new Map<
    string,
    { x: number; y: number; width: number; height: number; layer: number; slot: number }
  >()
  for (const id of mainIds) {
    if (!nodeById.has(id)) continue
    const li = layer.get(id) ?? 0
    rects.set(id, {
      x: (slots.get(id) ?? 0) * pitch,
      y: layerY[li],
      width: cardWidth,
      height: heights.get(id) ?? 56,
      layer: ranks.get(id)!,
      slot: slots.get(id) ?? 0,
    })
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
    ids: mainIds,
    layer: ranks,
    layerIds: ranked,
    slots,
    rects,
    edges: paths,
    width,
    height: totalHeight,
    layerCount: ranked.length,
    trackCount: maxTracks,
  }
}

/* ------------------------------------------------------------------ *
 * Public entry point
 * ------------------------------------------------------------------ */

export function contractHiddenNodes(section: Section): Section {
  const hidden = new Set(section.nodes.filter((node) => node.visibility === 'hidden').map((node) => node.id))
  if (!hidden.size) return section
  const successors = new Map<string, string[]>()
  for (const edge of section.edges.filter(isDrawnEdge)) {
    const children = successors.get(edge.from) ?? []
    children.push(edge.to)
    successors.set(edge.from, children)
  }
  const nodes = section.nodes.filter((node) => !hidden.has(node.id))
  const edges: Section['edges'] = []
  for (const { id: from } of nodes) {
    const pending = [...(successors.get(from) ?? [])]
    const seen = new Set([from])
    for (let i = 0; i < pending.length; i++) {
      const to = pending[i]
      if (seen.has(to)) continue
      seen.add(to)
      if (hidden.has(to)) pending.push(...(successors.get(to) ?? []))
      else edges.push({ id: from + '--' + to, from, to, source: 'direct' })
    }
  }
  return { ...section, nodes, edges }
}

export function computeLayout(input: Section, options: LayoutOptions = {}): LayoutResult {
  const section = contractHiddenNodes(input)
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
  const mainIds = ids

  const sectionEdges = (section.edges ?? []).filter((edge) => {
    return (
      edge &&
      isDrawnEdge(edge) &&
      edge.from !== edge.to &&
      nodeById.has(edge.from) &&
      nodeById.has(edge.to)
    )
  })

  const heights = new Map<string, number>()
  for (const id of ids) {
    heights.set(id, measureCardHeight(contentOf(nodeById.get(id)!), { width: cardWidth, measureText }))
  }

  // Weakly connected components of the flow graph.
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
    laidOut.push(
      routeComponent(
        list,
        nodeById,
        order,
        edgeByComponent.get(index) ?? [],
        heights,
        { cardWidth },
      ),
    )
  })

  // Shelf-pack disconnected components in source order.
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
