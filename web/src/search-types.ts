export const searchLocales = ['zh', 'en', 'ja'] as const
export type SearchLocale = (typeof searchLocales)[number]

export type SearchField = {
  kind: 'title' | 'choice' | 'condition' | 'comment' | 'caution' | 'note' | 'successor' | 'reference'
  text: string
  source?: string
}

export type SearchForm = {
  kind: 'reading' | 'alias'
  text: string
  original?: string
}

export type SearchDoc = {
  sectionId: string
  nodeId: string
  text: string
  kind: string
  date?: string
  parent?: string
  fields?: SearchField[]
  forms?: SearchForm[]
}

export type SearchSection = {
  title: string
  route: string
  routeTerms: string[]
}

export type SearchIndex = {
  schemaVersion: 3
  lang: SearchLocale
  sections: Record<string, SearchSection>
  docs: SearchDoc[]
}
