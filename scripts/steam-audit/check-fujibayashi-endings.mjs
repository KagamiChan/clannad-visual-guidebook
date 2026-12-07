import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const dir = process.env.CLANNAD_SS_DIR
const read = (file) => fs.readFileSync(file, 'utf8')
const gate = (scene, line) => {
  const source = read(path.join(dir, `seen${scene}.ss`)).split(/\r?\n/)[line - 1]
  const condition = source.match(/^IF\((.*)\)\{/)[1]
  return condition.split('&&').map((term) => term.trim().match(/^(＠.+?)\s*==\s*([01])$/).slice(1))
}
const ryou = gate(3505, 1064)
const kyou = gate(3513, 1259)
const chart = JSON.parse(read('data/sections/fujibayashi/34.json'))
const edges = new Map()
for (const edge of chart.edges) {
  const list = edges.get(edge.from) ?? []
  list.push(edge.to)
  edges.set(edge.from, list)
}
const totals = {}
for (let state = 0; state < 32; state++) {
  const bit = (index) => (state >> index) & 1
  const [kiss, longHair, amethyst, practice, run] = Array.from({ length: 5 }, (_, index) => bit(index))
  const flags = {
    '＠椋とキスをした': kiss,
    '＠長い髪が好き': longHair,
    '＠タンザナイトＧｅｔ': 1 - amethyst,
    '＠アメジストＧｅｔ': amethyst,
    '＠杏とキスの練習をした': practice,
    '＠飛び出そうとした': run,
  }
  const meets = (terms) => terms.every(([flag, value]) => {
    assert.ok(Object.hasOwn(flags, flag), flag)
    return flags[flag] === Number(value)
  })
  const expected = meets(ryou) ? 'p35_box_17_0' : meets(kyou) ? 'p36_box_13_0' : 'p36_box_12_0'
  const choices = {
    p35_box_11_0: kiss ? 'p35_box_12_0' : 'p35_box_12_1',
    p35_box_13_0: longHair ? 'p35_box_14_1' : 'p35_box_14_0',
    p35_box_15_0: amethyst ? 'p35_box_16_1' : 'p35_box_16_0',
    p36_box_1_0: run ? 'p36_box_2_0' : 'p36_box_2_1',
    p36_box_3_0: longHair ? 'p36_box_4_0' : 'p36_box_4_1',
    p36_box_5_0: practice ? 'p36_box_6_0' : 'p36_box_6_1',
    p36_box_7_0: amethyst ? 'p36_box_8_0' : 'p36_box_8_1',
    p36_box_9_0: kiss ? 'p36_box_10_0' : 'p36_box_10_1',
  }
  let node = 'p35_box_11_0'
  while (edges.has(node)) {
    const outgoing = edges.get(node)
    if (outgoing.length > 1) assert.ok(outgoing.includes(choices[node]), node)
    node = outgoing.length === 1 ? outgoing[0] : choices[node]
  }
  assert.equal(node, expected, JSON.stringify({ kiss, longHair, amethyst, practice, run }))
  totals[node] = 1 + (totals[node] ?? 0)
}
assert.deepEqual(totals, { p36_box_12_0: 27, p35_box_17_0: 4, p36_box_13_0: 1 })
console.log('PASS: all 32 Fujibayashi flag combinations match the script gates')
