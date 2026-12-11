import { readFileSync } from 'node:fs'
import { selectSegmentText } from '../web/src/comment-template.ts'
import { localizeMenus, localizeSection, routeTextResolver, type SteamMenu } from '../web/src/localize-guide.ts'
import { type MenuTable } from '../web/src/menu-table.ts'
import { searchLocales, type SearchDoc, type SearchField, type SearchIndex, type SearchLocale, type SearchSection } from '../web/src/search-types.ts'
import type { Manifest, NeutralSection, NodeRef } from '../web/src/types.ts'

const dataRoot = new URL('../data/', import.meta.url)
const markup = /\{(?:\d+|route)\}|<\/?(?:blue|red)>/
const kana = /^[\p{Script=Hiragana}ー]+$/u

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('Search index: ' + message)
}

function readJson<T>(file: string): T {
  try {
    return JSON.parse(readFileSync(new URL(file, dataRoot), 'utf8')) as T
  } catch (error) {
    throw new Error('Search index: cannot read data/' + file, { cause: error })
  }
}

function readValues(lang: SearchLocale, name: string, sectionId?: string): Record<string, string> {
  const file = `locales/${lang}/${name}.json`
  const chunk = readJson<{ schemaVersion: number; lang: SearchLocale; sectionId?: string; values: Record<string, string> }>(file)
  check(chunk?.schemaVersion === 2 && chunk.lang === lang && chunk.sectionId === sectionId &&
    isRecord(chunk.values) && Object.values(chunk.values).every(value => typeof value === 'string'),
    `invalid locale chunk data/${file}`)
  return chunk.values
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !markup.test(value)
}

function labels(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isLabel) && new Set(value).size === value.length
}

export function validateSearchAliases(value: unknown, routes: ReadonlySet<string>, targets: ReadonlyMap<string, string>) {
  const context = 'data/search-aliases.json'
  check(isRecord(value) && Object.keys(value).length === 3 && isRecord(value.routes) &&
    isRecord(value.readings) && Array.isArray(value.cards), `invalid editorial schema in ${context}`)
  const routeAliases = new Map<string, string[]>()
  for (const [route, terms] of Object.entries(value.routes)) {
    check(routes.has(route) && labels(terms), `invalid alias route "${route}" in ${context}`)
    routeAliases.set(route, terms)
  }
  const readings = new Map<string, string>()
  for (const [term, reading] of Object.entries(value.readings)) {
    check(isLabel(term) && /\p{Script=Han}/u.test(term) && typeof reading === 'string' && kana.test(reading),
      `invalid reading for "${term}" in ${context}`)
    readings.set(term, reading)
  }
  const cards = new Map<string, string[]>()
  for (const card of value.cards as unknown[]) {
    check(isRecord(card) && Object.keys(card).length === 3 && typeof card.sectionId === 'string' &&
      typeof card.nodeId === 'string' && labels(card.aliases), `invalid card alias in ${context}`)
    check(targets.get(card.nodeId) === card.sectionId && !cards.has(card.nodeId),
      `missing or repeated alias target ${card.sectionId}/${card.nodeId} in ${context}`)
    cards.set(card.nodeId, card.aliases)
  }
  return { routeAliases, readings, cards }
}

type LocaleSource = {
  core: Record<string, string>
  menus: Record<string, string>
  sections: Map<string, Record<string, string>>
  nodeIndex: Map<string, { sectionId: string; text: string }>
}

function loadSource(lang: SearchLocale, sections: NeutralSection[]): LocaleSource {
  const values = new Map(sections.map(({ sectionId }) => [
    sectionId, readValues(lang, 'sections/' + sectionId, sectionId),
  ]))
  const nodeIndex: LocaleSource['nodeIndex'] = new Map()
  const linked: { sectionId: string; nodeId: string; ref: Omit<NodeRef, 'kind'> }[] = []
  for (const { sectionId, nodes } of sections) {
    const texts = values.get(sectionId)!
    for (const node of nodes) {
      const comment = node.comment
      if (comment) {
        const templates = [comment.selectId, comment.cautionId, ...comment.rules?.map(rule => rule.textId) ?? []]
        for (const key of [comment.titleId, comment.summaryId, comment.eventNoteId, ...templates]) {
          if (!key) continue
          const value = texts[key]
          check(typeof value === 'string', `${lang} missing comment value ${key} in ${sectionId}`)
          if (templates.includes(key)) {
            for (const [, index] of value.matchAll(/\{(\d+)\}/g)) {
              check(comment.selectRefs?.[Number(index)], `${lang} unknown comment placeholder {${index}} in ${key}`)
            }
          }
        }
      }
      if (node.choiceRef) {
        linked.push({ sectionId, nodeId: node.id, ref: node.choiceRef })
      } else {
        const text = texts[node.textId]
        check(isLabel(text), `${lang} missing label or unresolved markup at ${sectionId}/${node.id}`)
        nodeIndex.set(node.id, { sectionId, text })
      }
    }
  }
  // Read linked card labels from their canonical targets.
  for (const { sectionId, nodeId, ref } of linked) {
    const target = nodeIndex.get(ref.nodeId)
    check(target?.sectionId === ref.sectionId, `${lang} unresolved choice reference at ${sectionId}/${nodeId}`)
    nodeIndex.set(nodeId, { sectionId, text: target.text })
  }
  return { core: readValues(lang, 'core'), menus: readValues(lang, 'menus'), sections: values, nodeIndex }
}

const unique = (values: string[]) => [...new Set(values)]
const refKey = (ref: Omit<NodeRef, 'kind'>) => ref.sectionId + '/' + ref.nodeId

function sectionDates(section: ReturnType<typeof localizeSection>): Map<string, string> {
  const anchors = new Map(section.nodes.filter(node => node.kind === 'date')
    .map(node => [node.id, /\p{N}/u.test(node.text) ? node.text : '']))
  const parents = new Map<string, string[]>()
  for (const { from, to } of section.edges) {
    const incoming = parents.get(to) ?? []
    incoming.push(from)
    parents.set(to, incoming)
  }
  const result = new Map<string, string>()
  for (const { id } of section.nodes) {
    const seen = new Set<string>()
    let layer = [id]
    while (layer.length) {
      const dates = new Set(layer.filter(node => anchors.has(node)).map(node => anchors.get(node)!))
      if (dates.size) {
        const date = dates.values().next().value
        if (dates.size === 1 && date) result.set(id, date)
        break
      }
      for (const node of layer) seen.add(node)
      layer = [...new Set(layer.flatMap(node => parents.get(node) ?? []))].filter(node => !seen.has(node))
    }
  }
  return result
}

function addField(doc: SearchDoc, kind: SearchField['kind'], text: string | null | undefined, source?: string) {
  if (!text?.trim() || text === doc.text) return
  check(!markup.test(text), `unresolved text markup at ${doc.sectionId}/${doc.nodeId} (${kind})`)
  const fields = doc.fields ??= []
  if (!fields.some(field => field.kind === kind && field.text === text && field.source === source)) {
    fields.push({ kind, text, source })
  }
}

function addMenuFields(doc: SearchDoc, menu: SteamMenu, direct: boolean) {
  const source = menu.scriptMenuId + '@' + menu.parentId
  for (const choice of menu.choices) {
    check(isLabel(choice.text), `unresolved menu choice in ${source}, option ${choice.index + 1}`)
    // A linked option gets its own occurrence wording. Its callers carry the
    // same wording as a related label so that the option itself ranks first.
    addField(doc, direct && !choice.nodeId ? 'choice' : 'reference', choice.text, source)
    addField(doc, 'note', choice.outcome?.text)
  }
  for (const variant of menu.variants ?? []) {
    for (const choice of variant.choices) {
      check(isLabel(choice.text), `unresolved variant ${variant.id} choice in ${source}`)
      addField(doc, direct ? 'choice' : 'reference', choice.text, source + '/' + variant.id)
    }
    addField(doc, 'note', variant.partner)
  }
  addField(doc, 'note', menu.prompt)
  addField(doc, 'note', menu.note)
  addField(doc, 'note', menu.variantNote)
}

function addReadings(doc: SearchDoc, readings: ReadonlyMap<string, string>, used: Set<string>) {
  const originals = unique([doc.text, ...(doc.fields ?? [])
    .filter(field => field.kind === 'title' || field.kind === 'choice').map(field => field.text)])
  const forms = new Set<string>()
  for (const original of originals) {
    const substitutions = [...readings].filter(([term]) => original.includes(term))
    let combined = original
    for (const [term, reading] of substitutions) {
      used.add(term)
      combined = combined.replaceAll(term, reading)
    }
    for (const text of unique([combined, ...substitutions.map(([term, reading]) => original.replaceAll(term, reading))])) {
      if (text === original || forms.has(text)) continue
      forms.add(text)
      const docForms = doc.forms ??= []
      docForms.push({ kind: 'reading', text, original: original === doc.text ? undefined : original })
    }
  }
}

function addLegacyAliases(doc: SearchDoc, lang: SearchLocale) {
  const extra: string[] = []
  if (lang === 'ja') {
    const mapped = doc.text
      .replaceAll('グッドエンド', ' good ending')
      .replaceAll('バッドエンド', ' bad ending')
      .replaceAll('トゥルーエンド', ' true ending')
      .replace(/エンド$/, ' ending')
      .replace(/\s+/g, ' ')
      .trim()
    if (mapped !== doc.text) extra.push(mapped)
  } else if (lang === 'en') {
    if (doc.kind === 'quit') {
      const possessive = doc.text.replace(/^([A-Z][a-z]+) (Good|True|Bad) Ending\b/, "$1's $2 Ending")
      if (possessive !== doc.text) extra.push(possessive)
    }
    if (/\bLight Orbs?\b/.test(doc.text)) {
      extra.push(doc.text.replace(/\bLight Orbs\b/g, 'orbs of light').replace(/\bLight Orb\b/g, 'orb of light'))
    }
  }
  for (const text of extra) {
    if (text === doc.text) continue
    const forms = doc.forms ??= []
    if (!forms.some(form => form.text === text)) forms.push({ kind: 'alias', text })
  }
}

export function generateSearchIndexes(): Record<SearchLocale, SearchIndex> {
  const manifest = readJson<Manifest>('manifest.json')
  check(manifest?.schemaVersion === 2 && Array.isArray(manifest.routes), 'invalid manifest schema')
  const routes = new Set<string>()
  const targets = new Map<string, string>()
  const neutralSections: NeutralSection[] = []
  for (const route of manifest.routes) {
    check(typeof route.id === 'string' && !routes.has(route.id) && Array.isArray(route.sections),
      `invalid manifest route ${route.id}`)
    routes.add(route.id)
    for (const { sectionId } of route.sections) {
      const section = readJson<NeutralSection>('sections/' + sectionId + '.json')
      check(section?.schemaVersion === 2 && section.sectionId === sectionId && section.route === route.id &&
        Array.isArray(section.nodes) && Array.isArray(section.edges), `invalid section schema for ${sectionId}`)
      neutralSections.push(section)
      for (const node of section.nodes) {
        check(typeof node.id === 'string' && !targets.has(node.id), `invalid or duplicate node ${node.id} in ${sectionId}`)
        targets.set(node.id, sectionId)
      }
    }
  }
  for (const section of neutralSections) {
    for (const node of section.nodes) {
      for (const ref of node.comment?.selectRefs ?? []) {
        check(ref.kind === 'node' ? targets.get(ref.nodeId) === ref.sectionId : routes.has(ref.routeId),
          `invalid comment reference at ${section.sectionId}/${node.id}`)
      }
    }
  }
  const editorial = validateSearchAliases(readJson<unknown>('search-aliases.json'), routes, targets)
  const menuTable = readJson<MenuTable>('menus.json')
  check(isRecord(menuTable?.menus) && Array.isArray(menuTable.bindings) && isRecord(menuTable.nodes), 'invalid menu table')
  for (const { scriptMenuId, parentId, choiceNodes } of menuTable.bindings) {
    check(menuTable.menus[scriptMenuId] && targets.has(parentId) && Array.isArray(choiceNodes) &&
      choiceNodes.every(id => id === null || targets.has(id)), `invalid menu binding ${scriptMenuId}@${parentId}`)
  }
  const sources = { zh: loadSource('zh', neutralSections), en: loadSource('en', neutralSections), ja: loadSource('ja', neutralSections) }
  const routeTerms = new Map(manifest.routes.map(({ id, labelId }) => [id, unique([
    id.replaceAll('-', ' '),
    ...searchLocales.flatMap(lang => {
      const values = sources[lang].core
      return [values[`route.${id}.title`], ...(values[labelId ?? `route.${id}.label`] ?? '').split(/[/／]/)]
    }),
    ...(editorial.routeAliases.get(id) ?? []),
  ].map(value => value?.trim()).filter(isLabel))]))
  const usedReadings = new Set<string>()
  const indexes = {} as Record<SearchLocale, SearchIndex>

  for (const lang of searchLocales) {
    const source = sources[lang]
    const sectionInfo: Record<string, SearchSection> = {}
    const docs = new Map<string, SearchDoc>()
    const sections = neutralSections.map(section => {
      try {
        return localizeSection(section, source.sections.get(section.sectionId)!, {
          core: source.core, nodeIndex: source.nodeIndex, routeText: routeTextResolver(source.core),
        })
      } catch (error) {
        throw new Error(`Search index: unable to localize ${lang}/${section.sectionId}`, { cause: error })
      }
    })

    const rules = new Map(sections.flatMap(section => section.nodes.map(node => [node.id, node.comment?.rules] as const)))
    for (const section of sections) {
      const { sectionId, route, title } = section
      const routeLabel = source.core[`route.${route}.label`]
      check(isLabel(routeLabel) && isLabel(source.core[`section.${sectionId}.title`]),
        `${lang} missing route or section label in ${sectionId}`)
      sectionInfo[sectionId] = { title, route: routeLabel, routeTerms: routeTerms.get(route)! }
      const dates = sectionDates(section)
      for (const node of section.nodes) {
        if (node.visibility === 'hidden') continue
        docs.set(node.id, { sectionId, nodeId: node.id, text: node.text, kind: node.kind, date: dates.get(node.id) })
      }
    }

    for (const section of sections) {
      for (const node of section.nodes) {
        const doc = docs.get(node.id)
        if (!doc) continue
        const comment = node.comment
        if (comment) {
          addField(doc, 'title', comment.title)
          addField(doc, 'comment', comment.summary)
          addField(doc, 'caution', comment.cautionSegments ? selectSegmentText(comment.cautionSegments) : comment.caution)
          addField(doc, 'comment', selectSegmentText(comment.selectSegments))
          const rows = comment.sharedFrom ? rules.get(comment.sharedFrom) : comment.rules
          for (const row of rows ?? []) {
            addField(doc, 'comment', [row.date, selectSegmentText(row.segments)].filter(Boolean).join(' '))
          }
          const segments = [
            ...comment.selectSegments,
            ...comment.cautionSegments ?? [],
            ...rows?.flatMap(row => row.segments) ?? [],
          ]
          for (const segment of segments) {
            if (segment.kind !== 'ref') continue
            const ref = segment.ref
            addField(doc, 'reference', segment.text, ref.kind === 'node' ? refKey(ref) : 'route.' + ref.routeId)
          }
          addField(doc, 'note', comment.eventNote)
          for (const group of comment.optionGroups) {
            for (const choice of group.choices) {
              addField(doc, 'reference', choice.text, choice.ref && refKey(choice.ref))
            }
            addField(doc, 'note', group.eventNote)
          }
        }
        for (const note of node.asideNotes ?? []) addField(doc, 'note', note)
        for (const badge of node.routeBadges) addField(doc, 'reference', badge.label, 'badge.' + badge.key)
        if (node.conditionRef) {
          const ref = node.conditionRef
          addField(doc, 'condition', source.nodeIndex.get(ref.nodeId)?.text, refKey(ref))
        }
        for (const { target } of node.jumps) {
          addField(doc, 'reference', source.nodeIndex.get(target.nodeId)?.text, refKey(target))
        }
      }
      for (const { from, to } of section.edges) {
        const parent = docs.get(from)
        const child = docs.get(to)
        if (!parent || !child) continue
        if (child.kind === 'option') {
          if (parent.kind === 'selection' || parent.kind === 'condition') child.parent ??= parent.text
          const key = child.sectionId + '/' + child.nodeId
          addField(parent, 'successor', child.text, key)
          // Keep Chinese successor labels from the public guide in every locale.
          if (lang !== 'zh') addField(parent, 'successor', sources.zh.nodeIndex.get(to)?.text, key)
        }
        if (parent.kind === 'condition') {
          addField(child, 'condition', parent.text, parent.sectionId + '/' + parent.nodeId)
        }
      }
    }

    const menus = localizeMenus(menuTable, source.menus, source.nodeIndex)
    const referenced = new Map<string, SteamMenu[]>()
    for (const menu of menus.menus) {
      const parent = docs.get(menu.parentId)
      if (parent) addMenuFields(parent, menu, menu.role === 'live-choice')
      if (menu.role === 'live-choice') {
        const occurrences = referenced.get(menu.scriptMenuId) ?? []
        occurrences.push(menu)
        referenced.set(menu.scriptMenuId, occurrences)
      }
      for (const choice of menu.choices) {
        const target = choice.nodeId ? docs.get(choice.nodeId) : undefined
        if (target) addField(target, 'choice', choice.text, menu.scriptMenuId + '@' + menu.parentId)
      }
    }
    for (const [nodeId, node] of Object.entries(menus.nodes)) {
      const doc = docs.get(nodeId)
      if (!doc) continue
      addField(doc, 'note', node.scriptNote)
      for (const id of node.menuRefs ?? []) {
        for (const menu of referenced.get(id) ?? []) addMenuFields(doc, menu, false)
      }
    }
    for (const doc of docs.values()) {
      if (lang === 'ja') addReadings(doc, editorial.readings, usedReadings)
      addLegacyAliases(doc, lang)
      for (const text of editorial.cards.get(doc.nodeId) ?? []) {
        if (text !== doc.text) (doc.forms ??= []).push({ kind: 'alias', text })
      }
    }
    indexes[lang] = { schemaVersion: 3, lang, sections: sectionInfo, docs: [...docs.values()] }
  }
  for (const term of editorial.readings.keys()) {
    check(usedReadings.has(term), `reading "${term}" has no Japanese title or choice in data/search-aliases.json`)
  }
  return indexes
}

/** Serialize the browser index. Provenance stays available to build-time checks. */
export function serializeSearchIndex(index: SearchIndex): string {
  return JSON.stringify({
    ...index,
    docs: index.docs.map(doc => ({
      ...doc,
      fields: doc.fields?.filter((field, i, fields) =>
        fields.findIndex(other => field.kind === other.kind && field.text === other.text) === i,
      ).map(({ kind, text }) => ({ kind, text })),
    })),
  })
}
