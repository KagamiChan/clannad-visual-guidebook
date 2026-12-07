import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const source = fs.readFileSync(path.join(dir, 'seen7400.ss'), 'utf8')
const lines = source.split(/\r?\n/)
const scene = parseScene(source, 'seen7400.ss')
const cfg = buildCfg(scene)
const model = { scenes: new Map([['7400', { scene, cfg }]]) }
const line = (at) => lines[at - 1].trim()

const leftKyou = '＠杏離脱'
const metNagisa = '＠１５日放課後、渚と会った'
const council = '＠１７日智代が生徒会を目指していることを知った'
const leftTomoyo = '＠２４日智代シナリオ離脱'
const metFuko = '＠風子と知り合った'
const leftNagisa = '＠２１日風邪引かせたまま離脱'
const nagisaSpell = '＠２３日おまじないで渚に話しかけられた'
const predicates = new Map([
  [358, [`${leftKyou}==1`]],
  [661, [`(${metNagisa}==0)&&((${council}==0)||(${leftTomoyo}==1))&&(${metFuko}==0)`]],
  [670, [`${metNagisa}==1`, `${metNagisa}==0`]],
  [673, [`(${leftNagisa}==1)&&(${nagisaSpell}==0)`]],
  [1068, [`(${council}==1)&&(${leftTomoyo}==0)`, `(${council}==0)||(${leftTomoyo}==1)`]],
  [1401, [`${metFuko}==1`, `${metFuko}==0`]],
])
for (const [at, conditions] of predicates) {
  const guard = cfg.nodeAtLine.get(at).find((node) => node.kind === 'if')
  assert.deepEqual(guard.arms.map(({ line: at }) => line(at).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), conditions)
}
const english = fs.readFileSync(path.join(auditDir, 'english', 'SEEN7400.org'), 'utf8').split(/\r?\n/)
for (const [at, fragment] of [
  [1094, 'intF[307] == 1'],
  [2138, '(intF[2] == 0) && ((intF[208] == 0) || (intF[218] == 1)) && (intF[128] == 0)'],
  [2149, '(intF[10] == 1) && (intF[507] == 0)'],
  [3367, '(intF[208] == 1) && (intF[218] == 0)'],
  [4538, 'intF[128] == 1'],
  [5745, 'goto'], [5758, 'goto'],
]) assert.ok(english[at - 1].includes(fragment), `SEEN7400.org:${at}`)

const outcomes = new Map([
  [352, 'kyou'], [654, 'ryou'], [1058, 'nagisa'], [1391, 'tomoyo'], [1701, 'fuko'],
  [363, 'retry'], [1801, 'retry'], [1811, 'retry'],
])
for (const [at, value] of [[352, 0], [654, 1], [1058, 2], [1391, 4], [1701, 3]]) {
  assert.equal(line(at), `＠偽彼女=${value}`)
  const assignment = cfg.nodeAtLine.get(at).find((node) => node.assignment)
  const continuation = traverse(model, '7400', assignment.succ[0], { stopLines: new Set([1854]) })
  assert.deepEqual(continuation.gaps, [])
  assert.deepEqual(continuation.menus, [])
  assert.deepEqual(continuation.terminals, [])
  assert.deepEqual(continuation.stopped.map(({ line: at }) => at), [1854])
}
assert.equal(line(1854), '＠日付日=25')
for (const at of [363, 1801, 1811]) assert.equal(line(at), 'GOTO #KOIBITOERABI')
const stopLines = new Set([...predicates.keys(), ...outcomes.keys()])
const start = cfg.nodeAtLine.get(183).find((node) => node.kind === 'menu').id

function gamePaths(entry, flags, history = []) {
  const trace = traverse(model, '7400', entry, { stopLines })
  assert.deepEqual(trace.gaps, [], JSON.stringify(history))
  assert.deepEqual(trace.terminals, [], JSON.stringify(history))
  assert.equal(trace.budgetExceeded, false)
  const hits = [...trace.stopped, ...trace.menus]
  assert.equal(hits.length, 1, JSON.stringify(history))
  const { node } = hits[0]
  if (outcomes.has(node.line)) return [{ history, outcome: outcomes.get(node.line) }]
  if (node.kind === 'menu') {
    return node.menu.entries.flatMap(({ index }) => gamePaths(
      dispatchEntry(node, index), flags, [...history, [node.line, index]],
    ))
  }
  const [kyouLeft, nagisaMet, councilKnown, tomoyoLeft, fukoMet, nagisaLeft, spokeToNagisa] = flags
  const guards = {
    358: kyouLeft,
    661: !nagisaMet && (!councilKnown || tomoyoLeft) && !fukoMet,
    670: nagisaMet,
    673: nagisaLeft && !spokeToNagisa,
    1068: councilKnown && !tomoyoLeft,
    1401: fukoMet,
  }
  assert.ok(Object.hasOwn(guards, node.line))
  const next = guards[node.line] ? node.arms[0].entry : (node.arms[1]?.entry ?? node.after)
  return gamePaths(next, flags, history)
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const chart = readJson('data/sections/events/39.json')
const nodes = new Map(chart.nodes.map((node) => [node.id, node]))
const menus = new Map(readJson('data/menus/pages/39.json').menus
  .filter(({ role }) => role === 'live-choice').map((menu) => [menu.parentId, menu]))
const chartOutcomes = new Map([
  ['p39_box_4_1', 'kyou'], ['p39_box_6_1', 'ryou'], ['p39_box_12_0', 'nagisa'],
  ['p39_box_17_0', 'tomoyo'], ['p39_box_22_0', 'fuko'],
])
function guidePaths(id, flags, history = []) {
  const node = nodes.get(id)
  const next = chart.edges.filter(({ from }) => from === id).map(({ to }) => to)
  if (next.length === 0) {
    assert.equal(node.jumps.length, 1, id)
    const target = node.jumps[0].target.nodeId
    if (target === 'p39_box_0_1') return [{ history, outcome: 'retry' }]
    assert.equal(target, 'p38_box_1_0')
    assert.ok(chartOutcomes.has(id), id)
    return [{ history, outcome: chartOutcomes.get(id) }]
  }
  const menu = menus.get(id)
  if (menu) {
    assert.deepEqual(next.sort(), menu.choices.map(({ nodeId }) => nodeId).sort(), id)
    return menu.choices.flatMap(({ index, nodeId }) => guidePaths(
      nodeId, flags, [...history, [menu.menuLine, index]],
    ))
  }
  if (next.length === 1) return guidePaths(next[0], flags, history)
  const [kyouLeft, nagisaMet, councilKnown, tomoyoLeft, fukoMet, nagisaLeft, spokeToNagisa] = flags
  const tomoyoAvailable = councilKnown && !tomoyoLeft
  const states = {
    p39_box_2_1: nagisaMet ? 'p39_box_3_2' : 'p39_box_3_3',
    p39_box_4_0: kyouLeft ? 'p39_box_5_0' : 'p39_box_5_1',
    p39_box_6_2: nagisaLeft ? 'p39_box_7_0' : 'p39_box_7_1',
    p39_box_8_0: spokeToNagisa ? 'p39_box_9_1' : 'p39_box_9_0',
    p39_box_13_0: tomoyoAvailable ? 'p39_box_14_1' : 'p39_box_14_0',
    p39_box_13_1: tomoyoAvailable || fukoMet ? 'p39_box_14_2' : 'p39_box_14_3',
    p39_box_18_0: fukoMet ? 'p39_box_19_1' : 'p39_box_19_0',
  }
  assert.ok(next.includes(states[id]), id)
  return guidePaths(states[id], flags, history)
}

const order = (paths) => paths.map((item) => JSON.stringify(item)).sort()
for (let mask = 0; mask < 128; mask++) {
  const flags = Array.from({ length: 7 }, (_, bit) => Boolean(mask & (1 << bit)))
  assert.deepEqual(order(guidePaths('p39_box_0_1', flags)), order(gamePaths(start, flags)),
    `candidate flags ${flags.map(Number).join('')}`)
}
console.log('PASS: all 128 seeded fake-girlfriend states, including offered candidates, scenes and retries')
