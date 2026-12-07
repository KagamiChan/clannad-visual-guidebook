import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const source = new Map()
const scenes = new Map()
for (const key of [
  '0415', '0418', '0419', '0420', '0421', '0422', '0423', '0424', '0426', '0666', '2418', '2419', '2421', '2422',
  '2423', '2424', '3415', '4417', '4418', '4419', '4420', '5418', '5419', '5421', '5422', '5423', '6418', '6419',
  '6420', '6421', '6423', '7100', '7500', '7600', '1004',
  '1005', '1006', '1008', '1009', '1428',
]) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, name), 'utf8')
  source.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}

const line = (key, number) => source.get(key)[number - 1].trim()
const node = (key, number, kind) => {
  const match = scenes.get(key).cfg.nodeAtLine.get(number)?.find((node) => node.kind === kind)
  assert.ok(match, `${key}:${number} ${kind}`)
  return match
}
const walk = (scene, entry, stopLines) => traverse({ scenes }, scene, entry, { stopLines: new Set(stopLines) })

// The April 21 morning flag comes from Nagisa's April 18 scene. Fuko's
// acquaintance is checked later, after the alternate mornings have rejoined.
assert.match(line('6418', 1252), /^＠１８日朋也がバスケ部だったことを知る=1$/)
assert.match(line('0421', 22), /^IF\(＠１８日朋也がバスケ部だったことを知る==1\)/)
const morningCall = node('0421', 24, 'farcall')
assert.deepEqual([morningCall.scene, morningCall.label], ['6421', 'Z00'])
const morning = node('0421', 22, 'if')
const nagisaMorning = walk('0421', morning.arms[0].entry, [104, 169])
assert.ok(nagisaMorning.stopped.some(({ sceneKey, line }) => sceneKey === '6421' && line === 104))
const commonMorning = walk('0421', morning.after, [59, 169])
assert.deepEqual(commonMorning.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [['0421', 59]])
assert.match(line('0421', 169), /^IF\(＠風子と知り合った==1\)/)
assert.match(line('0421', 171), /^FARCALL\(seen1421\)/)

function reaches(key, entry, candidates, expected) {
  const result = walk(key, entry, candidates)
  assert.deepEqual(result.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [expected])
  assert.deepEqual(result.gaps, [])
  assert.deepEqual(result.menus, [])
  assert.deepEqual(result.terminals, [])
  return result.assignments.map(({ sceneKey, line: at }) => line(sceneKey, at))
}

// The common morning skips Nagisa's cafeteria menu. Both declining to
// stay with her and skipping that menu leave its bread flag unset.
const bread = '＠２１日渚の涙パン食べた'
const cafeteria = node('6421', 104, 'menu')
for (const [index, end] of [[0, 240], [1, 384]]) {
  const writes = reaches('6421', dispatchEntry(cafeteria, index), [240, 384], ['6421', end])
  assert.equal(writes.includes(`${bread}=1`), index === 1)
  assert.equal(writes.includes('＠２１日風邪引かせたまま離脱=1'), index === 0)
}
assert.equal(line('0421', 454), `IF(${bread}==1){`)
assert.equal(node('0421', 456, 'farcall').scene, '6421')
const hill = node('2421', 39, 'menu')
const upTheHill = '＠２１日智代と坂上った'
for (const [index, end] of [[0, 208], [1, 53]]) {
  const writes = reaches('2421', dispatchEntry(hill, index), [53, 208], ['2421', end])
  assert.equal(writes.includes(`${upTheHill}=1`), index === 0)
}
assert.equal(line('0421', 276), `IF(${upTheHill}==1){`)
reaches('0421', node('0421', 276, 'if').arms[0].entry, [346], ['2421', 346])

// April 20 first checks the basketball conversation. Kotomi's lunch is
// checked only on the common branch.
const basketballConversation = '＠１８日朋也がバスケ部だったことを知る'
const kotomiLunch = '＠１８日ことみに会った'
const nagisaOn18 = node('6418', 583, 'if')
assert.equal(line('6418', 583), `IF(${kotomiLunch}==1){`)
reaches('6418', nagisaOn18.arms[0].entry, [1252, 1263], ['6418', 1263])
reaches('6418', nagisaOn18.after, [671], ['6418', 671])
for (const answer of [0, 1]) {
  reaches('6418', dispatchEntry(node('6418', 671, 'menu'), answer), [1252], ['6418', 1252])
}
assert.equal(line('6418', 1252), `${basketballConversation}=1`)

const april18Lunch = node('4418', 1019, 'if')
assert.equal(line('4418', 1019), 'IF(＠１６日演劇部を手伝う約束をした==0){')
reaches('4418', april18Lunch.arms[0].entry, [1180, 1269], ['4418', 1180])
reaches('4418', april18Lunch.arms[1].entry, [1027], ['4418', 1027])
for (const [answer, end] of [[0, 1180], [1, 1269]]) {
  reaches('4418', dispatchEntry(node('4418', 1027, 'menu'), answer), [1180, 1269], ['4418', end])
}
assert.equal(line('4418', 1180), `${kotomiLunch}=1`)

const morning20 = node('0420', 29, 'if')
assert.equal(line('0420', 29), `IF(${basketballConversation}==1){`)
reaches('0420', morning20.arms[0].entry, [52, 60], ['6420', 52])
reaches('0420', morning20.arms[1].entry, [52, 60], ['0420', 60])
const library20 = node('0420', 60, 'if')
assert.equal(line('0420', 60), `IF(${kotomiLunch}==1){`)
reaches('0420', library20.arms[0].entry, [427], ['4420', 427])
reaches('0420', library20.after, [115, 427], ['0420', 115])

// April 20: the common dorm branch reads the April 18 conversation flag.
assert.match(line('0418', 604), /^IF\(\(＠１５日に美佐枝にアドバイスした==1\)&&\(＠１７日に美佐枝にアドバイスした==1\)\)/)
assert.equal(line('0418', 728), '＠１８日に美佐枝にアドバイスした=1')
const advice = node('0420', 142, 'if')
assert.equal(line('0420', 142), 'IF(＠１８日に美佐枝にアドバイスした==1){')
assert.equal(node('0420', 76, 'goto').label, 'RYOU')
const stranger = node('0420', 115, 'menu')
reaches('0420', dispatchEntry(stranger, 1), [142], ['0420', 142])
const yoshino = node('0420', 125, 'if')
assert.equal(line('0420', 125), 'IF(＠芳野に学生編で出会った==0){')
reaches('0420', yoshino.arms[0].entry, [142, 310], ['0420', 142])
reaches('0420', yoshino.after, [142, 310], ['0420', 310])
for (const [menu, answer, returns, helped] of [[56, 0, 64, false], [270, 1, 306, false], [270, 0, 1277, true]]) {
  const writes = reaches('7100', dispatchEntry(node('7100', menu, 'menu'), answer), [64, 306, 1277], ['7100', returns])
  assert.equal(writes.includes('＠芳野に学生編で出会った=1'), helped)
}
for (const [key, guard, call] of [['0421', 590, 693], ['6421', 1002, 1126]]) {
  assert.equal(line(key, guard), 'IF(＠芳野に学生編で出会った==1){')
  reaches(key, node(key, guard, 'if').arms[0].entry, [call], [key, call])
  const guitarLesson = node(key, call, 'farcall')
  assert.deepEqual([guitarLesson.scene, guitarLesson.label], ['7100', 'Z01'])
}
reaches('7100', scenes.get('7100').cfg.labels.get('Z01'), [1589], ['7100', 1589])
assert.equal(line('7100', 1589), '＠春原、芳野にギターを教わった=1')
assert.equal(line('0422', 1410), 'IF(＠春原、芳野にギターを教わった==1){')
reaches('0422', node('0422', 1410, 'if').arms[0].entry, [1473], ['0422', 1473])
assert.equal(line('0422', 1473), '＠芳野のＣＤを買った=1')
const visit = node('0420', 145, 'farcall')
assert.deepEqual([visit.scene, visit.label], ['7500', 'Z00'])
reaches('0420', advice.arms[0].entry, [626], ['7500', 626])
const leaveRoom = node('7500', 626, 'menu')
const askAgain = '＠また美佐枝さんの部屋に来ることにした'
for (const answer of [0, 1]) {
  const writes = reaches('7500', dispatchEntry(leaveRoom, answer), [788], ['7500', 788])
  assert.equal(writes.includes(`${askAgain}=1`), answer === 0)
  assert.ok(writes.includes('＠２０日美佐枝の猫を見つけた=1'))
}

// April 21: a skipped or declined request leaves the return flag at zero.
// On the common evening, Yukine's prompt takes priority over Tomoyo's.
assert.match(line('0421', 499), /^ELSEIF\(＠また美佐枝さんの部屋に来ることにした==1\)/)
assert.match(line('0421', 503), /^IF\(\(＠有紀寧と会った==1\)&&\(＠有紀寧と話をした==1\)\)/)
assert.match(line('0421', 525), /^IF\(＠２１日昼休み智代と過ごした==1\)/)
assert.match(line('0421', 546), /^ELSEIF\(＠２１日昼休み智代と過ごした==0\)/)
const decide = node('0421', 495, 'if')
assert.equal(line('0421', 495), `IF(${askAgain}==0){`)
const withYukine = node('0421', 503, 'if')
const withTomoyo = node('0421', 525, 'if')
const eveningStops = [508, 530, 519, 541, 550, 725]
reaches('0421', decide.arms[0].entry, eveningStops, ['0421', 725])
reaches('0421', decide.arms[1].entry, [503], ['0421', 503])
reaches('0421', withYukine.arms[0].entry, eveningStops, ['0421', 508])
reaches('0421', withYukine.arms[1].entry, [525], ['0421', 525])
reaches('0421', withTomoyo.arms[0].entry, eveningStops, ['0421', 530])
reaches('0421', withTomoyo.arms[1].entry, eveningStops, ['0421', 550])
for (const [at, accept] of [[508, 519], [530, 541]]) {
  const prompt = node('0421', at, 'menu')
  reaches('0421', dispatchEntry(prompt, 0), eveningStops, ['0421', 725])
  reaches('0421', dispatchEntry(prompt, 1), eveningStops, ['0421', accept])
}
assert.ok(scenes.get('7500').cfg.labels.has('Z01'))
for (const at of [519, 541, 550]) {
  const transfer = node('0421', at, 'jump')
  assert.deepEqual([transfer.scene, transfer.label], ['7500', 'Z01'])
}
const chart = JSON.parse(fs.readFileSync('data/sections/public/13.json', 'utf8'))
const outgoing = (id) => chart.edges.filter(({ from }) => from === id).map(({ to }) => to)
assert.deepEqual(outgoing('p13_box_2_0'), ['p13_box_3_0'])
assert.deepEqual(outgoing('p13_box_2_1'), ['p14_box_0_1'])
assert.deepEqual(outgoing('p14_box_13_1'), ['p14_box_14_1'])
assert.equal(chart.nodes.find(({ id }) => id === 'p14_box_14_1').jumps[0].target.nodeId, 'p26_box_0_0')
assert.deepEqual(outgoing('p14_box_11_0'), ['p14_box_12_0'])
assert.deepEqual(outgoing('p14_box_11_1'), ['p13_box_19_0'])
assert.deepEqual(outgoing('p14_box_13_0'), ['p14_box_14_0'])
for (const [from, to] of [
  ['p13_box_9_0', 'p13_box_10_0'], ['p13_box_9_1', 'p13_box_12_1'],
  ['p13_box_13_2', 'p13_box_14_0'], ['p13_box_13_3', 'p14_box_10_1'],
]) assert.deepEqual(outgoing(from), [to], from)
assert.deepEqual(chart.nodes.find(({ id }) => id === 'p13_box_12_1').conditionRef, {
  sectionId: 'public/13', nodeId: 'p14_box_8_0',
})
assert.deepEqual(chart.nodes.find(({ id }) => id === 'p14_box_10_1').conditionRef, {
  sectionId: 'public/12', nodeId: 'p12_box_18_0',
})
const april20 = JSON.parse(fs.readFileSync('data/sections/public/12.json', 'utf8'))
for (const [from, to] of [
  ['p12_box_2_0', 'p12_box_3_0'], ['p12_box_2_1', 'p12_box_4_2'],
  ['p12_box_5_0', 'p12_box_7_0'], ['p12_box_5_1', 'p12_box_6_0'],
  ['p12_box_7_1', 'p12_box_16_1'], ['p12_box_9_1', 'p12_box_16_1'],
  ['p12_box_11_1', 'p12_box_16_1'], ['p12_box_13_1', 'p12_box_16_1'],
  ['p12_box_13_0', 'p12_box_15_0'], ['p12_box_17_0', 'p12_box_18_0'],
  ['p12_box_17_1', 'p12_box_18_1'],
]) {
  assert.deepEqual(april20.edges.filter((edge) => edge.from === from).map((edge) => edge.to), [to], from)
}

const auditDir = process.argv[2]
assert.ok(auditDir, 'Pass the local audit directory')
for (const [key, coordinates] of [
  ['0420', [[57, 'goto_unless (intF[9] == 1) @6'], [58, 'farcall (6420)'], [158, 'goto_unless (intF[405] == 1) @13'], [159, 'farcall (4420)'], [308, 'farcall (7500, 0)']]],
  ['0419', [[958, "select('To the library', 'To the club rooms', 'To the reference room')"], [972, 'farcall (5418)'], [977, 'farcall (5419)'], [988, "select('To the library', 'To the club rooms', 'Go home')"]]],
  ['0421', [[205, 'farcall (2421, 0)'], [715, 'farcall (2421, 1)'], [1252, 'farcall (5421)'], [1324, 'jump (7500, 1)'], [1352, 'jump (7500, 1)'], [1362, 'jump (7500, 1)']]],
  ['0422', [[742, 'farcall (5422)'], [747, 'farcall (5421)'], [1797, "select('Help', 'Don\\'t help')"], [2323, "select('Help', 'Don\\'t help')"]]],
  ['0423', [[1586, 'jump (666)'], [3743, "select('Talk to her in Sunohara\\'s place', 'Don\\'t talk to her')"]]],
  ['6423', [[3265, "select('Sleep', 'Go for a walk')"], [3393, "select('Call out to it', 'Do nothing')"]]],
  ['2423', [[6174, "select('About how for a long time, she had to stop school', 'About the fact that she\\'s trying to reform the drama club', 'About the fact that I saw her eating anpan')"]]],
  ['2424', [[2435, "select('Perhaps I just want to be with Tomoyo', 'Perhaps I just thought of her as a way to stave off boredom')"]]],
  ['7500', [[2044, "select('Ask whether I can come again', 'Don\\'t come again')"]]],
]) {
  const english = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [at, expected] of coordinates) assert.equal(english[at - 1].trim(), expected)
}

// Running from Mei rejoins the ordinary afternoon. If the April 22 encounter
// was Sunohara's first meeting with Yukine, it sets the meeting flag and
// skips the follow-up menu that can set the refusal flag.
const mei = node('0424', 989, 'menu')
for (const [index, expected] of [[0, 1101], [1, 1040]]) {
  const continuation = walk('0424', dispatchEntry(mei, index), [1040, 1101])
  assert.deepEqual(continuation.stopped.map(({ line }) => line), [expected])
  assert.deepEqual(continuation.gaps, [])
}
assert.equal(node('0424', 1040, 'jump').scene, '7400')
assert.match(line('0422', 299), /^ELSEIF\(＠春原と有紀寧出会った==0\)/)
assert.equal(line('0422', 292), 'IF((＠有紀寧と会った==1)&&(＠有紀寧と話をした==1)){')
assert.equal(line('0422', 294), 'IF(＠春原と有紀寧出会った==1){')
assert.equal(node('0421', 484, 'farcall').scene, '5421')
assert.equal(node('0422', 296, 'farcall').scene, '5422')
assert.equal(node('0422', 301, 'farcall').scene, '5421')
reaches('0422', node('0422', 296, 'farcall').id, [49], ['5422', 49])
const firstMeeting = node('0422', 301, 'farcall')
assert.ok(reaches('0422', firstMeeting.id, [677], ['5421', 677])
  .includes('＠春原と有紀寧出会った=1'))
node('5421', 677, 'return')
reaches('0422', firstMeeting.succ[0], [323], ['0422', 323])
const april22 = JSON.parse(fs.readFileSync('data/sections/public/15.json', 'utf8'))
for (const [from, to] of [['p17_box_3_0', 'p17_box_4_0'], ['p17_box_3_1', 'p15_box_10_0']]) {
  assert.deepEqual(april22.edges.filter((edge) => edge.from === from).map((edge) => edge.to), [to], from)
}

// Both variants show the same answers. Only the Kappei variant uses
// those answers to decide whether his story continues.
assert.equal(line('0422', 416), `IF(${bread}==1){`)
assert.equal(line('0422', 420), '＠２２日春原と一緒に帰られずにテレビイベントへ=1')
assert.equal(line('0422', 628), 'IF(＠２２日春原と一緒に帰られずにテレビイベントへ==1){')
assert.equal(line('0422', 905), 'IF(＠勝平出現==1){')
reaches('0422', node('0422', 628, 'if').arms[0].entry, [714, 914], ['0422', 714])
reaches('0422', node('0422', 905, 'if').arms[0].entry, [714, 914], ['0422', 914])
const carry = node('0422', 914, 'menu')
assert.ok(reaches('0422', dispatchEntry(carry, 0), [1072, 1137], ['0422', 1137])
  .some((write) => /^＠勝平出現=0\b/.test(write)))
reaches('0422', dispatchEntry(carry, 1), [1072, 1137], ['0422', 1072])
assert.deepEqual([node('0422', 1072, 'farcall').scene, node('0422', 1072, 'farcall').label], ['7600', 'Z01'])
assert.match(line('7600', 785), /^＠勝平出現=2\b/)

// P19: the April 17 replay checks how meeting Kotomi, following Sunohara
// and leaving Fuko's classroom set up the shared prerequisites.
const foretoldLateness = '＠占いで明日は遅刻'
const advisedMisae = '＠１５日に美佐枝にアドバイスした'
reaches('3415', dispatchEntry(node('3415', 135, 'menu'), 1), [348, 374], ['3415', 374])
assert.equal(line('3415', 348), `${foretoldLateness}=1`)
const misae15 = node('0415', 2196, 'menu')
reaches('0415', dispatchEntry(misae15, 1), [2336, 2368], ['0415', 2368])
assert.equal(line('0415', 2336), `${advisedMisae}=1`)

const helpedTomoyo = '＠１８日智代を助けた'
const stoppedSunohara = '＠春原に智代リベンジやめさせた'
const council = '＠１７日智代が生徒会を目指していることを知った'
const lunchWithTomoyo = '＠２１日昼休み智代と過ごした'
const keptTomoyo = '＠２２日智代シナリオ離脱しなかった'
const stayedWithTomoyo = '＠２２日智代と一緒にいることにした'
reaches('2418', dispatchEntry(node('2418', 153, 'menu'), 0), [224, 512], ['2418', 512])
reaches('2418', dispatchEntry(node('2418', 512, 'menu'), 1), [653], ['2418', 653])
assert.equal(line('2418', 653), '＠１８日智代勧誘される=1')
assert.equal(line('0418', 557), 'IF(＠１８日智代勧誘される==1){')
reaches('0418', node('0418', 557, 'if').arms[0].entry, [697], ['2418', 697])
reaches('2418', dispatchEntry(node('2418', 697, 'menu'), 0), [1067], ['2418', 1067])
assert.equal(line('2418', 1067), `${helpedTomoyo}=1`)
assert.equal(line('0419', 91), `IF(${council}==1){`)
assert.equal(node('0419', 93, 'farcall').scene, '2419')
assert.equal(line('2419', 131), `IF(${helpedTomoyo}==1){`)
reaches('2419', dispatchEntry(node('2419', 133, 'menu'), 0), [186], ['2419', 186])
assert.equal(line('2419', 186), `${stoppedSunohara}=1`)
assert.equal(line('2421', 33), `IF(${stoppedSunohara}==0){`)
assert.equal(line('0421', 87), `IF(${council}==1){`)
assert.equal(node('0421', 89, 'farcall').scene, '2421')

const oldBuilding = node('0419', 369, 'menu')
reaches('0419', dispatchEntry(node('0419', 340, 'menu'), 0), [365], ['0419', 365])
const availableRooms = node('0419', 365, 'if')
assert.equal(line('0419', 365), 'IF((＠有紀寧と会った==0)||(＠有紀寧と話をした==1)){')
assert.equal(line('0419', 399), 'ELSEIF((＠有紀寧と会った==1)&&(＠有紀寧と話をした==0)){')
reaches('0419', availableRooms.arms[0].entry, [369, 403], ['0419', 369])
reaches('0419', availableRooms.arms[1].entry, [369, 403], ['0419', 403])
reaches('0419', dispatchEntry(oldBuilding, 2), [386], ['0419', 386])
const knowsYukine = node('0419', 386, 'if')
assert.equal(line('0419', 386), 'IF(＠有紀寧と会った==0){')
reaches('0419', knowsYukine.arms[0].entry, [318], ['5418', 318])
assert.equal(line('5418', 318), '＠有紀寧と会った=1')
assert.equal(line('5418', 453), '＠有紀寧と話をした=1')
const firstYukine = node('5418', 320, 'menu')
const leaveYukine = reaches('5418', dispatchEntry(firstYukine, 0), [381, 453], ['5418', 381])
assert.ok(!leaveYukine.includes('＠有紀寧と話をした=1'))
reaches('5418', dispatchEntry(firstYukine, 1), [381, 453], ['5418', 453])
assert.equal(line('5418', 455), 'IF(＠日付日==19){')
reaches('5418', node('5418', 455, 'if').arms[0].entry, [480], ['5418', 480])
reaches('0419', knowsYukine.arms[1].entry, [138], ['5419', 138])
assert.equal(line('5419', 138), '＠１９日に有紀寧と二回目の出会いをした=1')
for (const [menu, index] of [[369, 0], [369, 1], [403, 0], [403, 1], [403, 2]]) {
  reaches('0419', dispatchEntry(node('0419', menu, 'menu'), index), [516], ['0419', 516])
}
for (const call of [388, 393]) {
  reaches('0419', node('0419', call, 'farcall').succ[0], [516], ['0419', 516])
}
const bookstore = node('0419', 533, 'if')
assert.equal(line('0419', 533), `IF(${kotomiLunch}==1){`)
reaches('0419', bookstore.arms[0].entry, [69], ['4419', 69])
reaches('0419', bookstore.arms[1].entry, [551], ['0419', 551])
const ignoredScissors = '＠１７日どうでもいいので放っておく'
for (const answer of [0, 1]) {
  const writes = reaches('4417', dispatchEntry(node('4417', 378, 'menu'), answer), [677], ['4417', 677])
  assert.equal(writes.includes(`${ignoredScissors}=1`), answer === 1)
}
const skipBookstore = node('4419', 69, 'if')
assert.equal(line('4419', 69), `IF(${ignoredScissors}==1){ goto #HOUTTEOKU }`)
reaches('4419', skipBookstore.arms[0].entry, [72, 635], ['4419', 635])
reaches('4419', skipBookstore.after, [72, 635], ['4419', 72])
for (const [menu, next, gainingAnswer] of [[72, 635, 0], [635, 872, 1]]) {
  for (const answer of [0, 1]) {
    const writes = reaches('4419', dispatchEntry(node('4419', menu, 'menu'), answer), [next], ['4419', next])
    assert.equal(writes.some((write) => write.startsWith('＠ことみ感情度フラグ+=1')), answer === gainingAnswer)
  }
}
const april19 = JSON.parse(fs.readFileSync('data/sections/public/10.json', 'utf8'))
for (const [from, to] of [
  ['p10_box_12_0', 'p10_box_13_0'], ['p10_box_12_1', 'p10_box_15_0'],
  ['p10_box_14_0', 'p10_box_15_0'], ['p10_box_14_1', 'p10_box_15_0'],
  ['p11_box_1_0', 'p11_box_4_0'], ['p11_box_1_1', 'p11_box_2_0'], ['p11_box_3_0', 'p11_box_4_0'],
  ['p11_box_3_1', 'p11_box_10_0'], ['p11_box_5_2', 'p11_box_6_0'], ['p11_box_7_0', 'p11_box_8_0'],
  ['p11_box_7_1', 'p10_box_10_0'], ['p11_box_9_0', 'p10_box_10_0'], ['p11_box_9_1', 'p10_box_10_0'],
]) {
  assert.deepEqual(april19.edges.filter((edge) => edge.from === from).map((edge) => edge.to), [to], from)
}

assert.equal(line('4420', 1060).split(';')[0].trim(), '＠２０日ことみルート確定=1')
reaches('4420', dispatchEntry(node('4420', 427, 'menu'), 0), [481, 1060], ['4420', 481])

reaches('2421', dispatchEntry(node('2421', 346, 'menu'), 0), [405, 744], ['2421', 744])
const stayedForLunch = reaches('2421', dispatchEntry(node('2421', 744, 'menu'), 0), [1123], ['2421', 1123])
assert.ok(stayedForLunch.includes(`${lunchWithTomoyo}=1`))
assert.equal(line('0422', 63), `IF(${lunchWithTomoyo}==1){`)
reaches('0422', node('0422', 63, 'if').arms[0].entry, [57], ['2422', 57])
for (const answer of [0, 1]) {
  reaches('2422', dispatchEntry(node('2422', 57, 'menu'), answer), [265], ['2422', 265])
}
reaches('2422', dispatchEntry(node('2422', 265, 'menu'), 0), [336, 447], ['2422', 336])
reaches('2422', dispatchEntry(node('2422', 265, 'menu'), 1), [336, 447], ['2422', 447])
assert.equal(line('2422', 447), `${keptTomoyo}=1`)
assert.equal(line('0422', 341), `IF(${keptTomoyo}==1){`)
assert.deepEqual([node('0422', 343, 'farcall').scene, node('0422', 343, 'farcall').label], ['2422', 'Z02'])

const prerequisites = new Map([
  [foretoldLateness, 0], ['＠１６日演劇部を手伝う約束をした', 1],
  [kotomiLunch, 1], ['＠２０日ことみルート確定', 0],
  ['＠風子と出会っている', 1], ['＠１７日風子からナイフを奪った', 0],
  ['＠有紀寧と会った', 1], ['＠有紀寧と話をした', 0], [advisedMisae, 0],
])
const forbiddenGate = node('0423', 619, 'if')
const forbiddenCondition = line('0423', forbiddenGate.arms[0].line).match(/^IF\((.*)\)\{$/)[1]
const declarations = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, '_CL_sys01.inc'), 'utf8')
const flagIds = new Map([...declarations.matchAll(/^#DEFINE\s+(＠[^\s]+)\s+F\[(\d+)\]/gm)]
  .map(([, name, number]) => [name, Number(number)]))
const englishCondition = forbiddenCondition.replace(/＠[^()=!&|]+/g, (flag) => {
  assert.ok(flagIds.has(flag), flag)
  return `intF[${flagIds.get(flag)}]`
})
const englishApril23 = fs.readFileSync(path.join(auditDir, 'english/SEEN0423.org'), 'utf8').split(/\r?\n/)
assert.equal(englishApril23[1580].replace(/\s+/g, ''), `goto_unless(${englishCondition})@45`)

function canSeeInvitation(flags) {
  const expression = forbiddenCondition.replace(/(＠[^()=!&|]+)==([01])/g, (_, flag, required) => {
    assert.ok(flags.has(flag), flag)
    return flags.get(flag) === Number(required) ? '1' : '0'
  })
  assert.match(expression, /^[01()&|]+$/)
  return Boolean(Function(`return ${expression}`)())
}
for (const remains of [0, 1]) {
  const flags = new Map([...prerequisites, [lunchWithTomoyo, 1], [keptTomoyo, remains], [stayedWithTomoyo, 0]])
  assert.ok(canSeeInvitation(flags))
  for (const [flag, value] of prerequisites) {
    assert.ok(!canSeeInvitation(new Map(flags).set(flag, 1 - value)), flag)
  }
}
assert.ok(!canSeeInvitation(new Map([...prerequisites, [lunchWithTomoyo, 0], [keptTomoyo, 0], [stayedWithTomoyo, 0]])))
assert.ok(!canSeeInvitation(new Map([...prerequisites, [lunchWithTomoyo, 1], [keptTomoyo, 1], [stayedWithTomoyo, 1]])))
reaches('0423', forbiddenGate.arms[0].entry, [621, 639], ['0423', 621])
reaches('0423', forbiddenGate.after, [621, 639], ['0423', 639])
const forbidden = node('0423', 621, 'menu')
reaches('0423', dispatchEntry(forbidden, 0), [568, 639], ['0666', 568])
reaches('0423', dispatchEntry(forbidden, 1), [568, 639], ['0423', 639])
assert.equal(line('0666', 568), '@RETURNMENU_NOFADEOUT')
const april23 = JSON.parse(fs.readFileSync('data/sections/public/18.json', 'utf8'))
assert.deepEqual(april23.edges.filter(({ from }) => from === 'p19_box_5_0').map(({ to }) => to), ['p19_box_6_0'])
assert.equal(april23.nodes.find(({ id }) => id === 'p19_box_6_0').kind, 'quit')

// Nagisa's scene contains its own version of the Fuko hallway. It returns
// straight to the TV or phone, bypassing the common lunch and afternoon.
assert.equal(line('0423', 31), `IF(${bread}==1){`)
const nagisaDay = node('0423', 33, 'farcall')
assert.equal(nagisaDay.scene, '6423')
const puzzled = node('6423', 924, 'menu')
for (const answer of [0, 1]) {
  reaches('6423', dispatchEntry(puzzled, answer), [1063], ['6423', 1063])
}
const callsToFuko = '＠風子を呼び止めた回数=＠風子を呼び止めた回数+1'
for (const [key, at, walkAt, callAt, prankAt, next] of [
  ['0423', 744, 756, 795, 803, 837],
  ['6423', 1063, 1073, 1113, 1121, 1190],
]) {
  const knowsFuko = node(key, at, 'if')
  assert.equal(line(key, at), 'IF(＠風子と知り合った==1){')
  reaches(key, knowsFuko.arms[0].entry, [walkAt, next], [key, walkAt])
  reaches(key, knowsFuko.after, [walkAt, next], [key, next])
  const walkOrSleep = node(key, walkAt, 'menu')
  reaches(key, dispatchEntry(walkOrSleep, 0), [callAt, next], [key, next])
  reaches(key, dispatchEntry(walkOrSleep, 1), [callAt, next], [key, callAt])
  const callOrIgnore = node(key, callAt, 'menu')
  assert.ok(reaches(key, dispatchEntry(callOrIgnore, 0), [prankAt, next], [key, prankAt]).includes(callsToFuko))
  assert.equal(node(key, prankAt, 'farcall').scene, '1003')
  assert.ok(!reaches(key, dispatchEntry(callOrIgnore, 1), [prankAt, next], [key, next]).includes(callsToFuko))
}
reaches('0423', nagisaDay.succ[0], [619, 744, 1344], ['0423', 1344])

// On the common path, a previous explicit refusal skips the spell.
assert.equal(line('0423', 711), 'IF(＠春原と有紀寧出会った==1){')
const yukineLunch = node('0423', 713, 'farcall')
assert.equal(yukineLunch.scene, '5423')
const declinedYukine = '＠２２日有紀寧に会いにいくのをやめた'
const visitYukine = node('5422', 49, 'menu')
assert.ok(!reaches('5422', dispatchEntry(visitYukine, 0), [404], ['5422', 404]).includes(`${declinedYukine}=1`))
assert.ok(reaches('5422', dispatchEntry(visitYukine, 1), [169], ['5422', 169]).includes(`${declinedYukine}=1`))
assert.equal(line('5423', 8), `IF(${declinedYukine}==1){`)
const spellGate = node('5423', 8, 'if')
reaches('5423', spellGate.arms[0].entry, [51, 438], ['5423', 51])
reaches('5423', spellGate.after, [51, 438], ['5423', 438])

// Staying with Tomoyo bypasses the common lunch and Mei's phone call. In
// Tomoyo's scene, knowledge of Nagisa's plans unlocks the excuse menu.
for (const [index, end] of [[0, 1837], [1, 1595]]) {
  const writes = reaches('2422', dispatchEntry(node('2422', 1395, 'menu'), index), [1595, 1837], ['2422', end])
  assert.equal(writes.includes(`${stayedWithTomoyo}=1`), index === 0)
}
for (const at of [579, 849]) assert.equal(line('0423', at), `IF(${stayedWithTomoyo}==1){`)
assert.equal(node('0423', 588, 'goto').label, 'GOGO')
assert.equal(node('0423', 853, 'goto').label, 'OWARI')
const dramaClub = '＠渚が演劇部志望だと知る'
const courtyard = node('0415', 1500, 'menu')
for (const answer of [0, 1]) {
  const writes = reaches('0415', dispatchEntry(courtyard, answer), [1618], ['0415', 1618])
  assert.equal(writes.includes(`${dramaClub}=1`), answer === 1)
}
assert.equal(line('2423', 1774), `IF(${dramaClub}==0){`)
const excuseGate = node('2423', 1774, 'if')
reaches('2423', excuseGate.arms[0].entry, [1920, 1927], ['2423', 1920])
reaches('2423', excuseGate.after, [1920, 1927], ['2423', 1927])
const excuse = node('2423', 1927, 'menu')
for (const [answer, end] of [[0, 1920], [1, 2083], [2, 1920]]) {
  const writes = reaches('2423', dispatchEntry(excuse, answer), [1920, 2083], ['2423', end])
  assert.equal(writes.includes('＠智代２３日に教師に追及された=1'), answer !== 1)
}

for (const [from, to] of [
  ['p18_box_12_0', 'p19_box_14_0'], ['p18_box_12_1', 'p19_box_14_0'],
  ['p19_box_1_1', 'p19_box_14_0'], ['p19_box_1_0', 'p19_box_2_0'],
  ['p19_box_10_0', 'p19_box_11_0'], ['p19_box_10_1', 'p19_box_14_0'],
  ['p20_box_1_0', 'p20_box_2_0'], ['p20_box_1_1', 'p20_box_4_0'],
]) {
  assert.deepEqual(april23.edges.filter((edge) => edge.from === from).map((edge) => edge.to), [to], from)
}

// Avoiding Mei on April 24 rejoins the day, but her visit flag still
// takes precedence over the baseball route on April 26.
const phone = node('0423', 1344, 'menu')
for (const answer of [0, 1]) {
  const writes = reaches('0423', dispatchEntry(phone, answer), [1924], ['0423', 1924])
  assert.equal(writes.includes('＠芽衣が来ることになった=1'), answer === 0)
}
assert.equal(line('0426', 490), 'IF(＠芽衣が来ることになった==1){')
const meiVisit = node('0426', 490, 'if')
reaches('0426', meiVisit.arms[0].entry, [515, 876], ['0426', 876])
reaches('0426', meiVisit.after, [515, 876], ['0426', 515])
assert.equal(node('0426', 876, 'jump').scene, '0444')

// The failed or absent drama-club excuse leaves the reprimand flag set.
// April 24 skips the Tomoyo prompt and rejoins the game in that state.
const reprimanded = '＠智代２３日に教師に追及された'
const wantsTomoyo = '＠智代と居たいだけ'
assert.equal(line('2424', 748), `IF(${reprimanded}==0){`)
const tomoyoThoughts = node('2424', 748, 'if')
reaches('2424', tomoyoThoughts.arms[0].entry, [752, 983], ['2424', 752])
reaches('2424', tomoyoThoughts.after, [752, 983], ['2424', 983])
for (const index of [0, 1]) {
  const writes = reaches('2424', dispatchEntry(node('2424', 752, 'menu'), index), [983], ['2424', 983])
  assert.equal(writes.includes(`${wantsTomoyo}=1`), index === 0)
}
assert.equal(line('2424', 983), `IF((${wantsTomoyo}==0)||(${reprimanded}==1)){`)
const tomoyoExit = node('2424', 983, 'if')
assert.ok(reaches('2424', tomoyoExit.arms[0].entry, [1193, 1386], ['2424', 1193])
  .includes('＠２４日智代シナリオ離脱=1'))
assert.ok(!reaches('2424', tomoyoExit.after, [1193, 1386], ['2424', 1386])
  .includes('＠２４日智代シナリオ離脱=1'))
assert.equal(node('0424', 146, 'goto').label, 'ZIRION')
assert.equal(node('0424', 160, 'jump').scene, '2425')
assert.match(line('5422', 167), /^＠２２日有紀寧に会いにいくのをやめた=1$/)
assert.match(line('0424', 1101), /^IF\(\(＠春原と有紀寧出会った==1\)&&\(＠２２日有紀寧に会いにいくのをやめた==0\)\)/)
assert.equal(node('0424', 1105, 'jump').scene, '5424')
assert.match(line('0424', 1137), /^IF\(＠２３日ジュースを買いにいった==1\)/)
const yukineGate = node('0424', 1101, 'if')
const hallwayGate = node('0424', 1137, 'if')
for (const [entry, expected] of [
  [yukineGate.arms[0].entry, 1105], [yukineGate.arms[1].entry, 1137],
  [hallwayGate.arms[0].entry, 1150], [hallwayGate.after, 1422],
]) {
  const trace = walk('0424', entry, [1105, 1137, 1150, 1422])
  assert.deepEqual(trace.stopped.map(({ line }) => line), [expected])
  assert.deepEqual(trace.gaps, [])
  assert.deepEqual(trace.menus, [])
  assert.deepEqual(trace.terminals, [])
}
node('0424', 1150, 'menu')
node('0424', 1422, 'menu')
const meiChart = JSON.parse(fs.readFileSync('data/sections/public/21.json', 'utf8'))
for (const [id, target] of [
  ['p21_box_6_0', 'p21_box_7_0'], ['p21_box_6_1', 'p21_box_11_0'],
  ['p21_box_16_0', 'p21_box_17_0'], ['p21_box_16_1', 'p21_box_19_0'],
  ['p22_box_8_0', 'p22_box_9_0'], ['p22_box_8_1', 'p22_box_10_0'],
  ['p22_box_11_1', 'p22_box_15_0'], ['p22_box_13_0', 'p22_box_14_0'], ['p22_box_13_1', 'p22_box_15_0'],
  ['p22_box_16_0', 'p22_box_17_0'], ['p22_box_16_1', 'p21_box_11_0'],
]) {
  assert.deepEqual(meiChart.edges.filter(({ from }) => from === id).map(({ to }) => to), [target], id)
}
assert.deepEqual(meiChart.edges.filter(({ from }) => from === 'p21_box_5_0').map(({ to }) => to).sort(),
  ['p21_box_6_0', 'p21_box_6_1'])
assert.equal(meiChart.nodes.find(({ id }) => id === 'p22_box_14_0').jumps[0].target.nodeId, 'p31_box_0_0')

// The 24th, 26th and 28th flags are written at menu entry. The 25th
// selection requires the 24th menu, so it cannot rescue a missed 24th.
assert.match(line('1004', 289), /^＠２４日は悪戯をした=1$/)
node('1004', 292, 'menu')
assert.match(line('1005', 85), /^IF\(＠２４日は悪戯をした==0\)/)
node('1005', 107, 'return')
assert.match(line('1005', 121), /^＠２５日は悪戯をした=1$/)
assert.match(line('1006', 7), /^IF\(\(＠２４日は悪戯をした==0\)&&\(＠２５日は悪戯をした==0\)\)/)
assert.match(line('1006', 48), /^＠２６日は悪戯をした=1$/)
node('1006', 52, 'menu')
assert.match(line('1428', 3217), /^IF\(＠２６日は悪戯をした==1\)/)
node('1428', 3219, 'menu')
assert.match(line('1008', 17), /^＠２８日は悪戯をした=1$/)
node('1008', 21, 'menu')
assert.match(line('1009', 15), /^IF\(＠２８日は悪戯をした==0\)/)
assert.match(line('1009', 19), /^GOTO #SANAEPAN$/)

console.log('PASS: April 19–24 branch conditions, Misae and Kappei continuations, the Forbidden Relationship ending, and Fuko’s later prank-menu prerequisites')
