import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const scripts = new Map()
const scenes = new Map()
for (const key of [
  '0001', '0419', '0420', '0421', '0422', '0423', '0424', '0425', '0444', '1005', '2421',
  '3421', '3425', '3426', '3428', '3503', '3504', '3505', '3507', '3514',
  '4415', '4418', '4419', '4420', '4421', '4422', '4423', '4424', '4425', '4426', '4427', '4428', '4429',
  '4430', '4501', '4502', '4503', '4504', '4505', '4506', '4507', '4508', '4509',
  '4510', '4511', '4512', '4513', '4800', '4904', '4999', '5424', '5425', '5426', '5428', '5430',
  '7100', '7400', '7600', '9999',
]) {
  const filename = `seen${key}.ss`
  const text = fs.readFileSync(path.join(dir, filename), 'utf8')
  scripts.set(key, text.split(/\r?\n/))
  const scene = parseScene(text, filename)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const line = (key, at) => scripts.get(key)[at - 1].trim()
function node(key, at, kind) {
  const result = scenes.get(key).cfg.nodeAtLine.get(at)?.find((item) => item.kind === kind)
  assert.ok(result, `seen${key}.ss:${at} ${kind}`)
  return result
}

function trace(key, entry, expected, { stops = [expected], calls = [] } = {}) {
  const route = traverse({ scenes }, key, entry, {
    stopLines: new Set(stops),
    stopScenes: new Set(calls),
  })
  const location = `seen${key}.ss:${scenes.get(key).cfg.nodes[entry]?.line}`
  assert.deepEqual(route.gaps, [], location)
  assert.equal(route.budgetExceeded, false, location)
  assert.deepEqual(route.menus, [], location)
  assert.deepEqual(route.terminals, [], location)
  assert.deepEqual(route.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, expected]], location)
  return route
}

function choice(key, menu, index, expected, options) {
  return trace(key, dispatchEntry(node(key, menu, 'menu'), index), expected, options)
}

const charts = new Map(['public/7', 'public/13', 'fujibayashi/34', 'kappei/37', 'sunohara/38', 'yukine/31', 'kotomi/40'].map((section) => [
  section, JSON.parse(fs.readFileSync(`data/sections/${section}.json`, 'utf8')),
]))
function chartNext(section, from, ...destinations) {
  const real = charts.get(section).edges.filter((edge) => edge.from === from).map((edge) => edge.to)
  assert.deepEqual(real.sort(), destinations.sort(), from)
}

// P34–P36: the early exits and the writes feeding the ending predicates
// come from these menu arms, including all three Botan variants.
choice('3425', 484, 0, 695, { stops: [695, 1534] })
choice('3425', 484, 1, 1534, { stops: [695, 1534] })
choice('3426', 1167, 0, 1509, { stops: [1509, 1712] })
choice('3426', 1167, 1, 1712, { stops: [1509, 1712] })
for (const [key, at] of [['3425', 695], ['3426', 1712]]) assert.equal(node(key, at, 'jump').scene, '0444')
chartNext('fujibayashi/34', 'p34_box_2_1', 'p36_box_12_0')
chartNext('fujibayashi/34', 'p34_box_8_1', 'p36_box_12_0')
for (const [index, id] of ['p34_box_12_0', 'p34_box_12_1', 'p34_box_12_2'].entries()) {
  choice('3428', 78, index, 726)
  chartNext('fujibayashi/34', id, 'p34_box_13_0')
}
for (const [key, menu, end, flag, answer] of [
  ['3428', 726, 1080, '＠長い髪が好き', 0],
  ['3503', 1195, 1540, '＠杏とキスの練習をした', 0],
  ['3505', 826, 1064, '＠椋とキスをした', 0],
  ['3507', 607, 1096, '＠飛び出そうとした', 0],
]) {
  for (const index of [0, 1]) {
    const { assignments } = choice(key, menu, index, end)
    assert.equal(assignments.some(({ line: at }) => line(key, at) === `${flag}=1`), index === answer,
      `seen${key}.ss:${menu} answer ${index}`)
  }
}
// The gemstone menu uses two consecutive IFs that read the same answer.
assert.match(line('3504', 122), /^IF\(＠選択==0\)/)
assert.match(line('3504', 129), /^IF\(＠選択==1\)/)
for (const index of [0, 1]) {
  const first = choice('3504', 117, index, 129)
  assert.equal(first.assignments.some(({ line: at }) => at === 126), index === 0)
  const amethyst = node('3504', 129, 'if')
  const second = trace('3504', index === 1 ? amethyst.arms[0].entry : amethyst.after, 189)
  assert.equal(second.assignments.some(({ line: at }) => at === 133), index === 1)
}
assert.equal(line('3514', 4252), 'IF(＠杏シナリオをクリアした==0){')
assert.equal(line('3514', 4253), '＠杏シナリオをクリアした=1')
assert.equal(line('3514', 4258), '＠光=＠光+1')

// P12: either ignoring the call or leaving early skips the offer.
choice('0420', 115, 0, 123, { stops: [123, 135] })
choice('0420', 115, 1, 135, { stops: [123, 135] })
assert.equal(node('0420', 123, 'farcall').scene, '7100')
choice('7100', 56, 0, 64, { stops: [64, 270] })
choice('7100', 56, 1, 270, { stops: [64, 270] })
node('7100', 64, 'return')
choice('7100', 270, 0, 1275, { stops: [306, 1275] })
choice('7100', 270, 1, 306, { stops: [306, 1275] })
node('7100', 306, 'return')
const metYoshino = '＠芳野に学生編で出会った'
assert.equal(line('7100', 1275), `${metYoshino}=1`)

// P37: both hallway choices can reach the Kappei entry. His housing
// choice and the Yoshino introduction decide the ending.
const kappeiHallway = node('0425', 206, 'if')
assert.equal(line('0425', 206), 'IF(＠２３日ジュースを買いにいった==1){')
trace('0425', kappeiHallway.arms[0].entry, 219, { stops: [219, 252] })
trace('0425', kappeiHallway.after, 252, { stops: [219, 252] })
for (const index of [0, 1]) choice('0425', 219, index, 252, { calls: ['1005'] })
const kappeiEntry = node('0425', 252, 'if')
assert.match(line('0425', 252), /^IF\(＠勝平出現==4\)/)
trace('0425', kappeiEntry.arms[0].entry, 326)
const kappeiJump = node('0425', 326, 'jump')
assert.deepEqual([kappeiJump.scene, kappeiJump.label], ['7600', 'Z04'])
trace('7600', scenes.get('7600').cfg.labels.get('Z04'), 3293)
choice('7600', 3293, 0, 3325, { stops: [3325, 7563] })
choice('7600', 3293, 1, 7563, { stops: [3325, 7563] })
assert.equal(line('7600', 7563), `IF(${metYoshino}==1){`)
const kappeiGate = node('7600', 7563, 'if')
trace('7600', kappeiGate.arms[0].entry, 9689, { stops: [7857, 9689], calls: ['9999'] })
trace('7600', kappeiGate.elseEntry, 7857, { stops: [7857, 9689] })
for (const at of [3325, 7857]) assert.equal(node('7600', at, 'jump').scene, '0444')
chartNext('kappei/37', 'p37_box_9_1', 'p37_box_13_0')
chartNext('kappei/37', 'p37_box_9_0', 'p37_box_10_0')
chartNext('kappei/37', 'p37_box_10_0', 'p37_box_11_0', 'p37_box_11_1', 'p37_yoshino_offer_skipped')
chartNext('kappei/37', 'p37_box_11_0', 'p37_box_12_0')
chartNext('kappei/37', 'p37_box_12_0', 'p37_box_14_0')
for (const card of ['p37_box_11_1', 'p37_yoshino_offer_skipped']) chartNext('kappei/37', card, 'p37_box_13_0')

// P38: the same introduction flag adds one optional menu.
const siblingsGate = node('7400', 10303, 'if')
assert.equal(line('7400', 10303), `IF(${metYoshino}==1){`)
assert.equal(line('7400', 11119), `ELSEIF(${metYoshino}==0){`)
trace('7400', siblingsGate.arms[0].entry, 10606, { stops: [10606, 11124] })
trace('7400', siblingsGate.arms[1].entry, 11124, { stops: [10606, 11124] })
for (const index of [0, 1]) choice('7400', 10606, index, 11169)
trace('7400', node('7400', 11124, 'label').id, 11169)
trace('7400', siblingsGate.after, 15128, { calls: ['9999'] })
chartNext('sunohara/38', 'p38_box_4_0', 'p38_box_5_0', 'p38_box_5_1', 'p38_yoshino_offer_skipped')
chartNext('sunohara/38', 'p38_box_5_0', 'p38_box_6_0')
for (const card of ['p38_box_5_1', 'p38_yoshino_offer_skipped', 'p38_box_7_0', 'p38_box_7_1']) {
  chartNext('sunohara/38', card, 'p38_box_8_0')
}
chartNext('sunohara/38', 'p38_box_8_0', 'p38_box_9_0')

// P31: doing the spell opens the event, and skipping it reaches the same
// subsequent scene. The interlude before the undated chapter has no choices.
choice('5424', 176, 0, 344, { stops: [344, 2508] })
choice('5424', 176, 1, 2508, { stops: [344, 2508] })
for (const [key, at, target] of [['5424', 2508, '5425'], ['5425', 521, '5426'], ['5426', 1089, '5428'], ['5428', 874, '5430']]) {
  if (key !== '5424') trace(key, scenes.get(key).cfg.labels.get('Z00'), at)
  assert.equal(node(key, at, 'jump').scene, target)
}
trace('5430', scenes.get('5430').cfg.labels.get('Z00'), 2441)
assert.equal(line('5430', 10), '＠日付表示=＠しない')
chartNext('yukine/31', 'p31_box_2_0', 'p31_box_3_0')
chartNext('yukine/31', 'p31_box_2_1', 'p31_box_5_0')
chartNext('yukine/31', 'p31_box_3_0', 'p31_box_5_0')
const { sectionId: storeroomSection, nodeId: storeroomEntry } = charts.get('yukine/31').nodes
  .find(({ id }) => id === 'p31_box_3_0').jumps[0].target
assert.deepEqual([storeroomSection, storeroomEntry], ['events/33', 'p33_box_0_1'])

// The first two bad choices share a flag check and common-route exit.
const wokeYukine = '＠有紀寧を起こした'
const rejectedYukine = '＠有紀寧バッド'
const secondMenu = node('5430', 3342, 'if')
const earlyBad = node('5430', 3786, 'if')
assert.equal(line('5430', 3342), `IF(${wokeYukine}==0){`)
assert.equal(line('5430', 3786), `IF((${wokeYukine}==1)||(${rejectedYukine}==1)){`)
for (const [menu, index, stop, flag, write] of [
  [2441, 0, 3342, wokeYukine, 2484], [2441, 1, 3342, wokeYukine, null],
  [3352, 0, 3786, rejectedYukine, null], [3352, 1, 3786, rejectedYukine, 3436],
]) {
  const route = choice('5430', menu, index, stop)
  const writes = route.assignments.filter(({ line: at }) => line('5430', at) === `${flag}=1`)
  assert.deepEqual(writes.map(({ line }) => line), write ? [write] : [])
}
trace('5430', secondMenu.arms[0].entry, 3352, { stops: [3352, 3786] })
trace('5430', secondMenu.after, 3786, { stops: [3352, 3786] })
const yukineEarlyFailure = trace('5430', earlyBad.arms[0].entry, 3812, { stops: [3812, 4096] })
const yukineBad1 = '＠有紀寧シナリオからバッド１'
const yukineBad2 = '＠有紀寧シナリオからバッド２'
assert.ok(yukineEarlyFailure.assignments.some(({ line: at }) => line('5430', at) === `${yukineBad1}=1`))
trace('5430', earlyBad.after, 4096, { stops: [3812, 4096] })
const yukineLateFailure = choice('5430', 4096, 0, 4171, { stops: [4171, 6221] })
assert.ok(yukineLateFailure.assignments.some(({ line: at }) => line('5430', at) === `${yukineBad2}=1`))
choice('5430', 4096, 1, 6221, { stops: [4171, 6221] })
for (const at of [3812, 4171]) assert.equal(node('5430', at, 'jump').scene, '0444')
trace('0444', scenes.get('0444').cfg.labels.get('Z00'), 27)
const home = node('0444', 27, 'if')
assert.equal(line('0444', 27), `IF(${yukineBad1}==1){`)
assert.equal(line('0444', 31), `ELSEIF(${yukineBad1}==0){`)
for (const { entry } of home.arms) trace('0444', entry, 69)
const remembersYukine = node('0444', 69, 'if')
assert.equal(line('0444', 69), `IF((${yukineBad1}==1)||(${yukineBad2}==1)){`)
trace('0444', remembersYukine.arms[0].entry, 164)
node('0444', 164, 'title-menu')
chartNext('yukine/31', 'p31_box_5_0', 'p31_box_6_0')
chartNext('yukine/31', 'p31_box_6_0', 'p31_box_7_0', 'p31_box_7_1')
chartNext('yukine/31', 'p31_box_8_0', 'p31_box_9_0', 'p31_box_9_1')
chartNext('yukine/31', 'p31_box_10_0', 'p31_box_11_0', 'p31_box_11_1')
for (const card of ['p31_box_7_1', 'p31_box_9_1', 'p31_box_11_1']) chartNext('yukine/31', card, 'p31_box_13_0')
chartNext('yukine/31', 'p31_box_7_0', 'p31_box_8_0')
chartNext('yukine/31', 'p31_box_9_0', 'p31_box_10_0')
chartNext('yukine/31', 'p31_box_11_0', 'p31_box_12_0')
chartNext('yukine/31', 'p31_box_12_0', 'p31_box_14_0')

// Yukine's light is recorded before the credits, while the clear is
// recorded after the epilogue. The separate flag prevents a repeat award.
const yukineClear = '＠有紀寧シナリオをクリアした'
const yukineLight = '＠有紀寧の光ゲットした'
const firstYukineClear = node('5430', 6221, 'if')
const hasYukineLight = node('5430', 6230, 'if')
assert.equal(line('5430', 6221), `IF(${yukineClear}==0){`)
assert.equal(line('5430', 6230), `IF(${yukineLight}==0){`)
trace('5430', firstYukineClear.arms[0].entry, 6230)
trace('5430', hasYukineLight.arms[0].entry, 6231, { stops: [6231, 6298] })
assert.equal(line('5430', 6231), `${yukineLight}=1`)
assert.equal(line('5430', 6232), '＠光=＠光+1')
trace('5430', node('5430', 6231, 'effect').id, 6232)
for (const entry of [firstYukineClear.after, hasYukineLight.after]) {
  trace('5430', entry, 6298, { stops: [6231, 6232, 6298] })
}
trace('5430', node('5430', 6232, 'effect').id, 6298)
assert.equal(line('5430', 6298), '＠スタッフロール後も続く=1')
const yukineCredits = node('5430', 6299, 'farcall')
assert.deepEqual([yukineCredits.scene, yukineCredits.label], ['9999', 'Z00'])
trace('5430', yukineCredits.succ[0], 6304)
trace('5430', node('5430', 6304, 'effect').id, 6686)
assert.equal(line('5430', 6686), `${yukineClear}=1`)
assert.equal(line('5430', 6687), 'steam.set_achievement(ACH_YUKINE)')
trace('5430', node('5430', 6686, 'effect').id, 6696)
node('5430', 6696, 'title-menu')

// P40–42: the library requirement, the confession threshold, and the
// forced early exits all use state written by the preceding choices.
const callAutomatically = '＠１８日三回目の選択で名前を呼ぶ'
const attentionStops = [525, 532, 569, 576, 592]
for (const [answer, at] of [[0, 525], [1, 592], [2, 569]]) {
  const result = choice('4418', 503, answer, at, { stops: attentionStops })
  assert.ok(!result.assignments.some(({ line: at }) => line('4418', at) === `${callAutomatically}=1`))
}
for (const [at, menu, call, otherAnswer, otherGate] of [[525, 532, 0, 1, 569], [569, 576, 1, 0, 525]]) {
  const gate = node('4418', at, 'if')
  assert.equal(line('4418', at), `IF(${callAutomatically}==1){`)
  trace('4418', gate.arms[0].entry, 592, { stops: attentionStops })
  trace('4418', gate.after, menu, { stops: attentionStops })
  choice('4418', menu, call, 592, { stops: attentionStops })
  const retry = choice('4418', menu, otherAnswer, otherGate, { stops: attentionStops })
  assert.ok(retry.assignments.some(({ line: at }) => line('4418', at) === `${callAutomatically}=1`))
}
trace('4418', node('4418', 592, 'label').id, 855)
for (const [from, to] of [
  ['p9_box_5_0', 'p9_attention_after_page'], ['p9_box_5_1', 'p9_box_6_0'], ['p9_box_5_2', 'p9_attention_after_poke'],
  ['p9_attention_page_call', 'p9_box_6_0'], ['p9_attention_page_poke', 'p9_box_6_0'],
  ['p9_attention_poke_turn', 'p9_box_6_0'], ['p9_attention_poke_call', 'p9_box_6_0'],
]) chartNext('public/7', from, to)

const metKotomiOn18 = '＠１８日ことみに会った'
const readLunch = node('4418', 1019, 'if')
assert.equal(line('4418', 1019), 'IF(＠１６日演劇部を手伝う約束をした==0){')
assert.equal(line('4418', 1025), 'ELSEIF(＠１６日演劇部を手伝う約束をした==1){')
choice('4418', 855, 0, 1019, { stops: [917, 1019] })
choice('4418', 855, 1, 917, { stops: [917, 1019] })
assert.ok(trace('4418', readLunch.arms[0].entry, 1193, { stops: [1027, 1193] }).assignments
  .some(({ line: at }) => line('4418', at) === `${metKotomiOn18}=1`))
trace('4418', readLunch.arms[1].entry, 1027, { stops: [1027, 1193] })
for (const [index, at] of [[0, 1193], [1, 1269]]) {
  const route = choice('4418', 1027, index, at, { stops: [1193, 1269] })
  assert.equal(route.assignments.some(({ line: at }) => line('4418', at) === `${metKotomiOn18}=1`), index === 0)
}
assert.equal(line('0419', 533), `IF(${metKotomiOn18}==1){`)
assert.equal(node('0419', 535, 'farcall').scene, '4419')
const nagisaAfternoon = node('0419', 321, 'if')
assert.equal(line('0419', 321), 'IF(＠１８日朋也がバスケ部だったことを知る==1){')
trace('0419', nagisaAfternoon.arms[0].entry, 323, { stops: [323, 340] })
trace('0419', nagisaAfternoon.after, 340, { stops: [323, 340] })
assert.deepEqual([node('0419', 323, 'farcall').scene, node('0419', 323, 'farcall').label], ['6419', 'Z01'])

const council = '＠１７日智代が生徒会を目指していることを知った'
const stoppedSunohara = '＠春原に智代リベンジやめさせた'
assert.equal(line('0421', 87), `IF(${council}==1){`)
const hillCall = node('0421', 89, 'farcall')
assert.deepEqual([hillCall.scene, hillCall.label], ['2421', 'Z00'])
assert.equal(line('2421', 33), `IF(${stoppedSunohara}==0){`)
const hillGate = node('2421', 33, 'if')
trace('2421', hillGate.arms[0].entry, 53, { stops: [39, 53] })
trace('2421', hillGate.after, 39, { stops: [39, 53] })
for (const [section, yes, menu, no, join] of [
  ['public/13', 'p14_box_7_2', 'p14_box_8_0', 'p14_box_7_3', 'p13_box_5_0'],
  ['kotomi/40', 'p40_box_12_2', 'p40_box_13_0', 'p40_box_12_3', 'p40_box_15_0'],
]) {
  chartNext(section, yes, menu)
  chartNext(section, no, join)
}

// P40: replay the accident and hill choices through their returns to
// April 21. A résumé delivery sets Kappei's flag even in this route.
choice('0421', 59, 0, 87, { stops: [74, 87] })
choice('0421', 59, 1, 74, { stops: [74, 87] })
const accident = node('0421', 74, 'farcall')
assert.deepEqual([accident.scene, accident.label], ['3421', 'Z00'])
trace('3421', scenes.get('3421').cfg.labels.get('Z00'), 31)
choice('3421', 31, 0, 49, { stops: [49, 544] })
const passerby = node('3421', 49, 'farcall')
assert.deepEqual([passerby.scene, passerby.label], ['7600', 'Z00'])
trace('7600', scenes.get('7600').cfg.labels.get('Z00'), 86)
for (const index of [0, 1]) choice('7600', 86, index, 235)
choice('7600', 235, 0, 272, { stops: [272, 369] })
choice('7600', 235, 1, 369, { stops: [272, 369] })
assert.match(line('7600', 272), /^＠勝平出現=1\b/)
trace('7600', node('7600', 272, 'effect').id, 369)
node('7600', 369, 'return')
trace('3421', passerby.succ[0], 50)
node('3421', 50, 'return')
for (const index of [1, 2]) choice('3421', 31, index, 544, { stops: [49, 544] })
node('3421', 544, 'return')
trace('0421', accident.succ[0], 108)

const hillEntry = node('0421', 87, 'if')
trace('0421', hillEntry.arms[0].entry, 89, { stops: [89, 108] })
trace('0421', hillEntry.after, 108, { stops: [89, 108] })
choice('2421', 39, 0, 206, { stops: [53, 206] })
choice('2421', 39, 1, 53, { stops: [53, 206] })
assert.equal(line('2421', 206), '＠２１日智代と坂上った=1')
trace('2421', node('2421', 206, 'effect').id, 208)
for (const at of [53, 208]) node('2421', at, 'return')
trace('0421', hillCall.succ[0], 108)

const kotomiLocked = '＠２０日ことみルート確定'
const nagisaMorning = node('0421', 108, 'if')
assert.equal(line('0421', 108), 'IF(＠１８日朋也がバスケ部だったことを知る==1){')
trace('0421', nagisaMorning.after, 133)
for (const [key, gateLine, armIndex, callLine, scene, label, entryEnd, callerEnd] of [
  ['0421', 133, 0, 137, '4421', 'Z00', 606, 306],
  ['0421', 454, 1, 463, '4421', 'Z01', 1400, 725],
  ['0422', 520, 0, 602, '4422', 'Z01', 913, 1578],
  ['0423', 856, 0, 921, '4423', 'Z01', 481, 1924],
]) {
  const arm = node(key, gateLine, 'if').arms[armIndex]
  assert.equal(line(key, arm.line), `${armIndex ? 'ELSE' : ''}IF(${kotomiLocked}==1){`)
  trace(key, arm.entry, callLine)
  const call = node(key, callLine, 'farcall')
  assert.deepEqual([call.scene, call.label], [scene, label])
  trace(scene, scenes.get(scene).cfg.labels.get(label), entryEnd)
  trace(key, call.succ[0], callerEnd, key === '0422' ? { stops: [905, callerEnd] } : {})
}
assert.equal(node('0421', 139, 'goto').label, 'GOGO')
assert.equal(node('0422', 604, 'goto').label, 'OWARI')
assert.equal(node('0422', 1578, 'jump').scene, '0423')
const afternoon = node('0421', 306, 'if')
trace('0421', afternoon.arms[0].entry, 400)
assert.equal(line('0421', 400), 'IF(＠２１日昼休み智代と過ごした==0){')
const yoshino = node('0421', 405, 'if')
assert.equal(line('0421', 405), `IF((${metYoshino}==1)&&(＠２１日渚の涙パン食べた==0)){`)
trace('0421', yoshino.after, 438)
const invitation = node('0421', 438, 'if')
assert.equal(line('0421', 438), `IF((＠２１日渚の涙パン食べた==1)||(${kotomiLocked}==1)){`)
trace('0421', invitation.arms[0].entry, 454)

for (const [from, ...targets] of [
  ['p40_box_2_0', 'p40_box_4_0'], ['p40_box_2_1', 'p40_box_4_0'],
  ['p40_box_6_0', 'p40_box_7_0'], ['p40_box_6_1', 'p40_box_11_1'],
  ['p40_box_8_0', 'p40_box_9_0'], ['p40_box_8_1', 'p40_box_15_0'], ['p40_box_8_2', 'p40_box_15_0'],
  ['p40_box_10_0', 'p40_box_11_0'], ['p40_box_10_1', 'p40_box_11_0'],
  ['p40_box_12_0', 'p40_box_15_0'], ['p40_box_12_1', 'p40_box_15_0'],
  ['p40_box_14_0', 'p40_box_15_0'], ['p40_box_14_1', 'p40_box_15_0'],
  ['p40_box_16_0', 'p40_box_18_0'], ['p40_box_16_1', 'p40_box_18_0'],
  ['p40_box_20_0', 'p41_box_0_0'], ['p40_box_20_1', 'p41_box_0_0'],
]) chartNext('kotomi/40', from, ...targets)

choice('4420', 427, 0, 481, { stops: [481, 571] })
choice('4420', 427, 1, 571, { stops: [481, 571] })
const affection = '＠ことみ感情度フラグ'
const affectionWrites = fs.readdirSync(dir).filter((name) => /^seen\d+\.ss$/i.test(name)).sort().flatMap((name) =>
  fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/).flatMap((text, index) =>
    text.trim().startsWith(`${affection}+=1`) ? [`${name}:${index + 1}`] : [],
  ),
)
assert.deepEqual(affectionWrites, [
  'seen4415.ss:298', 'seen4419.ss:537', 'seen4419.ss:803', 'seen4420.ss:749',
  'seen4421.ss:1442', 'seen4429.ss:298', 'seen4505.ss:300',
])
for (const [key, menu, withPoint, withoutPoint, answer, write] of [
  ['4415', 243, 385, 385, 0, 298],
  ['4419', 72, 635, 635, 0, 537],
  ['4419', 635, 872, 872, 1, 803],
  ['4421', 1400, 1527, 1527, 1, 1442],
  ['4429', 65, 313, 313, 1, 298],
]) {
  for (const index of [0, 1]) {
    const { assignments } = choice(key, menu, index, index === answer ? withPoint : withoutPoint, {
      stops: [withPoint, withoutPoint],
    })
    assert.equal(assignments.some(({ line: at }) => at === write), index === answer, `seen${key}.ss:${menu} answer ${index}`)
  }
}
for (const index of [0, 1]) {
  const route = choice('4420', 571, index, 1060)
  assert.equal(route.assignments.some(({ line: at }) => at === 749), index === 0)
}
assert.match(line('4420', 1060), /^＠２０日ことみルート確定=1\b/)
const libraryEntry = node('0420', 29, 'if')
assert.equal(line('0420', 42), 'ELSEIF(＠１８日朋也がバスケ部だったことを知る==0){')
trace('0420', libraryEntry.arms[1].entry, 60)
assert.equal(line('0420', 60), `IF(${metKotomiOn18}==1){`)
trace('0420', node('0420', 60, 'if').arms[0].entry, 62)
assert.equal(node('0420', 62, 'farcall').scene, '4420')
const keepKotomi = node('0420', 65, 'if')
assert.equal(line('0420', 65), `IF(${kotomiLocked}==1){`)
trace('0420', keepKotomi.arms[0].entry, 67)
assert.equal(node('0420', 67, 'goto').label, 'OWARI')
const noConfession = '＠５日ことみ告白をやめておいた'
const threshold = node('4505', 753, 'if')
assert.equal(line('4505', 753), `IF(${noConfession}==1||${affection}<=5){`)
const confess = choice('4505', 184, 0, 753)
const confessionPoint = confess.assignments.find(({ line: at }) => at === 300).assignment
assert.equal(confessionPoint.op, 'add')
assert.equal(confessionPoint.value, 1)
const decline = choice('4505', 184, 1, 753)
assert.ok(decline.assignments.some(({ line: at }) => at === 326 && line('4505', at) === `${noConfession}=1`))
for (const [before, confessed, outcome] of [[4, true, 771], [5, true, 1610], [6, true, 1610], [6, false, 771]]) {
  const after = before + (confessed ? confessionPoint.value : 0)
  const entry = !confessed || after <= 5 ? threshold.arms[0].entry : threshold.after
  trace('4505', entry, outcome, { stops: [771, 1610] })
}
choice('4505', 771, 0, 836, { stops: [836, 952] })
choice('4505', 771, 1, 952, { stops: [836, 952] })
chartNext('kotomi/40', 'p42_box_2_0', 'p42_box_5_0')
chartNext('kotomi/40', 'p42_box_2_1', 'p42_box_3_0')
chartNext('kotomi/40', 'p42_box_4_0', 'p42_box_5_0')
chartNext('kotomi/40', 'p42_box_4_1', 'p42_box_9_0')

// A score of seven adds scenes on May 5 and May 12. Both garden
// variants display the same illustration and continue to the clear.
const may5Extra = node('4505', 952, 'if')
assert.equal(line('4505', 952), `IF(${affection}==7){`)
trace('4505', may5Extra.arms[0].entry, 959, { stops: [959, 1610] })
trace('4505', may5Extra.after, 1610, { stops: [959, 1610] })
trace('4505', node('4505', 959, 'effect').id, 1610)
assert.equal(node('4505', 1610, 'jump').scene, '4506')
for (const [key, end, next] of [['4506', 915, '4507'], ['4507', 691, '4508']]) {
  trace(key, scenes.get(key).cfg.labels.get('Z00'), end)
  assert.equal(node(key, end, 'jump').scene, next)
}
trace('4512', scenes.get('4512').cfg.labels.get('Z00'), 67)
const morning = node('4512', 67, 'if')
assert.equal(line('4512', 67), `IF(${affection}==7){`)
assert.match(line('4512', 72), /^@mes\(03103260,/)
for (const entry of [morning.arms[0].entry, morning.after]) trace('4512', entry, 1158)
const garden = node('4512', 1158, 'if')
assert.equal(line('4512', 1158), `IF(${affection}==7){`)
assert.equal(line('4512', 1246), `ELSEIF(${affection}<=6){`)
for (const [index, at] of [1193, 1257].entries()) {
  trace('4512', garden.arms[index].entry, at, { stops: [1193, 1257] })
  assert.equal(line('4512', at), '@HAIKEI=(FGKT11)')
  trace('4512', node('4512', at, 'effect').id, 1473)
}

const skippedOffice = '＠２３日職員室に行かなかった'
choice('4423', 481, 0, 766, { stops: [581, 766] })
choice('4423', 481, 1, 581, { stops: [581, 766] })
assert.equal(line('4423', 581), `${skippedOffice}=1`)
trace('4423', node('4423', 581, 'effect').id, 766)
node('4423', 766, 'return')
assert.equal(line('4508', 283), `IF(${skippedOffice}==0){`)
const teacher = node('4508', 283, 'if')
trace('4508', teacher.arms[0].entry, 286, { stops: [286, 1992] })
trace('4508', teacher.after, 1992, { stops: [286, 1992] })
for (const index of [0, 1]) choice('4508', 286, index, 1992)
assert.equal(node('4508', 1992, 'jump').scene, '4509')
trace('4509', scenes.get('4509').cfg.labels.get('IN'), 462)
assert.equal(node('4509', 462, 'jump').scene, '4510')
chartNext('kotomi/40', 'p42_box_11_0', 'p42_box_12_0')
for (const card of ['p42_box_11_1', 'p42_box_13_0', 'p42_box_13_1']) chartNext('kotomi/40', card, 'p42_box_15_0')

// P41. The April 30 and May 3 failure choices are remembered until
// May 4. The earlier one also skips the May 3 question.
const april24Kotomi = node('0424', 184, 'if')
assert.equal(line('0424', 184), `IF(${kotomiLocked}==1){`)
trace('0424', april24Kotomi.arms[0].entry, 187)
assert.equal(node('0424', 187, 'jump').scene, '4424')
for (const [key, end, next] of [
  ['4424', 789, '4425'], ['4426', 960, '4427'], ['4427', 61, '4428'], ['4428', 1248, '4429'],
  ['4501', 1632, '4502'], ['4502', 1259, '4503'],
]) {
  trace(key, scenes.get(key).cfg.labels.get('Z00'), end)
  assert.equal(node(key, end, 'jump').scene, next)
}
for (const [key, at] of [['4425', 1109], ['4429', 65], ['4430', 1020], ['4503', 164], ['4504', 40], ['4505', 184]]) {
  trace(key, scenes.get(key).cfg.labels.get('Z00'), at)
}
for (const index of [0, 1]) choice('4425', 1109, index, 2349)
assert.equal(node('4425', 2349, 'jump').scene, '4426')
for (const index of [0, 1]) choice('4429', 65, index, 313)
assert.equal(node('4429', 313, 'jump').scene, '4430')
const noHelp = '＠３０日ことみを助けなかった'
choice('4430', 1020, 0, 1094, { stops: [1094, 1418] })
choice('4430', 1020, 1, 1418, { stops: [1094, 1418] })
assert.equal(line('4430', 1094), `${noHelp}=1`)
trace('4430', node('4430', 1094, 'effect').id, 1418)
assert.equal(node('4430', 1418, 'jump').scene, '4501')
const gentleman = node('4503', 164, 'if')
assert.equal(line('4503', 164), `IF(${noHelp}==0){`)
assert.equal(line('4503', 377), `ELSEIF(${noHelp}==1){`)
trace('4503', gentleman.arms[0].entry, 239, { stops: [239, 398] })
trace('4503', gentleman.arms[1].entry, 398, { stops: [239, 398] })
choice('4503', 239, 0, 355, { stops: [355, 398] })
choice('4503', 239, 1, 398, { stops: [355, 398] })
trace('4503', node('4503', 355, 'effect').id, 398)
assert.equal(node('4503', 398, 'jump').scene, '4504')
const beforeMay4 = node('4504', 40, 'if')
for (const [key, write, read, arm, stop] of [['4430', 1094, 40, 0, 41], ['4503', 355, 43, 1, 44]]) {
  const flag = line(key, write).replace(/=1$/, '')
  assert.ok(line('4504', read).includes(`(${flag}==1)`))
  trace('4504', beforeMay4.arms[arm].entry, stop)
}
trace('4504', beforeMay4.after, 418, { stops: [41, 44, 418] })
choice('4504', 418, 0, 526, { stops: [526, 2110] })
choice('4504', 418, 1, 2110, { stops: [526, 2110] })
choice('4504', 526, 0, 711, { stops: [711, 2110] })
choice('4504', 526, 1, 2110, { stops: [711, 2110] })
assert.equal(node('4504', 2110, 'jump').scene, '4505')
for (const [card, destination] of [
  ['p41_box_2_0', 'p41_box_4_0'], ['p41_box_2_1', 'p41_box_4_0'],
  ['p41_box_6_0', 'p41_box_8_0'], ['p41_box_6_1', 'p41_box_8_0'],
  ['p41_box_10_0', 'p41_box_12_0'], ['p41_box_14_0', 'p41_box_16_0'],
  ['p41_box_18_0', 'p41_box_19_0'], ['p41_box_18_1', 'p42_box_0_0'], ['p41_box_20_1', 'p42_box_0_0'],
  ['p42_box_6_1', 'p42_box_9_0'],
]) chartNext('kotomi/40', card, destination)
for (const [key, at, label] of [['4504', 41, 'Z00'], ['4504', 44, 'Z02'], ['4504', 711, 'Z04'], ['4505', 836, 'Z05']]) {
  const ending = node(key, at, 'jump')
  assert.deepEqual([ending.scene, ending.label], ['4904', label])
  trace('4904', scenes.get('4904').cfg.labels.get(label), 676)
}
assert.equal(node('4904', 676, 'jump').scene, '4999')
choice('4510', 215, 0, 268, { stops: [268, 298] })
choice('4510', 215, 1, 298, { stops: [268, 298] })
assert.equal(node('4510', 298, 'jump').scene, '4511')
const gaveUp = '＠１１日「あきらめるしかない」と言う'
const forcedQuit = node('4511', 849, 'if')
assert.ok(line('4511', 849).startsWith(`IF(${gaveUp}==1)`))
for (const index of [0, 1]) {
  const route = choice('4511', 474, index, 849)
  assert.equal(route.assignments.some(({ line: at }) => line('4511', at) === `${gaveUp}=1`), index === 0)
}
trace('4511', forcedQuit.arms[0].entry, 899, { stops: [852, 899] })
trace('4511', forcedQuit.after, 852, { stops: [852, 899] })
choice('4511', 852, 0, 899, { stops: [899, 1038] })
choice('4511', 852, 1, 1038, { stops: [899, 1038] })
for (const [key, at] of [['4510', 268], ['4511', 899]]) assert.equal(node(key, at, 'jump').scene, '4999')
for (const [key, at, next] of [['4511', 1038, '4512'], ['4512', 1473, '4513'], ['4513', 1810, '4800']]) {
  assert.equal(node(key, at, 'jump').scene, next)
  if (key !== '4511') trace(key, scenes.get(key).cfg.labels.get('IN'), at)
}
node('4999', 75, 'title-menu')
for (const card of ['p41_box_10_1', 'p41_box_14_1', 'p41_box_20_0', 'p42_box_6_0', 'p42_box_17_1', 'p42_box_19_1', 'p42_box_21_1']) {
  chartNext('kotomi/40', card, 'p42_box_23_0')
}
chartNext('kotomi/40', 'p42_box_17_0', 'p42_box_18_0')
chartNext('kotomi/40', 'p42_box_19_0', 'p42_box_20_0')
chartNext('kotomi/40', 'p42_box_21_0', 'p42_box_22_0')
chartNext('kotomi/40', 'p42_box_22_0', 'p42_box_24_0')

for (const [key, gate, increment, release] of [
  ['7600', 9689, 9695, 9707], ['7400', 15128, 15134, 15146], ['4800', 359, 365, 377],
]) {
  assert.match(line(key, gate), /^IF\(＠.+シナリオをクリアした==0\)\{$/)
  assert.equal(line(key, increment), '＠光=＠光+1')
  const award = node(key, gate, 'if')
  trace(key, award.arms[0].entry, increment)
  trace(key, award.after, release, { stops: [increment, release], calls: ['9999'] })
  node(key, release, 'title-menu')
}

for (const [key, checks] of [
  ['0421', [[184, 'farcall (3421)'], [205, 'farcall (2421, 0)'], [1215, 'farcall (4421, 1)']]],
  ['0422', [[1258, 'intF[410] == 1'], [1506, 'farcall (4422, 1)'], [4385, 'jump (423)']]],
  ['0423', [[2192, 'intF[410] == 1'], [2403, 'farcall (4423, 1)']]],
  ['0424', [[499, 'intF[410] == 1'], [500, 'jump (4424)']]],
  ['3421', [[57, "select('Jump right', 'Stay still and brace for impact', 'Jump left')"]]],
  ['4418', [[1293, "select('Turn a page', 'Call her name', 'Poke her cheek')"],
    [1338, "select('Call her name', 'Poke her cheek')"], [1412, "select('Turn a page', 'Call her name')"]]],
  ['4420', [[2869, 'intF[410] = 1']]],
  ['4423', [[1534, 'intF[411] = 1']]],
  ['7100', [[3957, 'intF[610] = 1']]],
  ['7600', [[581, 'intF[320] = 1'], [22582, '(intF[610] == 1)'], [29043, 'intG[0] = intG[0] + 1']]],
  ['7400', [[33744, '(intF[610] == 1)'], [48874, 'intG[0] = intG[0] + 1']]],
  ['5423', [[1695, 'intF[128] == 1'], [1975, '(intF[209] == 1) && (intF[214] == 0)'], [2148, 'intF[2] == 1'], [2482, 'intF[632] == 1']]],
  ['5424', [[1789, 'intF[2] == 1'], [1794, '(intF[507] == 1) || (intF[8] == 1)'], [7524, 'jump (5425)']]],
  ['5425', [[1654, 'jump (5426)']]],
  ['5426', [[3653, 'jump (5428)']]],
  ['5428', [[2830, 'jump (5430)']]],
  ['5430', [[11998, 'intF[512] = 1'], [11999, 'jump (444)'], [13003, 'intF[513] = 1'], [13004, 'jump (444)'],
    [18681, '!intG[6]'], [18694, '!intG[30]'], [18695, 'intG[30] = 1'], [18696, 'intG[0] = intG[0] + 1'],
    [18878, 'farcall (9999, 0)'], [20099, 'intG[6] = 1'], [20100, 'ACH_YUKINE'], [20106, 'ReturnMenu']]],
  ['4430', [[3410, 'intF[412] = 1']]],
  ['4503', [[398, '!intF[412]'], [813, 'intF[413] = 1']]],
  ['4504', [[30, 'jump (4904, 0)'], [35, 'jump (4904, 2)'], [2046, 'jump (4904, 4)']]],
  ['4505', [[763, 'intF[416] += 1'], [2131, '(intF[414] == 1 || intF[416] <= 5)'],
    [2330, 'jump (4904, 5)'], [2649, 'intF[416] == 7']]],
  ['4508', [[684, '!intF[411]']]],
  ['4511', [[2416, 'jump (4999)']]],
  ['4512', [[76, 'intF[416] == 7'], [2667, 'intF[416] == 7'], [2825, 'intF[416] <= 6']]],
  ['4800', [[888, 'intG[0] = intG[0] + 1'], [900, 'ReturnMenu']]],
  ['4999', [[107, 'ReturnMenu']]],
]) {
  const lines = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, expected] of checks) assert.ok(lines[at - 1]?.includes(expected), `SEEN${key}.org:${at} ${expected}`)
}

console.log('PASS: Kotomi’s attention, April 21 returns, affection and office choices, P31 and P34–42 endings, and first-clear light awards')
