import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const source = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, 'seen6800.ss'), 'utf8').split(/\r?\n/)
const section = JSON.parse(fs.readFileSync('data/sections/after-story/68.json', 'utf8'))

function takesArm(line, flags) {
  const condition = source[line - 1].match(/^(?:ELSE)?IF\((.*)\)\{/)[1]
  const logical = condition.replace(/(＠[^()=!&|]+)==([01])/g, (_, flag, expected) => {
    assert.ok(Object.hasOwn(flags, flag), flag)
    return flags[flag] === Number(expected) ? '1' : '0'
  })
  assert.match(logical, /^[01()&|]+$/)
  // The source-derived expression now contains only boolean literals and operators.
  return !!Function(`return ${logical}`)()
}

const expectedGuests = new Map([
  [18024, ['tomoyo']], [18030, ['sisters']], [18039, ['mei']],
  [18288, ['misae', 'kouko']], [18318, ['misae']], [18342, ['kouko']], [18367, []],
])
const chartGuests = {
  p68_box_4_0: 'tomoyo', p68_box_7_0: 'sisters', p68_box_12_0: 'mei',
  p68_box_17_0: 'misae', p68_box_22_0: 'kouko',
}

let cases = 0
for (let i = 0; i < 64; i++) {
  const [talkTomoyo, recruitTomoyo, consultSisters, recruitMisae, visitKouko, meetKouko] =
    Array.from({ length: 6 }, (_, bit) => (i >> bit) & 1)
  // No visit, visits and goes alone, visits and is accompanied by both classmates.
  for (const [meiVisits, together] of [[0, 0], [1, 0], [1, 1]]) {
    const flags = {
      '＠渚シナリオで渚、智代と知り合った': talkTomoyo,
      '＠バスケメンバー智代に決定': recruitTomoyo,
      '＠藤林姉妹と渚知り合った': consultSisters,
      '＠芽衣が来ることになった': meiVisits,
      '＠芽衣が来ているが関わらない': meiVisits && !together ? 1 : 0,
      '＠芽衣来訪により渚と美佐枝出会った': together,
      '＠バスケメンバー美佐枝に決定': recruitMisae,
      '＠芳野シナリオで伊吹先生に会った': visitKouko,
      '＠２９日渚シナリオで公子さんと出会った': meetKouko,
    }
    assert.equal([18288, 18318, 18342, 18367].filter((line) => takesArm(line, flags)).length, 1)
    const game = [...expectedGuests.entries()].flatMap(([line, guests]) => takesArm(line, flags) ? guests : [])
    const choices = {
      p68_box_0_0: talkTomoyo ? 'p68_box_1_0' : 'p68_box_1_1',
      p68_box_2_0: recruitTomoyo ? 'p68_box_3_0' : 'p68_box_3_1',
      p68_box_5_0: consultSisters ? 'p68_box_6_0' : 'p68_box_6_1',
      p68_box_8_0: meiVisits ? 'p68_box_9_0' : 'p68_box_9_1',
      p68_box_10_0: together ? 'p68_box_11_0' : 'p68_box_11_1',
      p68_box_13_0: together ? 'p68_box_14_0' : 'p68_box_14_1',
      p68_box_15_0: recruitMisae ? 'p68_box_16_0' : 'p68_box_16_1',
      p68_box_18_0: visitKouko ? 'p68_box_19_0' : 'p68_box_19_1',
      p68_box_20_0: meetKouko ? 'p68_box_21_0' : 'p68_box_21_1',
    }
    let node = 'p68_box_0_0'
    const guide = []
    const visited = new Set()
    while (node) {
      assert.ok(!visited.has(node), node)
      visited.add(node)
      if (chartGuests[node]) guide.push(chartGuests[node])
      const outgoing = section.edges.filter(({ from }) => from === node).map(({ to }) => to)
      if (outgoing.length > 1) assert.ok(outgoing.includes(choices[node]), node)
      node = outgoing.length > 1 ? choices[node] : outgoing[0]
    }
    assert.deepEqual(guide.sort(), game.sort(), JSON.stringify(flags))
    cases++
  }
}
console.log(`PASS: P68 attendance agrees with the Steam script in all ${cases} tested combinations`)
