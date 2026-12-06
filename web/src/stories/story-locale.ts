import { isLang, type Lang } from '../i18n'

export function storyLocale(globals: { locale?: unknown }): Lang {
  return typeof globals.locale === 'string' && isLang(globals.locale) ? globals.locale : 'zh-CN'
}
