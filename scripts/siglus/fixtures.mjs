// Self-contained synthetic fixture suite for the Phase 1 verifier.
//
// Every fixture is ASCII-only and contains no extracted game text. The suite is
// deterministic and does not read CLANNAD_SS_DIR.

import { parseScene } from './parse-ss.mjs'
import { buildCfg, dispatchEntry } from './build-cfg.mjs'
import { inventoryScriptMenus, prepareModel, runChecks, traverse } from './verify.mjs'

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

// Fixture 1: normal SELMSG bijection plus default and numbered cross-scene JUMP successors.
function fixtureNormalMenu() {
  const failures = []
  const sources = {
    'seen0101.ss': `#IN
idx=SELMSG(
@mes_sel(10000001, ,[opt]),
@mes_sel(10000002, ,[opt])
)
IF(idx==0){
FARCALL(seen0105)
JUMP(seen0102,04)
}
ELSEIF(idx==1){
JUMP(seen0103)
}
`,
    'seen0102.ss': `#IN
JUMP(seen0103)
#Z04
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
    'seen0105.ss': `#Z00
RETURN`,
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
          id: '1:p2:0102:4',
          parentId: 'p2',
          scene: 'seen0102.ss',
          menuLine: 4,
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
        node('local-result', 'quit'),
        node('continuation', 'option'),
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
        edge('c0', 'local-result'),
        edge('local-result', 'continuation'),
      ],
    ),
  ]
  const model = prepareModel({ pages, sections, scenes: scenesFrom(sources) })
  const result = run(model, { section: 'fixture/1' })
  check(failures, result.counts.ERROR === 0, 'normal menu: expected 0 ERRORs')
  check(failures, result.counts.EVIDENCE_GAP === 0, 'normal menu: expected 0 EVIDENCE_GAPs')
  check(failures, result.stats.endings.quitNodes === 0, 'normal menu: a local result can continue')
  check(failures, result.stats.menus.matchedOccurrences === 3, 'normal menu: expected 3 matched menus')
  check(failures, result.stats.guideToScript.matched === 2, 'normal menu: expected 2 guide-to-script matches')
  check(failures, result.stats.scriptToGuide.matched === 2, 'normal menu: expected 2 script-to-guide matches')
  const missingScenes = scenesFrom({ ...sources, 'seen0102.ss': sources['seen0102.ss'].replace('#Z04', '#Z00') })
  const missing = prepareModel({ pages, sections, scenes: missingScenes })
  const missingCfg = missingScenes.get('0101').cfg
  const missingTrace = traverse(missing, '0101', missingCfg.nodes.find((item) => item.kind === 'jump').id)
  check(
    failures,
    missingTrace.gaps.some((item) => item.reason === 'jump-target-label-missing') && !missingTrace.menus.length,
    'normal menu: a missing numbered label must not fall back to the default entry',
  )
  const alternate = {
    ...pages[0].menus[1],
    id: '1:p2:0104:4',
    scriptMenuId: '0104:4',
    scene: 'seen0104.ss',
  }
  const shared = run(prepareModel({
    pages: [{ ...pages[0], menus: [...pages[0].menus, alternate] }],
    sections,
    scenes: scenesFrom({ ...sources, 'seen0104.ss': sources['seen0102.ss'] }),
  }), { section: 'fixture/1' })
  check(failures, shared.counts.EVIDENCE_GAP === 0, 'normal menu: one corresponding script site is enough for a shared guide card')
  check(failures, shared.stats.guideToScript.matched === 2, 'normal menu: shared menu sites must not double count a guide edge')
  const reverse = inventoryScriptMenus(prepareModel({
    pages, sections, scenes: scenesFrom({ ...sources, 'seen0104.ss': sources['seen0102.ss'] }),
  }))
  check(failures, reverse.parsed === 4 && reverse.directlyMapped === 3, 'normal menu: reverse inventory must include the script menu omitted from the guide')
  check(failures, reverse.withoutWitness.length === 1 && reverse.withoutWitness[0].sceneKey === '0104', 'normal menu: reverse inventory must identify the missing menu site')
  return { name: 'normal SELMSG menu + FARCALL return and cross-scene JUMP', failures, result }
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
  check(
    failures,
    mutated.stats.witnesses.missing === 1,
    'missing branch: expected missing-branch count, not a gap',
  )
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

  const unverifiedPages = JSON.parse(JSON.stringify(pages))
  unverifiedPages[0].menus[0].choices[0].serial = '99999999'
  const unverified = run(
    prepareModel({
      pages: unverifiedPages,
      sections: [section('fixture/9', nodes, [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 't')])],
      scenes,
    }),
    { section: 'fixture/9', outcomePilot: pilot },
  )
  check(
    failures,
    hasCode(unverified, 'OUTCOME_PILOT_CHOICE_UNVERIFIED'),
    'outcome pilot: unverified guide choice expected a gap',
  )
  check(
    failures,
    !hasCode(unverified, 'OUTCOME_PILOT_TERMINAL_MISMATCH'),
    'outcome pilot: unverified guide choice must not become a terminal mismatch',
  )
  return { name: 'outcome pilot: terminal tie + rerouted choice', failures, result: rerouted }
}

// Fixture 10: serial-verified index wins over a disagreeing guide index.
function fixtureSerialIndexVerification() {
  const failures = []
  const sources = {
    'seen0801.ss': `#IN
idx=SELMSG(
@mes_sel(91000001, ,[opt]),
@mes_sel(91000002, ,[opt])
)
IF(idx==0){
JUMP(seen0802)
}
ELSEIF(idx==1){
JUMP(seen0803)
}
`,
    'seen0802.ss': `#IN
idx=SELMSG(
@mes_sel(92000001, ,[opt]),
@mes_sel(92000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
    'seen0803.ss': `#IN
idx=SELMSG(
@mes_sel(93000001, ,[opt]),
@mes_sel(93000002, ,[opt])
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
          id: '1:p1:0801:2',
          parentId: 'p1',
          scene: 'seen0801.ss',
          menuLine: 2,
          choices: [
            choice('a1', '91000002', 0),
            choice('a0', '91000001', 1),
          ],
        }),
        menu({
          id: '1:p2:0802:2',
          parentId: 'p2',
          scene: 'seen0802.ss',
          menuLine: 2,
          choices: [choice('b0', '92000001', 0), choice('b1', '92000002', 1)],
        }),
        menu({
          id: '1:p3:0803:2',
          parentId: 'p3',
          scene: 'seen0803.ss',
          menuLine: 2,
          choices: [choice('c0', '93000001', 0), choice('c1', '93000002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option'), node('p3', 'selection'), node('c0', 'option'), node('c1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('a1', 'p3'), edge('p2', 'b0'), edge('p2', 'b1'), edge('p3', 'c0'), edge('p3', 'c1')]
  const result = run(
    prepareModel({ pages, sections: [section('fixture/10', nodes, edges)], scenes: scenesFrom(sources) }),
    { section: 'fixture/10' },
  )
  check(failures, result.counts.ERROR === 0, 'serial/index mismatch: expected 0 ERRORs')
  check(failures, hasCode(result, 'MENU_CHOICE_INDEX_MISMATCH'), 'serial/index mismatch: expected index warning')
  check(failures, result.stats.scriptToGuide.matched === 2, 'serial/index mismatch: expected both branches matched')
  check(failures, result.stats.guideToScript.matched === 2, 'serial/index mismatch: expected both guide edges matched')
  return { name: 'menu index: serial-verified dispatch', failures, result }
}

// Fixture 11: a direct guide successor must stop at another live menu, but may
// pass through ordinary non-menu cards.
function fixtureDirectGuideWalk() {
  const failures = []
  const sources = {
    'seen0811.ss': `#IN
idx=SELMSG(
@mes_sel(94000001, ,[opt]),
@mes_sel(94000002, ,[opt])
)
IF(idx==0){
JUMP(seen0813)
}
ELSEIF(idx==1){
}
`,
    'seen0812.ss': `#IN
idx=SELMSG(
@mes_sel(95000001, ,[opt]),
@mes_sel(95000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
    'seen0813.ss': `#IN
idx=SELMSG(
@mes_sel(96000001, ,[opt]),
@mes_sel(96000002, ,[opt])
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
          id: '1:p1:0811:2',
          parentId: 'p1',
          scene: 'seen0811.ss',
          menuLine: 2,
          choices: [choice('a0', '94000001', 0), choice('a1', '94000002', 1)],
        }),
        menu({
          id: '1:px:0812:2',
          parentId: 'x',
          scene: 'seen0812.ss',
          menuLine: 2,
          choices: [choice('x0', '95000001', 0), choice('x1', '95000002', 1)],
        }),
        menu({
          id: '1:p2:0813:2',
          parentId: 'p2',
          scene: 'seen0813.ss',
          menuLine: 2,
          choices: [choice('b0', '96000001', 0), choice('b1', '96000002', 1)],
        }),
      ],
    },
  ]
  const directPages = JSON.parse(JSON.stringify(pages)).map((page) => ({
    ...page,
    menus: page.menus.filter((item) => item.id !== '1:px:0812:2'),
  }))
  const scenes = scenesFrom(sources)

  // a0 -> c (ordinary) -> x (live menu) -> p2 (target): blocked.
  const blockedNodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('c', 'condition'), node('x', 'selection'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option'), node('x0', 'option'), node('x1', 'option')]
  const blockedEdges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'c'), edge('c', 'x'), edge('x', 'p2'), edge('p2', 'b0'), edge('p2', 'b1'), edge('x', 'x0'), edge('x', 'x1')]
  const blocked = run(
    prepareModel({ pages, sections: [section('fixture/11', blockedNodes, blockedEdges)], scenes }),
    { section: 'fixture/11' },
  )
  check(failures, blocked.counts.ERROR === 0, 'blocked direct successor: expected 0 ERRORs')
  check(
    failures,
    hasCode(blocked, 'SUCCESSOR_BLOCKED_BY_LIVE_MENU'),
    'blocked direct successor: expected blocking gap',
  )

  // a0 -> c -> p2: ordinary card can be traversed.
  const directNodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('c', 'condition'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option')]
  const directEdges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'c'), edge('c', 'p2'), edge('p2', 'b0'), edge('p2', 'b1')]
  const direct = run(
    prepareModel({ pages: directPages, sections: [section('fixture/11', directNodes, directEdges)], scenes }),
    { section: 'fixture/11' },
  )
  check(failures, direct.counts.ERROR === 0, 'ordinary-card direct successor: expected 0 ERRORs')
  check(failures, direct.stats.scriptToGuide.matched >= 1, 'ordinary-card direct successor: expected a match')
  return { name: 'direct guide walk: blocking menu vs ordinary card', failures, result: blocked }
}

// Fixture 12: missing scene/site still counts every choice and variant.
function fixtureMissingSiteAccounting() {
  const failures = []
  const sources = {
    'seen0821.ss': `#IN
idx=SELMSG(
@mes_sel(97000001, ,[opt]),
@mes_sel(97000002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
  }
  const variants = [
    {
      id: 'matching',
      partnerId: 'v.partner',
      active: true,
      choices: [
        { serial: '97000001', index: 0, line: 3 },
        { serial: '97000002', index: 1, line: 4 },
      ],
    },
    {
      id: 'unmatched',
      partnerId: 'v.partner',
      active: false,
      choices: [
        { serial: '97000009', index: 0, line: 3 },
        { serial: '97000010', index: 1, line: 4 },
      ],
    },
  ]
  const pages = [
    {
      page: 1,
      menus: [
        menu({
          id: '1:p1:0821:99',
          parentId: 'p1',
          scene: 'seen0821.ss',
          menuLine: 99,
          choices: [choice('a0', '97000001', 0), choice('a1', '97000002', 1)],
          variants,
        }),
        menu({
          id: '1:p9:0899:2',
          parentId: 'p9',
          scene: 'seen0899.ss',
          menuLine: 2,
          choices: [choice('z0', '99000001', 0), choice('z1', '99000002', 1)],
          variants: [{ ...variants[0], id: 'missing-scene' }],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p9', 'selection'), node('z0', 'option'), node('z1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('p9', 'z0'), edge('p9', 'z1')]
  const result = run(
    prepareModel({ pages, sections: [section('fixture/12', nodes, edges)], scenes: scenesFrom(sources) }),
    { section: 'fixture/12' },
  )
  check(failures, result.counts.ERROR === 0, 'missing site/scene: expected 0 ERRORs')
  check(failures, result.stats.menus.choicesUnmatched === 4, 'missing site/scene: expected 4 unmatched choices')
  check(failures, result.stats.menus.variants === 3, 'missing site/scene: expected 3 variants counted')
  check(failures, result.stats.menus.variantsMatched === 1, 'missing site/scene: expected 1 variant matched')
  check(failures, result.stats.menus.variantsUnmatched === 2, 'missing site/scene: expected 2 variants unmatched')
  return { name: 'coverage accounting: missing scene/site choices and variants', failures, result }
}

// Fixture 13: plain SEL is a menu boundary with dynamic entries.
function fixturePlainSelMenu() {
  const failures = []
  const sources = {
    'seen0831.ss': `#IN
sel=SEL(label1, label2)
IF(sel==0){
JUMP(seen0832)
}
ELSEIF(sel==1){
}
`,
    'seen0832.ss': `#IN
idx=SELMSG(
@mes_sel(98100001, ,[opt]),
@mes_sel(98100002, ,[opt])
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
          id: '1:p1:0831:2',
          parentId: 'p1',
          scene: 'seen0831.ss',
          menuLine: 2,
          choices: [choice('a0', '98000001', 0), choice('a1', '98000002', 1)],
        }),
        menu({
          id: '1:p2:0832:2',
          parentId: 'p2',
          scene: 'seen0832.ss',
          menuLine: 2,
          choices: [choice('b0', '98100001', 0), choice('b1', '98100002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('p2', 'b0'), edge('p2', 'b1')]
  const result = run(
    prepareModel({ pages, sections: [section('fixture/13', nodes, edges)], scenes: scenesFrom(sources) }),
    { section: 'fixture/13' },
  )
  check(failures, result.counts.ERROR === 0, 'plain SEL: expected 0 ERRORs')
  check(failures, result.stats.menus.choicesDynamic === 2, 'plain SEL: expected 2 dynamic choices')
  check(failures, result.stats.scriptToGuide.matched >= 1, 'plain SEL: expected a successor match')
  return { name: 'plain SEL menu boundary', failures, result }
}

// Fixture 14: an explicit title-menu terminal stops an arm before a following
// menu, including unreachable statements after the terminal.
function fixtureTitleMenuTermination() {
  const failures = []
  const sources = {
    'seen1101.ss': `#IN
idx=SELMSG(
@mes_sel(99100001, ,[opt]),
@mes_sel(99100002, ,[opt])
)
IF(idx==0){
IF(flag==1){
@RETURNMENU_NOFADEOUT
JUMP(seen1103)
}
JUMP(seen1102)
}
ELSEIF(idx==1){
}
`,
    'seen1102.ss': `#IN
idx=SELMSG(
@mes_sel(99200001, ,[opt]),
@mes_sel(99200002, ,[opt])
)
IF(idx==0){
}
ELSEIF(idx==1){
}
`,
    'seen1103.ss': `#IN
idx=SELMSG(
@mes_sel(99300001, ,[opt]),
@mes_sel(99300002, ,[opt])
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
          id: '1:p1:1101:2',
          parentId: 'p1',
          scene: 'seen1101.ss',
          menuLine: 2,
          choices: [choice('a0', '99100001', 0), choice('a1', '99100002', 1)],
        }),
        menu({
          id: '1:p2:1102:2',
          parentId: 'p2',
          scene: 'seen1102.ss',
          menuLine: 2,
          choices: [choice('b0', '99200001', 0), choice('b1', '99200002', 1)],
        }),
        menu({
          id: '1:p3:1103:2',
          parentId: 'p3',
          scene: 'seen1103.ss',
          menuLine: 2,
          choices: [choice('c0', '99300001', 0), choice('c1', '99300002', 1)],
        }),
      ],
    },
  ]
  const nodes = [node('p1', 'selection'), node('a0', 'option'), node('a1', 'option'), node('p2', 'selection'), node('b0', 'option'), node('b1', 'option'), node('p3', 'selection'), node('c0', 'option'), node('c1', 'option')]
  const edges = [edge('p1', 'a0'), edge('p1', 'a1'), edge('a0', 'p2'), edge('p2', 'b0'), edge('p2', 'b1'), edge('p3', 'c0'), edge('p3', 'c1')]
  const model = prepareModel({ pages, sections: [section('fixture/14', nodes, edges)], scenes: scenesFrom(sources) })
  const scene = model.scenes.get('1101')
  const scriptMenu = scene.scene.menus.find((item) => item.line === 2)
  const menuNode = scene.cfg.nodes[scriptMenu.cfgId]
  const trace = traverse(model, '1101', dispatchEntry(menuNode, 0))
  check(failures, trace.titleMenus.some((item) => item.line === 8), 'title-menu: expected terminal at line 8')
  check(
    failures,
    !trace.scenes.some((item) => item.sceneKey === '1103'),
    'title-menu: expected no fallthrough to scene 1103',
  )
  check(
    failures,
    trace.menus.some((item) => item.sceneKey === '1102' && item.line === 2),
    'title-menu: expected flag-false path to reach menu 1102',
  )
  const result = run(model, { section: 'fixture/14' })
  check(failures, result.counts.ERROR === 0, 'title-menu: expected 0 ERRORs')
  return { name: 'title-menu termination before following menu', failures, result }
}

function fixtureAssignments() {
  const failures = []
  const scenes = scenesFrom({
    'seen0101.ss': `#IN
score=4
score+=1 ;; first point
score=score+1
score-=1 // penalty
score=other+1
RETURN`,
  })
  const { cfg } = scenes.get('0101')
  const result = traverse({ scenes }, '0101', cfg.entryId)
  const assignments = result.assignments.map(({ assignment }) => [assignment.var, assignment.op, assignment.value])
  const expected = [['score', 'set', 4], ['score', 'add', 1], ['score', 'add', 1], ['score', 'sub', 1], ['score', 'expr', null]]
  check(failures, JSON.stringify(assignments) === JSON.stringify(expected), 'expected literal and self-relative assignments')
  return { name: 'literal counter assignments and inline comments', failures }
}

function fixtureCallReturns() {
  const failures = []
  const scenes = scenesFrom({
    'seen0101.ss': `#IN
FARCALL(seen0102,04)
FARCALL(seen0102,04)
idx=SELMSG(@mes_sel(10100001, ,[opt]))
RETURN`,
    'seen0102.ss': `#Z00
@RETURNMENU_NOFADEOUT
#Z04
IF(outer==1){
  IF(inner==1){
    FARCALL(seen0103,00)
  }
}else{
  RETURN
}
RETURN`,
    'seen0103.ss': `#Z00
IF(flag==1){
  idx=SELMSG(@mes_sel(10300001, ,[opt]))
}else{
  @RETURNMENU_NOFADEOUT
}`,
  })
  const { cfg } = scenes.get('0101')
  const result = traverse({ scenes }, '0101', cfg.entryId)
  check(failures, result.gaps.length === 0, 'nested calls: expected complete traversal')
  check(failures, result.calls === 4, 'nested calls: visit the same child again under its second caller context')
  check(failures, result.menus.some(({ sceneKey }) => sceneKey === '0101'), 'nested calls: returning branches reach the caller menu')
  check(failures, result.menus.some(({ sceneKey }) => sceneKey === '0103'), 'nested calls: retain a menu within a call')
  check(failures, result.titleMenus.every(({ sceneKey }) => sceneKey === '0103'), 'nested calls: skip uncalled numbered entries')

  const onlyTerminal = new Map(scenes)
  onlyTerminal.set('0102', scenesFrom({ 'seen0102.ss': '#Z04\nFARCALL(seen0103)\nRETURN' }).get('0102'))
  const stopped = traverse({ scenes: onlyTerminal }, '0101', cfg.entryId)
  check(failures, stopped.calls === 2, 'nested calls: a child menu or title return cannot continue the caller')
  check(failures, stopped.menus.length === 1 && stopped.menus[0].sceneKey === '0103', 'nested calls: omit the unreachable caller menu')
  check(failures, stopped.titleMenus.length === 1, 'nested calls: retain the true title termination')
  return { name: 'nested returns, conditional braces and child menu boundaries', failures }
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
    fixtureSerialIndexVerification(),
    fixtureDirectGuideWalk(),
    fixtureMissingSiteAccounting(),
    fixturePlainSelMenu(),
    fixtureTitleMenuTermination(),
    fixtureAssignments(),
    fixtureCallReturns(),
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
