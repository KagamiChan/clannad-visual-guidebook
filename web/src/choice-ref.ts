export interface ChoiceRefNode {
  choiceRef?: { sectionId: string; nodeId: string } | null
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
  if (!node.choiceRef) return undefined
  return index.get(node.choiceRef.nodeId)?.text
}
