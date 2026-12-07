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
  '0001', '0420', '0425', '0444', '1005', '3425', '3426', '3428', '3503', '3504', '3505', '3507', '3514',
  '4420', '4423', '4430', '4503', '4504', '4505', '4508', '4509',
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

const charts = new Map(['fujibayashi/34', 'kappei/37', 'sunohara/38', 'yukine/31', 'kotomi/40'].map((section) => [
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
// subsequent scene. The interlude before the May decisions has no choices.
choice('5424', 176, 0, 344, { stops: [344, 2508] })
choice('5424', 176, 1, 2508, { stops: [344, 2508] })
for (const [key, at, target] of [['5424', 2508, '5425'], ['5425', 521, '5426'], ['5426', 1089, '5428'], ['5428', 874, '5430']]) {
  if (key !== '5424') trace(key, scenes.get(key).cfg.labels.get('Z00'), at)
  assert.equal(node(key, at, 'jump').scene, target)
}
trace('5430', scenes.get('5430').cfg.labels.get('Z00'), 2441)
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
trace('5430', earlyBad.arms[0].entry, 3812, { stops: [3812, 4096] })
trace('5430', earlyBad.after, 4096, { stops: [3812, 4096] })
choice('5430', 4096, 0, 4171, { stops: [4171, 6221] })
choice('5430', 4096, 1, 6221, { stops: [4171, 6221] })
for (const at of [3812, 4171]) assert.equal(node('5430', at, 'jump').scene, '0444')
node('0444', 164, 'title-menu')
for (const card of ['p31_box_7_1', 'p31_box_9_1', 'p31_box_11_1']) chartNext('yukine/31', card, 'p31_box_13_0')
chartNext('yukine/31', 'p31_box_7_0', 'p31_box_8_0')
chartNext('yukine/31', 'p31_box_9_0', 'p31_box_10_0')
chartNext('yukine/31', 'p31_box_11_0', 'p31_box_12_0')
chartNext('yukine/31', 'p31_box_12_0', 'p31_box_14_0')

// P40–42: the library requirement, the confession threshold, and the
// forced early exits all use state written by the preceding choices.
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
for (const index of [0, 1]) {
  const route = choice('4420', 571, index, 1060)
  assert.equal(route.assignments.some(({ line: at }) => at === 749), index === 0)
}
const noConfession = '＠５日ことみ告白をやめておいた'
const threshold = node('4505', 753, 'if')
assert.equal(line('4505', 753), `IF(${noConfession}==1||${affection}<=5){`)
const confess = choice('4505', 184, 0, 753)
assert.ok(confess.assignments.some(({ line: at, assignment }) => at === 300 && assignment.op === 'add' && assignment.value === 1))
const decline = choice('4505', 184, 1, 753)
assert.ok(decline.assignments.some(({ line: at }) => at === 326 && line('4505', at) === `${noConfession}=1`))
trace('4505', threshold.arms[0].entry, 771, { stops: [771, 1610] })
trace('4505', threshold.after, 1610, { stops: [771, 1610] })
choice('4505', 771, 0, 836, { stops: [836, 952] })
choice('4505', 771, 1, 952, { stops: [836, 952] })
chartNext('kotomi/40', 'p42_box_2_0', 'p42_box_5_0')
chartNext('kotomi/40', 'p42_box_2_1', 'p42_box_3_0')
chartNext('kotomi/40', 'p42_box_4_0', 'p42_box_5_0')
chartNext('kotomi/40', 'p42_box_4_1', 'p42_box_9_0')

const skippedOffice = '＠２３日職員室に行かなかった'
choice('4423', 481, 1, 581)
assert.equal(line('4423', 581), `${skippedOffice}=1`)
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

choice('4430', 1020, 0, 1094)
choice('4503', 239, 0, 355)
const beforeMay4 = node('4504', 40, 'if')
for (const [key, write, read, arm, stop] of [['4430', 1094, 40, 0, 41], ['4503', 355, 43, 1, 44]]) {
  const flag = line(key, write).replace(/=1$/, '')
  assert.ok(line('4504', read).includes(`(${flag}==1)`))
  trace('4504', beforeMay4.arms[arm].entry, stop)
}
choice('4504', 526, 0, 711, { stops: [711, 2110] })
choice('4504', 526, 1, 2110, { stops: [711, 2110] })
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
  ['5430', 6221, 6232, 6696], ['7600', 9689, 9695, 9707], ['7400', 15128, 15134, 15146], ['4800', 359, 365, 377],
]) {
  assert.match(line(key, gate), /^IF\(＠.+シナリオをクリアした==0\)\{$/)
  assert.equal(line(key, increment), '＠光=＠光+1')
  const award = node(key, gate, 'if')
  if (key === '5430') {
    trace(key, award.arms[0].entry, 6230)
    assert.equal(line(key, 6230), 'IF(＠有紀寧の光ゲットした==0){')
    trace(key, node(key, 6230, 'if').arms[0].entry, increment)
  } else {
    trace(key, award.arms[0].entry, increment)
  }
  trace(key, award.after, release, { stops: [increment, release], calls: ['9999'] })
  node(key, release, 'title-menu')
}

for (const [key, checks] of [
  ['7100', [[3957, 'intF[610] = 1']]],
  ['7600', [[22582, '(intF[610] == 1)'], [29043, 'intG[0] = intG[0] + 1']]],
  ['7400', [[33744, '(intF[610] == 1)'], [48874, 'intG[0] = intG[0] + 1']]],
  ['5423', [[1695, 'intF[128] == 1'], [1975, '(intF[209] == 1) && (intF[214] == 0)'], [2148, 'intF[2] == 1'], [2482, 'intF[632] == 1']]],
  ['5424', [[1789, 'intF[2] == 1'], [1794, '(intF[507] == 1) || (intF[8] == 1)'], [7524, 'jump (5425)']]],
  ['5425', [[1654, 'jump (5426)']]],
  ['5426', [[3653, 'jump (5428)']]],
  ['5428', [[2830, 'jump (5430)']]],
  ['5430', [[18696, 'intG[0] = intG[0] + 1'], [20106, 'ReturnMenu']]],
  ['4505', [[2131, '(intF[414] == 1 || intF[416] <= 5)'], [2330, 'jump (4904, 5)']]],
  ['4511', [[2416, 'jump (4999)']]],
  ['4800', [[888, 'intG[0] = intG[0] + 1'], [900, 'ReturnMenu']]],
  ['4999', [[107, 'ReturnMenu']]],
]) {
  const lines = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, expected] of checks) assert.ok(lines[at - 1]?.includes(expected), `SEEN${key}.org:${at} ${expected}`)
}

console.log('PASS: P31, P34–38 and P40–42 route decisions, shared bad-ending paths and first-clear light awards')
