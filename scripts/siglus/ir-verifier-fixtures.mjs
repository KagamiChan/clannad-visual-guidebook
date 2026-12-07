// Offline fixture + mutation suite for the guidebook <-> Formal IR verifier.
//
// Every fixture is built from schemaVersion 1 compact statement tuples and a
// minimal synthetic guide. The suite proves:
//   * positive parity for each rule,
//   * active rejection when a guide edge/menu/merge/ref is mutated,
//   * genuine flows: cross-scene register definitions, an opposite skipped arm,
//     and staged ending presentations,
//   * the locked report shape and CLI exit codes (0 clean / 1 findings /
//     2 invalid inputs), and the IR diff CLI (0 identical / 1 changed).
//
// It never reads Steam `.ss` files or the real guide data.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildReport } from './verify-report.mjs'
import { indexIr } from './ir-model.mjs'
import { diffIrFiles } from '../diff-game-logic-ir.mjs'
import { runCli as runVerifierCli } from '../verify-script-consistency.mjs'

const HASH = (char) => char.repeat(8)
const SHA = (char) => char.repeat(64)

// ---- Builders -------------------------------------------------------------

export function irSnapshot(scenes, menus) {
  return {
    schemaVersion: 1,
    provenance: {
      appId: '324160',
      buildId: '6751983',
      depotId: '324163',
      scenePck: { file: 'SceneZH.pck', sha256: SHA('a') },
      includes: [{ file: '_CL_sys01.inc', sha256: SHA('b') }],
    },
    menus,
    scenes,
  }
}

export function menuEntry(scene, line, serials, kind = 'SELMSG') {
  return { scene, line, kind, serials }
}

export function pageMenu({ page = 1, parentId, scene, line, choices }) {
  return {
    id: `${page}:${parentId}:${scene}:${line}`,
    scriptMenuId: `${scene}:${line}`,
    page,
    parentId,
    scene: `seen${scene}.ss`,
    menuLine: line,
    role: 'live-choice',
    noteId: null,
    variantNoteId: null,
    variants: null,
    choices: choices.map((choice, index) => ({
      nodeId: choice.nodeId,
      serial: String(choice.serial).padStart(8, '0'),
      index,
      extra: false,
      textId: `menu.fixture.choice.${index}.text`,
      outcome: null,
    })),
  }
}

export function guideNode(id, kind = 'selection', extra = {}) {
  return {
    id,
    kind,
    textId: `node.${id}.text`,
    anchors: [],
    jumps: [],
    clicks: { box: 0, line: 0 },
    page: 1,
    routeBadges: [],
    asideNoteIds: [],
    ...extra,
  }
}

export function sectionDoc(sectionId, nodes, edges, route = 'fixture') {
  return {
    schemaVersion: 2,
    sectionId,
    route,
    titleId: `section.${sectionId}.title`,
    subtitle: null,
    sourcePages: [1],
    nodes,
    edges: edges.map((edge, index) => ({
      id: `e${index}`,
      from: edge.from,
      to: edge.to,
      source: 'fixture',
      kind: edge.kind || 'flow',
    })),
    subgraphs: [],
    externalJumps: [],
    dateMilestones: [],
  }
}

export function menuGraph(menu, extraEdges = []) {
  const nodes = [guideNode(menu.parentId)]
  const edges = []
  for (const choice of menu.choices) {
    nodes.push(guideNode(choice.nodeId, 'option'))
    edges.push({ from: menu.parentId, to: choice.nodeId })
  }
  return { nodes, edges: [...edges, ...extraEdges] }
}

function writeFixture({ ir, menus, sections }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clannad-ir-fixture-'))
  const dataRoot = path.join(root, 'data')
  const irPath = path.join(root, 'game-logic-ir.json')
  fs.mkdirSync(path.join(dataRoot, 'menus', 'pages'), { recursive: true })
  fs.mkdirSync(path.join(dataRoot, 'sections'), { recursive: true })
  fs.writeFileSync(irPath, `${JSON.stringify(ir, null, 2)}\n`)
  fs.writeFileSync(
    path.join(dataRoot, 'menus', 'pages', '1.json'),
    `${JSON.stringify({ schemaVersion: 2, page: 1, nodes: {}, menus, referencedMenus: [] }, null, 2)}\n`,
  )
  for (const section of sections) {
    const [route, name] = section.sectionId.split('/')
    const dir = path.join(dataRoot, 'sections', route)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(section, null, 2)}\n`)
  }
  return { root, dataRoot, irPath }
}

function reportFor({ ir, menus, sections, section }) {
  const fixture = writeFixture({ ir, menus, sections })
  const built = buildReport({ ir: indexIr(ir), irPath: fixture.irPath, dataRoot: fixture.dataRoot, section })
  return { ...fixture, built }
}

// ---- Assertions -----------------------------------------------------------

function check(failures, condition, message) {
  if (!condition) failures.push(message)
}

function hasFinding(report, { level, rule, code, nodeId, scene, line }) {
  return report.findings.some(
    (finding) =>
      (!level || finding.level === level) &&
      (!rule || finding.rule === rule) &&
      (!code || finding.witness?.code === code) &&
      (!nodeId || finding.nodeId === nodeId) &&
      (!scene || finding.scene === scene) &&
      (line == null || finding.line === line),
  )
}

function assertReportShape(failures, report) {
  const keys = Object.keys(report).sort().join(',')
  check(
    failures,
    keys === 'counts,coverage,findings,irSha256,schemaVersion',
    `report keys must be exact §1.5 B (got ${keys})`,
  )
  check(failures, report.schemaVersion === 1, 'report.schemaVersion must be 1')
  check(failures, /^[0-9a-f]{64}$/.test(report.irSha256), 'report.irSha256 must be a sha256')
  check(
    failures,
    Object.keys(report.counts).sort().join(',') === 'error,evidenceGap,info,warn',
    'counts keys must be error/warn/evidenceGap/info',
  )
  check(
    failures,
    ['liveMenusMatched', 'liveMenusTotal', 'unmatched'].every((key) => key in report.coverage),
    'coverage must expose liveMenusMatched/liveMenusTotal/unmatched',
  )
  const rules = new Set([
    'MENU_BIJECTION',
    'UNREACHABLE_EDGE',
    'MISSING_GUIDE_EDGE',
    'INCOMPATIBLE_ENDING_MERGE',
    'POTENTIAL_DUPLICATE_ENDING',
    'CONDITION_REF',
  ])
  const levels = new Set(['ERROR', 'WARN', 'EVIDENCE_GAP', 'INFO'])
  let error = 0
  let warn = 0
  let gap = 0
  let info = 0
  for (const finding of report.findings) {
    check(
      failures,
      Object.keys(finding).sort().join(',') === 'level,line,message,nodeId,rule,scene,sectionId,witness',
      `finding keys must be exact (got ${Object.keys(finding).sort().join(',')})`,
    )
    check(failures, levels.has(finding.level), `invalid level ${finding.level}`)
    check(failures, rules.has(finding.rule), `invalid rule ${finding.rule}`)
    check(failures, typeof finding.message === 'string' && finding.message.length > 0, 'finding message required')
    check(failures, finding.witness && typeof finding.witness === 'object', 'finding witness required')
    if (finding.level === 'ERROR') error++
    else if (finding.level === 'WARN') warn++
    else if (finding.level === 'EVIDENCE_GAP') gap++
    else info++
  }
  check(failures, report.counts.error === error, 'counts.error must equal ERROR findings')
  check(failures, report.counts.warn === warn, 'counts.warn must equal WARN findings')
  check(failures, report.counts.evidenceGap === gap, 'counts.evidenceGap must equal EVIDENCE_GAP findings')
  check(failures, report.counts.info === info, 'counts.info must equal INFO findings')
}

// ---- Fixture 1: menus, fan-out, cross-scene successor ---------------------

export function fixtureTwoStep({ mutateMenus, mutateEdges } = {}) {
  const ir = irSnapshot(
    {
      1000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F10', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F10', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          20,
          [
            [20, ['==', 'F10', 1], [['jump', 22, '1001', 0]]],
            [24, ['==', 'F10', 2], [['jump', 26, '1002', 0]]],
          ],
          null,
        ],
        ['return', 30],
      ],
      1001: [
        ['label', 1, 'Z00'],
        ['menu', 40, 'SELMSG', [300, 400]],
        [
          'if',
          41,
          [
            [41, ['==', 'F1089', 0], [['nar', 42, 42, 7001, 7001, 1, HASH('1')]]],
            [44, ['==', 'F1089', 1], [['nar', 45, 45, 7002, 7002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 50],
      ],
      1002: [
        ['label', 1, 'Z00'],
        ['menu', 50, 'SELMSG', [500, 600]],
        [
          'if',
          51,
          [
            [51, ['==', 'F1089', 0], [['nar', 52, 52, 7003, 7003, 1, HASH('3')]]],
            [54, ['==', 'F1089', 1], [['nar', 55, 55, 7004, 7004, 1, HASH('4')]]],
          ],
          null,
        ],
        ['return', 60],
      ],
    },
    [menuEntry('1000', 10, [100, 200]), menuEntry('1001', 40, [300, 400]), menuEntry('1002', 50, [500, 600])],
  )
  const menuA = pageMenu({
    parentId: 'p1_box_0_0',
    scene: '1000',
    line: 10,
    choices: [
      { nodeId: 'p1_box_1_0', serial: 100 },
      { nodeId: 'p1_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'p2_box_0_0',
    scene: '1001',
    line: 40,
    choices: [
      { nodeId: 'p2_box_1_0', serial: 300 },
      { nodeId: 'p2_box_1_1', serial: 400 },
    ],
  })
  const menuC = pageMenu({
    parentId: 'p3_box_0_0',
    scene: '1002',
    line: 50,
    choices: [
      { nodeId: 'p3_box_1_0', serial: 500 },
      { nodeId: 'p3_box_1_1', serial: 600 },
    ],
  })
  const a = menuGraph(menuA)
  const b = menuGraph(menuB)
  const c = menuGraph(menuC)
  let nodes = [...a.nodes, ...b.nodes, ...c.nodes]
  let edges = [
    ...a.edges,
    ...b.edges,
    ...c.edges,
    { from: 'p1_box_1_0', to: 'p2_box_0_0' },
    { from: 'p1_box_1_1', to: 'p3_box_0_0' },
  ]
  if (mutateEdges) edges = mutateEdges(edges)
  let menus = [menuA, menuB, menuC]
  if (mutateMenus) menus = mutateMenus(menus, { menuA, menuB, menuC })
  return {
    ir,
    menus,
    sections: [sectionDoc('fixture/two-step', nodes, edges)],
  }
}

function caseTwoStep() {
  const failures = []
  const positive = reportFor(fixtureTwoStep()).built
  assertReportShape(failures, positive.report)
  const good = positive.report
  check(failures, good.counts.error === 0, `positive flow must have 0 ERROR (got ${good.counts.error})`)
  check(failures, good.coverage.liveMenusMatched === 3, 'positive flow must match all 3 live menus')
  check(
    failures,
    !hasFinding(good, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE' }),
    'positive cross-scene flow must not report a missing guide edge',
  )
  check(
    failures,
    !hasFinding(good, { code: 'SUCCESSOR_UNSUPPORTED_WITNESS' }),
    'cross-scene F10 written in 1000 must be carried into 1001, not reported unsupported',
  )

  // Menu serial mutation.
  const serial = reportFor(
    fixtureTwoStep({
      mutateMenus: (menus, { menuA }) => {
        const clone = structuredClone(menuA)
        clone.choices[0].serial = '00000999'
        return [clone, menus[1], menus[2]]
      },
    }),
  ).built.report
  check(
    failures,
    hasFinding(serial, { level: 'ERROR', rule: 'MENU_BIJECTION', nodeId: null }),
    'mutated guide serial must be rejected by menu bijection',
  )
  check(failures, serial.coverage.liveMenusMatched === 2, 'mutated serial must reduce exact coverage to 2/3')

  // Fan-out mutation.
  const fanout = reportFor(
    fixtureTwoStep({
      mutateEdges: (edges) => edges.filter((edge) => !(edge.from === 'p1_box_0_0' && edge.to === 'p1_box_1_1')),
    }),
  ).built.report
  check(
    failures,
    hasFinding(fanout, { level: 'ERROR', rule: 'MENU_BIJECTION', code: 'MENU_CHOICE_NOT_FANOUT' }),
    'serial-chained / missing sibling edge must be rejected',
  )

  // Missing guide edge.
  const missing = reportFor(
    fixtureTwoStep({
      mutateEdges: (edges) => edges.filter((edge) => !(edge.from === 'p1_box_1_0' && edge.to === 'p2_box_0_0')),
    }),
  ).built.report
  check(
    failures,
    hasFinding(missing, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE', code: 'MISSING_FEASIBLE_SUCCESSOR' }),
    'feasible cross-scene successor absent from the guide must be rejected',
  )
  return { name: 'menu bijection, fan-out and cross-scene successor', failures }
}

// ---- Fixture 2: guard makes a guide edge unreachable ----------------------

function fixtureGuardInfeasible({ wrongEdge }) {
  const ir = irSnapshot(
    {
      1100: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F10', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F10', '=', 2]]],
          ],
          null,
        ],
        ['if', 20, [[20, ['==', 'F10', 2], [['menu', 30, 'SELMSG', [700, 800]]]]], null],
        ['return', 40],
      ],
    },
    [menuEntry('1100', 10, [100, 200]), menuEntry('1100', 30, [700, 800])],
  )
  const menuA = pageMenu({
    parentId: 'p4_box_0_0',
    scene: '1100',
    line: 10,
    choices: [
      { nodeId: 'p4_box_1_0', serial: 100 },
      { nodeId: 'p4_box_1_1', serial: 200 },
    ],
  })
  const menuD = pageMenu({
    parentId: 'p4_box_2_0',
    scene: '1100',
    line: 30,
    choices: [
      { nodeId: 'p4_box_3_0', serial: 700 },
      { nodeId: 'p4_box_3_1', serial: 800 },
    ],
  })
  const a = menuGraph(menuA)
  const d = menuGraph(menuD)
  const edges = [...a.edges, ...d.edges, { from: 'p4_box_1_1', to: 'p4_box_2_0' }]
  if (wrongEdge) edges.push({ from: 'p4_box_1_0', to: 'p4_box_2_0' })
  return {
    ir,
    menus: [menuA, menuD],
    sections: [sectionDoc('fixture/guard-infeasible', [...a.nodes, ...d.nodes], edges)],
  }
}

function caseGuardInfeasible() {
  const failures = []
  const positive = reportFor(fixtureGuardInfeasible({ wrongEdge: false })).built.report
  check(failures, positive.counts.error === 0, 'positive guarded flow must have 0 ERROR')
  const negative = reportFor(fixtureGuardInfeasible({ wrongEdge: true })).built.report
  check(
    failures,
    hasFinding(negative, { level: 'ERROR', rule: 'UNREACHABLE_EDGE', code: 'GUIDE_EDGE_INFEASIBLE' }),
    'guide edge under the opposite guard value must be rejected as unreachable',
  )
  return { name: 'guard-infeasible guide edge', failures }
}

// ---- Fixture 3: staged and equivalent ending merges -----------------------

export function fixtureEnding({ variant, split = false }) {
  // Every variant starts from the same menu and ends in one identifiable
  // closing scene (2003 for "early", 2000 otherwise).
  const arm = ({ nar, bg, variance }) => {
    const body = []
    if (variance?.earlyJump) body.push(['jump', 20, variance.earlyJump, 0])
    if (nar) body.push(['nar', nar.line, nar.line, nar.serial, nar.serial, 1, nar.hash])
    if (bg) body.push(['bg', bg.line, bg.hash])
    if (variance?.endJump) body.push(['jump', 30, variance.endJump, 0])
    if (!variance?.earlyJump && !variance?.endJump) body.push(['return', 40])
    return body
  }
  const closing = {
    nar: { line: 31, serial: 9001, hash: HASH('a') },
    bg: { line: 33, hash: HASH('b') },
  }
  const earlyA = { line: 12, serial: 8001, hash: HASH('e') }
  const earlyB = { line: 14, serial: 8002, hash: HASH('f') }
  const monoA = { line: 12, serial: 9101, hash: HASH('c') }
  const monoB = { line: 14, serial: 9102, hash: HASH('d') }
  let scenes
  if (variant === 'early') {
    scenes = {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], arm({ variance: { earlyJump: '2001' } })],
            [14, ['==', 'F1089', 1], arm({ variance: { earlyJump: '2002' } })],
          ],
          null,
        ],
      ],
      2001: [['label', 1, 'Z00'], ['nar', 12, 12, earlyA.serial, earlyA.serial, 1, earlyA.hash], ['jump', 13, '2003', 0]],
      2002: [['label', 1, 'Z00'], ['nar', 14, 14, earlyB.serial, earlyB.serial, 1, earlyB.hash], ['jump', 15, '2003', 0]],
      2003: [
        ['label', 1, 'Z00'],
        ['nar', closing.nar.line, closing.nar.line, closing.nar.serial, closing.nar.serial, 1, closing.nar.hash],
        ['bg', closing.bg.line, closing.bg.hash],
        ['return', 40],
      ],
    }
  } else {
    const arm0 = arm({
      nar: variant === 'monologue' ? monoA : closing.nar,
      bg: variant === 'bg' ? { line: 34, hash: HASH('9') } : closing.bg,
    })
    const arm1 = arm({
      nar: variant === 'monologue' ? monoB : closing.nar,
      bg: variant === 'bg' ? { line: 36, hash: HASH('8') } : closing.bg,
    })
    scenes = {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        ['if', 11, [[11, ['==', 'F1089', 0], arm0], [14, ['==', 'F1089', 1], arm1]], null],
      ],
    }
  }
  const ir = irSnapshot(scenes, [menuEntry('2000', 10, [100, 200])])
  const menu = pageMenu({
    parentId: 'p5_box_0_0',
    scene: '2000',
    line: 10,
    choices: [
      { nodeId: 'p5_box_1_0', serial: 100 },
      { nodeId: 'p5_box_1_1', serial: 200 },
    ],
  })
  const quits = split
    ? [
        { nodeId: 'p5_box_2_0', kind: 'quit' },
        { nodeId: 'p5_box_2_1', kind: 'quit' },
      ]
    : [{ nodeId: 'p5_box_2_0', kind: 'quit' }]
  const edges = [
    { from: 'p5_box_1_0', to: quits[0].nodeId },
    { from: 'p5_box_1_1', to: (split ? quits[1] : quits[0]).nodeId },
  ]
  const graph = menuGraph(menu, edges)
  const nodes = [...graph.nodes, ...quits.map((quit) => guideNode(quit.nodeId, quit.kind))]
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/ending', nodes, graph.edges)],
  }
}

export function fixtureDuplicateEnding({ distinct = false }) {
  const closing = (bgHash) => [
    ['label', 1, 'Z00'],
    ['nar', 31, 31, 9001, 9001, 1, HASH('a')],
    ['bg', 33, bgHash],
    ['return', 40],
  ]
  const ir = irSnapshot(
    {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, '2010', 0]]],
            [14, ['==', 'F1089', 1], [['jump', 15, '2010', 0]]],
          ],
          null,
        ],
      ],
      2100: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [300, 400]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, distinct ? '2020' : '2010', 0]]],
            [14, ['==', 'F1089', 1], [['jump', 15, distinct ? '2020' : '2010', 0]]],
          ],
          null,
        ],
      ],
      2010: closing(HASH('b')),
      ...(distinct ? { 2020: closing(HASH('c')) } : {}),
    },
    [menuEntry('2000', 10, [100, 200]), menuEntry('2100', 10, [300, 400])],
  )
  const menuA = pageMenu({
    parentId: 'p8_box_0_0',
    scene: '2000',
    line: 10,
    choices: [
      { nodeId: 'p8_box_1_0', serial: 100 },
      { nodeId: 'p8_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'p8_box_2_0',
    scene: '2100',
    line: 10,
    choices: [
      { nodeId: 'p8_box_3_0', serial: 300 },
      { nodeId: 'p8_box_3_1', serial: 400 },
    ],
  })
  const a = menuGraph(menuA, [
    { from: 'p8_box_1_0', to: 'p8_box_4_0' },
    { from: 'p8_box_1_1', to: 'p8_box_4_0' },
  ])
  const b = menuGraph(menuB, [
    { from: 'p8_box_3_0', to: 'p8_box_5_0' },
    { from: 'p8_box_3_1', to: 'p8_box_5_0' },
  ])
  const nodes = [
    ...a.nodes,
    ...b.nodes,
    guideNode('p8_box_4_0', 'quit'),
    guideNode('p8_box_5_0', 'quit'),
  ]
  return {
    ir,
    menus: [menuA, menuB],
    sections: [sectionDoc('fixture/duplicate-endings', nodes, [...a.edges, ...b.edges])],
  }
}

function caseEndingMerges() {
  const failures = []
  const same = reportFor(fixtureEnding({ variant: 'same' })).built.report
  check(failures, same.counts.error === 0, 'same terminal presentation must not be an ERROR')
  check(
    failures,
    hasFinding(same, { level: 'INFO', code: 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH' }),
    'same staged terminal sequence must be reported as equivalent evidence',
  )

  // Path-specific early dialogue in separate pre-scenes reconverges into a
  // shared closing scene: this must remain ONE ending.
  const early = reportFor(fixtureEnding({ variant: 'early' })).built.report
  check(failures, early.counts.error === 0, 'early-dialogue differences before a shared closing scene must not split the ending')
  check(
    failures,
    hasFinding(early, { level: 'INFO', code: 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH' }),
    'shared closing scene after early dialogue must be proven equivalent',
  )

  // Differences inside the identifiable closing scene split the ending: a
  // route-specific monologue before identical background/return ...
  const monologue = reportFor(fixtureEnding({ variant: 'monologue' })).built.report
  check(
    failures,
    hasFinding(monologue, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE', code: 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' }),
    'distinct closing-scene monologue in one quit node must be rejected',
  )
  // ... and a distinct background with identical monologue.
  const bg = reportFor(fixtureEnding({ variant: 'bg' })).built.report
  check(
    failures,
    hasFinding(bg, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE', code: 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' }),
    'distinct closing-scene background in one quit node must be rejected',
  )

  // The deliberate split gives each presentation its own quit node and must be
  // clean; remerging the same distinct presentations into one node is the
  // negative control above (monologue/bg).
  const split = reportFor(fixtureEnding({ variant: 'monologue', split: true })).built.report
  check(failures, split.counts.error === 0, 'separate named ending nodes must have zero errors')
  check(
    failures,
    !hasFinding(split, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE' }),
    'split ending nodes must not be reported as an incompatible merge',
  )
  return { name: 'staged endings, early-dialogue reconvergence and split/remerge', failures }
}

// ---- Fixture 4: conditionRef def-use -------------------------------------

function fixtureConditionRef({ refNode }) {
  const ir = irSnapshot(
    {
      3000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F40', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F40', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          30,
          [
            [30, ['==', 'F40', 1], [['nar', 31, 31, 9001, 9001, 1, HASH('1')]]],
            [34, ['==', 'F40', 2], [['nar', 35, 35, 9002, 9002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 40],
      ],
    },
    [menuEntry('3000', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'p6_box_0_0',
    scene: '3000',
    line: 10,
    choices: [
      { nodeId: 'p6_box_1_0', serial: 100 },
      { nodeId: 'p6_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const condition = guideNode('p6_box_2_0', 'condition', {
    conditionRef: { sectionId: 'fixture/condition', nodeId: refNode },
  })
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/condition', [...graph.nodes, condition], graph.edges)],
  }
}

function caseConditionRef() {
  const failures = []
  const positive = reportFor(fixtureConditionRef({ refNode: 'p6_box_1_0' })).built.report
  check(
    failures,
    hasFinding(positive, { level: 'INFO', rule: 'CONDITION_REF', code: 'REF_CHOICE_VALUE_CONSUMED' }),
    'exact conditionRef to a consumed choice value must be verified',
  )
  check(failures, positive.counts.error === 0, 'verified conditionRef must not error')
  const wrong = reportFor(fixtureConditionRef({ refNode: 'p6_box_missing' })).built.report
  check(
    failures,
    hasFinding(wrong, { level: 'EVIDENCE_GAP', rule: 'CONDITION_REF', code: 'REF_TARGET_NOT_A_CHOICE' }),
    'conditionRef to a non-menu card must be rejected',
  )
  return { name: 'conditionRef def-use', failures }
}

// ---- Fixture 5: includesSkipped same vs opposite arm ----------------------

function fixtureIncludesSkipped({ label }) {
  const ir = irSnapshot(
    {
      3100: [
        ['label', 1, 'Z00'],
        ['if', 5, [[5, ['==', 'F30', 1], [['goto', 6, label]]]], null],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['label', 12, 'SAME'], ['assign', 13, 'F40', '=', 1]]],
            [14, ['==', 'F1089', 1], [['label', 15, 'OPP'], ['assign', 16, 'F40', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          30,
          [
            [30, ['==', 'F40', 1], [['nar', 31, 31, 9001, 9001, 1, HASH('1')]]],
            [34, ['==', 'F40', 2], [['nar', 35, 35, 9002, 9002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 40],
      ],
    },
    [menuEntry('3100', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'p7_box_0_0',
    scene: '3100',
    line: 10,
    choices: [
      { nodeId: 'p7_box_1_0', serial: 100 },
      { nodeId: 'p7_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const condition = guideNode('p7_box_2_0', 'condition', {
    choiceRef: { sectionId: 'fixture/skipped', nodeId: 'p7_box_1_0' },
    includesSkipped: true,
  })
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/skipped', [...graph.nodes, condition], graph.edges)],
  }
}

function caseIncludesSkipped() {
  const failures = []
  const same = reportFor(fixtureIncludesSkipped({ label: 'SAME' })).built.report
  check(
    failures,
    hasFinding(same, { level: 'INFO', rule: 'CONDITION_REF', code: 'INCLUDES_SKIPPED_BYPASS_VERIFIED' }),
    'bypass reaching the referenced choice arm must verify includesSkipped',
  )
  check(failures, same.counts.error === 0, 'same-arm skip must not error')
  const opposite = reportFor(fixtureIncludesSkipped({ label: 'OPP' })).built.report
  check(
    failures,
    hasFinding(opposite, { level: 'ERROR', rule: 'CONDITION_REF', code: 'INCLUDES_SKIPPED_OPPOSITE_ARM' }),
    'bypass reaching only the opposite arm must be rejected',
  )
  return { name: 'includesSkipped same/opposite skipped arm', failures }
}

// ---- Fixture 6: IR diff + CLI contract ------------------------------------

function caseIrDiff() {
  const failures = []
  const base = fixtureTwoStep()
  const fixture = writeFixture(base)
  const identical = diffIrFiles(fixture.irPath, fixture.irPath)
  check(failures, identical.summary.total === 0, 'identical IR must have 0 differences')
  const changed = structuredClone(base.ir)
  changed.scenes['1000'][2][2][0][1][2] = 101
  changed.scenes['1000'].push(['bg', 90, HASH('9')])
  changed.scenes['1000'].push(['nar', 91, 91, 9100, 9100, 1, HASH('8')])
  changed.scenes['1000'].push(['returnmenu', 92])
  changed.menus[0].serials = [100, 999]
  const changedPath = path.join(fixture.root, 'changed.json')
  fs.writeFileSync(changedPath, `${JSON.stringify(changed, null, 2)}\n`)
  const diff = diffIrFiles(fixture.irPath, changedPath)
  check(failures, diff.summary.total > 0, 'changed IR must have differences')
  check(failures, diff.summary.menus.changed === 1, 'menu serial change must be detected')
  check(failures, diff.summary.guards.changed === 1, 'nested guard change must be detected')
  check(failures, diff.summary.backgrounds.added === 1, 'background change must be detected')
  check(failures, diff.summary.narratives.added === 1, 'narrative hash change must be detected')
  check(failures, diff.summary.terminals.added === 1, 'terminal change must be detected')
  return { root: fixture.root, irPath: fixture.irPath, changedPath, failures, name: 'IR diff nested guard/background/nar/terminal' }
}

function caseCliContract(diffCase) {
  const failures = []
  const positive = fixtureTwoStep()
  const fixture = writeFixture(positive)
  check(
    failures,
    runVerifierCli(['--ir', fixture.irPath], { dataRoot: fixture.dataRoot }) === 0,
    'clean fixture must exit 0',
  )
  const reportPath = path.join(fixture.root, 'report.json')
  check(
    failures,
    runVerifierCli(['--ir', fixture.irPath, '--json', reportPath], { dataRoot: fixture.dataRoot }) === 0,
    'clean fixture with --json must exit 0',
  )
  check(failures, fs.existsSync(reportPath), '--json report must be written')
  if (fs.existsSync(reportPath)) {
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
    assertReportShape(failures, report)
  }
  const errorFixture = reportFor(fixtureGuardInfeasible({ wrongEdge: true }))
  check(
    failures,
    runVerifierCli(['--ir', errorFixture.irPath], { dataRoot: errorFixture.dataRoot }) === 1,
    'fixture with an ERROR finding must exit 1',
  )
  const invalidPath = path.join(fixture.root, 'invalid.json')
  fs.writeFileSync(
    invalidPath,
    `${JSON.stringify({ schemaVersion: 1, provenance: {}, menus: [], scenes: {} }, null, 2)}\n`,
  )
  check(
    failures,
    runVerifierCli(['--ir', invalidPath], { dataRoot: fixture.dataRoot }) === 2,
    'schema-invalid provenance must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--ir', path.join(fixture.root, 'missing.json')], { dataRoot: fixture.dataRoot }) === 2,
    'missing IR must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--unknown'], { dataRoot: fixture.dataRoot }) === 2,
    'unknown CLI argument must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--section', 'fixture/nope', '--ir', fixture.irPath], { dataRoot: fixture.dataRoot }) === 2,
    'unknown section must exit 2',
  )
  check(
    failures,
    diffCase.failures.length === 0,
    'IR diff structural expectations must pass',
  )
  check(
    failures,
    runVerifierCli(['--ir', diffCase.irPath, '--ir', diffCase.irPath], { dataRoot: fixture.dataRoot }) === 0,
    'repeated --ir must resolve to the same clean snapshot',
  )
  return { name: 'CLI exit codes and report shape', failures }
}

function caseDuplicateEndings() {
  const failures = []
  const duplicate = reportFor(fixtureDuplicateEnding({ distinct: false })).built.report
  check(
    failures,
    hasFinding(duplicate, { level: 'WARN', rule: 'POTENTIAL_DUPLICATE_ENDING', code: 'POTENTIAL_DUPLICATE_ENDING' }),
    'two separate ending nodes with the same proven closing presentation must warn',
  )
  check(failures, duplicate.counts.error === 0, 'duplicate-warning fixture must not error')
  const distinct = reportFor(fixtureDuplicateEnding({ distinct: true })).built.report
  check(
    failures,
    !hasFinding(distinct, { code: 'POTENTIAL_DUPLICATE_ENDING' }),
    'distinct closing presentations must not be reported as duplicate endings',
  )
  check(failures, distinct.counts.error === 0, 'distinct split endings must not error')
  return { name: 'potential duplicate endings (positive and distinct control)', failures }
}

export function runIrVerifierSuite() {
  const diffCase = caseIrDiff()
  const cases = []
  const runCase = (name, build) => {
    try {
      cases.push(build())
    } catch (error) {
      cases.push({ name, failures: [error.stack || error.message] })
    }
  }
  runCase('menu bijection, fan-out and cross-scene successor', caseTwoStep)
  runCase('guard-infeasible guide edge', caseGuardInfeasible)
  runCase('staged endings and equivalent merges', caseEndingMerges)
  runCase('potential duplicate endings (positive and distinct control)', caseDuplicateEndings)
  runCase('conditionRef def-use', caseConditionRef)
  runCase('includesSkipped same/opposite skipped arm', caseIncludesSkipped)
  cases.push({ name: diffCase.name, failures: diffCase.failures })
  runCase('CLI exit codes and report shape', () => caseCliContract(diffCase))
  return { cases, passed: cases.every((item) => item.failures.length === 0) }
}
