import type { SearchDoc, SearchIndex } from './search-types.ts'

export const resultLimit = 60

export type SourcedDoc = SearchDoc & {
  parentNodeId?: string
  dateNodeId?: string
}

export type SearchResult = SourcedDoc & {
  sourceNodeId?: string
  sourceBadgeKey?: string
  routeLabel: string
  sectionTitle: string
  snippet?: string
}

const cjk = '[\\p{Script=Han}\\p{Script=Hiragana}ー]'
const spacesInCjk = new RegExp(`(?<=${cjk}) +(?=${cjk})`, 'gu')
const scriptBoundary = new RegExp(`(?<=${cjk})(?=[a-z])|(?<=[a-z])(?=${cjk})`, 'gu')
const cjkEnd = new RegExp(cjk + '$', 'u')
const cjkStart = new RegExp('^' + cjk, 'u')
const digitBoundary = /(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/gu

export function normalizeSearch(text: string): string {
  return text.normalize('NFKC').toLowerCase()
    .replaceAll('ū', 'u').replaceAll('ō', 'o')
    .replace(/[’‘']/g, '')
    .replace(/[ァ-ヶ]/g, kana => String.fromCharCode(kana.charCodeAt(0) - 0x60))
    .replace(/[^\p{L}\p{N}ー]+/gu, ' ')
    .replace(spacesInCjk, '')
    .replace(scriptBoundary, ' ')
    .replace(digitBoundary, ' ')
    .trim()
}

const datePattern = /\b(apr(?:il)?\.?|may)\s*(\d{1,2})(?:st|nd|rd|th)?\b|([45])\s*月\s*(\d{1,2})\s*日|(?<!\d)([45])\s*[/.-]\s*(\d{1,2})(?!\d)/gi

function dates(text: string): string[] {
  return [...text.normalize('NFKC').matchAll(datePattern)].map(match => {
    const month = match[1] ? (match[1].toLowerCase() === 'may' ? '5' : '4') : (match[3] || match[5])
    return month + '/' + Number(match[2] || match[4] || match[6])
  })
}

function negated(text: string): boolean {
  return /\b(?:no|not|never|dont|doesnt|didnt|cant|cannot|wont|without)\b|ない|なかった|ません|ずに|不|没|無|無い|别|不要/.test(text)
}

function phraseAt(text: string, query: string): number {
  let from = 0
  while (from <= text.length) {
    const at = text.indexOf(query, from)
    if (at < 0) return -1
    // Numeric suffixes and dates are complete tokens, even in unspaced text.
    if ((!/^\d/.test(query) || !/\d/.test(text[at - 1] ?? '')) &&
        (!/\d$/.test(query) || !/\d/.test(text[at + query.length] ?? ''))) return at
    from = at + 1
  }
  return -1
}

type Field = { normalized: string; original: string; source?: string }
type PreparedDoc = {
  doc: SourcedDoc
  primary: Field[]
  forms: Field[]
  body: Field[]
  dateKeys: string[]
}
type PreparedSection = {
  title: string
  route: string
  terms: string[]
}
type Query = {
  text: string
  parts: string[]
  words: string[]
  negative: boolean
  containsNumber: boolean
  numberedEnding: boolean
  qualified: boolean
  fuzzy: boolean
}
type Match = { rank: number; score: number; original?: string; source?: string; term?: string }

function asQuery(text: string, qualified = false): Query {
  const normalized = normalizeSearch(text)
  const parts = text.normalize('NFKC').trim().split(/\s+/).map(normalizeSearch).filter(Boolean)
  const words = normalized.split(' ')
  const negative = negated(normalized)
  const containsNumber = /\d/.test(normalized)
  return {
    text: normalized,
    parts,
    words,
    negative,
    containsNumber,
    numberedEnding: /(?:ending|えんど) \d/.test(normalized),
    qualified,
    fuzzy: !negative && !containsNumber && words.some(typoEligible),
  }
}

function typoEligible(term: string): boolean {
  return term.length >= 5 && /^[a-z]+$|^[\p{Script=Han}\p{Script=Hiragana}ー]+$/u.test(term)
}

function oneEdit(left: string, right: string): boolean {
  let first = 0
  while (left[first] === right[first] && first < left.length) first++
  if (left.length > right.length) return oneEdit(right, left)
  if (left.length !== right.length) return left.slice(first) === right.slice(first + 1)
  if (left.slice(first + 1) === right.slice(first + 1)) return true
  return left[first] === right[first + 1] && left[first + 1] === right[first] &&
    left.slice(first + 2) === right.slice(first + 2)
}

function closeTerm(query: string, candidate: string): boolean {
  if (!typoEligible(query) || Math.abs(query.length - candidate.length) > 1) return false
  // A single edit can disrupt several adjacent pairs, but a word of this
  // length must still share at least one pair with a plausible candidate.
  for (let i = 0; i < query.length - 1; i++) {
    if (candidate.includes(query.slice(i, i + 2))) return oneEdit(query, candidate)
  }
  return false
}

function typoMatch(query: Query, text: string): boolean {
  if (negated(text)) return false
  const words = text.split(' ')
  for (let start = 0; start <= words.length - query.words.length; start++) {
    let edits = 0
    let i = 0
    for (; i < query.words.length; i++) {
      if (query.words[i] === words[start + i]) continue
      if (edits || !closeTerm(query.words[i], words[start + i])) break
      edits++
    }
    if (i === query.words.length && edits === 1) return true
  }
  return false
}

function matchFields(fields: Field[], query: Query, tier: number, option = false): Match | undefined {
  let best: Match | undefined
  for (const { normalized, original, source } of fields) {
    const at = phraseAt(normalized, query.text)
    if (at < 0) continue
    const quality = normalized === query.text ? 0 : at === 0 ? 1 : 2
    let rank = tier + quality
    if (option && quality > 0) {
      const negative = negated(normalized)
      if (query.negative && !negative) continue
      if (!query.negative && negative) rank += 2
    }
    const match = { rank, score: at * 2 + normalized.length - query.text.length, original, source, term: query.text }
    if (!best || match.rank < best.rank || (match.rank === best.rank && match.score < best.score)) best = match
  }
  return best
}

function searchCard(item: PreparedDoc, query: Query): Match | undefined {
  const primary = matchFields(item.primary, query, 0, item.doc.kind === 'option')
  if (primary?.rank === 0) return primary
  if (item.doc.forms?.some((form, i) => form.kind === 'alias' && item.forms[i].normalized === query.text)) {
    return { rank: 1, score: 0 }
  }
  if (primary) return primary
  const form = matchFields(item.forms, query, 2, item.doc.kind === 'option')
  if (form) return form
  if (query.negative && item.doc.kind === 'option' && !item.primary.some(field => negated(field.normalized))) return
  if (query.numberedEnding && item.doc.kind === 'quit') return
  const body = matchFields(item.body, query, 5)
  if (body) return body
  // Space-separated fragments can describe a card across multiple fields.
  // Keep numbered labels and negated phrases together in a single field.
  if (query.parts.length < 2 || query.containsNumber || query.negative) return
  const fields = [...item.primary, ...item.forms, ...item.body]
  if (query.parts.every(part => fields.some(field => phraseAt(field.normalized, part) >= 0))) {
    const field = fields.find(field => query.parts.some(part => phraseAt(field.normalized, part) >= 0))!
    return { rank: 8, score: 0, original: field.original, source: field.source, term: query.parts[0] }
  }
}

function qualifiedQuery(query: Query, section: PreparedSection): Query {
  const term = section.terms.find(term => query.text === term ||
    query.text.startsWith(term + ' ') || query.text.endsWith(' ' + term) ||
    (cjkEnd.test(term) && query.text.startsWith(term)) ||
    (cjkStart.test(term) && query.text.endsWith(term)))
  if (!term) return query
  const rest = query.text.startsWith(term) ? query.text.slice(term.length) : query.text.slice(0, -term.length)
  return asQuery(rest, true)
}

function preview(text: string, term: string): string {
  if (text.length <= 132) return text
  const clauses = text.split(/(?<=[。！？!?\n])|(?<=\.)\s+/)
  const clause = clauses.find(clause => phraseAt(normalizeSearch(clause), term) >= 0) ?? text
  const at = phraseAt(normalizeSearch(clause), term)
  const start = Math.max(0, at - 28)
  return (start || clause !== clauses[0] ? '…' : '') + clause.slice(start, start + 132).trim() +
    (start + 132 < clause.length || clause !== clauses.at(-1) ? '…' : '')
}

const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

export function createSearcher(index: SearchIndex): (query: string) => SearchResult[] {
  const sections = new Map<string, PreparedSection>(Object.entries(index.sections).map(([id, section]) => [
    id, {
      title: section.title,
      route: section.route,
      terms: [...new Set(section.routeTerms.map(normalizeSearch))].sort((a, b) => b.length - a.length || compareId(a, b)),
    },
  ]))
  const field = (original: string, form = original): Field => ({ original, normalized: normalizeSearch(form) })
  const prepared = index.docs.map((doc): PreparedDoc => {
    const primary = [field(doc.text)]
    const body: Field[] = []
    for (const item of doc.fields ?? []) {
      const target = item.kind === 'choice' || item.kind === 'title' ? primary : body
      target.push({ ...field(item.text), source: item.source })
    }
    const section = sections.get(doc.sectionId)!
    return {
      doc, primary, body, forms: (doc.forms ?? []).map(form => field(form.original ?? doc.text, form.text)),
      dateKeys: dates(doc.date ?? section.title),
    }
  })

  return (rawQuery) => {
    const full = asQuery(rawQuery)
    if (!full.text) return []
    const requestedDates = dates(rawQuery)
    const withoutDate = requestedDates.length
      ? asQuery(rawQuery.normalize('NFKC').replace(datePattern, ' '), true)
      : full
    const queries = new Map([...sections].map(([id, section]) => [id, {
      regular: qualifiedQuery(full, section),
      dated: qualifiedQuery(withoutDate, section),
    }]))
    const ranked: { item: PreparedDoc; match: Match; context: number }[] = []
    const fuzzy: { item: PreparedDoc; query: Query; context: number }[] = []
    for (const item of prepared) {
      const entry = queries.get(item.doc.sectionId)!
      const dateMatches = requestedDates.length > 0 && requestedDates.every(date => item.dateKeys.includes(date))
      const query = dateMatches ? entry.dated : entry.regular
      const context = Number(query.qualified) + Number(dateMatches)
      const direct = searchCard(item, full)
      const qualified = query === full ? direct : query.text ? searchCard(item, query) : { rank: 9, score: 0 }
      const match = direct && (!qualified || direct.rank <= qualified.rank) ? direct : qualified
      if (match) ranked.push({ item, match, context })
      else if (query.fuzzy && (!requestedDates.length || dateMatches)) fuzzy.push({ item, query, context })
    }
    if (ranked.length < 3) {
      for (const { item, query, context } of fuzzy) {
        const match = [...item.primary, ...item.forms].find(field => typoMatch(query, field.normalized))
        if (match) ranked.push({ item, context, match: { rank: 10, score: match.normalized.length, original: match.original, source: match.source } })
      }
    }
    return ranked
      .sort((a, b) => a.match.rank - b.match.rank || b.context - a.context || a.match.score - b.match.score ||
        compareId(a.item.doc.sectionId, b.item.doc.sectionId) || compareId(a.item.doc.nodeId, b.item.doc.nodeId))
      .map(({ item: { doc }, match }) => {
        const { title, route } = sections.get(doc.sectionId)!
        return {
          ...doc, sectionTitle: title, routeLabel: route,
          sourceNodeId: match.source?.includes('/') && !match.source.includes('@')
            ? match.source.split('/').at(-1) : doc.nodeId,
          sourceBadgeKey: match.source?.startsWith('badge.') ? match.source.slice(6) : undefined,
          snippet: match.original && match.original !== doc.text ? preview(match.original, match.term ?? '') : undefined,
        }
      })
  }
}
