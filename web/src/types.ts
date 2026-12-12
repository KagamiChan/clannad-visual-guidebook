import type { ProgressRequirement } from './progress'

export type Pt = { x: number; y: number }
export type GuideJump = {
  kind: 'transition' | 'retry' | 'menuReturn'
  line?: number
  clickLine?: number
  internal?: boolean
}
export type NodeRef = { kind: 'node'; sectionId: string; nodeId: string }
export type ChoiceRef = { sectionId: string; nodeId: string }
export type CommentSelectRef =
  | { kind: 'node'; sectionId: string; nodeId: string; color: 'red' | 'blue' }
  | { kind: 'route'; routeId: string; effect: 'enter'; color: 'red' | 'blue' }
export type CommentSelectSegment =
  | { kind: 'text'; text: string }
  | { kind: 'emphasis'; color: 'red' | 'blue'; text: string }
  | {
      kind: 'ref'
      color: 'red' | 'blue'
      text: string
      ref: { kind: 'node'; sectionId: string; nodeId: string } | { kind: 'route'; routeId: string }
    }
export type CommentRule = {
  kind: 'require' | 'exclude' | 'case' | 'checklist' | 'outcome'
  date?: string
  textId: string
}
export type RouteEffect = 'enter' | 'exit' | 'untrigger'

export type GraphNode = {
  optionStyle?: 'event' | 'orb'
  visibility?: 'visible' | 'hidden'
  id: string
  kind: string
  text: string
  progressRequirement?: ProgressRequirement
  dateRole?: string
  boardId?: string
  asideNotes?: string[]
  routeBadges: { side: string; key: string; label: string; effect: RouteEffect }[]
  jumps: (GuideJump & { target: { sectionId: string; nodeId: string } })[]
  conditionRef?: { sectionId: string; nodeId: string }
  choiceRef?: ChoiceRef
  includesSkipped?: boolean
  terminal?: boolean
  comment?: {
    number: string
    title: string
    summary: string
    caution: string
    cautionSegments?: CommentSelectSegment[]
    selectSegments: CommentSelectSegment[]
    rules?: (Omit<CommentRule, 'textId'> & { segments: CommentSelectSegment[] })[]
    events: boolean[]
    eventNote: string
    sharedFrom?: string
    optionGroups: {
      choices: { text: string; style: string; ref?: ChoiceRef }[]
      events: boolean[]
      eventNote: string
    }[]
  }
}
export function showAdditionalSkipBadge(node: GraphNode): boolean {
  return !!node.includesSkipped &&
    !node.routeBadges.some((badge) => badge.effect === 'untrigger' && badge.key === 'not-triggered')
}

export type Edge = {
  id: string
  from: string
  to: string
  source: string
}
export type Section = {
  sectionId: string
  route: string
  title: string
  subtitle: string
  nodes: GraphNode[]
  edges: Edge[]
  subgraphs: { boardId: string; label?: string; members: string[] }[]
}

// Stored graph nodes refer to text in the matching section locale.
export type NeutralComment = {
  number: string
  titleId?: string
  summaryId: string
  cautionId: string
  eventNoteId: string
  selectId?: string
  rules?: CommentRule[]
  selectRefs?: CommentSelectRef[]
  events: boolean[]
  optionGroups: {
    choices: { style: '+' | '-'; choiceRef?: ChoiceRef; textId?: string }[]
    events: boolean[]
    eventNoteId: string
  }[]
  sharedFrom?: string
}
export type NeutralNode = Omit<GraphNode, 'text' | 'asideNotes' | 'routeBadges' | 'comment'> & {
  textId: string
  conditionBasis?: 'counter' | 'aggregate' | 'routeState' | 'sourceGuard' | 'retired'
  scriptPoints?: {
    scene: string
    line: number
    branch?: boolean
    predicate?: { scene: string; line: number; taken: boolean }
    scope?: { scene: string; line: number; taken: boolean }
  }[]
  routeBadges: { side: string; effect: RouteEffect; key: string }[]
  asideNoteIds: string[]
  comment?: NeutralComment
}
export type NeutralSection = Omit<Section, 'title' | 'nodes' | 'subgraphs'> & {
  clearAwards?: { cardId: string; flag: number; scene: string; line: number }[]
  lightOutcomes?: { cardId: string }[]
  schemaVersion: number
  nodes: NeutralNode[]
  subgraphs: { boardId: string; members: string[]; labelId: string }[]
}

export type Manifest = {
  schemaVersion?: number
  build?: {
    appId: string
    buildId: string
    sourceLocale: string
    japaneseSource?: string
    englishSource?: string
    note?: string
    coverage?: Record<string, unknown>
  }
  routes: {
    id: string
    label?: string
    labelId?: string
    sections: { sectionId: string; title?: string }[]
  }[]
  assets?: {
    root: string
    eventIconPattern?: string
    routeIconPattern?: string
    eventMarks?: string[]
    routeIcons?: Record<string, string>
    creditLogos?: { key: string; file: string; match: string }[]
    files?: { path: string; sha256: string }[]
  }
  counts?: Record<string, number>
}
