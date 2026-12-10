import manifestData from '../../data/manifest.json'
import type { Manifest } from './types'

export const manifest = manifestData as Manifest

export function sectionExists(sectionId: string): boolean {
  return manifest.routes.some((route) =>
    route.sections.some((section) => section.sectionId === sectionId),
  )
}

export type SectionLinkTarget =
  | { to: '/guide/$route'; params: { route: string } }
  | { to: '/guide/$route/$page'; params: { route: string; page: string } }

export function sectionLink(sectionId: string): SectionLinkTarget {
  const [route, page] = sectionId.split('/')
  return page
    ? { to: '/guide/$route/$page', params: { route, page } }
    : { to: '/guide/$route', params: { route } }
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
