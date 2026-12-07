import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const dir = process.env.CLANNAD_SS_DIR
const scriptLine = (scene, line) => fs.readFileSync(path.join(dir, `seen${scene}.ss`), 'utf8').split(/\r?\n/)[line - 1]
const gate = scriptLine(1517, 200)
const terms = [...gate.matchAll(/\((＠[^=]+)==([01])\)/g)].map((item) => [item[1], Number(item[2])])
assert.equal(terms.length, 3)
assert.match(scriptLine(1518, 849), /^IF\(＠風子と付き合う約束した==1\)/)
const section = JSON.parse(fs.readFileSync('data/sections/fuuko/46.json', 'utf8'))
const totals = {}

const branches = {
  p46_box_1_0: ({ dating }) => dating ? 'p46_box_2_1' : 'p46_box_2_0',
  p46_box_3_0: ({ night }) => night ? 'p46_box_4_1' : 'p46_box_4_0',
  p46_box_3_1: ({ night }) => night ? 'p46_box_4_2' : 'p46_box_4_3',
  p46_box_6_0: ({ carry }) => carry ? 'p46_box_7_0' : 'p46_box_7_1',
  p46_box_6_1: ({ carry }) => carry ? 'p46_box_7_3' : 'p46_box_7_2',
  p46_box_8_0: ({ night }) => night ? 'p46_box_9_0' : 'p46_box_9_1',
  p46_box_10_0: ({ apr23 }) => apr23 ? 'p46_box_11_1' : 'p46_box_11_0',
  p46_box_12_0: ({ apr24 }) => apr24 ? 'p46_box_13_1' : 'p46_box_13_0',
  p46_box_14_0: ({ apr25 }) => apr25 ? 'p46_box_15_1' : 'p46_box_15_0',
  p46_box_16_0: ({ apr23 }) => apr23 ? 'p46_box_17_1' : 'p46_box_17_0',
  p46_box_16_3: ({ apr23 }) => apr23 ? 'p46_box_17_2' : 'p46_box_17_3',
  p46_box_18_0: ({ apr24 }) => apr24 ? 'p46_box_19_1' : 'p46_box_19_0',
  p46_box_18_2: ({ apr24 }) => apr24 ? 'p46_box_19_2' : 'p46_box_19_3',
  p46_box_21_0: ({ apr25 }) => apr25 ? 'p46_box_22_1' : 'p46_box_22_0',
}
let tested = 0
for (let index = 0; index < 64; index++) {
  const bit = (i) => (index >> i) & 1
  const state = { dating: bit(0), night: bit(1), carry: bit(2), apr23: bit(3), apr24: bit(4), apr25: bit(5) }
  const { dating, night, carry, apr23, apr24, apr25 } = state
  if (dating && apr25) continue
  const vars = {
    '＠風子を負んぶしなかった': 1 - carry,
    '＠１６日風子を押しのけた': dating && night,
    '＠風子を呼び止めた回数': apr23 + apr24 + apr25,
  }
  const isBad = terms.some(([flag, value]) => {
    assert.ok(Object.hasOwn(vars, flag), flag)
    return vars[flag] === value
  })
  const expected = isBad ? 'p46_box_23_0' : !dating && !night ? 'p46_box_16_2' : 'p46_box_23_1'
  let node = 'p46_box_1_0'
  while (true) {
    const next = section.edges.filter((edge) => edge.from === node).map((edge) => edge.to)
    if (!next.length) break
    const destination = next.length === 1 ? next[0] : branches[node](state)
    assert.ok(next.includes(destination))
    node = destination
  }
  assert.equal(node, expected, JSON.stringify(state))
  tested++
  totals[node] = 1 + (totals[node] ?? 0)
}
assert.equal(tested, 48)
assert.deepEqual(totals, { p46_box_23_0: 31, p46_box_16_2: 7, p46_box_23_1: 10 })
console.log('PASS: 48 Fuko ending input combinations match the game')
