import type {
  CommentSelectRef,
  GraphNode,
  NeutralComment,
  NeutralSection,
  Section,
} from './types'
import type { Lang, LangKey } from './i18n'
import { LANG_KEY, loadCore } from './i18n'
import {
  resolveChoiceLabel,
  resolveChoiceRefText,
  resolveCommentTitle,
  resolveNodeLabel,
} from './choice-ref'
import { parseSelectTemplate } from './comment-template'
import type { SearchDoc } from './search-types'

export type { SearchDoc }

export type SteamOutcome = {
  text: string
  kind: 'advance' | 'retry' | 'conditional-retry' | 'exit'
}
export type SteamChoice = {
  text: string
  nodeId?: string | null
  serial?: string | null
  index: number
  extra?: boolean
  outcome?: SteamOutcome | null
}
export type SteamMenuVariant = {
  id: string
  partner: string
  active: boolean
  choices: {
    serial?: string | null
    text: string
    index: number
    line?: number | null
  }[]
}
export type SteamMenu = {
  id: string
  scriptMenuId?: string | null
  page: number
  parentId: string
  scene?: string | null
  menuLine?: number | null
  role: string
  note?: string | null
  variants?: SteamMenuVariant[] | null
  variantNote?: string | null
  choices: SteamChoice[]
}
export type SteamNode = {
  status?: string
  role?: string | null
  page?: number
  scene?: string | null
  line?: number | null
  serial?: string | null
  index?: number | null
  parentId?: string | null
  menuId?: string | null
  scriptNote?: string | null
  menuRefs?: string[] | null
}
export type SteamPage = {
  page: number
  nodes: Record<string, SteamNode>
  menus: SteamMenu[]
  referencedMenus?: SteamMenu[] | null
}

type LocaleChunk = { values: Record<string, string> }
type NeutralMenu = {
  id: string
  scriptMenuId?: string | null
  page: number
  parentId: string
  scene?: string | null
  menuLine?: number | null
  role: string
  noteId?: string | null
  variantNoteId?: string | null
  variants?: {
    id: string
    partnerId: string
    active: boolean
    choices: { serial?: string | null; index: number; line?: number | null; textId: string }[]
  }[]
  choices: {
    nodeId?: string | null
    serial?: string | null
    index: number
    extra?: boolean
    textId?: string
    outcome?: { kind: SteamOutcome['kind']; textId: string } | null
  }[]
}
type NeutralMenuPage = {
  schemaVersion: number
  page: number
  nodes: Record<
    string,
    Omit<SteamNode, 'scriptNote'> & { scriptNoteId?: string | null }
  >
  menus: NeutralMenu[]
  referencedMenus: NeutralMenu[]
}
type NeutralManual = {
  header?: {
    route: string
    routeC: string
    routeE: string
    dateId: string
    dateE: string
  } | null
  contents: {
    id: string
    labelId: string
    labelE: string
    pageNumber: string
    jumps: GraphNode['jumps']
  }[]
  legendText: { id: string; textId: string }[]
  legendComments: { id: string; textId: string; comment: NeutralComment }[]
  credits: { id: string; textId: string } | null
}
export type ManualComment = NonNullable<GraphNode['comment']>
export type ManualData = {
  header?: { route: string; routeC: string; routeE: string; date: string; dateE: string } | null
  contents: {
    id: string
    label: string
    labelE: string
    pageNumber: string
    jumps: GraphNode['jumps']
  }[]
  legendText: { id: string; text: string }[]
  legendComments: { id: string; text: string; comment: ManualComment }[]
  credits: { id: string; text: string } | null
}

const sectionLoaders = import.meta.glob<NeutralSection>('../../data/sections/*/*.json', {
  import: 'default',
})
const sectionLocaleLoaders = import.meta.glob<LocaleChunk>(
  '../../data/locales/*/sections/*/*.json',
  { import: 'default' },
)
const menuPageLoaders = import.meta.glob<NeutralMenuPage>('../../data/menus/pages/*.json', {
  import: 'default',
})
const menuLocaleLoaders = import.meta.glob<LocaleChunk>(
  '../../data/locales/*/menus/pages/*.json',
  { import: 'default' },
)
const manualLoader = import.meta.glob<NeutralManual>('../../data/manual.json', {
  import: 'default',
})
const manualLocaleLoaders = import.meta.glob<LocaleChunk>('../../data/locales/*/manual.json', {
  import: 'default',
})
const nodeIndexLoaders = import.meta.glob<Record<string, { sectionId: string; text: string }>>(
  '../../data/locales/*/node-index.json',
  { import: 'default' },
)
const searchLoaders = import.meta.glob<{ docs: SearchDoc[] }>('../../data/locales/*/search.json', {
  import: 'default',
})

const sectionCache = new Map<string, Promise<Section | undefined>>()
const menuPageCache = new Map<string, Promise<SteamPage | undefined>>()
const manualCache = new Map<LangKey, Promise<ManualData>>()
const nodeIndexCache = new Map<LangKey, Promise<Map<string, { sectionId: string; text: string }>>>()
const searchCache = new Map<LangKey, Promise<SearchDoc[]>>()

/**
 * Deduplicate an in-flight load but never memoise a failure. A transient
 * network/parse error evicts its promise so the next navigation or render can
 * retry the same key.
 */
function cachedLoad<K, V>(
  cache: Map<K, Promise<V>>,
  key: K,
  load: () => Promise<V> | V,
): Promise<V> {
  const cached = cache.get(key)
  if (cached) return cached
  const promise = Promise.resolve().then(load)
  cache.set(key, promise)
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key)
  })
  return promise
}

function keyFor(sectionId: string): string | undefined {
  const key = '../../data/sections/' + sectionId + '.json'
  return sectionLoaders[key] ? key : undefined
}
function localeKey(lang: Lang, sectionId: string): string {
  return '../../data/locales/' + LANG_KEY[lang] + '/sections/' + sectionId + '.json'
}

function text(values: Record<string, string>, id: string, fallback = ''): string {
  return values[id] ?? fallback
}

export type CommentContext = {
  nodeIndex?: ReadonlyMap<string, { text: string }>
  routeText?: (routeId: string) => string
  core?: Readonly<Record<string, string>>
}

function selectRefText(ref: CommentSelectRef, context: CommentContext): string {
  if (ref.kind === 'node') return resolveNodeLabel(context.nodeIndex, ref) ?? ''
  return context.routeText?.(ref.routeId) ?? ref.routeId
}

export function localizeComment(
  comment: NeutralComment | undefined,
  values: Record<string, string>,
  context: CommentContext = {},
  nodeText = '',
): GraphNode['comment'] {
  if (!comment) return undefined
  return {
    number: comment.number,
    title: resolveCommentTitle(values, comment, nodeText),
    summary: text(values, comment.summaryId),
    caution: text(values, comment.cautionId),
    selectSegments: comment.selectId
      ? parseSelectTemplate(
          text(values, comment.selectId),
          comment.selectRefs ?? [],
          (ref) => selectRefText(ref, context),
        )
      : [],
    events: comment.events,
    eventNote: text(values, comment.eventNoteId),
    sharedFrom: comment.sharedFrom,
    optionGroups: comment.optionGroups.map((group) => ({
      choices: group.choices.map((choice) => ({
        // A linked path chip reads the canonical option label; only the
        // manual legend sample keeps plain example text.
        text: choice.choiceRef
          ? (resolveNodeLabel(context.nodeIndex, choice.choiceRef) ?? '')
          : text(values, choice.textId ?? ''),
        style: choice.style,
        ref: choice.choiceRef,
      })),
      events: group.events,
      eventNote: text(values, group.eventNoteId),
    })),
  }
}

export function localizeSection(
  section: NeutralSection,
  values: Record<string, string>,
  context: CommentContext = {},
): Section {
  const core = context.core ?? {}
  return {
    sectionId: section.sectionId,
    route: section.route,
    title: text(core, 'section.' + section.sectionId + '.title', section.sectionId),
    subtitle: section.subtitle,
    sourcePages: section.sourcePages,
    nodes: section.nodes.map((node) => {
      // Linked historical branches read the canonical choice from the active
      // locale's node index instead of keeping a second copy of the wording.
      const nodeText = node.choiceRef
        ? (context.nodeIndex ? (resolveChoiceRefText(context.nodeIndex, node) ?? '') : '')
        : text(values, node.textId)
      return {
        ...node,
        text: nodeText,
        asideNotes: node.asideNoteIds.map((id) => text(values, id)).filter(Boolean),
        routeBadges: node.routeBadges.map((badge) => ({
          side: badge.side,
          effect: badge.effect,
          key: badge.key,
          label: text(core, 'badge.' + badge.key + '.label'),
        })),
        comment: localizeComment(node.comment, values, context, nodeText),
      }
    }),
    edges: section.edges,
    subgraphs: section.subgraphs.map((subgraph) => ({
      boardId: subgraph.boardId,
      anchor: subgraph.anchor,
      members: subgraph.members,
      label: text(values, subgraph.labelId) || undefined,
    })),
  }
}

function routeTextResolver(core: Readonly<Record<string, string>>): (routeId: string) => string {
  const pattern = core.ui_route_enter ?? '{route}'
  return (routeId) =>
    pattern.replace(
      '{route}',
      core['route.' + routeId + '.title'] ?? core['route.' + routeId + '.label'] ?? routeId,
    )
}

export function loadSection(sectionId: string, lang: Lang): Promise<Section | undefined> {
  const cacheKey = LANG_KEY[lang] + ':' + sectionId
  const key = keyFor(sectionId)
  const localeLoader = sectionLocaleLoaders[localeKey(lang, sectionId)]
  if (!key || !localeLoader) return Promise.resolve(undefined)
  return cachedLoad(sectionCache, cacheKey, async () => {
    const [section, locale] = await Promise.all([sectionLoaders[key](), localeLoader()])
    const comments = section.nodes
      .map((node) => node.comment)
      .filter((comment): comment is NeutralComment => !!comment)
    const needsIndex =
      section.nodes.some((node) => node.choiceRef) ||
      comments.some(
        (comment) =>
          (comment.selectRefs ?? []).some((ref) => ref.kind === 'node') ||
          comment.optionGroups.some((group) =>
            group.choices.some((choice) => choice.choiceRef),
          ),
      )
    const [nodeIndex, core] = await Promise.all([
      needsIndex ? loadNodeIndex(lang) : undefined,
      loadCore(lang),
    ])
    return localizeSection(section, locale.values, {
      nodeIndex,
      core,
      routeText: routeTextResolver(core),
    })
  })
}

function localizeMenu(
  menu: NeutralMenu,
  values: Record<string, string>,
  nodeIndex: ReadonlyMap<string, { text: string }> | undefined,
): SteamMenu {
  return {
    id: menu.id,
    scriptMenuId: menu.scriptMenuId,
    page: menu.page,
    parentId: menu.parentId,
    scene: menu.scene,
    menuLine: menu.menuLine,
    role: menu.role,
    note: menu.noteId ? text(values, menu.noteId) : null,
    variantNote: menu.variantNoteId ? text(values, menu.variantNoteId) : null,
    variants: menu.variants
      ? menu.variants.map((variant) => ({
          id: variant.id,
          partner: text(values, variant.partnerId),
          active: variant.active,
          choices: variant.choices.map((choice) => ({
            serial: choice.serial,
            index: choice.index,
            line: choice.line,
            text: resolveChoiceLabel(values, nodeIndex, choice) ?? '',
          })),
        }))
      : null,
    choices: menu.choices.map((choice) => ({
      nodeId: choice.nodeId,
      serial: choice.serial,
      index: choice.index,
      extra: choice.extra,
      text: resolveChoiceLabel(values, nodeIndex, choice) ?? '',
      outcome: choice.outcome
        ? {
            kind: choice.outcome.kind,
            text: text(values, choice.outcome.textId),
          }
        : null,
    })),
  }
}

function localizeMenuPage(
  page: NeutralMenuPage,
  values: Record<string, string>,
  nodeIndex: ReadonlyMap<string, { text: string }> | undefined,
): SteamPage {
  return {
    page: page.page,
    nodes: Object.fromEntries(
      Object.entries(page.nodes).map(([id, node]) => [
        id,
        {
          ...node,
          scriptNote: node.scriptNoteId ? text(values, node.scriptNoteId) : null,
        },
      ]),
    ),
    menus: page.menus.map((menu) => localizeMenu(menu, values, nodeIndex)),
    referencedMenus: (page.referencedMenus ?? []).map((menu) =>
      localizeMenu(menu, values, nodeIndex),
    ),
  }
}

export function loadSteamPage(page: number, lang: Lang): Promise<SteamPage | undefined> {
  const cacheKey = LANG_KEY[lang] + ':' + page
  const loader = menuPageLoaders['../../data/menus/pages/' + page + '.json']
  const localeLoader =
    menuLocaleLoaders['../../data/locales/' + LANG_KEY[lang] + '/menus/pages/' + page + '.json']
  if (!loader || !localeLoader) return Promise.resolve(undefined)
  return cachedLoad(menuPageCache, cacheKey, () =>
    Promise.all([loader(), localeLoader(), loadNodeIndex(lang)]).then(([neutral, locale, nodeIndex]) =>
      localizeMenuPage(neutral, locale.values, nodeIndex),
    ),
  )
}

export function loadManual(lang: Lang): Promise<ManualData> {
  const key = LANG_KEY[lang]
  return cachedLoad(manualCache, key, () => {
    const neutralLoader = manualLoader['../../data/manual.json']
    const localeLoader = manualLocaleLoaders['../../data/locales/' + key + '/manual.json']
    if (!neutralLoader || !localeLoader) throw Error('Canonical manual data is missing')
    return Promise.all([neutralLoader(), localeLoader()]).then(([manual, locale]) => {
      const values = locale.values
      return {
        header: manual.header
          ? {
              route: manual.header.route,
              routeC: manual.header.routeC,
              routeE: manual.header.routeE,
              date: text(values, manual.header.dateId),
              dateE: manual.header.dateE,
            }
          : null,
        contents: manual.contents.map((entry) => ({
          id: entry.id,
          label: text(values, entry.labelId),
          labelE: entry.labelE,
          pageNumber: entry.pageNumber,
          jumps: entry.jumps,
        })),
        legendText: manual.legendText.map((entry) => ({
          id: entry.id,
          text: text(values, entry.textId),
        })),
        legendComments: manual.legendComments.map((entry) => ({
          id: entry.id,
          text: text(values, entry.textId),
          comment: localizeComment(entry.comment, values)!,
        })),
        credits: manual.credits
          ? { id: manual.credits.id, text: text(values, manual.credits.textId) }
          : null,
      }
    })
  })
}

export function loadNodeIndex(
  lang: Lang,
): Promise<Map<string, { sectionId: string; text: string }>> {
  const key = LANG_KEY[lang]
  return cachedLoad(nodeIndexCache, key, () => {
    const loader = nodeIndexLoaders['../../data/locales/' + key + '/node-index.json']
    if (!loader) throw Error('Missing node index')
    return loader().then((entries) => new Map(Object.entries(entries)))
  })
}

export function loadSearchDocs(lang: Lang): Promise<SearchDoc[]> {
  const key = LANG_KEY[lang]
  return cachedLoad(searchCache, key, () => {
    const loader = searchLoaders['../../data/locales/' + key + '/search.json']
    if (!loader) throw Error('Missing search index')
    return loader().then((module) => module.docs)
  })
}
