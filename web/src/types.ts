export type Pt = { x: number; y: number }
export type PageJump = {
  kind: string
  toPage?: number
  toAnchor?: string
  line?: number
  clickLine?: number
  title?: string
  disabled?: boolean
  disabledBy?: string
  disabledReason?: string
}
export type GraphNode = {
  id: string
  kind: string
  text: string
  page: number
  dateRole?: string
  boardId?: string
  attachedTo?: string
  asideNotes?: string[]
  anchors: string[]
  routeBadges: { side: string; label: string; effect: string }[]
  jumps: (PageJump & { target: { sectionId: string; nodeId: string; page: number } })[]
  terminal?: boolean
  originalText?: string
  originalTooltip?: string
  override?: {
    id: string
    text: string
    kind: string
    source: string
    evidence: string
    edition?: string
    sources?: string[]
    boundary?: string
    reason: string
    originalText: string
    originalKind: string
    originalTooltip?: string
  }
  comment?: {
    number: string
    title: string
    summary: string
    caution: string
    selectTokens: { text: string; color?: string }[]
    events: boolean[]
    eventNote: string
    sharedFrom?: string
    optionGroups: {
      choices: { text: string; style: string }[]
      events: boolean[]
      eventNote: string
    }[]
  }
}
export type Edge = {
  id: string
  from: string
  to: string
  source: string
  adjudicated?: boolean
  correction?: string
  legacySegments?: Pt[]
}
export type Section = {
  sectionId: string
  route: string
  title: string
  subtitle: string
  sourcePages: number[]
  nodes: GraphNode[]
  edges: Edge[]
  subgraphs: { boardId: string; label?: string; anchor?: string; members: string[] }[]
}
export type Manifest = {
  routes: {
    id: string
    label: string
    sections: { sectionId: string; title: string; sourcePages: number[] }[]
  }[]
  anchorIndex: Record<string, { nodeId: string; sectionId: string; page: number }>
  pageIndex: Record<number, string>
  pageEntry: Record<number, string | null>
  legacyDays: Record<string, { label: string; candidates: string[] }>
  searchIndex: { sectionId: string; nodeId: string; text: string; keywords: string }[]
  legendHeader?: {
    route: string
    routeC: string
    routeE: string
    dateC: string
    dateE: string
  }
}
export type LegacyNode = Omit<GraphNode, 'page' | 'jumps'> & {
  page?: number
  jumps: PageJump[]
  legacyRect: { x: number; y: number; width: number; height: number }
}
export type LegacyPage = {
  page: number
  header: { dateC: string }
  nodes: LegacyNode[]
  metadataNodes: LegacyNode[]
  headerAnchors: string[]
  edges: Edge[]
  boundaries: { direction: string; point: Pt; connections: { nodeId: string; path: Pt[] }[] }[]
  continuations: {
    connections: { nodeId: string; path: Pt[] }[]
    direction: string
    point: Pt
    targetPage: number
    targetNodeIds?: string[]
    connectedNodeIds: string[]
  }[]
  boards: { y1: number; y2: number; boardId: string }[]
  corrections: {
    from: string
    to: string
    added?: boolean
    correctedFrom: string | null
    source?: string
  }[]
  nodeOverrides?: {
    page: number
    id: string
    text: string
    kind: string
    source: string
    evidence: string
    edition?: string
    sources?: string[]
    boundary?: string
    reason: string
    originalText: string
    originalKind: string
    originalTooltip?: string
    originalJumps: PageJump[]
  }[]
}

