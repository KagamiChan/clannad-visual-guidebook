// Shared report construction and finding taxonomy for the offline
// guidebook <-> Formal IR verifier. Kept separate from the CLI so the fixture
// suite can construct reports directly without importing the executable.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { buildInitialDomains, buildIrScenes, normalizeIrScene, normalizeSerial } from './ir-model.ts'
import { prepareModel, runChecks } from './verify.ts'
import { runIrChecks } from './ir-checks.ts'
import { CONDITION_WITNESSES, OUTCOME_PILOT } from './witnesses.ts'
import type {
  BuildReportInput,
  BuildReportResult,
  Coverage,
  Finding,
  GuideMenu,
  GuideModel,
  GuidePage,
  GuideSection,
  IndexedIrDocument,
  JsonValue,
  ReportFinding,
  ReportSummary,
  Rule,
} from './types.ts'

export const RULES: Rule[] = [
  'MENU_BIJECTION',
  'UNREACHABLE_EDGE',
  'MISSING_GUIDE_EDGE',
  'INCOMPATIBLE_ENDING_MERGE',
  'POTENTIAL_DUPLICATE_ENDING',
  'CONDITION_REF',
]

export const LEVELS = ['ERROR', 'WARN', 'EVIDENCE_GAP', 'INFO']

function readJson<T = unknown>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T
}

function walkJson(dir: string): string[] {
  const files: string[] = []
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walkJson(file))
    else if (entry.name.endsWith('.json')) files.push(file)
  }
  return files
}

function loadGuide(dataRoot: string): { pages: GuidePage[]; sections: GuideSection[] } {
  const pagesDir = path.join(dataRoot, 'menus', 'pages')
  if (!fs.existsSync(pagesDir)) throw new Error(`guide menu pages are not readable: ${pagesDir}`)
  const pages = fs
    .readdirSync(pagesDir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson<GuidePage>(path.join(pagesDir, name)))
    .sort((a, b) => a.page - b.page)
  const sectionsDir = path.join(dataRoot, 'sections')
  if (!fs.existsSync(sectionsDir)) throw new Error(`guide sections are not readable: ${sectionsDir}`)
  const sections = walkJson(sectionsDir)
    .map((file) => readJson<GuideSection>(file))
    .sort((a, b) => String(a.sectionId).localeCompare(String(b.sectionId)))
  return { pages, sections }
}

function fileSha256(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function sectionForMenu(model: GuideModel, menu: GuideMenu): string | null {
  if (menu.sectionId) return menu.sectionId
  const parent = menu.parentId ? model.nodeById.get(menu.parentId) : null
  return parent?.sectionId || null
}

// ---- Rule 1 coverage (exact guide menu -> IR menu bijection) --------------

function guideMenuSerials(menu: GuideMenu): Array<string | null> {
  return [...(menu.choices || [])]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((choice) => (choice.serial == null ? null : normalizeSerial(choice.serial)))
}

function computeCoverage(
  model: GuideModel,
  ir: IndexedIrDocument,
  sectionFilter: Set<string> | null,
): Coverage {
  const liveMenus = model.liveMenus.filter((menu) => {
    if (!sectionFilter) return true
    const sectionId = sectionForMenu(model, menu)
    return sectionId ? sectionFilter.has(sectionId) : true
  })
  const unmatched = []
  let matched = 0
  for (const menu of liveMenus) {
    const site = `${menu.sceneKey}:${menu.menuLine}`
    const irMenus = ir.menuBySite.get(site) || []
    const guideSerials = guideMenuSerials(menu)
    const exact = irMenus.find((candidate) => {
      if (candidate.serials.length !== guideSerials.length) return false
      return candidate.serials.every((serial, index) => serial === guideSerials[index])
    })
    if (exact) {
      matched++
      continue
    }
    let reason = 'ir-menu-missing'
    if (guideSerials.some((serial) => serial == null)) reason = 'guide-choice-serial-missing'
    else if (irMenus.length) reason = 'serial-list-mismatch'
    unmatched.push({
      sectionId: sectionForMenu(model, menu),
      nodeId: menu.parentId || null,
      menuId: menu.id,
      scene: menu.sceneKey,
      line: menu.menuLine ?? 0,
      reason,
      guideSerials,
      irSerials: irMenus.length ? irMenus[0].serials : null,
      irMenuCount: irMenus.length,
    })
  }
  return { liveMenusMatched: matched, liveMenusTotal: liveMenus.length, unmatched }
}

// ---- Finding taxonomy -----------------------------------------------------

function startsWithAny(code: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => code.startsWith(prefix))
}

const MENU_CODES = new Set([
  'MENU_BIJECTION_MISMATCH',
  'MENU_CHOICE_COUNT_MISMATCH',
  'MENU_CHOICE_SERIAL_MISSING',
  'MENU_CHOICE_SERIAL_EXTRA',
  'MENU_CHOICE_INDEX_MISMATCH',
  'MENU_CHOICE_NOT_FANOUT',
  'MENU_SIBLING_SERIAL_CHAIN',
  'MENU_VARIANT_PAIR_NOT_FOUND',
  'MENU_BRANCH_INDEX_UNPROVEN',
])

const UNREACHABLE_CODES = new Set([
  'UNREACHABLE_EDGE',
  'GUIDE_EDGE_INFEASIBLE',
  'GUIDE_EDGE_FEASIBILITY_LIMIT',
  'GUIDE_EDGE_TRAVERSAL_INCOMPLETE',
  'GUIDE_EDGE_INTERVENING_MENU',
  'GUIDE_EDGE_CROSS_SECTION',
  'GUIDE_EDGE_CALL_CONTINUATION',
  'GUIDE_EDGE_SCENE_END',
])

const ENDING_MERGE_CODES = new Set([
  'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION',
  'MERGED_QUIT_DISTINCT_ENDING_WITNESS',
  'INCOMPATIBLE_ENDING_MERGE',
  'ENDING_TERMINAL_UNPROVEN',
  'ENDING_PRESENTATION_AMBIGUOUS',
  'ENDING_PRESENTATION_UNOBSERVED',
  'MERGED_RETRY_QUIT_ENDING_REVIEW',
  'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH',
  'ENDING_WITNESS_MATCH',
  'ENDING_WITNESS_VERIFIED',
  'ENDING_WITNESS_MISMATCH',
  'ENDING_WITNESS_MISSING',
  'ENDING_WITNESS_UNRESOLVED',
  'ENDING_ENTRY_UNANCHORED',
])

const CONDITION_CODES = new Set([
  'REF_TARGET_AMBIGUOUS_OCCURRENCE',
  'REF_TARGET_NOT_A_CHOICE',
  'REF_MENU_NOT_IN_IR',
  'REF_CHOICE_NOT_IN_IR',
  'REF_CHOICE_PAGE_SERIAL_STALE',
  'REF_CHOICE_VALUE_CONSUMED',
  'REF_CHOICE_OUTCOME_UNPROVEN',
  'REF_DEPENDENCE_PARTIAL',
  'REF_NO_DOWNSTREAM_GUARD',
  'INCLUDES_SKIPPED_CARD_SPECIFIC_UNPROVEN',
  'INCLUDES_SKIPPED_NO_BYPASS',
  'INCLUDES_SKIPPED_BYPASS_UNPROVEN',
  'INCLUDES_SKIPPED_BYPASS_VERIFIED',
  'INCLUDES_SKIPPED_OPPOSITE_ARM',
])

function ruleFor(code: string, detail: Finding): Rule {
  if (MENU_CODES.has(code)) return 'MENU_BIJECTION'
  if (ENDING_MERGE_CODES.has(code)) return 'INCOMPATIBLE_ENDING_MERGE'
  if (code === 'POTENTIAL_DUPLICATE_ENDING') return 'POTENTIAL_DUPLICATE_ENDING'
  if (UNREACHABLE_CODES.has(code)) return 'UNREACHABLE_EDGE'
  if (code.startsWith('CONDITION_WITNESS_')) return 'CONDITION_REF'
  if (code.startsWith('OUTCOME_PILOT_')) return 'CONDITION_REF'
  if (CONDITION_CODES.has(code)) return 'CONDITION_REF'
  if (code === 'MISSING_GUIDE_EDGE') {
    // Condition witnesses use the same code but are card/arm-specific.
    return detail.branch && !detail.menuId ? 'CONDITION_REF' : 'MISSING_GUIDE_EDGE'
  }
  if (
    startsWithAny(code, [
      'MISSING_FEASIBLE_SUCCESSOR',
      'SUCCESSOR_',
      'DYNAMIC_CHOICE_',
      'IR_MENU_',
      'MENU_',
      'DELAYED_DISPATCH_',
      'CROSS_OCCURRENCE_',
      'INTERVENING_NON_LIVE_MENU',
      'RETRY_TOPOLOGY_',
    ])
  ) {
    if (code.startsWith('MENU_') || code.startsWith('DYNAMIC_CHOICE_') || code.startsWith('IR_MENU_')) {
      return 'MENU_BIJECTION'
    }
    return 'MISSING_GUIDE_EDGE'
  }
  return 'MISSING_GUIDE_EDGE'
}

const MESSAGES: Record<string, string> = {
  MENU_BIJECTION_MISMATCH: 'guided live menu does not match the IR menu serial list',
  MENU_CHOICE_COUNT_MISMATCH: 'guide choice count differs from the IR menu serial list',
  MENU_CHOICE_SERIAL_MISSING: 'guide choice serial is absent from the IR menu',
  MENU_CHOICE_SERIAL_EXTRA: 'IR menu serial has no guide choice',
  MENU_CHOICE_INDEX_MISMATCH: 'guide choice index differs from the IR serial order',
  MENU_CHOICE_NOT_FANOUT: 'guide menu parent does not fan out directly to this choice',
  MENU_SIBLING_SERIAL_CHAIN: 'guide choices are chained instead of parallel siblings',
  MENU_VARIANT_PAIR_NOT_FOUND: 'declared menu variant serial pair is not in the IR scene',
  MENU_BRANCH_INDEX_UNPROVEN: 'guide choice index could not be proven from its serial',
  UNREACHABLE_EDGE: 'guide edge is not reachable from this choice in the IR',
  GUIDE_EDGE_INFEASIBLE: 'guard state makes this guide edge impossible in the IR',
  GUIDE_EDGE_FEASIBILITY_LIMIT: 'guide edge feasibility could not be proven within the evidence budget',
  GUIDE_EDGE_TRAVERSAL_INCOMPLETE: 'guide edge traversal stopped at an IR evidence gap',
  GUIDE_EDGE_INTERVENING_MENU: 'another live menu lies before the guide edge target',
  GUIDE_EDGE_CROSS_SECTION: 'guide edge target lives in another guide occurrence',
  MISSING_GUIDE_EDGE: 'state-aware feasible IR successor is absent from the guide graph',
  MISSING_FEASIBLE_SUCCESSOR: 'state-aware feasible IR successor is absent from the guide graph',
  SUCCESSOR_UNSUPPORTED_WITNESS: 'IR successor depends on unproven incoming or external state',
  SUCCESSOR_TRAVERSAL_INCOMPLETE: 'successor traversal stopped at an IR evidence gap',
  SUCCESSOR_NOT_DETERMINISTIC: 'some IR branch terminates before a unique next menu',
  SUCCESSOR_CALL_CONTINUATION: 'successor depends on a FARCALL continuation',
  AMBIGUOUS_SUCCESSOR_MENUS: 'multiple or retried first menus were reached',
  SUCCESSOR_FLAG_DEPENDENT: 'successor reachability depends on an unproven flag branch',
  SUCCESSOR_BLOCKED_BY_LIVE_MENU: 'another live menu blocks the direct successor path',
  CROSS_OCCURRENCE_SUCCESSOR: 'IR successor is only anchored on another guide occurrence',
  INTERVENING_NON_LIVE_MENU: 'IR reaches a menu site with no live guide witness',
  RETRY_TOPOLOGY_MISMATCH: 'the IR retries an earlier menu while the guide advances',
  DELAYED_DISPATCH_MODELED: 'selection dispatch is delayed; the state-aware walker models post-menu statements',
  IR_MENU_WITHOUT_LIVE_ANCHOR: 'IR menu has no live guide anchor',
  MERGED_QUIT_DISTINCT_ENDING_PRESENTATION: 'merged ending quits reach distinct script-backed presentations',
  MERGED_QUIT_DISTINCT_ENDING_WITNESS: 'merged ending quits carry distinct script-confirmed ending witnesses',
  INCOMPATIBLE_ENDING_MERGE: 'merged ending has distinct or contradictory terminal outcomes',
  ENDING_TERMINAL_UNPROVEN: 'merged ending could not be proven equivalent from anchored IR traces',
  ENDING_PRESENTATION_AMBIGUOUS: 'merged ending differs only before convergence and needs an ending anchor',
  ENDING_PRESENTATION_UNOBSERVED: 'merged ending sources have distinct return sites without narrative observations',
  MERGED_RETRY_QUIT_ENDING_REVIEW: 'merged retry/return quit needs a per-source ending boundary anchor',
  MERGED_QUIT_TERMINAL_SIGNATURE_MATCH: 'merged ending sources share one terminal presentation',
  ENDING_WITNESS_MATCH: 'merged ending sources share one verified ending witness',
  ENDING_WITNESS_VERIFIED: 'single ending entry witness is verified',
  ENDING_WITNESS_MISMATCH: 'edge ending witness does not match the IR narrative span',
  ENDING_WITNESS_MISSING: 'incoming ending edge has no ending witness',
  ENDING_WITNESS_UNRESOLVED: 'edge ending witness could not be resolved in the IR',
  ENDING_ENTRY_UNANCHORED: 'single ending entry has no ending witness',
  POTENTIAL_DUPLICATE_ENDING: 'separate ending merges share a proven terminal outcome',
  CONDITION_WITNESS_SITE_NOT_FOUND: 'condition witness line has no matching IR guard',
  CONDITION_WITNESS_SCENE_NOT_PARSED: 'condition witness scene is absent from the IR',
  CONDITION_WITNESS_BRANCH_UNRESOLVED: 'condition witness branch entry is unresolved in the IR',
  CONDITION_WITNESS_BRANCH_UNPROVEN: 'condition witness branch target is not reached in the IR',
  REF_TARGET_AMBIGUOUS_OCCURRENCE: 'conditionRef/choiceRef target has multiple live occurrences',
  REF_TARGET_NOT_A_CHOICE: 'conditionRef/choiceRef target does not resolve to one live menu',
  REF_MENU_NOT_IN_IR: 'referenced choice has no matching IR menu',
  REF_CHOICE_NOT_IN_IR: 'referenced choice index/serial is absent from the IR menu',
  REF_CHOICE_PAGE_SERIAL_STALE: 'page node serial differs from the matching live occurrence',
  REF_CHOICE_VALUE_CONSUMED: 'exact choice value is consumed by a reachable IR guard',
  REF_CHOICE_OUTCOME_UNPROVEN: 'referenced choice outcome is not proven consumed by an IR guard',
  REF_DEPENDENCE_PARTIAL: 'referenced menu only has a partial derived-register dependence',
  REF_NO_DOWNSTREAM_GUARD: 'referenced choice value is never consulted by a later IR guard',
  INCLUDES_SKIPPED_CARD_SPECIFIC_UNPROVEN: 'includesSkipped needs an exact choiceRef to be proven',
  INCLUDES_SKIPPED_NO_BYPASS: 'no IR path reaches the menu continuation without the menu',
  INCLUDES_SKIPPED_BYPASS_UNPROVEN: 'includesSkipped local bypass could not be proven',
  INCLUDES_SKIPPED_BYPASS_VERIFIED: 'includesSkipped bypass reaches the referenced choice arm',
  INCLUDES_SKIPPED_OPPOSITE_ARM: 'every includesSkipped bypass reaches the opposite choice arm',
}

function messageFor(code: string, detail: Finding): string {
  const base = MESSAGES[code] || code.toLowerCase().replaceAll('_', ' ')
  const reason = detail.reason ? ` (${detail.reason})` : ''
  return `${base}${reason}`
}

const GUIDE_NODE = /^p[0-9]+_box_[0-9]+_[0-9]+$/

function nodeIdFor(detail: Finding, model: GuideModel): string | null {
  if (detail.nodeId) return detail.nodeId
  if (typeof detail.from === 'string' && GUIDE_NODE.test(detail.from)) return detail.from
  if (typeof detail.choiceNode === 'string' && GUIDE_NODE.test(detail.choiceNode)) return detail.choiceNode
  if (typeof detail.witnessNodeId === 'string' && GUIDE_NODE.test(detail.witnessNodeId)) return detail.witnessNodeId
  if (detail.menuId) {
    const menu = model.liveMenus.find((item) => item.id === detail.menuId)
    if (menu?.parentId) return menu.parentId
  }
  if (detail.parentId) return detail.parentId
  if (Array.isArray(detail.to) && detail.to.length === 1) return detail.to[0] ?? null
  if (typeof detail.to === 'string' && GUIDE_NODE.test(detail.to)) return detail.to
  if (Array.isArray(detail.nodes) && detail.nodes.length === 1) {
    const nodeId = detail.nodes[0]
    return typeof nodeId === 'string' ? nodeId : null
  }
  return null
}

function sceneFor(detail: Finding, model: GuideModel): string | null {
  const raw = detail.scene || detail.targetScene || detail.witness?.scene || null
  if (raw) return normalizeIrScene(raw)
  if (detail.menuId) {
    const menu = model.liveMenus.find((item) => item.id === detail.menuId)
    if (menu) return menu.sceneKey
  }
  return null
}

function lineFor(detail: Finding): number | null {
  if (typeof detail.line === 'number' && Number.isInteger(detail.line)) return detail.line
  if (typeof detail.menuLine === 'number' && Number.isInteger(detail.menuLine)) return detail.menuLine
  return null
}

function sanitize(value: unknown, depth = 0): JsonValue {
  if (depth > 8) return '[max-depth]'
  if (value == null) return null
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return value.length > 240 ? `${value.slice(0, 240)}...` : value
  if (Array.isArray(value)) return value.slice(0, 48).map((item) => sanitize(item, depth + 1))
  if (value instanceof Map) return sanitize([...value.entries()], depth + 1)
  if (value instanceof Set) return [...value].map((item) => sanitize(item, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, JsonValue> = {}
    for (const [key, item] of Object.entries(value)) {
      if (key === 'sectionId' || key === 'level') continue
      out[key] = sanitize(item, depth + 1)
    }
    return out
  }
  return String(value)
}

function findingKey(finding: Finding): string {
  return JSON.stringify([
    finding.level,
    finding.code,
    finding.scene,
    finding.line,
    finding.nodeId,
    finding.menuId,
    finding.from,
    finding.to,
    finding.index,
    finding.serial,
    finding.targetScene,
    finding.targetLine,
    finding.reason,
  ])
}

function mergeFindings(
  legacy: Finding[],
  extra: Finding[],
  resolvedSuccessors = new Map<string, { complete: boolean; sites: string[] }>(),
): Finding[] {
  const provenSuccessors = new Set(
    extra
      .filter((finding) => finding.level === 'ERROR' && finding.code === 'MISSING_FEASIBLE_SUCCESSOR')
      .map((finding) => `${finding.menuId}:${finding.index}`),
  )
  const delayedMenus = new Set(
    extra.filter((finding) => finding.code === 'DELAYED_DISPATCH_MODELED').map((finding) => finding.menuId),
  )
  const stateResolved = (finding: Finding): boolean => {
    if (finding.level !== 'EVIDENCE_GAP') return false
    if (!['SUCCESSOR_FLAG_DEPENDENT', 'AMBIGUOUS_SUCCESSOR_MENUS', 'SUCCESSOR_NOT_DETERMINISTIC'].includes(finding.code)) {
      return false
    }
    const resolved = resolvedSuccessors.get(`${finding.menuId}:${finding.index}`)
    return resolved?.complete === true && resolved.sites.length === 1
  }
  const legacyKept = legacy.filter((finding) => {
    if (finding.level === 'EVIDENCE_GAP' && finding.code === 'MENU_DISPATCH_UNRESOLVED') {
      return !delayedMenus.has(finding.menuId)
    }
    if (finding.level !== 'EVIDENCE_GAP') return true
    if (stateResolved(finding)) return false
    if (
      !['SUCCESSOR_FLAG_DEPENDENT', 'AMBIGUOUS_SUCCESSOR_MENUS', 'SUCCESSOR_NOT_DETERMINISTIC'].includes(
        finding.code,
      )
    ) {
      return true
    }
    const key = `${finding.menuId}:${finding.index}`
    return !provenSuccessors.has(key)
  })
  const seen = new Set()
  const merged = []
  for (const finding of [...legacyKept, ...extra]) {
    const key = findingKey(finding)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(finding)
  }
  return merged
}

function shapeFinding(finding: Finding, model: GuideModel): ReportFinding {
  const rule = ruleFor(finding.code, finding)
  const nodeId = nodeIdFor(finding, model)
  const scene = sceneFor(finding, model)
  const line = lineFor(finding)
  return {
    level: LEVELS.includes(finding.level) ? finding.level : 'INFO',
    rule,
    sectionId: finding.sectionId || null,
    nodeId: nodeId || null,
    scene: scene || null,
    line,
    message: messageFor(finding.code, finding),
    witness: sanitize({ ...finding, code: finding.code }),
  }
}

function addCoverageFindings(merged: Finding[], coverage: Coverage): Finding[] {
  const extras: Finding[] = []
  for (const item of coverage.unmatched) {
    const hasError = merged.some(
      (finding) => finding.level === 'ERROR' && (finding.menuId === item.menuId || finding.nodeId === item.nodeId),
    )
    if (hasError) continue
    extras.push({
      level: 'ERROR',
      code: 'MENU_BIJECTION_MISMATCH',
      sectionId: item.sectionId,
      nodeId: item.nodeId,
      menuId: item.menuId,
      scene: item.scene,
      line: item.line,
      reason: item.reason,
      guideSerials: item.guideSerials,
      irSerials: item.irSerials,
      irMenuCount: item.irMenuCount,
    })
  }
  return [...merged, ...extras]
}

export function buildReport({ ir, irPath, dataRoot, section }: BuildReportInput): BuildReportResult {
  const { pages, sections } = loadGuide(dataRoot)
  if (section && !sections.some((doc) => doc.sectionId === section)) {
    return { error: `unknown section: ${section}` }
  }
  const sectionFilter = section ? new Set([section]) : null
  const sectionIds = new Set(sections.map((doc) => doc.sectionId))
  // Explicit real-build witnesses only apply to the guide root that owns their
  // section. Synthetic/alternate guide roots must not inherit them.
  const conditionWitnesses = CONDITION_WITNESSES.filter((witness) => sectionIds.has(witness.sectionId))
  const outcomePilot = OUTCOME_PILOT && sectionIds.has(OUTCOME_PILOT.sectionId) ? OUTCOME_PILOT : null
  const scenes = buildIrScenes(ir)
  const model = prepareModel({
    pages,
    sections,
    scenes,
    conditionWitnesses,
  })
  const legacy = runChecks(model, { section, outcomePilot })
  const irChecks = runIrChecks(model, ir, { pages, sections, section })
  const coverage = computeCoverage(model, ir, sectionFilter)
  const merged = addCoverageFindings(
    mergeFindings(legacy.findings, irChecks.findings, irChecks.resolvedSuccessors),
    coverage,
  )
  const findings = merged.map((finding) => shapeFinding(finding, model))
  const counts = { error: 0, warn: 0, evidenceGap: 0, info: 0 }
  const rules = Object.fromEntries(RULES.map((rule) => [rule, 0])) as ReportSummary['rules']
  const levels = Object.fromEntries(LEVELS.map((level) => [level, 0])) as ReportSummary['levels']
  for (const finding of findings) {
    levels[finding.level]++
    if (finding.level === 'ERROR') counts.error++
    else if (finding.level === 'WARN') counts.warn++
    else if (finding.level === 'EVIDENCE_GAP') counts.evidenceGap++
    else counts.info++
    rules[finding.rule] = (rules[finding.rule] || 0) + 1
  }
  return {
    report: {
      schemaVersion: 1,
      irSha256: fileSha256(irPath),
      counts,
      coverage,
      findings,
    },
    summary: {
      levels,
      rules,
      scenes: scenes.size,
      irMenus: ir.menus.length,
      irScenes: Object.keys(ir.scenes).length,
      guideSections: sections.length,
      guideMenus: model.allMenus.length,
      liveMenus: model.liveMenus.length,
      legacyStats: legacy.stats,
      irStats: irChecks.stats,
      domains: buildInitialDomains(ir).size,
    },
  }
}
