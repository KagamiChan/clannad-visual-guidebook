// IR-native verification rules layered on top of the existing data-driven
// checks in `verify.ts`.
//
//   Rule 1 (completeness half): every IR menu should be represented by a live
//   guide anchor; unanchored menus are reported (INFO), never guessed.
//   Rule 2: state-aware feasibility of guide edges (soundness) and of every
//   feasible first-menu successor (completeness), with call entry/return,
//   retries and guard refinement. Budget/opaque limits become EVIDENCE_GAP.
//   Rule 3: merged terminal quits are compared only from complete, single-
//   terminal IR traces anchored by real guide menu choices; otherwise gap.
//   Rule 4: conditionRef/choiceRef targets are resolved to IR menus, their
//   downstream guard consumption is proven with reaching definitions, and
//   `includesSkipped` is checked against a local CFG bypass.
//
// The IR does not contain dialogue, ending movies or guide-card coordinates,
// so any claim that needs those is reported as a gap instead of an ERROR.

import { registerName, buildInitialDomains, narrativeToken, matchEndingWitnessSpan } from './ir-model.ts'
import { stateAwareSuccessors, proveEdgeFeasible, resolveChoiceEntry, exploreSuccessors, findGuardEvidence } from './ir-search.ts'
import { dispatchEntry } from './build-cfg.ts'
import { buildDefUse, derivedWrites, findLocalBypass, guardRegisters, guardCompareValue, armRegionIndices } from './ir-def-use.ts'
import { normalizeSceneKey, hasPath, hasDirectGuidePath, traverse } from './verify.ts'
import type {
  AdaptedItem,
  ExprAst,
  Finding,
  FindingDetail,
  GuideChoice,
  GuideEdge,
  GuideMenu,
  GuideModel,
  GuidePage,
  GuidePageNode,
  ExploreOptions,
  GuardEvidenceResult,
  GuardRead,
  GuideSection,
  GuideSectionNode,
  IndexedIrDocument,
  NodeAnchor,
  NumericStats,
  Trace,
} from './types.ts'

interface GuideOccurrence {
  node: GuidePageNode | GuideSectionNode
  page?: number
  sectionId?: string
  source: 'page' | 'section'
}

interface MenuCandidate {
  key: string
  menu: GuideMenu
  index: number | null | undefined
  serial: string | number | null | undefined
}

interface MenuResolution {
  menu?: GuideMenu
  index?: number | null
  serial?: string | number | null
  pageSerial?: string | number | null
  ambiguous: MenuCandidate[] | null
}

interface TerminalPresentation {
  key: string
  terminal: import('./types.ts').TerminalFact
  narratives: PresentationFact[]
  allNarratives: PresentationFact[]
  lastMenuLine: number | null
  closingScene: string
  registers: Array<[string, number]>
}

interface TerminalSummary {
  complete: boolean
  reason: string | null
  presentation?: TerminalPresentation
  signature?: string
  narratives?: PresentationFact[]
  terminals?: Array<import('./types.ts').TerminalFact>
  registers?: Record<string, never>
  sites?: Array<{ scene: string; line: number }>
  presentations?: TerminalPresentation[]
}

interface TargetFact {
  line: number | string
  serial?: string | number | null
  asset?: string | null
}

interface NarrativeSource {
  sceneKey?: string
  presentation?: import('./types.ts').PresentationSpan | null
  narrative?: import('./types.ts').NarrativeSpan | null
}

interface PresentationFact {
  scene: string
  line: number
  endLine: number
  serials: Array<string | number>
  firstSerial: number | string | null
  lastSerial: number | string | null
  count: number | null
  kind?: string
  id?: string | null
  code?: string | null
  asset?: string | null
  token: string
}

function siteKey(sceneKey: string, line: number): string {
  return `${sceneKey}:${line}`
}

function irMenuKey(scene: unknown, line: number): string {
  return `${normalizeSceneKey(scene)}:${line}`
}

function menuTargets(
  model: GuideModel,
  choice: GuideChoice,
): Array<{ nodeId: string; anchor: NodeAnchor; menus: GuideMenu[] }> {
  if (!choice.nodeId) return []
  const seen = new Set<string>()
  const targets: Array<{ nodeId: string; anchor: NodeAnchor; menus: GuideMenu[] }> = []
  for (const nodeId of model.guideOut.get(choice.nodeId) || []) {
    for (const anchor of model.nodeAnchors.get(nodeId) || []) {
      if (anchor.kind !== 'menu-parent' && anchor.kind !== 'menu-choice') continue
      const menus = model.bySite.get(siteKey(anchor.sceneKey, anchor.line))?.menus || []
      for (const menu of menus) {
        if (seen.has(menu.id)) continue
        seen.add(menu.id)
        targets.push({ nodeId, anchor, menus: [menu] })
      }
    }
  }
  return targets
}

function sectionOfNode(model: GuideModel, nodeId: string): string | null {
  return model.nodeById.get(nodeId)?.sectionId || null
}

function sectionOfMenu(model: GuideModel, menu: GuideMenu): string | null {
  if (menu.sectionId) return menu.sectionId
  const parent = menu.parentId ? model.nodeById.get(menu.parentId) : null
  return parent?.sectionId || null
}

function collectGuideNodes(
  pages: GuidePage[] | undefined,
  sections: GuideSection[] | undefined,
): Map<string, GuideOccurrence[]> {
  const map = new Map<string, GuideOccurrence[]>()
  const add = (id: string, occurrence: GuideOccurrence): void => {
    if (!map.has(id)) map.set(id, [])
    map.get(id)?.push(occurrence)
  }
  for (const page of pages || []) {
    for (const [id, node] of Object.entries(page.nodes || {})) {
      add(id, { node: { ...node, id }, page: page.page, source: 'page' })
    }
  }
  for (const section of sections || []) {
    for (const node of section.nodes || []) {
      add(node.id, { node, sectionId: section.sectionId, source: 'section' })
    }
  }
  return map
}

// A card id can have multiple live occurrences (different menu lines/scenes)
// with different serials. Resolve the occurrence by the page node's index/serial
// first, then menuId, then the referenced section's pages. Ambiguity is a gap,
// not a stale-serial warning.
function menuForNode(
  model: GuideModel,
  guideNodes: Map<string, GuideOccurrence[]>,
  ref: { nodeId: string; sectionId?: string },
): MenuResolution | null {
  const nodeId = ref.nodeId
  const occurrences = guideNodes.get(nodeId) || []
  const candidates: MenuCandidate[] = []
  const add = (
    menu: GuideMenu | null | undefined,
    index: number | null | undefined,
    serial: string | number | null | undefined,
  ): void => {
    if (!menu) return
    const key = `${menu.id}:${index ?? 'parent'}`
    if (candidates.some((item) => item.key === key)) return
    candidates.push({ key, menu, index, serial })
  }
  for (const menu of model.allMenus) {
    const choice = menu.choices.find((item) => item.nodeId === nodeId)
    if (choice) {
      add(menu, choice.index, choice.serial)
    } else if (menu.parentId === nodeId) {
      add(menu, null, null)
    }
  }
  if (!candidates.length) return null
  if (candidates.length === 1) {
    const only = candidates[0]
    const pageNode = (occurrences.find((item) => item.node.menuId === only.menu.id)?.node ||
      occurrences[0]?.node) as GuidePageNode | undefined
    return {
      menu: only.menu,
      index: only.index ?? pageNode?.index ?? null,
      serial: only.serial,
      pageSerial: pageNode?.serial ?? null,
      ambiguous: null,
    }
  }
  const pageNodes = occurrences
    .filter((item) => item.source === 'page')
    .map((item) => item.node as GuidePageNode)
  const serials = new Set(pageNodes.map((node) => node.serial).filter(Boolean))
  const indexes = new Set(pageNodes.map((node) => node.index).filter((value) => value != null))
  let filtered = candidates
  if (serials.size) {
    const bySerial = filtered.filter((candidate) => serials.has(candidate.serial))
    if (bySerial.length) filtered = bySerial
  }
  if (indexes.size) {
    const byIndex = filtered.filter(
      (candidate) => candidate.index != null && indexes.has(candidate.index),
    )
    if (byIndex.length) filtered = byIndex
  }
  if (filtered.length === 1) {
    const only = filtered[0]
    const pageNode = pageNodes.find((node) => node.serial === only.serial) || pageNodes[0]
    return {
      menu: only.menu,
      index: only.index ?? pageNode?.index ?? null,
      serial: only.serial,
      pageSerial: pageNode?.serial ?? null,
      ambiguous: null,
    }
  }
  const menuIds = new Set(pageNodes.map((node) => node.menuId).filter(Boolean))
  const byMenuId = filtered.filter((candidate) => menuIds.has(candidate.menu.id))
  if (byMenuId.length === 1) {
    const only = byMenuId[0]
    const pageNode = pageNodes.find((node) => node.menuId === only.menu.id) || pageNodes[0]
    return {
      menu: only.menu,
      index: only.index ?? pageNode?.index ?? null,
      serial: only.serial,
      pageSerial: pageNode?.serial ?? null,
      ambiguous: null,
    }
  }
  const targetSection = ref.sectionId
    ? (model.sections || []).find((section) => section.sectionId === ref.sectionId)
    : null
  if (targetSection?.sourcePages?.length) {
    const pages = new Set(targetSection.sourcePages)
    const bySection = filtered.filter((candidate) => candidate.menu.page != null && pages.has(candidate.menu.page))
    if (bySection.length === 1) {
      const only = bySection[0]
      const pageNode = pageNodes.find((node) => node.serial === only.serial) || pageNodes[0]
      return {
        menu: only.menu,
        index: only.index ?? pageNode?.index ?? null,
        serial: only.serial,
        pageSerial: pageNode?.serial ?? null,
        ambiguous: null,
      }
    }
  }
  return {
    ambiguous: filtered.length ? filtered : candidates,
    pageSerial: pageNodes[0]?.serial ?? null,
  }
}

function narrativePresentationSpans(node: NarrativeSource): PresentationFact[] {
  if (node.presentation) {
    const span = node.presentation
    return [
      {
        scene: node.sceneKey ?? '',
        line: span.line,
        endLine: span.endLine,
        serials: span.serials || [],
        firstSerial: null,
        lastSerial: null,
        count: null,
        kind: span.kind || 'presentation',
        id: span.id ?? null,
        code: span.code ?? null,
        asset: span.asset ?? null,
        token: span.asset
          ? `asset:${span.asset}`
          : `${span.kind || 'presentation'}:${(span.serials || []).join(',') || span.id || span.code || span.line}`,
      },
    ]
  }
  const spans = node.narrative?.spans || (node.narrative ? [node.narrative] : [])
  return spans.map((span) => ({
    scene: node.sceneKey ?? '',
    line: span.line,
    endLine: span.endLine,
    serials: span.serials || [],
    firstSerial: span.firstSerial ?? null,
    lastSerial: span.lastSerial ?? null,
    count: span.count ?? null,
    token: narrativeToken(span),
  }))
}

function normalizeSerial(value: unknown): string {
  return String(value ?? '')
    .replace(/\D/g, '')
    .padStart(8, '0')
}

function targetMatchesItem(item: AdaptedItem, target: TargetFact): boolean {
  if (!item || item.kind !== 'effect') return false
  for (const span of narrativePresentationSpans(item)) {
    const at = Number(target.line)
    if (at < Number(span.line) || at > Number(span.endLine ?? span.line)) continue
    if (target.asset != null && String(span.asset ?? '') === String(target.asset)) return true
    if (target.serial != null && matchEndingWitnessSpan(span, target.line, target.serial) === 'match') {
      return true
    }
  }
  return false
}

function bodyHasTarget(body: AdaptedItem[] | null | undefined, target: TargetFact): boolean {
  for (const item of body || []) {
    if (targetMatchesItem(item, target)) return true
    if (item.kind === 'if') {
      for (const arm of item.arms || []) if (bodyHasTarget(arm.body, target)) return true
      if (bodyHasTarget(item.elseBody, target)) return true
    } else if (item.kind === 'switch') {
      for (const arm of item.arms || []) if (bodyHasTarget(arm.body, target)) return true
      if (bodyHasTarget(item.defaultBody, target)) return true
    }
  }
  return false
}

function findEnclosingGuard(
  body: AdaptedItem[] | null | undefined,
  target: TargetFact,
): { line: number; nodeLine: number; condAst: ExprAst | null; body: AdaptedItem[] } | null {
  let found: { line: number; nodeLine: number; condAst: ExprAst | null; body: AdaptedItem[] } | null = null
  for (const item of body || []) {
    if (item.kind === 'if') {
      for (const arm of item.arms || []) {
        if (!bodyHasTarget(arm.body, target)) continue
        const inner = findEnclosingGuard(arm.body, target)
        if (inner) found = inner
        else found = { line: arm.line, nodeLine: item.line, condAst: arm.condAst ?? null, body: arm.body }
      }
      if (bodyHasTarget(item.elseBody, target)) {
        const inner = findEnclosingGuard(item.elseBody, target)
        if (inner) found = inner
      }
    } else if (item.kind === 'switch') {
      for (const arm of item.arms || []) {
        if (!bodyHasTarget(arm.body, target)) continue
        const inner = findEnclosingGuard(arm.body, target)
        if (inner) found = inner
        else {
          found = {
            line: item.line,
            nodeLine: item.line,
            condAst: arm.label != null && item.exprAst
              ? { op: '==', left: item.exprAst, right: { op: 'lit', value: Number(arm.label) } }
              : null,
            body: arm.body,
          }
        }
      }
    }
  }
  return found
}

// Verify an edge-level endingWitness against the source option's actual,
// guard-consistent IR traces. Finding a line/serial pair in a path-insensitive
// union is not enough: the fact must be reachable from this exact choice under
// its assigned state, including guarded alternatives inside the terminal scene.
function verifyEndingWitness(
  model: GuideModel,
  edge: { id: string; from: string; endingWitness?: { scene: string; line: number; serial?: number | string | null; asset?: string | null } },
  options: { domains?: Map<string, Set<number>> | null; callersByScene?: Map<string, Array<{ sceneKey: string; id: number | null; label: string }>> } = {},
): {
  status: 'missing' | 'unresolved' | 'mismatch' | 'verified'
  reason?: string
  fact?: { scene: string; line: number; serial?: string; asset?: string }
  guard?: { scene: string; line: number; nodeLine: number } | null
  span?: PresentationFact
  assetSpan?: PresentationFact
  spans?: PresentationFact[]
  source?: string
  menuId?: string
  edgeId?: string
} {
  const witness = edge.endingWitness
  if (!witness) return { status: 'missing', reason: 'no-endingWitness' }
  const source = edge.from
  const choices = []
  for (const menu of model.liveMenus) {
    const choice = menu.choices.find((item) => item.nodeId === source)
    if (choice) choices.push({ menu, choice })
  }
  if (choices.length !== 1) {
    return { status: 'unresolved', reason: choices.length ? 'ambiguous-source-choice' : 'source-has-no-live-menu-choice' }
  }
  const { menu, choice } = choices[0]
  const adapted = model.scenes.get(menu.sceneKey)
  const scriptMenu = adapted?.scene.menus.find((item) => item.line === menu.menuLine)
  if (!adapted?.cfg || !scriptMenu) return { status: 'unresolved', reason: 'source-scene-or-menu-missing' }
  const menuNode = adapted.cfg.nodes[scriptMenu.cfgId ?? -1]
  const resolved = resolveChoiceEntry(model, menuNode, choice.index)
  if (resolved.entry == null) return { status: 'unresolved', reason: resolved.reason || 'dispatch-unresolved' }

  const sceneKey = normalizeSceneKey(witness.scene)
  const line = Number(witness.line)
  const serial = witness.serial != null ? normalizeSerial(witness.serial) : null
  const asset = witness.asset != null ? String(witness.asset) : null
  const fact = { scene: sceneKey, line, ...(serial != null ? { serial } : {}), ...(asset ? { asset } : {}) }
  if (serial == null && asset == null) {
    return {
      status: 'unresolved',
      reason: 'witness-line-only-cannot-prove-presentation-identity',
      fact,
      source,
      menuId: menu.id,
      edgeId: edge.id,
    }
  }

  // Guard context is descriptive; reachability is decided by the state-aware
  // traces below. These helpers operate on the adapted internal items.
  const witnessScene = model.scenes.get(sceneKey)
  const guard = witnessScene?.scene?.root?.body
    ? findEnclosingGuard(witnessScene.scene.root.body, {
        line,
        ...(asset ? { asset } : {}),
        ...(serial != null ? { serial } : {}),
      })
    : null
  const guardFact = guard
    ? { scene: sceneKey, line: guard.line, nodeLine: guard.nodeLine }
    : null

  const seed = new Map()
  if (scriptMenu.register) seed.set(registerName(scriptMenu.register), choice.index)
  const walk = exploreSuccessors(model, menu.sceneKey, resolved.entry, {
    stopAtMenu: false,
    seed,
    domains: options.domains,
  })
  const spansOf = (trace: Trace): PresentationFact[] =>
    (trace.path || []).flatMap((node) => narrativePresentationSpans(node))
  const supported = walk.traces.filter((trace) => trace.supported)
  const unsupported = walk.traces.filter((trace) => !trace.supported)

  let sawSupportedLine = false
  let sawUnsupportedLine = false
  let mismatchedSpan: PresentationFact | null = null
  let unresolvedSpan: PresentationFact | null = null
  for (const trace of supported) {
    const spans = spansOf(trace)
    const atLine = spans.filter(
      (span) =>
        span.scene === sceneKey &&
        Number(line) >= Number(span.line) &&
        Number(line) <= Number(span.endLine ?? span.line),
    )
    if (atLine.length) sawSupportedLine = true
    let serialSpan: PresentationFact | null = null
    if (serial != null) {
      for (const span of atLine) {
        const outcome = matchEndingWitnessSpan(span, line, serial)
        if (outcome === 'match') {
          serialSpan = span
          break
        }
        if (outcome === 'mismatch') mismatchedSpan = span
        else if (outcome === 'unresolved') unresolvedSpan = span
      }
    }
    const assetSpan = asset != null ? atLine.find((span) => String(span.asset ?? '') === asset) : null
    if (serial != null && asset != null) {
      if (serialSpan && assetSpan) {
        return {
          status: 'verified',
          fact,
          guard: guardFact,
          span: serialSpan,
          assetSpan,
          source,
          menuId: menu.id,
          edgeId: edge.id,
        }
      }
    } else if (serial != null) {
      if (serialSpan) {
        return { status: 'verified', fact, guard: guardFact, span: serialSpan, source, menuId: menu.id, edgeId: edge.id }
      }
    } else if (asset != null) {
      if (assetSpan) {
        return { status: 'verified', fact, guard: guardFact, span: assetSpan, source, menuId: menu.id, edgeId: edge.id }
      }
    } else if (atLine.length) {
      return { status: 'verified', fact, guard: guardFact, span: atLine[0], source, menuId: menu.id, edgeId: edge.id }
    }
  }
  for (const trace of unsupported) {
    const spans = spansOf(trace)
    if (
      spans.some(
        (span) => span.scene === sceneKey && Number(line) >= Number(span.line) && Number(line) <= Number(span.endLine ?? span.line),
      )
    ) {
      sawUnsupportedLine = true
    }
  }

  if (walk.budgetExceeded || walk.gaps.length) {
    return {
      status: 'unresolved',
      reason: walk.gaps[0]?.reason || 'terminal-traversal-budget-exceeded',
      fact,
      guard: guardFact,
      source,
      menuId: menu.id,
      edgeId: edge.id,
    }
  }
  if (sawSupportedLine) {
    if (unresolvedSpan) {
      return {
        status: 'unresolved',
        reason: 'no-exact-line-serial-pairing-in-span',
        fact,
        guard: guardFact,
        spans: [unresolvedSpan],
        source,
        menuId: menu.id,
        edgeId: edge.id,
      }
    }
    return {
      status: 'mismatch',
      reason: 'witness-fact-not-on-reachable-source-choice-path',
      fact,
      guard: guardFact,
      spans: mismatchedSpan ? [mismatchedSpan] : [],
      source,
      menuId: menu.id,
      edgeId: edge.id,
    }
  }
  if (walk.traces.some((trace) => trace.terminal.kind === 'return' && trace.terminal.external === true)) {
    return {
      status: 'unresolved',
      reason: 'unframed-return-caller-unknown',
      fact,
      guard: guardFact,
      source,
      menuId: menu.id,
      edgeId: edge.id,
    }
  }
  if (sawUnsupportedLine) {
    return {
      status: 'unresolved',
      reason: 'witness-fact-only-on-unsupported-state-path',
      fact,
      guard: guardFact,
      source,
      menuId: menu.id,
      edgeId: edge.id,
    }
  }
  return {
    status: 'mismatch',
    reason: 'witness-line-not-reachable-from-source-choice',
    fact,
    guard: guardFact,
    source,
    menuId: menu.id,
    edgeId: edge.id,
  }
}

function terminalPresentation(trace: Trace): TerminalPresentation {
  const path = trace.path || []
  let lastMenu = -1
  for (let index = 0; index < path.length; index++) {
    if (path[index].kind === 'menu') lastMenu = index
  }
  // The closing presentation is the part of the path inside the terminal scene
  // after the last menu. Early-dialogue differences in pre-scenes that
  // reconverge into a shared closing scene must not split an ending; differences
  // inside the closing scene (monologue or background) do.
  const terminalScene = trace.terminal.sceneKey
  let sceneStart = 0
  for (let index = 0; index < path.length; index++) {
    if (path[index].sceneKey === terminalScene) {
      sceneStart = index
      break
    }
  }
  const tail = path.slice(Math.max(lastMenu + 1, sceneStart))
  const narratives = tail.flatMap(narrativePresentationSpans)
  const allNarratives = path.flatMap(narrativePresentationSpans)
  const key = [
    trace.terminal.kind,
    trace.terminal.sceneKey,
    narratives.map((span) => span.token).join(';'),
  ].join('|')
  return {
    key,
    terminal: trace.terminal,
    narratives,
    allNarratives,
    lastMenuLine: lastMenu >= 0 ? path[lastMenu].line : null,
    closingScene: terminalScene,
    registers: trace.registers || [],
  }
}

function terminalSummaryForChoice(
  model: GuideModel,
  menu: GuideMenu,
  scriptIndex: number,
  domains: Map<string, Set<number>> | null | undefined,
): TerminalSummary {
  const adapted = model.scenes.get(menu.sceneKey)
  if (!adapted?.cfg) return { complete: false, reason: 'scene-not-parsed' }
  const scriptMenu = adapted.scene.menus.find((item) => item.line === menu.menuLine)
  if (!scriptMenu) return { complete: false, reason: 'menu-site-not-found' }
  const menuNode = adapted.cfg.nodes[scriptMenu.cfgId ?? -1]
  const resolved = resolveChoiceEntry(model, menuNode, scriptIndex)
  if (resolved.entry == null) return { complete: false, reason: resolved.reason || 'dispatch-unresolved' }
  const seed = new Map()
  if (scriptMenu.register) seed.set(registerName(scriptMenu.register), scriptIndex)
  const result = exploreSuccessors(model, menu.sceneKey, resolved.entry, {
    stopAtMenu: true,
    seed,
    domains,
  })
  if (result.budgetExceeded) return { complete: false, reason: 'terminal-traversal-budget-exceeded' }
  if (result.sites.size > 0) {
    return {
      complete: false,
      reason: 'intermediate-menu-before-terminal',
      sites: [...result.sites.values()].map((site) => ({ scene: site.sceneKey, line: site.line })).slice(0, 8),
    }
  }
  if (result.gaps.length) return { complete: false, reason: result.gaps[0].reason }
  if (!result.traces.length) return { complete: false, reason: 'no-terminal-reached' }
  if (result.unsupportedBranches || result.traces.some((trace) => !trace.supported)) {
    return { complete: false, reason: 'incoming-state-or-external-value-not-proven' }
  }
  const presentations = new Map()
  for (const trace of result.traces) {
    const presentation = terminalPresentation(trace)
    if (!presentations.has(presentation.key)) presentations.set(presentation.key, presentation)
  }
  if (presentations.size !== 1) {
    return {
      complete: false,
      reason: 'multiple-terminal-presentations',
      presentations: [...presentations.values()],
    }
  }
  const presentation = [...presentations.values()][0]
  return {
    complete: true,
    presentation,
    signature: presentation.key,
    narratives: presentation.narratives,
    terminals: result.terminals,
    registers: {},
    reason: null,
  }
}

function nearestAnchoredChoices(
  model: GuideModel,
  section: string,
  quitId: string,
  limit = 4000,
): Array<{ nodeId: string; menu: GuideMenu; choiceIndex: number | null; direct: boolean }> {
  const seen = new Set([quitId])
  let frontier = [...(model.guideIn.get(quitId) || [])]
  const anchors: Array<{ nodeId: string; menu: GuideMenu; choiceIndex: number | null; direct: boolean }> = []
  let steps = 0
  while (frontier.length && steps++ < limit) {
    const next = []
    for (const id of frontier) {
      if (seen.has(id)) continue
      seen.add(id)
      const menus = model.liveMenus.filter(
        (menu) => menu.parentId === id || menu.choices.some((choice) => choice.nodeId === id),
      )
      if (menus.length) {
        for (const menu of menus) {
          const knownChoices = menu.choices.filter(
            (choice) => choice.nodeId != null && seen.has(choice.nodeId),
          )
          if (knownChoices.length) {
            for (const item of knownChoices) {
              if (!item.nodeId) continue
              anchors.push({ nodeId: item.nodeId, menu, choiceIndex: item.index, direct: item.nodeId === quitId })
            }
            continue
          }
          const choice = menu.choices.find((item) => item.nodeId === id)
          if (choice) {
            anchors.push({ nodeId: id, menu, choiceIndex: choice.index, direct: id === quitId })
          } else if (menu.parentId === id) {
            for (const item of menu.choices) {
              if (!item.nodeId) continue
              anchors.push({ nodeId: item.nodeId, menu, choiceIndex: item.index, direct: false })
            }
          }
        }
        continue
      }
      for (const pred of model.guideIn.get(id) || []) {
        const predSection = sectionOfNode(model, pred)
        if (section && predSection && predSection !== section) continue
        next.push(pred)
      }
    }
    frontier = next
  }
  return anchors
}

export function runIrChecks(
  model: GuideModel,
  ir: IndexedIrDocument,
  options: { pages?: GuidePage[]; sections?: GuideSection[]; section?: string | null } = {},
): { stats: NumericStats; findings: Finding[]; resolvedSuccessors: Map<string, { complete: boolean; sites: string[] }> } {
  const pages = options.pages || model.pages || []
  const sections = options.sections || model.sections || []
  const sectionFilter = options.section ? new Set([options.section]) : null
  const guideNodes = collectGuideNodes(pages, sections)
  const findings: Finding[] = []
  const finding = (level: Finding['level'], code: string, detail: FindingDetail = {}): void => {
    const detailSection =
      detail.sectionId ??
      (detail.menuId
        ? sectionOfMenu(model, model.liveMenus.find((m) => m.id === detail.menuId) as GuideMenu)
        : null)
    findings.push({ level, code, ...detail, sectionId: detailSection ?? detail.sectionId ?? null })
  }
  const stats: NumericStats = {
    ir: {
      scenes: Object.keys(ir.scenes || {}).length,
      menus: (ir.menus || []).length,
      liveAnchored: 0,
      unanchored: 0,
    },
    feasibility: {
      choices: 0,
      searched: 0,
      guideEdges: 0,
      guideEdgesFeasible: 0,
      guideEdgesInfeasible: 0,
      feasibleSites: 0,
      anchoredSites: 0,
      missingSites: 0,
      unsupportedSites: 0,
      budget: 0,
      incomplete: 0,
    },
    outcomes: {
      quits: 0,
      merged: 0,
      signatureMatch: 0,
      signatureDivergence: 0,
      distinctPresentationErrors: 0,
      presentationAmbiguous: 0,
      presentationUnobserved: 0,
      retryQuitReview: 0,
      gaps: 0,
      duplicates: 0,
    },
    endingWitness: {
      edges: 0,
      verified: 0,
      singletonVerified: 0,
      match: 0,
      distinctErrors: 0,
      missing: 0,
      mismatched: 0,
      unresolved: 0,
      unanchoredEntries: 0,
    },
    refs: {
      conditionRefs: 0,
      choiceRefs: 0,
      resolved: 0,
      irMenuResolved: 0,
      downstreamGuards: 0,
      cardSpecificVerified: 0,
      choiceValueConsumed: 0,
      choiceValueReads: 0,
      includesSkipped: 0,
      bypassVerified: 0,
      oppositeArmErrors: 0,
      gaps: 0,
      errors: 0,
    },
  }

  const inScope = (sectionId: string | null): boolean => !sectionFilter || (sectionId != null && sectionFilter.has(sectionId))
  const domains = buildInitialDomains(ir)
  const callersByScene = new Map<string, Array<{ sceneKey: string; id: number | null; label: string }>>()
  for (const [sceneKey, adapted] of model.scenes) {
    if (!adapted?.cfg) continue
    for (const node of adapted.cfg.nodes) {
      if (node.kind !== 'farcall' || !node.scene) continue
      const target = normalizeSceneKey(node.scene)
      if (!callersByScene.has(target)) callersByScene.set(target, [])
      callersByScene.get(target)?.push({ sceneKey, id: node.succ[0] ?? null, label: node.label || 'Z00' })
    }
  }
  const delayedDispatch = new Set<string>()
  const resolvedSuccessors = new Map<string, { complete: boolean; sites: string[] }>()

  // ---- Rule 1: menu bijection completeness (guide -> IR already exists) ----
  const anchoredIr = new Set()
  for (const menu of model.liveMenus) {
    if (!inScope(sectionOfMenu(model, menu))) continue
    const adapted = model.scenes.get(menu.sceneKey)
    const scriptMenu = adapted?.scene.menus.find((item) => item.line === menu.menuLine)
    if (scriptMenu) {
      anchoredIr.add(irMenuKey(menu.sceneKey, menu.menuLine ?? 0))
      stats.ir.liveAnchored++
    }
  }
  for (const menu of ir.menus || []) {
    const key = irMenuKey(menu.scene, menu.line)
    if (anchoredIr.has(key)) continue
    stats.ir.unanchored++
    const live = model.bySite.get(siteKey(normalizeSceneKey(menu.scene), menu.line))
    if (live) continue
    // Unanchored IR menus cannot be attributed to one guide section.
    if (sectionFilter) continue
    finding('INFO', 'IR_MENU_WITHOUT_LIVE_ANCHOR', {
      scene: normalizeSceneKey(menu.scene),
      line: menu.line,
      kind: menu.kind,
      choices: menu.choices?.length || 0,
      reason: 'menu-exists-in-ir-but-has-no-live-guide-anchor',
    })
  }

  // ---- Rule 2: state-aware feasibility, both directions ----
  for (const menu of model.liveMenus) {
    const sectionId = sectionOfMenu(model, menu)
    if (!inScope(sectionId)) continue
    const adapted = model.scenes.get(menu.sceneKey)
    if (!adapted) continue
    const scriptMenu = adapted.scene.menus.find((item) => item.line === menu.menuLine)
    if (!scriptMenu) continue
    const menuNode = adapted.cfg.nodes[scriptMenu.cfgId ?? -1]
    for (const choice of menu.choices) {
      if (!choice.nodeId) continue
      const verified = menu.choiceVerification?.get(choice)
      if (!verified?.proven) continue
      const resolved = resolveChoiceEntry(model, menuNode, verified.scriptIndex ?? 0)
      const entry = resolved.entry
      if (entry == null) continue
      if (resolved.delayed) delayedDispatch.add(menu.id)
      stats.feasibility.choices++
      const seed = new Map()
      if (scriptMenu.register) seed.set(registerName(scriptMenu.register), verified.scriptIndex)
      const explored = stateAwareSuccessors(model, menu.sceneKey, entry, { seed, domains })
      resolvedSuccessors.set(`${menu.id}:${choice.index}`, {
        complete: explored.complete === true && explored.budgetExceeded !== true,
        sites: [...explored.sites.entries()]
          .filter(([_siteKey, site]) => site.supported && !(site.sceneKey === menu.sceneKey && site.line === menu.menuLine))
          .map(([siteKey]) => siteKey),
      })
      stats.feasibility.searched++
      if (explored.budgetExceeded) stats.feasibility.budget++
      if (!explored.complete) stats.feasibility.incomplete++
      stats.feasibility.feasibleSites += explored.sites.size

      // Direction 1 (soundness): every guide edge to an anchored menu must be
      // feasible. Path-insensitive reachability is checked by the legacy rules;
      // here a guard contradiction upgrades "reached" to "infeasible".
      for (const target of menuTargets(model, choice)) {
        for (const targetMenu of target.menus) {
          if (targetMenu.sceneKey === menu.sceneKey && targetMenu.menuLine === menu.menuLine) continue
          stats.feasibility.guideEdges++
          const targetSite = siteKey(targetMenu.sceneKey, targetMenu.menuLine ?? 0)
          const witness = explored.sites.get(targetSite)
          if (witness?.supported) {
            stats.feasibility.guideEdgesFeasible++
            continue
          }
          const proof = proveEdgeFeasible(
            model,
            menu.sceneKey,
            entry,
            { sceneKey: targetMenu.sceneKey, line: targetMenu.menuLine ?? 0 },
            { seed, domains },
          )
          if (proof.status === 'feasible') {
            stats.feasibility.guideEdgesFeasible++
            continue
          }
          if (proof.status === 'infeasible') {
            // Only claim an error when the path-insensitive walk did reach the
            // target: otherwise the legacy UNREACHABLE_EDGE rule owns it.
            const legacy = traverse(model, menu.sceneKey, entry)
            const reached = legacy.menus.some(
              (item) => item.sceneKey === targetMenu.sceneKey && item.line === targetMenu.menuLine,
            )
            if (reached) {
              stats.feasibility.guideEdgesInfeasible++
              finding('ERROR', 'GUIDE_EDGE_INFEASIBLE', {
                menuId: menu.id,
                sectionId,
                from: choice.nodeId,
                to: target.nodeId,
                scene: menu.scene,
                line: menu.menuLine,
                index: choice.index,
                targetScene: targetMenu.scene,
                targetLine: targetMenu.menuLine,
                reason: 'guard-state-makes-guide-edge-impossible',
              })
            }
            continue
          }
          finding('EVIDENCE_GAP', 'GUIDE_EDGE_FEASIBILITY_LIMIT', {
            menuId: menu.id,
            sectionId,
            from: choice.nodeId,
            to: target.nodeId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetScene: targetMenu.scene,
            targetLine: targetMenu.menuLine,
            reason:
              proof.status === 'budget'
                ? 'guarded-search-budget'
                : proof.status === 'unsupported'
                  ? 'unsupported-values-or-call-effects'
                  : 'guarded-search-incomplete',
          })
        }
      }

      // Direction 2 (completeness): every feasible first-menu successor that is
      // anchored in this guide must be present in the guide graph.
      for (const [key, site] of explored.sites) {
        if (site.sceneKey === menu.sceneKey && site.line === menu.menuLine) continue
        const targetMenus = model.bySite.get(key)?.menus || []
        if (!targetMenus.length) continue
        if (!site.supported) {
          stats.feasibility.unsupportedSites++
          finding('EVIDENCE_GAP', 'SUCCESSOR_UNSUPPORTED_WITNESS', {
            menuId: menu.id,
            sectionId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetScene: site.sceneKey,
            targetLine: site.line,
            reason: 'incoming-state-or-external-value-not-proven',
          })
          continue
        }
        stats.feasibility.anchoredSites++
        const targetSections = new Set<string>(
          targetMenus
            .map((targetMenu) => sectionOfMenu(model, targetMenu))
            .filter((sectionId): sectionId is string => Boolean(sectionId)),
        )
        const direct = targetMenus.map((targetMenu) => ({
          targetMenu,
          path: hasDirectGuidePath(model, choice.nodeId ?? '', targetMenu.parentId ?? ''),
        }))
        if (direct.some((item) => item.path.status === 'path')) continue
        if (hasPath(model, choice.nodeId, targetMenus[0]?.parentId ?? choice.nodeId)) continue
        if (targetMenus.every((targetMenu) => targetMenu.page !== menu.page)) {
          finding('EVIDENCE_GAP', 'CROSS_OCCURRENCE_SUCCESSOR', {
            menuId: menu.id,
            sectionId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetSite: key,
            reason: 'target-site-lives-on-another-guide-page',
          })
          continue
        }
        if (targetSections.size && (sectionId == null || !targetSections.has(sectionId))) {
          finding('EVIDENCE_GAP', 'CROSS_OCCURRENCE_SUCCESSOR', {
            menuId: menu.id,
            sectionId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetSite: key,
            reason: 'target-site-lives-in-another-guide-occurrence',
          })
          continue
        }
        const blockedEntry = direct.find((item) => item.path.status === 'blocked')
        if (blockedEntry && blockedEntry.path.status === 'blocked') {
          finding('EVIDENCE_GAP', 'SUCCESSOR_BLOCKED_BY_LIVE_MENU', {
            menuId: menu.id,
            sectionId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            from: choice.nodeId,
            to: blockedEntry.targetMenu.parentId,
            blockerNodeId: blockedEntry.path.blocker.nodeId,
            reason: 'another-live-menu-lies-before-proven-successor',
          })
          continue
        }
        if (site.sceneKey === menu.sceneKey && site.line < (menu.menuLine ?? 0)) {
          finding('WARN', 'RETRY_TOPOLOGY_MISMATCH', {
            menuId: menu.id,
            sectionId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetScene: site.sceneKey,
            targetLine: site.line,
            reason: 'script-retries-earlier-menu-guide-advances',
          })
          continue
        }
        stats.feasibility.missingSites++
        finding('ERROR', 'MISSING_FEASIBLE_SUCCESSOR', {
          menuId: menu.id,
          sectionId,
          from: choice.nodeId,
          to: targetMenus
            .map((targetMenu) => targetMenu.parentId)
            .filter((parentId): parentId is string => Boolean(parentId)),
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          targetScene: site.sceneKey,
          targetLine: site.line,
          guarded: site.guarded,
          calls: site.calls,
          pathLines: site.path.map((item) => `${item.sceneKey}:${item.line}`).slice(-12),
          reason: 'state-aware-feasible-successor-missing-from-guide',
        })
      }
    }
  }

  stats.ir.delayedDispatch = delayedDispatch.size
  for (const menuId of delayedDispatch) {
    const menu = model.liveMenus.find((item) => item.id === menuId)
    finding('INFO', 'DELAYED_DISPATCH_MODELED', {
      menuId,
      sectionId: menu ? sectionOfMenu(model, menu) : null,
      scene: menu?.scene || null,
      line: menu?.menuLine ?? null,
      reason: 'state-aware-walker-runs-statements-after-menu-with-selection-bound',
    })
  }

  // ---- Rule 3: terminal outcome equivalence from anchored traces ----
  const witnessHandled = new Set()
  for (const section of sections) {
    if (!inScope(section.sectionId)) continue
    const incomingEdges = new Map<string, GuideEdge[]>()
    for (const edge of section.edges || []) {
      if (!incomingEdges.has(edge.to)) incomingEdges.set(edge.to, [])
      incomingEdges.get(edge.to)?.push(edge)
    }
    // Edge-level ending witnesses are facts about the incoming transfer, not
    // about the destination node ID. They remain valid when a mutation remaps
    // endpoints or reuses the original shared node id.
    for (const [nodeId, edges] of incomingEdges) {
      const witnessed = edges.filter((edge) => edge.endingWitness)
      if (!witnessed.length) continue
      witnessHandled.add(nodeId)
      const node = (section.nodes || []).find((item) => item.id === nodeId)
      const verified = []
      let incomplete = false
      for (const edge of edges) {
        if (!edge.endingWitness) {
          if (edges.length < 2) continue
          stats.endingWitness.missing++
          incomplete = true
          finding('EVIDENCE_GAP', 'ENDING_WITNESS_MISSING', {
            sectionId: section.sectionId,
            nodeId,
            edgeId: edge.id,
            from: edge.from,
            reason: 'incoming-edge-has-no-endingWitness',
          })
          continue
        }
        stats.endingWitness.edges++
        const check = verifyEndingWitness(model, edge, { domains, callersByScene })
        if (check.status === 'verified') {
          stats.endingWitness.verified++
          verified.push({ edge, check })
        } else if (check.status === 'mismatch') {
          stats.endingWitness.mismatched++
          incomplete = true
          finding('ERROR', 'ENDING_WITNESS_MISMATCH', {
            sectionId: section.sectionId,
            nodeId,
            edgeId: edge.id,
            from: edge.from,
            menuId: check.menuId,
            witness: edge.endingWitness,
            reason: check.reason,
            spans: check.spans,
          })
        } else {
          stats.endingWitness.unresolved++
          incomplete = true
          finding('EVIDENCE_GAP', 'ENDING_WITNESS_UNRESOLVED', {
            sectionId: section.sectionId,
            nodeId,
            edgeId: edge.id,
            from: edge.from,
            menuId: check.menuId || null,
            witness: edge.endingWitness,
            reason: check.reason,
          })
        }
      }
      const facts = new Set(
        verified.map((item) => {
          const fact = item.check.fact
          return fact ? `${fact.scene}:${fact.line}:${fact.serial}:${fact.asset || ''}` : ''
        }),
      )
      if (edges.length < 2) {
        if (facts.size === 1 && !incomplete) {
          stats.endingWitness.singletonVerified++
          finding('INFO', 'ENDING_WITNESS_VERIFIED', {
            sectionId: section.sectionId,
            nodeId,
            nodeKind: node?.kind || null,
            edges: verified.map(({ edge, check }) => ({
              edgeId: edge.id,
              from: edge.from,
              menuId: check.menuId,
              fact: check.fact,
              span: check.span,
            })),
            reason: 'singleton-edge-ending-witness-verified',
          })
        }
        continue
      }
      if (facts.size > 1) {
        stats.endingWitness.distinctErrors++
        finding('ERROR', 'MERGED_QUIT_DISTINCT_ENDING_WITNESS', {
          sectionId: section.sectionId,
          nodeId,
          nodeKind: node?.kind || null,
          edges: verified.map(({ edge, check }) => ({
            edgeId: edge.id,
            from: edge.from,
            menuId: check.menuId,
            fact: check.fact,
            span: check.span,
          })),
          reason: 'incoming-edges-carry-distinct-script-confirmed-ending-witnesses',
          scope: 'must-be-separate-named-numbered-guide-nodes',
        })
        continue
      }
      if (facts.size === 1 && !incomplete) {
        stats.endingWitness.match++
        finding('INFO', 'ENDING_WITNESS_MATCH', {
          sectionId: section.sectionId,
          nodeId,
          nodeKind: node?.kind || null,
          edges: verified.map(({ edge, check }) => ({
            edgeId: edge.id,
            from: edge.from,
            menuId: check.menuId,
            fact: check.fact,
            span: check.span,
          })),
          reason: 'incoming-edges-carry-the-same-script-confirmed-ending-witness',
        })
      }
    }
    const jumpQuits = (section.nodes || []).filter(
      (node) =>
        node.kind === 'quit' &&
        node.jumps &&
        node.jumps.length &&
        (incomingEdges.get(node.id) || []).length > 1 &&
        !witnessHandled.has(node.id),
    )
    for (const quit of jumpQuits) {
      stats.outcomes.retryQuitReview++
      stats.outcomes.gaps++
      finding('EVIDENCE_GAP', 'MERGED_RETRY_QUIT_ENDING_REVIEW', {
        sectionId: section.sectionId,
        nodeId: quit.id,
        sources: (incomingEdges.get(quit.id) || []).map((edge) => edge.from),
        jumpTargets: (quit.jumps || []).map((jump) => jump.target || null),
        reason: 'merged-retry-quit-needs-per-source-ending-boundary-anchor',
        scope: 'could-be-distinct-local-game-overs-or-return-to-main-cards',
      })
    }
    // Split-ending data gives every separate quit its own incoming edge. When a
    // section carries ending witnesses, a single-incoming quit without one is an
    // explicit evidence gap rather than silently assumed equivalent.
    const sectionHasWitness = [...incomingEdges.values()].some((edges) =>
      edges.some((edge) => edge.endingWitness),
    )
    if (sectionHasWitness) {
      for (const node of section.nodes || []) {
        if (node.kind !== 'quit') continue
        const edges = incomingEdges.get(node.id) || []
        if (edges.length !== 1 || edges[0].endingWitness) continue
        stats.endingWitness.unanchoredEntries++
        finding('EVIDENCE_GAP', 'ENDING_ENTRY_UNANCHORED', {
          sectionId: section.sectionId,
          nodeId: node.id,
          edgeId: edges[0].id,
          from: edges[0].from,
          reason: 'single-ending-entry-has-no-endingWitness',
        })
      }
    }
    const quits = (section.nodes || []).filter(
      (node) => node.kind === 'quit' && !(node.jumps && node.jumps.length),
    )
    if (!quits.length) continue
    stats.outcomes.quits += quits.length
    const summaries: Array<{ quit: GuideSectionNode; signature: string }> = []
    for (const quit of quits) {
      const sources = (incomingEdges.get(quit.id) || []).map((edge) => edge.from)
      if (sources.length <= 1) continue
      stats.outcomes.merged++
      if (witnessHandled.has(quit.id)) continue
      const perSource: Array<
        TerminalSummary & {
          source: string
          anchor?: { menu: GuideMenu; choiceIndex: number | null; nodeId: string; direct: boolean }
        }
      > = []
      for (const source of sources) {
        const anchors = nearestAnchoredChoices(model, section.sectionId, source)
        const uniqueAnchors = [...new Map(
          anchors
            .filter((anchor) => anchor.choiceIndex != null)
            .map((anchor) => [`${anchor.menu.id}:${anchor.choiceIndex}`, anchor]),
        ).values()]
        if (uniqueAnchors.length !== 1) {
          perSource.push({
            source,
            complete: false,
            reason: uniqueAnchors.length ? 'ambiguous-anchored-choice-before-quit' : 'no-anchored-choice-before-quit',
          })
          continue
        }
        const anchor = uniqueAnchors[0]
        if (!anchor) continue
        const choice = anchor.menu.choices.find((item) => item.nodeId === anchor.nodeId)
        const verified = choice ? anchor.menu.choiceVerification?.get(choice) : undefined
        const scriptIndex =
          verified?.proven && verified.scriptIndex != null ? verified.scriptIndex : anchor.choiceIndex ?? 0
        const summary = terminalSummaryForChoice(model, anchor.menu, scriptIndex, domains)
        perSource.push({ source, anchor, ...summary })
      }
      const incomplete = perSource.find((item) => !item.complete)
      if (incomplete) {
        stats.outcomes.gaps++
        finding('EVIDENCE_GAP', 'ENDING_TERMINAL_UNPROVEN', {
          sectionId: section.sectionId,
          nodeId: quit.id,
          source: incomplete.source,
          reason: incomplete.reason,
          presentations: incomplete.presentations || undefined,
        })
        continue
      }
      const terminalScenes = new Set(
        perSource.map((item) => `${item.presentation?.terminal?.kind || '?'}:${item.presentation?.terminal?.sceneKey || '?'}`),
      )
      const terminalLines = new Set(
        perSource.map((item) => `${item.presentation?.terminal?.sceneKey || '?'}:${item.presentation?.terminal?.line ?? ''}`),
      )
      // The closing sequence is the narrative/staging tail after the last
      // player-visible menu. Earlier dialogue differences must not split an
      // ending; only differences in that tail (or the terminal scene) do.
      const closingSequences = perSource.map((item) =>
        JSON.stringify((item.presentation?.narratives || []).map((span) => span.token)),
      )
      const fullSequences = perSource.map((item) =>
        JSON.stringify((item.presentation?.allNarratives || []).map((span) => span.token)),
      )
      const sameClosing = closingSequences.every((sequence) => sequence === closingSequences[0])
      const sameFull = fullSequences.every((sequence) => sequence === fullSequences[0])
      const noClosingNarratives = closingSequences.every((sequence) => JSON.parse(sequence).length === 0)
      const sourceDetail = () =>
        perSource.map((item) => ({
          witnessNodeId: item.source,
          menuId: item.anchor?.menu?.id || null,
          scene: item.anchor?.menu?.scene || null,
          menuLine: item.anchor?.menu?.menuLine ?? null,
          choiceIndex: item.anchor?.choiceIndex ?? null,
          terminal: item.presentation?.terminal || null,
          lastMenuLine: item.presentation?.lastMenuLine ?? null,
          closing: item.presentation?.narratives || [],
          narrative: item.presentation?.allNarratives || [],
          outcomeRegisters: item.presentation?.registers || [],
        }))
      if (terminalScenes.size > 1) {
        stats.outcomes.distinctPresentationErrors++
        finding('ERROR', 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION', {
          sectionId: section.sectionId,
          nodeId: quit.id,
          sources: sourceDetail(),
          reason: 'merged-quit-sources-reach-distinct-terminal-scenes',
          scope: 'distinct-ending-presentations-must-be-separate-guide-nodes',
        })
        continue
      }
      if (terminalLines.size > 1 && noClosingNarratives) {
        stats.outcomes.presentationUnobserved++
        stats.outcomes.gaps++
        finding('EVIDENCE_GAP', 'ENDING_PRESENTATION_UNOBSERVED', {
          sectionId: section.sectionId,
          nodeId: quit.id,
          sources: perSource.map((item) => ({
            witnessNodeId: item.source,
            terminal: item.presentation?.terminal || null,
          })),
          reason: 'distinct-return-sites-without-narrative-observations',
        })
        continue
      }
      if (!sameClosing) {
        stats.outcomes.distinctPresentationErrors++
        finding('ERROR', 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION', {
          sectionId: section.sectionId,
          nodeId: quit.id,
          sources: sourceDetail(),
          reason: 'merged-quit-sources-have-distinct-closing-presentations',
          scope: 'distinct-ending-presentations-must-be-separate-guide-nodes',
        })
        continue
      }
      if (!sameFull) stats.outcomes.presentationAmbiguous++
      stats.outcomes.signatureMatch++
      const signature = `${[...terminalScenes][0]}|${closingSequences[0]}`
      summaries.push({ quit, signature })
      finding('INFO', 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH', {
        sectionId: section.sectionId,
        nodeId: quit.id,
        signature,
        sources: perSource.map((item) => item.source),
        narrativeEvidence: perSource.map((item) => ({
          witnessNodeId: item.source,
          terminal: item.presentation?.terminal || null,
          lastMenuLine: item.presentation?.lastMenuLine ?? null,
          spans: item.presentation?.allNarratives || [],
          registers: item.presentation?.registers || [],
          serials: (item.presentation?.allNarratives || []).flatMap((span) => span.serials || []).slice(0, 12),
        })),
        scope: 'same-terminal-presentation-sequence-per-editorial-rule',
      })
    }
    const bySignature = new Map()
    for (const item of summaries) {
      if (!bySignature.has(item.signature)) bySignature.set(item.signature, [])
      bySignature.get(item.signature).push(item.quit.id)
    }
    for (const [signature, nodeIds] of bySignature) {
      if (nodeIds.length < 2) continue
      stats.outcomes.duplicates++
      finding('WARN', 'POTENTIAL_DUPLICATE_ENDING', {
        sectionId: section.sectionId,
        nodes: nodeIds,
        signature,
        reason: 'separate-merges-share-proven-terminal-outcome',
      })
    }
  }

  // ---- Rule 4: conditionRef / choiceRef def-use and includesSkipped bypass ----
  interface GuardSite {
    scene: string
    nodeId: number
    line: number
    armIndex: number
    value: number | null
  }
  const allRefs: Array<{
    sectionId: string
    node: GuideSectionNode
    ref: { nodeId: string; sectionId?: string }
    kind: 'conditionRef' | 'choiceRef'
  }> = []
  for (const section of sections) {
    if (!inScope(section.sectionId)) continue
    for (const node of section.nodes || []) {
      if (node.conditionRef)
        allRefs.push({ sectionId: section.sectionId, node, ref: node.conditionRef, kind: 'conditionRef' })
      if (node.choiceRef)
        allRefs.push({ sectionId: section.sectionId, node, ref: node.choiceRef, kind: 'choiceRef' })
    }
  }
  let defUseIndex: Map<string, GuardSite[]> | null = null
  const defUseByScene = new Map<string, ReturnType<typeof buildDefUse>>()
  const getSceneDefUse = (sceneKey: string): ReturnType<typeof buildDefUse> => {
    const cached = defUseByScene.get(sceneKey)
    if (cached !== undefined) return cached
    const analysis = buildDefUse(model.scenes.get(sceneKey))
    defUseByScene.set(sceneKey, analysis)
    return analysis
  }
  const getGuardIndex = (): Map<string, GuardSite[]> => {
    if (defUseIndex) return defUseIndex
    const index = new Map<string, GuardSite[]>()
    defUseIndex = index
    for (const [sceneKey, adapted] of model.scenes) {
      if (!adapted?.cfg) continue
      for (const node of adapted.cfg.nodes) {
        if (node.kind !== 'if') continue
        ;(node.arms || []).forEach((arm, armIndex) => {
          for (const register of guardRegisters(arm.condAst)) {
            const key = registerName(register)
            if (!index.has(key)) index.set(key, [])
            index.get(key)?.push({
              scene: sceneKey,
              nodeId: node.id,
              line: arm.line,
              armIndex,
              value: guardCompareValue(arm.condAst, register),
            })
          }
        })
      }
    }
    return index
  }
  const guardEvidenceCache = new Map<string, GuardEvidenceResult>()
  const cachedGuardEvidence = (
    sceneKey: string,
    entry: number,
    inputs: ExploreOptions,
  ): GuardEvidenceResult => {
    const key = JSON.stringify({
      sceneKey,
      entry,
      seed: (inputs.seed instanceof Map ? [...inputs.seed] : Object.entries(inputs.seed || {})).sort((a, b) =>
        String(a[0]).localeCompare(String(b[0])),
      ),
      expected: [...(inputs.expected || new Map())].map(([register, defs]) => [register, defs]),
      defaults: (inputs.defaults instanceof Map ? [...inputs.defaults] : Object.entries(inputs.defaults || {})).sort(
        (a, b) => String(a[0]).localeCompare(String(b[0])),
      ),
      targets: (inputs.targets || [])
        .map((target) => [target.scene, target.line, target.register, target.value])
        .sort(),
      allowDefaults: inputs.allowDefaults === true,
      maxSteps: inputs.maxSteps ?? null,
      maxVisits: inputs.maxVisits ?? null,
      maxExternalReturns: inputs.maxExternalReturns ?? null,
    })
    const cached = guardEvidenceCache.get(key)
    if (cached) return cached
    const fresh = findGuardEvidence(model, sceneKey, entry, inputs)
    guardEvidenceCache.set(key, fresh)
    return fresh
  }
  for (const item of allRefs) {
    if (item.kind === 'conditionRef') stats.refs.conditionRefs++
    else stats.refs.choiceRefs++
    const resolved = menuForNode(model, guideNodes, item.ref)
    if (resolved?.ambiguous) {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_TARGET_AMBIGUOUS_OCCURRENCE', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        refSectionId: item.ref.sectionId,
        kind: item.kind,
        candidates: resolved.ambiguous.map((candidate) => ({
          menuId: candidate.menu.id,
          scene: candidate.menu.scene,
          line: candidate.menu.menuLine,
          index: candidate.index,
          serial: candidate.serial,
        })),
        reason: 'card-id-has-multiple-live-occurrences-and-evidence-does-not-choose-one',
      })
      continue
    }
    if (!resolved) {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_TARGET_NOT_A_CHOICE', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        refSectionId: item.ref.sectionId,
        kind: item.kind,
        reason: 'referenced-node-does-not-resolve-to-one-live-menu',
      })
      continue
    }
    stats.refs.resolved++
    const menu = resolved.menu
    if (!menu) {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_TARGET_NOT_A_CHOICE', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        refSectionId: item.ref.sectionId,
        kind: item.kind,
        reason: 'referenced-node-does-not-resolve-to-one-live-menu',
      })
      continue
    }
    const adapted = model.scenes.get(menu.sceneKey)
    if (!adapted) {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_MENU_NOT_IN_IR', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        kind: item.kind,
        reason: 'referenced-choice-has-no-ir-menu',
      })
      continue
    }
    const scriptMenu = adapted.scene.menus.find((entry) => entry.line === menu.menuLine)
    const irMenu = (ir.menus || []).find(
      (entry) => normalizeSceneKey(entry.scene) === menu.sceneKey && entry.line === menu.menuLine,
    )
    if (!scriptMenu || !irMenu) {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_MENU_NOT_IN_IR', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        kind: item.kind,
        reason: 'referenced-choice-has-no-ir-menu',
      })
      continue
    }
    stats.refs.irMenuResolved++

    // Specific option references must point at a real IR serial/index. The
    // menu's choice entry is canonical; a stale page-node serial is a warning,
    // not a choiceRef failure (the existing menu bijection owns that drift).
    if (resolved.index != null) {
      const irChoice = irMenu.choices.find((choice) => choice.index === resolved.index)
      if (!irChoice) {
        stats.refs.errors++
        finding('ERROR', 'REF_CHOICE_NOT_IN_IR', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          index: resolved.index,
          serial: resolved.serial,
          kind: item.kind,
          reason: 'guide-choice-index-missing-from-ir-menu',
        })
        continue
      }
      if (resolved.serial && irChoice.serial !== resolved.serial) {
        stats.refs.errors++
        finding('ERROR', 'REF_CHOICE_NOT_IN_IR', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          index: resolved.index,
          serial: resolved.serial,
          irSerial: irChoice.serial,
          kind: item.kind,
          reason: 'canonical-menu-choice-serial-missing-from-ir-menu',
        })
        continue
      }
      if (resolved.pageSerial && resolved.pageSerial !== resolved.serial) {
        finding('WARN', 'REF_CHOICE_PAGE_SERIAL_STALE', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          index: resolved.index,
          pageSerial: resolved.pageSerial,
          menuSerial: resolved.serial,
          irSerial: irChoice.serial,
          kind: item.kind,
          reason: 'page-node-serial-differs-from-any-matching-live-occurrence',
        })
      }
    }

    // Downstream consumption: derive registers from the referenced choice and
    // find guards elsewhere that read them. This proves a historical dependency
    // exists; it does not (and cannot) tie a guide condition card to one guard,
    // because the guide schema has no script anchor for condition cards.
    const menuNode = adapted.cfg.nodes[scriptMenu.cfgId ?? -1]
    const scriptIndex = resolved.index ?? 0
    const entry = resolveChoiceEntry(model, menuNode, scriptIndex).entry
    const armEntry = menuNode.dispatch?.kind ? dispatchEntry(menuNode, scriptIndex) : null
    const derived = derivedWrites(model, menu.sceneKey, scriptIndex, {
      menuNode,
      entryId: armEntry != null && armEntry !== -1 ? armEntry : entry,
    })
    const defUse = []
    const index = getGuardIndex()
    for (const register of derived.registers) {
      for (const site of index.get(register) || []) {
        defUse.push({
          scene: site.scene,
          nodeId: site.nodeId,
          line: site.line,
          armIndex: site.armIndex,
          register,
          value: site.value,
        })
      }
    }
    if (defUse.length) {
      stats.refs.downstreamGuards++
      const exact = resolved.index != null
      const expected = exact
        ? derived.registers
            .map((register) => ({
              register,
              value: derived.values[register],
              defs: derived.defs?.[register] || [],
            }))
            .filter((item) => item.value != null)
        : []
      if (exact) {
        const expectedMap = new Map(expected.map((want) => [want.register, want.defs]))
        const targets = defUse.filter((site) => site.value != null)
        const seed = new Map()
        if (scriptMenu.register) seed.set(registerName(scriptMenu.register), scriptIndex)
        const evidence = targets.length
          ? cachedGuardEvidence(menu.sceneKey, entry ?? 0, {
              seed,
              domains,
              targets,
              expected: expectedMap,
              callersByScene,
              maxSteps: 40000,
              maxVisits: 8,
              maxExternalReturns: 16,
            })
          : {
              matched: null,
              reads: [],
              complete: false,
              gaps: [],
              budgetExceeded: false,
              externalReturns: 0,
            }
        if (evidence.matched) {
          stats.refs.choiceValueConsumed++
          const guard = evidence.matched.target
          const reachAnalysis = getSceneDefUse(guard.scene)
          const reachingDefinitions = guard.nodeId != null
            ? (reachAnalysis?.reachingByRegister(guard.nodeId).get(guard.register) || []).map((def) => ({
                line: def.line,
                value: def.value,
                kind: def.kind,
              }))
            : []
          const inverseTargets = defUse.filter(
            (site) =>
              site.value != null &&
              expected.some((want) => want.register === site.register && want.value !== site.value),
          )
          let guardReads: GuardRead[] = []
          if (inverseTargets.length) {
            const inverse = cachedGuardEvidence(menu.sceneKey, entry ?? 0, {
              seed,
              domains,
              targets: inverseTargets,
              expected: expectedMap,
              callersByScene,
              maxSteps: 20000,
              maxVisits: 8,
              maxExternalReturns: 12,
            })
            guardReads = [
              ...new Map(
                (inverse.reads || []).map((read) => [
                  `${read.guard.scene}:${read.guard.line}:${read.guard.value}:${read.definition.line}`,
                  read,
                ]),
              ).values(),
            ].slice(0, 8)
            if (guardReads.length) stats.refs.choiceValueReads++
          }
          finding('INFO', 'REF_CHOICE_VALUE_CONSUMED', {
            sectionId: item.sectionId,
            nodeId: item.node.id,
            refNodeId: item.ref.nodeId,
            menuId: menu.id,
            scene: menu.scene,
            line: menu.menuLine,
            kind: item.kind,
            choiceIndex: resolved.index,
            derivedValues: expected,
            crossScene: guard.scene !== menu.sceneKey,
            definition: evidence.matched.definition,
            guard: { scene: guard.scene, line: guard.line, value: guard.value },
            reachingDefinitions,
            guardReads,
            evidencePath: evidence.matched.path.slice(-24).map((node) => `${node.sceneKey}:${node.line}`),
            scope: 'exact-choice-value-consumed-by-reachable-guard-not-condition-card',
          })
        } else {
          const reads = [
            ...new Map(
              (evidence.reads || []).map((read) => [
                `${read.guard.scene}:${read.guard.line}:${read.guard.value}:${read.definition.line}`,
                read,
              ]),
            ).values(),
          ]
          stats.refs.gaps++
          finding('EVIDENCE_GAP', 'REF_CHOICE_OUTCOME_UNPROVEN', {
            sectionId: item.sectionId,
            nodeId: item.node.id,
            refNodeId: item.ref.nodeId,
            menuId: menu.id,
            scene: menu.scene,
            line: menu.menuLine,
            kind: item.kind,
            choiceIndex: resolved.index,
            derivedValues: expected,
            reads: reads.slice(0, 8),
            externalReturns: evidence.externalReturns || 0,
            evidenceGaps: (evidence.gaps || []).slice(0, 6),
            reason:
              expected.length === 0
                ? 'no-unambiguous-choice-defined-value'
                : reads.length
                  ? 'reachable-guard-compares-a-different-value'
                  : evidence.budgetExceeded || !evidence.complete
                    ? 'cross-scene-evidence-incomplete'
                    : 'no-reachable-guard-reached-by-the-exact-choice-definition',
          })
        }
      } else {
        finding('INFO', 'REF_DEPENDENCE_PARTIAL', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          kind: item.kind,
          derivedRegisters: derived.registers,
          guards: defUse.slice(0, 6),
          scope: 'some-guard-reads-derived-slot-not-card-specific',
        })
      }
    } else {
      stats.refs.gaps++
      finding('EVIDENCE_GAP', 'REF_NO_DOWNSTREAM_GUARD', {
        sectionId: item.sectionId,
        nodeId: item.node.id,
        refNodeId: item.ref.nodeId,
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        kind: item.kind,
        derivedRegisters: derived.registers,
        reason: derived.complete ? 'choice-value-never-consulted' : 'derived-write-search-incomplete',
      })
    }

    if (item.node.includesSkipped === true) {
      stats.refs.includesSkipped++
      if (resolved.index == null) {
        stats.refs.gaps++
        finding('EVIDENCE_GAP', 'INCLUDES_SKIPPED_CARD_SPECIFIC_UNPROVEN', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          reason: 'reference-is-a-menu-parent-not-an-exact-choice',
        })
        continue
      }
      const bypass = findLocalBypass(adapted, menu.menuLine ?? 0)
      if (!bypass.bypass) {
        if (bypass.complete) {
          stats.refs.errors++
          finding('ERROR', 'INCLUDES_SKIPPED_NO_BYPASS', {
            sectionId: item.sectionId,
            nodeId: item.node.id,
            refNodeId: item.ref.nodeId,
            menuId: menu.id,
            scene: menu.scene,
            line: menu.menuLine,
            reason: 'no-ir-path-reaches-menu-continuation-without-the-menu',
          })
        } else {
          stats.refs.gaps++
          finding('EVIDENCE_GAP', 'INCLUDES_SKIPPED_BYPASS_UNPROVEN', {
            sectionId: item.sectionId,
            nodeId: item.node.id,
            refNodeId: item.ref.nodeId,
            menuId: menu.id,
            scene: menu.scene,
            line: menu.menuLine,
            reason: bypass.reason,
          })
        }
        continue
      }
      const analyzed = (bypass.entries || [entry]).map((entryId) => ({
        entry: entryId,
        arms: armRegionIndices(adapted, menu.menuLine ?? 0, entryId),
      }))
      const sameArm = analyzed.filter(
        (item2) => resolved.index != null && item2.arms.indices.includes(resolved.index),
      )
      const otherArm = analyzed.filter(
        (item2) =>
          item2.arms.known &&
          item2.arms.indices.length &&
          resolved.index != null &&
          !item2.arms.indices.includes(resolved.index),
      )
      if (sameArm.length) {
        stats.refs.bypassVerified++
        finding('INFO', 'INCLUDES_SKIPPED_BYPASS_VERIFIED', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          choiceIndex: resolved.index,
          bypassEntries: sameArm.map((item2) => ({ entry: item2.entry, arms: item2.arms.indices })),
          reason: 'bypass-reaches-the-referenced-choice-arm',
        })
      } else if (otherArm.length && analyzed.every((item2) => item2.arms.known && item2.arms.indices.length)) {
        stats.refs.errors++
        stats.refs.oppositeArmErrors++
        finding('ERROR', 'INCLUDES_SKIPPED_OPPOSITE_ARM', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          choiceIndex: resolved.index,
          bypassArms: otherArm.map((item2) => ({ entry: item2.entry, arms: item2.arms.indices })),
          reason: 'every-bypass-reaches-another-choice-arm',
        })
      } else {
        stats.refs.gaps++
        finding('EVIDENCE_GAP', 'INCLUDES_SKIPPED_CARD_SPECIFIC_UNPROVEN', {
          sectionId: item.sectionId,
          nodeId: item.node.id,
          refNodeId: item.ref.nodeId,
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          choiceIndex: resolved.index,
          bypassEntries: analyzed.map((item2) => ({ entry: item2.entry, arms: item2.arms.indices, known: item2.arms.known })),
          reason: 'bypass-arm-mapping-not-provable',
        })
      }
    }
  }

  return { stats, findings, resolvedSuccessors }
}
