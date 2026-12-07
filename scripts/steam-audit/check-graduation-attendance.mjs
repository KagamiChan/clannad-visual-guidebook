import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const dir = process.env.CLANNAD_SS_DIR
const auditDir = process.argv[2]
assert.ok(dir && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const sources = new Map()
const scenes = new Map()
for (const key of ['6422', '6426', '6428', '6429', '6514', '6726', '6729', '6800', '7100']) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(dir, name), 'utf8')
  sources.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const source = (key, line) => sources.get(key)[line - 1].trim()
const section = JSON.parse(fs.readFileSync('data/sections/after-story/68.json', 'utf8'))

function node(key, at, kind) {
  const result = scenes.get(key).cfg.nodeAtLine.get(at)?.find((item) => item.kind === kind)
  assert.ok(result, `seen${key}.ss:${at} ${kind}`)
  return result
}

function reaches(key, start, at, stopLines = [at]) {
  const result = traverse({ scenes }, key, start, { stopLines: new Set(stopLines) })
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, at]])
  assert.deepEqual(result.gaps, [])
  assert.deepEqual(result.menus, [])
  assert.deepEqual(result.terminals, [])
  assert.equal(result.budgetExceeded, false)
}

const introducedTomoyo = '＠渚シナリオで渚、智代と知り合った'
const introducedSisters = '＠藤林姉妹と渚知り合った'
const meiInvitation = '＠芽衣が来ることになった'
const meiGoesAlone = '＠芽衣が来ているが関わらない'
const metMisae = '＠芽衣来訪により渚と美佐枝出会った'
const recruitedTomoyo = '＠バスケメンバー智代に決定'
const recruitedMisae = '＠バスケメンバー美佐枝に決定'
const visitedKouko = '＠芳野シナリオで伊吹先生に会った'
const metKoukoAtBakery = '＠２９日渚シナリオで公子さんと出会った'
for (const [key, menu, answer, yes, no, flag] of [
  ['6422', 124, 0, 546, 598, introducedTomoyo],
  ['6422', 1280, 0, 2347, 2354, introducedSisters],
  ['6426', 1929, 1, 2016, 1935, meiGoesAlone],
  ['7100', 2729, 0, 3527, 3564, visitedKouko],
]) {
  const choice = node(key, menu, 'menu')
  reaches(key, dispatchEntry(choice, answer), yes, [yes, no])
  reaches(key, dispatchEntry(choice, 1 - answer), no, [yes, no])
  assert.equal(source(key, yes), `${flag}=1`)
}
assert.equal(node('6426', 1935, 'jump').scene, '6726')
reaches('6726', scenes.get('6726').cfg.entryId, 237)
assert.equal(source('6726', 237), `${metMisae}=1`)
assert.equal(source('6428', 1683), `${recruitedTomoyo}=1`)
assert.equal(source('6428', 4288), `${recruitedMisae}=1`)
for (const [key, guard, yes, no, arm] of [['6429', 22, 543, 567, 0], ['6729', 26, 463, 36, 1]]) {
  const condition = node(key, guard, 'if')
  const entries = [condition.arms[0].entry, condition.after]
  reaches(key, entries[arm], yes, [yes, no])
  reaches(key, entries[1 - arm], no, [yes, no])
  assert.equal(source(key, yes), `${metKoukoAtBakery}=1`)
}

const english = (key) => fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8')
const saved = english('6514')
const restored = english('6800')
const savedLines = saved.split(/\r?\n/)
for (const [at, expected] of [
  [2388, 'intF[1090] = 1'], [2389, 'goto_unless (2 <= intG[1007]) @48'],
  [2391, 'farcall (9035, 0)'], [2392, 'intF[1090] = intF[1140]'],
  [2395, 'goto_unless (intF[1090] == 1) @50'],
]) {
  assert.equal(savedLines[at - 1].trim(), expected)
}
const declarations = fs.readFileSync(path.join(dir, '_CL_sys01.inc'), 'utf8')
const flagIds = new Map([...declarations.matchAll(/^#DEFINE\s+(＠[^\s]+)\s+([FG])\[(\d+)\]/gm)]
  .map(([, name, bank, index]) => [name, `int${bank}[${Number(index)}]`]))
assert.equal(source('6514', 718), '＠結果=＠はい')
assert.equal(source('6514', 719), 'IF(＠タイトル＿モード＿アフター<=＠タイトル＿モード){')
assert.equal(source('6514', 721), '@プレイデータ＿セーブ(＠結果)')
assert.equal(source('6514', 723), 'IF(＠結果==＠はい){')
assert.equal(source('6514', 745), 'ELSEIF(＠結果==＠いいえ){')
const saveDecision = node('6514', 723, 'if')
reaches('6514', saveDecision.arms[0].entry, 725, [725, 754])
reaches('6514', saveDecision.arms[1].entry, 754, [725, 754])
for (const flag of [introducedTomoyo, introducedSisters, meiInvitation, meiGoesAlone, metMisae,
  recruitedTomoyo, recruitedMisae, metKoukoAtBakery]) {
  const persistent = `＠${flag}`
  assert.ok(sources.get('6514').slice(723, 738).some(line => line.trim() === `${persistent}=${flag}`), flag)
  assert.ok(sources.get('6800').slice(7, 21).some(line => line.trim() === `${flag}=${persistent}`), flag)
  assert.ok(saved.includes(`${flagIds.get(persistent)} = ${flagIds.get(flag)}`), flag)
  assert.ok(restored.includes(`${flagIds.get(flag)} = ${flagIds.get(persistent)}`), flag)
}

const predicate = (line) => source('6800', line).match(/^(?:ELSE)?IF\((.*)\)\{/)[1]
function takesArm(line, flags) {
  const condition = predicate(line)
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
const englishGuards = [[18024, 58063], [18030, 58084], [18039, 58123], [18288, 58904],
  [18318, 58997], [18342, 59072], [18367, 59147]]
const restoredLines = restored.split(/\r?\n/)
for (const [siglusLine, englishLine] of englishGuards) {
  const encoded = predicate(siglusLine).replace(/＠[^()=!&|]+/g, flag => flagIds.get(flag))
  assert.equal(restoredLines[englishLine - 1].match(/^goto_unless \((.*)\) @\d+$/)[1].replace(/\s+/g, ''), encoded)
}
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
console.log(`PASS: P68 guest flags, School Life carry-over and ${cases} attendance combinations across both Steam editions`)
