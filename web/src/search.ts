import manifestData from '../../generated/guide/manifest.json'
import type { Manifest, Section, GraphNode } from './types'
import type { Lang, Editorial, ChoiceLookup, ChoiceRef } from './i18n'
import {
  UI,
  buildChoiceLookup,
  buildSectionChoiceMap,
  langKey,
  localizeNodeText,
  normalizeEnglishTokens,
  officialChoiceText,
  officialSummaryChoice,
  tr,
} from './i18n'
import { loadAllSections, loadSteamSearch, loadSteamUi, type SteamMenu, type SteamUi } from './data'

const manifest: Manifest = manifestData
export type SearchDoc = {
  sectionId: string
  nodeId: string
  text: string
  sectionTitle: string
  routeLabel: string
  haystack: string
}

let cachedSections: Section[] | undefined
let cachedUi: SteamUi | undefined
let cachedLookup: ChoiceLookup | undefined
let cachedSearch:
  | Promise<Record<string, Record<'zh' | 'en' | 'ja', string>>>
  | undefined

function sectionTitle(section: Section, lang: Lang, editorial: Editorial): string {
  return tr(section.title, lang, editorial)
}
function routeLabel(section: Section, lang: Lang, editorial: Editorial): string {
  const route = manifest.routes.find((candidate) => candidate.id === section.route)
  return route ? tr(route.label, lang, editorial) : ''
}

function contextChoices(node: GraphNode, menus: SteamMenu[]): ChoiceRef[] {
  const direct = menus.filter((menu) => menu.parentId === node.id)
  const containing = menus.filter((menu) => menu.choices.some((choice) => choice.nodeId === node.id))
  const selected = [...direct, ...containing.filter((menu) => !direct.includes(menu))]
  return selected.flatMap((menu) =>
    menu.choices.map((choice) => ({
      ...choice,
      role: menu.role,
      guide: choice.guide,
      zh: choice.zh,
      en: choice.en,
      ja: choice.ja,
    })),
  )
}

function commentSearchText(
  node: GraphNode,
  menus: SteamMenu[],
  sectionMap: Map<string, ChoiceRef>,
  lookup: ChoiceLookup,
  lang: Lang,
  editorial: Editorial,
): string {
  const comment = node.comment
  if (!comment) return ''
  const context = contextChoices(node, menus)
  const tokens = comment.selectTokens.map((token) =>
    token.color === 'red'
      ? officialChoiceText(token.text, lang, editorial, context, lookup)
      : tr(token.text, lang, editorial),
  )
  const parts = [
    tr(comment.title, lang, editorial),
    tr(comment.summary, lang, editorial),
    tr(comment.caution, lang, editorial),
    normalizeEnglishTokens(tokens).join(''),
    tr(comment.eventNote, lang, editorial),
  ]
  for (const group of comment.optionGroups) {
    parts.push(
      group.choices
        .map((choice) =>
          officialSummaryChoice(choice.text, lang, editorial, context, sectionMap, lookup),
        )
        .join(' '),
      tr(group.eventNote, lang, editorial),
    )
  }
  return parts.join(' ')
}

export async function buildSearchDocs(lang: Lang, editorial: Editorial): Promise<SearchDoc[]> {
  if (!cachedSections) cachedSections = await loadAllSections()
  if (!cachedUi) cachedUi = await loadSteamUi()
  if (!cachedLookup) cachedLookup = buildChoiceLookup(cachedUi.menus, cachedUi.nodes)
  if (!cachedSearch) cachedSearch = loadSteamSearch()
  const sections = cachedSections
  const ui = cachedUi
  const lookup = cachedLookup
  const searchEntries = await cachedSearch
  const kindLabels = UI[lang].kinds
  const docs = new Map<string, SearchDoc & { parts: Set<string> }>()
  const nodeSection = new Map<string, Section>()
  const manifestKeywords = new Map(
    manifest.searchIndex.map((entry) => [entry.nodeId, entry.keywords]),
  )

  function ensure(section: Section, nodeId: string, text: string): SearchDoc & { parts: Set<string> } {
    const key = section.sectionId + '/' + nodeId
    let doc = docs.get(key)
    if (!doc) {
      doc = {
        sectionId: section.sectionId,
        nodeId,
        text,
        sectionTitle: sectionTitle(section, lang, editorial),
        routeLabel: routeLabel(section, lang, editorial),
        haystack: '',
        parts: new Set(),
      }
      docs.set(key, doc)
    }
    return doc
  }

  for (const section of sections) {
    const menus = ui.menus.filter((menu) => section.sourcePages.includes(menu.page))
    const sectionMap = buildSectionChoiceMap(
      section.nodes.map((node) => ({ text: node.text, kind: node.kind, steam: ui.nodes[node.id] })),
    )
    for (const node of section.nodes) {
      nodeSection.set(node.id, section)
      const steamNode = ui.nodes[node.id]
      const text = localizeNodeText(node, lang, editorial, steamNode)
      const doc = ensure(section, node.id, text)
      doc.parts.add(text)
      if (steamNode?.scriptNote) {
        const note = steamNode.scriptNote
        doc.parts.add(note[langKey(lang)] ?? note.zh)
      }
      doc.parts.add(tr(section.title, lang, editorial))
      doc.parts.add(routeLabel(section, lang, editorial))
      doc.parts.add(kindLabels[node.kind] ?? node.kind)
      doc.parts.add(node.text)
      doc.parts.add(manifestKeywords.get(node.id) ?? '')
      if (steamNode?.zh) {
        doc.parts.add(steamNode.zh)
        doc.parts.add(steamNode.en ?? '')
        doc.parts.add(steamNode.ja ?? '')
      }
      for (const note of node.asideNotes || []) doc.parts.add(tr(note, lang, editorial))
      for (const badge of node.routeBadges) {
        doc.parts.add(tr(badge.label, lang, editorial))
        doc.parts.add(badge.label)
      }
      doc.parts.add(commentSearchText(node, menus, sectionMap, lookup, lang, editorial))
    }
  }

  for (const [nodeId, value] of Object.entries(searchEntries)) {
    const section =
      nodeSection.get(nodeId) ||
      (() => {
        const entry = manifest.searchIndex.find((candidate) => candidate.nodeId === nodeId)
        return entry ? sections.find((candidate) => candidate.sectionId === entry.sectionId) : undefined
      })()
    if (!section) continue
    const doc = ensure(section, nodeId, value[langKey(lang)] || value.zh)
    doc.parts.add(value.zh)
    doc.parts.add(value.en)
    doc.parts.add(value.ja)
    doc.parts.add(manifestKeywords.get(nodeId) ?? '')
  }

  for (const menu of ui.menus) {
    const section =
      nodeSection.get(menu.parentId) ||
      (manifest.searchIndex.find((entry) => entry.nodeId === menu.parentId)
        ? sections.find(
            (candidate) =>
              candidate.sectionId ===
              manifest.searchIndex.find((entry) => entry.nodeId === menu.parentId)?.sectionId,
          )
        : undefined)
    if (!section) continue
    const parent = section.nodes.find((node) => node.id === menu.parentId)
    const doc = ensure(section, menu.parentId, parent?.text ?? menu.parentId)
    for (const choice of menu.choices) {
      const key = langKey(lang)
      doc.parts.add(choice[key] ?? '')
      doc.parts.add(choice.guide ?? '')
      doc.parts.add(choice.zh ?? '')
      doc.parts.add(choice.en ?? '')
      doc.parts.add(choice.ja ?? '')
      if (choice.outcome) doc.parts.add(choice.outcome[langKey(lang)])
    }
    if (menu.note) doc.parts.add(menu.note[langKey(lang)])
  }

  for (const entry of manifest.searchIndex.filter((item) => item.sectionId === 'manual')) {
    const key = 'manual/' + entry.nodeId
    const text = tr(entry.text, lang, editorial)
    const doc =
      docs.get(key) ??
      {
        sectionId: 'manual',
        nodeId: entry.nodeId,
        text,
        sectionTitle: UI[lang].manualInResults,
        routeLabel: '',
        haystack: '',
        parts: new Set<string>(),
      }
    doc.parts.add(text)
    doc.parts.add(entry.text)
    doc.parts.add(entry.keywords)
    docs.set(key, doc)
  }

  return [...docs.values()].map(({ parts, ...doc }) => ({
    ...doc,
    haystack: [...parts].filter(Boolean).join(' ').toLowerCase(),
  }))
}
