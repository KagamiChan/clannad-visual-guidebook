import type { ProgressRequirement } from './progress.ts'

export type ConditionBasis = 'counter' | 'aggregate' | 'routeState' | 'sourceGuard' | 'retired'
export type TargetKind = 'good' | 'true' | 'bad' | 'ending' | 'orb' | 'event'
export type PlannerTarget = { id: string; kind: TargetKind; flag?: number; eventKey?: string }

export type PersistentGate =
  | { kind: 'progress'; requirement: ProgressRequirement; matches: boolean }
  | { kind: 'clear'; flag: number; matches: boolean }

export type HistoryGate = {
  kind: 'history'
  key: string
  accepts: (string | null)[]
  school?: boolean
}

export type Gate = PersistentGate | HistoryGate
export type PlannerEdge = {
  to: string
  gates?: Gate[]
  basis?: ConditionBasis
  modeled?: true
  unresolved?: boolean
}
export type PlannerNode = {
  id: string
  section: number
  edges: PlannerEdge[]
  menu?: true
  routeEffects?: string
  pick?: [menu: string, value: string]
  seen?: true
  date?: true
  hidden?: true
  gates?: Gate[]
  award?: { flag: number; orbs: number }
}
export type PlannerData = {
  sections: string[]
  roots: { school: string; after: string }
  nodes: PlannerNode[]
  targets: PlannerTarget[]
  questions: Record<string, string[]>
  clears: Record<number, string>
}

export type PathOverlay = {
  nodes: ReadonlySet<string>
  edges: ReadonlySet<string>
  critical: ReadonlySet<string>
  traps: ReadonlySet<string>
  trapEdges: ReadonlySet<string>
}
