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

/**
 * Menu rows normally read the canonical node label. A graph choice may keep a
 * `textId` only when the official Steam serial wording differs from that node
 * label in this locale; the key then exists only in the affected locale chunk
 * and wins over the node-index fallback. Non-graph choices (the shared Fuko
 * label and the route variants) always read their own key.
 */
export function resolveChoiceLabel(
  values: Readonly<Record<string, string>>,
  index: ReadonlyMap<string, { text: string }> | undefined,
  choice: { nodeId?: string | null; textId?: string | null },
): string | undefined {
  if (choice.textId && values[choice.textId] !== undefined) return values[choice.textId]
  if (choice.nodeId) return index?.get(choice.nodeId)?.text
  return choice.textId ? values[choice.textId] : undefined
}

/**
 * Comment titles are omitted when they repeat the owning card label in every
 * locale. The loader therefore falls back to the already-localized node text.
 */
export function resolveCommentTitle(
  values: Readonly<Record<string, string>>,
  comment: { titleId?: string | null },
  nodeText: string,
): string {
  return comment.titleId ? (values[comment.titleId] ?? '') : nodeText
}
