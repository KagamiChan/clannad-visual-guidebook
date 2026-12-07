import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const auditDir = process.argv[2]
const dir = process.env.CLANNAD_SS_DIR
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const scripts = new Map()
const scenes = new Map()
for (const key of ['0414', '0415', '0418', '1418', '3415', '3418']) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  scripts.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const line = (key, number) => scripts.get(key)[number - 1].trim()
function node(key, number, kind) {
  const parsed = scenes.get(key).cfg.nodeAtLine.get(number)?.find((item) => item.kind === kind)
  assert.ok(parsed, `seen${key}.ss:${number} ${kind}`)
  return parsed
}
function walk(key, entry, stops = []) {
  const result = traverse({ scenes }, key, entry, { stopLines: new Set(stops) })
  assert.deepEqual(result.gaps, [])
  assert.equal(result.budgetExceeded, false)
  return result
}
function reaches(key, entry, expected, stops = [expected]) {
  const result = walk(key, entry, stops)
  assert.deepEqual(result.terminals, [])
  assert.deepEqual(result.menus, [])
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, expected]])
  return result
}
const choice = (key, site, index) => dispatchEntry(node(key, site, 'menu'), index)

// The recording attempt unlocks the second menu only after the April 15
// complaint has initialized the global counter.
const recorded = '＠オリジナルラップを歌った'
const advanced = '＠新ラップ言った'
const counter = '＠ラップ回数'
const unlock = node('0414', 720, 'if')
assert.equal(line('0414', 720), `IF(${counter}>0){`)
assert.equal(line('0414', 776), `ELSEIF(${counter}==0){`)
reaches('0414', choice('0414', 697, 0), 720, [720, 810])
const untouched = reaches('0414', choice('0414', 697, 1), 810, [720, 810])
assert.ok(!untouched.assignments.some(({ line: at }) => at === 793))
reaches('0414', unlock.arms[0].entry, 722)
const firstAttempt = reaches('0414', unlock.arms[1].entry, 810, [722, 810])
assert.equal(line('0414', 793), `${recorded}=1`)
assert.ok(firstAttempt.assignments.some(({ line: at }) => at === 793))
for (const index of [0, 1]) {
  const attempt = reaches('0414', choice('0414', 722, index), 810)
  assert.ok(attempt.assignments.some(({ line: at }) => at === 793))
  assert.equal(attempt.assignments.some(({ line: at }) => at === 772), index === 1)
}
assert.equal(line('0414', 772), `${advanced}=1`)
assert.equal(node('0414', 810, 'jump').scene, '0415')
const complaint = node('0415', 176, 'if')
const progress = node('0415', 308, 'if')
assert.equal(line('0415', 176), `IF(${recorded}==1){`)
assert.equal(line('0415', 844), `ELSEIF(${recorded}==0){`)
reaches('0415', complaint.arms[0].entry, 308)
assert.equal(line('0415', 308), `IF(${advanced}==0){`)
assert.equal(line('0415', 318), `ELSEIF(${advanced}==1){`)
reaches('0415', progress.arms[0].entry, 313)
assert.equal(line('0415', 313), `IF(${counter}==0){`)
reaches('0415', node('0415', 313, 'if').arms[0].entry, 314)
assert.equal(line('0415', 314), `${counter}=1`)
reaches('0415', progress.arms[1].entry, 367)
assert.equal(line('0415', 367), `${counter}=${counter}+1`)
assert.equal(line('0415', 369), `IF(${counter}==8){`)
assert.equal(line('0415', 370), `${counter}=1`)

// April 18's fortune-telling scene is the same returning call for either
// outcome of the April 15 apology, with two menu variants inside it.
const fortune = '＠占いで明日は遅刻'
for (const index of [0, 1]) {
  const answer = reaches('3415', choice('3415', 135, index), 374)
  assert.equal(answer.assignments.some(({ line: at }) => line('3415', at) === `${fortune}=1`), index === 0)
}
const fortuneGate = node('3418', 349, 'if')
assert.match(line('3418', 349), /^IF\(＠占いで明日は遅刻==1\)/)
reaches('3418', fortuneGate.arms[0].entry, 363)
reaches('3418', fortuneGate.elseEntry, 769)
assert.deepEqual(
  fs.readdirSync(dir).filter((name) => /^seen\d+\.ss$/i.test(name))
    .filter((name) => /^\s*FARCALL\(seen3418\)\s*$/m.test(fs.readFileSync(path.join(dir, name), 'utf8'))),
  ['seen0418.ss'],
)
const call = node('0418', 238, 'farcall')
assert.deepEqual([call.scene, call.label], ['3418', 'Z00'])
for (const site of [363, 769]) {
  for (const index of [0, 1]) {
    const result = walk('3418', choice('3418', site, index))
    assert.deepEqual(result.menus, [])
    assert.ok(result.terminals.length > 0)
    assert.ok(result.terminals.every(({ kind, line }) => kind === 'return' && [938, 1291, 1495].includes(line)))
  }
}
reaches('0418', call.succ[0], 341)
const knewFuko = node('0418', 341, 'if')
assert.equal(line('0418', 341), 'IF(＠１７日風子からナイフを奪った==1){')
const fukoMenu = walk('0418', knewFuko.arms[0].entry)
assert.deepEqual(fukoMenu.menus.map(({ sceneKey, line }) => [sceneKey, line]), [['1418', 57]])
reaches('0418', knewFuko.after, 364)

for (const [section, checks] of [
  ['public/1', [
    ['p1_box_8_0', 'p1_box_9_0'], ['p1_box_8_1', 'p1_box_13_0'],
    ['p1_box_10_0', 'p1_box_11_0'], ['p1_box_10_1', 'p1_box_13_0'],
  ]],
  ['public/7', [
    ['p7_box_10_0', 'p7_box_11_0'], ['p7_box_10_1', 'p7_box_11_0'],
    ['p7_box_10_2', 'p7_box_11_0'], ['p7_box_10_3', 'p7_box_11_0'],
    ['p7_box_12_0', 'p7_box_13_0'], ['p7_box_12_1', 'p7_box_15_0'],
  ]],
]) {
  const chart = JSON.parse(fs.readFileSync(`data/sections/${section}.json`, 'utf8'))
  for (const [card, target] of checks) {
    assert.deepEqual(chart.edges.filter(({ from }) => from === card).map(({ to }) => to), [target])
  }
}

for (const [key, checks] of [
  ['0414', [[2131, 'intG[20] > 0'], [2240, 'intF[801] = 1'], [2272, 'intF[803] = 1']]],
  ['0415', [[524, 'intF[803] == 1'], [932, 'intG[20] = 1'], [1071, 'intG[20] = intG[20] + 1'], [1072, 'intG[20] == 8'], [1073, 'intG[20] = 1']]],
  ['0418', [[681, 'farcall (3418)']]],
  ['3418', [[3020, 'rtl'], [4087, 'rtl'], [4637, 'rtl']]],
]) {
  const lines = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, expected] of checks) assert.ok(lines[at - 1]?.includes(expected), `SEEN${key}.org:${at}`)
}

console.log('PASS: prologue recording unlock and rotation, and both April 18 fortune menus returning to their caller')
