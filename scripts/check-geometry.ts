#!/usr/bin/env node
// Automatic layout regression checks over the canonical 34-section tree.
//
//   node scripts/check-geometry.ts
//
// Verifies, for every section and every supported language:
//   - every canonical card and flow edge is placed with finite coordinates
//   - no card overlaps another card and no edge crosses an unrelated card
//   - unrelated edge segments never merge into one visual line
//   - source order is preserved inside each component/layer
//   - live menu choices follow the Steam choice.index order
//   - attached labels sit immediately to the right of their target
//   - cards keep a symmetric 16px canvas inset on both sides
//
// Exits non-zero with a bounded list of failures.
import fs from 'node:fs'
import path from 'node:path'
import { computeLayout, isDrawnEdge, measureCardHeight } from '../web/src/layout.ts'
import type { CardContent, LayoutResult, PlacedNode } from '../web/src/layout.ts'
import type { GraphNode, NeutralSection, Pt, Section } from '../web/src/types.ts'
import { showAdditionalSkipBadge } from '../web/src/types.ts'
import { parseSelectTemplate } from '../web/src/comment-template.ts'

const ROOT = process.cwd()
const LANGS = ['zh', 'en', 'ja']
const problems: Array<{ section: string; lang: string; kind: string; detail: string }> = []
const fail = (section: string, lang: string, kind: string, detail: string): number =>
  problems.push({ section, lang, kind, detail })
const readJson = <T = unknown>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')) as T

interface MenuOrder {
  parentId: string
  choices: Array<{ nodeId: string; index: number }>
}

function sectionIds(): string[] {
  const root = path.join(ROOT, 'data/sections')
  const out: string[] = []
  for (const route of fs.readdirSync(root)) {
    const dir = path.join(root, route)
    if (!fs.statSync(dir).isDirectory()) continue
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith('.json')) out.push(route + '/' + file.replace(/\.json$/, ''))
    }
  }
  return out.sort()
}

// Live menus: the canonical card array is emitted in Steam choice order. The
// verifier independently checks the rendered x positions against that order.
const menuOrders: MenuOrder[] = []
for (const file of fs.readdirSync(path.join(ROOT, 'data/menus/pages'))) {
  if (!file.endsWith('.json')) continue
  const page = readJson<{
    menus?: Array<{
      role?: string
      parentId: string
      choices?: Array<{ nodeId?: string | null; index?: number; serial?: unknown }>
    }>
  }>('data/menus/pages/' + file)
  for (const menu of page.menus ?? []) {
    if (menu.role !== 'live-choice') continue
    const choices = (menu.choices ?? [])
      .filter((choice) => choice.nodeId && typeof choice.index === 'number')
      .map((choice) => ({ nodeId: choice.nodeId as string, index: choice.index as number }))
    if (choices.length >= 2) menuOrders.push({ parentId: menu.parentId, choices })
  }
}

let menuChecks = 0
let menuPairs = 0

function verifyMenuOrder(label: string, lang: string, layout: LayoutResult): void {
  for (const menu of menuOrders) {
    if (!layout.nodes[menu.parentId]) continue
    const cards = menu.choices.map((choice) => layout.nodes[choice.nodeId])
    if (cards.some((card) => !card)) continue
    const first = cards[0]
    if (cards.some((card) => card.component !== first.component || card.layer !== first.layer)) continue
    menuChecks += 1
    const sorted = [...menu.choices].sort((a, b) => a.index - b.index)
    for (let index = 1; index < sorted.length; index += 1) {
      menuPairs += 1
      const previous = layout.nodes[sorted[index - 1].nodeId]
      const current = layout.nodes[sorted[index].nodeId]
      if (current.x <= previous.x - 0.5) {
        fail(
          label,
          lang,
          'menu-order',
          `${menu.parentId}: ${sorted[index].nodeId} (index ${sorted[index].index}) is left of ${sorted[index - 1].nodeId} (index ${sorted[index - 1].index})`,
        )
      }
    }
  }
}

function intersectSegment(a: Pt, b: Pt, card: PlacedNode): boolean {
  const left = Math.min(a.x, b.x)
  const right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y, b.y)
  const inset = 1.2
  return (
    left < card.x + card.width - inset &&
    right > card.x + inset &&
    top < card.y + card.height - inset &&
    bottom > card.y + inset
  )
}

function segmentsOf(layout: LayoutResult): Array<{
  edge: string
  from: string
  to: string
  orient: 'h' | 'v'
  fixed: number
  lo: number
  hi: number
}> {
  const out: Array<{
    edge: string
    from: string
    to: string
    orient: 'h' | 'v'
    fixed: number
    lo: number
    hi: number
  }> = []
  for (const route of layout.edges) {
    for (let index = 1; index < route.points.length; index += 1) {
      const a = route.points[index - 1]
      const b = route.points[index]
      if (Math.abs(a.y - b.y) < 0.01) {
        out.push({ edge: route.id, from: route.from, to: route.to, orient: 'h', fixed: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) })
      } else if (Math.abs(a.x - b.x) < 0.01) {
        out.push({ edge: route.id, from: route.from, to: route.to, orient: 'v', fixed: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) })
      }
    }
  }
  return out
}

function verify(
  label: string,
  lang: string,
  section: Section,
  layout: LayoutResult,
  contentOf: (node: GraphNode) => CardContent,
): void {
  const nodeIds = new Set(section.nodes.map((node) => node.id))
  const placed = Object.keys(layout.nodes)
  if (placed.length !== nodeIds.size) fail(label, lang, 'nodes', `expected ${nodeIds.size}, placed ${placed.length}`)
  for (const id of nodeIds) if (!layout.nodes[id]) fail(label, lang, 'nodes', `missing card ${id}`)

  for (const [id, card] of Object.entries(layout.nodes)) {
    const finiteKeys = ['x', 'y', 'width', 'height'] as const
    for (const key of finiteKeys) {
      if (!Number.isFinite(card[key])) fail(label, lang, 'finite', `${id}.${key} is not finite`)
    }
    if (card.x < -0.5 || card.y < -0.5) fail(label, lang, 'bounds', `${id} is outside the canvas`)
    if (card.x + card.width > layout.width + 0.5) fail(label, lang, 'bounds', `${id} exceeds canvas width`)
    if (card.y + card.height > layout.height + 0.5) fail(label, lang, 'bounds', `${id} exceeds canvas height`)
    const node = section.nodes.find((entry) => entry.id === id)
    if (!node) continue
    const expected = measureCardHeight(contentOf(node), { width: card.width })
    if (Math.abs(expected - card.height) > 0.01)
      fail(label, lang, 'height', `${id} height ${card.height} != measured ${expected}`)
  }

  const cards = Object.values(layout.nodes)
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      const a = cards[i]
      const b = cards[j]
      if (
        a.x < b.x + b.width - 0.5 &&
        a.x + a.width > b.x + 0.5 &&
        a.y < b.y + b.height - 0.5 &&
        a.y + a.height > b.y + 0.5
      )
        fail(label, lang, 'card-overlap', `${a.id} overlaps ${b.id}`)
    }
  }

  const drawn = section.edges.filter(isDrawnEdge)
  const flowEdges = drawn.filter((edge) => {
    const from = layout.nodes[edge.from]
    const to = layout.nodes[edge.to]
    return from && to && !from.label && !to.label
  })
  const routedFlow = layout.edges.filter((edge) => edge.kind === 'flow')
  if (routedFlow.length !== flowEdges.length)
    fail(label, lang, 'edges', `expected ${flowEdges.length} flow edges, routed ${routedFlow.length}`)
  const routedById = new Map(routedFlow.map((edge) => [edge.id, edge]))

  for (const edge of flowEdges) {
    const route = routedById.get(edge.id)
    if (!route) {
      fail(label, lang, 'edges', `missing route ${edge.id}`)
      continue
    }
    const from = layout.nodes[edge.from]
    const to = layout.nodes[edge.to]
    const start = route.points[0]
    const end = route.points[route.points.length - 1]
    if (!route.points.length || !start || !end) {
      fail(label, lang, 'edge-shape', `${route.id} has no points`)
      continue
    }
    for (let index = 1; index < route.points.length; index += 1) {
      const a = route.points[index - 1]
      const b = route.points[index]
      if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01)
        fail(label, lang, 'edge-shape', `${route.id} has a diagonal segment`)
      for (const card of cards) {
        if (card.id === route.from || card.id === route.to) continue
        if (intersectSegment(a, b, card))
          fail(label, lang, 'edge-through-card', `${route.id} segment ${index} crosses ${card.id}`)
      }
    }
    if (
      Math.abs(start.y - (from.y + from.height)) > 0.01 ||
      start.x < from.x + 1.5 ||
      start.x > from.x + from.width - 1.5
    )
      fail(label, lang, 'endpoint', `${route.id} does not start on ${route.from} bottom edge`)
    if (
      Math.abs(end.y - to.y) > 0.01 ||
      end.x < to.x + 1.5 ||
      end.x > to.x + to.width - 1.5
    )
      fail(label, lang, 'endpoint', `${route.id} does not end on ${route.to} top edge`)
  }

  const labels = cards.filter((card) => card.label)
  const labelEdges = layout.edges.filter((edge) => edge.kind === 'label')
  if (labels.length !== labelEdges.length)
    fail(label, lang, 'labels', `${labels.length} labels but ${labelEdges.length} connectors`)
  for (const edge of labelEdges) {
    const from = layout.nodes[edge.from]
    const to = layout.nodes[edge.to]
    if (!from || !to) continue
    if (from.component !== to.component || from.layer !== to.layer)
      fail(label, lang, 'labels', `${edge.from} is not on the target layer`)
    if (from.slot !== to.slot + 1)
      fail(label, lang, 'labels', `${edge.from} slot ${from.slot} is not target slot ${to.slot} + 1`)
    for (let index = 1; index < edge.points.length; index += 1) {
      const a = edge.points[index - 1]
      const b = edge.points[index]
      for (const card of cards) {
        if (card.id === edge.from || card.id === edge.to) continue
        if (intersectSegment(a, b, card))
          fail(label, lang, 'edge-through-card', `${edge.id} crosses ${card.id}`)
      }
    }
  }

  // Verify canonical left-to-right order is preserved among siblings that share
  // the exact same parent set on the same layer (while allowing unrelated
  // subtrees on the same layer to align cleanly under their own parents).
  const parentsByNode = new Map()
  for (const edge of drawn) {
    const list = parentsByNode.get(edge.to) ?? []
    if (!list.includes(edge.from)) list.push(edge.from)
    parentsByNode.set(edge.to, list)
  }
  const bySiblingGroup = new Map<string, PlacedNode[]>()
  for (const card of cards) {
    if (card.label) continue
    const pars = [...(parentsByNode.get(card.id) ?? [])].sort().join(',')
    if (!pars) continue
    const key = card.component + ':' + card.layer + ':' + pars
    const list = bySiblingGroup.get(key) ?? []
    list.push(card)
    bySiblingGroup.set(key, list)
  }
  for (const [key, list] of bySiblingGroup) {
    list.sort((a, b) => a.x - b.x)
    for (let index = 1; index < list.length; index += 1) {
      if (list[index].order < list[index - 1].order)
        fail(label, lang, 'order', `${key}: ${list[index - 1].id} before ${list[index].id} in x order`)
    }
  }
  verifyMenuOrder(label, lang, layout)

  // Root ranking: independent roots in one component are bottom-aligned by
  // their branch height. This prevents a second root from running as a
  // full-height parallel rail beside the main spine.
  const components = new Map<number, PlacedNode[]>()
  for (const card of cards) {
    if (card.label) continue
    const list = components.get(card.component) ?? []
    list.push(card)
    components.set(card.component, list)
  }
  for (const list of components.values()) {
    const ids = new Set(list.map((card) => card.id))
    const children = new Map<string, string[]>([...ids].map((id) => [id, [] as string[]]))
    const parents = new Map<string, string[]>([...ids].map((id) => [id, [] as string[]]))
    for (const edge of drawn) {
      if (!ids.has(edge.from) || !ids.has(edge.to)) continue
      children.get(edge.from)?.push(edge.to)
      parents.get(edge.to)?.push(edge.from)
    }
    const height = new Map<string, number>()
    const branchHeight = (id: string): number => {
      const cached = height.get(id)
      if (cached != null) return cached
      const next = children.get(id) ?? []
      const value = next.length ? 1 + Math.max(...next.map(branchHeight)) : 0
      height.set(id, value)
      return value
    }
    const maxLayer = Math.max(...list.map((card) => card.layer))
    for (const card of list) {
      if ((parents.get(card.id) ?? []).length) continue
      const expected = maxLayer - branchHeight(card.id)
      if (card.layer !== expected)
        fail(
          label,
          lang,
          'root-rank',
          `${card.id} at layer ${card.layer}, expected ${expected} (bottom-aligned branch height ${branchHeight(card.id)}, max ${maxLayer})`,
        )
    }
  }

  const segments = segmentsOf(layout)
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      const a = segments[i]
      const b = segments[j]
      if (a.edge === b.edge || a.orient !== b.orient) continue
      if (Math.abs(a.fixed - b.fixed) > 0.6) continue
      const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo)
      if (overlap <= 1) continue
      if (a.orient === 'v' && (a.from === b.from || a.to === b.to)) continue
      fail(
        label,
        lang,
        'false-merge',
        `edges ${a.edge} and ${b.edge} overlap on ${a.orient === 'v' ? 'x' : 'y'}=${a.fixed.toFixed(1)} for ${overlap.toFixed(1)}px`,
      )
    }
  }

  // Symmetric 16px canvas inset: cards and displaced rails share the same
  // margin, so the canvas can be centred without per-section padding tweaks.
  let minX = Infinity
  let maxX = -Infinity
  for (const card of cards) {
    minX = Math.min(minX, card.x)
    maxX = Math.max(maxX, card.x + card.width)
  }
  for (const route of layout.edges) {
    for (const point of route.points) {
      minX = Math.min(minX, point.x)
      maxX = Math.max(maxX, point.x)
    }
  }
  if (Number.isFinite(minX)) {
    if (Math.abs(minX - 16) > 0.5) fail(label, lang, 'margin', `left inset ${minX} != 16`)
    // The outer canvas width is rounded up to whole pixels, so the right inset
    // may be up to one pixel larger than the exact 16px composition margin.
    if (layout.width - maxX < 15.99 || layout.width - maxX > 17.01)
      fail(label, lang, 'margin', `right inset ${layout.width - maxX} is not 16px`)
  }
}

function cardContent(values: Record<string, string>): (node: GraphNode) => CardContent {
  return (node: GraphNode) => {
    const boardLabel = (node as GraphNode & { boardLabel?: string }).boardLabel
    const board = node.boardId ? boardLabel ?? '' : ''
    const meta =
      values['ui.kinds.' + node.kind] ?? node.kind
    return {
      meta: meta + (node.boardId ? ' · ' + (board || node.boardId) : ''),
      title: node.text,
      badges: [
        ...(node.routeBadges ?? []).map((badge) => {
          const effect =
            badge.effect === 'enter' ? values['ui.enter'] ?? 'enter'
              : badge.effect === 'exit' ? values['ui.exit'] ?? 'exit'
                : values['ui.untrigger'] ?? 'untrigger'
          return effect + (badge.label && badge.label !== effect ? ' · ' + badge.label : '')
        }),
        ...(showAdditionalSkipBadge(node)
          ? ['○ ' + (values['ui_includes_skipped'] ?? 'incl. skipped')]
          : []),
      ],
      asides: node.asideNotes ?? [],
      actions: [
        ...(node.comment ? [values['ui.noteShort'] ?? 'note ' + node.comment.number] : []),
        ...(node.jumps ?? []).map((jump) => '→ ' + jump.target.sectionId),
      ],
    }
  }
}

function localize(
  section: NeutralSection,
  values: Record<string, string>,
  nodeTexts: Record<string, { text: string }> = {},
  index: Record<string, { text: string }> = {},
  core: Record<string, string> = {},
): Section {
  const get = (id: string, fallback = ''): string => values[id] ?? fallback
  const routeText = (routeId: string): string =>
    (core.ui_route_enter ?? '{route}').replace(
      '{route}',
      core['route.' + routeId + '.title'] ?? core['route.' + routeId + '.label'] ?? routeId,
    )
  const subgraphLabel = new Map(
    section.subgraphs.map((subgraph) => [subgraph.boardId, get(subgraph.labelId)]),
  )
  return {
    ...section,
    title: get('section.' + section.sectionId + '.title', section.sectionId),
    nodes: section.nodes.map((node) => {
      const nodeText = get(node.textId) || nodeTexts[node.id]?.text || ''
      return {
        ...node,
        text: nodeText,
        asideNotes: node.asideNoteIds.map((id) => get(id)).filter(Boolean),
        routeBadges: node.routeBadges.map((badge) => ({
          ...badge,
          label: get('badge.' + badge.key + '.label'),
        })),
        boardLabel: node.boardId ? subgraphLabel.get(node.boardId) : undefined,
        comment: node.comment
          ? {
              ...node.comment,
              title: node.comment.titleId ? get(node.comment.titleId) : nodeText,
              summary: get(node.comment.summaryId),
              caution: get(node.comment.cautionId),
              eventNote: get(node.comment.eventNoteId),
              selectSegments: node.comment.selectId
                ? parseSelectTemplate(
                    get(node.comment.selectId),
                    node.comment.selectRefs ?? [],
                    (ref) =>
                      ref.kind === 'node' ? index[ref.nodeId]?.text ?? '' : routeText(ref.routeId),
                  )
                : [],
              optionGroups: node.comment.optionGroups.map((group) => ({
                ...group,
                choices: group.choices.map((choice) => ({
                  ...choice,
                  text: choice.choiceRef
                    ? index[choice.choiceRef.nodeId]?.text ?? ''
                    : get(choice.textId ?? ''),
                  ref: choice.choiceRef,
                })),
                eventNote: get(group.eventNoteId),
              })),
            }
          : undefined,
      }
    }),
    subgraphs: section.subgraphs.map((subgraph) => ({ ...subgraph, label: get(subgraph.labelId) })),
  }
}

const ids = sectionIds()
const choiceTargets = new Map<string, string>()
for (const sectionId of ids) {
  const neutral = readJson<NeutralSection>('data/sections/' + sectionId + '.json')
  for (const node of neutral.nodes) if (node.choiceRef) choiceTargets.set(node.id, node.choiceRef.nodeId)
}
// Linked branch cards keep no local text key. Their canonical label is the
// referenced choice's active-locale node-index entry, the same lookup the app
// renders.
const nodeIndices = new Map(
  LANGS.map((lang) => [
    lang,
    readJson<Record<string, { sectionId: string; text: string }>>(
      'data/locales/' + lang + '/node-index.json',
    ),
  ]),
)
const nodeTexts = new Map(
  LANGS.map((lang) => {
    const index = nodeIndices.get(lang)!
    return [
      lang,
      Object.fromEntries([...choiceTargets].map(([id, target]) => [id, index[target]])),
    ]
  }),
)
const messages = new Map(
  LANGS.map((lang) => [
    lang,
    readJson<Record<string, string>>(
      'web/messages/' + (lang === 'zh' ? 'zh-CN' : lang) + '.json',
    ),
  ]),
)
const timings: number[] = []
for (const sectionId of ids) {
  const neutral = readJson<NeutralSection>('data/sections/' + sectionId + '.json')
  for (const lang of LANGS) {
    const values = readJson<{ values: Record<string, string> }>(
      'data/locales/' + lang + '/sections/' + sectionId + '.json',
    ).values
    const core = readJson<{ values: Record<string, string> }>(
      'data/locales/' + lang + '/core.json',
    ).values
    const section = localize(
      neutral,
      { ...core, ...values },
      nodeTexts.get(lang) ?? {},
      nodeIndices.get(lang) ?? {},
      core,
    )
    const contentOf = cardContent({
      ...core,
      ...values,
      ...messages.get(lang),
    })
    const label = sectionId + ' [' + lang + ']'
    const started = performance.now()
    let layout
    try {
      layout = computeLayout(section, { contentOf })
    } catch (error) {
      fail(sectionId, lang, 'crash', String(error))
      continue
    }
    timings.push(performance.now() - started)
    verify(label, lang, section, layout, contentOf)
  }
}

const times = timings.sort((a, b) => a - b)
const pct = (q: number): number => times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0
const summary = {
  sections: ids.length,
  languages: LANGS,
  runs: timings.length,
  problems: problems.length,
  byKind: problems.reduce<Record<string, number>>((map, problem) => {
    map[problem.kind] = (map[problem.kind] ?? 0) + 1
    return map
  }, {}),
  menuChecks,
  menuPairs,
  firstProblems: problems.slice(0, 40),
  timing: {
    min: Number((times[0] ?? 0).toFixed(3)),
    median: Number(pct(0.5).toFixed(3)),
    p95: Number(pct(0.95).toFixed(3)),
    max: Number((times.at(-1) ?? 0).toFixed(3)),
  },
}
console.log(JSON.stringify(summary, null, 2))
if (problems.length) process.exitCode = 1
