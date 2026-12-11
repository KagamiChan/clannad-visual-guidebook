export type Lang = 'zh-CN' | 'en' | 'ja'
export type LangKey = 'zh' | 'en' | 'ja'

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'zh-CN' || value === 'en' || value === 'ja'
}

export const DEFAULT_LANG: Lang = 'zh-CN'
export const LANGUAGE_COOKIE = 'clannad:lang'

const LANG_BY_KEY: Record<LangKey, Lang> = { zh: 'zh-CN', en: 'en', ja: 'ja' }

export function languageFromPrefix(prefix: string): Lang | undefined {
  if (Object.hasOwn(LANG_BY_KEY, prefix)) return LANG_BY_KEY[prefix as LangKey]
}

export function languageFromPath(pathname: string): Lang | undefined {
  return languageFromPrefix(pathname.split('/')[1])
}

export function preferredLanguage(cookie?: string | null, acceptLanguage?: string | null): Lang {
  const stored = cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(LANGUAGE_COOKIE + '='))
    ?.slice(LANGUAGE_COOKIE.length + 1)
    .trim()
  if (stored) {
    try {
      const lang = decodeURIComponent(stored)
      if (isLang(lang)) return lang
    } catch {
      // Ignore a malformed preference cookie.
    }
  }

  const preferences = (acceptLanguage ?? '').split(',').map((part) => {
    const [tag, weight = 'q=1'] = part.trim().split(';')
    const [language] = tag.toLowerCase().split('-')
    const quality = Number(weight.trim().match(/^q=(\d(?:\.\d*)?)$/i)?.[1])
    return { lang: languageFromPrefix(language), quality }
  })
  const best = preferences
    .filter(({ lang, quality }) => lang && quality > 0 && quality <= 1)
    .sort((a, b) => b.quality - a.quality)[0]
  return best?.lang ?? DEFAULT_LANG
}
