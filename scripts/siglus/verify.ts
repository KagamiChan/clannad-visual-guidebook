// Core, read-only verification rules for the CLANNAD script consistency
// checker. All inputs are structural: parsed `.ss` scenes and guidebook JSON.
// Findings never contain game dialogue; only IDs, serials, scenes and lines.

import { END_ENTRY, dispatchEntry } from './build-cfg.ts'
import type {
  AdaptedMenu,
  AdaptedScene,
  CfgArm,
  ConditionWitness,
  Counts,
  ExprAst,
  Finding,
  FindingDetail,
  FindingSink,
  Gap,
  GuideChoice,
  GuideChoiceVerification,
  GuideMenu,
  GuideModel,
  GuidePage,
  GuideSection,
  GuideSectionNode,
  NodeAnchor,
  NumericStats,
  SiteMenuBucket,
  OutcomePilot,
  TraversalResult,
} from './types.ts'

export const LEVELS = ['ERROR', 'WARN', 'EVIDENCE_GAP', 'INFO'] as const

export function normalizeSceneKey(scene: unknown): string {
  return String(scene || '')
    .replace(/^seen/i, '')
    .replace(/\.ss$/i, '')
    .padStart(4, '0')
}

function siteKey(sceneKey: string, line: number): string {
  return `${sceneKey}:${line}`
}

function addToMapSet<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  if (!map.has(key)) map.set(key, new Set())
  map.get(key)?.add(value)
}

export function prepareModel({
  pages,
  sections,
  scenes,
  conditionWitnesses = [],
}: {
  pages?: GuidePage[]
  sections?: GuideSection[]
  scenes: Map<string, AdaptedScene> | Record<string, AdaptedScene>
  conditionWitnesses?: ConditionWitness[]
}): GuideModel {
  const pageDocs = pages || []
  const sectionDocs = sections || []
  const sceneMap =
    scenes instanceof Map ? scenes : new Map<string, AdaptedScene>(Object.entries(scenes || {}))

  const pageToSections = new Map<number, Set<string>>()
  const sectionById = new Map<string, GuideSection>()
  for (const section of sectionDocs) {
    sectionById.set(section.sectionId, section)
    for (const page of section.sourcePages || []) {
      if (!pageToSections.has(page)) pageToSections.set(page, new Set())
      pageToSections.get(page)?.add(section.sectionId)
    }
  }

  const allMenus: GuideMenu[] = []
  for (const pageDoc of pageDocs) {
    for (const menu of pageDoc.menus || []) {
      allMenus.push({
        ...menu,
        page: pageDoc.page,
        sceneKey: normalizeSceneKey(menu.scene),
        choices: [...(menu.choices || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)),
      })
    }
  }
  const liveMenus = allMenus.filter((menu) => menu.role === 'live-choice')

  // Guide graph: canonical section edges plus external jump targets.
  const nodeById = new Map<string, { node: GuideSectionNode; sectionId: string }>()
  const guideOut = new Map<string, Set<string>>()
  const guideIn = new Map<string, Set<string>>()
  for (const section of sectionDocs) {
    for (const node of section.nodes || []) {
      nodeById.set(node.id, { node, sectionId: section.sectionId })
    }
    for (const edge of section.edges || []) {
      addToMapSet(guideOut, edge.from, edge.to)
      addToMapSet(guideIn, edge.to, edge.from)
    }
  }
  for (const section of sectionDocs) {
    for (const node of section.nodes || []) {
      for (const jump of node.jumps || []) {
        const target = jump?.target?.nodeId
        if (target && nodeById.has(target)) {
          addToMapSet(guideOut, node.id, target)
          addToMapSet(guideIn, target, node.id)
        }
      }
    }
  }

  // Anchors derived from live menu witnesses, plus explicit plan witnesses.
  const nodeAnchors = new Map<string, NodeAnchor[]>()
  const bySite = new Map<string, SiteMenuBucket>()
  for (const menu of allMenus) {
    const direct = menu.parentId ? nodeById.get(menu.parentId)?.sectionId : undefined
    const pageSections = menu.page == null ? undefined : pageToSections.get(menu.page)
    menu.sectionId = direct || (pageSections ? [...pageSections][0] : null)
  }
  const addAnchor = (nodeId: string | null | undefined, anchor: NodeAnchor): void => {
    if (!nodeId) return
    if (!nodeAnchors.has(nodeId)) nodeAnchors.set(nodeId, [])
    nodeAnchors.get(nodeId)?.push(anchor)
  }
  for (const menu of liveMenus) {
    const key = siteKey(menu.sceneKey, menu.menuLine ?? 0)
    if (!bySite.has(key)) bySite.set(key, { sceneKey: menu.sceneKey, line: menu.menuLine ?? 0, menus: [] })
    bySite.get(key)?.menus.push(menu)
    addAnchor(menu.parentId, {
      kind: 'menu-parent',
      sceneKey: menu.sceneKey,
      line: menu.menuLine ?? 0,
      menuId: menu.id,
      role: menu.role,
    })
    for (const choice of menu.choices) {
      if (!choice.nodeId) continue
      addAnchor(choice.nodeId, {
        kind: 'menu-choice',
        sceneKey: menu.sceneKey,
        line: menu.menuLine ?? 0,
        index: choice.index,
        serial: choice.serial,
        menuId: menu.id,
        parentId: menu.parentId,
        role: menu.role,
      })
    }
  }
  for (const witness of conditionWitnesses) {
    addAnchor(witness.nodeId, {
      kind: 'condition',
      sceneKey: normalizeSceneKey(witness.scene),
      line: witness.line,
      witness,
    })
  }

  return {
    pages: pageDocs,
    sections: sectionDocs,
    sectionById,
    scenes: sceneMap,
    pageToSections,
    allMenus,
    liveMenus,
    nodeById,
    guideOut,
    guideIn,
    nodeAnchors,
    bySite,
    conditionWitnesses,
  }
}

function menuMatchFindings(
  menu: GuideMenu,
  scriptMenu: AdaptedMenu,
  finding: FindingSink,
): {
  matched: boolean
  dynamic: number
  unmatched: number
  verification: Map<GuideChoice, GuideChoiceVerification>
} {
  const guideChoices = menu.choices
  const entries = scriptMenu.entries
  const verification = new Map<GuideChoice, GuideChoiceVerification>()
  const mark = (choice: GuideChoice, result: GuideChoiceVerification): void => {
    verification.set(choice, result)
  }

  if (scriptMenu.type === 'SELMSG') {
    const guideSerials = guideChoices.filter((choice) => choice.serial).map((choice) => choice.serial)
    if (guideChoices.length !== entries.length) {
      for (const choice of guideChoices) {
        mark(choice, { proven: false, reason: 'choice-count-mismatch' })
      }
      finding('ERROR', 'MENU_CHOICE_COUNT_MISMATCH', {
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        guideCount: guideChoices.length,
        scriptCount: entries.length,
      })
      return { matched: false, dynamic: 0, unmatched: guideChoices.length, verification }
    }
    let matched = 0
    let unmatched = 0
    for (const choice of guideChoices) {
      const entry = entries.find((item) => item.serial === choice.serial)
      if (!entry) {
        unmatched++
        mark(choice, { proven: false, reason: 'serial-not-in-script' })
        finding('ERROR', 'MENU_CHOICE_SERIAL_MISSING', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          serial: choice.serial,
          index: choice.index,
        })
        continue
      }
      if (entry.index !== choice.index) {
        mark(choice, { proven: true, scriptIndex: entry.index, reason: 'serial-index-corrected' })
        finding('WARN', 'MENU_CHOICE_INDEX_MISMATCH', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          serial: choice.serial,
          guideIndex: choice.index,
          scriptIndex: entry.index,
          resolution: 'traverse-using-script-index',
        })
      } else {
        mark(choice, { proven: true, scriptIndex: entry.index, reason: 'serial-and-index' })
      }
      matched++
    }
    for (const entry of entries) {
      if (entry.serial && !guideSerials.includes(entry.serial)) {
        finding('ERROR', 'MENU_CHOICE_SERIAL_EXTRA', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          serial: entry.serial,
          index: entry.index,
        })
      }
    }
    return {
      matched: unmatched ? false : matched === guideChoices.length,
      dynamic: 0,
      unmatched,
      verification,
    }
  }

  // SELBTN / SEL: entries are usually dynamic labels. Match explicit serials
  // first, then align the remaining guide choices with dynamic entries by index.
  if (guideChoices.length !== entries.length) {
    for (const choice of guideChoices) {
      mark(choice, { proven: false, reason: 'dynamic-count-mismatch' })
    }
    finding('EVIDENCE_GAP', 'DYNAMIC_CHOICE_COUNT_MISMATCH', {
      menuId: menu.id,
      scene: menu.scene,
      line: menu.menuLine,
      guideCount: guideChoices.length,
      scriptCount: entries.length,
      reason: 'dynamic-menu-counts-differ',
    })
    return { matched: false, dynamic: 0, unmatched: guideChoices.length, verification }
  }
  let matched = 0
  let dynamic = 0
  let unmatched = 0
  for (const choice of guideChoices) {
    const serialEntry = entries.find((entry) => entry.serial && entry.serial === choice.serial)
    if (serialEntry) {
      if (serialEntry.index !== choice.index) {
        mark(choice, { proven: true, scriptIndex: serialEntry.index, reason: 'serial-index-corrected' })
        finding('WARN', 'DYNAMIC_CHOICE_INDEX_MISMATCH', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          serial: choice.serial,
          guideIndex: choice.index,
          scriptIndex: serialEntry.index,
          resolution: 'traverse-using-script-index',
        })
      } else {
        mark(choice, { proven: true, scriptIndex: serialEntry.index, reason: 'serial-and-index' })
      }
      matched++
      continue
    }
    const byIndex = entries.find((entry) => entry.index === choice.index)
    if (byIndex && byIndex.dynamic) {
      mark(choice, { proven: true, scriptIndex: byIndex.index, reason: 'dynamic-index' })
      dynamic++
      matched++
      continue
    }
    unmatched++
    mark(choice, {
      proven: false,
      reason: byIndex ? 'script-entry-is-static' : 'index-out-of-range',
    })
    finding('EVIDENCE_GAP', 'DYNAMIC_CHOICE_UNMATCHED', {
      menuId: menu.id,
      scene: menu.scene,
      line: menu.menuLine,
      serial: choice.serial,
      index: choice.index,
      reason: byIndex ? 'script-entry-is-static' : 'index-out-of-range',
    })
  }
  return { matched: matched === guideChoices.length, dynamic, unmatched, verification }
}

function variantFindings(
  menu: GuideMenu,
  scene: AdaptedScene | undefined,
  finding: FindingSink,
): { applicable: number; matched: number; unmatched: number } {
  if (!menu.variants) return { applicable: 0, matched: 0, unmatched: 0 }
  let matched = 0
  let unmatched = 0
  for (const variant of menu.variants) {
    const serials = variant.choices.map((choice) => choice.serial)
    const match = scene
      ? scene.scene.menus.find((candidate) => {
          const candidateSerials = candidate.entries.map((entry) => entry.serial)
          return (
            candidateSerials.length === serials.length &&
            candidateSerials.every((serial, index) => serial === serials[index])
          )
        })
      : null
    if (match) {
      matched++
    } else {
      unmatched++
      finding('EVIDENCE_GAP', 'MENU_VARIANT_PAIR_NOT_FOUND', {
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        variantId: variant.id,
        serials,
        reason: 'ordered-serial-pair-not-found-in-scene',
      })
    }
  }
  return { applicable: menu.variants.length, matched, unmatched }
}

function fanoutFindings(menu: GuideMenu, model: GuideModel, finding: FindingSink): {
  applicable: number
  failed: number
} {
  let applicable = 0
  let failed = 0
  const outgoing = model.guideOut
  for (const choice of menu.choices) {
    if (!choice.nodeId) continue
    applicable++
    if (menu.parentId == null || !outgoing.get(menu.parentId)?.has(choice.nodeId)) {
      failed++
      finding('ERROR', 'MENU_CHOICE_NOT_FANOUT', {
        menuId: menu.id,
        sectionId: sectionForMenu(model, menu),
        parentId: menu.parentId,
        nodeId: choice.nodeId,
        reason: 'parent-to-choice-edge-missing',
      })
    }
  }
  const siblings = menu.choices.filter((choice) => choice.nodeId)
  for (const a of siblings) {
    for (const b of siblings) {
      if (a.nodeId === b.nodeId) continue
      if (a.nodeId != null && b.nodeId != null && outgoing.get(a.nodeId)?.has(b.nodeId)) {
        failed++
        finding('ERROR', 'MENU_SIBLING_SERIAL_CHAIN', {
          menuId: menu.id,
          sectionId: sectionForMenu(model, menu),
          from: a.nodeId,
          to: b.nodeId,
          reason: 'sibling-option-edge',
        })
      }
    }
  }
  return { applicable, failed }
}

function sectionForMenu(model: GuideModel, menu: GuideMenu): string | null {
  if (menu.sectionId) return menu.sectionId
  const anchored = menu.parentId ? model.nodeById.get(menu.parentId) : null
  if (anchored) return anchored.sectionId
  return sectionForPage(model, menu.page)
}

function sectionForNode(model: GuideModel, nodeId: string): string | null {
  return model.nodeById.get(nodeId)?.sectionId || null
}

function sectionForPage(model: GuideModel, page: number | null | undefined): string | null {
  if (page == null) return null
  const ids = model.pageToSections.get(page)
  return ids ? [...ids][0] : null
}

export function hasPath(model: GuideModel, from: string, to: string, maxSteps = 50000): boolean {
  if (from === to) return true
  const stack = [from]
  const visited = new Set([from])
  let steps = 0
  while (stack.length) {
    const id = stack.pop()
    if (id == null) continue
    if (++steps > maxSteps) return false
    for (const next of model.guideOut.get(id) || []) {
      if (next === to) return true
      if (visited.has(next)) continue
      visited.add(next)
      stack.push(next)
    }
  }
  return false
}

// Direct successor proof: a guide path may pass through ordinary cards but must
// not pass through another live anchored menu before the target.
export function hasDirectGuidePath(
  model: GuideModel,
  from: string,
  to: string,
):
  | { status: 'path' }
  | { status: 'none' }
  | { status: 'blocked'; blocker: { nodeId: string; anchors: NodeAnchor[] } } {
  if (from === to) return { status: 'path' }
  const stack = [from]
  const visited = new Set([from])
  const reachCache = new Map<string, boolean>()
  let blocker: { nodeId: string; anchors: NodeAnchor[] } | null = null
  while (stack.length) {
    const id = stack.pop()
    if (id == null) continue
    for (const next of model.guideOut.get(id) || []) {
      if (next === to) return { status: 'path' }
      if (visited.has(next)) continue
      const anchors = (model.nodeAnchors.get(next) || []).filter(
        (anchor) => anchor.kind === 'menu-parent' || anchor.kind === 'menu-choice',
      )
      if (anchors.length) {
        let reachesTarget = reachCache.get(next)
        if (reachesTarget === undefined) {
          reachesTarget = hasPath(model, next, to)
          reachCache.set(next, reachesTarget)
        }
        if (reachesTarget && !blocker) blocker = { nodeId: next, anchors }
        continue
      }
      visited.add(next)
      stack.push(next)
    }
  }
  return blocker ? { status: 'blocked', blocker } : { status: 'none' }
}

export function traverse(
  model: GuideModel,
  sceneKey: string,
  startId: number | null,
  options: {
    stopAtMenu?: boolean
    maxSteps?: number
    stopScenes?: Set<string> | null
    stopLines?: Set<number> | null
  } = {},
): TraversalResult {
  const stopAtMenu = options.stopAtMenu !== false
  const maxSteps = options.maxSteps ?? 50000
  const stopScenes = options.stopScenes || null
  const stopLines = options.stopLines || null
  const result: TraversalResult = {
    menus: [],
    scenes: [],
    gaps: [],
    terminals: [],
    assignments: [],
    narratives: [],
    stopped: [],
    gotos: [],
    titleMenus: [],
    calls: 0,
    conditionals: 0,
    budgetExceeded: false,
    visited: 0,
  }
  if (startId == null) {
    result.terminals.push({ sceneKey, kind: 'unresolved' })
    return result
  }
  const stack: Array<{ sceneKey: string; id: number | null }> = [{ sceneKey, id: startId }]
  const visited = new Set<string>()
  while (stack.length) {
    const current = stack.pop()
    if (!current) continue
    const { sceneKey: currentScene, id } = current
    if (id === END_ENTRY || id == null) {
      result.terminals.push({ sceneKey: currentScene, kind: 'end' })
      continue
    }
    const visitKey = `${currentScene}:${id}`
    if (visited.has(visitKey)) continue
    visited.add(visitKey)
    if (++result.visited > maxSteps) {
      result.budgetExceeded = true
      break
    }
    const entry = model.scenes.get(currentScene)
    if (!entry) {
      result.gaps.push({ sceneKey: currentScene, line: null, reason: 'scene-not-parsed' })
      continue
    }
    const node = entry.cfg.nodes[id]
    if (!node) {
      result.gaps.push({ sceneKey: currentScene, line: null, reason: 'cfg-node-missing' })
      continue
    }
    if (node.unknown) {
      result.gaps.push({ sceneKey: currentScene, line: node.line, reason: node.unknown.reason })
    }
    if (node.assignment) {
      result.assignments.push({ sceneKey: currentScene, line: node.line, assignment: node.assignment })
    }
    if (node.presentation) {
      result.narratives.push({
        sceneKey: currentScene,
        line: node.presentation.line,
        endLine: node.presentation.endLine,
        serials: node.presentation.serials || [],
        firstSerial: null,
        lastSerial: null,
        count: null,
        kind: node.presentation.kind || 'presentation',
        id: node.presentation.id ?? null,
        code: node.presentation.code ?? null,
        asset: node.presentation.asset ?? null,
      })
    }
    if (node.narrative) {
      const spans = node.narrative.spans || [node.narrative]
      for (const span of spans) {
        result.narratives.push({
          sceneKey: currentScene,
          line: span.line,
          endLine: span.endLine,
          serials: span.serials || [],
          firstSerial: span.firstSerial ?? null,
          lastSerial: span.lastSerial ?? null,
          count: span.count ?? null,
        })
      }
    }
    if (stopLines?.has(node.line)) {
      result.stopped.push({ sceneKey: currentScene, line: node.line, node })
      continue
    }
    if (node.kind === 'menu') {
      result.menus.push({ sceneKey: currentScene, line: node.line, node })
      if (stopAtMenu) continue
      result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'intervening-menu' })
      continue
    }
    switch (node.kind) {
      case 'effect':
      case 'label':
      case 'break':
        for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        break
      case 'if':
      case 'switch':
        result.conditionals++
        for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        break
      case 'goto':
        if (!node.unknown) {
          result.gotos.push({ sceneKey: currentScene, line: node.line, label: node.label })
          for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        }
        break
      case 'gosub':
        result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'unresolved-gosub-return' })
        for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        break
      case 'jump': {
        if (node.unknown || !node.scene) {
          result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'unresolved-jump-target' })
          break
        }
        const target = model.scenes.get(node.scene)
        if (!target) {
          result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'jump-target-scene-not-parsed' })
          break
        }
        const label = node.label || 'IN'
        result.scenes.push({ sceneKey: node.scene, label, fromScene: currentScene, line: node.line })
        if (stopScenes?.has(node.scene)) break
        const targetId =
          target.cfg.labels.get(label) ?? (label === 'IN' || label === 'Z00' ? target.cfg.entryId : null)
        if (targetId == null) {
          result.gaps.push({ sceneKey: node.scene, line: null, reason: 'jump-target-entry-missing' })
        } else {
          stack.push({ sceneKey: node.scene, id: targetId })
        }
        break
      }
      case 'farcall': {
        if (node.unknown || !node.scene) {
          result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'unresolved-farcall-target' })
        } else {
          const target = model.scenes.get(node.scene)
          if (!target) {
            result.gaps.push({ sceneKey: currentScene, line: node.line, reason: 'farcall-target-scene-not-parsed' })
          } else if (node.scene) {
            const scene = node.scene
            result.scenes.push({
              sceneKey: scene,
              label: node.label ?? '',
              fromScene: currentScene,
              line: node.line,
            })
            result.calls++
            if (!stopScenes?.has(scene)) {
              const targetId = target.cfg.labels.get(node.label ?? '') ?? (node.label === 'Z00' ? target.cfg.entryId : null)
              if (targetId == null) {
                result.gaps.push({ sceneKey: scene, line: null, reason: 'farcall-target-label-missing' })
              } else {
                stack.push({ sceneKey: scene, id: targetId })
              }
            }
          }
        }
        for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        break
      }
      case 'return':
        result.terminals.push({ sceneKey: currentScene, line: node.line, kind: 'return' })
        break
      case 'title-menu':
        result.titleMenus.push({ sceneKey: currentScene, line: node.line })
        result.terminals.push({ sceneKey: currentScene, line: node.line, kind: 'title-menu' })
        break
      default:
        for (const next of node.succ) stack.push({ sceneKey: currentScene, id: next })
        break
    }
  }
  return result
}

function firstGap(result: TraversalResult): Gap | null {
  return (
    result.gaps[0] ??
    (result.budgetExceeded
      ? { sceneKey: '', line: null, reason: 'traversal-budget-exceeded' }
      : null)
  )
}

function conditionVar(cond: string | null | undefined, condAst: ExprAst | null | undefined): string | null {
  // Prefer the IR's native AST: register names are F[slot]/G[slot], which the
  // legacy bare-identifier regex did not accept.
  if (condAst && condAst.op === '==' && condAst.left?.op === 'reg' && condAst.right?.op === 'lit') {
    return `${condAst.left.scope}[${condAst.left.slot}]`
  }
  if (!cond) return null
  const cleaned = String(cond).replace(/[()\s]/g, '')
  const match = cleaned.match(/^([A-Za-z_$][A-Za-z0-9_$]*(?:\[\d+\])?)==-?\d+$/)
  return match ? match[1] : null
}

function conditionArmAt(scene: AdaptedScene, line: number): CfgArm | null {
  for (const node of scene.cfg.nodes) {
    if (node.kind !== 'if') continue
    const arm = (node.arms || []).find((item) => item.line === line)
    if (arm) return arm
  }
  return null
}

export function runChecks(
  model: GuideModel,
  options: { section?: string | null; outcomePilot?: OutcomePilot | null; maxSteps?: number } = {},
): { stats: NumericStats; findings: Finding[]; counts: Counts } {
  const sectionFilter = options.section ? new Set([options.section]) : null
  const findings: Finding[] = []
  const finding = (level: Finding['level'], code: string, detail: FindingDetail = {}): void => {
    const menuForFinding = detail.menuId
      ? model.liveMenus.find((menu) => menu.id === detail.menuId)
      : null
    const findingSection =
      detail.sectionId ??
      menuForFinding?.sectionId ??
      (typeof detail.page === 'number' ? sectionForPage(model, detail.page) : null)
    findings.push({ level, code, ...detail, sectionId: findingSection ?? detail.sectionId ?? null })
  }

  const menuSections = (menu: GuideMenu): string[] => {
    const direct = sectionForMenu(model, menu)
    if (direct) return [direct]
    const ids = menu.page == null ? undefined : model.pageToSections.get(menu.page)
    return ids ? [...ids] : []
  }
  const inScopeMenu = (menu: GuideMenu): boolean => {
    if (!sectionFilter) return true
    return menuSections(menu).some((id) => sectionFilter.has(id))
  }

  const stats: NumericStats = {
    menus: {
      total: 0,
      liveOccurrences: 0,
      scriptMenuIds: 0,
      matchedOccurrences: 0,
      unmatchedOccurrences: 0,
      choices: 0,
      choicesMatched: 0,
      choicesDynamic: 0,
      choicesUnmatched: 0,
      variants: 0,
      variantsMatched: 0,
      variantsUnmatched: 0,
    },
    fanout: { applicable: 0, failed: 0 },
    guideToScript: { applicable: 0, matched: 0, unreachable: 0, gaps: 0 },
    scriptToGuide: { applicable: 0, matched: 0, missingEdges: 0, retries: 0, blocked: 0, gaps: 0 },
    witnesses: { conditions: 0, branches: 0, matched: 0, missing: 0, gaps: 0 },
    outcomePilot: { branches: 0, matched: 0, mismatched: 0, gaps: 0 },

  }

  const menusInScope = model.liveMenus.filter(inScopeMenu)
  stats.menus.total = model.allMenus.filter(inScopeMenu).length
  stats.menus.liveOccurrences = menusInScope.length
  stats.menus.scriptMenuIds = new Set(menusInScope.map((menu) => menu.scriptMenuId)).size

  // Rule 1 + witness coverage.
  for (const menu of menusInScope) {
    stats.menus.choices += menu.choices.length
    const variant = variantFindings(menu, model.scenes.get(menu.sceneKey), finding)
    stats.menus.variants += variant.applicable
    stats.menus.variantsMatched += variant.matched
    stats.menus.variantsUnmatched += variant.unmatched

    const fanout = fanoutFindings(menu, model, finding)
    stats.fanout.applicable += fanout.applicable
    stats.fanout.failed += fanout.failed

    const scene = model.scenes.get(menu.sceneKey)
    if (!scene) {
      stats.menus.unmatchedOccurrences++
      stats.menus.choicesUnmatched += menu.choices.length
      finding('EVIDENCE_GAP', 'MENU_SCENE_NOT_PARSED', {
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        reason: 'scene-file-not-parsed',
      })
      continue
    }
    const scriptMenu = scene.scene.menus.find((candidate) => candidate.line === menu.menuLine)
    if (!scriptMenu) {
      stats.menus.unmatchedOccurrences++
      stats.menus.choicesUnmatched += menu.choices.length
      finding('EVIDENCE_GAP', 'MENU_SITE_NOT_FOUND', {
        menuId: menu.id,
        scene: menu.scene,
        line: menu.menuLine,
        reason: 'no-menu-call-at-witness-line',
      })
      continue
    }
    menu.scriptMenu = scriptMenu
    const match = menuMatchFindings(menu, scriptMenu, finding)
    menu.choiceVerification = match.verification
    if (match.matched) stats.menus.matchedOccurrences++
    else stats.menus.unmatchedOccurrences++
    stats.menus.choicesMatched += menu.choices.length - match.unmatched
    stats.menus.choicesDynamic += match.dynamic
    stats.menus.choicesUnmatched += match.unmatched
  }

  // Rule 2 + explicit condition witnesses.
  const traversalCache = new Map<string, TraversalResult>()
  const maxSteps = options.maxSteps
  const traverseChoice = (sceneKey: string, entryId: number): TraversalResult => {
    const key = `${sceneKey}:${entryId}`
    const cached = traversalCache.get(key)
    if (cached) return cached
    const fresh = traverse(model, sceneKey, entryId, { maxSteps })
    traversalCache.set(key, fresh)
    return fresh
  }

  for (const menu of menusInScope) {
    const scene = model.scenes.get(menu.sceneKey)
    const scriptMenu = menu.scriptMenu
    if (!scene || !scriptMenu) continue
    const menuNode = scene.cfg.nodes[scriptMenu.cfgId ?? -1]
    if (!menuNode) continue

    for (const choice of menu.choices) {
      if (!choice.nodeId) continue
      const verified = menu.choiceVerification?.get(choice)
      if (!verified?.proven) {
        finding('EVIDENCE_GAP', 'MENU_BRANCH_INDEX_UNPROVEN', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          guideIndex: choice.index,
          reason: verified?.reason || 'menu-witness-unproven',
        })
        continue
      }
      const entryId = dispatchEntry(menuNode, verified.scriptIndex ?? 0)
      if (entryId == null) {
        finding('EVIDENCE_GAP', 'MENU_DISPATCH_UNRESOLVED', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          guideIndex: choice.index,
          scriptIndex: verified.scriptIndex,
          reason: menuNode.dispatch?.reason || 'dispatch-arm-not-understood',
        })
        continue
      }
      const result = traverseChoice(menu.sceneKey, entryId)
      const gap = firstGap(result)

      // Guide -> script: every direct guide edge from this option to an
      // anchored menu site must be structurally reachable.
      for (const targetId of model.guideOut.get(choice.nodeId) || []) {
        const anchors = (model.nodeAnchors.get(targetId) || []).filter(
          (anchor) => anchor.kind === 'menu-parent' || anchor.kind === 'menu-choice',
        )
        if (!anchors.length) continue
        for (const anchor of anchors) {
          if (anchor.sceneKey === menu.sceneKey && anchor.line === menu.menuLine) continue
          stats.guideToScript.applicable++
          const reached = result.menus.some(
            (item) => item.sceneKey === anchor.sceneKey && item.line === anchor.line,
          )
          if (reached) {
            stats.guideToScript.matched++
            continue
          }
          if (gap) {
            stats.guideToScript.gaps++
            finding('EVIDENCE_GAP', 'GUIDE_EDGE_TRAVERSAL_INCOMPLETE', {
              menuId: menu.id,
              from: choice.nodeId,
              to: targetId,
              scene: gap.sceneKey || menu.scene,
              line: gap.line ?? menu.menuLine,
              reason: gap.reason,
              branch: choice.index,
            })
            continue
          }
          if (result.menus.length) {
            const intervening = result.menus[0]
            stats.guideToScript.gaps++
            finding('EVIDENCE_GAP', 'GUIDE_EDGE_INTERVENING_MENU', {
              menuId: menu.id,
              from: choice.nodeId,
              to: targetId,
              scene: intervening.sceneKey,
              line: intervening.line,
              reason: 'menu-before-target',
              branch: choice.index,
            })
            continue
          }
          const sourceSection = sectionForNode(model, choice.nodeId)
          const targetSection = sectionForNode(model, targetId)
          if (sourceSection && targetSection && sourceSection !== targetSection) {
            stats.guideToScript.gaps++
            finding('EVIDENCE_GAP', 'GUIDE_EDGE_CROSS_SECTION', {
              menuId: menu.id,
              from: choice.nodeId,
              to: targetId,
              scene: menu.scene,
              line: menu.menuLine,
              branch: choice.index,
              reason: 'target-lives-in-another-guide-occurrence',
            })
            continue
          }
          if (result.calls > 0) {
            stats.guideToScript.gaps++
            finding('EVIDENCE_GAP', 'GUIDE_EDGE_CALL_CONTINUATION', {
              menuId: menu.id,
              from: choice.nodeId,
              to: targetId,
              scene: menu.scene,
              line: menu.menuLine,
              branch: choice.index,
              calls: result.calls,
              reason: 'farcall-continuation-not-exhaustive',
            })
            continue
          }
          if (result.terminals.length) {
            const terminal = result.terminals[0]
            stats.guideToScript.gaps++
            finding('EVIDENCE_GAP', 'GUIDE_EDGE_SCENE_END', {
              menuId: menu.id,
              from: choice.nodeId,
              to: targetId,
              scene: terminal.sceneKey || menu.scene,
              line: terminal.line ?? menu.menuLine,
              branch: choice.index,
              reason:
                terminal.kind === 'title-menu'
                  ? 'title-menu-termination'
                  : 'scene-end-without-known-continuation',
            })
            continue
          }
          stats.guideToScript.unreachable++
          finding('ERROR', 'UNREACHABLE_EDGE', {
            menuId: menu.id,
            sectionId: sectionForMenu(model, menu),
            from: choice.nodeId,
            to: targetId,
            scene: menu.scene,
            line: menu.menuLine,
            index: choice.index,
            targetScene: anchor.sceneKey,
            targetLine: anchor.line,
          })
        }
      }

      // Script -> guide: a deterministic first menu successor must be reachable
      // in the guide graph.
      const retryReached = result.menus.some(
        (item) => item.sceneKey === menu.sceneKey && item.line === menu.menuLine,
      )
      const sites = new Map()
      for (const item of result.menus) {
        if (item.sceneKey === menu.sceneKey && item.line === menu.menuLine) continue
        sites.set(siteKey(item.sceneKey, item.line), item)
      }
      if (!sites.size) continue
      stats.scriptToGuide.applicable++
      if (gap) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'SUCCESSOR_TRAVERSAL_INCOMPLETE', {
          menuId: menu.id,
          scene: gap.sceneKey || menu.scene,
          line: gap.line ?? menu.menuLine,
          index: choice.index,
          reason: gap.reason,
        })
        continue
      }
      if (result.terminals.length) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'SUCCESSOR_NOT_DETERMINISTIC', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          reason: 'some-branch-returns-or-ends-before-successor',
        })
        continue
      }
      if (result.calls > 0) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'SUCCESSOR_CALL_CONTINUATION', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          calls: result.calls,
          reason: 'farcall-continuation-not-exhaustive',
        })
        continue
      }
      if (sites.size > 1 || retryReached) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'AMBIGUOUS_SUCCESSOR_MENUS', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          reason: retryReached ? 'retry-vs-new-successor' : 'multiple-first-menus-reached',
          sites: [...sites.keys()].slice(0, 10),
        })
        continue
      }
      const [key, target] = [...sites.entries()][0]
      const targetMenus = model.bySite.get(key)?.menus || []
      if (!targetMenus.length) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'INTERVENING_NON_LIVE_MENU', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          targetSite: key,
          reason: 'menu-site-has-no-live-witness',
        })
        continue
      }
      const direct = targetMenus.map((targetMenu) => ({
        targetMenu,
        path: hasDirectGuidePath(model, choice.nodeId ?? '', targetMenu.parentId ?? ''),
      }))
      const reachable = direct.filter((item) => item.path.status === 'path')
      if (reachable.length) {
        stats.scriptToGuide.matched++
        continue
      }
      const blockedEntry = direct.find((item) => item.path.status === 'blocked')
      if (blockedEntry && blockedEntry.path.status === 'blocked') {
        const blocked = blockedEntry.path
        stats.scriptToGuide.blocked++
        finding('EVIDENCE_GAP', 'SUCCESSOR_BLOCKED_BY_LIVE_MENU', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          from: choice.nodeId,
          to: blockedEntry.targetMenu.parentId,
          blockerNodeId: blocked.blocker.nodeId,
          blockerMenus: blocked.blocker.anchors.map((anchor: NodeAnchor) => ({
            menuId: anchor.menuId,
            scene: anchor.sceneKey,
            line: anchor.line,
            kind: anchor.kind,
          })),
          reason: 'another-live-menu-lies-before-direct-successor',
        })
        continue
      }
      const sourceSection = sectionForNode(model, choice.nodeId)
      const targetSections = new Set<string>(
        targetMenus
          .map((targetMenu) => sectionForNode(model, targetMenu.parentId ?? ''))
          .filter((sectionId): sectionId is string => Boolean(sectionId)),
      )
      if (sourceSection == null || !targetSections.has(sourceSection)) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'CROSS_OCCURRENCE_SUCCESSOR', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          targetSite: key,
          reason: 'target-site-lives-in-another-guide-occurrence',
          targetMenuIds: targetMenus.map((targetMenu) => targetMenu.id),
        })
        continue
      }
      const backward =
        target.sceneKey === menu.sceneKey && target.line < (menu.menuLine ?? 0)
      if (backward) {
        stats.scriptToGuide.retries++
        finding('WARN', 'RETRY_TOPOLOGY_MISMATCH', {
          menuId: menu.id,
          sectionId: sectionForMenu(model, menu),
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          targetScene: target.sceneKey,
          targetLine: target.line,
          gotoLines: result.gotos
            .filter((item) => item.sceneKey === menu.sceneKey)
            .map((item) => item.line),
          reason: 'script-retries-earlier-menu-guide-advances',
        })
        continue
      }
      if (result.conditionals > 0) {
        stats.scriptToGuide.gaps++
        finding('EVIDENCE_GAP', 'SUCCESSOR_FLAG_DEPENDENT', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          targetSite: key,
          conditionals: result.conditionals,
          reason: 'reachability-depends-on-unmapped-flag-branch',
        })
        continue
      }
      stats.scriptToGuide.missingEdges++
      finding('ERROR', 'MISSING_GUIDE_EDGE', {
        menuId: menu.id,
        sectionId: sectionForMenu(model, menu),
        from: choice.nodeId,
        to: targetMenus
          .map((targetMenu) => targetMenu.parentId)
          .filter((parentId): parentId is string => Boolean(parentId)),
        scene: menu.scene,
        line: menu.menuLine,
        index: choice.index,
        targetScene: target.sceneKey,
        targetLine: target.line,
        targetMenuIds: targetMenus.map((targetMenu) => targetMenu.id),
        gotoLines: result.gotos
          .filter((item) => item.sceneKey === menu.sceneKey)
          .map((item) => item.line),
      })
    }
  }

  for (const witness of model.conditionWitnesses) {
    if (sectionFilter && !sectionFilter.has(witness.sectionId)) continue
    stats.witnesses.conditions++
    const sceneKey = normalizeSceneKey(witness.scene)
    const scene = model.scenes.get(sceneKey)
    if (!scene) {
      stats.witnesses.gaps++
      finding('EVIDENCE_GAP', 'CONDITION_WITNESS_SCENE_NOT_PARSED', {
        sectionId: witness.sectionId,
        nodeId: witness.nodeId,
        scene: witness.scene,
        line: witness.line,
        reason: 'scene-file-not-parsed',
      })
      continue
    }
    const nodes = scene.cfg.nodeAtLine.get(witness.line) || []
    const ifNode = nodes.find((node) => node.kind === 'if')
    if (!ifNode) {
      stats.witnesses.gaps++
      finding('EVIDENCE_GAP', 'CONDITION_WITNESS_SITE_NOT_FOUND', {
        sectionId: witness.sectionId,
        nodeId: witness.nodeId,
        scene: witness.scene,
        line: witness.line,
        reason: 'no-if-at-witness-line',
      })
      continue
    }
    for (const branch of witness.branches || []) {
      stats.witnesses.branches++
      let entryId = null
      if (branch.arm === 'then') entryId = (ifNode.arms || [])[0]?.entry ?? null
      else if (branch.arm === 'else') entryId = ifNode.elseEntry ?? ifNode.after ?? null
      else if (branch.arm === 'elseif') {
        const arm = (ifNode.arms || []).find((item, index) => index > 0 && index === branch.armIndex)
        entryId = arm?.entry ?? null
      }
      if (entryId == null) {
        stats.witnesses.gaps++
        finding('EVIDENCE_GAP', 'CONDITION_WITNESS_BRANCH_UNRESOLVED', {
          sectionId: witness.sectionId,
          nodeId: witness.nodeId,
          scene: witness.scene,
          line: witness.line,
          branch: branch.arm,
          reason: 'branch-entry-unresolved',
        })
        continue
      }
      const targetScene = normalizeSceneKey(branch.targetScene)
      const result = traverse(model, sceneKey, entryId, {
        stopAtMenu: false,
        stopScenes: new Set([targetScene]),
      })
      const reached = result.scenes.some((item) => item.sceneKey === targetScene)
      const gap = firstGap(result)
      if (gap || !reached) {
        stats.witnesses.gaps++
        finding('EVIDENCE_GAP', 'CONDITION_WITNESS_BRANCH_UNPROVEN', {
          sectionId: witness.sectionId,
          nodeId: witness.nodeId,
          scene: witness.scene,
          line: witness.line,
          branch: branch.arm,
          targetScene: branch.targetScene,
          reason: gap?.reason || 'target-scene-not-reached',
        })
        continue
      }
      if (!model.guideOut.get(witness.nodeId)?.has(branch.guideTarget)) {
        stats.witnesses.missing++
        finding('ERROR', 'MISSING_GUIDE_EDGE', {
          sectionId: witness.sectionId,
          nodeId: witness.nodeId,
          from: witness.nodeId,
          to: branch.guideTarget,
          scene: witness.scene,
          line: witness.line,
          branch: branch.arm,
          targetScene: branch.targetScene,
          reason: 'condition-branch-successor-missing-in-guide',
        })
        continue
      }
      stats.witnesses.matched++
    }
  }

  // Rule 3 pilot: one genuine branch -> outcome-write -> consumption check.
  const pilot = options.outcomePilot
  if (pilot && (!sectionFilter || sectionFilter.has(pilot.sectionId))) {
    const sceneKey = normalizeSceneKey(pilot.scene)
    const scene = model.scenes.get(sceneKey)
    const writeLines = new Set(pilot.writeLines)
    for (const branch of pilot.branches) {
      stats.outcomePilot.branches++
      const menu = model.liveMenus.find((item) => item.id === branch.menuId)
      const scriptMenu =
        menu?.scriptMenu || scene?.scene.menus.find((item) => item.line === menu?.menuLine)
      const menuNode = scriptMenu ? scene?.cfg.nodes[scriptMenu.cfgId ?? -1] : null
      if (!scene || !menu || !scriptMenu || !menuNode) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_WITNESS_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          reason: 'menu-or-scene-not-resolved',
        })
        continue
      }
      const verifiedChoice = menu.choices
        .map((item) => ({ item, verification: menu.choiceVerification?.get(item) }))
        .find(
          (item) =>
            item.verification?.proven &&
            item.verification.scriptIndex === branch.choiceIndex,
        )
      if (!verifiedChoice) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_CHOICE_UNVERIFIED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: branch.choiceIndex,
          reason: 'no-serial-verified-guide-choice',
        })
        continue
      }
      const verification = verifiedChoice.verification
      if (!verification) continue
      const entryId = dispatchEntry(menuNode, verification.scriptIndex ?? 0)
      if (entryId == null) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_DISPATCH_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verification.scriptIndex,
          reason: menuNode.dispatch?.reason || 'dispatch-arm-not-understood',
        })
        continue
      }
      const result = traverse(model, sceneKey, entryId, {
        stopAtMenu: true,
        stopLines: writeLines,
      })
      const expected = result.assignments.find(
        (item) => item.sceneKey === sceneKey && item.line === branch.writeLine,
      )
      const hitLines = new Set(
        result.assignments
          .filter((item) => item.sceneKey === sceneKey && writeLines.has(item.line))
          .map((item) => item.line),
      )
      const gap = firstGap(result)
      if (
        gap ||
        result.budgetExceeded ||
        result.terminals.length ||
        result.menus.length ||
        result.calls > 0
      ) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: gap?.sceneKey || pilot.scene,
          line: gap?.line ?? menu.menuLine,
          expectedWriteLine: branch.writeLine,
          reason:
            gap?.reason ||
            (result.terminals.length
              ? 'scene-end-before-outcome-write'
              : result.menus.length
                ? 'menu-before-outcome-write'
                : result.calls > 0
                  ? 'call-before-outcome-write'
                  : 'unresolved'),
        })
        continue
      }
      if (hitLines.size > 1) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_AMBIGUOUS', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          expectedWriteLine: branch.writeLine,
          hitWriteLines: [...hitLines],
          reason: 'multiple-outcome-flags-written-on-one-branch',
        })
        continue
      }
      if (!expected) {
        stats.outcomePilot.mismatched++
        finding('ERROR', 'OUTCOME_PILOT_MISMATCH', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          index: branch.choiceIndex,
          expectedWriteLine: branch.writeLine,
          hitWriteLines: [...hitLines],
        })
        continue
      }
      const readArm = conditionArmAt(scene, branch.readLine)
      const readVar = readArm ? conditionVar(readArm.cond, readArm.condAst) : null
      const writeVar = expected.assignment?.var || null
      if (!readArm || !readVar || !writeVar) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_READ_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: branch.readLine,
          reason: 'expected-consumption-site-not-a-simple-comparison',
        })
        continue
      }
      if (readVar !== writeVar) {
        stats.outcomePilot.mismatched++
        finding('ERROR', 'OUTCOME_PILOT_FLAG_NOT_CONSUMED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: branch.readLine,
          writeLine: branch.writeLine,
        })
        continue
      }
      const choiceNode = verifiedChoice.item.nodeId
      const terminalNode = branch.terminalNode
      if (!terminalNode || !choiceNode) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_TERMINAL_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verification.scriptIndex,
          choiceNode: choiceNode || null,
          terminalNode: terminalNode || null,
          reason: 'verified-choice-or-terminal-node-missing',
        })
        continue
      }
      if (!hasPath(model, choiceNode, terminalNode)) {
        stats.outcomePilot.mismatched++
        finding('ERROR', 'OUTCOME_PILOT_TERMINAL_MISMATCH', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verification.scriptIndex,
          choiceNode,
          terminalNode,
          reason: 'guide-choice-does-not-reach-declared-terminal',
        })
        continue
      }
      stats.outcomePilot.matched++
      finding('INFO', 'OUTCOME_PILOT_VERIFIED', {
        sectionId: pilot.sectionId,
        pilot: pilot.id,
        branch: branch.id,
        menuId: branch.menuId,
        scene: pilot.scene,
        line: branch.readLine,
        writeLine: branch.writeLine,
        terminalNode: branch.terminalNode,
      })
    }
  }

  const counts: Counts = { ERROR: 0, WARN: 0, EVIDENCE_GAP: 0, INFO: 0 }
  for (const item of findings) counts[item.level] = (counts[item.level] || 0) + 1
  return { stats, findings, counts }
}
