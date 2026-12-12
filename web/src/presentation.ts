import { computeLayout, contractHiddenNodes, isDrawnEdge } from './layout.ts'
import type { Edge, Section } from './types'

export function conditionBranches(data: Section) {
  const kindById = new Map(data.nodes.map((node) => [node.id, node.kind]))
  const incoming = new Map<string, string[]>()
  for (const edge of data.edges) {
    const list = incoming.get(edge.to)
    if (list) list.push(edge.from)
    else incoming.set(edge.to, [edge.from])
  }
  const result = new Set<string>()
  for (const [nodeId, parents] of incoming) {
    if (parents.length > 0 && parents.every((p) => kindById.get(p) === 'condition')) {
      result.add(nodeId)
    }
  }
  return result
}

// Preserve the canonical array for Steam option order. Reading and numbering
// share the chart's visual order, independently of legacy comment numbers.
export function presentChapter(section: Section, liveMenus: ReadonlySet<string>) {
  const { nodes: positions } = computeLayout(section)
  const reading = section.nodes.filter(n => positions[n.id]).sort((a, b) => {
    const x = positions[a.id], y = positions[b.id]
    return x.y - y.y || x.x - y.x
  })
  const numbers = new Map(reading.filter(n => n.comment).map((n, i) => [n.id, String(i + 1)]))
  const outgoing = new Map<string, Edge[]>()
  for (const edge of contractHiddenNodes(section).edges.filter(isDrawnEdge)) {
    const list = outgoing.get(edge.from) ?? []
    list.push(edge)
    outgoing.set(edge.from, list)
  }
  const nodes = section.nodes.map(node => {
    const links = outgoing.get(node.id) ?? []
    const number = numbers.get(node.id)
    const comment = node.comment && number ? { ...node.comment, number } : node.comment
    if (links.length < 2 || node.kind === 'condition' || liveMenus.has(node.id)) return { ...node, comment }
    // A restored edge, or a jump past the first destination, skips a step.
    // Equally ranked alternatives are distinct paths, without a claimed skip.
    const first = Math.min(...links.map(e => positions[e.to].layer))
    const nextPaths = links.map(({ id, to, source }) => ({
      id, to, bypass: source === 'restored' || positions[to].layer > first,
    })).sort((a, b) => Number(a.bypass) - Number(b.bypass) || positions[a.to].layer - positions[b.to].layer)
    return { ...node, comment, nextPaths }
  })
  const byId = new Map(nodes.map(n => [n.id, n]))
  return { section: { ...section, nodes }, reading: reading.map(n => byId.get(n.id)!) }
}
