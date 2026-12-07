export interface ChoiceRefNode {
  choiceRef?: { sectionId: string; nodeId: string } | null
}

export interface NodeRef {
  sectionId: string
  nodeId: string
}

/**
 * Resolve a node reference to the active-locale node-index label. Option path
 * chips (and direct choice tokens) read the canonical card's wording instead of
 * keeping a second copy that can drift.
 */
export function resolveNodeLabel(
  index: ReadonlyMap<string, { text: string }> | undefined,
  ref: NodeRef | null | undefined,
): string | undefined {
  return ref ? index?.get(ref.nodeId)?.text : undefined
}

/**
 * A linked branch keeps no local text key. Resolve the referenced choice's
 * active-locale node-index entry, never the branch's own index copy, so editing
 * the canonical label cannot leave the linked card stale.
 */
export function resolveChoiceRefText(
  index: ReadonlyMap<string, { text: string }>,
  node: ChoiceRefNode,
): string | undefined {
  return resolveNodeLabel(index, node.choiceRef)
}
