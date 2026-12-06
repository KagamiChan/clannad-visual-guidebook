// Guide nodes whose completion is established by the installed Steam scripts.
//
// _CL_sys01.inc:302 defines G[0] as the light count. seen6429.ss:414 and
// seen6729.ss:322 decrement it when an orb is spent, so the guide control is a
// current count rather than a lifetime total. seen6800.ss:10667 tests light < 11
// for the P64 branch and seen6801.ss:5055 tests light == 13 for P67.
import { countOrbs } from './save'

export type ProgressRequirement =
  | { kind: 'orbs'; minimum: number }
  | { kind: 'orbs'; exact: number }
  | { kind: 'event'; key: string }

// Only these exact nodes have a verified completion condition. Edges and
// choices are never changed by progress.
const REQUIREMENTS: Record<string, ProgressRequirement> = {
  'after-story/62:p64_box_3_0': { kind: 'orbs', minimum: 11 },
  'after-story/62:p67_box_1_0': { kind: 'orbs', exact: 13 },
  'events/30:p30_box_0_0': { kind: 'event', key: '64HIT' },
  'events/48:p50_box_22_0': { kind: 'event', key: 'Master' },
}

export function requirementMet(
  sectionId: string,
  nodeId: string,
  progress: readonly string[],
): boolean {
  const requirement = REQUIREMENTS[sectionId + ':' + nodeId]
  if (!requirement) return false
  if (requirement.kind === 'event') return progress.includes(requirement.key)
  const orbs = countOrbs(progress)
  return 'exact' in requirement ? orbs === requirement.exact : orbs >= requirement.minimum
}

export function metNodeIds(
  sectionId: string,
  nodes: readonly { id: string }[],
  progress: readonly string[],
): string[] {
  return nodes
    .filter((node) => requirementMet(sectionId, node.id, progress))
    .map((node) => node.id)
}
