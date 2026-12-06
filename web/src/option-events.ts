import { manifest } from './manifest'
import type { GraphNode, Section } from './types'

export type CommentOptionGroup = NonNullable<GraphNode['comment']>['optionGroups'][number]

const EVENT_MARKS = manifest.assets?.eventMarks ?? []

export type OptionAttribution = {
  eventMarksByNode: Map<string, string[]>
  optionGroupsByNode: Map<string, CommentOptionGroup[]>
  unmatchedGroupsByParent: Map<string, CommentOptionGroup[]>
}

/**
 * Attributes each comment optionGroup (its active special-event marks and
 * eventNote) to a child `option` node only when the group is a single step
 * naming exactly one direct child. A group with several choices is an ordered
 * path through several cards, so it stays on its parent and keeps its complete
 * sequence visible instead of implying that the first child is sufficient.
 * Unmatched and ambiguous groups also remain on their parent as fallback.
 */
export function hasRemainingCommentBody(
  node: GraphNode,
  unmatchedGroups: CommentOptionGroup[],
): boolean {
  const c = node.comment
  if (!c) return false
  if (c.summary || c.caution || c.selectTokens.length > 0) return true
  if (unmatchedGroups.length > 0) return true
  if (!c.optionGroups.length && (c.events.some(Boolean) || c.eventNote)) return true
  return false
}

export function buildOptionAttribution(data: Section): OptionAttribution {
  const marksMap = new Map<string, Set<string>>()
  const optionGroupsByNode = new Map<string, CommentOptionGroup[]>()
  const unmatchedGroupsByParent = new Map<string, CommentOptionGroup[]>()

  const addMark = (nodeId: string, mark: string) => {
    let set = marksMap.get(nodeId)
    if (!set) {
      set = new Set()
      marksMap.set(nodeId, set)
    }
    set.add(mark)
  }
  const addGroup = (targetMap: Map<string, CommentOptionGroup[]>, nodeId: string, group: CommentOptionGroup) => {
    const list = targetMap.get(nodeId)
    if (list) list.push(group)
    else targetMap.set(nodeId, [group])
  }

  const nodeById = new Map(data.nodes.map((node) => [node.id, node]))
  const outgoing = new Map<string, GraphNode[]>()
  for (const edge of data.edges) {
    const target = nodeById.get(edge.to)
    if (!target) continue
    const list = outgoing.get(edge.from)
    if (list) list.push(target)
    else outgoing.set(edge.from, [target])
  }

  for (const node of data.nodes) {
    const c = node.comment
    if (!c) continue
    const children = outgoing.get(node.id) ?? []
    const groups = c.optionGroups ?? []
    let attributedAnyGroup = false

    for (const group of groups) {
      const marks = EVENT_MARKS.filter((_, i) => Boolean(group.events?.[i]))
      if (group.choices.length > 1) {
        addGroup(unmatchedGroupsByParent, node.id, group)
        for (const mark of marks) addMark(node.id, mark)
        continue
      }

      const matchedChildren = new Set<GraphNode>()
      for (const ch of group.choices) {
        const chText = ch.text.trim()
        if (!chText) continue
        for (const child of children) {
          if (child.text.trim() === chText) matchedChildren.add(child)
        }
      }

      if (matchedChildren.size === 1) {
        attributedAnyGroup = true
        const [child] = matchedChildren
        addGroup(optionGroupsByNode, child.id, group)
        for (const mark of marks) addMark(child.id, mark)
      } else {
        addGroup(unmatchedGroupsByParent, node.id, group)
        for (const mark of marks) addMark(node.id, mark)
      }
    }

    if (!attributedAnyGroup && !groups.length && c.events?.some(Boolean)) {
      for (let i = 0; i < EVENT_MARKS.length; i++) {
        if (c.events[i]) addMark(node.id, EVENT_MARKS[i])
      }
    }
  }

  return {
    eventMarksByNode: new Map([...marksMap.entries()].map(([id, set]) => [id, [...set]])),
    optionGroupsByNode,
    unmatchedGroupsByParent,
  }
}
