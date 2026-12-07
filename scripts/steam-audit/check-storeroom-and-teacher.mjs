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
    if (node.kind === 'quit') return [{ history, outcome: id }]
    const next = section.edges.filter(({ from }) => from === id).map(({ to }) => to)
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

const gymOutcomes = new Map([
  [354, 'p33_box_2_1'], [589, 'p33_box_8_0'], [887, 'p33_box_8_1'],
  [1292, 'p33_box_24_0'], [1386, 'p33_box_18_0'], [1889, 'p33_box_26_1'], [2168, 'p33_box_26_0'],
])
const gymGuards = [579, 587, 1281, 1367, 1375, 1724, 1887]
const gym = loadScene('5424', [...gymGuards, ...gymOutcomes.keys()])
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

function decideGym(id, [metNagisa, nagisaSpell, metFamily, metFuko, helpedTomoyo, tomoyoSpell, sistersSpell, followedKyou]) {
  const branches = {
    p33_box_2_0: metNagisa ? 'p33_box_3_0' : 'p33_box_3_1',
    p33_box_6_0: nagisaSpell || metFamily ? 'p33_box_7_0' : 'p33_box_7_1',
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
