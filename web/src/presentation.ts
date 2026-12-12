import type { Section } from './types'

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
