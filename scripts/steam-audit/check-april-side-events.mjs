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
for (const key of ['0418', '0420', '2511', '3418', '9071']) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  scripts.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, name)
  scenes.set(key, { cfg: buildCfg(scene), scene })
}

const line = (key, at) => scripts.get(key)[at - 1].trim()
function node(key, at, kind) {
  const found = scenes.get(key).cfg.nodeAtLine.get(at)?.find((item) => item.kind === kind)
  assert.ok(found, `seen${key}.ss:${at} ${kind}`)
  return found
}
function walk(key, entry, stops) {
  const result = traverse({ scenes }, key, entry, { stopLines: new Set(stops) })
  assert.deepEqual(result.gaps, [], key)
  assert.equal(result.budgetExceeded, false, key)
  assert.deepEqual(result.menus, [], key)
  return result
}
function reaches(key, entry, at) {
  const result = walk(key, entry, [at])
  assert.deepEqual(result.terminals, [], key)
  assert.deepEqual(result.stopped.map(({ sceneKey, line: stop }) => [sceneKey, stop]), [[key, at]])
  return result
}
const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)

// The high-score display and the global high-score write are separate checks.
const combo = node('9071', 703, 'if')
assert.deepEqual(combo.arms.map(({ line: at }) => line('9071', at)), [
  'IF(64 <= ＠智代コンボヒット数){',
  'ELSEIF(＠智代コンボ最高ヒット数 == 0){',
  'ELSEIF(＠智代コンボ最高ヒット数 < ＠智代コンボヒット数){',
])
assert.equal(line('9071', 704), '@智代コンボヒット数パーフェクト')
assert.equal(line('9071', 712), '@智代コンボヒット数クローズ')
assert.equal(line('9071', 716), '@智代コンボヒット数ハイスコア')
for (const entry of [...combo.arms.map((arm) => arm.entry), combo.elseEntry]) reaches('9071', entry, 727)
assert.equal(line('9071', 727), 'IF(＠智代コンボ最高ヒット数 < ＠智代コンボヒット数){')
assert.equal(line('9071', 728), '＠智代コンボ最高ヒット数 = ＠智代コンボヒット数')
const globals = fs.readFileSync(path.join(dir, '_CL_sys01.inc'), 'utf8')
assert.match(globals, /^#DEFINE\s+＠智代コンボ最高ヒット数\s+G\[1010\]/m)

// Helping after finding the cat can award the orb once, after Misae's clear.
const cleared = node('2511', 1647, 'if')
assert.equal(line('2511', 1445), 'IF(＠２０日美佐枝の猫を見つけた==1){')
assert.deepEqual(cleared.arms.map(({ line: at }) => line('2511', at)), [
  'IF(＠美佐枝シナリオをクリアした==0){', 'ELSEIF(＠美佐枝シナリオをクリアした==1){',
])
reaches('2511', choice('2511', 1478, 0), 1647)
assert.ok(!reaches('2511', cleared.arms[0].entry, 1781).assignments.some(({ line: at }) => at === 1772))
reaches('2511', cleared.arms[1].entry, 1771)
const orb = node('2511', 1771, 'if')
assert.equal(line('2511', 1771), 'IF(＠美佐枝の光ゲットした==0){')
reaches('2511', orb.arms[0].entry, 1773)
assert.equal(line('2511', 1772), '＠美佐枝の光ゲットした=1')
assert.equal(line('2511', 1773), '＠光=＠光+1')

// Declining Sunohara's fortune is the common prerequisite of both menu forms.
for (const site of [363, 769]) {
  for (const index of [0, 1]) {
    let entry = choice('3418', site, index)
    if (site === 363 && index === 0) {
      const first = reaches('3418', entry, 569)
      assert.deepEqual(first.assignments.filter(({ line: at }) => line('3418', at).startsWith('＠選択=')), [])
      assert.equal(line('3418', 569), 'IF(＠選択==1){')
      entry = node('3418', 569, 'if').after
    }
    const result = walk('3418', entry, [])
    assert.ok(result.terminals.length > 0)
    assert.ok(result.terminals.every(({ kind }) => kind === 'return'))
    assert.equal(result.assignments.some(({ line: at }) => [757, 1150].includes(at)), index === 1)
  }
}
const evening = node('0418', 771, 'if')
assert.equal(line('0418', 875), 'ELSEIF(＠春原占い初体験==0){')
reaches('0418', evening.arms[0].entry, 994)
reaches('0418', evening.arms[1].entry, 983)
assert.equal(line('0418', 983), '＠１８日春原ゲームブックした=1')

const diversion = node('0420', 142, 'if')
assert.equal(line('0420', 142), 'IF(＠１８日に美佐枝にアドバイスした==1){')
reaches('0420', diversion.arms[0].entry, 145)
assert.equal(node('0420', 145, 'farcall').scene, '7500')
reaches('0420', node('0420', 145, 'farcall').succ[0], 310)
reaches('0420', diversion.after, 274)
const book = node('0420', 274, 'if')
assert.equal(line('0420', 274), 'IF(＠１８日春原ゲームブックした==1){')
reaches('0420', book.arms[0].entry, 279)
reaches('0420', book.after, 310)
reaches('0420', choice('0420', 279, 0), 310)
reaches('0420', choice('0420', 279, 1), 291)
assert.equal(node('0420', 291, 'farcall').scene, '0555')
reaches('0420', node('0420', 291, 'farcall').succ[0], 310)

for (const [key, checks] of [
  ['0420', [[308, 'farcall (7500, 0)'], [722, 'farcall (555)']]],
  ['2511', [[4825, '!intG[31]'], [4826, 'intG[31] = 1']]],
  ['9071', [[402, '64 <= intF[1123]'], [407, '!intG[1010]'], [421, 'intG[1010] = intF[1123]']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: Tomoyo’s global record, Misae’s one-time light, and the April 20 gamebook gate')
