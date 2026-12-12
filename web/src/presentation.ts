import { buildOptionAttribution, hasRemainingCommentBody } from './option-events.ts'
import { computeLayout } from './layout.ts'
import type { Section } from './types'

export function displayKinds(data: Section) {
  const kindById = new Map(data.nodes.map((node) => [node.id, node.kind]))
  const incoming = new Map<string, string[]>()
  for (const edge of data.edges) {
    const list = incoming.get(edge.to)
    if (list) list.push(edge.from)
    else incoming.set(edge.to, [edge.from])
  }
  const result = new Map(data.nodes.map(node => [node.id, node.optionStyle ?? node.kind]))
  for (const [nodeId, parents] of incoming) {
    if (result.get(nodeId) !== 'orb' && parents.every((p) => kindById.get(p) === 'condition')) {
      result.set(nodeId, 'condition_branch')
    }
  }
  return result
}

// Preserve the canonical array for Steam option order. Reading and numbering
// share the chart's visual order, independently of legacy comment numbers.
export function presentChapter(section: Section) {
  const { nodes: positions } = computeLayout(section)
  const reading = section.nodes.filter(n => positions[n.id]).sort((a, b) => {
    const x = positions[a.id], y = positions[b.id]
    return x.y - y.y || x.x - y.x
  })
  const attribution = buildOptionAttribution(section)
  const notes = reading.filter(n => hasRemainingCommentBody(n, attribution.pathGroupsByParent.get(n.id) ?? []))
  const numbers = new Map(notes.map((n, i) => [n.id, String(i + 1)]))
  const nodes = section.nodes.map(node => {
    const number = numbers.get(node.id) ?? ''
    return node.comment ? { ...node, comment: { ...node.comment, number } } : node
  })
  const byId = new Map(nodes.map(n => [n.id, n]))
  return { section: { ...section, nodes }, attribution, reading: reading.map(n => byId.get(n.id)!) }
}
