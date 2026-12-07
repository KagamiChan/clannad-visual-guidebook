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
const lines = new Map()
for (const key of ['0422', '0424', '0425', '0426', '0428', '0429', '2421', '2422']) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  const scene = parseScene(source, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
  lines.set(key, source.split(/\r?\n/))
}
const cfg = (key) => scenes.get(key).cfg
const line = (key, at) => lines.get(key)[at - 1].trim()
function node(key, at, kind) {
  const found = cfg(key).nodeAtLine.get(at)?.find((candidate) => candidate.kind === kind)
  assert.ok(found, `seen${key}.ss:${at} ${kind}`)
  return found
}
const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
const other = (condition) => condition.elseEntry ?? condition.after
function gate(key, at, ...predicates) {
  const condition = node(key, at, 'if')
  assert.deepEqual(condition.arms.map(({ line: at }) => line(key, at).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), predicates)
  return condition
}
function reaches(key, from, to) {
  const result = traverse({ scenes }, key, from, { stopLines: new Set([to]) })
  const location = `seen${key}.ss:${cfg(key).nodes[from]?.line} → ${to}`
  assert.deepEqual(result.gaps, [], location)
  assert.equal(result.budgetExceeded, false, location)
  assert.deepEqual(result.menus, [], location)
  assert.deepEqual(result.terminals, [], location)
  assert.deepEqual(result.stopped.map(({ sceneKey, line: at }) => [sceneKey, at]), [[key, to]], location)
  return result.assignments.map(({ line: at }) => line(key, at))
}
function jumps(key, from, at, target) {
  const writes = reaches(key, from, at)
  assert.equal(node(key, at, 'jump').scene, target)
  return writes
}

const lunchWithTomoyo = '＠２１日昼休み智代と過ごした'
const keptTomoyo = '＠２２日智代シナリオ離脱しなかった'
const tomoyo = '＠智代もジリオンに参加'
const council = '＠１７日智代が生徒会を目指していることを知った'
const leftOn24 = '＠２４日智代シナリオ離脱'
const morning = gate('0422', 63, `${lunchWithTomoyo}==1`, `${lunchWithTomoyo}==0`)
reaches('0422', morning.arms[0].entry, 65)
assert.equal(node('0422', 65, 'farcall').scene, '2422')
reaches('0422', morning.arms[1].entry, 93)
const declineLunch = reaches('2421', choice('2421', 346, 1), 405)
assert.ok(!declineLunch.includes(`${lunchWithTomoyo}=1`))
assert.equal(line('2421', 1120), `${lunchWithTomoyo}=1`)
assert.ok(!reaches('2422', choice('2422', 265, 0), 336).includes(`${keptTomoyo}=1`))
assert.ok(reaches('2422', choice('2422', 265, 1), 450).includes(`${keptTomoyo}=1`))
const participation = gate('0424', 1338,
  `(${council}==1)&&(${keptTomoyo}==0)&&(${leftOn24}==0)`,
  `(${council}==0)||(${keptTomoyo}==1)||(${leftOn24}==1)`,
)
for (const [index, arm] of participation.arms.entries()) {
  assert.equal(reaches('0424', arm.entry, 1422).includes(`${tomoyo}=1`), index === 0)
}
const joined = '＠ジリオン参戦=1'
assert.ok(jumps('0424', choice('0424', 1422, 0), 1750, '0425').includes(joined))
reaches('0424', choice('0424', 1422, 1), 1509)
const possibleKappeiCall = node('0424', 1510, 'farcall')
assert.equal(possibleKappeiCall.scene, '7600')
assert.ok(!jumps('0424', possibleKappeiCall.succ[0], 1750, '0425').includes(joined))

const confrontation = gate('0425', 480, `${tomoyo}==0`)
reaches('0425', confrontation.arms[0].entry, 984)
reaches('0425', other(confrontation), 558)
const lost = '＠ジリオンに負けた=1'
assert.ok(reaches('0425', choice('0425', 558, 0), 731).includes(lost))
reaches('0425', choice('0425', 558, 1), 984)
assert.ok(reaches('0425', choice('0425', 984, 0), 1163).includes(lost))
reaches('0425', choice('0425', 984, 1), 1336)
const bread = '＠ジリオン用・パンを鞄に入れた'
for (const index of [0, 1, 2]) {
  assert.equal(reaches('0425', choice('0425', 1336, index), 1554).includes(`${bread}=1`), index === 1)
}
const chasedPlaces = gate('0425', 1740, '＠ジリオン用・二度選択した==1')
reaches('0425', choice('0425', 1554, 0), 1927)
reaches('0425', choice('0425', 1554, 1), 1663)
reaches('0425', choice('0425', 1554, 2), 1740)
reaches('0425', other(chasedPlaces), 1758)
for (const [site, index] of [[1663, 0], [1758, 0], [1758, 1]]) reaches('0425', choice('0425', site, index), 1927)
assert.ok(reaches('0425', choice('0425', 1663, 1), 1740).includes('＠ジリオン用・二度選択した=1'))
reaches('0425', chasedPlaces.arms[0].entry, 1927)
const matchup = gate('0425', 1969, `${bread}==0`, `${bread}==1`)
for (const [index, arm] of matchup.arms.entries()) {
  assert.equal(reaches('0425', arm.entry, 2150).includes(lost), index === 0)
}

for (const index of [0, 1]) reaches('0426', choice('0426', 271, index), 490)
const meiVisit = gate('0426', 490, '＠芽衣が来ることになった==1')
jumps('0426', meiVisit.arms[0].entry, 876, '0444')
reaches('0426', other(meiVisit), 515)
const baseball = gate('0426', 515, `(＠ジリオン参戦==1)&&(＠ジリオンに負けた==0)&&(${tomoyo}==1)`)
jumps('0426', baseball.arms[0].entry, 862, '0428')
jumps('0426', other(baseball), 876, '0444')

const fuko = '＠野球メンバー風子加入'
const yoshino = '＠野球メンバー芳野加入'
const mei = '＠野球メンバー芽衣加入'
const fukoOffer = gate('0428', 590, '＠風子と知り合った==1')
reaches('0428', fukoOffer.arms[0].entry, 604)
assert.ok(!reaches('0428', other(fukoOffer), 991).includes(`${fuko}=1`))
reaches('0428', choice('0428', 604, 0), 867)
assert.ok(!reaches('0428', choice('0428', 604, 1), 991).includes(`${fuko}=1`))
for (const index of [0, 1]) {
  assert.equal(reaches('0428', choice('0428', 867, index), 991).includes(`${fuko}=1`), index === 0)
}
const yoshinoOffer = gate('0428', 991, '＠芳野に学生編で出会った==1')
reaches('0428', yoshinoOffer.arms[0].entry, 1261)
assert.ok(!reaches('0428', other(yoshinoOffer), 1574).includes(`${yoshino}=1`))
for (const index of [0, 1]) {
  assert.equal(reaches('0428', choice('0428', 1261, index), 1574).includes(`${yoshino}=1`), index === 0)
}
const meiJoins = gate('0428', 1574, `${yoshino}==0`, `${yoshino}==1`)
const lineup = gate('0429', 924, `${yoshino}==0`, `${yoshino}==1`)
const rightNagisa = gate('0429', 2004, '＠ライトは渚==1')
reaches('0429', rightNagisa.arms[0].entry, 2066)
const rightSanae = gate('0429', 4257, '＠ライトは早苗==1', '＠ライトは早苗==0')
const fielding = gate('0429', 4359, `${mei}==0`, `(${mei}==1)&&(${fuko}==0)`, `(${mei}==1)&&(${fuko}==1)`)
const score = gate('0429', 4495, '＠得点差==0', '＠得点差==1', '＠得点差==2')
const increments = (writes) => writes.filter((write) => write === '＠得点差=＠得点差+1').length
for (const recruitedYoshino of [0, 1]) {
  const meiWrites = jumps('0428', meiJoins.arms[recruitedYoshino].entry, 1646, '0429')
  const recruitedMei = meiWrites.includes(`${mei}=1`)
  assert.equal(recruitedMei, recruitedYoshino === 1)
  const slot = recruitedYoshino ? 1048 : 976
  reaches('0429', lineup.arms[recruitedYoshino].entry, slot)
  const rightField = gate('0429', slot, `${fuko}==0`, `${fuko}==1`)
  for (const recruitedFuko of [0, 1]) {
    const writes = reaches('0429', rightField.arms[recruitedFuko].entry, 2004)
    const calledOff = writes.includes('＠ライトは渚=1')
    assert.equal(calledOff, !recruitedFuko && !recruitedYoshino)
    if (calledOff) continue
    const right = rightSanae.arms[writes.includes('＠ライトは早苗=1') ? 0 : 1]
    const team = fielding.arms[recruitedMei ? recruitedFuko + 1 : 0]
    const deficit = increments(reaches('0429', right.entry, 4359)) + increments(reaches('0429', team.entry, 4495))
    assert.equal(deficit, recruitedFuko ? 1 - recruitedYoshino : 2)
    assert.match(line('0429', score.arms[deficit].line), new RegExp(`＠得点差==${deficit}`))
  }
}
const result = gate('0429', 4780, '＠得点差>0')
reaches('0429', result.arms[0].entry, 4835)
reaches('0429', other(result), 5142)
assert.equal(line('0429', 2066), '@RETURNMENU_NOFADEOUT')
assert.equal(line('0429', 4835), '@RETURNMENU_NOFADEOUT')
assert.equal(line('0429', 5146), 'RETURNMENU')

const chart = JSON.parse(fs.readFileSync('data/sections/gunfight/59.json', 'utf8'))
for (const [card, ...targets] of [
  ['p59_box_3_0', 'p59_box_4_0', 'p59_box_4_1', 'p59_tomoyo_question_skipped'],
  ['p59_tomoyo_question_skipped', 'p59_box_5_0'],
  ['p59_box_12_1', 'p59_box_13_0'],
  ['p59_box_12_0', 'p59_after_gym'],
  ['p59_box_12_2', 'p59_after_teachers_room'],
  ['p59_after_gym', 'p59_after_gym_grounds', 'p59_after_gym_teachers'],
  ['p59_after_teachers_room', 'p59_after_teachers_room_grounds', 'p59_after_teachers_room_gym'],
  ['p59_after_gym_grounds', 'p59_box_13_0'],
  ['p59_after_gym_teachers', 'p59_box_13_0'],
  ['p59_after_teachers_room_grounds', 'p59_box_13_0'],
  ['p59_after_teachers_room_gym', 'p59_box_13_0'],
  ['p60_box_4_1', 'p60_box_10_0'],
  ['p60_box_9_0', 'p60_box_10_0'],
  ['p60_box_8_0', 'p60_box_11_0'],
  ['p60_box_8_1', 'p60_box_10_0'],
  ['p61_box_1_0', 'p61_box_2_0', 'p61_box_2_1', 'p61_fuko_visit_skipped'],
  ['p61_fuko_visit_skipped', 'p61_box_7_0'],
  ['p61_box_7_0', 'p61_box_8_0', 'p61_box_8_1', 'p61_yoshino_offer_skipped'],
  ['p61_yoshino_offer_skipped', 'p61_box_12_0'],
  ['p61_box_14_0', 'p61_box_15_0'],
  ['p61_box_14_1', 'p61_box_15_1'],
  ['p61_box_16_0', 'p61_box_17_0'],
  ['p61_box_16_1', 'p61_box_17_1'],
  ['p61_box_16_2', 'p61_box_17_2'],
  ['p61_box_16_3', 'p61_box_17_3'],
]) {
  assert.deepEqual(chart.edges.filter(({ from }) => from === card).map(({ to }) => to).sort(), targets.sort(), card)
}

for (const [key, checks] of [
  ['0425', [[4961, 'select('], [5327, 'select('], [5613, 'select(']]],
  ['0426', [[1471, 'goto_unless']]],
  ['0428', [[2968, 'Stop him'], [4265, 'Put on an act']]],
  ['0429', [[6919, 'ReturnMenu'], [14744, 'intF[851] == 1'], [14752, 'intF[851] == 2'], [16704, 'ACH_FURUKAWA_BAKERS']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: both reduced shootout menus, the baseball entry, and all four recruitment and match results')
