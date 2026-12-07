import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
assert.ok(dir, 'Set CLANNAD_SS_DIR to the local Siglus export')
const keys = ['1001', '1002', '1003', '1004', '1005', '1006', '1008', '1009', '1428', '1430', '2422', '5418']
const sources = new Map()
const scenes = new Map()
for (const key of keys) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  const scene = parseScene(source, name)
  sources.set(key, source.split(/\r?\n/))
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const line = (key, at) => sources.get(key)[at - 1].trim()
function node(key, at, kind) {
  const result = scenes.get(key).cfg.nodeAtLine.get(at)?.find((node) => node.kind === kind)
  assert.ok(result, `seen${key}.ss:${at} ${kind}`)
  return result
}
function reaches(key, start, expected, stops = [expected]) {
  const result = traverse({ scenes }, key, start, { stopLines: new Set(stops) })
  const context = `seen${key}.ss:${scenes.get(key).cfg.nodes[start]?.line} → ${expected}`
  assert.deepEqual(result.gaps, [], context)
  assert.deepEqual(result.menus, [], context)
  assert.deepEqual(result.terminals, [], context)
  assert.equal(result.budgetExceeded, false, context)
  assert.deepEqual(result.stopped.map(({ sceneKey, line: at }) => [sceneKey, at]), [[key, expected]], context)
  return result
}
const answer = (key, menu, index) => dispatchEntry(node(key, menu, 'menu'), index)
const flags = {
  nose: '＠鼻からジュースを飲ませたＬＶ',
  place: '＠どこかに置いてきたＬＶ',
  person: '＠話している相手をすり替えたＬＶ',
  carving: '＠抱いている彫刻をすり替えたＬＶ',
}

// Only writes to the four regular levels can supply an advancement
// that counts towards Fuko User. Special skits and retries do not.
const days = keys.slice(0, 8).map((key) => [Number(key) - 980, Object.entries(flags)
  .filter(([, flag]) => sources.get(key).some((raw) =>
    raw.trim().match(new RegExp(`^${flag}=(?:[12]\\b|${flag}\\+1\\b)`)),
  )).map(([kind]) => kind)])
assert.deepEqual(days, [
  [21, ['nose']],
  [22, ['nose', 'place']],
  [23, ['nose', 'place', 'person']],
  [24, ['nose', 'place', 'person', 'carving']],
  [25, ['nose', 'place', 'person', 'carving']],
  [26, ['nose', 'place']],
  [28, ['nose', 'carving']],
  [29, ['nose', 'place', 'carving']],
])

function paths(available) {
  let routes = [{ ranks: { nose: 0, place: 0, person: 0, carving: 0 }, choices: [] }]
  for (const [day, actions] of available) {
    routes = routes.flatMap((route) => [
      route,
      ...actions.filter((kind) => route.ranks[kind] < 2).map((kind) => ({
        ranks: { ...route.ranks, [kind]: route.ranks[kind] + 1 },
        choices: [...route.choices, [day, kind]],
      })),
    ])
  }
  return routes.filter(({ ranks }) => Object.values(ranks).every((rank) => rank === 2))
}

const eligible = paths(days)
assert.ok(eligible.length > 0)
assert.equal(paths(days.filter(([day]) => day !== 25)).length, 0)

// Replay one complete eight-gain sequence. The rank guards are evaluated
// using the level obtained on the preceding days in this sequence.
const sequence = [[21, 'nose'], [22, 'nose'], [23, 'place'], [24, 'person'], [25, 'person'], [26, 'place'],
  [28, 'carving'], [29, 'carving']]
assert.ok(eligible.some(({ choices }) => JSON.stringify(choices) === JSON.stringify(sequence)))
reaches('1001', answer('1001', 8, 0), 41)
assert.equal(line('1001', 41), `${flags.nose}=1`)
for (const [key, menu, index, gateAt, condition, entryArm, write, assignment] of [
  ['1002', 18, 0, 25, `IF(${flags.nose}==1){`, 0, 96, `${flags.nose}=2`],
  ['1003', 84, 1, 191, `IF(${flags.place}==0){`, 0, 227, `${flags.place}=1`],
  ['1004', 292, 2, 662, `IF(${flags.person}==0){`, 0, 836, `${flags.person}=1`],
  ['1005', 125, 2, 501, `IF(${flags.person}==0){`, 1, 908, `${flags.person}=2`],
  ['1006', 52, 1, 228, `IF(${flags.place}==0){`, 1, 398, `${flags.place}=2`],
  ['1008', 21, 3, 208, `IF(${flags.carving}==2){`, null, 311, `${flags.carving}=${flags.carving}+1`],
  ['1009', 54, 3, 335, `IF(${flags.carving}==2){`, null, 420, `${flags.carving}=${flags.carving}+1`],
]) {
  reaches(key, answer(key, menu, index), gateAt)
  const gate = node(key, gateAt, 'if')
  assert.equal(line(key, gateAt), condition)
  reaches(key, entryArm === null ? gate.after : gate.arms[entryArm].entry, write)
  assert.equal(line(key, write), assignment)
}

const sleptInReferenceRoom = '＠１８日資料室で寝ていった'
reaches('5418', answer('5418', 527, 0), 677)
assert.equal(line('5418', 677), `${sleptInReferenceRoom}=1`)
reaches('5418', answer('5418', 527, 1), 541, [541, 677])
for (const [key, menu, at, office, referenceRoom] of [
  ['1003', 84, 191, 277, 353],
  ['1004', 292, 433, 520, 598],
  ['1005', 125, 268, 358, 436],
  ['1006', 52, 228, 364, 468],
]) {
  reaches(key, answer(key, menu, 1), at)
  const arms = node(key, at, 'if').arms
  for (const [slept, dialogue, room] of [[0, office, '校長室'], [1, referenceRoom, '資料室']]) {
    const arm = arms[slept + 1]
    assert.equal(line(key, arm.line), `ELSEIF((${flags.place}==1)&&(${sleptInReferenceRoom}==${slept})){`)
    reaches(key, arm.entry, dialogue, [office, referenceRoom])
    assert.ok(line(key, dialogue).includes(room))
  }
}

// The April 26 exit and the five unconditional retries correspond to
// visible choice cards. The conditional retries are distinct MAX arms.
for (const [key, menu, index, exit] of [
  ['1006', 52, 2, 46], ['1006', 52, 3, 46], ['1006', 52, 4, 620],
  ['1008', 21, 1, 15], ['1008', 21, 2, 15], ['1009', 54, 2, 49],
]) reaches(key, answer(key, menu, index), exit)
for (const [key, gateAt, arm, target, kind] of [
  ['1006', 62, 0, 46, 'nose'], ['1006', 228, 3, 46, 'place'],
  ['1008', 33, 0, 15, 'nose'], ['1008', 208, 0, 15, 'carving'],
  ['1009', 64, 0, 49, 'nose'], ['1009', 335, 0, 49, 'carving'],
]) {
  const selected = node(key, gateAt, 'if').arms[arm]
  assert.match(line(key, selected.line), new RegExp(`^(?:ELSE)?IF\\(${flags[kind]}==2\\)`))
  reaches(key, selected.entry, target)
}
assert.equal(line('1428', 3217), 'IF(＠２６日は悪戯をした==1){')
assert.equal(node('1428', 3225, 'farcall').scene, '1008')
// The April 24 and 25 flags are written before the skill selection.
reaches('1004', answer('1004', 275, 0), 289, [289, 1493])
reaches('1004', answer('1004', 275, 1), 1493, [289, 1493])
assert.equal(line('1004', 289), '＠２４日は悪戯をした=1')
reaches('1004', node('1004', 289, 'effect').id, 292)
assert.equal(line('1005', 85), 'IF(＠２４日は悪戯をした==0){')
const april25 = node('1005', 85, 'if')
reaches('1005', april25.arms[0].entry, 107, [107, 121])
reaches('1005', april25.after, 121, [107, 121])
assert.equal(line('1005', 121), '＠２５日は悪戯をした=1')
reaches('1005', node('1005', 121, 'effect').id, 125)
assert.equal(line('1006', 7), 'IF((＠２４日は悪戯をした==0)&&(＠２５日は悪戯をした==0)){')
const april26 = node('1006', 7, 'if')
reaches('1006', april26.arms[0].entry, 34, [34, 52])
reaches('1006', april26.after, 52, [34, 52])
assert.equal(line('1006', 48), '＠２６日は悪戯をした=1')
assert.equal(line('1003', 63), 'IF((＠２２日はひたすら待ち続けた==1)||(＠２２日ヒトデを手裏剣のように飛ばした==1)){')
assert.equal(line('1002', 296), '＠２２日はひたすら待ち続けた=1')
assert.equal(line('2422', 1256), '＠２２日ヒトデを手裏剣のように飛ばした=1')
const april23 = node('1003', 63, 'if')
reaches('1003', april23.arms[0].entry, 638, [69, 638])
reaches('1003', april23.after, 69, [69, 638])
assert.equal(line('1009', 15), 'IF(＠２８日は悪戯をした==0){')
const breadShortcut = node('1009', 15, 'if')
reaches('1009', answer('1009', 9, 0), 15)
reaches('1009', breadShortcut.arms[0].entry, 439, [54, 439])
reaches('1009', breadShortcut.after, 54, [54, 439])
reaches('1009', answer('1009', 9, 1), 32)
assert.equal(line('1009', 571), 'IF(＠悪戯マスター数==4){')
assert.equal(line('1009', 579), '＠風子使いになった=1')
assert.equal(line('1430', 1804), 'IF((＠鼻をつまんだＬＶ==2)&&(＠悪戯マスター数>0)){')
assert.equal(line('1430', 1813), 'IF(＠風子使いになった==1){')
assert.equal(line('1430', 1818), '＠風子マスター=1')

const chart = JSON.parse(fs.readFileSync('data/sections/events/48.json', 'utf8'))
const outgoing = (id) => chart.edges.filter(({ from }) => from === id).map(({ to }) => to)
for (const [card, menu] of [
  ['p49_box_21_0', 'p49_box_18_0'], ['p49_box_22_0', 'p49_box_18_0'],
  ['p50_box_6_0', 'p50_box_4_0'], ['p50_box_7_0', 'p50_box_4_0'], ['p50_box_17_0', 'p50_box_14_0'],
]) {
  assert.deepEqual(outgoing(card), [], card)
  assert.equal(chart.nodes.find(({ id }) => id === card).jumps[0].target.nodeId, menu)
}
assert.ok(outgoing('p49_box_18_0').includes('p49_prank_exit'))
assert.deepEqual(outgoing('p49_prank_exit'), ['p49_return_6'])
assert.deepEqual(outgoing('p48_box_9_1'), ['p48_return_3'])
assert.deepEqual(outgoing('p48_box_9_0'), ['p48_box_10_0'])
assert.deepEqual(outgoing('p50_box_11_0'), ['p50_box_12_0'])
assert.deepEqual(outgoing('p50_box_13_0'), ['p50_box_14_0'])
assert.deepEqual(outgoing('p50_box_13_1'), ['p50_box_14_1'])
assert.equal(chart.nodes.find(({ id }) => id === 'p50_box_0_1').conditionRef.nodeId, 'p49_box_18_0')
assert.equal(chart.nodes.find(({ id }) => id === 'p50_box_12_0').conditionRef.nodeId, 'p50_box_4_0')

console.log('PASS: Fuko Master’s eight-gain path, prank locations, menu retries and both title gates')
