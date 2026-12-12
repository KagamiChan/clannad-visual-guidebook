// Guide nodes whose completion is established by the installed Steam scripts.
//
// _CL_sys01.inc:302 defines G[0] as the light count. seen6429.ss:414 and
// seen6729.ss:322 decrement it when an orb is spent, so the guide control is a
// current count rather than a lifetime total. seen6800.ss:10667 tests light < 11
// for the P64 branch and seen6801.ss:5055 tests light == 13 for P67.
import manifest from '../../data/manifest.json' with { type: 'json' }
import { countOrbs } from './save.ts'

const nodePrefixes = new Set(manifest.routes.flatMap((route) =>
  route.sections.map(({ sectionId }) => sectionId.replace('public/apr-', 'apr').replaceAll('-', '_')),
))

export function visitedCount(progress: readonly string[], nodeIndex: ReadonlyMap<string, unknown>): number {
  let count = 0
  for (const key of new Set(progress)) {
    if (nodeIndex.size) {
      if (nodeIndex.has(key)) count++
    } else {
      const match = /^(.+)_([0-9]{4})$/.exec(key)
      if (match && nodePrefixes.has(match[1])) count++
    }
  }
  return count
}

export type ProgressRequirement =
  | { kind: 'orbs'; minimum: number }
  | { kind: 'orbs'; maximum: number }
  | { kind: 'orbs'; exact: number }
  | { kind: 'event'; key: string }

export function requirementMet(
  requirement: ProgressRequirement | undefined,
  progress: readonly string[],
): boolean {
  if (!requirement) return false
  if (requirement.kind === 'event') return progress.includes(requirement.key)
  const orbs = countOrbs(progress)
  return 'exact' in requirement ? orbs === requirement.exact : 'maximum' in requirement ? orbs <= requirement.maximum : orbs >= requirement.minimum
}

export function metNodeIds(
  nodes: readonly { id: string; progressRequirement?: ProgressRequirement }[],
  progress: readonly string[],
): string[] {
  return nodes
    .filter((node) => requirementMet(node.progressRequirement, progress))
    .map((node) => node.id)
}
