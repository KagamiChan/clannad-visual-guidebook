import manifestData from '../../data/manifest.json'
import { LANG_KEY, type Lang, type LangKey } from './i18n'
import type { Manifest } from './types'

export const manifest = manifestData as Manifest

export function sectionExists(sectionId: string): boolean {
  return manifest.routes.some((route) =>
    route.sections.some((section) => section.sectionId === sectionId),
  )
}

export type SectionLinkTarget =
  | { to: '/$lang/guide/$route'; params: { lang: LangKey; route: string } }
  | { to: '/$lang/guide/$route/$page'; params: { lang: LangKey; route: string; page: string } }

export function sectionLink(sectionId: string, lang: Lang): SectionLinkTarget {
  const [route, page] = sectionId.split('/')
  return page
    ? { to: '/$lang/guide/$route/$page', params: { lang: LANG_KEY[lang], route, page } }
    : { to: '/$lang/guide/$route', params: { lang: LANG_KEY[lang], route } }
}

export function resolveGuideUrl(
  routeId: string,
  page?: string,
): { sectionId: string; redirect: boolean } | null {
  const sectionId = page ? routeId + '/' + page : routeEntry(routeId)
  if (!sectionId || !sectionExists(sectionId)) return null
  return { sectionId, redirect: !page && routeId !== sectionId }
}

export function routeEntry(routeId: string): string | undefined {
  return manifest.routes.find((route) => route.id === routeId)?.sections[0]?.sectionId
}
