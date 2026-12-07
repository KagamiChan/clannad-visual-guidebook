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
for (const key of [
  '0423', '0424', '0425', '0444', '1426', '1427', '1428', '1429', '1430',
  '1501', '1502', '1503', '1504', '1505', '1506', '1507', '1508',
  '1511', '1512', '1513', '1514', '1515', '1516', '1517', '1518',
  '6423', '6424', '6425', '9999',
]) {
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

// P45. Keeping Koumura as the teacher bypasses the May 3 election.
const teacher = '＠先生役は幸村'
reaches('1502', cfg('1502').labels.get('Z00'), 715)
reaches('1502', answer('1502', 715, 0), 806, [793, 806])
reaches('1502', answer('1502', 715, 1), 793, [793, 806])
assert.equal(scriptLine('1502', 793).trim(), `${teacher}=1`)
reaches('1502', node('1502', 793, 'effect').id, 806)
assert.equal(node('1502', 806, 'jump').scene, '1503')
reaches('1503', cfg('1503').labels.get('Z00'), 263)
const election = guard('1503', 263, `${teacher}==1`, `${teacher}==0`)
reaches('1503', election.arms[0].entry, 2079, [1063, 2079])
reaches('1503', election.arms[1].entry, 1063, [1063, 2079])
assert.equal(node('1503', 2079, 'jump').scene, '1504')
chartNext('p45_box_0_0', 'p45_box_1_0')
chartNext('p45_box_1_0', 'p45_box_2_0', 'p45_box_2_1')
for (const id of ['p45_box_2_0', 'p45_box_2_1']) chartNext(id, 'p45_box_4_0')
chartNext('p45_box_4_0', 'p45_box_5_0')
chartNext('p45_box_5_0', 'p45_box_6_0', 'p45_box_6_1')
chartNext('p45_box_6_0', 'p45_box_7_0')
chartNext('p45_box_6_1', 'p45_box_9_0')
chartNext('p45_box_7_0', 'p45_box_9_0')

const leftFuko = '＠風子を負んぶしなかった'
reaches('1511', cfg('1511').labels.get('Z00'), 99)
reaches('1511', answer('1511', 99, 0), 315, [315, 2023])
reaches('1511', answer('1511', 99, 1), 2023, [315, 2023])
assert.equal(scriptLine('1511', 315).trim(), `${leftFuko}=1`)
reaches('1511', node('1511', 315, 'effect').id, 2023)
assert.equal(node('1511', 2023, 'jump').scene, '1512')
chartNext('p45_box_9_0', 'p45_box_10_0')
chartNext('p45_box_10_0', 'p45_box_11_0', 'p45_box_11_1')
for (const id of ['p45_box_11_0', 'p45_box_11_1']) chartNext(id, 'p45_box_12_0')
const lateChart = opening.nodes.find(({ id }) => id === 'p45_box_12_0').jumps[0].target
assert.equal(lateChart.sectionId, 'fuuko/46')
assert.equal(lateChart.nodeId, 'p46_box_0_0')
for (const lang of ['zh', 'ja', 'en']) {
  const copy = JSON.parse(fs.readFileSync(`data/locales/${lang}/sections/fuuko/43.json`, 'utf8')).values
  for (const [key, day, id] of [
    ['1502', 2, 'p45_box_0_0'], ['1503', 3, 'p45_box_4_0'], ['1511', 11, 'p45_box_9_0'],
  ]) {
    const date = `5月${day}日`
    assert.ok(scriptLine(key, 15).normalize('NFKC').includes(date))
    assert.equal(copy[`node.${id}.text`], lang === 'en' ? `May ${day}` : date)
  }
}

for (const [key, at, next] of [
  ['1501', 1187, '1502'], ['1504', 363, '1505'], ['1505', 331, '1506'],
  ['1506', 520, '1507'], ['1507', 531, '1508'], ['1508', 96, '1511'],
  ['1512', 138, '1513'], ['1513', 477, '1514'], ['1514', 747, '1515'], ['1515', 572, '1516'],
]) {
  reaches(key, cfg(key).labels.get('Z00'), at)
  assert.equal(node(key, at, 'jump').scene, next)
}

// P46. Replay the choices that write the ending inputs and trace the
// two epilogues, which share a clear flag and a return to the title.
const promise = '＠風子と付き合う約束した'
const pushedFuko = '＠１６日風子を押しのけた'
const stoppedFuko = '＠風子を呼び止めた回数'
reaches('1516', cfg('1516').labels.get('Z00'), 858)
for (const [menu, index, flagLine, flag] of [[860, 0, 1019, promise], [1033, 1, 1190, pushedFuko]]) {
  reaches('1516', answer('1516', menu, index), flagLine, [1019, 1190, 1432])
  reaches('1516', answer('1516', menu, 1 - index), 1432, [1019, 1190, 1432])
  assert.equal(scriptLine('1516', flagLine).trim(), `${flag}=1`)
  reaches('1516', node('1516', flagLine, 'effect').id, 1432)
}
assert.equal(node('1516', 1432, 'jump').scene, '1517')
for (const [key, menu, increment, skip] of [
  ['0423', 795, 801, 819], ['0424', 1150, 1156, 1181], ['0425', 219, 225, 240],
  ['6423', 1113, 1119, 1137], ['6424', 77, 83, 100], ['6425', 1102, 1108, 1124],
]) {
  reaches(key, answer(key, menu, 0), increment, [increment, skip])
  reaches(key, answer(key, menu, 1), skip, [increment, skip])
  assert.equal(scriptLine(key, increment).trim(), `${stoppedFuko}=${stoppedFuko}+1`)
}
const april25 = guard('6425', 668, `${dating}==0`, `${dating}==1`)
reaches('6425', april25.arms[1].entry, 2109, [1102, 2109])
const badEnding = '＠風子バッド確定'
reaches('1517', cfg('1517').labels.get('Z00'), 200)
const endingGate = guard('1517', 200, `(${leftFuko}==1)||(${pushedFuko}==1)||(${stoppedFuko}==0)`)
reaches('1517', endingGate.arms[0].entry, 202, [202, 208])
reaches('1517', endingGate.after, 208, [202, 208])
assert.equal(scriptLine('1517', 202).trim(), `${badEnding}=1`)
const result = guard('1517', 208, `${badEnding}==1`)
reaches('1517', result.arms[0].entry, 261, [261, 490])
node('1517', 261, 'title-menu')
reaches('1517', result.after, 490, [261, 490])
assert.equal(node('1517', 490, 'jump').scene, '1518')
reaches('1518', cfg('1518').labels.get('Z00'), 849)
const epilogue = guard('1518', 849, `${promise}==1`, `${promise}==0`)
for (const arm of epilogue.arms) reaches('1518', arm.entry, 1081)
assert.equal(scriptLine('1518', 1081).trim(), '＠風子シナリオをクリアした=1')
assert.equal(scriptLine('1518', 1082).trim(), 'steam.set_achievement(ACH_FUKO)')
reaches('1518', node('1518', 1081, 'effect').id, 1090)
const creditsContinue = '＠スタッフロール後も続く'
assert.equal(scriptLine('1518', 1090).trim(), `${creditsContinue}=1`)
const credits = node('1518', 1091, 'farcall')
assert.equal(credits.scene, '9999')
reaches('9999', cfg('9999').labels.get('Z00'), 267)
const creditExit = guard('9999', 267, `${creditsContinue}==1`)
reaches('9999', creditExit.arms[0].entry, 274, [274, 284])
node('9999', 274, 'return')
reaches('1518', credits.succ[0], 1106)
node('1518', 1106, 'title-menu')

for (const [key, checks] of [
  ['6424', [[2357, 'intF[136] = 1']]],
  ['1426', [[3785, '!intF[136]'], [4359, 'jump (444)'], [4365, 'intF[136] == 1'], [6015, 'farcall (1006)']]],
  ['1428', [[10432, 'farcall (1008)']]],
  ['1429', [[3549, 'farcall (1009)']]],
  ['1502', [[2250, "select('Try another teacher', 'Keep on pushing')"], [2448, 'jump (1503)']]],
  ['1511', [[307, "select('Leave it to the old man', 'Be THE man')"], [1019, 'intF[144] = 1']]],
  ['1516', [[2744, '!intF[136]'], [3261, 'intF[146] = 1'], [3272, 'intF[136] == 1'], [3735, 'intF[147] = 1']]],
  ['1517', [[612, '(intF[144] == 1) || (intF[147] == 1) || (intF[126] == 0)'], [715, 'ReturnMenu'], [1492, 'jump (1518)']]],
  ['1518', [[2486, 'intF[146] == 1'], [2655, '!intF[146]'], [3043, 'intG[2] = 1'],
    [3048, 'farcall (9999, 0)'], [3049, 'ACH_FUKO'], [3055, 'ReturnMenu']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

const gate = scriptLine('1517', 200)
const terms = [...gate.matchAll(/\((＠[^=]+)==([01])\)/g)].map((item) => [item[1], Number(item[2])])
assert.equal(terms.length, 3)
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
    [leftFuko]: 1 - carry,
    [pushedFuko]: dating && night,
    [stoppedFuko]: apr23 + apr24 + apr25,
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
console.log('PASS: Fuko’s April 26–30 choices, teacher and carry choices, hallway calls, and 48 ending input combinations')
