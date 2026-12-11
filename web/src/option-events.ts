import { manifest } from './manifest'
import type { GraphNode, Section } from './types'

export type CommentOptionGroup = NonNullable<GraphNode['comment']>['optionGroups'][number]

const EVENT_MARKS = manifest.assets?.eventMarks ?? []

export type OptionAttribution = {
  eventMarksByNode: Map<string, string[]>
  /** Groups whose special-event marks/note belong to the target child card. */
  attributedGroupsByNode: Map<string, CommentOptionGroup[]>
  /**
   * Every option group stays visible as clickable path chips on the card that
   * owns the comment. For attributed groups the event marks are stripped here
   * so the same events are not shown on both parent and child.
   */
  pathGroupsByParent: Map<string, CommentOptionGroup[]>
}

/**
 * Attributes each comment optionGroup's active special-event marks and
 * eventNote to a child `option` node only when the group is a single step
 * naming exactly one direct child. A group with several choices is an ordered
 * path through several cards, so its events stay on its parent instead of
 * implying that the first child is sufficient. The path chips themselves
 * always remain on their owning card, so every target keeps a direct entry.
 */
export function hasRemainingCommentBody(
  node: GraphNode,
  pathGroups: CommentOptionGroup[],
): boolean {
  const c = node.comment
  if (!c) return false
  if (c.summary || c.caution || c.rules?.length || c.selectSegments.length > 0) return true
  if (pathGroups.length > 0) return true
  if (!c.optionGroups.length && (c.events.some(Boolean) || c.eventNote)) return true
  return false
}

export function buildOptionAttribution(data: Section): OptionAttribution {
  const marksMap = new Map<string, Set<string>>()
  const attributedGroupsByNode = new Map<string, CommentOptionGroup[]>()
  const pathGroupsByParent = new Map<string, CommentOptionGroup[]>()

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
        addGroup(pathGroupsByParent, node.id, group)
        for (const mark of marks) addMark(node.id, mark)
        continue
      }

      const matchedChildren = new Set<GraphNode>()
      for (const ch of group.choices) {
        // A linked chip names its canonical card directly. Trust that target
        // instead of re-matching by text, so two options with identical wording
        // can never swap their event attribution.
        if (ch.ref) {
          if (ch.ref.sectionId !== data.sectionId) continue
          const child = children.find((candidate) => candidate.id === ch.ref!.nodeId)
          if (child) matchedChildren.add(child)
          continue
        }
        const chText = ch.text.trim()
        if (!chText) continue
        for (const child of children) {
          if (child.text.trim() === chText) matchedChildren.add(child)
        }
      }

      if (matchedChildren.size === 1) {
        attributedAnyGroup = true
        const [child] = matchedChildren
        addGroup(attributedGroupsByNode, child.id, group)
        addGroup(pathGroupsByParent, node.id, {
          ...group,
          events: group.events.map(() => false),
          eventNote: '',
        })
        for (const mark of marks) addMark(child.id, mark)
      } else {
        addGroup(pathGroupsByParent, node.id, group)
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
    attributedGroupsByNode,
    pathGroupsByParent,
  }
}
