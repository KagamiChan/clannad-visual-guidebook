import type { MenuTable } from './menu-table'
import type { NeutralComment, NeutralSection, Section } from './types'
import type { Lang, LangKey } from './i18n'
import { LANG_KEY, loadCore } from './i18n'
import { liveChoiceNodes, localizeMenus, localizeSection, routeTextResolver, type SteamMenus } from './localize-guide'

export type { SteamMenu, SteamMenus, SteamOutcome } from './localize-guide'

type LocaleChunk = { values: Record<string, string> }
const sectionLoaders = import.meta.glob<NeutralSection>('../../data/sections/**/*.json', {
  import: 'default',
})
const sectionLocaleLoaders = import.meta.glob<LocaleChunk>(
  '../../data/locales/*/sections/**/*.json',
  { import: 'default' },
)
const menuLoaders = import.meta.glob<MenuTable>('../../data/menus.json', {
  import: 'default',
})
const menuLocaleLoaders = import.meta.glob<LocaleChunk>(
  '../../data/locales/*/menus.json',
  { import: 'default' },
)
const nodeIndexLoaders = import.meta.glob<Record<string, { sectionId: string; text: string }>>(
  '../../data/locales/*/node-index.json',
  { import: 'default' },
)
const sectionCache = new Map<string, Promise<Section | undefined>>()
const menusCache = new Map<string, Promise<SteamMenus>>()
const nodeIndexCache = new Map<LangKey, Promise<Map<string, { sectionId: string; text: string }>>>()

/**
 * Deduplicate an in-flight load but never memoise a failure. A transient
 * network/parse error evicts its promise so the next navigation or render can
 * retry the same key.
 */
export function cachedLoad<K, V>(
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

export function loadSection(sectionId: string, lang: Lang): Promise<Section | undefined> {
  const cacheKey = LANG_KEY[lang] + ':' + sectionId
  const key = keyFor(sectionId)
  const localeLoader = sectionLocaleLoaders[localeKey(lang, sectionId)]
  if (!key || !localeLoader) return Promise.resolve(undefined)
  return cachedLoad(sectionCache, cacheKey, async () => {
    const [section, locale, table] = await Promise.all([
      sectionLoaders[key](), localeLoader(), menuLoaders['../../data/menus.json'](),
    ])
    const comments = section.nodes
      .map((node) => node.comment)
      .filter((comment): comment is NeutralComment => !!comment)
    const needsIndex =
      section.nodes.some((node) => node.choiceRef) ||
      comments.some(
        (comment) =>
          comment.sharedFrom ||
          (comment.selectRefs ?? []).some((ref) => ref.kind === 'node') ||
          comment.optionGroups.some((group) =>
            group.choices.some((choice) => choice.choiceRef),
          ),
      )
    const [nodeIndex, core] = await Promise.all([
      needsIndex ? loadNodeIndex(lang) : undefined,
      loadCore(lang),
    ])
    const sharedIds = comments.flatMap(comment => comment.sharedFrom ? [comment.sharedFrom] : [])
    const sharedRules = new Map(await Promise.all(sharedIds.map(async id => {
      const source = nodeIndex?.get(id)
      const chapter = source && await loadSection(source.sectionId, lang)
      const rules = chapter?.nodes.find(node => node.id === id)?.comment?.rules
      if (!rules) throw new Error('Missing shared rules for ' + id)
      return [id, rules] as const
    })))
    return localizeSection(section, locale.values, {
      choices: liveChoiceNodes(table),
      sharedRules,
      nodeIndex,
      core,
      routeText: routeTextResolver(core),
    })
  })
}

export function loadMenuTable(lang: Lang): Promise<SteamMenus> {
  const key = LANG_KEY[lang]
  return cachedLoad(menusCache, key, async () => {
    const [table, locale, nodeIndex] = await Promise.all([
      menuLoaders['../../data/menus.json'](),
      menuLocaleLoaders['../../data/locales/' + key + '/menus.json'](),
      loadNodeIndex(lang),
    ])
    return localizeMenus(table, locale.values, nodeIndex)
  })
}

export async function loadSteamMenus(nodeId: string, lang: Lang): Promise<SteamMenus> {
  const table = await loadMenuTable(lang)
  const node = table.nodes[nodeId]
  return {
    nodes: node ? { [nodeId]: node } : {},
    menus: table.menus.filter(menu => menu.parentId === nodeId
      || menu.choices.some(choice => choice.nodeId === nodeId)
      || (menu.role === 'live-choice' && node?.menuRefs?.includes(menu.scriptMenuId))),
  }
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
