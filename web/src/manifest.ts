import manifestData from '../../data/manifest.json'
import type { Manifest } from './types'

export const manifest = manifestData as Manifest

export function sectionExists(sectionId: string): boolean {
  return manifest.routes.some((route) =>
    route.sections.some((section) => section.sectionId === sectionId),
  )
}

export function sectionRoute(sectionId: string): { route: string; page: string } {
  const separator = sectionId.indexOf('/')
  return {
    route: separator < 0 ? sectionId : sectionId.slice(0, separator),
    page: separator < 0 ? '' : sectionId.slice(separator + 1),
  }
}

export function routeEntry(routeId: string): string | undefined {
  return manifest.routes.find((route) => route.id === routeId)?.sections[0]?.sectionId
}
