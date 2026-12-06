import type { Section } from './types'

export type SteamOutcome = {
  zh: string
  en: string
  ja: string
  // Authoritative outcome classification from the data side. The UI never
  // infers retry/exit from prose.
  kind: 'advance' | 'retry' | 'conditional-retry' | 'exit'
}
export type SteamChoice = {
  nodeId?: string | null
  guide?: string | null
  serial?: string | null
  index: number
  zh?: string | null
  ja?: string | null
  en?: string | null
  extra?: boolean
  outcome?: SteamOutcome | null
}
export type SteamMenuVariant = {
  id: string
  partner: { zh: string; en: string; ja: string }
  active: boolean
  choices: {
    serial?: string | null
    zh: string
    en: string
    ja: string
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
  note?: { zh: string; en: string; ja: string } | null
  variants?: SteamMenuVariant[] | null
  variantNote?: { zh: string; en: string; ja: string } | null
  choices: SteamChoice[]
}
export type SteamNode = {
  guide?: string | null
  zh?: string | null
  ja?: string | null
  en?: string | null
  status?: string
  role?: string | null
  page?: number
  scene?: string | null
  line?: number | null
  serial?: string | null
  index?: number | null
  parentId?: string | null
  menuId?: string | null
  scriptNote?: { zh: string; en: string; ja: string } | null
  menuRefs?: string[] | null
}
export type SteamPage = {
  page: number
  nodes: Record<string, SteamNode>
  menus: SteamMenu[]
  referencedMenus?: SteamMenu[] | null
}
export type SteamUi = {
  nodes: Record<string, SteamNode>
  menus: SteamMenu[]
}

const sectionLoaders = import.meta.glob<Section>('../../generated/guide/sections/*/*.json', {
  import: 'default',
})
const steamPageLoaders = import.meta.glob<SteamPage>('../../generated/steam/ui/pages/*.json', {
  import: 'default',
})
let steamLookupPromise: Promise<SteamUi> | undefined
let allSectionsPromise: Promise<Section[]> | undefined
const steamPageCache = new Map<number, Promise<SteamPage | undefined>>()

export function loadEditorial(): Promise<Record<string, { en: string; ja: string }>> {
  return import('../../generated/steam/editorial.json').then((module) => {
    const data = (module.default ?? module) as { entries: Record<string, { en: string; ja: string }> }
    return data.entries
  })
}

export function loadSection(sectionId: string): Promise<Section> | undefined {
  const loader = sectionLoaders['../../generated/guide/sections/' + sectionId + '.json']
  return loader?.()
}

export function loadAllSections(): Promise<Section[]> {
  if (!allSectionsPromise)
    allSectionsPromise = Promise.all(Object.values(sectionLoaders).map((load) => load()))
  return allSectionsPromise
}

export function loadSteamPage(page: number): Promise<SteamPage | undefined> {
  const cached = steamPageCache.get(page)
  if (cached) return cached
  const loader = steamPageLoaders['../../generated/steam/ui/pages/' + page + '.json']
  const result = loader ? loader() : Promise.resolve(undefined)
  steamPageCache.set(page, result)
  return result
}

export async function loadSteamPages(pages: number[]): Promise<Map<number, SteamPage>> {
  const loaded = await Promise.all([...new Set(pages)].map((page) => loadSteamPage(page)))
  const map = new Map<number, SteamPage>()
  for (const page of loaded) if (page) map.set(page.page, page)
  return map
}

// The authoritative game UI data lives in ui/pages/N.json (one page at a
// time), ui/search.json and ui/meta.json. Build the global guide-label lookup
// only when a comment or the search index actually needs it; the per-chapter
// chart keeps loading just its own source pages.
export function loadSteamUi(): Promise<SteamUi> {
  if (!steamLookupPromise)
    steamLookupPromise = Promise.all(Object.values(steamPageLoaders).map((load) => load())).then(
      (pages) => {
        const nodes: Record<string, SteamNode> = {}
        const menus: SteamMenu[] = []
        for (const page of pages) {
          Object.assign(nodes, page.nodes)
          menus.push(...page.menus)
        }
        return { nodes, menus }
      },
    )
  return steamLookupPromise
}

export async function loadSteamSearch(): Promise<Record<string, Record<'zh' | 'en' | 'ja', string>>> {
  const module = await import('../../generated/steam/ui/search.json')
  return (module.default ?? module) as Record<string, Record<'zh' | 'en' | 'ja', string>>
}
