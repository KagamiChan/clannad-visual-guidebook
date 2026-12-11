import { cachedLoad } from './data'
import { LANG_KEY, type Lang, type LangKey } from './i18n'
import { createSearcher } from './search-match'

export { resultLimit } from './search-match'
export type { SearchResult } from './search-match'

const indexLoaders = {
  zh: () => import('virtual:guide-search-zh.js'),
  en: () => import('virtual:guide-search-en.js'),
  ja: () => import('virtual:guide-search-ja.js'),
}
const cache = new Map<LangKey, Promise<ReturnType<typeof createSearcher>>>()

export function loadSearch(lang: Lang) {
  const key = LANG_KEY[lang]
  return cachedLoad(cache, key, async () => {
    const { default: index } = await indexLoaders[key]()
    if (index.schemaVersion !== 3 || index.lang !== key) throw new Error('Invalid search index: ' + key)
    return createSearcher(index)
  })
}
