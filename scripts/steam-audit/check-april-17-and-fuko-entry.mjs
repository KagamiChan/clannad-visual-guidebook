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
for (const key of ['0001', '0415', '0416', '0417', '0418', '0421', '0426', '1417', '1418', '1421', '1426', '2416', '2417', '3417', '4415', '4417', '4418', '6417', '6426', '6444', '6445', '6900']) {
  const name = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, name), 'utf8')
  scripts.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, name)
  scenes.set(key, { cfg: buildCfg(scene), scene })
}
const line = (key, at) => scripts.get(key)[at - 1].trim()
const cfg = (key) => scenes.get(key).cfg
function node(key, at, kind) {
  const parsed = cfg(key).nodeAtLine.get(at)?.find((item) => item.kind === kind)
  assert.ok(parsed, `seen${key}.ss:${at} ${kind}`)
  return parsed
}
function trace(key, entry, expected, { stops = expected, calls = [] } = {}) {
  const result = traverse({ scenes }, key, entry, {
    stopLines: new Set(stops),
    stopScenes: new Set(calls),
  })
  const context = `seen${key}.ss:${cfg(key).nodes[entry]?.line}`
  assert.deepEqual(result.gaps, [], context)
  assert.equal(result.budgetExceeded, false, context)
  assert.deepEqual(result.menus, [], context)
  assert.deepEqual(result.terminals, [], context)
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]).sort(), expected.map((at) => [key, at]).sort(), context)
  return result
}
const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
function matchGuard(key, at, expressions) {
  const condition = node(key, at, 'if')
  assert.deepEqual(condition.arms.map((arm) => line(key, arm.line).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), expressions)
  return condition
}
const other = (condition) => condition.elseEntry ?? condition.after
function farcall(key, at, scene, entry = 'Z00') {
  const call = node(key, at, 'farcall')
  assert.deepEqual([call.scene, call.label], [scene, entry])
  return call
}

// P05: The first April 16 scene activates the rematch that makes the April
// 17 encounters available. Skipping both early encounters still gives the
// third decision on April 17.
const revenge = '＠１６日春原、智代にリベンジを誓う'
const watchedTomoyo = '＠１６日智代と春原の戦い見届けた'
trace('0416', choice('0416', 318, 0), [324], { stops: [324, 344] })
trace('0416', choice('0416', 318, 1), [344], { stops: [324, 344] })
farcall('0416', 324, '2416')
trace('2416', cfg('2416').labels.get('Z00'), [510])
assert.equal(line('2416', 510), `${revenge}=1`)
const rematch = matchGuard('0416', 1916, [`${revenge}==1`])
trace('0416', rematch.arms[0].entry, [1937])
farcall('0416', 1937, '2416', 'Z01')
trace('2416', cfg('2416').labels.get('Z01'), [1026])
assert.equal(line('2416', 1026), `${watchedTomoyo}=1`)
const second = matchGuard('0417', 256, [`${watchedTomoyo}==1`])
trace('0417', second.arms[0].entry, [258])
farcall('0417', 258, '2417')
trace('2417', cfg('2417').labels.get('Z00'), [76])
trace('2417', choice('2417', 76, 0), [358], { stops: [137, 358], calls: ['0001'] })
trace('2417', choice('2417', 76, 1), [137], { stops: [137, 358] })
node('2417', 358, 'return')
const skippedFirst = '＠一時間目と二時間目の間に智代ＶＳ春原を見るのやめた'
const skippedSecond = '＠二時間目と三時間目の間に智代ＶＳ春原を見るのやめた'
assert.equal(line('2417', 137), `${skippedFirst}=1`)
trace('0417', matchGuard('0417', 390, [`${watchedTomoyo}==1`]).arms[0].entry, [446])
trace('0417', choice('0417', 446, 0), [494])
farcall('0417', 494, '2417', 'Z01')
for (const at of [587, 606]) assert.equal(line('0417', at), `${skippedSecond}=1`)
const afternoons = matchGuard('0417', 912, [
  `(${skippedFirst}==1)&&(${skippedSecond}==1)`,
  `(${skippedFirst}==0)||(${skippedSecond}==0)`,
])
for (const arm of afternoons.arms) trace('0417', arm.entry, [925])
trace('0417', choice('0417', 925, 0), [953])
farcall('0417', 953, '2417', 'Z02')
trace('2417', cfg('2417').labels.get('Z02'), [1279], { calls: ['0001'] })
assert.equal(line('2417', 1279), '＠１７日智代が生徒会を目指していることを知った=1')

// P05/P07: Keeping the April 15 conversation going is the prerequisite
// for spending April 17 with Kotomi, after meeting Kotomi during class.
const dramaWish = '＠渚が演劇部志望だと知る'
const metKotomi = '＠１５日または１６日ことみに会った'
const spentWithKotomi = '＠１７日ことみと過ごした'
trace('0415', choice('0415', 1500, 1), [1598])
assert.equal(line('0415', 1598), `${dramaWish}=1`)
for (const [key, at, call] of [['0415', 445, 453], ['0415', 924, 932], ['0416', 462, 470]]) {
  trace(key, choice(key, at, 0), [call])
  farcall(key, call, '4415')
}
trace('4415', cfg('4415').labels.get('Z00'), [243])
for (const index of [0, 1]) trace('4415', choice('4415', 243, index), [382])
assert.equal(line('4415', 382), `${metKotomi}=1`)
trace('0417', matchGuard('0417', 1188, [`${metKotomi}==1`]).arms[0].entry, [1209])
trace('0417', choice('0417', 1209, 0), [1215])
const lunch = matchGuard('0417', 1215, ['＠占いで明日は遅刻==1', '＠占いで明日は遅刻==0'])
trace('0417', lunch.arms[1].entry, [1291])
farcall('0417', 1291, '4417')
trace('4417', choice('4417', 96, 0), [378], { stops: [158, 378] })
trace('4417', choice('4417', 96, 1), [158], { stops: [158, 378] })
for (const index of [0, 1]) trace('4417', choice('4417', 378, index), [677])
const kotomi = matchGuard('4417', 677, [`${dramaWish}==1`, `${dramaWish}==0`])
trace('4417', kotomi.arms[0].entry, [907], { stops: [765, 907] })
trace('4417', kotomi.arms[1].entry, [765], { stops: [765, 907] })
assert.equal(line('4417', 907), `${spentWithKotomi}=1`)

// P06: The drama-club promise chooses the afternoon menu sequence. Both
// sequences can call the same Fuko scene and set the same conversation flag.
const promised = '＠１６日演劇部を手伝う約束をした'
const talked = '＠１７日風子からナイフを奪った'
trace('0416', choice('0416', 1170, 0), [1231])
assert.equal(line('0416', 1231), `${promised}=1`)
const afternoon = matchGuard('0417', 1793, [`${promised}==1`, `${promised}==0`])
for (const [i, at] of [1821, 1899].entries()) trace('0417', afternoon.arms[i].entry, [at], { stops: [1821, 1899] })
for (const [menu, expected] of [[1821,[1835,1878]],[1835,[1843,1855]],[1899,[1923,1996]],[1923,[1932,1996]]]) {
  for (const [index, destination] of expected.entries()) trace('0417', choice('0417', menu, index), [destination], { stops: expected })
}
for (const at of [1843, 1932]) {
  const call = farcall('0417', at, '1417')
  const first = traverse({ scenes }, '0417', call.id)
  assert.deepEqual(first.gaps, [])
  assert.deepEqual(first.menus.map(({ sceneKey, line }) => [sceneKey,line]), [['1417',75]])
  trace('0417', call.succ[0], [at === 1843 ? 1845 : 1996])
}
for (const index of [0, 1]) {
  const visit = trace('1417', choice('1417', 75, index), [363])
  assert.equal(visit.assignments.some(({ line: at }) => at === 335), index === 1)
  assert.ok(visit.assignments.some(({ line: at }) => at === 361))
}
assert.equal(line('1417', 335), `${talked}=1`)
node('1417', 363, 'return')

// P07: the library and classroom are independent options. The two Fuko
// menus differ from the flag for becoming acquainted with her.
const hallway = matchGuard('0418', 341, [`${talked}==1`])
trace('0418', hallway.arms[0].entry, [343])
farcall('0418', 343, '1418')
trace('0418', other(hallway), [364])
const search = matchGuard('0418', 364, [`(${spentWithKotomi}==1)||(${talked}==1)`, `(${spentWithKotomi}==0)&&(${talked}==0)`])
trace('0418', search.arms[1].entry, [456], { stops: [371,389,406,456] })
const rooms = matchGuard('0418', 369, [
  `(${spentWithKotomi}==1)&&(${talked}==0)`, `(${spentWithKotomi}==0)&&(${talked}==1)`,
  `(${spentWithKotomi}==1)&&(${talked}==1)`,
])
for (const [i, at] of [371,389,406].entries()) trace('0418', rooms.arms[i].entry, [at], { stops: [371,389,406,456] })
for (const at of [371, 406]) trace('0418', choice('0418', at, 0), [415])
farcall('0418', 415, '4418')
for (const [at, option] of [[389,0],[406,1]]) trace('0418', choice('0418', at, option), [424])
const visit = farcall('0418', 424, '1418', 'Z01')
trace('0418', visit.succ[0], [456])
const acquainted = '＠風子と知り合った'
const leave = trace('1418', choice('1418', 288, 0), [299], { stops: [299,504] })
const stay = trace('1418', choice('1418', 288, 1), [504], { stops: [299,504] })
assert.ok(!leave.assignments.some(({ line: at }) => at === 498))
assert.ok(stay.assignments.some(({ line: at }) => at === 498))
assert.equal(line('1418', 498), `${acquainted}=1`)

// P13/P23: the acquaintance flag opens the first prank on either morning
// and the later question in Nagisa's scene. The normal common branch has
// no jump to the April 26 Fuko route entry.
const prank = matchGuard('0421', 169, [`${acquainted}==1`, `${acquainted}==0`])
trace('0421', prank.arms[0].entry, [171])
farcall('0421', 171, '1421')
trace('1421', cfg('1421').labels.get('Z00'), [145])
assert.equal(line('1421', 145), 'FARCALL(seen1001)')
const ghostPrompt = matchGuard('6444', 374, [`${acquainted}==1`])
trace('6444', ghostPrompt.arms[0].entry, [392], { stops: [392,773] })
trace('6444', other(ghostPrompt), [773], { stops: [392,773] })
trace('6444', choice('6444', 392, 0), [470], { stops: [470,773] })
trace('6444', choice('6444', 392, 1), [773], { stops: [470,773] })
assert.equal(node('6444', 470, 'jump').scene, '1426')
for (const key of ['0426', '6426', '6445']) {
  assert.ok(!cfg(key).nodes.some(({ kind, scene }) => kind === 'jump' && scene === '1426'), key)
}

for (const [section, checks] of [
  ['public/5', [
    ['p5_box_2_0','p5_box_3_0'], ['p5_box_2_1','p5_box_9_0'], ['p5_box_4_0','p5_box_5_0'],
    ['p5_box_4_1','p5_box_5_0'], ['p5_box_6_0','p5_box_7_0'], ['p5_box_6_1','p5_box_7_0'],
    ['p6_box_1_0','p6_box_2_0'], ['p6_box_1_1','p6_box_14_1'], ['p6_box_9_0','p6_box_10_0'],
    ['p6_box_11_0','p6_box_12_0'], ['p6_box_15_0','p6_box_16_0'], ['p6_box_17_0','p6_box_18_0'],
  ]],
  ['public/7', [
    ['p7_box_12_0','p7_box_13_0'], ['p7_box_12_1','p7_box_15_0'],
    ['p7_box_16_0','p7_box_17_0'], ['p7_box_16_1','p9_box_12_1'], ['p7_box_18_1','p7_box_19_1'],
  ]],
  ['public/13', [['p13_box_6_0','p13_box_7_0'],['p13_box_6_1','p13_box_8_0']]],
]) {
  const chart = JSON.parse(fs.readFileSync(`data/sections/${section}.json`, 'utf8'))
  for (const [card, target] of checks) assert.deepEqual(chart.edges.filter(({ from }) => from === card).map(({ to }) => to), [target])
}

for (const [key, checks] of [
  ['0417', [[828,'farcall (2417, 0)'], [1531,'farcall (2417, 1)'], [2738,'farcall (2417, 2)'], [5139,'farcall (1417)'], [5340,'farcall (1417)']]],
  ['0418', [[997,'farcall (1418, 0)'], [1118,'farcall (1418, 1)']]],
  ['6444', [[1514,'jump (1426)']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1].includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: April 17 Tomoyo rematches, Kotomi’s afternoon, both early Fuko visits, and entry to the first prank and Fuko’s route')
