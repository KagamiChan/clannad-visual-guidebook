import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

function loadScene(key, lines) {
  const filename = `seen${key}.ss`
  const text = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, filename), 'utf8')
  const scene = parseScene(text, filename)
  const cfg = buildCfg(scene)
  const model = { scenes: new Map([[key, { scene, cfg }]]) }
  const stopLines = new Set(lines)
  const source = text.split(/\r?\n/)
  return {
    source,
    menuAt: (line) => cfg.menuNodes.find((menu) => menu.line === line),
    nodeAt: (line, kind) => cfg.nodeAtLine.get(line)?.find((node) => kind === undefined || node.kind === kind),
    assignmentAt: (line) => cfg.nodeAtLine.get(line).find(({ assignment }) => assignment)?.assignment,
    walk(entry) {
      const trace = traverse(model, key, entry, { stopLines })
      const stops = [...trace.stopped, ...trace.menus].map((item) => item.node)
      assert.deepEqual(trace.gaps, [], `${filename} from ${cfg.nodes[entry]?.line}`)
      assert.deepEqual(trace.terminals, [], `${filename} before the next verified point`)
      assert.equal(stops.length, 1, `${filename} ambiguous stops from ${cfg.nodes[entry]?.line}`)
      return { stop: stops[0], assignments: trace.assignments.map(({ assignment }) => assignment) }
    },
  }
}

function chartPaths(page, sectionId, start, state, decide) {
  const section = read(`data/sections/${sectionId}.json`)
  const nodes = new Map(section.nodes.map((node) => [node.id, node]))
  const menus = new Map(read(`data/menus/pages/${page}.json`).menus
    .filter((menu) => menu.role === 'live-choice').map((menu) => [menu.parentId, menu]))

  function visit(id, history) {
    const node = nodes.get(id)
    const next = section.edges.filter(({ from }) => from === id).map(({ to }) => to)
    if (node.kind === 'quit' || (next.length === 0 && node.jumps.length > 0)) return [{ history, outcome: id }]
    const menu = menus.get(id)
    if (menu) {
      assert.deepEqual([...next].sort(), menu.choices.map(({ nodeId }) => nodeId).sort(), id)
      return menu.choices.flatMap(({ index, nodeId }) => visit(nodeId, [...history, [menu.menuLine, index]]))
    }
    if (next.length === 1) return visit(next[0], history)
    const target = decide(id, state)
    assert.ok(next.includes(target), `${id} -> ${target}`)
    return visit(target, history)
  }
  return visit(start, [])
}

const order = (items) => items.map((item) => JSON.stringify(item)).sort()
const append = (history, menu, index) => [...history, [menu.line, index]]

// P32: Fuko's encounter rejoins the independent priority check. Each
// main encounter returns from the same scene and only the shown flags
// carry into the next day's storeroom choices.
const spellOutcomes = new Map([
  [648, 'p32_box_7_0'], [752, 'p32_box_10_1'], [756, 'p32_box_12_0'], [1012, 'p32_box_12_1'],
])
const spell = loadScene('5423', [474, 519, 521, 596, 1069, ...spellOutcomes.keys()])
const spellMenu = spell.menuAt(438)
assert.equal(spell.walk(dispatchEntry(spellMenu, 1)).stop.line, 474)
assert.equal(spell.walk(dispatchEntry(spellMenu, 0)).stop.line, 519)
const fuko = spell.nodeAt(519, 'if')
assert.equal(spell.source[518].trim(), 'IF(＠風子と知り合った==1){')
const cameo = spell.walk(fuko.arms[0].entry).stop
assert.equal(cameo.line, 521)
assert.equal(spell.walk(cameo.succ[0]).stop.line, 596)
assert.equal(spell.walk(fuko.arms[1].entry).stop.line, 596)
const priority = spell.nodeAt(596, 'if')
assert.deepEqual(priority.arms.map(({ line }) => spell.source[line - 1].trim()), [
  'IF((＠１８日智代を助けた==1)&&(＠２２日智代シナリオ離脱しなかった==0)){',
  'ELSEIF(＠１５日放課後、渚と会った==1){',
  'ELSEIF(＠１８日に美佐枝にアドバイスした==1){',
  'ELSEIF(((＠１８日智代を助けた==0)||(＠２２日智代シナリオ離脱しなかった==1))&&(＠１５日放課後、渚と会った==0)&&(＠１８日に美佐枝にアドバイスした==0)){',
])
for (const [site, flag] of [
  [648, '＠２３日おまじないで智代に話しかけられた'],
  [752, '＠２３日おまじないで渚に話しかけられた'],
  [1012, '＠２３日おまじないで藤林姉妹に話しかけられた'],
]) {
  assert.equal(spell.source[site - 1].trim(), `${flag}=1`)
}
const spellChart = read('data/sections/events/32.json')
const outgoingSpell = (id) => spellChart.edges.filter(({ from }) => from === id).map(({ to }) => to)
assert.deepEqual(outgoingSpell('p32_box_1_0'), ['p32_box_2_0'])
assert.deepEqual(outgoingSpell('p32_box_2_0'), ['p32_box_3_0'])
assert.deepEqual(outgoingSpell('p32_box_1_1'), ['p32_box_3_0'])
for (let mask = 0; mask < 32; mask++) {
  const state = Array.from({ length: 5 }, (_, bit) => Boolean(mask & (1 << bit)))
  const [metFuko, helpedTomoyo, keptTomoyo, metNagisa, helpedMisae] = state
  const branch = [helpedTomoyo && !keptTomoyo, metNagisa, helpedMisae, true].findIndex(Boolean)
  const expected = spell.walk(priority.arms[branch].entry).stop
  assert.equal(spell.walk(expected.succ[0]).stop.line, 1069)
  const branches = {
    p32_box_0_1: metFuko ? 'p32_box_1_0' : 'p32_box_1_1',
    p32_box_3_0: helpedTomoyo ? 'p32_box_4_0' : 'p32_box_4_1',
    p32_box_5_0: keptTomoyo ? 'p32_box_6_1' : 'p32_box_6_0',
    p32_box_8_0: metNagisa ? 'p32_box_9_1' : 'p32_box_9_0',
    p32_box_10_0: helpedMisae ? 'p32_box_11_0' : 'p32_box_11_1',
  }
  assert.deepEqual(chartPaths(32, 'events/32', 'p32_box_0_1', state, (id) => branches[id]), [
    { history: [], outcome: spellOutcomes.get(expected.line) },
  ], `spell flags ${state.map(Number).join('')}`)
}
console.log('PASS: all 32 seeded spell states, including the independent Fuko encounter and main encounter priority')

const gymOutcomes = new Map([
  [354, 'p33_box_2_1'], [589, 'p33_box_8_0'], [887, 'p33_box_8_1'],
  [1292, 'p33_box_24_0'], [1386, 'p33_box_18_0'], [1889, 'p33_box_26_1'], [2168, 'p33_box_26_0'],
])
const gymGuards = [579, 587, 1281, 1367, 1375, 1724, 1887]
const gym = loadScene('5424', [...gymGuards, ...gymOutcomes.keys(), 2508])
const gymFlags = [
  '＠１５日放課後、渚と会った', '＠２３日おまじないで渚に話しかけられた', '＠秋生早苗に会った',
  '＠風子と知り合った', '＠１８日智代を助けた', '＠２３日おまじないで智代に話しかけられた',
  '＠２３日おまじないで藤林姉妹に話しかけられた', '＠杏の覚悟しな',
]

function gymCondition(line, flags) {
  const condition = gym.source[line - 1].trim().match(/^(?:IF|ELSEIF)\((.+)\)\s*\{/)[1]
  // These storeroom guards are equalities or an OR of two equalities.
  return condition.split('||').some((term) => {
    const [, flag, value] = term.replace(/[()]/g, '').match(/^(＠.+)==([01])$/)
    assert.ok(flags.has(flag), flag)
    return flags.get(flag) === Number(value)
  })
}

function gymScriptPaths(node, flags, history) {
  if (node.kind === 'menu') {
    return node.menu.entries.flatMap(({ index }) => gymScriptPaths(
      gym.walk(dispatchEntry(node, index)).stop, flags, append(history, node, index),
    ))
  }
  if (gymOutcomes.has(node.line)) return [{ history, outcome: gymOutcomes.get(node.line) }]
  assert.equal(node.kind, 'if')
  const gate = node.arms.find((arm) => gymCondition(arm.line, flags))
  return gymScriptPaths(gym.walk(gate?.entry ?? node.elseEntry ?? node.after).stop, flags, history)
}

function decideGym(id, [metNagisa, nagisaSpell, metSanae, metFuko, helpedTomoyo, tomoyoSpell, sistersSpell, followedKyou]) {
  const branches = {
    p33_box_2_0: metNagisa ? 'p33_box_3_0' : 'p33_box_3_1',
    p33_box_6_0: nagisaSpell || metSanae ? 'p33_box_7_0' : 'p33_box_7_1',
    p33_box_8_2: metFuko ? 'p33_box_9_1' : 'p33_box_9_0',
    p33_box_12_0: helpedTomoyo ? 'p33_box_13_1' : 'p33_box_13_0',
    p33_box_16_0: tomoyoSpell ? 'p33_box_17_0' : 'p33_box_17_1',
    p33_box_21_0: sistersSpell ? 'p33_box_22_0' : 'p33_box_22_1',
    p33_box_23_0: followedKyou ? 'p33_box_25_1' : 'p33_box_25_0',
  }
  return branches[id]
}

const gymStates = 2 ** gymFlags.length
for (let mask = 0; mask < gymStates; mask++) {
  const state = gymFlags.map((_, bit) => (mask >> bit) & 1)
  const flags = new Map(gymFlags.map((key, i) => [key, state[i]]))
  const script = gymScriptPaths(gym.menuAt(344), flags, [])
  const chart = chartPaths(33, 'events/33', 'p33_box_0_1', state, decideGym)
  assert.deepEqual(order(chart), order(script), `storeroom flags ${state.join('')}`)
}
for (const at of gymOutcomes.keys()) {
  const exit = gym.walk(gym.nodeAt(at).succ[0]).stop
  assert.deepEqual([exit.line, exit.scene], [2508, '5425'])
}
console.log(`PASS: all available storeroom menus and results agree in ${gymStates} seeded flag combinations`)

const teacherOutcomes = new Map([[1094, 'p47_box_12_0'], [1170, 'p47_box_20_1'], [1371, 'p47_box_20_0']])
const teacher = loadScene('1503', [1232, 1385, ...teacherOutcomes.keys()])
const counterExpression = /^(__J\d+__)==(\d+)$/
const initialiseCounter = teacher.assignmentAt(1196)
assert.deepEqual(initialiseCounter, { var: initialiseCounter.var, op: 'set', value: 0 })
assert.deepEqual(teacher.assignmentAt(1306), initialiseCounter)
for (const [name, writeLine, readLine] of [['渚', 1094, 1475], ['朋也', 1170, 1485], ['春原', 1371, 1503]]) {
  assert.equal(teacher.source[writeLine - 1].trim(), `＠${name}が先生役=1`)
  assert.match(teacher.source[readLine - 1].trim(), new RegExp(`^(?:ELSE)?IF\\(＠${name}が先生役==1\\)`))
}

function teacherScriptPaths(node, count, history) {
  if (teacherOutcomes.has(node.line)) return [{ history, outcome: teacherOutcomes.get(node.line) }]
  if (node.kind === 'menu') {
    return node.menu.entries.flatMap(({ index }) => {
      const { stop, assignments } = teacher.walk(dispatchEntry(node, index))
      let nextCount = count
      for (const { var: variable, op, value } of assignments) {
        if (variable !== initialiseCounter.var) continue
        if (op === 'set') {
          nextCount = value
        } else {
          assert.equal(op, 'add')
          assert.ok(Number.isInteger(nextCount))
          nextCount += value
        }
      }
      return teacherScriptPaths(stop, nextCount, append(history, node, index))
    })
  }
  assert.equal(node.kind, 'if')
  const [, variable, limit] = node.arms[0].cond.match(counterExpression)
  assert.equal(variable, initialiseCounter.var)
  assert.ok(Number.isInteger(count))
  const entry = count === Number(limit) ? node.arms[0].entry : (node.elseEntry ?? node.after)
  return teacherScriptPaths(teacher.walk(entry).stop, count, history)
}

const teacherPaths = teacherScriptPaths(teacher.menuAt(1063), null, [])
assert.deepEqual(order(chartPaths(47, 'events/47', 'p47_box_0_1')), order(teacherPaths))
console.log(`PASS: all ${teacherPaths.length} teacher-selection paths, including both three-tie limits`)
