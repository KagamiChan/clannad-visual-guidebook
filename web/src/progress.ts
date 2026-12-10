// Guide nodes whose completion is established by the installed Steam scripts.
//
// _CL_sys01.inc:302 defines G[0] as the light count. seen6429.ss:414 and
// seen6729.ss:322 decrement it when an orb is spent, so the guide control is a
// current count rather than a lifetime total. seen6800.ss:10667 tests light < 11
// for the P64 branch and seen6801.ss:5055 tests light == 13 for P67.
import { countOrbs, ORB_PROGRESS_PREFIX } from './save'

export function visitedCount(progress: readonly string[], eventMarks: readonly string[]): number {
  return progress.filter((key) => !eventMarks.includes(key) && !key.startsWith(ORB_PROGRESS_PREFIX)).length
}

export type ProgressRequirement =
  | { kind: 'orbs'; minimum: number }
  | { kind: 'orbs'; exact: number }
  | { kind: 'event'; key: string }

export function requirementMet(
  requirement: ProgressRequirement | undefined,
  progress: readonly string[],
): boolean {
  if (!requirement) return false
  if (requirement.kind === 'event') return progress.includes(requirement.key)
  const orbs = countOrbs(progress)
  return 'exact' in requirement ? orbs === requirement.exact : orbs >= requirement.minimum
}

export function metNodeIds(
  nodes: readonly { id: string; progressRequirement?: ProgressRequirement }[],
  progress: readonly string[],
): string[] {
  return nodes
    .filter((node) => requirementMet(node.progressRequirement, progress))
    .map((node) => node.id)
}
