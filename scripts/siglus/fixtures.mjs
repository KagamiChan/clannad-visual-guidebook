// Self-contained synthetic fixture suite for the Phase 1 verifier.
//
// Every fixture is ASCII-only and contains no extracted game text. The suite is
// deterministic and does not read CLANNAD_SS_DIR.

import { parseScene } from './parse-ss.mjs'
import { buildCfg } from './build-cfg.mjs'
import { prepareModel, runChecks } from './verify.mjs'

function scenesFrom(sources) {
  const scenes = new Map()
  for (const [name, source] of Object.entries(sources)) {
    const scene = parseScene(source, name)
    scenes.set(scene.sceneKey, { scene, cfg: buildCfg(scene) })
  }
  return scenes
}

function node(id, kind, extra = {}) {
  return { id, kind, jumps: [], ...extra }
}

function edge(from, to) {
  return { id: `${from}-${to}`, from, to, source: 'direct' }
}

function section(sectionId, nodes, edges, sourcePages = [1]) {
  return { sectionId, route: 'fixture', sourcePages, nodes, edges }
}

function menu({ id, page = 1, parentId, scene, menuLine, choices, role = 'live-choice', variants = null }) {
  return {
    id,
    scriptMenuId: `${String(scene).replace(/^seen/i, '').replace(/\.ss$/i, '')}:${menuLine}`,
    page,
    parentId,
    scene,
    menuLine,
    role,
    variants,
    choices: choices.map((choice, index) => ({
      nodeId: choice.nodeId ?? null,
      serial: choice.serial,
      index: choice.index ?? index,
      extra: choice.extra ?? false,
      outcome: null,
    })),
  }
}

function choice(nodeId, serial, index, extra = false) {
  return { nodeId, serial, index, extra }
}

function run(model, options = {}) {
  return runChecks(model, options)
}

function hasCode(result, code) {
  return result.findings.some((finding) => finding.code === code)
}

function check(failures, condition, message) {
  if (!condition) failures.push(message)
}

// Fixture 1: normal SELMSG bijection plus a literal cross-scene JUMP successor.
function fixtureNormalMenu() {
  const failures = []
  const sources = {
    'seen0101.ss': `#IN
idx=SELMSG(
@mes_sel(10000001, ,[opt]),
@mes_sel(10000002, ,[opt])
)
IF(idx==0){
JUMP(seen0102)
}
ELSEIF(idx==1){
JUMP(seen0103)
}
`,
    'seen0102.ss': `#IN
idx=SELMSG(
@mes_sel(20000001, ,[opt]),
@mes_sel(20000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
    'seen0103.ss': `#IN
idx=SELMSG(
@mes_sel(30000001, ,[opt]),
@mes_sel(30000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0101:2',
          parentId: 'p1',
          scene: 'seen0101.ss',
          menuLine: 2,
          choices: [choice('a0', '10000001', 0), choice('a1', '10000002', 1)],
        }),
        menu({
          id: '1:p2:0102:2',
          parentId: 'p2',
          scene: 'seen0102.ss',
          menuLine: 2,
          choices: [choice('b0', '20000001', 0), choice('b1', '20000002', 1)],
        }),
        menu({
          id: '1:p3:0103:2',
          parentId: 'p3',
          scene: 'seen0103.ss',
          menuLine: 2,
          choices: [choice('c0', '30000001', 0), choice('c1', '30000002', 1)],
        }),
      ],
    },
  ]
  const sections = [
    section(
      'fixture/1',
      [
        node('p1', 'selection'),
        node('a0', 'option'),
        node('a1', 'option'),
        node('p2', 'selection'),
        node('b0', 'option'),
        node('b1', 'option'),
        node('p3', 'selection'),
        node('c0', 'option'),
        node('c1', 'option'),
      ],
      [
        edge('p1', 'a0'),
        edge('p1', 'a1'),
        edge('a0', 'p2'),
        edge('a1', 'p3'),
        edge('p2', 'b0'),
        edge('p2', 'b1'),
        edge('p3', 'c0'),
        edge('p3', 'c1'),
      ],
    ),
  ]
  const model = prepareModel({ pages, sections, scenes: scenesFrom(sources) })
  const result = run(model, { section: 'fixture/1' })
  check(failures, result.counts.ERROR === 0, 'normal menu: expected 0 ERRORs')
  check(failures, result.counts.EVIDENCE_GAP === 0, 'normal menu: expected 0 EVIDENCE_GAPs')
  check(failures, result.stats.menus.matchedOccurrences === 3, 'normal menu: expected 3 matched menus')
  check(failures, result.stats.guideToScript.matched === 2, 'normal menu: expected 2 guide-to-script matches')
  check(failures, result.stats.scriptToGuide.matched === 2, 'normal menu: expected 2 script-to-guide matches')
  return { name: 'normal SELMSG menu + cross-scene JUMP', failures, result }
}

// Fixture 2: dynamic SELBTN / retry menu, plus a mutated sibling chain.
function fixtureDynamicMenu() {
  const failures = []
  const sources = {
    'seen0201.ss': `#IN
#START
idx=SELBTN(label1, label2)
IF(idx==0){
GOTO #START
}
ELSEIF(idx==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0201:3',
          parentId: 'p1',
          scene: 'seen0201.ss',
          menuLine: 3,
          choices: [choice('a0', '40000001', 0), choice('a1', '40000002', 1)],
        }),
      ],
    },
  ]
  const baseNodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option')]
  const baseEdges = [edge('p1', 'a0'), edge('p1', 'a1')]
  const scenes = scenesFrom(sources)

  const clean = run(
    prepareModel({ pages, sections: [section('fixture/2', baseNodes, baseEdges)], scenes }),
    { section: 'fixture/2' },
  )
  check(failures, clean.counts.ERROR === 0, 'dynamic menu: clean fan-out expected 0 ERRORs')
  check(failures, clean.counts.EVIDENCE_GAP === 0, 'dynamic menu: clean fan-out expected 0 EVIDENCE_GAPs')
  check(failures, clean.stats.menus.choicesDynamic === 2, 'dynamic menu: expected 2 dynamic choices')

  const mutated = run(
    prepareModel({
      pages,
      sections: [section('fixture/2', baseNodes, [...baseEdges, edge('a0', 'a1')])],
      scenes,
    }),
    { section: 'fixture/2' },
  )
  check(failures, mutated.counts.ERROR > 0, 'dynamic menu: mutated sibling chain expected ERROR')
  check(
    failures,
    hasCode(mutated, 'MENU_SIBLING_SERIAL_CHAIN'),
    'dynamic menu: expected MENU_SIBLING_SERIAL_CHAIN',
  )
  return { name: 'dynamic SELBTN retry menu + sibling mutation', failures, result: mutated }
}

// Fixture 3: missing branch edge caught through an explicit condition witness.
function fixtureMissingBranch() {
  const failures = []
  const sources = {
    'seen0501.ss': `#IN
IF(flag==1){
JUMP(seen0502)
}
JUMP(seen0503)
`,
    'seen0502.ss': `#IN
RETURN
`,
    'seen0503.ss': `#IN
RETURN
`,
  }
  const witness = {
    sectionId: 'fixture/3',
    nodeId: 'c1',
    scene: 'seen0501.ss',
    line: 2,
    branches: [
      { arm: 'then', targetScene: 'seen0502.ss', guideTarget: 't' },
      { arm: 'else', targetScene: 'seen0503.ss', guideTarget: 'f' },
    ],
  }
  const nodes = [node('c1', 'condition'), node('t', 'selection'), node('f', 'selection')]
  const scenes = scenesFrom(sources)

  const complete = run(
    prepareModel({
      pages: [],
      sections: [section('fixture/3', nodes, [edge('c1', 't'), edge('c1', 'f')])],
      scenes,
      conditionWitnesses: [witness],
    }),
    { section: 'fixture/3' },
  )
  check(failures, complete.counts.ERROR === 0, 'missing branch: complete graph expected 0 ERRORs')
  check(failures, complete.stats.witnesses.matched === 2, 'missing branch: expected 2 matched branches')

  const mutated = run(
    prepareModel({
      pages: [],
      sections: [section('fixture/3', nodes, [edge('c1', 'f')])],
      scenes,
      conditionWitnesses: [witness],
    }),
    { section: 'fixture/3' },
  )
  check(failures, mutated.counts.ERROR === 1, 'missing branch: deleted edge expected exactly 1 ERROR')
  check(failures, hasCode(mutated, 'MISSING_GUIDE_EDGE'), 'missing branch: expected MISSING_GUIDE_EDGE')
  return { name: 'missing p67-style branch edge', failures, result: mutated }
}

// Fixture 4: soundness — gaps must never become false ERRORs.
function evidenceGapCase(kind) {
  const failures = []
  const targetScene = `#IN
idx=SELMSG(
@mes_sel(70000001, ,[opt]),
@mes_sel(70000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`
  let mainScene
  if (kind === 'intervening-menu') {
    mainScene = `#IN
idx=SELMSG(
@mes_sel(60000001, ,[opt]),
@mes_sel(60000002, ,[opt])
)
IF(idx==0){
SELBTN(label1,label2)
JUMP(seen0302)
}
ELSEIF(idx==1){
}
`
  } else if (kind === 'unresolved-farcall') {
    mainScene = `#IN
idx=SELMSG(
@mes_sel(61000001, ,[opt]),
@mes_sel(61000002, ,[opt])
)
IF(idx==0){
FARCALL(seen9999)
}
ELSEIF(idx==1){
}
`
  } else {
    mainScene = `#IN
idx=SELMSG(
@mes_sel(62000001, ,[opt]),
@mes_sel(62000002, ,[opt])
)
IF(idx==0){
JUMP(seen0302)
}
ELSEIF(idx==1){
}
`
  }
  const mainSceneName = kind === 'intervening-menu' ? 'seen0301.ss' : kind === 'unresolved-farcall' ? 'seen0303.ss' : 'seen0304.ss'
  const scenes = scenesFrom({ [mainSceneName]: mainScene, 'seen0302.ss': targetScene })
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: `1:p1:${mainSceneName.replace(/\D/g, '')}:2`,
          parentId: 'p1',
          scene: mainSceneName,
          menuLine: 2,
          choices: [choice('a0', kind === 'unresolved-farcall' ? '61000001' : kind === 'intervening-menu' ? '60000001' : '62000001', 0), choice('a1', kind === 'unresolved-farcall' ? '61000002' : kind === 'intervening-menu' ? '60000002' : '62000002', 1)],
        }),
        menu({
          id: '1:p2:0302:2',
          parentId: 'p2',
          scene: 'seen0302.ss',
          menuLine: 2,
          choices: [choice('b0', '70000001', 0), choice('b1', '70000002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('p2', 'b0'), edge('p2', 'b1')]
  const options = { section: 'fixture/4' }
  if (kind === 'budget') options.maxSteps = 1
  const result = run(
    prepareModel({ pages, sections: [section('fixture/4', nodes, edges)], scenes }),
    options,
  )
  check(failures, result.counts.ERROR === 0, `${kind}: expected 0 ERRORs`)
  check(failures, result.counts.EVIDENCE_GAP > 0, `${kind}: expected at least one EVIDENCE_GAP`)
  return { name: `evidence gap: ${kind}`, failures, result }
}

// Fixture 5: ending merge compatibility, contradiction and duplicate split.
function endingMergeCase(kind) {
  const failures = []
  const nodes = [
    node('a', 'option'),
    node('b', 'option'),
    node('q', 'quit'),
    node('q1', 'quit'),
    node('q2', 'quit'),
    node('a1', 'option'),
    node('a2', 'option'),
  ]
  let edges = [edge('a', 'q'), edge('b', 'q')]
  let outcomeWitnesses = {}
  let expectedError = false
  let expectedWarn = false
  let expectedGap = false

  const same = { terminalScene: 'seen0901', terminalLabel: 'Z00', effects: { F: 1 } }
  if (kind === 'compatible') {
    outcomeWitnesses = { a: same, b: { ...same, effects: { F: 1 } } }
  } else if (kind === 'incompatible') {
    outcomeWitnesses = {
      a: same,
      b: { terminalScene: 'seen0902', terminalLabel: 'Z00', effects: { F: 1 } },
    }
    expectedError = true
  } else if (kind === 'contradictory') {
    outcomeWitnesses = {
      a: same,
      b: { ...same, effects: { F: 0 } },
    }
    expectedError = true
  } else if (kind === 'untraced') {
    outcomeWitnesses = { a: same }
    expectedGap = true
  } else if (kind === 'duplicate') {
    edges = [edge('a1', 'q1'), edge('a2', 'q2')]
    outcomeWitnesses = { q1: same, q2: { ...same, effects: { F: 1 } } }
    expectedWarn = true
  } else if (kind === 'unwitnessed-split') {
    edges = [edge('a1', 'q1'), edge('a2', 'q2')]
    expectedGap = true
  }

  const result = run(
    prepareModel({
      pages: [],
      sections: [section(`fixture/5-${kind}`, nodes, edges)],
      scenes: new Map(),
      outcomeWitnesses,
    }),
    { section: `fixture/5-${kind}` },
  )
  if (expectedError) {
    check(failures, result.counts.ERROR > 0, `${kind}: expected ERROR`)
    check(
      failures,
      hasCode(result, 'INCOMPATIBLE_ENDING_MERGE'),
      `${kind}: expected INCOMPATIBLE_ENDING_MERGE`,
    )
  } else {
    check(failures, result.counts.ERROR === 0, `${kind}: expected 0 ERRORs`)
  }
  if (expectedWarn) {
    check(failures, hasCode(result, 'POTENTIAL_DUPLICATE_ENDING'), `${kind}: expected duplicate warning`)
  }
  if (expectedGap) {
    check(failures, result.counts.EVIDENCE_GAP > 0, `${kind}: expected EVIDENCE_GAP`)
  }
  return { name: `ending merge: ${kind}`, failures, result }
}

// Fixture 6: return-vs-menu is not a deterministic successor.
function fixtureNonDeterministicSuccessor() {
  const failures = []
  const sources = {
    'seen0601.ss': `#IN
idx=SELMSG(
@mes_sel(80000001, ,[opt]),
@mes_sel(80000002, ,[opt])
)
IF(idx==0){
IF(flag==1){
JUMP(seen0602)
}
RETURN
}
ELSEIF(idx==1){
RETURN
}
`,
    'seen0602.ss': `#IN
idx=SELMSG(
@mes_sel(81000001, ,[opt]),
@mes_sel(81000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0601:2',
          parentId: 'p1',
          scene: 'seen0601.ss',
          menuLine: 2,
          choices: [choice('a0', '80000001', 0), choice('a1', '80000002', 1)],
        }),
        menu({
          id: '1:p2:0602:2',
          parentId: 'p2',
          scene: 'seen0602.ss',
          menuLine: 2,
          choices: [choice('b0', '81000001', 0), choice('b1', '81000002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('p2', 'b0'), edge('p2', 'b1')]
  const result = run(
    prepareModel({ pages, sections: [section('fixture/6', nodes, edges)], scenes: scenesFrom(sources) }),
    { section: 'fixture/6' },
  )
  check(failures, result.counts.ERROR === 0, 'return-vs-menu: expected 0 ERRORs')
  check(failures, hasCode(result, 'SUCCESSOR_NOT_DETERMINISTIC'), 'return-vs-menu: expected non-deterministic gap')
  return { name: 'successor proof: return vs menu', failures, result }
}

// Fixture 7: retry-vs-new-successor is ambiguous, not a missing edge.
function fixtureRetryVsSuccessor() {
  const failures = []
  const sources = {
    'seen0601.ss': `#IN
#START
idx=SELBTN(label1, label2)
IF(idx==0){
IF(flag==1){
GOTO #START
}
JUMP(seen0603)
}
ELSEIF(idx==1){
}
`,
    'seen0603.ss': `#IN
idx=SELMSG(
@mes_sel(83000001, ,[opt]),
@mes_sel(83000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0601:3',
          parentId: 'p1',
          scene: 'seen0601.ss',
          menuLine: 3,
          choices: [choice('a0', '82000001', 0), choice('a1', '82000002', 1)],
        }),
        menu({
          id: '1:p2:0603:2',
          parentId: 'p2',
          scene: 'seen0603.ss',
          menuLine: 2,
          choices: [choice('b0', '83000001', 0), choice('b1', '83000002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('p2', 'b0'), edge('p2', 'b1')]
  const result = run(
    prepareModel({ pages, sections: [section('fixture/7', nodes, edges)], scenes: scenesFrom(sources) }),
    { section: 'fixture/7' },
  )
  check(failures, result.counts.ERROR === 0, 'retry-vs-successor: expected 0 ERRORs')
  check(failures, hasCode(result, 'AMBIGUOUS_SUCCESSOR_MENUS'), 'retry-vs-successor: expected ambiguity gap')
  return { name: 'successor proof: retry vs new menu', failures, result }
}

// Fixture 8: a script site with multiple guide occurrences only needs one
// reachable occurrence in the current section.
function fixtureCrossOccurrence() {
  const failures = []
  const sources = {
    'seen0601.ss': `#IN
idx=SELMSG(
@mes_sel(84000001, ,[opt]),
@mes_sel(84000002, ,[opt])
)
IF(idx==0){
JUMP(seen0602)
}
ELSEIF(idx==1){
}
`,
    'seen0602.ss': `#IN
idx=SELMSG(
@mes_sel(85000001, ,[opt]),
@mes_sel(85000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0601:2',
          parentId: 'p1',
          scene: 'seen0601.ss',
          menuLine: 2,
          choices: [choice('a0', '84000001', 0), choice('a1', '84000002', 1)],
        }),
        menu({
          id: '1:p2a:0602:2',
          parentId: 'p2a',
          scene: 'seen0602.ss',
          menuLine: 2,
          choices: [choice('b0', '85000001', 0), choice('b1', '85000002', 1)],
        }),
      ],
    },
    {
      page: 2,
      menus: [
        menu({
          id: '2:p2b:0602:2',
          parentId: 'p2b',
          scene: 'seen0602.ss',
          menuLine: 2,
          choices: [choice('c0', '85000001', 0), choice('c1', '85000002', 1)],
        }),
      ],
    },
  ]
  const sections = [
    section('fixture/8', [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2a', 'selection'), node('b0', 'option'), node('b1', 'option')], [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2a'), edge('p2a', 'b0'), edge('p2a', 'b1')], [1]),
    section('fixture/8b', [node('p2b', 'selection'), node('c0', 'option'), node('c1', 'option')], [edge('p2b', 'c0'), edge('p2b', 'c1')], [2]),
  ]
  const result = run(
    prepareModel({ pages, sections, scenes: scenesFrom(sources) }),
    { section: 'fixture/8' },
  )
  check(failures, result.counts.ERROR === 0, 'cross-occurrence: expected 0 ERRORs (one reachable occurrence)')
  check(failures, result.stats.scriptToGuide.matched >= 1, 'cross-occurrence: expected a matched successor')
  return { name: 'successor proof: cross-occurrence site', failures, result }
}

// Fixture 9: outcome pilot ties a script write/read to a guide terminal, and a
// rerouted guide choice is detected.
function fixtureOutcomePilotReroute() {
  const failures = []
  const sources = {
    'seen0701.ss': `#IN
idx=SELMSG(
@mes_sel(90000001, ,[opt]),
@mes_sel(90000002, ,[opt])
)
IF(idx==0){
flag=1
}
ELSEIF(idx==1){
}
IF(flag==1){
}
`,
  }
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0701:2',
          parentId: 'p1',
          scene: 'seen0701.ss',
          menuLine: 2,
          choices: [choice('a0', '90000001', 0), choice('a1', '90000002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('t', 'selection')]
  const pilot = {
    id: 'fixture-pilot',
    sectionId: 'fixture/9',
    scene: 'seen0701.ss',
    writeLines: [7],
    branches: [
      {
        id: 'branch-a',
        menuId: '1:p1:0701:2',
        choiceIndex: 0,
        writeLine: 7,
        readLine: 11,
        terminalNode: 't',
      },
    ],
  }
  const scenes = scenesFrom(sources)

  const complete = run(
    prepareModel({ pages, sections: [section('fixture/9', nodes, [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 't')])], scenes }),
    { section: 'fixture/9', outcomePilot: pilot },
  )
  check(failures, complete.counts.ERROR === 0, 'outcome pilot: complete graph expected 0 ERRORs')
  check(failures, complete.stats.outcomePilot.matched === 1, 'outcome pilot: expected 1 verified branch')

  const rerouted = run(
    prepareModel({ pages, sections: [section('fixture/9', nodes, [edge('p1', 'a0'), edge('p1', 'a1')])], scenes }),
    { section: 'fixture/9', outcomePilot: pilot },
  )
  check(failures, rerouted.counts.ERROR === 1, 'outcome pilot: rerouted choice expected 1 ERROR')
  check(
    failures,
    hasCode(rerouted, 'OUTCOME_PILOT_TERMINAL_MISMATCH'),
    'outcome pilot: expected OUTCOME_PILOT_TERMINAL_MISMATCH',
  )
  return { name: 'outcome pilot: terminal tie + rerouted choice', failures, result: rerouted }
}

export function runFixtureSuite() {
  const cases = [
    fixtureNormalMenu(),
    fixtureDynamicMenu(),
    fixtureMissingBranch(),
    evidenceGapCase('intervening-menu'),
    evidenceGapCase('unresolved-farcall'),
    evidenceGapCase('budget'),
    fixtureNonDeterministicSuccessor(),
    fixtureRetryVsSuccessor(),
    fixtureCrossOccurrence(),
    fixtureOutcomePilotReroute(),
    endingMergeCase('compatible'),
    endingMergeCase('incompatible'),
    endingMergeCase('contradictory'),
    endingMergeCase('untraced'),
    endingMergeCase('duplicate'),
    endingMergeCase('unwitnessed-split'),
  ]
  const failures = cases.flatMap((item) => item.failures.map((message) => `${item.name}: ${message}`))
  return { cases, failures, passed: failures.length === 0 }
}
