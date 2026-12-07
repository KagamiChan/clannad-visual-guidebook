// Required-field guards shared by the canonical validator and its focused
// malformed-input regression. TypeScript made the old unchecked accesses look
// safe, so these checks keep missing manual/route fields a hard failure.

export type Check = (condition: unknown, message: string) => void

export interface ManualEntryFields {
  id?: string
  labelId?: unknown
  textId?: unknown
  jumps?: unknown
  comment?: unknown
}

export interface ManualFields {
  header?: { dateId?: unknown }
  contents?: unknown
  legendText?: unknown
  legendComments?: unknown
  credits?: { textId?: unknown }
}

export interface RouteSectionFields {
  sectionId?: string
  titleId?: unknown
}

export interface RouteFields {
  id?: string
  labelId?: unknown
  sections?: unknown
}

function entriesOf(value: unknown): ManualEntryFields[] {
  return Array.isArray(value) ? (value as ManualEntryFields[]) : []
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function checkManualRequiredFields(manual: ManualFields, check: Check): void {
  check(Array.isArray(manual.contents), 'manual.contents missing')
  check(Array.isArray(manual.legendText), 'manual.legendText missing')
  check(Array.isArray(manual.legendComments), 'manual.legendComments missing')
  if (manual.header)
    check(isText(manual.header.dateId), 'manual.header.dateId missing')
  for (const entry of entriesOf(manual.contents)) {
    check(isText(entry.labelId), `manual contents ${entry.id} labelId missing`)
    check(Array.isArray(entry.jumps), `manual contents ${entry.id} jumps missing`)
  }
  for (const entry of entriesOf(manual.legendText))
    check(isText(entry.textId), `manual legendText ${entry.id} textId missing`)
  for (const entry of entriesOf(manual.legendComments)) {
    check(isText(entry.textId), `manual legendComments ${entry.id} textId missing`)
    check(!!entry.comment, `manual legendComments ${entry.id} comment missing`)
  }
  if (manual.credits)
    check(isText(manual.credits.textId), 'manual.credits.textId missing')
}

export function checkRouteRequiredFields(
  routes: readonly RouteFields[] | undefined,
  check: Check,
): void {
  for (const route of routes ?? []) {
    const sections = Array.isArray(route.sections)
      ? (route.sections as RouteSectionFields[])
      : []
    for (const section of sections)
      check(
        isText(section.titleId) &&
          section.titleId === `section.${section.sectionId}.title`,
        `route ${route.id} section ${section.sectionId} titleId missing or mismatched`,
      )
  }
}

