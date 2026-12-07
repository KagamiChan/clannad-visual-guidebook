import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const scenes = new Map()
const sources = new Map()
for (const key of ['0444', '1426', '1427', '1428', '1429', '1430', '1516', '1517', '1518', '6424']) {
  const filename = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, filename), 'utf8')
  sources.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, filename)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const scriptLine = (key, at) => sources.get(key)[at - 1]
const cfg = (key) => scenes.get(key).cfg
function node(key, at, kind) {
  const found = cfg(key).nodeAtLine.get(at)?.find((candidate) => candidate.kind === kind)
  assert.ok(found, `seen${key}.ss:${at} ${kind}`)
  return found
}
const answer = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
function reaches(key, start, end, stops = [end]) {
  const result = traverse({ scenes }, key, start, { stopLines: new Set(stops) })
  const context = `seen${key}.ss:${cfg(key).nodes[start]?.line} → ${end}`
  assert.deepEqual(result.gaps, [], context)
  assert.deepEqual(result.menus, [], context)
  assert.deepEqual(result.terminals, [], context)
  assert.equal(result.budgetExceeded, false, context)
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, end]], context)
}
function guard(key, at, ...expressions) {
  const found = node(key, at, 'if')
  assert.deepEqual(found.arms.map(({ line }) => scriptLine(key, line).trim().match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), expressions)
  return found
}

const opening = JSON.parse(fs.readFileSync('data/sections/fuuko/43.json', 'utf8'))
function chartNext(from, ...targets) {
  assert.deepEqual(opening.edges.filter((edge) => edge.from === from).map(({ to }) => to).sort(), targets.sort(), from)
}
const menus = [43, 44].flatMap((page) => JSON.parse(fs.readFileSync(`data/menus/pages/${page}.json`, 'utf8')).menus)
for (const [key, menuAt, outcomes, targets] of [
  ['1426', 196, [652, 652], ['p43_box_3_0', 'p43_box_3_0']],
  ['1426', 1248, [1942, 1396], ['p43_box_9_1', 'p43_box_9_0']],
  ['1426', 1434, [1942, 1694], ['p43_box_9_1', 'p43_box_9_1']],
  ['1427', 365, [484, 484], ['p43_box_14_0', 'p43_box_14_0']],
  ['1427', 484, [717, 717], ['p43_box_16_0', 'p43_box_16_0']],
  ['1427', 717, [1201, 1201], ['p44_box_0_0', 'p44_box_0_0']],
  ['1428', 2095, [3033, 3033, 3033], ['p44_box_3_0', 'p44_box_3_0', 'p44_box_3_0']],
  ['1428', 3033, [3217, 3217], ['p44_box_5_0', 'p44_box_5_0']],
  ['1429', 195, [1105, 1105], ['p44_box_10_0', 'p44_box_10_0']],
  ['1430', 153, [1722, 1722, 1722], ['p44_box_15_0', 'p44_box_15_0', 'p44_box_15_0']],
  ['1430', 1722, [2516, 1802], ['p45_box_0_0', 'p44_box_17_0']],
]) {
  const menu = menus.find(({ scene, menuLine }) => scene === `seen${key}.ss` && menuLine === menuAt)
  assert.equal(menu.choices.length, outcomes.length)
  chartNext(menu.parentId, ...menu.choices.map(({ nodeId }) => nodeId))
  for (const { index, nodeId } of menu.choices) {
    reaches(key, answer(key, menuAt, index), outcomes[index], outcomes)
    chartNext(nodeId, targets[index])
  }
}

// The skipped embrace prompt and Stay like this both keep Nagisa's
// dating flag clear. Both Fuko route prompts read that saved choice.
const dating = '＠渚と付き合っている'
const skipped = guard('6424', 643, '＠２３日渚を物珍しい何かと考えた==1')
for (const [start, end] of [[skipped.arms[0].entry, 767], [answer('6424', 651, 0), 767], [answer('6424', 651, 1), 761]]) {
  reaches('6424', start, end, [651, 761, 767])
}
assert.equal(scriptLine('6424', 761).trim(), `${dating}=1`)
const firstDatingCheck = guard('1426', 652, `${dating}==0`, `${dating}==1`)
for (const arm of firstDatingCheck.arms) reaches('1426', arm.entry, 1209)
for (const [key, at, notDating, datingLine] of [['1426', 1209, 1248, 1434], ['1516', 858, 860, 1033]]) {
  const found = guard(key, at, `${dating}==0`, `${dating}==1`)
  for (const [index, end] of [notDating, datingLine].entries()) {
    reaches(key, found.arms[index].entry, end, [notDating, datingLine])
  }
}
chartNext('p43_box_3_0', 'p43_box_4_0', 'p43_box_4_1')
chartNext('p43_box_4_0', 'p43_box_7_0')
chartNext('p43_box_4_1', 'p43_box_5_0')
assert.equal(scriptLine('1426', 1394).trim(), '＠夕方からバッド=1')
assert.equal(node('1426', 1396, 'jump').scene, '0444')
reaches('0444', cfg('0444').labels.get('Z00'), 164)
node('0444', 164, 'title-menu')
reaches('1426', node('1426', 1694, 'effect').id, 1942)

const april28Prank = guard('1428', 3217, '＠２６日は悪戯をした==1', '＠２６日は悪戯をした==0')
reaches('1428', april28Prank.arms[0].entry, 3219, [3219, 3612])
reaches('1428', april28Prank.arms[1].entry, 3612, [3219, 3612])
reaches('1428', answer('1428', 3219, 0), 3225, [3225, 3612])
reaches('1428', answer('1428', 3219, 1), 3612, [3225, 3612])
for (const [key, at, scene, next] of [
  ['1426', 1942, '1006', 2626], ['1428', 3225, '1008', 3612], ['1429', 1105, '1009', 1119],
]) {
  const call = node(key, at, 'farcall')
  assert.equal(call.scene, scene)
  reaches(key, call.succ[0], next)
}
reaches('1430', node('1430', 1802, 'effect').id, 2516)
for (const [key, at, scene] of [
  ['1426', 2626, '1427'], ['1427', 1201, '1428'], ['1428', 3612, '1429'],
  ['1429', 1119, '1430'], ['1430', 2516, '1501'],
]) assert.equal(node(key, at, 'jump').scene, scene)
for (const [card, next] of [
  ['p43_box_9_1', 'p43_box_11_0'], ['p44_box_5_0', 'p44_box_7_0'],
  ['p44_box_10_0', 'p44_box_12_0'], ['p44_box_17_0', 'p45_box_0_0'],
]) chartNext(card, next)

for (const [key, checks] of [
  ['6424', [[2357, 'intF[136] = 1']]],
  ['1426', [[3785, '!intF[136]'], [4359, 'jump (444)'], [4365, 'intF[136] == 1'], [6015, 'farcall (1006)']]],
  ['1428', [[10432, 'farcall (1008)']]],
  ['1429', [[3549, 'farcall (1009)']]],
  ['1516', [[2744, '!intF[136]'], [3272, 'intF[136] == 1']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

const gate = scriptLine('1517', 200)
const terms = [...gate.matchAll(/\((＠[^=]+)==([01])\)/g)].map((item) => [item[1], Number(item[2])])
assert.equal(terms.length, 3)
assert.match(scriptLine('1518', 849), /^IF\(＠風子と付き合う約束した==1\)/)
const section = JSON.parse(fs.readFileSync('data/sections/fuuko/46.json', 'utf8'))
const totals = {}

const branches = {
  p46_box_1_0: ({ dating }) => dating ? 'p46_box_2_1' : 'p46_box_2_0',
  p46_box_3_0: ({ night }) => night ? 'p46_box_4_1' : 'p46_box_4_0',
  p46_box_3_1: ({ night }) => night ? 'p46_box_4_2' : 'p46_box_4_3',
  p46_box_6_0: ({ carry }) => carry ? 'p46_box_7_0' : 'p46_box_7_1',
  p46_box_6_1: ({ carry }) => carry ? 'p46_box_7_3' : 'p46_box_7_2',
  p46_box_8_0: ({ night }) => night ? 'p46_box_9_0' : 'p46_box_9_1',
  p46_box_10_0: ({ apr23 }) => apr23 ? 'p46_box_11_1' : 'p46_box_11_0',
  p46_box_12_0: ({ apr24 }) => apr24 ? 'p46_box_13_1' : 'p46_box_13_0',
  p46_box_14_0: ({ apr25 }) => apr25 ? 'p46_box_15_1' : 'p46_box_15_0',
  p46_box_16_0: ({ apr23 }) => apr23 ? 'p46_box_17_1' : 'p46_box_17_0',
  p46_box_16_3: ({ apr23 }) => apr23 ? 'p46_box_17_2' : 'p46_box_17_3',
  p46_box_18_0: ({ apr24 }) => apr24 ? 'p46_box_19_1' : 'p46_box_19_0',
  p46_box_18_2: ({ apr24 }) => apr24 ? 'p46_box_19_2' : 'p46_box_19_3',
  p46_box_21_0: ({ apr25 }) => apr25 ? 'p46_box_22_1' : 'p46_box_22_0',
}
let tested = 0
for (let index = 0; index < 64; index++) {
  const bit = (i) => (index >> i) & 1
  const state = { dating: bit(0), night: bit(1), carry: bit(2), apr23: bit(3), apr24: bit(4), apr25: bit(5) }
  const { dating, night, carry, apr23, apr24, apr25 } = state
  if (dating && apr25) continue
  const vars = {
    '＠風子を負んぶしなかった': 1 - carry,
    '＠１６日風子を押しのけた': dating && night,
    '＠風子を呼び止めた回数': apr23 + apr24 + apr25,
  }
  const isBad = terms.some(([flag, value]) => {
    assert.ok(Object.hasOwn(vars, flag), flag)
    return vars[flag] === value
  })
  const expected = isBad ? 'p46_box_23_0' : !dating && !night ? 'p46_box_16_2' : 'p46_box_23_1'
  let node = 'p46_box_1_0'
  while (true) {
    const next = section.edges.filter((edge) => edge.from === node).map((edge) => edge.to)
    if (!next.length) break
    const destination = next.length === 1 ? next[0] : branches[node](state)
    assert.ok(next.includes(destination))
    node = destination
  }
  assert.equal(node, expected, JSON.stringify(state))
  tested++
  totals[node] = 1 + (totals[node] ?? 0)
}
assert.equal(tested, 48)
assert.deepEqual(totals, { p46_box_23_0: 31, p46_box_16_2: 7, p46_box_23_1: 10 })
console.log('PASS: Fuko’s April 26–30 choices, dating and prank gates, and 48 ending input combinations')
