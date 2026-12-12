import type { Lang } from './language'

export type ChapterPart = { text: string; href?: string; nodeId?: string; badgeKey?: string }
export type ChapterItem = { parts: ChapterPart[]; groups?: ChapterGroup[] }
export type ChapterGroup = { label: string; note?: string; ordered?: boolean; items: ChapterItem[] }
export type ChapterContent = {
  lang: Lang
  sectionId: string
  title: string
  route: string
  source: string
  markdown: string
  nodes: { id: string; kind: string; title: string; notes: ChapterPart[][]; groups: ChapterGroup[] }[]
}
