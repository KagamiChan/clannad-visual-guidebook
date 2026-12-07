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
for (const key of ['0415', '1418', '2415', '2417', '3418', '6422', '6426', '6428', '6429', '6430', '6444', '6445', '6729', '6800', '7100', '7300']) {
  const filename = `seen${key}.ss`
  const source = fs.readFileSync(path.join(dir, filename), 'utf8')
  scripts.set(key, source.split(/\r?\n/))
  const scene = parseScene(source, filename)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const line = (key, at) => scripts.get(key)[at - 1].trim()

function node(key, at, kind) {
  const parsed = scenes.get(key).cfg.nodeAtLine.get(at)?.find((item) => item.kind === kind)
  assert.ok(parsed, `seen${key}.ss:${at} ${kind}`)
  return parsed
}

function reaches(key, entry, expected, stops = [expected]) {
  const result = traverse({ scenes }, key, entry, { stopLines: new Set(stops) })
  const start = `seen${key}.ss:${scenes.get(key).cfg.nodes[entry]?.line}`
  assert.deepEqual(result.gaps, [], start)
  assert.equal(result.budgetExceeded, false, start)
  assert.deepEqual(result.terminals, [], start)
  assert.deepEqual(result.menus, [], start)
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, expected]], start)
  return result
}

const choice = (key, at, index) => dispatchEntry(node(key, at, 'menu'), index)
function gate(key, at, conditions) {
  const parsed = node(key, at, 'if')
  assert.deepEqual(parsed.arms.map((arm) => line(key, arm.line).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]), conditions)
  return parsed
}
const other = (block) => block.elseEntry ?? block.after
const cfg = (key) => scenes.get(key).cfg
const recruit = '6428'
const match = '6430'

const chart = JSON.parse(fs.readFileSync('data/sections/events/56.json', 'utf8'))
const nagisa = JSON.parse(fs.readFileSync('data/sections/nagisa/51.json', 'utf8'))
function next(section, card, ...expected) {
  assert.deepEqual(section.edges.filter(({ from }) => from === card).map(({ to }) => to).sort(), expected.sort(), card)
}

// The second floor, third floor, classrooms and reference room are separate
// visits. Returning to the search rechecks whether all four have been tried.
const visited = ['＠新校舎の二階は探した', '＠新校舎の三階は探した', '＠空き教室は探した', '＠資料室は探した']
const finished = gate(recruit, 497, [visited.map((flag) => `(${flag}==1)`).join('&&')])
reaches(recruit, cfg(recruit).labels.get('IDOU'), 497)
reaches(recruit, finished.arms[0].entry, 534, [534, 769])
reaches(recruit, other(finished), 769, [534, 769])
for (const [card, ...targets] of [
  ['p56_box_0_0', 'p56_search_exhausted'],
  ['p56_search_exhausted', 'p56_search_exhausted_yes', 'p56_search_exhausted_no'],
  ['p56_search_exhausted_no', 'p56_box_0_1'],
  ['p56_box_1_1', 'p56_old_rooms_searched'],
  ['p56_old_rooms_searched', 'p56_old_rooms_searched_yes', 'p56_old_rooms_searched_no'],
  ['p56_old_rooms_searched_no', 'p56_box_2_1'],
]) next(chart, card, ...targets)
for (const [card, target] of [
  ['p56_search_exhausted_yes', 'p58_box_12_0'], ['p56_old_rooms_searched_yes', 'p56_search_exhausted'],
]) {
  assert.deepEqual(chart.nodes.find(({ id }) => id === card).jumps.map(({ target }) => target.nodeId), [target])
}
const returnLines = [785, 808, 837, 1827, 1839, 2625, 2882, 2895, 2920, 2967, 3527, 3537, 4354]
for (const at of returnLines) assert.equal(node(recruit, at, 'goto').label, 'IDOU')
for (const [at, flag] of [790, 1842, 2923, 3540].map((at, index) => [at, visited[index]])) {
  assert.equal(line(recruit, at), `${flag}=1`)
}

const knewTomoyo = '＠１５日智代のことを知った'
const studentCouncil = '＠１７日智代が生徒会を目指していることを知った'
const understoodRyou = '＠椋の占いを理解した'
const knewFuko = '＠風子と知り合った'
const advisedMisae = '＠１５日に美佐枝にアドバイスした'
const meiVisits = '＠芽衣が来ることになった'
const letMeiGoAlone = '＠芽衣が来ているが関わらない'
const introducedTomoyo = '＠渚シナリオで渚、智代と知り合った'
const introducedMisae = '＠芽衣来訪により渚と美佐枝出会った'
for (const [key, at, flag] of [
  ['2415', 381, knewTomoyo], ['2417', 1279, studentCouncil],
  ['3418', 565, understoodRyou], ['3418', 758, understoodRyou],
  ['1418', 498, knewFuko], ['0415', 2336, advisedMisae],
  ['6422', 546, introducedTomoyo], ['6426', 2016, letMeiGoAlone],
]) assert.equal(line(key, at), `${flag}=1`)

for (const [menu, outcomes] of [
  [769, [774, 2889]], [774, [780, 1834]], [1006, [1499, 1827]], [1499, [1827, 1683, 1827]],
  [1927, [2137, 2549]], [2713, [2791, 2882]], [2899, [2905, 3533]],
  [3416, [3453, 3527]], [3670, [3766, 3781]], [3798, [3849, 4354]],
  [578, [663, 699]],
]) {
  for (const [index, outcome] of outcomes.entries()) reaches(recruit, choice(recruit, menu, index), outcome, outcomes)
}
for (const [at, flag, yes, no] of [
  [780, visited[0], 785, 798], [1834, visited[1], 1839, 1927], [2549, understoodRyou, 2625, 2713],
  [2905, visited[2], 2920, 2936], [2936, knewFuko, 3416, 2967], [3533, visited[3], 3537, 3612],
]) {
  const trueValue = at === 2936 ? 0 : 1
  const condition = gate(recruit, at, [`${flag}==${trueValue}`])
  reaches(recruit, condition.arms[0].entry, trueValue ? yes : no, [yes, no])
  reaches(recruit, other(condition), trueValue ? no : yes, [yes, no])
}
const tomoyo = gate(recruit, 798, [
  `(${knewTomoyo}==0)`,
  `(${knewTomoyo}==1)&&(${studentCouncil}==0)`,
  `(${knewTomoyo}==1)&&(${studentCouncil}==1)`,
])
for (const [i, expected] of [808, 837, 1006].entries()) {
  reaches(recruit, tomoyo.arms[i].entry, expected, [808, 837, 1006])
}
const oldBuilding = gate(recruit, 2889, [`(${visited[2]}==1)&&(${visited[3]}==1)`])
reaches(recruit, oldBuilding.arms[0].entry, 2895, [2895, 2899])
reaches(recruit, other(oldBuilding), 2899, [2895, 2899])
const yukine = gate(recruit, 3612, ['＠有紀寧と会った==1', '＠有紀寧と会った==0'])
for (const arm of yukine.arms) reaches(recruit, arm.entry, 3670)
const misae = gate(recruit, 3781, [`${advisedMisae}==1`, `${advisedMisae}==0`])
reaches(recruit, misae.arms[0].entry, 3798, [3798, 4354])
reaches(recruit, misae.arms[1].entry, 4354, [3798, 4354])
const familiarMisae = gate(recruit, 3849, [`${introducedMisae}==0`, `${introducedMisae}==1`])
for (const arm of familiarMisae.arms) reaches(recruit, arm.entry, 4288)

const confirmedTeam = new Map([
  [1683, '智代'], [2137, '杏'], [2791, '椋'], [3453, '風子'], [3766, '有紀寧'], [4288, '美佐枝'],
])
for (const [at, person] of confirmedTeam) {
  assert.equal(line(recruit, at), `＠バスケメンバー${person}に決定=1`)
  reaches(recruit, node(recruit, at, 'effect').id, 4371, [4371, 497])
}
assert.equal(line('6800', 18024), `IF((${introducedTomoyo}==1)&&(＠バスケメンバー智代に決定==1)){`)

// Exhausting the search leaves Nagisa on the team. Akio is a reserve;
// Yoshino can replace Nagisa before either of them takes the court.
const mei = gate(recruit, 534, [`(${meiVisits}==1)&&(${letMeiGoAlone}==0)`])
reaches(recruit, mei.arms[0].entry, 578, [578, 758])
reaches(recruit, other(mei), 758, [578, 758])
for (const at of [663, 699, 758]) assert.equal(line(recruit, at), '＠バスケメンバー渚に決定=1')
assert.equal(line(recruit, 700), '＠バスケメンバー秋生が助っ人に=1')
const option = node(recruit, 699, 'effect')
reaches(recruit, option.id, 702)
assert.equal(node(recruit, 702, 'jump').scene, '6728')
const askedKoumura = '＠バスケメンバー一度幸村に頼んだ'
const helpedYoshino = '＠芳野に学生編で出会った'
assert.equal(line('6426', 1286), `${askedKoumura}=1`)
assert.equal(line('7100', 1275), `${helpedYoshino}=1`)
const yoshino = gate(match, 959, [`(＠バスケメンバー渚に決定==1)&&(${askedKoumura}==1)&&(${helpedYoshino}==1)`])
reaches(match, yoshino.arms[0].entry, 1124, [1124, 1177])
reaches(match, other(yoshino), 1177, [1124, 1177])
assert.deepEqual([1124, 1125, 1126].map((at) => line(match, at)),
  ['＠バスケメンバー芳野に決定=1', '＠バスケメンバー渚に決定=0', '＠バスケメンバー秋生が助っ人に=0'])

// The match always loses with Fuko, Yukine or Ryou. Nagisa can reach
// the last-shot prompt only after Akio comes on as the substitute.
const roster = ['智代', '風子', '芳野', '有紀寧', '美佐枝', '渚', '杏', '椋']
const matchup = gate(match, 1288, roster.map((member) => `＠バスケメンバー${member}に決定==1`))
for (const [index, expected] of [1549, 1908, 2150, 2466, 2809, 2947, 4376, 4863].entries()) {
  reaches(match, matchup.arms[index].entry, expected)
}
const nagisaPlays = gate(match, 2947, [
  `(＠芽衣が練習見にくる==1)||((${meiVisits}==1)&&(${letMeiGoAlone}==1))`,
  '＠芽衣が練習見にくる==0',
])
reaches(match, nagisaPlays.arms[0].entry, 3174, [3174, 3289])
reaches(match, nagisaPlays.arms[1].entry, 3289, [3174, 3289])
const akio = gate(match, 3289, ['＠バスケメンバー秋生が助っ人に==1', '＠バスケメンバー秋生が助っ人に==0'])
reaches(match, akio.arms[0].entry, 3681, [3681, 3967])
reaches(match, akio.arms[1].entry, 3967, [3681, 3967])
const finalShot = '＠バスケ最後は俺に'
const loss = '＠バスケ試合に負けた'
for (const [menu, condition, lost] of [
  [1549, 1602, 1669], [2150, 2203, 2272], [2809, 2861, 2931], [3681, 3746, 3821], [4376, 4426, 4494],
]) {
  for (const index of [0, 1]) {
    const result = reaches(match, choice(match, menu, index), condition)
    assert.equal(result.assignments.some(({ line: at }) => line(match, at) === `${finalShot}=1`), index === 1)
  }
  const pass = gate(match, condition, [`${finalShot}==0`])
  reaches(match, pass.arms[0].entry, lost, [lost, 4868])
  reaches(match, other(pass), 4868, [lost, 4868])
  assert.equal(line(match, lost), `${loss}=1`)
}
for (const at of [1908, 2466, 3174, 3967, 4863]) assert.equal(line(match, at), `${loss}=1`)
const winningShot = gate(match, 4868, [`${finalShot}==1`])
reaches(match, winningShot.arms[0].entry, 4889)
const lostMatch = gate(match, 5238, [`${loss}==1`])
reaches(match, winningShot.arms[0].entry, 5238)
reaches(match, lostMatch.arms[0].entry, 5247)
assert.equal(node(match, 5247, 'jump').scene, '6445')
reaches(match, other(lostMatch), 6006, [5247, 6006])
assert.equal(node(match, 6006, 'jump').scene, '6501')
assert.equal(node('6445', 409, 'jump').scene, '6444')
const kouko = '＠２９日渚シナリオで公子さんと出会った'
assert.equal(line('6429', 543), `${kouko}=1`)
assert.equal(line('6729', 463), `${kouko}=1`)
const koumuraEnding = gate('6444', 773, [`${kouko}==1`])
reaches('6444', koumuraEnding.arms[0].entry, 775, [775, 791])
reaches('6444', other(koumuraEnding), 791, [775, 791])
assert.equal(node('6444', 775, 'jump').scene, '7300')
const firstClear = gate('7300', 648, ['＠幸村シナリオをクリアした==0'])
reaches('7300', firstClear.arms[0].entry, 654, [654, 666])
reaches('7300', other(firstClear), 666, [654, 666])
assert.equal(line('7300', 654), '＠光=＠光+1')

for (const [card, yes, no, expectedYes, expectedNo] of [
  ['p56_box_7_0', 'p56_box_8_0', 'p56_box_8_1', 'p56_box_9_0', 'p56_box_14_0'],
  ['p57_box_12_0', 'p57_box_13_0', 'p57_box_13_1', 'p57_box_14_0', 'p57_box_17_0'],
  ['p58_box_4_1', 'p58_box_5_0', 'p58_box_5_1', 'p58_box_6_0', 'p58_box_9_0'],
  ['p58_box_12_0', 'p58_box_13_0', 'p58_box_13_1', 'p58_box_14_0', 'p58_box_17_0'],
  ['p58_box_14_0', 'p58_box_15_0', 'p58_box_15_1', 'p58_box_16_0', 'p58_box_17_0'],
  ['p58_box_17_0', 'p58_box_18_0', 'p58_box_18_1', 'p58_box_19_0', 'p58_box_22_0'],
]) {
  next(chart, card, yes, no)
  next(chart, yes, expectedYes)
  next(chart, no, expectedNo)
}
for (const [card, target] of [
  ['p56_box_12_0', 'p56_box_13_0'], ['p56_box_12_1', 'p56_box_14_0'], ['p56_box_12_2', 'p56_box_14_0'],
  ['p57_box_3_0', 'p57_box_4_0'], ['p57_box_3_1', 'p57_box_4_1'],
  ['p57_box_7_0', 'p57_box_8_0'], ['p57_box_7_1', 'p57_box_9_0'],
  ['p57_box_15_0', 'p57_box_16_0'], ['p57_box_15_1', 'p57_box_17_0'],
  ['p58_box_3_0', 'p58_box_4_0'], ['p58_box_3_1', 'p58_box_4_1'],
  ['p58_box_7_0', 'p58_box_8_0'], ['p58_box_7_1', 'p58_box_9_0'],
  ['p58_box_20_0', 'p58_box_21_0'], ['p58_box_20_1', 'p58_box_22_0'],
]) next(chart, card, target)
for (const [card, target] of [
  ['p53_box_16_0', 'p53_box_17_0'], ['p53_box_16_1', 'p53_box_20_0'],
  ['p53_box_18_0', 'p54_box_0_0'], ['p53_box_18_1', 'p53_box_20_0'],
  ['p53_box_21_0', 'p53_box_22_0'], ['p53_box_22_0', 'p53_box_23_0'], ['p53_box_21_1', 'p53_box_22_1'],
]) next(nagisa, card, target)

for (const [key, checks] of [
  ['6428', [[1873, 'Have her play with Mei-chan'], [2577, '(intF[201] == 1) && (intF[208] == 1)'], [11883, 'Go with Misae-san']]],
  ['6430', [[3218, '(intF[829] == 1) && (intF[830] == 1) && (intF[610] == 1)'], [5055, 'Give Tomoyo'], [6956, 'Give Yoshino'], [9082, 'Give Misae'], [11828, 'Give him'], [14027, 'Let Kyou'], [19001, 'jump (6501)']]],
  ['6800', [[58063, '(intF[31] == 1) && (intF[826] == 1)']]],
  ['7300', [[2093, 'intG[0] = intG[0] + 1'], [2105, 'ReturnMenu']]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, fragment] of checks) assert.ok(english[at - 1]?.includes(fragment), `SEEN${key}.org:${at}`)
}

console.log('PASS: six basketball recruits, fallback team and substitutes, five last-shot variants, and Koumura’s ending')
