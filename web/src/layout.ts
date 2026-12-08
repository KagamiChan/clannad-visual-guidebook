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
  const inner = width - CARD_PAD_X * 2 - 6 // left accent bar + borders

  const metaLines = content.meta ? measureLines(content.meta, 11, inner, measure).length : 0
  const titleInner = Math.max(80, inner - 18) // room for micro kind icon / exit arrow
  const titleLines = Math.max(1, measureLines(content.title ?? '', 15, titleInner, measure, 600).length)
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
    const target = nodeById.get(label)?.attachedTo ?? ''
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

  // Order nodes within each layer top-down by their parents' horizontal order
  // so children always sit underneath their own parent subtree rather than
  // crossing across unrelated branches due to legacy page-row numbering.
  // Siblings sharing the exact same parent set remain locked in canonical order
  // (preserving all Steam menu choice.index and semantic left-to-right order).
  const parentPos = new Map<string, number>()
  mainByLayer[0]?.forEach((id, idx) => parentPos.set(id, idx))
  for (let li = 1; li <= maxLayer; li += 1) {
    const idsInLayer = mainByLayer[li]
    const bary = new Map<string, number>()
    for (const id of idsInLayer) {
      const pars = parents.get(id) ?? []
      const coords = pars
        .map((p) => parentPos.get(p))
        .filter((v): v is number => v !== undefined)
      bary.set(id, coords.length ? mean(coords) : order.get(id)!)
    }
    idsInLayer.sort((a, b) => {
      const pa = parents.get(a) ?? []
      const pb = parents.get(b) ?? []
      // Lock siblings with identical parents in canonical order.
      if (pa.length === pb.length && pa.every((p, i) => p === pb[i])) {
        return order.get(a)! - order.get(b)!
      }
      const diff = (bary.get(a) ?? 0) - (bary.get(b) ?? 0)
      if (Math.abs(diff) > 1e-6) return diff
      return order.get(a)! - order.get(b)!
    })
    idsInLayer.forEach((id, idx) => parentPos.set(id, idx))
  }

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

  const desiredFrom = (useChildren: boolean, preserveMultiParents: boolean) => (id: string) => {
    if (isLabel(id)) {
      const target = targetOfLabel(id)
      return (slots.get(target) ?? 0) + 1
    }
    if (!useChildren && preserveMultiParents && (children.get(id)?.length ?? 0) >= 2) {
      return slots.get(id) ?? 0
    }
    const neighbours = (useChildren ? children.get(id) : parents.get(id)) ?? []
    if (!neighbours.length) return slots.get(id) ?? 0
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
      if (isLabel(id)) continue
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
    directRailX?: number
    railBoundary?: number
    railLane?: number
    railOffset?: number
    sourceSeg?: TrackSegment
    targetSeg?: TrackSegment
  }

  const boundaryX = (boundary: number) => boundary * pitch + cardWidth + CARD_GAP_X / 2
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
  // Sort outgoing ports left-to-right by target X (tie-break by span so shorter
  // inner branches stay inside longer outer bypasses), and incoming ports by
  // source X, preventing sibling edges from crossing immediately outside a card.
  for (const list of outgoingByNode.values()) {
    list.sort((a, b) => {
      const ea = edges[a]
      const eb = edges[b]
      const dx = rectX(ea.to) - rectX(eb.to)
      if (Math.abs(dx) > 0.5) return dx
      return (layer.get(ea.to) ?? 0) - (layer.get(eb.to) ?? 0) || a - b
    })
  }
  for (const list of incomingByNode.values()) {
    list.sort((a, b) => {
      const ea = edges[a]
      const eb = edges[b]
      const dx = rectX(ea.from) - rectX(eb.from)
      if (Math.abs(dx) > 0.5) return dx
      return (layer.get(eb.from) ?? 0) - (layer.get(ea.from) ?? 0) || a - b
    })
  }
  const isVerticalXClear = (x: number, fromL: number, toL: number) => {
    for (let li = fromL + 1; li < toL; li += 1) {
      for (const id of layerIds[li]) {
        const left = rectX(id) - 2
        const right = left + cardWidth + 4
        if (x > left && x < right) return false
      }
    }
    return true
  }
  const portOffset = (node: string, edgeIndex: number, isSource: boolean) => {
    const list = (isSource ? outgoingByNode : incomingByNode).get(node) ?? [edgeIndex]
    const position = Math.max(0, list.indexOf(edgeIndex))
    const step = list.length <= 1 ? 0 : Math.min(18, Math.floor(140 / (list.length - 1)))
    const base = isSource ? 3 : -3
    const raw = base + (position - (list.length - 1) / 2) * step
    return Math.max(-96, Math.min(96, raw))
  }

  // For any edge whose source and target sit in the same column with zero
  // obstructing cards between them, align sx === tx on the target's (or
  // source's) exact uniform port X so straight arrows stay both dead-straight
  // AND evenly spaced among sibling incoming/outgoing arrows.
  const alignedX = new Map<number, number>()
  const usedVerticalSpans: { x: number; start: number; end: number; from: string; to: string }[] = []
  edges.forEach((edge, index) => {
    const fromL = layer.get(edge.from) ?? 0
    const toL = layer.get(edge.to) ?? 0
    if (toL < fromL + 1) return
    if ((slots.get(edge.from) ?? 0) !== (slots.get(edge.to) ?? 0)) return
    const cx = rectX(edge.from) + cardWidth / 2
    const outList = outgoingByNode.get(edge.from) ?? []
    const inList = incomingByNode.get(edge.to) ?? []
    // Prefer the busier side's exact uniform port so multi-edge fan-in/fan-out
    // stays perfectly evenly distributed.
    const preferTarget = inList.length >= outList.length
    const primary = preferTarget
      ? cx + portOffset(edge.to, index, false)
      : cx + portOffset(edge.from, index, true)
    const secondary = preferTarget
      ? cx + portOffset(edge.from, index, true)
      : cx + portOffset(edge.to, index, false)
    const candidates = [primary]
    if (preferTarget && inList.length === 1) candidates.push(secondary, cx)
    else if (!preferTarget && outList.length === 1) candidates.push(secondary, cx)
    for (const candidateX of candidates) {
      if (!isVerticalXClear(candidateX, fromL, toL)) continue
      const clash = usedVerticalSpans.some(
        (s) =>
          Math.abs(s.x - candidateX) < 4 &&
          s.from !== edge.from &&
          s.to !== edge.to &&
          fromL <= s.end &&
          toL - 1 >= s.start,
      )
      if (!clash) {
        alignedX.set(index, candidateX)
        usedVerticalSpans.push({ x: candidateX, start: fromL, end: toL - 1, from: edge.from, to: edge.to })
        break
      }
    }
  })

  const routes: Route[] = edges.map((edge, index) => {
    const aligned = alignedX.get(index)
    return {
      index,
      edge,
      from: edge.from,
      to: edge.to,
      sx: aligned ?? rectX(edge.from) + cardWidth / 2 + portOffset(edge.from, index, true),
      tx: aligned ?? rectX(edge.to) + cardWidth / 2 + portOffset(edge.to, index, false),
      fromLayer: layer.get(edge.from) ?? 0,
      toLayer: layer.get(edge.to) ?? 0,
    }
  })

  /* -------- Stage 4: rails for multi-layer bypass edges -------- */

  // Track active card slot bounds per layer so long bypass rails route around
  // intermediate subtrees rather than slicing vertically through the middle.
  const layerMinSlot = new Map<number, number>()
  const layerMaxSlot = new Map<number, number>()
  for (const id of [...mainIds, ...labelIds]) {
    const li = layer.get(id)
    const s = slots.get(id)
    if (li === undefined || s === undefined) continue
    layerMinSlot.set(li, Math.min(layerMinSlot.get(li) ?? Infinity, s))
    layerMaxSlot.set(li, Math.max(layerMaxSlot.get(li) ?? -Infinity, s))
  }

  // Precompute actual 1-layer horizontal edge spans AND vertical stems per gap
  // so bypass rail scoring counts both intermediate horizontal crossings AND
  // vertical stems crossed by top/bottom horizontal detour bars.
  const oneLayerSpansByGap = new Map<number, [number, number][]>()
  const oneLayerStemsByGap = new Map<number, number[]>()
  for (const route of routes) {
    if (route.toLayer === route.fromLayer + 1) {
      if (Math.abs(route.sx - route.tx) > 0.5) {
        const list = oneLayerSpansByGap.get(route.fromLayer) ?? []
        list.push([Math.min(route.sx, route.tx), Math.max(route.sx, route.tx)])
        oneLayerSpansByGap.set(route.fromLayer, list)
      }
      const stems = oneLayerStemsByGap.get(route.fromLayer) ?? []
      stems.push(route.sx)
      if (Math.abs(route.tx - route.sx) > 0.5) stems.push(route.tx)
      oneLayerStemsByGap.set(route.fromLayer, stems)
    }
  }
  const countHorizCrossings = (rx: number, fromL: number, toL: number) => {
    let count = 0
    for (let g = fromL; g < toL; g += 1) {
      const spans = oneLayerSpansByGap.get(g)
      if (!spans) continue
      for (const [x1, x2] of spans) {
        if (rx > x1 + 1 && rx < x2 - 1) count += 1
      }
    }
    return count
  }
  const countDetourStemCrossings = (x1: number, x2: number, gap: number) => {
    const lo = Math.min(x1, x2)
    const hi = Math.max(x1, x2)
    if (hi - lo <= 2) return 0
    const stems = oneLayerStemsByGap.get(gap)
    if (!stems) return 0
    let count = 0
    for (const sx of stems) {
      if (sx > lo + 1 && sx < hi - 1) count += 1
    }
    return count
  }

  const railUsage = new Map<number, { start: number; end: number }[]>()
  const directRailSpans: { x: number; start: number; end: number; from: string; to: string }[] = [
    ...usedVerticalSpans,
  ]
  const longRoutes = routes.filter((route) => route.toLayer > route.fromLayer + 1)
  for (const route of longRoutes) {
    const center = (route.sx + route.tx) / 2
    const minEnd = Math.min(route.sx, route.tx)
    const maxEnd = Math.max(route.sx, route.tx)

    let bestScore = Infinity
    let bestDirectX: number | undefined
    let bestBoundary: number | undefined

    // Evaluate sx (L-turn) and tx (Γ-turn) in the SAME scored candidate pool
    // as gutter boundaries so straight drops win when clean, but step aside
    // when they would slice through multiple intermediate horizontal edges.
    for (const directX of [route.sx, route.tx]) {
      if (!isVerticalXClear(directX, route.fromLayer, route.toLayer)) continue
      const clash = directRailSpans.some(
        (s) =>
          Math.abs(s.x - directX) < 4 &&
          s.from !== route.from &&
          s.to !== route.to &&
          route.fromLayer <= s.end &&
          route.toLayer - 1 >= s.start,
      )
      if (clash) continue
      const hCross = countHorizCrossings(directX, route.fromLayer, route.toLayer)
      const score = hCross * 200 - 160
      if (score < bestScore) {
        bestScore = score
        bestDirectX = directX
        bestBoundary = undefined
      }
    }

    for (let boundary = -1; boundary <= maxSlot; boundary += 0.5) {
      const rx = boundaryX(boundary)
      if (!isVerticalXClear(rx, route.fromLayer, route.toLayer)) continue
      const hCross = countHorizCrossings(rx, route.fromLayer, route.toLayer)
      const usage = railUsage.get(boundary) ?? []
      let overlap = 0
      for (const span of usage) {
        if (route.fromLayer <= span.end && route.toLayer - 1 >= span.start) overlap += 1
      }
      const detour = Math.abs(rx - route.sx) + Math.abs(rx - route.tx) - Math.abs(route.sx - route.tx)
      const topStemCross = countDetourStemCrossings(route.sx, rx, route.fromLayer)
      const botStemCross = countDetourStemCrossings(rx, route.tx, route.toLayer - 1)
      const outsideEndpoints = rx < minEnd - 1 || rx > maxEnd + 1 ? 1 : 0
      const overlapPenalty = overlap < 3 ? overlap * 45 : overlap * 500
      const score =
        hCross * 200 +
        (topStemCross + botStemCross) * 150 +
        overlapPenalty +
        outsideEndpoints * 60 +
        detour * 1.4 +
        Math.abs(rx - center) * 0.15
      if (score < bestScore) {
        bestScore = score
        bestDirectX = undefined
        bestBoundary = boundary
      }
    }

    if (bestDirectX !== undefined) {
      route.directRailX = bestDirectX
      directRailSpans.push({
        x: bestDirectX,
        start: route.fromLayer,
        end: route.toLayer - 1,
        from: route.from,
        to: route.to,
      })
    } else {
      const chosen = bestBoundary ?? maxSlot
      const usage = railUsage.get(chosen) ?? []
      usage.push({ start: route.fromLayer, end: route.toLayer - 1 })
      railUsage.set(chosen, usage)
      route.railBoundary = chosen
    }
  }

  // Interval-colour rail spans that share a gutter boundary.
  // Order longer / earlier-starting spans first so they occupy the OUTER side
  // of the gutter (nested like concentric rainbows with zero departure/entry
  // crossings between parallel bypasses).
  const maxLaneByBoundary = new Map<number, number>()
  const gutterIsRight = new Map<number, boolean>()
  for (const boundary of railUsage.keys()) {
    const sharing = longRoutes.filter(
      (r) => r.directRailX === undefined && r.railBoundary === boundary,
    )
    const rx = boundaryX(boundary)
    const avgEndpoint = mean(sharing.map((r) => (r.sx + r.tx) / 2))
    gutterIsRight.set(boundary, rx >= avgEndpoint)
    sharing.sort(
      (a, b) =>
        b.toLayer - b.fromLayer - (a.toLayer - a.fromLayer) ||
        a.fromLayer - b.fromLayer ||
        a.index - b.index,
    )
    const laneEnds: number[] = []
    let maxLane = 0
    for (const r of sharing) {
      let lane = 0
      while (lane < laneEnds.length && laneEnds[lane] >= r.fromLayer) lane += 1
      laneEnds[lane] = r.toLayer - 1
      r.railLane = lane
      maxLane = Math.max(maxLane, lane)
    }
    maxLaneByBoundary.set(boundary, maxLane)
  }

  for (const route of longRoutes) {
    if (route.directRailX !== undefined) continue
    const boundary = route.railBoundary ?? 0
    const maxLane = maxLaneByBoundary.get(boundary) ?? 0
    const spread = Math.min(CARD_GAP_X - 8, maxLane * 5)
    // lane 0 is the OUTERMOST span: push right on right-hand gutters, left on
    // left-hand gutters so shorter inner spans nest cleanly inside.
    const isRight = gutterIsRight.get(boundary) ?? true
    const t = maxLane === 0 ? 0 : (route.railLane ?? 0) / maxLane - 0.5
    route.railOffset = isRight ? -t * spread : t * spread
  }
  const railXOf = (route: Route) =>
    route.directRailX ?? boundaryX(route.railBoundary ?? 0) + (route.railOffset ?? 0)

  // Re-sort incoming ports AFTER Stage 4 rail selection using each edge's
  // actual approach X (railX for long edges, sx for 1-layer edges) so long
  // edges arriving from the opposite side of their source never cross siblings.
  for (const [node, list] of incomingByNode) {
    if (list.length <= 1) continue
    const targetCx = rectX(node) + cardWidth / 2
    list.sort((a, b) => {
      const ra = routes[a]
      const rb = routes[b]
      const ax = ra.toLayer > ra.fromLayer + 1 ? railXOf(ra) : ra.sx
      const bx = rb.toLayer > rb.fromLayer + 1 ? railXOf(rb) : rb.sx
      if (Math.abs(ax - bx) > 0.5) return ax - bx
      const aRight = ax >= targetCx ? 1 : -1
      return aRight * (rb.fromLayer - ra.fromLayer || a - b)
    })
    for (const idx of list) {
      const r = routes[idx]
      const oldTx = r.tx
      const newTx = rectX(node) + cardWidth / 2 + portOffset(node, idx, false)
      if (alignedX.has(idx)) {
        if (isVerticalXClear(newTx, r.fromLayer, r.toLayer)) {
          r.sx = newTx
          r.tx = newTx
          if (r.directRailX !== undefined) r.directRailX = newTx
        }
      } else {
        const wasGamma = r.directRailX !== undefined && Math.abs(r.directRailX - oldTx) < 0.5
        r.tx = newTx
        if (wasGamma && isVerticalXClear(newTx, r.fromLayer, r.toLayer)) {
          r.directRailX = newTx
        }
      }
    }
  }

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
    // Direction-aware track ordering:
    // - Fan-out / departing long rails: put LONGER outer branches on HIGHER
    //   tracks so inner drops don't cross outer bars.
    // - Fan-in (converging into a target): sort by distance from target center
    //   to approach X (innermost rail = Track 0 on top, outermost rail below)
    //   so nested rails never cross each other even when tx step > railOffset!
    const isFanOutSeg = (seg: TrackSegment) => {
      const r = seg.route
      if (seg !== r.sourceSeg) return false
      if (r.toLayer > r.fromLayer + 1) return true
      const outDeg = outgoingByNode.get(r.from)?.length ?? 1
      const inDeg = incomingByNode.get(r.to)?.length ?? 1
      return outDeg > inDeg
    }
    const fanInDist = (seg: TrackSegment) => {
      const r = seg.route
      const approachX = r.toLayer > r.fromLayer + 1 ? railXOf(r) : r.sx
      const targetCx = rectX(r.to) + cardWidth / 2
      return Math.abs(approachX - targetCx)
    }
    list.sort((a, b) => {
      const aOut = isFanOutSeg(a)
      const bOut = isFanOutSeg(b)
      if (aOut !== bOut) return aOut ? -1 : 1
      if (aOut) {
        const spanDiff = b.x2 - b.x1 - (a.x2 - a.x1)
        if (Math.abs(spanDiff) > 0.5) return spanDiff
      } else {
        const distDiff = fanInDist(a) - fanInDist(b)
        if (Math.abs(distDiff) > 0.5) return distDiff
      }
      return a.x1 - b.x1 || a.route.index - b.route.index
    })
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
      if (Math.abs(sx - railX) <= 0.5) {
        // Pure L-shaped vertical drop: straight down from source, one clean turn!
        points =
          Math.abs(railX - tx) <= 0.5
            ? [start, end]
            : [start, { x: railX, y: targetY }, { x: tx, y: targetY }, end]
      } else if (Math.abs(tx - railX) <= 0.5) {
        // Pure Γ-shaped vertical drop: one clean turn at top, straight down into target!
        points = [start, { x: sx, y: sourceY }, { x: railX, y: sourceY }, end]
      } else {
        points = [
          start,
          { x: sx, y: sourceY },
          { x: railX, y: sourceY },
          { x: railX, y: targetY },
          { x: tx, y: targetY },
          end,
        ]
      }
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
      isDrawnEdge(edge) &&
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
