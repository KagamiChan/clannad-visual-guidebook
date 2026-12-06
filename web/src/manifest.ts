import manifestData from '../../data/manifest.json'
import type { Manifest } from './types'

export const manifest = manifestData as Manifest

const MULTI_SECTION_SLUGS: Record<string, string> = {
  'public/1': 'apr-14',
  'public/2': 'apr-15',
  'public/3': 'apr-16',
  'public/5': 'apr-17',
  'public/7': 'apr-18',
  'public/10': 'apr-19',
  'public/12': 'apr-20',
  'public/13': 'apr-21',
  'public/15': 'apr-22',
  'public/18': 'apr-23',
  'public/21': 'apr-24',
  'public/23': 'apr-25',
  'public/23b': 'apr-26',
  'fuuko/43': 'main',
  'fuuko/46': 'endings',
  'events/24': 'heartbeat-high',
  'events/25': 'sunohara-joke',
  'events/30': '64hit',
  'events/32': 'yukine-spell',
  'events/33': 'gym-warehouse',
  'events/39': 'fake-girlfriend',
  'events/47': 'special-class',
  'events/48': 'fuko-master',
  'events/56': 'basketball',
  'after-story/62': 'main',
  'after-story/68': 'graduation',
}

const SLUG_TO_SECTION = new Map<string, string>()
for (const route of manifest.routes) {
  if (route.sections.length === 1) {
    SLUG_TO_SECTION.set(route.id, route.sections[0].sectionId)
  } else {
    for (const section of route.sections) {
      const slug = MULTI_SECTION_SLUGS[section.sectionId] ?? section.sectionId.split('/')[1]
      SLUG_TO_SECTION.set(`${route.id}/${slug}`, section.sectionId)
    }
  }
}

export function sectionExists(sectionId: string): boolean {
  return manifest.routes.some((route) =>
    route.sections.some((section) => section.sectionId === sectionId),
  )
}

export type SectionLinkTarget =
  | { to: '/guide/$route'; params: { route: string } }
  | { to: '/guide/$route/$page'; params: { route: string; page: string } }
  | { to: '/guide/$route/$page/$stage'; params: { route: string; page: string; stage: string } }

/**
 * Returns the canonical semantic TanStack Router link target for a sectionId:
 * - Single-section routes -> `/guide/$route` (e.g. `/guide/misae`)
 * - Multi-section routes  -> `/guide/$route/$page` (e.g. `/guide/public/apr-16`)
 */
export function sectionLink(sectionId: string): SectionLinkTarget {
  const route = manifest.routes.find((r) => r.sections.some((s) => s.sectionId === sectionId))
  if (route && route.sections.length === 1) {
    return { to: '/guide/$route', params: { route: route.id } }
  }
  const separator = sectionId.indexOf('/')
  const routeId = separator < 0 ? sectionId : sectionId.slice(0, separator)
  const slug = MULTI_SECTION_SLUGS[sectionId] ?? (separator < 0 ? '' : sectionId.slice(separator + 1))
  return { to: '/guide/$route/$page', params: { route: routeId, page: slug } }
}

export function stageLink(
  sectionId: string,
  stage: string,
): { to: '/guide/$route/$page/$stage'; params: { route: string; page: string; stage: string } } {
  const separator = sectionId.indexOf('/')
  const routeId = separator < 0 ? sectionId : sectionId.slice(0, separator)
  const slug = MULTI_SECTION_SLUGS[sectionId] ?? (separator < 0 ? '' : sectionId.slice(separator + 1))
  return { to: '/guide/$route/$page/$stage', params: { route: routeId, page: slug, stage } }
}

/**
 * Resolves a URL `(route, page?)` pair to a canonical `sectionId`.
 * Supports both semantic URLs and legacy numeric page URLs (marking `redirect: true`
 * when the URL should redirect to its canonical semantic path).
 */
export function resolveGuideUrl(
  routeId: string,
  page?: string,
): { sectionId: string; redirect: boolean } | null {
  const route = manifest.routes.find((r) => r.id === routeId)
  if (!route) return null

  if (!page) {
    const first = route.sections[0]?.sectionId
    if (!first) return null
    return { sectionId: first, redirect: route.sections.length > 1 }
  }

  const bySlug = SLUG_TO_SECTION.get(`${routeId}/${page}`)
  if (bySlug) {
    return { sectionId: bySlug, redirect: false }
  }

  // Legacy numeric page URLs (e.g. /guide/misae/26 or /guide/public/15)
  const legacyId = `${routeId}/${page}`
  if (sectionExists(legacyId)) {
    return { sectionId: legacyId, redirect: true }
  }
  return null
}

export function routeEntry(routeId: string): string | undefined {
  return manifest.routes.find((route) => route.id === routeId)?.sections[0]?.sectionId
}
