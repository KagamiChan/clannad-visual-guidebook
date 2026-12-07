import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const auditDir = process.argv[2]
assert.ok(process.env.CLANNAD_SS_DIR && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const sources = new Map()
const scenes = new Map()
for (const key of ['0422', '6514', '6800', '6801', '6802', '6803', '7000', '7100', '7200']) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, name), 'utf8')
  sources.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const sourceLine = (key, line) => sources.get(key)[line - 1].trim()
function node(key, line, kind) {
  const match = scenes.get(key).cfg.nodeAtLine.get(line)?.find((item) => item.kind === kind)
  assert.ok(match, `seen${key}.ss:${line} ${kind}`)
  return match
}

function takeArm(key, line, flags) {
  const gate = node(key, line, 'if')
  const selected = gate.arms.find((arm) => {
    const guard = sourceLine(key, arm.line).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]
    const expression = guard.replace(/＠[^()&|<>=]+/g, (flag) => {
      assert.ok(Object.hasOwn(flags, flag), flag)
      return String(flags[flag])
    })
    assert.match(expression, /^[0-9()&|<>= ]+$/)
    return Function(`return (${expression})`)()
  })
  return selected?.entry ?? gate.elseEntry ?? gate.after
}

function reaches(key, entry, expected, boundaries = [expected]) {
  const trace = traverse({ scenes }, key, entry, { stopLines: new Set(boundaries) })
  assert.deepEqual(trace.gaps, [])
  assert.equal(trace.budgetExceeded, false)
  assert.deepEqual(trace.menus, [])
  assert.deepEqual(trace.terminals, [])
  assert.deepEqual(trace.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, expected]])
}
const target = (key, line, kind) => {
  const transfer = node(key, line, kind)
  return [transfer.scene, transfer.label]
}
const section = JSON.parse(fs.readFileSync('data/sections/after-story/62.json', 'utf8'))
function chartNext(id, ...expected) {
  assert.deepEqual(section.edges.filter(({ from }) => from === id).map(({ to }) => to).sort(), expected.sort(), id)
}

// P64. Replay the gate on either Sanae path and trace both FARCALL continuations.
const cd = '＠芳野のＣＤを買った'
const clearedUshio = '＠子育て編クリアした'
assert.equal(sourceLine('0422', 1473), `${cd}=1`)
assert.equal(sourceLine('6514', 729), `＠${cd}=${cd}`)
assert.equal(sourceLine('6800', 12), `${cd}=＠${cd}`)
assert.equal(sourceLine('6802', 8122), `${clearedUshio}=1`)
for (const [gate, call] of [[10748, 10761], [10783, 10788]]) {
  for (const bought of [0, 1]) {
    for (const cleared of [0, 1]) {
      const entry = takeArm('6800', gate, { [cd]: bought, [clearedUshio]: cleared })
      reaches('6800', entry, bought || cleared ? call : 11028, [call, 11028])
    }
  }
  assert.deepEqual(target('6800', call, 'farcall'), ['7100', 'Z02'])
  reaches('6800', node('6800', call, 'farcall').succ[0], 11028)
}
chartNext('p64_box_13_0', 'p64_box_14_0', 'p64_yoshino_radio', 'p64_box_14_1')
chartNext('p64_box_14_0', 'p64_box_15_0')
chartNext('p64_yoshino_radio', 'p65_box_0_0')
chartNext('p64_box_14_1', 'p65_box_0_0')
reaches('7100', scenes.get('7100').cfg.labels.get('Z02'), 1623)
for (const [bought, outcome] of [[0, 1634], [1, 1658]]) {
  reaches('7100', takeArm('7100', 1623, { [cd]: bought }), outcome, [1634, 1658])
}
for (const [menu, index, outcome, card, next] of [
  [1658, 0, 1706, 'p64_box_16_0', 'p64_box_17_0'],
  [1658, 1, 1682, 'p64_box_16_1', 'p65_box_0_0'],
  [1706, 0, 1722, 'p64_box_18_1', 'p65_box_0_0'],
  [1706, 1, 2387, 'p64_box_18_0', 'p64_box_19_0'],
  [2387, 0, 2410, 'p64_box_20_1', 'p65_box_0_0'],
  [2387, 1, 2729, 'p64_box_20_0', 'p64_box_21_0'],
  [2729, 0, 4473, 'p64_box_22_0', 'p65_box_0_0'],
  [2729, 1, 4473, 'p64_box_22_1', 'p65_box_0_0'],
]) {
  reaches('7100', dispatchEntry(node('7100', menu, 'menu'), index), outcome)
  chartNext(card, next)
}
for (const line of [1634, 1682, 1722, 2410, 4478]) node('7100', line, 'return')
reaches('7100', node('7100', 4473, 'effect').id, 4478)
node('6800', 11028, 'menu')

// P65–66. The completed CD scene enables Yoshino's award scene.
const makingCd = '＠芳野ＣＤを作り始めた'
assert.equal(sourceLine('7100', 4473), `${makingCd}=1`)
reaches('6800', takeArm('6800', 12951, { [makingCd]: 1 }), 12953)
assert.equal(takeArm('6800', 12951, { [makingCd]: 0 }), node('6800', 12951, 'if').after)
assert.deepEqual(target('6800', 12953, 'farcall'), ['7100', 'Z03'])
reaches('7100', scenes.get('7100').cfg.labels.get('Z03'), 4932)
chartNext('p65_box_10_0', 'p65_box_11_0', 'p65_box_11_1')
chartNext('p65_box_11_0', 'p65_box_12_0')
chartNext('p65_box_11_1', 'p65_box_13_0')

const skippedFather = '＠同棲編・親父に会わなかった'
const leftFather = '＠同棲編・親父に会ったけど途中で帰った'
for (const [line, flag] of [[11170, skippedFather], [11862, leftFather]]) {
  assert.equal(sourceLine('6800', line), `${flag}=1`)
}
for (const [skipped, left] of [[0, 0], [1, 0], [0, 1]]) {
  const entry = takeArm('6800', 14591, { [skippedFather]: skipped, [leftFather]: left })
  if (skipped || left) reaches('6800', entry, 14725)
  else assert.equal(entry, node('6800', 14591, 'if').after)
}
node('6800', 14725, 'title-menu')
chartNext('p66_box_1_0', 'p66_box_2_0')
chartNext('p66_box_1_2', 'p66_box_2_0')

// P64/P67. Check the orb-count boundaries and both credits continuations.
const lights = '＠光'
const akioGate = node('6800', 10667, 'if')
assert.equal(takeArm('6800', 10667, { [lights]: 10 }), akioGate.arms[0].entry)
reaches('6800', takeArm('6800', 10667, { [lights]: 11 }), 10728)
assert.deepEqual(target('6800', 10728, 'jump'), ['7200', null])
for (const [orbs, destination, scene] of [[12, 5235, '6802'], [13, 5057, '6803']]) {
  reaches('6801', takeArm('6801', 5055, { [lights]: orbs }), destination, [5057, 5235])
  assert.equal(node('6801', destination, 'jump').scene, scene)
}
const savedNagisa = '＠渚は助けた'
reaches('6803', takeArm('6803', 46, { [savedNagisa]: 1 }), 48)
reaches('6803', takeArm('6803', 46, { [savedNagisa]: 0 }), 433)
reaches('6803', dispatchEntry(node('6803', 48, 'menu'), 0), 433)
reaches('6803', dispatchEntry(node('6803', 48, 'menu'), 1), 62)
assert.equal(node('6803', 62, 'jump').scene, '6802')
assert.equal(sourceLine('6803', 433), `${savedNagisa}=1`)
reaches('6803', node('6803', 433, 'effect').id, 647)
assert.deepEqual(target('6803', 647, 'farcall'), ['9999', 'Z01'])
assert.equal(sourceLine('6803', 650), 'steam.set_achievement(ACH_TRUE_END)')

// Skipping the April 29 wish and waiting in the park both skip the
// recovery, the wedding and Fuko's visit. The visit still plays when
// Kouko's light has already been collected.
const wishForFuko = '＠風子のために光を使った'
const skippedWedding = '＠子育て編・公子イベントを見なかった'
const park = node('6802', 4468, 'menu')
reaches('6802', takeArm('6802', 4372, { [wishForFuko]: 0 }), 4374, [4374, 4468])
reaches('6802', takeArm('6802', 4372, { [wishForFuko]: 1 }), 4468, [4374, 4468])
reaches('6802', dispatchEntry(park, 0), 5622, [4523, 5622])
reaches('6802', dispatchEntry(park, 1), 4523, [4523, 5622])
for (const write of [4374, 4523]) {
  assert.equal(sourceLine('6802', write), `${skippedWedding}=1`)
  reaches('6802', node('6802', write, 'effect').id, 5633, [5622, 5633])
}
reaches('6802', takeArm('6802', 5696, { [skippedWedding]: 1 }), 6720, [5755, 6673, 6720])
reaches('6802', takeArm('6802', 5696, { [skippedWedding]: 0 }), 5755, [5755, 6673, 6720])
for (const clearedKouko of [0, 1]) {
  reaches('6802', takeArm('6802', 5755, { '＠公子シナリオをクリアした': clearedKouko }), 6673, [6673, 6720])
}
const fukoVisit = '＠子育て編で風子来訪'
assert.equal(sourceLine('6802', 6673), `${fukoVisit}=1`)
reaches('6803', takeArm('6803', 656, { [fukoVisit]: 0 }), 663, [663, 1275])
reaches('6803', takeArm('6803', 656, { [fukoVisit]: 1 }), 1275, [663, 1275])
assert.equal(sourceLine('6803', 1275), '＠トゥルーエンドを見た=1')
reaches('6803', node('6803', 1275, 'effect').id, 1282)
for (const at of [663, 1282]) node('6803', at, 'title-menu')
chartNext('p67_box_4_0', 'p67_nagisa_survives')
chartNext('p67_box_6_0', 'p67_nagisa_survives')
chartNext('p67_nagisa_survives', 'p67_box_7_0')
chartNext('p67_box_13_1', 'p67_box_18_0')
chartNext('p67_box_15_1', 'p67_box_18_0')
chartNext('p67_box_17_0', 'p67_fuko_visits_ushio')
chartNext('p67_fuko_visits_ushio', 'p67_box_18_0')
for (const [conditionId, sourceId] of [
  ['p67_box_3_0', 'p67_nagisa_survives'],
  ['p67_box_8_0', 'p67_fuko_visits_ushio'],
]) {
  assert.deepEqual(section.nodes.find(({ id }) => id === conditionId).conditionRef, {
    sectionId: 'after-story/62', nodeId: sourceId,
  })
}
chartNext('p67_box_7_0', 'p67_box_8_0')
chartNext('p67_box_8_0', 'p67_fuko_visit_yes', 'p67_fuko_visit_no')
chartNext('p67_fuko_visit_yes', 'p67_fuko_epilogue')
chartNext('p67_fuko_epilogue', 'p67_box_9_0')
chartNext('p67_fuko_visit_no', 'p67_box_9_0')

for (const [key, gate] of [['7000', 2088], ['7100', 4932], ['7200', 2369], ['6802', 4028], ['6802', 5622], ['6802', 5755]]) {
  const [, flag] = sourceLine(key, gate).match(/^IF\((＠.+)==0\)\{/)
  assert.equal(sourceLine(key, gate + 1), `${flag}=1`)
  assert.equal(sourceLine(key, gate + 2), '＠光=＠光+1')
  reaches(key, takeArm(key, gate, { [flag]: 0 }), gate + 2)
  assert.equal(takeArm(key, gate, { [flag]: 1 }), node(key, gate, 'if').after)
}

// Cross-check the consequential predicates in the English RealLive edition.
for (const [key, checks] of [
  ['0422', [[4050, 'intF[613] = 1']]],
  ['6800', [
    [34059, '(intG[0] < 11)'], [34334, '(intF[613] == 1) || (intG[35] == 1)'],
    [34338, 'farcall (7100, 2)'], [34448, '(intF[613] == 1) || (intG[35] == 1)'],
    [34452, 'farcall (7100, 2)'], [41507, '(intF[616] == 1)'],
    [41508, 'farcall (7100, 3)'], [46706, '(intF[37] == 1) || (intF[38] == 1)'],
  ]],
  ['6801', [[16650, '(intG[0] == 13)'], [16651, 'jump (6803)']]],
  ['6802', [[14828, 'intF[45] = 1'], [15115, "select('Go look', 'Wait here')"], [15270, 'intF[45] = 1'],
    [19231, 'goto @332'], [22406, 'intG[34] = 1'], [27144, 'intG[35] = 1']]],
  ['6803', [
    [150, '(intG[43] == 1)'], [533, 'intG[43] = 1'], [1146, 'farcall (9999, 1)'],
    [1148, '(!intG[34])'], [1153, 'ReturnMenu'], [3380, 'intG[45] = 1'], [3387, 'ReturnMenu'],
  ]],
  ['7100', [[4997, '(!intF[613])'], [5019, 'rtl'], [13299, 'intF[616] = 1']]],
]) {
  const lines = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [line, expected] of checks) {
    assert.ok(lines[line - 1]?.includes(expected), `SEEN${key}.org:${line} ${expected}`)
  }
}

console.log('PASS: After Story Yoshino gates and five returns, father visit, orb thresholds and one-time awards, Nagisa’s survival, and Fuko’s visit and epilogue')
