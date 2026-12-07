import { loadSearchDocs } from './data'
import type { SearchDoc } from './search-types'
import type { Lang } from './i18n'

export { resultLimit, searchDocs } from './search-match'
export type { SearchDoc } from './search-types'

export function loadDocs(lang: Lang): Promise<SearchDoc[]> {
  return loadSearchDocs(lang)
}
