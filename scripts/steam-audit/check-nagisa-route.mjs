import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const sources = new Map()
const scenes = new Map()
const keys = [
  '0001', '0423', '1518', '6423', '6424', '6426', '6427', '6428', '6429', '6444',
  '6501', '6502', '6503', '6504', '6505', '6506', '6507', '6508', '6510', '6511', '6512', '6513', '6514',
  '6726', '6727', '6728', '6729', '6900', '9999',
]
for (const key of keys) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  sources.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const cfg = (key) => scenes.get(key).cfg
const line = (key, at) => sources.get(key)[at - 1].trim()
const entry = (key) => cfg(key).labels.get('Z00')
function node(key, at, kind) {
  const found = cfg(key).nodeAtLine.get(at)?.find((candidate) => candidate.kind === kind)
  assert.ok(found, `seen${key}.ss:${at} ${kind}`)
  return found
}
const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
const other = (condition) => condition.elseEntry ?? condition.after
function gate(key, at, ...conditions) {
  const found = node(key, at, 'if')
  assert.deepEqual(found.arms.map((arm) => line(key, arm.line).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), conditions)
  return found
}
function reaches(key, start, expected, stops = [expected]) {
  const result = traverse({ scenes }, key, start, { stopLines: new Set(stops) })
  const location = `seen${key}.ss:${cfg(key).nodes[start]?.line} → ${expected}`
  assert.deepEqual(result.gaps, [], location)
  assert.equal(result.budgetExceeded, false, location)
  assert.deepEqual(result.menus, [], location)
  assert.deepEqual(result.terminals, [], location)
  assert.deepEqual(result.stopped.map(({ sceneKey, line: stop }) => [sceneKey, stop]), [[key, expected]], location)
  return result
}
function jumps(key, start, at, target) {
  const result = reaches(key, start, at)
  assert.equal(node(key, at, 'jump').scene, target)
  return result
}

// P21/P23: the April 23 answer can skip the embrace prompt. Skipping it
// or watching keeps Nagisa's dating flag unset and uses the same exit.
const curiosity = '＠２３日渚を物珍しい何かと考えた'
const dating = '＠渚と付き合っている'
for (const answer of [0, 1]) {
  const result = reaches('6423', choice('6423', 924, answer), 1022)
  assert.equal(result.assignments.some(({ line: at }) => line('6423', at) === `${curiosity}=1`), answer === 0)
}
const embraceGate = gate('6424', 643, `${curiosity}==1`)
const watched = reaches('6424', embraceGate.arms[0].entry, 767, [651, 767])
assert.ok(!watched.assignments.some(({ line: at }) => line('6424', at) === `${dating}=1`))
reaches('6424', other(embraceGate), 651)
for (const answer of [0, 1]) {
  const result = reaches('6424', choice('6424', 651, answer), 767)
  assert.equal(result.assignments.some(({ line: at }) => line('6424', at) === `${dating}=1`), answer === 1)
}

const earlyExit = gate('6426', 31, `${dating}==0`)
assert.ok(jumps('6426', earlyExit.arms[0].entry, 38, '6444').assignments
  .some(({ line: at }) => line('6426', at) === '＠２６日から渚バッドへ=1'))
const ghostWithNagisa = gate('6426', 535, '＠風子と知り合った==1')
reaches('6426', ghostWithNagisa.arms[0].entry, 542)
reaches('6426', other(ghostWithNagisa), 1191)
reaches('6426', choice('6426', 542, 0), 1191)
jumps('6426', choice('6426', 542, 1), 554, '6444')
const fukoFromNagisa = gate('6444', 6, '＠渚シナリオから風子シナリオへジャンプ==1')
jumps('6444', fukoFromNagisa.arms[0].entry, 470, '1426')

const ghostBeforeBadEnd = gate('6444', 374, '＠風子と知り合った==1')
const april26BadEnd = gate('6444', 321, '＠２６日から渚バッドへ==1', '＠２６日から渚バッドへ==0')
reaches('6444', april26BadEnd.arms[0].entry, 374)
reaches('6444', ghostBeforeBadEnd.arms[0].entry, 392)
jumps('6444', choice('6444', 392, 0), 470, '1426')
const koumura = gate('6444', 773, '＠２９日渚シナリオで公子さんと出会った==1')
for (const start of [other(ghostBeforeBadEnd), choice('6444', 392, 1)]) reaches('6444', start, 773)
reaches('6444', other(koumura), 791)
assert.equal(line('6444', 791), '@RETURNMENU_NOFADEOUT')
const april26 = JSON.parse(fs.readFileSync('data/sections/public/23b.json', 'utf8'))
for (const from of ['p23_box_14_3', 'p23_box_16_3']) {
  assert.deepEqual(april26.edges.filter((edge) => edge.from === from).map((edge) => edge.to), ['p23_box_17_3'])
}
assert.equal(april26.nodes.find(({ id }) => id === 'p23_box_17_3').kind, 'quit')

// P51: April 26 branches according to the visit flag even if Mei's menu
// never appeared. On April 27 the two versions rejoin before recruitment.
const visit = '＠芽衣が来ることになった'
const alone = '＠芽衣が来ているが関わらない'
const leftBakery = '＠２７日よくないと言って帰った'
const phoneStops = [1344, 1912, 1924]
reaches('0423', choice('0423', 1344, 0), 1912, phoneStops)
reaches('0423', choice('0423', 1344, 1), 1924, phoneStops)
const skippedPhone = node('0423', 853, 'goto')
assert.equal(skippedPhone.label, 'OWARI')
reaches('0423', skippedPhone.id, 1924, phoneStops)
assert.equal(line('0423', 1912), `${visit}=1`)
reaches('6426', choice('6426', 1191, 0), 1216)
reaches('6426', choice('6426', 1191, 1), 1365)
for (const index of [0, 1]) {
  const invited = reaches('6426', choice('6426', 1216, index), 1365)
  assert.equal(invited.assignments.some(({ line: at }) => at === 1286), index === 0)
}
const visitGate = gate('6426', 1365, `${visit}==1`, `${visit}==0`)
reaches('6426', visitGate.arms[0].entry, 1929)
jumps('6426', visitGate.arms[1].entry, 2232, '6427')
jumps('6426', choice('6426', 1929, 0), 1935, '6726')
const wentAlone = jumps('6426', choice('6426', 1929, 1), 2232, '6427')
assert.ok(wentAlone.assignments.some(({ line: at }) => line('6426', at) === `${alone}=1`))
jumps('6726', entry('6726'), 1594, '6727')
jumps('6727', choice('6727', 114, 0), 1013, '6428')
const left = jumps('6727', choice('6727', 114, 1), 199, '6428')
assert.ok(left.assignments.some(({ line: at }) => line('6727', at) === `${leftBakery}=1`))
jumps('6427', choice('6427', 121, 0), 1653, '6428')
reaches('6427', choice('6427', 121, 1), 691)
for (const index of [0, 1]) jumps('6427', choice('6427', 691, index), 1653, '6428')

// P52/P53: the two recruitment outcomes each use the same Mei guard.
// Finding a teammate bypasses the practice/Mei menu. Failing to find one
// without Mei bypasses the other practice menu and goes straight to April 29.
const withMei = `(${visit}==1)&&(${alone}==0)`
const withoutRecruit = gate('6428', 534, withMei)
reaches('6428', withoutRecruit.arms[0].entry, 578)
jumps('6428', other(withoutRecruit), 4614, '6429')
jumps('6428', choice('6428', 578, 0), 4614, '6429')
jumps('6428', choice('6428', 578, 1), 702, '6728')
const withRecruit = gate('6428', 4403, withMei)
jumps('6428', withRecruit.arms[0].entry, 4405, '6728')
reaches('6428', other(withRecruit), 4431)
const practice = gate('6428', 4431, '＠２７日は帰ってしまった==1', '＠２７日は帰ってしまった==0')
for (const [index, [site, serials]] of [
  [4457, ['18081970', '18081980']],
  [4542, ['18082250', '18082260']],
].entries()) {
  reaches('6428', practice.arms[index].entry, site)
  assert.deepEqual(node('6428', site, 'menu').menu.entries.map(({ serial }) => serial), serials)
  for (const answer of [0, 1]) {
    const result = jumps('6428', choice('6428', site, answer), 4614, '6429')
    assert.equal(result.assignments.some(({ line: at }) => line('6428', at) === '＠２８日練習すると返事だけした=1'), answer === 1)
  }
}
const meiEvening = gate('6728', 93, `${leftBakery}==1`)
jumps('6728', meiEvening.arms[0].entry, 167, '6729')
reaches('6728', other(meiEvening), 510)
const idea = '＠２８日渚ナルシスト化計画発動'
for (const index of [0, 1]) {
  const result = jumps('6728', choice('6728', 510, index), 588, '6729')
  assert.equal(result.assignments.some(({ line: at }) => line('6728', at) === `${idea}=1`), index === 0)
}
const meiBakery = gate('6729', 26, `${leftBakery}==1`)
const bypassedBakery = jumps('6729', meiBakery.arms[0].entry, 1821, '6430')
assert.ok(!bypassedBakery.assignments.some(({ line: at }) => at === 463))
const practiceBakery = gate('6429', 22, '＠２８日練習すると返事だけした==1')
const missedKouko = jumps('6429', other(practiceBakery), 697, '6430')
assert.ok(!missedKouko.assignments.some(({ line: at }) => at === 543))
for (const [key, start, met] of [
  ['6429', practiceBakery.arms[0].entry, 543], ['6729', other(meiBakery), 463],
]) {
  reaches(key, start, met)
  assert.equal(line(key, met), '＠２９日渚シナリオで公子さんと出会った=1')
}

// The bakery encounter sets the same flag with or without Fuko's wish.
const clearedFuko = '＠風子シナリオをクリアした'
const wishedForFuko = '＠風子のために光を使った'
const fukoPromise = '＠風子と付き合う約束した'
const fukoEnding = gate('1518', 849, `${fukoPromise}==1`, `${fukoPromise}==0`)
for (const arm of fukoEnding.arms) reaches('1518', arm.entry, 1081)
assert.equal(line('1518', 1081), `${clearedFuko}=1`)
for (const [key, wish, inventory, spend, met] of [
  ['6429', 335, 400, 412, 543],
  ['6729', 243, 308, 320, 463],
]) {
  const wishGate = gate(key, wish,
    `(${clearedFuko}==1)&&(${wishedForFuko}==0)`,
    `(${clearedFuko}==0)||(${wishedForFuko}==1)`,
  )
  const stops = [inventory, spend, met]
  reaches(key, wishGate.arms[0].entry, inventory, stops)
  const noWish = reaches(key, wishGate.arms[1].entry, met, stops)
  const inventoryGate = gate(key, inventory, '＠光>0', '＠光==0')
  reaches(key, inventoryGate.arms[0].entry, spend, stops)
  const zeroLights = reaches(key, inventoryGate.arms[1].entry, met, stops)
  for (const branch of [noWish, zeroLights]) {
    assert.ok(!branch.assignments.some(({ line: at }) => at === spend + 1 || at === spend + 2))
  }
  const spendGate = gate(key, spend, `${wishedForFuko}==0`)
  const wished = reaches(key, spendGate.arms[0].entry, met, stops)
  assert.deepEqual(
    wished.assignments.filter(({ line: at }) => at === spend + 1 || at === spend + 2)
      .map(({ line: at }) => line(key, at)),
    [`${wishedForFuko}=1`, '＠光=＠光-1'],
  )
}
const plan = gate('6729', 470, `${idea}==0`)
jumps('6729', plan.arms[0].entry, 1821, '6430')
reaches('6729', other(plan), 1254)
for (const index of [0, 1]) jumps('6729', choice('6729', 1254, index), 1821, '6430')

// P54: the May 1 and May 10 options rejoin. The May 2 answer sets
// a flag carried into After Story when the player saves play data.
reaches('6501', entry('6501'), 957)
reaches('6502', entry('6502'), 725)
const likesSanae = '＠早苗さんを好きだと開き直った'
for (const index of [0, 1, 2]) {
  jumps('6501', choice('6501', 957, index), 1696, '6502')
  jumps('6510', choice('6510', 91, index), 1009, '6511')
}
for (const index of [0, 1]) {
  const result = reaches('6502', choice('6502', 725, index), 1212)
  assert.equal(result.assignments.some(({ line: at }) => line('6502', at) === `${likesSanae}=1`), index === 0)
}
assert.equal(line('6514', 730), `＠${likesSanae}=${likesSanae}`)
const opening = gate('6502', 1212, '＠ＯＰムービーを見た==0', '＠ＯＰムービーを見た==1')
for (const arm of opening.arms) reaches('6502', arm.entry, 1235)
assert.equal(line('6502', 1214), 'mov.play_wait("OP00")')
assert.equal(line('6502', 1218), 'mov.play_wait_key("OP00")')
for (const [key, call, chapter, returnAt] of [
  ['6502', 1235, 'Z08', 989],
  ['6506', 10, 'Z09', 1129],
  ['6511', 997, 'Z10', 1286],
]) {
  const interlude = node(key, call, 'farcall')
  assert.deepEqual([interlude.scene, interlude.label], ['6900', chapter])
  reaches('6900', cfg('6900').labels.get(chapter), returnAt)
  node('6900', returnAt, 'return')
}
jumps('6502', node('6502', 1235, 'farcall').id, 1238, '6503')
for (const [key, move, target] of [
  ['6503', 548, '6504'], ['6504', 722, '6505'], ['6505', 866, '6506'],
  ['6507', 194, '6508'], ['6508', 508, '6510'],
]) jumps(key, entry(key), move, target)
reaches('6506', entry('6506'), 10)
reaches('6506', node('6506', 10, 'farcall').id, 20)
jumps('6506', node('6506', 20, 'effect').id, 1119, '6507')
reaches('6510', entry('6510'), 91)

// P55: verify both failure scenes and the May 14 clear.
reaches('6511', entry('6511'), 136)
const failed = '＠１１日秋生に父親失格'
const father = gate('6511', 675, `${failed}==1`)
for (const index of [0, 1]) {
  const result = reaches('6511', choice('6511', 136, index), 675)
  assert.equal(result.assignments.some(({ line: at }) => line('6511', at) === `${failed}=1`), index === 1)
}
reaches('6511', father.arms[0].entry, 764, [764, 837])
reaches('6511', other(father), 837, [764, 837])
reaches('6511', choice('6511', 837, 1), 946, [946, 1179])
for (const at of [764, 946]) assert.equal(line('6511', at), '@RETURNMENU_NOFADEOUT')
reaches('6511', choice('6511', 837, 0), 997)
reaches('6511', node('6511', 997, 'farcall').id, 999)
jumps('6511', node('6511', 999, 'effect').id, 1179, '6512')
jumps('6512', entry('6512'), 436, '6513')
jumps('6513', entry('6513'), 99, '6514')
reaches('6514', entry('6514'), 707)
const afterCredits = '＠スタッフロール後も続く'
assert.equal(line('6514', 707), `${afterCredits}=1`)
const credits = node('6514', 708, 'farcall')
assert.deepEqual([credits.scene, credits.label], ['9999', 'Z00'])
const creditsGate = gate('9999', 267, `${afterCredits}==1`)
reaches('9999', creditsGate.arms[0].entry, 274, [274, 284])
node('9999', 274, 'return')
reaches('6514', node('6514', 708, 'farcall').succ[0], 754)
assert.equal(line('6514', 713), '＠渚シナリオをクリアした=1')
assert.equal(line('6514', 714), 'steam.set_achievement(ACH_NAGISA)')
assert.match(line('6514', 754), /^@RETURNMENU_NOFADEOUT\b/)

const chart = JSON.parse(fs.readFileSync('data/sections/nagisa/51.json', 'utf8'))
const dates = [
  ['6501', 15, 1, 'p54_box_0_0'], ['6502', 15, 2, 'p54_box_4_0'],
  ['6505', 15, 5, 'p54_box_10_0'], ['6506', 20, 6, 'p54_box_12_0'],
  ['6510', 15, 10, 'p54_box_13_0'], ['6511', 15, 11, 'p55_box_0_0'],
]
for (const lang of ['zh', 'ja', 'en']) {
  const copy = JSON.parse(fs.readFileSync(`data/locales/${lang}/sections/nagisa/51.json`, 'utf8')).values
  for (const [scene, at, day, card] of dates) {
    const date = `5月${day}日`
    assert.ok(line(scene, at).normalize('NFKC').includes(date))
    assert.equal(copy[`node.${card}.text`], lang === 'en' ? `May ${day}` : date)
  }
}
assert.ok(line('6514', 15).normalize('NFKC').includes('5月14日'))
for (const [card, ...targets] of [
  ['p51_box_5_0', 'p51_box_6_0', 'p51_box_6_1'],
  ['p51_box_6_0', 'p51_box_7_0'],
  ['p51_box_6_1', 'p51_box_10_0'],
  ['p51_box_11_0', 'p51_box_12_0', 'p51_box_12_1', 'p51_mei_prompt_skipped'],
  ['p51_box_12_0', 'p51_box_13_0'],
  ['p51_box_12_1', 'p51_box_13_1'],
  ['p51_mei_prompt_skipped', 'p51_box_13_1'],
  ['p52_box_2_0', 'p52_box_3_0', 'p52_box_3_1', 'p52_mei_prompt_skipped'],
  ['p52_mei_prompt_skipped', 'p52_box_11_2'],
  ['p52_box_5_1', 'p52_box_8_0'],
  ['p52_box_7_0', 'p53_box_0_0'],
  ['p52_box_7_1', 'p52_box_8_0'],
  ['p52_box_9_0', 'p53_box_0_0'],
  ['p52_box_9_1', 'p52_box_10_0'],
  ['p53_box_1_0', 'p53_box_2_0', 'p53_box_2_1', 'p53_mei_prompt_skipped'],
  ['p53_mei_prompt_skipped', 'p53_box_3_1'],
  ['p53_box_3_0', 'p53_box_4_0', 'p53_box_4_1', 'p53_plans_prompt_skipped'],
  ['p53_box_4_0', 'p53_box_5_0'],
  ['p53_box_4_1', 'p53_box_13_0'],
  ['p53_plans_prompt_skipped', 'p53_box_5_0'],
  ['p53_box_3_1', 'p53_box_4_2', 'p53_box_4_3', 'p53_practice_prompt_skipped'],
  ['p53_box_4_2', 'p53_box_13_0'],
  ['p53_box_4_3', 'p53_box_5_1'],
  ['p53_practice_prompt_skipped', 'p53_box_13_0'],
  ['p53_box_6_1', 'p53_box_13_0'],
  ['p53_box_5_1', 'p53_box_6_3', 'p53_box_6_2'],
  ['p53_box_6_2', 'p53_box_13_0'],
  ['p53_box_6_3', 'p53_box_7_1'],
  ['p53_box_7_1', 'p53_box_13_0'],
  ['p53_box_7_0', 'p53_box_8_0', 'p53_box_8_1'],
  ['p53_box_8_0', 'p53_box_9_0'],
  ['p53_box_8_1', 'p53_mei_idea'],
  ['p53_box_9_0', 'p53_mei_idea'],
  ['p53_mei_idea', 'p53_mei_idea_yes', 'p53_mei_idea_no'],
  ['p53_mei_idea_yes', 'p53_box_10_0'],
  ['p53_mei_idea_no', 'p53_box_13_0'],
  ['p54_box_0_0', 'p54_box_1_0'],
  ['p54_box_1_0', 'p54_box_2_0', 'p54_box_2_1', 'p54_box_2_2'],
  ['p54_box_2_0', 'p54_box_4_0'],
  ['p54_box_2_1', 'p54_box_4_0'],
  ['p54_box_2_2', 'p54_box_4_0'],
  ['p54_box_4_0', 'p54_box_5_0'],
  ['p54_box_5_0', 'p54_box_6_0', 'p54_box_6_1'],
  ['p54_box_6_0', 'p54_box_7_0'],
  ['p54_box_6_1', 'p54_box_7_0'],
  ['p54_box_7_0', 'p54_box_8_0'],
  ['p54_box_8_0', 'p54_box_10_0'],
  ['p54_box_10_0', 'p54_box_11_0'],
  ['p54_box_11_0', 'p54_box_12_0'],
  ['p54_box_12_0', 'p54_box_13_0'],
  ['p54_box_13_0', 'p54_box_14_0'],
  ['p54_box_14_0', 'p54_box_15_0', 'p54_box_15_1', 'p54_box_15_2'],
  ['p54_box_15_0', 'p55_box_0_0'],
  ['p54_box_15_1', 'p55_box_0_0'],
  ['p54_box_15_2', 'p55_box_0_0'],
  ['p55_box_0_0', 'p55_box_1_0'],
  ['p55_box_2_0', 'p55_box_3_0'],
  ['p55_box_2_1', 'p55_box_6_0'],
  ['p55_box_4_0', 'p55_box_5_0'],
  ['p55_box_4_1', 'p55_box_6_0'],
  ['p55_box_5_0', 'p55_box_7_0'],
]) {
  assert.deepEqual(chart.edges.filter(({ from }) => from === card).map(({ to }) => to).sort(), targets.sort(), card)
}

for (const [key, checks] of [
  ['0423', [[5521, 'intF[17] = 1']]],
  ['6424', [[1995, "select('Stay like this', 'Embrace her')"]]],
  ['6426', [[63, 'jump (6444)'], [1715, 'Rush ahead'], [1729, 'jump (6444)'],
    [4343, 'intF[17] == 1'], [6229, "select('Sure', 'Please go alone this time')"], [6497, '!intF[17]']]],
  ['6444', [[1297, "I\\'m not interested"], [1514, 'jump (1426)'], [2527, 'ReturnMenu']]],
  ['6428', [[2212, 'jump (6728)'], [13783, 'jump (6728)'], [14340, 'jump (6429)']]],
  ['6429', [[1115, '(intG[2] == 1) && (intG[32] == 0)'], [1329, 'intG[0] > 0'],
    [1357, 'intG[32] = 1'], [1358, 'intG[0] = intG[0] - 1'], [1732, 'intF[29] = 1']]],
  ['6728', [[560, 'jump (6729)'], [1600, 'Stop her'], [1824, 'jump (6729)']]],
  ['6729', [[812, '(intG[2] == 1) && (intG[32] == 0)'], [1026, 'intG[0] > 0'],
    [1054, 'intG[32] = 1'], [1055, 'intG[0] = intG[0] - 1'], [1455, 'intF[29] = 1'],
    [4185, 'Ask her why she did it'], [5967, 'jump (6430)']]],
  ['6501', [[5578, 'jump (6502)']]],
  ['6502', [[2709, 'intF[601] = 1'], [4151, "movPlayEx ('OP00'"],
    [4156, "movPlayExC ('OP00'"], [4160, 'farcall (6900, 8)'], [4161, 'jump (6503)']]],
  ['6506', [[16, 'farcall (6900, 9)']]],
  ['6511', [[687, 'intF[32] = 1'], [2322, 'intF[32] == 1'], [2626, 'ReturnMenu'], [2837, 'Watch silently'], [3195, 'ReturnMenu']]],
  ['6514', [[2421, 'ACH_NAGISA'], [2427, 'ReturnMenu']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: Nagisa’s dating and Fuko branches, Mei’s call and visit, Kouko and the wish, May dates and interludes, both May 11 bad-ending paths, and the May 14 clear')
