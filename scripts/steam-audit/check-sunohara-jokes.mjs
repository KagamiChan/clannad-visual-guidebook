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
const scripts = new Map()
for (const key of ['0422', '0423', '0424', '2421', '3424']) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  const scene = parseScene(source, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
  scripts.set(key, source.split(/\r?\n/))
}
const cfg = (key) => scenes.get(key).cfg
const line = (key, at) => scripts.get(key)[at - 1].trim()
const labelLine = (key, label) => cfg(key).nodes[cfg(key).labels.get(label)].line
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

const withTomoyo = '＠２１日昼休み智代と過ごした'
const instruction = '＠春原登場指南１'
const penalty = '＠春原登場指南２'
const ends = { '0423': labelLine('0423', 'HIRU'), '0424': labelLine('0424', 'HIRU') }

// The condition records spending lunch together. Declining the earlier
// exchange and never seeing it both leave this flag unset.
reaches('2421', choice('2421', 346, 0), 744)
assert.ok(!reaches('2421', choice('2421', 346, 1), 405).includes(`${withTomoyo}=1`))
for (const answer of [0, 1]) assert.ok(reaches('2421', choice('2421', 744, answer), 1123).includes(`${withTomoyo}=1`))

const first = gate('0422', 113, `${withTomoyo}==1`)
reaches('0422', first.arms[0].entry, labelLine('0422', 'OMAEGA'))
reaches('0422', other(first), 141)
for (const answer of [0, 1, 2]) reaches('0422', choice('0422', 141, answer), 185)
assert.equal(line('0422', 185), `${instruction}=＠選択`)

const second = gate('0423', 241, `${withTomoyo}==1`)
reaches('0423', second.arms[0].entry, 262)
reaches('0423', other(second), 313)
for (const answer of [0, 1, 2]) reaches('0423', choice('0423', 262, answer), 306)
assert.equal(line('0423', 306), `${instruction}=＠選択`)
reaches('0423', node('0423', 308, 'goto').id, ends['0423'])

// Reacting and introducing himself have separate skits but both fall
// through to the introduction-style menu. The greeting jumps around it.
const repeated = gate('0423', 313, `${instruction}==0`, `${instruction}==1`, `${instruction}==2`)
reaches('0423', repeated.arms[0].entry, 353)
reaches('0423', repeated.arms[1].entry, 508)
reaches('0423', repeated.arms[2].entry, 508)
for (const answer of [0, 1, 2]) {
  assert.ok(reaches('0423', choice('0423', 353, answer), ends['0423']).includes(`${penalty}=＠選択`))
  assert.ok(reaches('0423', choice('0423', 508, answer), ends['0423']).includes(`${penalty}=＠選択+3`))
}

const third = gate('0424', 206, `${withTomoyo}==1`)
reaches('0424', third.arms[0].entry, 209)
reaches('0424', other(third), 402)
const reenacted = gate('0424', 209, `${instruction}==0`, `${instruction}==1`, `${instruction}==2`)
reaches('0424', reenacted.arms[0].entry, 249)
for (const arm of reenacted.arms.slice(1)) reaches('0424', arm.entry, ends['0424'])
for (const answer of [0, 1, 2]) assert.ok(reaches('0424', choice('0424', 249, answer), ends['0424']).includes(`${penalty}=＠選択`))
const recalled = gate('0424', 402, ...Array.from({ length: 6 }, (_, index) => `${penalty}==${index}`))
for (const arm of recalled.arms) reaches('0424', arm.entry, ends['0424'])

// Two introduction styles leave Kyou in the classroom. Her lunch dialogue
// reads that choice, then both versions reach the same bento offer.
assert.match(line('3424', 164), /^IF\(＠春原登場指南２==3 \|\|＠春原登場指南２==4\)/)
const withKyou = node('3424', 164, 'if')
reaches('3424', withKyou.arms[0].entry, 1483)
reaches('3424', other(withKyou), 1483)

function english(key, at) {
  const source = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8')
  return source.split(/\r?\n/)[at - 1].trim()
}
assert.match(english('2421', 1017), /select\('I guess so', 'Is that so'\)/)
assert.match(english('0423', 565), /React to finding me/)
assert.equal(english('0423', 808), english('0424', 670))
assert.match(english('0424', 670), /select\('Say it with water in your mouth'/)
assert.equal(english('3424', 408), 'goto_unless (intF[816] == 3 || intF[816] == 4) @4')

const chart = JSON.parse(fs.readFileSync('data/sections/events/25.json', 'utf8'))
const { menus } = JSON.parse(fs.readFileSync('data/menus/pages/25.json', 'utf8'))
const card = (id) => chart.nodes.find((item) => item.id === id)
for (const id of ['p25_box_2_1', 'p25_box_9_1']) {
  assert.deepEqual(card(id).conditionRef, { sectionId: 'public/13', nodeId: 'p13_box_14_0' })
  assert.ok(!menus.some(({ parentId }) => parentId === id))
}
function next(from, targets) {
  assert.deepEqual(chart.edges.filter((edge) => edge.from === from).map(({ to }) => to).sort(), targets.sort(), from)
}
for (const [from, to] of [
  ['p25_box_3_0', 'p25_box_4_0'], ['p25_box_3_1', 'p25_box_6_0'],
  ['p25_box_7_1', 'p25_box_14_1'], ['p25_box_7_2', 'p25_box_16_1'], ['p25_box_7_0', 'p25_box_16_1'],
  ['p25_box_10_0', 'p25_box_11_0'], ['p25_box_10_1', 'p25_return_3'],
  ['p25_box_12_1', 'p25_apr24_greeting'], ['p25_box_12_2', 'p25_return_3'], ['p25_box_12_0', 'p25_return_3'],
]) next(from, [to])
for (const [key, at, parent, exit, main] of [
  ['0423', 353, 'p25_box_14_1', 'p25_return_2', 'p18_box_16_0'],
  ['0424', 249, 'p25_apr24_greeting', 'p25_return_3', 'p21_box_5_1'],
]) {
  const menu = menus.find(({ parentId }) => parentId === parent)
  assert.equal(menu.scriptMenuId, `${key}:${at}`)
  assert.equal(menu.role, 'live-choice')
  assert.deepEqual(menu.choices.map(({ index, serial }) => [index, serial]), node(key, at, 'menu').menu.entries.map(({ index, serial }) => [index, serial]))
  next(parent, menu.choices.map(({ nodeId }) => nodeId))
  for (const { nodeId } of menu.choices) next(nodeId, [exit])
  assert.deepEqual(card(exit).jumps.map(({ target }) => target.nodeId), [main])
}

console.log('PASS: all three Sunohara joke scenes, both greeting menus, and both versions of Kyou’s lunch dialogue')
