import type { Lang } from '../i18n'
import plexSansUrl from './plex-sans.css?url'
import plexScUrl from './plex-sc.css?url'
import plexJpUrl from './plex-jp.css?url'

export { plexSansUrl }

/**
 * Returns the self-hosted locale-specific IBM Plex stylesheet URL for the
 * active document language. Latin IBM Plex Sans is always loaded at the root.
 */
export function localeFontStylesheet(lang: Lang): string | null {
  if (lang === 'zh-CN') return plexScUrl
  if (lang === 'ja') return plexJpUrl
  return null
}
