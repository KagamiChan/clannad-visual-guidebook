import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const source = new Map()
const scenes = new Map()
for (const key of ['0418', '0420', '0421', '0422', '0424', '7100', '5421', '5422', '6418', '6421', '7500', '1004', '1005', '1006', '1008', '1428', '1009']) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, name), 'utf8')
  source.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}

const line = (key, number) => source.get(key)[number - 1].trim()
const node = (key, number, kind) => {
  const match = scenes.get(key).cfg.nodeAtLine.get(number)?.find((node) => node.kind === kind)
  assert.ok(match, `${key}:${number} ${kind}`)
  return match
}
const walk = (scene, entry, stopLines) => traverse({ scenes }, scene, entry, { stopLines: new Set(stopLines) })

// The April 21 morning flag comes from Nagisa's April 18 scene. Fuko's
// acquaintance is checked later, after the alternate mornings have rejoined.
assert.match(line('6418', 1252), /^＠１８日朋也がバスケ部だったことを知る=1$/)
assert.match(line('0421', 22), /^IF\(＠１８日朋也がバスケ部だったことを知る==1\)/)
const morningCall = node('0421', 24, 'farcall')
assert.deepEqual([morningCall.scene, morningCall.label], ['6421', 'Z00'])
const morning = node('0421', 22, 'if')
const nagisaMorning = walk('0421', morning.arms[0].entry, [104, 169])
assert.ok(nagisaMorning.stopped.some(({ sceneKey, line }) => sceneKey === '6421' && line === 104))
const commonMorning = walk('0421', morning.after, [59, 169])
assert.deepEqual(commonMorning.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [['0421', 59]])
assert.match(line('0421', 169), /^IF\(＠風子と知り合った==1\)/)
assert.match(line('0421', 171), /^FARCALL\(seen1421\)/)

function reaches(key, entry, candidates, expected) {
  const result = walk(key, entry, candidates)
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [expected])
  assert.deepEqual(result.gaps, [])
  assert.deepEqual(result.menus, [])
  assert.deepEqual(result.terminals, [])
  return result.assignments.map(({ sceneKey, line: at }) => line(sceneKey, at))
}

// April 20: the common dorm branch reads the April 18 conversation flag.
assert.match(line('0418', 604), /^IF\(\(＠１５日に美佐枝にアドバイスした==1\)&&\(＠１７日に美佐枝にアドバイスした==1\)\)/)
assert.equal(line('0418', 728), '＠１８日に美佐枝にアドバイスした=1')
const advice = node('0420', 142, 'if')
assert.equal(line('0420', 142), 'IF(＠１８日に美佐枝にアドバイスした==1){')
assert.equal(node('0420', 76, 'goto').label, 'RYOU')
const stranger = node('0420', 115, 'menu')
reaches('0420', dispatchEntry(stranger, 1), [142], ['0420', 142])
const yoshino = node('0420', 125, 'if')
assert.equal(line('0420', 125), 'IF(＠芳野に学生編で出会った==0){')
reaches('0420', yoshino.arms[0].entry, [142, 310], ['0420', 142])
reaches('0420', yoshino.after, [142, 310], ['0420', 310])
for (const [menu, answer, returns, helped] of [[56, 0, 64, false], [270, 1, 306, false], [270, 0, 1277, true]]) {
  const writes = reaches('7100', dispatchEntry(node('7100', menu, 'menu'), answer), [64, 306, 1277], ['7100', returns])
  assert.equal(writes.includes('＠芳野に学生編で出会った=1'), helped)
}
const visit = node('0420', 145, 'farcall')
assert.deepEqual([visit.scene, visit.label], ['7500', 'Z00'])
reaches('0420', advice.arms[0].entry, [626], ['7500', 626])
const leaveRoom = node('7500', 626, 'menu')
const askAgain = '＠また美佐枝さんの部屋に来ることにした'
for (const answer of [0, 1]) {
  const writes = reaches('7500', dispatchEntry(leaveRoom, answer), [788], ['7500', 788])
  assert.equal(writes.includes(`${askAgain}=1`), answer === 0)
  assert.ok(writes.includes('＠２０日美佐枝の猫を見つけた=1'))
}

// April 21: a skipped or declined request leaves the return flag at zero.
// On the common evening, Yukine's prompt takes priority over Tomoyo's.
assert.match(line('0421', 499), /^ELSEIF\(＠また美佐枝さんの部屋に来ることにした==1\)/)
assert.match(line('0421', 503), /^IF\(\(＠有紀寧と会った==1\)&&\(＠有紀寧と話をした==1\)\)/)
assert.match(line('0421', 525), /^IF\(＠２１日昼休み智代と過ごした==1\)/)
assert.match(line('0421', 546), /^ELSEIF\(＠２１日昼休み智代と過ごした==0\)/)
const decide = node('0421', 495, 'if')
assert.equal(line('0421', 495), `IF(${askAgain}==0){`)
const withYukine = node('0421', 503, 'if')
const withTomoyo = node('0421', 525, 'if')
const eveningStops = [508, 530, 519, 541, 550, 725]
reaches('0421', decide.arms[0].entry, eveningStops, ['0421', 725])
reaches('0421', decide.arms[1].entry, [503], ['0421', 503])
reaches('0421', withYukine.arms[0].entry, eveningStops, ['0421', 508])
reaches('0421', withYukine.arms[1].entry, [525], ['0421', 525])
reaches('0421', withTomoyo.arms[0].entry, eveningStops, ['0421', 530])
reaches('0421', withTomoyo.arms[1].entry, eveningStops, ['0421', 550])
for (const [at, accept] of [[508, 519], [530, 541]]) {
  const prompt = node('0421', at, 'menu')
  reaches('0421', dispatchEntry(prompt, 0), eveningStops, ['0421', 725])
  reaches('0421', dispatchEntry(prompt, 1), eveningStops, ['0421', accept])
}
assert.ok(scenes.get('7500').cfg.labels.has('Z01'))
for (const at of [519, 541, 550]) {
  const transfer = node('0421', at, 'jump')
  assert.deepEqual([transfer.scene, transfer.label], ['7500', 'Z01'])
}
const chart = JSON.parse(fs.readFileSync('data/sections/public/13.json', 'utf8'))
const outgoing = (id) => chart.edges.filter(({ from }) => from === id).map(({ to }) => to)
assert.deepEqual(outgoing('p13_box_2_0'), ['p13_box_3_0'])
assert.deepEqual(outgoing('p13_box_2_1'), ['p14_box_0_1'])
assert.deepEqual(outgoing('p14_box_13_1'), ['p14_box_14_1'])
assert.equal(chart.nodes.find(({ id }) => id === 'p14_box_14_1').jumps[0].target.nodeId, 'p26_box_0_0')
assert.deepEqual(outgoing('p14_box_11_0'), ['p14_box_12_0'])
assert.deepEqual(outgoing('p14_box_11_1'), ['p13_box_19_0'])
assert.deepEqual(outgoing('p14_box_13_0'), ['p14_box_14_0'])
assert.deepEqual(chart.nodes.find(({ id }) => id === 'p14_box_10_1').conditionRef, {
  sectionId: 'public/12', nodeId: 'p12_box_18_0',
})
const april20 = JSON.parse(fs.readFileSync('data/sections/public/12.json', 'utf8'))
for (const [from, to] of [
  ['p12_box_7_1', 'p12_box_16_1'], ['p12_box_9_1', 'p12_box_16_1'],
  ['p12_box_11_1', 'p12_box_16_1'], ['p12_box_13_1', 'p12_box_16_1'],
  ['p12_box_13_0', 'p12_box_15_0'], ['p12_box_17_0', 'p12_box_18_0'],
  ['p12_box_17_1', 'p12_box_18_1'],
]) {
  assert.deepEqual(april20.edges.filter((edge) => edge.from === from).map((edge) => edge.to), [to], from)
}

const auditDir = process.argv[2]
assert.ok(auditDir, 'Pass the local audit directory')
for (const [key, coordinates] of [
  ['0420', [[308, 'farcall (7500, 0)']]],
  ['0421', [[1324, 'jump (7500, 1)'], [1352, 'jump (7500, 1)'], [1362, 'jump (7500, 1)']]],
  ['7500', [[2044, "select('Ask whether I can come again', 'Don\\'t come again')"]]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, expected] of coordinates) assert.equal(english[at - 1].trim(), expected)
}

// Running from Mei rejoins the ordinary afternoon. If the April 22 encounter
// was Sunohara's first meeting with Yukine, it sets the meeting flag and
// skips the follow-up menu that can set the refusal flag.
const mei = node('0424', 989, 'menu')
for (const [index, expected] of [[0, 1101], [1, 1040]]) {
  const continuation = walk('0424', dispatchEntry(mei, index), [1040, 1101])
  assert.deepEqual(continuation.stopped.map(({ line }) => line), [expected])
  assert.deepEqual(continuation.gaps, [])
}
assert.equal(node('0424', 1040, 'jump').scene, '7400')
assert.match(line('0422', 299), /^ELSEIF\(＠春原と有紀寧出会った==0\)/)
assert.equal(node('0422', 301, 'farcall').scene, '5421')
assert.match(line('5421', 675), /^＠春原と有紀寧出会った=1$/)
assert.match(line('5422', 167), /^＠２２日有紀寧に会いにいくのをやめた=1$/)
assert.match(line('0424', 1101), /^IF\(\(＠春原と有紀寧出会った==1\)&&\(＠２２日有紀寧に会いにいくのをやめた==0\)\)/)
assert.equal(node('0424', 1105, 'jump').scene, '5424')
assert.match(line('0424', 1137), /^IF\(＠２３日ジュースを買いにいった==1\)/)
const yukineGate = node('0424', 1101, 'if')
const hallwayGate = node('0424', 1137, 'if')
for (const [entry, expected] of [
  [yukineGate.arms[0].entry, 1105], [yukineGate.arms[1].entry, 1137],
  [hallwayGate.arms[0].entry, 1150], [hallwayGate.after, 1422],
]) {
  const trace = walk('0424', entry, [1105, 1137, 1150, 1422])
  assert.deepEqual(trace.stopped.map(({ line }) => line), [expected])
  assert.deepEqual(trace.gaps, [])
  assert.deepEqual(trace.menus, [])
  assert.deepEqual(trace.terminals, [])
}
node('0424', 1150, 'menu')
node('0424', 1422, 'menu')
const meiChart = JSON.parse(fs.readFileSync('data/sections/public/21.json', 'utf8'))
for (const [id, target] of [
  ['p22_box_8_0', 'p22_box_9_0'], ['p22_box_8_1', 'p22_box_10_0'],
  ['p22_box_11_1', 'p22_box_15_0'], ['p22_box_13_0', 'p22_box_14_0'], ['p22_box_13_1', 'p22_box_15_0'],
  ['p22_box_16_0', 'p22_box_17_0'], ['p22_box_16_1', 'p21_box_11_0'],
]) {
  assert.deepEqual(meiChart.edges.filter(({ from }) => from === id).map(({ to }) => to), [target], id)
}
assert.equal(meiChart.nodes.find(({ id }) => id === 'p22_box_14_0').jumps[0].target.nodeId, 'p31_box_0_0')

// The 24th, 26th and 28th flags are written at menu entry. The 25th
// selection requires the 24th menu, so it cannot rescue a missed 24th.
assert.match(line('1004', 289), /^＠２４日は悪戯をした=1$/)
node('1004', 292, 'menu')
assert.match(line('1005', 85), /^IF\(＠２４日は悪戯をした==0\)/)
node('1005', 107, 'return')
assert.match(line('1005', 121), /^＠２５日は悪戯をした=1$/)
assert.match(line('1006', 7), /^IF\(\(＠２４日は悪戯をした==0\)&&\(＠２５日は悪戯をした==0\)\)/)
assert.match(line('1006', 48), /^＠２６日は悪戯をした=1$/)
node('1006', 52, 'menu')
assert.match(line('1428', 3217), /^IF\(＠２６日は悪戯をした==1\)/)
node('1428', 3219, 'menu')
assert.match(line('1008', 17), /^＠２８日は悪戯をした=1$/)
node('1008', 21, 'menu')
assert.match(line('1009', 15), /^IF\(＠２８日は悪戯をした==0\)/)
assert.match(line('1009', 19), /^GOTO #SANAEPAN$/)

console.log('PASS: April 20–21 Misae entry, April 21 morning, April 24 Mei and Yukine paths, and Fuko’s later prank-menu prerequisites')
