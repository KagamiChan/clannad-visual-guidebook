// Self-contained IR verifier fixture and mutation suite.
//
// Runs with zero game files and zero CLANNAD_SS_DIR. Every fixture is ASCII-only
// and synthetic; mutations assert that the verifier actively rejects broken
// menus, edges, endings, historical references and skipped-path claims instead
// of merely producing a clean report.

import { buildIrScenes } from './ir-model.mjs'
import { prepareModel, runChecks } from './verify.mjs'
import { runIrChecks } from './ir-checks.mjs'
import { exploreSuccessors, resolveChoiceEntry } from './ir-search.mjs'
import { buildDefUse } from './ir-def-use.mjs'
import { compareIr } from '../diff-game-logic-ir.mjs'

const REG = (slot) => ({ op: 'reg', scope: 'F', slot })
const LIT = (value) => ({ op: 'lit', value })
const EQ = (slot, value) => ({ op: '==', left: REG(slot), right: LIT(value) })
const GE = (slot, value) => ({ op: '>=', left: REG(slot), right: LIT(value) })
const ASSIGN = (slot, expr, line = 1) => ({ op: 'assign', line, reg: REG(slot), expr })
const LABEL = (line, name) => ({ op: 'label', line, name })
const GOTO = (line, label) => ({ op: 'goto', line, label })
const RETURN = (line) => ({ op: 'return', line })
const RETURNTITLE = (line) => ({ op: 'returnmenu', line })
const NARRATIVE = (line, serials, endLine = line) => ({ op: 'narrative', line, endLine, serials })
const STAGING = (line, asset, endLine = line, kind = 'background') => ({
  op: 'staging',
  line,
  endLine,
  kind,
  asset,
})
const JUMP = (line, scene) => ({ op: 'jump', line, scene })
const FARCALL = (line, scene, z = 0) => ({ op: 'farcall', line, scene, z })
const IF = (line, arms, elseBody = null) => ({
  op: 'if',
  line,
  arms: arms.map(([cond, body, armLine]) => ({ line: armLine ?? line, cond, body })),
  elseBody,
})
const SWITCH = (line, expr, cases) => ({
  op: 'switch',
  line,
  expr,
  cases: cases.map(([value, body]) => ({ line, values: [LIT(value)], body })),
})
const MENU = (line, kind = 'SELMSG', count = 2, varSlot = 1089) => ({  op: 'menu',
  line,
  endLine: line + count,
  kind,
  var: REG(varSlot),
  choices: Array.from({ length: count }, (_, index) => ({
    index,
    line: line + index + 1,
    serial: String(10000000 + line * 10 + index).padStart(8, '0'),
    serialEvidence: 'literal',
    dynamic: false,
    kind: 'mes_sel',
  })),
})

function makeIr(scenes, menus) {
  const sceneMap = {}
  const menuList = []
  for (const [key, body] of Object.entries(scenes)) {
    sceneMap[key] = { file: `seen${key}.ss`, body }
  }
  for (const menu of menus) {
    const sceneKey = menu.scene
    menuList.push({
      scene: sceneKey,
      line: menu.line,
      endLine: menu.endLine,
      kind: menu.kind,
      var: menu.var,
      serials: menu.choices.map((choice) => choice.serial),
      dynamic: 0,
      choices: menu.choices,
    })
  }
  return {
    format: 'clannad-game-logic-ir',
    schemaVersion: 1,
    provenance: { appId: 'fixture', buildId: 'fixture', depotId: 'fixture' },
    live: true,
    stats: {},
    registers: { live: {} },
    menus: menuList,
    scenes: sceneMap,
  }
}

function pageNode(id, kind, extra = {}) {
  return {
    status: 'confirmed',
    role: kind === 'option' ? 'live-choice' : kind,
    page: extra.page ?? 1,
    scene: extra.scene ?? null,
    line: extra.line ?? null,
    serial: extra.serial ?? null,
    index: extra.index ?? null,
    parentId: extra.parentId ?? null,
    menuId: extra.menuId ?? null,
    menuRefs: null,
    scriptNoteId: null,
  }
}

// Build a minimal guide (pages + sections) whose live menus mirror the given IR
// menus. `links` maps a choice node id to the next guide node id.
function makeGuide(ir, { page = 1, links = {}, extraNodes = [], extraEdges = [], sectionId = 'fixture/1' } = {}) {
  const pageNodes = {}
  const menus = []
  const nodes = []
  const edges = []
  for (const irMenu of ir.menus) {
    const parentId = `p${irMenu.line}_parent`
    const menuId = `${page}:${parentId}:${irMenu.scene}:${irMenu.line}`
    pageNodes[parentId] = pageNode(parentId, 'selection', { page, menuId })
    nodes.push({ id: parentId, kind: 'selection', textId: `text.${parentId}`, anchors: [], jumps: [], page })
    const choices = irMenu.choices.map((choice) => {
      const nodeId = `p${irMenu.line}_c${choice.index}`
      pageNodes[nodeId] = pageNode(nodeId, 'option', {
        page,
        scene: `seen${irMenu.scene}.ss`,
        line: choice.line,
        serial: choice.serial,
        index: choice.index,
        parentId,
        menuId,
      })
      nodes.push({ id: nodeId, kind: 'option', textId: `text.${nodeId}`, anchors: [], jumps: [], page })
      edges.push({ id: `${parentId}-${nodeId}`, from: parentId, to: nodeId, source: 'direct' })
      if (links[nodeId]) {
        edges.push({ id: `${nodeId}-${links[nodeId]}`, from: nodeId, to: links[nodeId], source: 'direct' })
      }
      return { nodeId, serial: choice.serial, index: choice.index }
    })
    menus.push({
      id: menuId,
      scriptMenuId: `${irMenu.scene}:${irMenu.line}`,
      page,
      parentId,
      scene: `seen${irMenu.scene}.ss`,
      menuLine: irMenu.line,
      role: 'live-choice',
      noteId: null,
      variantNoteId: null,
      variants: null,
      choices: choices.map((choice) => ({ ...choice, extra: false, textId: `text.${choice.nodeId}`, outcome: null })),
    })
  }
  for (const node of extraNodes) {
    if (!pageNodes[node.id]) pageNodes[node.id] = pageNode(node.id, node.kind, { page })
    nodes.push({ id: node.id, kind: node.kind, textId: `text.${node.id}`, anchors: [], jumps: [], page })
  }
  edges.push(...extraEdges)
  const uniqEdges = []
  const seen = new Set()
  for (const edge of edges) {
    if (seen.has(edge.id)) continue
    seen.add(edge.id)
    uniqEdges.push(edge)
  }
  return {
    pages: [{ schemaVersion: 2, page, nodes: pageNodes, menus, referencedMenus: [] }],
    sections: [
      {
        schemaVersion: 2,
        sectionId,
        route: 'fixture',
        titleId: 'fixture',
        subtitle: 'fixture',
        sourcePages: [page],
        nodes,
        edges: uniqEdges,
        subgraphs: [],
        externalJumps: [],
        dateMilestones: [],
        ...(extraNodes.sectionExtra || {}),
      },
    ],
  }
}

function modelFor(ir, guide) {
  const scenes = buildIrScenes(ir)
  const model = prepareModel({
    pages: guide.pages,
    sections: guide.sections,
    scenes,
    conditionWitnesses: [],
    outcomeWitnesses: {},
  })
  return { model, scenes, guide }
}

function runAll(ir, guide) {
  const { model, scenes } = modelFor(ir, guide)
  const legacy = runChecks(model, {})
  const irChecks = runIrChecks(model, ir, { pages: guide.pages, sections: guide.sections })
  const findings = [...legacy.findings, ...irChecks.findings]
  return { model, scenes, ir, guide, legacy, irChecks, findings, counts: countLevels(findings) }
}

function countLevels(findings) {
  const counts = { ERROR: 0, WARN: 0, EVIDENCE_GAP: 0, INFO: 0 }
  for (const finding of findings) counts[finding.level] = (counts[finding.level] || 0) + 1
  return counts
}

function hasCode(result, code) {
  return result.findings.some((finding) => finding.code === code)
}

function check(failures, condition, message) {
  if (!condition) failures.push(message)
}

function runCase(name, fn) {
  const failures = []
  try {
    fn(failures)
  } catch (error) {
    failures.push(`threw: ${error.stack || error.message}`)
  }
  return { name, failures, passed: failures.length === 0 }
}

// ---- Fixtures -----------------------------------------------------------

function twoChoiceScene(sceneKey = '1101', menuLine = 10) {
  const first = MENU(menuLine)
  const second = MENU(menuLine + 10)
  const third = MENU(menuLine + 20)
  const body = [
    LABEL(1, 'Z00'),
    first,
    IF(menuLine + 1, [
      [EQ(1089, 0), [second]],
      [EQ(1089, 1), [third]],
    ]),
  ]
  return makeIr({ [sceneKey]: body }, [first, second, third])
}

function fixtureMenuBijection() {
  const failures = []
  const ir = twoChoiceScene()
  const guide = makeGuide(ir, {
    links: { p10_c0: 'p20_parent', p10_c1: 'p30_parent' },
  })
  const result = runAll(ir, guide)
  check(failures, result.counts.ERROR === 0, `baseline: expected 0 ERROR, got ${JSON.stringify(result.counts)}`)
  check(
    failures,
    hasCode(result.legacy, 'MENU_CHOICE_SERIAL_MISSING') === false,
    'baseline: unexpected serial mismatch',
  )

  const mutated = JSON.parse(JSON.stringify(guide))
  mutated.pages[0].menus[0].choices[0].serial = 'deadbeef'
  mutated.pages[0].nodes.p10_c0.serial = 'deadbeef'
  const bad = runAll(ir, mutated)
  check(failures, hasCode(bad.legacy, 'MENU_CHOICE_SERIAL_MISSING'), 'mutated serial: expected ERROR')
  check(failures, hasCode(bad.legacy, 'MENU_CHOICE_SERIAL_EXTRA'), 'mutated serial: expected extra-serial ERROR')
  return { name: 'IR menu bijection and serial mutation', failures }
}

function fixtureParallelFanout() {
  const failures = []
  const ir = twoChoiceScene()
  const guide = makeGuide(ir, {
    links: { p10_c0: 'p20_parent', p10_c1: 'p30_parent' },
    extraEdges: [{ id: 'p10_c0-p10_c1', from: 'p10_c0', to: 'p10_c1', source: 'direct' }],
  })
  const result = runAll(ir, guide)
  check(failures, hasCode(result.legacy, 'MENU_SIBLING_SERIAL_CHAIN'), 'sibling chain: expected ERROR')
  return { name: 'parallel fan-out rejects serial chaining', failures }
}

function fixtureFeasibleEdgeRemoved() {
  const failures = []
  const ir = twoChoiceScene()
  const guide = makeGuide(ir, {
    links: { p10_c0: 'p20_parent', p10_c1: 'p30_parent' },
  })
  const ok = runAll(ir, guide)
  check(failures, ok.counts.ERROR === 0, `baseline: expected 0 ERROR, got ${ok.counts.ERROR}`)

  const mutated = JSON.parse(JSON.stringify(guide))
  mutated.sections[0].edges = mutated.sections[0].edges.filter((edge) => edge.id !== 'p10_c1-p30_parent')
  const bad = runAll(ir, mutated)
  check(failures, hasCode(bad.irChecks, 'MISSING_FEASIBLE_SUCCESSOR'), 'removed guide edge: expected ERROR')
  return { name: 'feasible successor missing from guide', failures }
}

function fixtureInfeasibleEdge() {
  const failures = []
  const first = MENU(10)
  const impossible = MENU(40)
  const possible = MENU(30)
  const body = [
    LABEL(1, 'Z00'),
    first,
    IF(11, [
      [
        EQ(1089, 0),
        [ASSIGN(500, LIT(0), 12), IF(13, [[EQ(500, 1), [impossible]], [EQ(500, 0), [possible]]])],
      ],
    ]),
  ]
  const ir = makeIr({ '1201': body }, [first, impossible, possible])
  const guide = makeGuide(ir, {
    links: { p10_c0: 'p40_parent', p10_c1: 'p30_parent' },
  })
  const result = runAll(ir, guide)
  check(failures, hasCode(result.irChecks, 'GUIDE_EDGE_INFEASIBLE'), 'impossible edge: expected GUIDE_EDGE_INFEASIBLE')
  return { name: 'guard contradiction rejects impossible guide edge', failures }
}

function fixtureOrderedElseIf() {
  const failures = []
  const first = MENU(10)
  const a = MENU(20)
  const b = MENU(30)
  const c = MENU(40)
  const body = [
    LABEL(1, 'Z00'),
    IF(5, [
      [GE(1, 0), [a]],
      [EQ(1, 1), [b]],
    ], [c]),
  ]
  const ir = makeIr({ '1301': body }, [first, a, b, c])
  const model = modelFor(ir, makeGuide(ir))
  const entry = model.scenes.get('1301').cfg.entryId
  const known = exploreSuccessors(model.model, '1301', entry, { stopAtMenu: true, seed: { 'F[1]': 1 } })
  const lines = [...known.sites.values()].map((site) => site.line)
  check(failures, lines.includes(20), 'ordered elseif F=1: expected arm A')
  check(failures, !lines.includes(30), 'ordered elseif F=1: arm B must be unreachable')
  check(failures, !lines.includes(40), 'ordered elseif F=1: ELSE must be unreachable')

  const unknown = exploreSuccessors(model.model, '1301', entry, { stopAtMenu: true })
  const unknownLines = [...unknown.sites.values()].map((site) => site.line)
  check(failures, unknownLines.includes(20), 'ordered elseif unknown: A possible')
  check(failures, !unknownLines.includes(30), 'ordered elseif unknown: B must not be reached via F=1')
  check(failures, unknownLines.includes(40), 'ordered elseif unknown: ELSE possible')

  const repeated = [
    LABEL(1, 'Z00'),
    IF(5, [[EQ(1, 1), [a]], [EQ(1, 1), [b]]], [c]),
  ]
  const repeatedIr = makeIr({ '1302': repeated }, [first, a, b, c])
  const repeatedModel = modelFor(repeatedIr, makeGuide(repeatedIr))
  const repeatedRun = exploreSuccessors(repeatedModel.model, '1302', repeatedModel.scenes.get('1302').cfg.entryId, {
    stopAtMenu: true,
  })
  const repeatedLines = [...repeatedRun.sites.values()].map((site) => site.line)
  check(failures, repeatedLines.includes(20), 'repeated guard unknown: first arm possible')
  check(failures, !repeatedLines.includes(30), 'repeated guard unknown: second arm must conflict')
  check(failures, repeatedLines.includes(40), 'repeated guard unknown: ELSE possible')
  return { name: 'ordered ELSEIF and repeated guards', failures }
}

function fixtureSwitchDefault() {
  const failures = []
  const body = [
    LABEL(1, 'Z00'),
    SWITCH(5, REG(1), [
      [0, [MENU(10)]],
      [1, [MENU(20)]],
    ]),
    MENU(30),
  ]
  const ir = makeIr({ '1401': body }, [MENU(10), MENU(20), MENU(30)])
  const model = modelFor(ir, makeGuide(ir))
  const entry = model.scenes.get('1401').cfg.entryId
  const matched = exploreSuccessors(model.model, '1401', entry, { stopAtMenu: true, seed: { 'F[1]': 1 } })
  check(failures, [...matched.sites.values()].map((s) => s.line).join(',') === '20', 'switch F=1: expected case 1 only')
  const fallthrough = exploreSuccessors(model.model, '1401', entry, { stopAtMenu: true, seed: { 'F[1]': 9 } })
  check(
    failures,
    [...fallthrough.sites.values()].map((s) => s.line).join(',') === '30',
    'switch no matching case: expected statement after switch',
  )
  const unknown = exploreSuccessors(model.model, '1401', entry, { stopAtMenu: true })
  const lines = [...unknown.sites.values()].map((s) => s.line).sort((a, b) => a - b)
  check(failures, lines.join(',') === '10,20,30', `switch unknown: expected all cases + default, got ${lines}`)
  return { name: 'SWITCH matching case and default fall-through', failures }
}

function fixtureCallEntryReturn() {
  const failures = []
  const a = MENU(10)
  const caller = MENU(20)
  const calleeMenu = MENU(100, 'SELMSG', 1)
  const callerBody = [
    LABEL(1, 'Z00'),
    a,
    IF(11, [[EQ(1089, 0), [FARCALL(12, '1502', 0), caller]]]),
  ]
  const calleeBody = [
    LABEL(1, 'Z00'),
    calleeMenu,
    IF(101, [[EQ(1089, 0), [RETURN(110)]]]),
  ]
  const ir = makeIr({ '1501': callerBody, '1502': calleeBody }, [a, caller, calleeMenu])
  const guide = makeGuide(ir, { links: { p10_c0: 'p100_parent', p10_c1: 'p20_parent' } })
  const { model } = modelFor(ir, guide)
  const entry = model.scenes
    .get('1501')
    .scene.menus.find((m) => m.line === 10)
  const menuNode = model.scenes.get('1501').cfg.nodes[entry.cfgId]
  // choice 0 dispatch entry is the FARCALL node
  const dispatch = menuNode.dispatch.arms.find((arm) => arm.value === 0).entry
  const first = exploreSuccessors(model, '1501', dispatch, { stopAtMenu: true, seed: { 'F[1089]': 0 } })
  check(failures, [...first.sites.values()].some((site) => site.sceneKey === '1502' && site.line === 100), 'call entry: callee menu must be found')
  const through = exploreSuccessors(model, '1501', dispatch, { stopAtMenu: false, seed: { 'F[1089]': 0 } })
  check(
    failures,
    [...through.sites.values()].some((site) => site.sceneKey === '1501' && site.line === 20),
    'call return: caller continuation must be reachable after RET',
  )
  return { name: 'FARCALL entry and RET continuation', failures }
}

function fixtureMilestonePath() {
  const failures = []
  const ir = twoChoiceScene()
  const guide = makeGuide(ir, {
    links: { p10_c0: 'date0', p10_c1: 'p30_parent' },
    extraNodes: [{ id: 'date0', kind: 'date' }],
    extraEdges: [{ id: 'date0-p20_parent', from: 'date0', to: 'p20_parent', source: 'direct' }],
  })
  const result = runAll(ir, guide)
  check(failures, result.counts.ERROR === 0, `milestone path: expected 0 ERROR, got ${result.counts.ERROR}`)
  return { name: 'date milestone between choice and anchored menu', failures }
}

function outcomeGuide(variant) {
  const first = MENU(10)
  const body = [LABEL(1, 'Z00'), first]
  if (variant === 'compatible') {
    body.push(
      IF(11, [
        [EQ(1089, 0), [GOTO(12, 'END')]],
        [EQ(1089, 1), [GOTO(13, 'END')]],
      ]),
      LABEL(30, 'END'),
      RETURNTITLE(31),
    )
    return makeIr({ '1601': body }, [first])
  }
  body.push(
    IF(11, [
      [EQ(1089, 0), [JUMP(12, '1602')]],
      [EQ(1089, 1), [JUMP(13, '1603')]],
    ]),
  )
  return makeIr(
    {
      '1601': body,
      '1602': [LABEL(1, 'Z00'), RETURNTITLE(2)],
      '1603': [LABEL(1, 'Z00'), RETURNTITLE(2)],
    },
    [first],
  )
}

function outcomeFixture(variant) {
  const ir = outcomeGuide(variant)
  const extraNodes = [{ id: 's0', kind: 'selection' }, { id: 's1', kind: 'selection' }, { id: 'quit', kind: 'quit', terminal: true }]
  const guide = makeGuide(ir, {
    links: { p10_c0: 's0', p10_c1: 's1' },
    extraNodes,
    extraEdges: [
      { id: 's0-quit', from: 's0', to: 'quit', source: 'direct' },
      { id: 's1-quit', from: 's1', to: 'quit', source: 'direct' },
    ],
  })
  return runAll(ir, guide)
}

function narrativeOutcomeFixture(mode) {
  const m10 = MENU(10, 'SELMSG', 1)
  const m20 = MENU(20, 'SELMSG', 1)
  const distinctLines = mode === 'distinctLines'
  const distinctNarratives = mode !== 'same'
  const body = [
    LABEL(1, 'Z00'),
    NARRATIVE(2, ['04990001']),
    m10,
    IF(11, [
      [
        EQ(1089, 0),
        [
          NARRATIVE(12, [distinctNarratives ? '04990011' : '04990099']),
          GOTO(13, distinctLines ? 'END1' : 'END'),
        ],
      ],
    ]),
    m20,
    IF(21, [
      [
        EQ(1089, 0),
        [
          NARRATIVE(22, [distinctNarratives ? '04990012' : '04990099']),
          GOTO(23, distinctLines ? 'END2' : 'END'),
        ],
      ],
    ]),
  ]
  if (distinctLines) {
    body.push(LABEL(30, 'END1'), RETURNTITLE(31), LABEL(40, 'END2'), RETURNTITLE(41))
  } else {
    body.push(LABEL(30, 'END'), RETURNTITLE(31))
  }
  return makeIr({ '2101': body }, [m10, m20])
}

function guideForNarrativeOutcome(ir) {
  return makeGuide(ir, {
    links: { p10_c0: 's0', p20_c0: 's1' },
    extraNodes: [
      { id: 's0', kind: 'selection' },
      { id: 's1', kind: 'selection' },
      { id: 'quit', kind: 'quit', terminal: true },
    ],
    extraEdges: [
      { id: 's0-quit', from: 's0', to: 'quit', source: 'direct' },
      { id: 's1-quit', from: 's1', to: 'quit', source: 'direct' },
    ],
  })
}

function stagingOutcomeFixture(sameAssets = false) {
  const m10 = MENU(10, 'SELMSG', 1)
  const m20 = MENU(20, 'SELMSG', 1)
  const body = [
    LABEL(1, 'Z00'),
    m10,
    IF(11, [[EQ(1089, 0), [STAGING(12, sameAssets ? 'a001' : 'a001'), GOTO(13, 'END')]]]),
    m20,
    IF(21, [[EQ(1089, 0), [STAGING(22, sameAssets ? 'a001' : 'a002'), GOTO(23, 'END')]]]),
    LABEL(30, 'END'),
    RETURNTITLE(31),
  ]
  const ir = makeIr({ '2401': body }, [m10, m20])
  return { ir, guide: guideForNarrativeOutcome(ir) }
}

function fixtureTerminalNarrativePresentation() {
  const failures = []
  const same = runAll(narrativeOutcomeFixture('same'), guideForNarrativeOutcome(narrativeOutcomeFixture('same')))
  check(
    failures,
    same.irChecks.findings.some((f) => f.code === 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH'),
    'same terminal presentation with earlier dialogue variance: expected match',
  )
  const distinctIr = narrativeOutcomeFixture('distinctLines')
  const distinct = runAll(distinctIr, guideForNarrativeOutcome(distinctIr))
  check(
    failures,
    distinct.irChecks.findings.some(
      (f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' && f.level === 'ERROR',
    ),
    'distinct terminal staging/lines: expected distinct-presentation ERROR',
  )
  const finding = distinct.irChecks.findings.find(
    (f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION',
  )
  check(
    failures,
    finding?.sources?.some((source) => source.narrative?.some((span) => span.serials?.includes('04990011'))),
    'distinct presentation: diagnostics must preserve narrative serials',
  )
  check(
    failures,
    finding?.sources?.every((source) => source.witnessNodeId),
    'distinct presentation: diagnostics must preserve source witness node ids',
  )
  const ambiguousIr = narrativeOutcomeFixture('ambiguous')
  const ambiguous = runAll(ambiguousIr, guideForNarrativeOutcome(ambiguousIr))
  check(
    failures,
    ambiguous.irChecks.findings.some((f) => f.code === 'ENDING_PRESENTATION_AMBIGUOUS'),
    'pre-convergence dialogue variance: expected explicit EVIDENCE_GAP',
  )
  check(
    failures,
    !ambiguous.irChecks.findings.some((f) => f.level === 'ERROR'),
    'pre-convergence dialogue variance: must not be classified as distinct endings',
  )
  const staging = stagingOutcomeFixture(false)
  const stagingRun = runAll(staging.ir, staging.guide)
  check(
    failures,
    stagingRun.irChecks.findings.some(
      (f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' && f.level === 'ERROR',
    ),
    'distinct staging assets: expected distinct-ending ERROR',
  )
  const sameStaging = stagingOutcomeFixture(true)
  const sameStagingRun = runAll(sameStaging.ir, sameStaging.guide)
  check(
    failures,
    !sameStagingRun.irChecks.findings.some((f) => f.level === 'ERROR'),
    'same staging asset on different lines: must not be classified as distinct',
  )
  return { name: 'terminal narrative/staging presentation vs dialogue variance', failures }
}

function endingWitnessFixture({ mode = 'same', remap = false, missing = false, split = false } = {}) {
  const m10 = MENU(10, 'SELMSG', 1)
  const m20 = MENU(20, 'SELMSG', 1)
  const distinct = mode === 'distinct'
  const contiguous = mode === 'contiguous'
  const body = [
    LABEL(1, 'Z00'),
    m10,
    IF(11, [[EQ(1089, 0), [NARRATIVE(12, ['22000011']), GOTO(13, 'END')]]]),
    m20,
    IF(21, [[EQ(1089, 0), [NARRATIVE(22, ['22000021']), GOTO(23, 'END')]]]),
    LABEL(30, 'END'),
    contiguous
      ? { op: 'narrative', line: 31, endLine: 32, firstSerial: '22000100', lastSerial: '22000101', count: 2 }
      : NARRATIVE(31, ['22000099']),
    RETURNTITLE(40),
  ]
  const ir = makeIr({ '2201': body }, [m10, m20])
  const guide = makeGuide(ir, {
    links: { p10_c0: 'quit', p20_c0: 'quit' },
    extraNodes: [{ id: 'quit', kind: 'quit', terminal: true }],
  })
  if (remap) {
    guide.sections[0].nodes = guide.sections[0].nodes.map((node) =>
      node.id === 'quit' ? { ...node, id: 'quit-remapped' } : node,
    )
    guide.sections[0].edges = guide.sections[0].edges.map((edge) =>
      edge.to === 'quit' ? { ...edge, id: `${edge.from}-quit-remapped`, to: 'quit-remapped' } : edge,
    )
  }
  if (split) {
    const quitNode = guide.sections[0].nodes.find((node) => node.id === 'quit')
    guide.sections[0].nodes.push({ ...quitNode, id: 'quit-2' })
    const incoming = guide.sections[0].edges.filter((edge) => edge.to === 'quit')
    if (incoming[1]) {
      incoming[1].to = 'quit-2'
      incoming[1].id = `${incoming[1].from}-quit-2`
    }
  }
  const target = remap ? 'quit-remapped' : 'quit'
  const edges = guide.sections[0].edges.filter((edge) =>
    split ? edge.to === 'quit' || edge.to === 'quit-2' : edge.to === target,
  )
  if (distinct) {
    edges[0].endingWitness = { scene: 'seen2201.ss', line: 12, serial: '22000011' }
    edges[1].endingWitness = { scene: 'seen2201.ss', line: 22, serial: '22000021' }
  } else if (contiguous) {
    for (const edge of edges) edge.endingWitness = { scene: 'seen2201.ss', line: 32, serial: '22000101' }
  } else {
    for (const edge of edges) edge.endingWitness = { scene: 'seen2201.ss', line: 31, serial: '22000099' }
  }
  if (missing) delete edges[1].endingWitness
  return runAll(ir, guide)
}

function stagingWitnessFixture({ witness }) {
  const m10 = MENU(10, 'SELMSG', 1)
  const m20 = MENU(20, 'SELMSG', 1)
  const body = [
    LABEL(1, 'Z00'),
    m10,
    IF(11, [[EQ(1089, 0), [NARRATIVE(12, ['22000011']), STAGING(12, 'a100'), GOTO(13, 'END')]]]),
    m20,
    IF(21, [[EQ(1089, 0), [NARRATIVE(22, ['22000021']), STAGING(22, 'a200'), GOTO(23, 'END')]]]),
    LABEL(30, 'END'),
    RETURNTITLE(31),
  ]
  const ir = makeIr({ '2501': body }, [m10, m20])
  const guide = makeGuide(ir, {
    links: { p10_c0: 'quit', p20_c0: 'quit' },
    extraNodes: [{ id: 'quit', kind: 'quit', terminal: true }],
  })
  const edge = guide.sections[0].edges.find((item) => item.from === 'p10_c0' && item.to === 'quit')
  edge.endingWitness = { scene: 'seen2501.ss', ...witness }
  return runAll(ir, guide)
}

function kyouWitnessFixture({ swapped = false } = {}) {
  const m10 = MENU(10, 'SELMSG', 2)
  const body = [
    LABEL(1, 'Z00'),
    m10,
    IF(11, [
      [EQ(1089, 0), [ASSIGN(314, LIT(1), 12), JUMP(13, '2603')]],
      [EQ(1089, 1), [JUMP(14, '2603')]],
    ]),
  ]
  const witnessScene = [
    LABEL(1, 'Z00'),
    IF(5, [
      [EQ(314, 0), [STAGING(14, 'a0')]],
      [EQ(314, 1), [STAGING(20, 'a1')]],
    ]),
    RETURNTITLE(30),
  ]
  const ir = makeIr({ '2601': body, '2603': witnessScene }, [m10])
  const guide = makeGuide(ir, {
    links: { p10_c0: 'quit-day', p10_c1: 'quit-eve' },
    extraNodes: [
      { id: 'quit-day', kind: 'quit', terminal: true },
      { id: 'quit-eve', kind: 'quit', terminal: true },
    ],
  })
  const day = guide.sections[0].edges.find((edge) => edge.from === 'p10_c0')
  const evening = guide.sections[0].edges.find((edge) => edge.from === 'p10_c1')
  day.endingWitness = { scene: 'seen2603.ss', line: swapped ? 20 : 14, asset: swapped ? 'a1' : 'a0' }
  evening.endingWitness = { scene: 'seen2603.ss', line: swapped ? 14 : 20, asset: swapped ? 'a0' : 'a1' }
  return runAll(ir, guide)
}

function fixtureKyouBranchWitness() {
  const failures = []
  const correct = kyouWitnessFixture({ swapped: false })
  check(
    failures,
    correct.irChecks.findings.filter((f) => f.code === 'ENDING_WITNESS_VERIFIED').length === 2,
    'correct day/evening witnesses: both options must verify',
  )
  check(
    failures,
    !correct.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MISMATCH'),
    'correct day/evening witnesses: no mismatch',
  )
  const swapped = kyouWitnessFixture({ swapped: true })
  check(
    failures,
    swapped.irChecks.findings.filter((f) => f.code === 'ENDING_WITNESS_MISMATCH').length === 2,
    'swapped day/evening witnesses: both must be rejected by branch state',
  )
  check(
    failures,
    !swapped.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_VERIFIED'),
    'swapped day/evening witnesses: neither may verify',
  )
  return { name: 'branch-state ending witnesses (day/evening swap)', failures }
}

function crossSceneRefFixture({ overwrite = false } = {}) {
  const m10 = MENU(10, 'SELMSG', 1)
  const scenes = {
    '2701': [
      LABEL(1, 'Z00'),
      m10,
      IF(11, [[EQ(1089, 0), [ASSIGN(200, LIT(1), 12), JUMP(13, '2702')]]]),
    ],
    '2702': [
      LABEL(1, 'Z00'),
      ...(overwrite ? [ASSIGN(200, LIT(0), 5)] : []),
      JUMP(6, '2703'),
    ],
    '2703': [LABEL(1, 'Z00'), IF(10, [[EQ(200, 1), [ASSIGN(201, LIT(1), 11)]]])],
  }
  const ir = makeIr(scenes, [m10])
  const guide = makeGuide(ir, {
    extraNodes: [{ id: 'cond', kind: 'condition' }],
  })
  const cond = guide.sections[0].nodes.find((node) => node.id === 'cond')
  cond.choiceRef = { sectionId: 'fixture/1', nodeId: 'p10_c0' }
  return runAll(ir, guide)
}

function fixtureCrossSceneDefUse() {
  const failures = []
  const positive = crossSceneRefFixture({ overwrite: false })
  const consumed = positive.irChecks.findings.find((f) => f.code === 'REF_CHOICE_VALUE_CONSUMED')
  check(failures, Boolean(consumed), 'cross-scene definition -> guard: expected consumed value')
  check(failures, consumed?.crossScene === true, 'cross-scene definition -> guard: expected crossScene=true')
  check(
    failures,
    consumed?.definition?.scene === '2701' && consumed?.guard?.scene === '2703',
    'cross-scene evidence must preserve definition and guard coordinates',
  )
  const overwrite = crossSceneRefFixture({ overwrite: true })
  check(
    failures,
    !overwrite.irChecks.findings.some((f) => f.code === 'REF_CHOICE_VALUE_CONSUMED'),
    'cross-scene overwrite: must not claim the original definition is consumed',
  )
  check(
    failures,
    hasCode(overwrite.irChecks, 'REF_CHOICE_OUTCOME_UNPROVEN'),
    'cross-scene overwrite: expected explicit unproven gap',
  )
  return { name: 'cross-scene definition/guard evidence and overwrite', failures }
}

function fixtureEdgeEndingWitness() {
  const failures = []
  const same = endingWitnessFixture({ mode: 'same' })
  check(
    failures,
    same.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MATCH'),
    'same edge endingWitness: expected verified match',
  )
  const split = endingWitnessFixture({ mode: 'same', split: true })
  check(
    failures,
    split.irChecks.findings.filter((f) => f.code === 'ENDING_WITNESS_VERIFIED').length >= 2,
    'singleton split entries: every supplied witness must be verified',
  )
  const distinct = endingWitnessFixture({ mode: 'distinct' })
  check(
    failures,
    distinct.irChecks.findings.some(
      (f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_WITNESS' && f.level === 'ERROR',
    ),
    'distinct edge endingWitness: expected incompatible-merge ERROR',
  )
  const remapped = endingWitnessFixture({ mode: 'distinct', remap: true })
  check(
    failures,
    remapped.irChecks.findings.some((f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_WITNESS'),
    'remapped destination: edge facts must still prove incompatibility',
  )
  const missing = endingWitnessFixture({ mode: 'same', missing: true })
  check(
    failures,
    missing.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MISSING'),
    'missing edge witness: expected evidence gap',
  )
  const contiguous = endingWitnessFixture({ mode: 'contiguous' })
  check(
    failures,
    contiguous.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MATCH'),
    'contiguous firstSerial/lastSerial witness: expected verified match',
  )
  const moved = endingWitnessFixture({ mode: 'contiguous' })
  for (const edge of moved.guide.sections[0].edges.filter((item) => item.endingWitness)) {
    edge.endingWitness.line = 31
    edge.endingWitness.serial = '22000101'
  }
  const movedRun = runAll(moved.ir, moved.guide)
  check(
    failures,
    movedRun.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MISMATCH' && f.level === 'ERROR'),
    'moved line with endpoint serial: expected exact-pairing ERROR',
  )
  const bad = endingWitnessFixture({ mode: 'same' })
  for (const edge of bad.guide.sections[0].edges.filter((item) => item.endingWitness)) {
    edge.endingWitness.serial = '99999999'
  }
  const rerun = runAll(bad.ir, bad.guide)
  check(
    failures,
    rerun.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_MISMATCH' && f.level === 'ERROR'),
    'unreachable witness serial: expected mismatch ERROR',
  )

  const assetSamePath = stagingWitnessFixture({ witness: { line: 12, serial: '22000011', asset: 'a100' } })
  check(
    failures,
    assetSamePath.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_VERIFIED'),
    'serial+asset on same path: expected verified fact',
  )
  const assetOtherPath = stagingWitnessFixture({ witness: { line: 12, serial: '22000011', asset: 'a200' } })
  check(
    failures,
    assetOtherPath.irChecks.findings.some(
      (f) => f.code === 'ENDING_WITNESS_UNRESOLVED' && f.reason === 'serial-and-asset-not-on-the-same-path',
    ),
    'serial+asset on mutually exclusive paths: expected EVIDENCE_GAP',
  )
  const assetWrongLine = stagingWitnessFixture({ witness: { line: 13, asset: 'a100' } })
  check(
    failures,
    assetWrongLine.irChecks.findings.some(
      (f) => f.code === 'ENDING_WITNESS_MISMATCH' && f.level === 'ERROR',
    ),
    'asset-only witness moved off its line: expected mismatch ERROR',
  )
  const assetRightLine = stagingWitnessFixture({ witness: { line: 12, asset: 'a100' } })
  check(
    failures,
    assetRightLine.irChecks.findings.some((f) => f.code === 'ENDING_WITNESS_VERIFIED'),
    'asset-only exact line: expected verified fact',
  )
  const wrongCombined = stagingWitnessFixture({ witness: { line: 12, serial: '22000099', asset: 'a100' } })
  check(
    failures,
    wrongCombined.irChecks.findings.some(
      (f) => f.code === 'ENDING_WITNESS_MISMATCH' && f.level === 'ERROR',
    ),
    'wrong serial with matching asset line: expected exact-fact mismatch',
  )
  return { name: 'edge endingWitness verification and mutations', failures }
}

function fixtureOutcomeEquivalence() {
  const failures = []
  const compatible = outcomeFixture('compatible')
  check(
    failures,
    compatible.irChecks.findings.some((f) => f.code === 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH'),
    'compatible merge: expected terminal-signature match',
  )
  const incompatible = outcomeFixture('incompatible')
  check(
    failures,
    incompatible.irChecks.findings.some(
      (f) => f.code === 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' && f.level === 'ERROR',
    ),
    'divergent merge: expected distinct-presentation ERROR',
  )
  check(
    failures,
    !incompatible.irChecks.findings.some((f) => f.code === 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH'),
    'divergent merge: must not claim a match',
  )
  return { name: 'merged ending terminal signatures and divergence', failures }
}

function refScene({ bypass }) {
  const first = MENU(10)
  const next = MENU(40)
  const base = [LABEL(1, 'Z00')]
  if (bypass) base.push(IF(5, [[EQ(300, 0), [first]]], [GOTO(6, 'SONOMAMA')]))
  else base.push(first)
  base.push(
    IF(11, [
      [EQ(1089, 0), [LABEL(12, 'SONOMAMA'), ASSIGN(200, LIT(0), 13), GOTO(14, 'AFTER')]],
      [EQ(1089, 1), [ASSIGN(201, LIT(1), 15), GOTO(16, 'AFTER')]],
    ]),
    LABEL(30, 'AFTER'),
    IF(35, [[EQ(200, 0), [next]]]),
  )
  return makeIr({ '1701': base }, [first, next])
}

function refGuide(
  ir,
  { includesSkipped = false, exact = true, opposite = false, badSerial = false, staleSerial = false, missingRef = false } = {},
) {
  const guide = makeGuide(ir, {
    links: { p10_c0: 'p40_parent' },
    extraNodes: [{ id: 'cond', kind: 'condition' }],
    extraEdges: [{ id: 'p10_parent-cond', from: 'p10_parent', to: 'cond', source: 'direct' }],
  })
  const cond = guide.sections[0].nodes.find((node) => node.id === 'cond')
  cond.conditionRef = missingRef
    ? { sectionId: 'fixture/1', nodeId: 'nowhere' }
    : { sectionId: 'fixture/1', nodeId: 'p10_parent' }
  if (exact) {
    cond.choiceRef = { sectionId: 'fixture/1', nodeId: opposite ? 'p10_c1' : 'p10_c0' }
  }
  if (includesSkipped) cond.includesSkipped = true
  if (badSerial) {
    cond.choiceRef = { sectionId: 'fixture/1', nodeId: 'p10_c0' }
    guide.pages[0].nodes.p10_c0.serial = 'deadbeef'
    const choice = guide.pages[0].menus.find((menu) => menu.parentId === 'p10_parent')?.choices?.[0]
    if (choice) choice.serial = 'deadbeef'
  }
  if (staleSerial) {
    cond.choiceRef = { sectionId: 'fixture/1', nodeId: 'p10_c0' }
    guide.pages[0].nodes.p10_c0.serial = 'deadbeef'
  }
  return guide
}

function fixtureHistoricalRefs() {
  const failures = []
  const ir = refScene({ bypass: true })
  const good = runAll(ir, refGuide(ir, { includesSkipped: true }))
  check(
    failures,
    good.irChecks.findings.some((f) => f.code === 'REF_CHOICE_VALUE_CONSUMED'),
    'choiceRef: expected exact choice/guard value proof',
  )
  check(
    failures,
    good.irChecks.findings.some((f) => f.code === 'INCLUDES_SKIPPED_BYPASS_VERIFIED'),
    'includesSkipped: expected same-arm bypass proof',
  )
  const missing = runAll(ir, refGuide(ir, { missingRef: true }))
  check(failures, hasCode(missing.irChecks, 'REF_TARGET_NOT_A_CHOICE'), 'missing conditionRef target: expected gap')
  const badChoice = runAll(ir, refGuide(ir, { badSerial: true }))
  check(failures, hasCode(badChoice.irChecks, 'REF_CHOICE_NOT_IN_IR'), 'bad choiceRef serial: expected ERROR')

  const wrongValueIr = JSON.parse(JSON.stringify(ir))
  const guardIf = wrongValueIr.scenes['1701'].body.find((op) => op.op === 'if' && op.line === 35)
  guardIf.arms[0].cond.right.value = 1
  const wrongValue = runAll(wrongValueIr, refGuide(wrongValueIr, { includesSkipped: false }))
  check(
    failures,
    hasCode(wrongValue.irChecks, 'REF_CHOICE_OUTCOME_UNPROVEN'),
    'wrong guard value: exact choice consumption must not verify',
  )
  check(
    failures,
    !hasCode(wrongValue.irChecks, 'REF_CHOICE_VALUE_CONSUMED'),
    'wrong guard value: must not claim consumption',
  )

  const stale = runAll(ir, refGuide(ir, { staleSerial: true }))
  check(failures, hasCode(stale.irChecks, 'REF_CHOICE_PAGE_SERIAL_STALE'), 'stale page serial: expected WARN')
  check(
    failures,
    !hasCode(stale.irChecks, 'REF_CHOICE_NOT_IN_IR'),
    'stale page serial: canonical menu serial must prevent a false ERROR',
  )

  const opposite = runAll(ir, refGuide(ir, { includesSkipped: true, opposite: true }))
  check(
    failures,
    hasCode(opposite.irChecks, 'INCLUDES_SKIPPED_OPPOSITE_ARM'),
    'opposite choice mutation: expected INCLUDES_SKIPPED_OPPOSITE_ARM',
  )
  check(
    failures,
    !opposite.irChecks.findings.some((f) => f.code === 'INCLUDES_SKIPPED_BYPASS_VERIFIED'),
    'opposite choice mutation: must not verify the bypass',
  )

  const parent = runAll(ir, refGuide(ir, { includesSkipped: true, exact: false }))
  check(
    failures,
    hasCode(parent.irChecks, 'INCLUDES_SKIPPED_CARD_SPECIFIC_UNPROVEN'),
    'parent-card includesSkipped: expected explicit card-specific gap',
  )

  const noBypassIr = refScene({ bypass: false })
  const noBypass = runAll(noBypassIr, refGuide(noBypassIr, { includesSkipped: true }))
  check(failures, hasCode(noBypass.irChecks, 'INCLUDES_SKIPPED_NO_BYPASS'), 'no bypass: expected ERROR')
  return { name: 'conditionRef/choiceRef def-use and includesSkipped bypass', failures }
}

function fixtureUnsupportedWitness() {
  const failures = []
  const first = MENU(10)
  const a = MENU(20)
  const b = MENU(30)
  const body = [
    LABEL(1, 'Z00'),
    first,
    IF(11, [
      [
        EQ(1089, 0),
        [
          IF(12, [
            [
              { op: '==', left: { op: 'external', code: 'player-name' }, right: LIT(1) },
              [a],
            ],
          ], [b]),
        ],
      ],
    ]),
  ]
  const ir = makeIr({ '1801': body }, [first, a, b])
  const guide = makeGuide(ir, { links: { p10_c0: 'p20_parent', p10_c1: 'p30_parent' } })
  const result = runAll(ir, guide)
  check(failures, hasCode(result.irChecks, 'SUCCESSOR_UNSUPPORTED_WITNESS'), 'external guard: expected unsupported witness gap')
  check(failures, !hasCode(result.irChecks, 'MISSING_FEASIBLE_SUCCESSOR'), 'external guard: must not be a concrete ERROR')
  return { name: 'external values are evidence gaps, not witnesses', failures }
}

function fixtureDefUse() {
  const failures = []
  const ir = refScene({ bypass: true })
  const scenes = buildIrScenes(ir)
  const analysis = buildDefUse(scenes.get('1701'))
  const guard = scenes
    .get('1701')
    .cfg.nodes.find((node) => node.kind === 'if' && node.arms.some((arm) => JSON.stringify(arm.condAst).includes('"slot":200')))
  const defs = analysis.reachingByRegister(guard.id).get('F[200]') || []
  check(failures, defs.some((def) => def.line === 12), 'reaching defs: expected write at line 12')
  const menuDef = [...analysis.defs.values()].find((def) => def.kind === 'menu')
  check(failures, menuDef && menuDef.register === 'F[1089]', 'reaching defs: expected menu selection definition')
  return { name: 'reaching definitions include writes and menu selections', failures }
}

function fixtureIrDiff() {
  const failures = []
  const a = twoChoiceScene()
  const b = JSON.parse(JSON.stringify(a))
  b.menus[0].line = 99
  b.scenes['1101'].body[1].line = 99
  b.scenes['1101'].body[2].arms[0].cond.right.value = 7
  b.scenes['1101'].body.push(RETURN(500))
  const diff = compareIr(a, b)
  check(failures, diff.menus.removed.length + diff.menus.added.length > 0, 'diff: menu change not detected')
  check(failures, diff.guards.changed.length > 0, 'diff: guard change not detected')
  check(failures, diff.terminals.added.length > 0, 'diff: terminal change not detected')
  return { name: 'IR diff detects menu, guard and terminal changes', failures }
}

function fixtureStagingTransparency() {
  const failures = []
  const first = MENU(10)
  const next = MENU(20)
  const body = [
    LABEL(1, 'Z00'),
    first,
    IF(11, [[EQ(1089, 0), [STAGING(15, 'a001'), STAGING(16, 'a002'), next]]]),
  ]
  const ir = makeIr({ '2301': body }, [first, next])
  const guide = makeGuide(ir, { links: { p10_c0: 'p20_parent', p10_c1: 'p20_parent' } })
  const { model } = modelFor(ir, guide)
  const scriptMenu = model.scenes.get('2301').scene.menus.find((menu) => menu.line === 10)
  const menuNode = model.scenes.get('2301').cfg.nodes[scriptMenu.cfgId]
  const entry = menuNode.dispatch.arms.find((arm) => arm.value === 0).entry
  const run = exploreSuccessors(model, '2301', entry, { stopAtMenu: true, seed: { 'F[1089]': 0 } })
  check(failures, [...run.sites.values()].some((site) => site.line === 20), 'staging: must be transparent for menu reachability')
  check(failures, run.gaps.length === 0, 'staging: must not create control-flow gaps')

  const moved = JSON.parse(JSON.stringify(ir))
  moved.scenes['2301'].body[2].arms[0].body[0].line = 99
  const diff = compareIr(ir, moved)
  check(failures, diff.staging.changed.length === 0, 'staging: same asset on another line is the same resource')
  return { name: 'staging observations are transparent and asset-keyed', failures }
}

function fixtureNarrativeTransparency() {
  const failures = []
  const first = MENU(10)
  const a = MENU(20)
  const b = MENU(30)
  const narrative = { op: 'narrative', line: 15, endLine: 18, serials: ['04090010', '04090020'] }
  const body = [
    LABEL(1, 'Z00'),
    first,
    IF(11, [
      [EQ(1089, 0), [narrative, a]],
      [EQ(1089, 1), [b]],
    ]),
  ]
  const ir = makeIr({ '1901': body }, [first, a, b])
  const guide = makeGuide(ir, { links: { p10_c0: 'p20_parent', p10_c1: 'p30_parent' } })
  const { model } = modelFor(ir, guide)
  const scriptMenu = model.scenes.get('1901').scene.menus.find((menu) => menu.line === 10)
  const menuNode = model.scenes.get('1901').cfg.nodes[scriptMenu.cfgId]
  const entry = menuNode.dispatch.arms.find((arm) => arm.value === 0).entry
  const run = exploreSuccessors(model, '1901', entry, { stopAtMenu: true, seed: { 'F[1089]': 0 } })
  check(failures, [...run.sites.values()].some((site) => site.line === 20), 'narrative: must be transparent for menu reachability')
  check(failures, run.gaps.length === 0, `narrative: must not create control-flow gaps (${JSON.stringify(run.gaps)})`)

  const changed = JSON.parse(JSON.stringify(ir))
  changed.scenes['1901'].body[2].arms[0].body[0].serials = ['04090099']
  const diff = compareIr(ir, changed)
  check(failures, diff.narratives.changed.length === 1, 'narrative: diff must preserve/compare narrative coordinates')
  return { name: 'narrative spans are transparent and diff-visible', failures }
}

function fixtureDelayedDispatch() {
  const failures = []
  const first = MENU(10)
  const next = MENU(20)
  const body = [
    LABEL(1, 'Z00'),
    first,
    // Intervening write before a later, deliberately non-immediate dispatch.
    ASSIGN(700, LIT(1), 12),
    IF(13, [[EQ(1089, 0), [next]]]),
  ]
  const ir = makeIr({ '2001': body }, [first, next])
  const guide = makeGuide(ir, { links: { p10_c0: 'p20_parent', p10_c1: 'p20_parent' } })
  const { model } = modelFor(ir, guide)
  const scriptMenu = model.scenes.get('2001').scene.menus.find((menu) => menu.line === 10)
  const menuNode = model.scenes.get('2001').cfg.nodes[scriptMenu.cfgId]
  const resolved = resolveChoiceEntry(model, menuNode, 1)
  check(failures, resolved.entry != null, 'delayed dispatch: walker must still have an entry')
  const run = exploreSuccessors(model, '2001', resolved.entry, {
    stopAtMenu: true,
    seed: { 'F[1089]': 1 },
  })
  check(
    failures,
    [...run.sites.values()].some((site) => site.line === 20),
    'delayed dispatch: intervening assignment + later IF(choice) must reach menu 20',
  )
  return { name: 'delayed dispatch after intervening assignments', failures }
}

export function runIrVerifierSuite() {
  const cases = [
    runCase('IR menu bijection and serial mutation', (f) => fixtureMenuBijection().failures.push(...f)),
    runCase('parallel fan-out', (f) => fixtureParallelFanout().failures.push(...f)),
    runCase('feasible successor missing', (f) => fixtureFeasibleEdgeRemoved().failures.push(...f)),
    runCase('infeasible guide edge', (f) => fixtureInfeasibleEdge().failures.push(...f)),
    runCase('ordered ELSEIF and repeated guards', (f) => fixtureOrderedElseIf().failures.push(...f)),
    runCase('SWITCH case/default', (f) => fixtureSwitchDefault().failures.push(...f)),
    runCase('FARCALL entry and RET', (f) => fixtureCallEntryReturn().failures.push(...f)),
    runCase('date milestone path', (f) => fixtureMilestonePath().failures.push(...f)),
    runCase('ending equivalence and mutation', (f) => fixtureOutcomeEquivalence().failures.push(...f)),
    runCase('terminal narrative presentation', (f) => fixtureTerminalNarrativePresentation().failures.push(...f)),
    runCase('edge endingWitness', (f) => fixtureEdgeEndingWitness().failures.push(...f)),
    runCase('branch-state ending witnesses', (f) => fixtureKyouBranchWitness().failures.push(...f)),
    runCase('cross-scene definition/guard evidence', (f) => fixtureCrossSceneDefUse().failures.push(...f)),
    runCase('staging transparency', (f) => fixtureStagingTransparency().failures.push(...f)),
    runCase('historical refs and includesSkipped', (f) => fixtureHistoricalRefs().failures.push(...f)),
    runCase('unsupported witness', (f) => fixtureUnsupportedWitness().failures.push(...f)),
    runCase('reaching definitions', (f) => fixtureDefUse().failures.push(...f)),
    runCase('IR diff', (f) => fixtureIrDiff().failures.push(...f)),
    runCase('narrative transparency', (f) => fixtureNarrativeTransparency().failures.push(...f)),
    runCase('delayed dispatch', (f) => fixtureDelayedDispatch().failures.push(...f)),
  ]
  return { cases, passed: cases.every((item) => item.passed) }
}
