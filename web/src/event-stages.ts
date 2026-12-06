import type { Section } from './types'

export type EventStage = {
  index: number
  slug: string
  badgeId: string
  title: string
  returnSectionId: string
  nodeIds: Set<string>
}

export function computeEventStages(section: Section): EventStage[] {
  if (section.route !== 'events') return []
  const badges = section.nodes.filter((node) => node.kind === 'title_badge')
  if (badges.length <= 1) return []
  const outMap = new Map<string, string[]>()
  for (const edge of section.edges) {
    const list = outMap.get(edge.from)
    if (list) list.push(edge.to)
    else outMap.set(edge.from, [edge.to])
  }
  return badges.map((badge, index) => {
    const nodeIds = new Set<string>([badge.id])
    const queue = [badge.id]
    while (queue.length > 0) {
      const cur = queue.shift()!
      for (const next of outMap.get(cur) ?? []) {
        if (!nodeIds.has(next)) {
          nodeIds.add(next)
          queue.push(next)
        }
      }
    }
    const returnSectionId = badge.jumps[0]?.target.sectionId ?? ''
    return {
      index,
      slug: String(index + 1),
      badgeId: badge.id,
      title: badge.text,
      returnSectionId,
      nodeIds,
    }
  })
}

export function filterStageSection(section: Section, stage: EventStage): Section {
  const nodes = section.nodes
    .filter((node) => stage.nodeIds.has(node.id))
    .map((node) => {
      if (stage.returnSectionId && node.jumps.length > 1) {
        const matching = node.jumps.filter((j) => j.target.sectionId === stage.returnSectionId)
        if (matching.length > 0) return { ...node, jumps: matching }
      }
      return node
    })
  const edges = section.edges.filter(
    (edge) => stage.nodeIds.has(edge.from) && stage.nodeIds.has(edge.to),
  )
  return { ...section, nodes, edges }
}

export function findStageForNode(stages: EventStage[], nodeId: string): EventStage | undefined {
  if (!nodeId) return undefined
  return stages.find((stage) => stage.nodeIds.has(nodeId))
}
