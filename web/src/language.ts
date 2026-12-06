import { isLang, type Lang } from './i18n'

export const DEFAULT_LANG: Lang = 'zh-CN'

export function parseCookieHeader(header: string | null | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!key) continue
    try {
      cookies[key] = decodeURIComponent(value)
    } catch {
      cookies[key] = value
    }
  }
  return cookies
}

export function languageFromCookies(header: string | null | undefined): Lang {
  const stored = parseCookieHeader(header)['clannad:lang']
  return isLang(stored) ? stored : DEFAULT_LANG
}
