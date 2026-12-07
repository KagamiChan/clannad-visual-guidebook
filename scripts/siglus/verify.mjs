// Core, read-only verification rules for the CLANNAD script consistency
// checker. All inputs are structural: parsed `.ss` scenes and guidebook JSON.
// Findings never contain game dialogue; only IDs, serials, scenes and lines.

import { END_ENTRY, dispatchEntry } from './build-cfg.mjs'

export const LEVELS = ['ERROR', 'WARN', 'EVIDENCE_GAP', 'INFO']

export function normalizeSceneKey(scene) {
  return String(scene || '')
    .replace(/^seen/i, '')
    .replace(/\.ss$/i, '')
    .padStart(4, '0')
}

function siteKey(sceneKey, line) {
  return `${sceneKey}:${line}`
}

function addToMapSet(map, key, value) {
  if (!map.has(key)) map.set(key, new Set())
  map.get(key).add(value)
}

export function prepareModel({ pages, sections, scenes, conditionWitnesses = [], outcomeWitnesses = {} }) {
  const pageDocs = pages || []
  const sectionDocs = sections || []
  const sceneMap = scenes instanceof Map ? scenes : new Map(Object.entries(scenes || {}))

  const pageToSections = new Map()
  const sectionById = new Map()
  for (const section of sectionDocs) {
    sectionById.set(section.sectionId, section)
    for (const page of section.sourcePages || []) {
      if (!pageToSections.has(page)) pageToSections.set(page, new Set())
      pageToSections.get(page).add(section.sectionId)
    }
  }

  const allMenus = []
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
  const nodeById = new Map()
  const guideOut = new Map()
  const guideIn = new Map()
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
  const nodeAnchors = new Map()
  const bySite = new Map()
  for (const menu of allMenus) {
    const direct = nodeById.get(menu.parentId)?.sectionId
    const pageSections = pageToSections.get(menu.page)
    menu.sectionId = direct || (pageSections ? [...pageSections][0] : null)
  }
  const addAnchor = (nodeId, anchor) => {
    if (!nodeId) return
    if (!nodeAnchors.has(nodeId)) nodeAnchors.set(nodeId, [])
    nodeAnchors.get(nodeId).push(anchor)
  }
  for (const menu of liveMenus) {
    const key = siteKey(menu.sceneKey, menu.menuLine)
    if (!bySite.has(key)) bySite.set(key, { sceneKey: menu.sceneKey, line: menu.menuLine, menus: [] })
    bySite.get(key).menus.push(menu)
    addAnchor(menu.parentId, {
      kind: 'menu-parent',
      sceneKey: menu.sceneKey,
      line: menu.menuLine,
      menuId: menu.id,
      role: menu.role,
    })
    for (const choice of menu.choices) {
      if (!choice.nodeId) continue
      addAnchor(choice.nodeId, {
        kind: 'menu-choice',
        sceneKey: menu.sceneKey,
        line: menu.menuLine,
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
    outcomeWitnesses,
  }
}

function menuMatchFindings(menu, scriptMenu, finding) {
  const guideChoices = menu.choices
  const entries = scriptMenu.entries
  const verification = new Map()
  const mark = (choice, result) => verification.set(choice, result)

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

function variantFindings(menu, scene, finding) {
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

function fanoutFindings(menu, model, finding) {
  let applicable = 0
  let failed = 0
  const outgoing = model.guideOut
  for (const choice of menu.choices) {
    if (!choice.nodeId) continue
    applicable++
    if (!outgoing.get(menu.parentId)?.has(choice.nodeId)) {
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
      if (outgoing.get(a.nodeId)?.has(b.nodeId)) {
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

function sectionForMenu(model, menu) {
  if (menu.sectionId) return menu.sectionId
  const anchored = menu.parentId ? model.nodeById.get(menu.parentId) : null
  if (anchored) return anchored.sectionId
  return sectionForPage(model, menu.page)
}

function sectionForNode(model, nodeId) {
  return model.nodeById.get(nodeId)?.sectionId || null
}

function sectionForPage(model, page) {
  const ids = model.pageToSections.get(page)
  return ids ? [...ids][0] : null
}

export function hasPath(model, from, to, maxSteps = 50000) {
  if (from === to) return true
  const stack = [from]
  const visited = new Set([from])
  let steps = 0
  while (stack.length) {
    const id = stack.pop()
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
export function hasDirectGuidePath(model, from, to) {
  if (from === to) return { status: 'path' }
  const stack = [from]
  const visited = new Set([from])
  const reachCache = new Map()
  let blocker = null
  while (stack.length) {
    const id = stack.pop()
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

export function traverse(model, sceneKey, startId, options = {}) {
  const stopAtMenu = options.stopAtMenu !== false
  const maxSteps = options.maxSteps ?? 50000
  const stopScenes = options.stopScenes || null
  const stopLines = options.stopLines || null
  const result = {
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
  const stack = [{ sceneKey, id: startId }]
  const visited = new Set()
  while (stack.length) {
    const { sceneKey: currentScene, id } = stack.pop()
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
        result.scenes.push({ sceneKey: node.scene, label: 'IN', fromScene: currentScene, line: node.line })
        if (stopScenes?.has(node.scene)) break
        const targetId = target.cfg.labels.get('IN') ?? target.cfg.entryId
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
          } else {
            result.scenes.push({
              sceneKey: node.scene,
              label: node.label,
              fromScene: currentScene,
              line: node.line,
            })
            result.calls++
            if (!stopScenes?.has(node.scene)) {
              const targetId = target.cfg.labels.get(node.label) ?? (node.label === 'Z00' ? target.cfg.entryId : null)
              if (targetId == null) {
                result.gaps.push({ sceneKey: node.scene, line: null, reason: 'farcall-target-label-missing' })
              } else {
                stack.push({ sceneKey: node.scene, id: targetId })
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

function firstGap(result) {
  return result.gaps[0] ?? (result.budgetExceeded ? { reason: 'traversal-budget-exceeded' } : null)
}

function conditionVar(cond, condAst) {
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

function conditionArmAt(scene, line) {
  for (const node of scene.cfg.nodes) {
    if (node.kind !== 'if') continue
    const arm = node.arms.find((item) => item.line === line)
    if (arm) return arm
  }
  return null
}

export function runChecks(model, options = {}) {
  const sectionFilter = options.section ? new Set([options.section]) : null
  const findings = []
  const finding = (level, code, detail) => {
    const menuForFinding = detail.menuId
      ? model.liveMenus.find((menu) => menu.id === detail.menuId)
      : null
    const findingSection =
      detail.sectionId ??
      menuForFinding?.sectionId ??
      (detail.page != null ? sectionForPage(model, detail.page) : null)
    findings.push({ level, code, ...detail, sectionId: findingSection ?? detail.sectionId ?? null })
  }

  const menuSections = (menu) => {
    const direct = sectionForMenu(model, menu)
    if (direct) return [direct]
    const ids = model.pageToSections.get(menu.page)
    return ids ? [...ids] : []
  }
  const inScopeMenu = (menu) => {
    if (!sectionFilter) return true
    return menuSections(menu).some((id) => sectionFilter.has(id))
  }

  const stats = {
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
    endings: {
      quitNodes: 0,
      merged: 0,
      compatible: 0,
      incompatible: 0,
      gaps: 0,
      duplicateWarnings: 0,
      splitSections: 0,
    },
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
  const traversalCache = new Map()
  const maxSteps = options.maxSteps
  const traverseChoice = (sceneKey, entryId) => {
    const key = `${sceneKey}:${entryId}`
    if (!traversalCache.has(key)) traversalCache.set(key, traverse(model, sceneKey, entryId, { maxSteps }))
    return traversalCache.get(key)
  }

  for (const menu of menusInScope) {
    const scene = model.scenes.get(menu.sceneKey)
    const scriptMenu = menu.scriptMenu
    if (!scene || !scriptMenu) continue
    const menuNode = scene.cfg.nodes[scriptMenu.cfgId]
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
      const entryId = dispatchEntry(menuNode, verified.scriptIndex)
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
        path: hasDirectGuidePath(model, choice.nodeId, targetMenu.parentId),
      }))
      const reachable = direct.filter((item) => item.path.status === 'path')
      if (reachable.length) {
        stats.scriptToGuide.matched++
        continue
      }
      const blocked = direct.find((item) => item.path.status === 'blocked')
      if (blocked) {
        stats.scriptToGuide.blocked++
        finding('EVIDENCE_GAP', 'SUCCESSOR_BLOCKED_BY_LIVE_MENU', {
          menuId: menu.id,
          scene: menu.scene,
          line: menu.menuLine,
          index: choice.index,
          from: choice.nodeId,
          to: blocked.targetMenu.parentId,
          blockerNodeId: blocked.path.blocker.nodeId,
          blockerMenus: blocked.path.blocker.anchors.map((anchor) => ({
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
      const targetSections = new Set(
        targetMenus.map((targetMenu) => sectionForNode(model, targetMenu.parentId)).filter(Boolean),
      )
      if (!targetSections.has(sourceSection)) {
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
        target.sceneKey === menu.sceneKey && target.line < menu.menuLine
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
        to: targetMenus.map((targetMenu) => targetMenu.parentId),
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
      if (branch.arm === 'then') entryId = ifNode.arms[0]?.entry ?? null
      else if (branch.arm === 'else') entryId = ifNode.elseEntry ?? ifNode.after ?? null
      else if (branch.arm === 'elseif') {
        const arm = ifNode.arms.find((item, index) => index > 0 && index === branch.armIndex)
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
      const menuNode = scriptMenu ? scene?.cfg.nodes[scriptMenu.cfgId] : null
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
      const entryId = dispatchEntry(menuNode, verifiedChoice.verification.scriptIndex)
      if (entryId == null) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_DISPATCH_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verifiedChoice.verification.scriptIndex,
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
      if (!branch.terminalNode || !choiceNode) {
        stats.outcomePilot.gaps++
        finding('EVIDENCE_GAP', 'OUTCOME_PILOT_TERMINAL_UNRESOLVED', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verifiedChoice.verification.scriptIndex,
          choiceNode: choiceNode || null,
          terminalNode: branch.terminalNode || null,
          reason: 'verified-choice-or-terminal-node-missing',
        })
        continue
      }
      if (!hasPath(model, choiceNode, branch.terminalNode)) {
        stats.outcomePilot.mismatched++
        finding('ERROR', 'OUTCOME_PILOT_TERMINAL_MISMATCH', {
          sectionId: pilot.sectionId,
          pilot: pilot.id,
          branch: branch.id,
          menuId: branch.menuId,
          scene: pilot.scene,
          line: menu.menuLine,
          scriptIndex: verifiedChoice.verification.scriptIndex,
          choiceNode,
          terminalNode: branch.terminalNode,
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

  // Rule 3: ending merges and duplicate-ending suggestions, only from explicit
  // terminal outcome witnesses.
  const sectionsInScope = model.sections.filter(
    (section) => !sectionFilter || sectionFilter.has(section.sectionId),
  )
  for (const section of sectionsInScope) {
    const terminalQuits = (section.nodes || []).filter(
      (node) => node.kind === 'quit' && !(node.jumps && node.jumps.length),
    )
    if (!terminalQuits.length) continue
    stats.endings.quitNodes += terminalQuits.length
    const incoming = new Map()
    for (const edge of section.edges || []) {
      if (!incoming.has(edge.to)) incoming.set(edge.to, [])
      incoming.get(edge.to).push(edge.from)
    }
    const witnessed = (nodeId) => model.outcomeWitnesses?.[nodeId] || null
    let untraced = 0
    for (const quit of terminalQuits) {
      const sources = incoming.get(quit.id) || []
      if (sources.length <= 1) continue
      stats.endings.merged++
      const outcomes = sources.map((source) => ({ source, outcome: witnessed(source) }))
      const missing = outcomes.filter((item) => !item.outcome)
      if (missing.length) {
        untraced++
        continue
      }
      const terminalKeys = new Set(
        outcomes.map((item) => `${item.outcome.terminalScene}:${item.outcome.terminalLabel}`),
      )
      let incompatible = terminalKeys.size > 1
      if (!incompatible) {
        const effectMaps = outcomes.map((item) => item.outcome.effects || {})
        const vars = new Set(effectMaps.flatMap((map) => Object.keys(map)))
        for (const variable of vars) {
          const values = new Set(effectMaps.map((map) => map[variable]).filter((value) => value != null))
          if (values.size > 1) incompatible = true
        }
      }
      if (incompatible) {
        stats.endings.incompatible++
        finding('ERROR', 'INCOMPATIBLE_ENDING_MERGE', {
          sectionId: section.sectionId,
          nodeId: quit.id,
          sources: outcomes.map((item) => ({
            nodeId: item.source,
            terminalScene: item.outcome.terminalScene,
            terminalLabel: item.outcome.terminalLabel,
          })),
          reason: 'distinct-or-contradictory-terminal-outcomes',
        })
      } else {
        stats.endings.compatible++
      }
    }
    if (untraced) {
      stats.endings.gaps += untraced
      finding('EVIDENCE_GAP', 'ENDING_MERGE_UNWITNESSED', {
        sectionId: section.sectionId,
        count: untraced,
        reason: 'merged-quit-without-terminal-outcome-witness',
      })
    }

    const withOutcome = terminalQuits
      .map((quit) => ({ quit, outcome: witnessed(quit.id) }))
      .filter((item) => item.outcome)
    for (let i = 0; i < withOutcome.length; i++) {
      for (let j = i + 1; j < withOutcome.length; j++) {
        const a = withOutcome[i]
        const b = withOutcome[j]
        if (
          a.outcome.terminalScene === b.outcome.terminalScene &&
          a.outcome.terminalLabel === b.outcome.terminalLabel
        ) {
          stats.endings.duplicateWarnings++
          finding('WARN', 'POTENTIAL_DUPLICATE_ENDING', {
            sectionId: section.sectionId,
            nodes: [a.quit.id, b.quit.id],
            terminalScene: a.outcome.terminalScene,
            terminalLabel: a.outcome.terminalLabel,
            reason: 'separate-quits-share-terminal-witness',
          })
        }
      }
    }

    if (!withOutcome.length && terminalQuits.length > 1) {
      stats.endings.gaps++
      finding('EVIDENCE_GAP', 'ENDING_SPLIT_UNWITNESSED', {
        sectionId: section.sectionId,
        quitNodes: terminalQuits.map((quit) => quit.id),
        reason: 'separate-terminal-guide-nodes-without-outcome-witness',
      })
      stats.endings.splitSections++
    } else if (!withOutcome.length && terminalQuits.length === 1) {
      finding('INFO', 'ENDING_SINGLE_UNWITNESSED', {
        sectionId: section.sectionId,
        nodeId: terminalQuits[0].id,
        reason: 'single-terminal-guide-node-without-outcome-witness',
      })
    }
  }

  const counts = { ERROR: 0, WARN: 0, EVIDENCE_GAP: 0, INFO: 0 }
  for (const item of findings) counts[item.level] = (counts[item.level] || 0) + 1
  return { stats, findings, counts }
}
