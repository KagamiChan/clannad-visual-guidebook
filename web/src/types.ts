export type Pt = { x: number; y: number }
export type PageJump = {
  kind: string
  toPage?: number
  toAnchor?: string
  line?: number
  clickLine?: number
  internal?: boolean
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
  routeBadges: { side: string; key: string; label: string; effect: string }[]
  jumps: (PageJump & { target: { sectionId: string; nodeId: string; page: number } })[]
  terminal?: boolean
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

// Stored graph nodes refer to text in the matching section locale.
export type NeutralComment = {
  number: string
  titleId: string
  summaryId: string
  cautionId: string
  eventNoteId: string
  selectTokens: { color?: string; textId: string }[]
  events: boolean[]
  optionGroups: {
    choices: { style: string; textId: string }[]
    events: boolean[]
    eventNoteId: string
  }[]
  sharedFrom?: string
}
export type NeutralNode = Omit<GraphNode, 'text' | 'asideNotes' | 'routeBadges' | 'comment'> & {
  textId: string
  routeBadges: { side: string; effect: string; labelId: string; key: string }[]
  asideNoteIds: string[]
  comment?: NeutralComment
}
export type NeutralSection = Omit<Section, 'title' | 'nodes' | 'subgraphs'> & {
  schemaVersion: number
  titleId: string
  nodes: NeutralNode[]
  subgraphs: { boardId: string; anchor?: string; members: string[]; labelId: string }[]
}

export type LegacyRedirectTarget = { sectionId: string; nodeId?: string; page?: number }
export type LegacyRedirects = {
  sections: Record<string, LegacyRedirectTarget>
  nodes: Record<string, LegacyRedirectTarget>
  progress: Record<string, string>
  anchors: Record<string, LegacyRedirectTarget>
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
    sections: { sectionId: string; title?: string; titleId?: string; sourcePages: number[] }[]
  }[]
  anchorIndex: Record<string, { nodeId: string; sectionId: string; page: number }>
  pageIndex: Record<number, string>
  pageEntry: Record<number, string | null>
  legacyDays: Record<string, { label?: string; labelId?: string; candidates: string[] }>
  legacyRedirects: LegacyRedirects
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
