import type { SearchDoc } from './search-types'

export type { SearchDoc }

export const resultLimit = 60

export function searchDocs(docs: SearchDoc[], query: string): SearchDoc[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const phrase = query.trim().toLowerCase()
  return docs
    .map((doc, index) => {
      const text = doc.text.toLowerCase()
      const rank = text === phrase ? 0 : text.startsWith(phrase) ? 1 : 2
      return { doc, index, rank }
    })
    .filter(({ doc }) => terms.every((term) => doc.haystack.includes(term)))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ doc }) => doc)
}
