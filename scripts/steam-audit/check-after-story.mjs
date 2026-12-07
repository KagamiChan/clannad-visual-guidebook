import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { parseScene } from '../siglus/parse-ss.mjs'
import { traverse } from '../siglus/verify.mjs'

const auditDir = process.argv[2]
assert.ok(process.env.CLANNAD_SS_DIR && auditDir, 'Set CLANNAD_SS_DIR and pass the local audit directory')
const sources = new Map()
const scenes = new Map()
for (const key of ['0422', '6502', '6514', '6800', '6801', '6802', '6803', '6900', '7000', '7100', '7200', '9999']) {
  const name = `seen${key}.ss`
  const script = fs.readFileSync(path.join(process.env.CLANNAD_SS_DIR, name), 'utf8')
  sources.set(key, script.split(/\r?\n/))
  const scene = parseScene(script, name)
  scenes.set(key, { scene, cfg: buildCfg(scene) })
}
const sourceLine = (key, line) => sources.get(key)[line - 1].trim()
function node(key, line, kind) {
  const match = scenes.get(key).cfg.nodeAtLine.get(line)?.find((item) => item.kind === kind)
  assert.ok(match, `seen${key}.ss:${line} ${kind}`)
  return match
}

function takeArm(key, line, flags) {
  const gate = node(key, line, 'if')
  const selected = gate.arms.find((arm) => {
    const guard = sourceLine(key, arm.line).match(/^(?:ELSE)?IF\((.*)\)\s*\{/)[1]
    const expression = guard.replace(/＠[^()&|<>=]+/g, (flag) => {
      assert.ok(Object.hasOwn(flags, flag), flag)
      return String(flags[flag])
    })
    assert.match(expression, /^[0-9()&|<>= ]+$/)
    return Function(`return (${expression})`)()
  })
  return selected?.entry ?? gate.elseEntry ?? gate.after
}

function reaches(key, entry, expected, boundaries = [expected]) {
  const trace = traverse({ scenes }, key, entry, { stopLines: new Set(boundaries) })
  assert.deepEqual(trace.gaps, [])
  assert.equal(trace.budgetExceeded, false)
  assert.deepEqual(trace.menus, [])
  assert.deepEqual(trace.terminals, [])
  assert.deepEqual(trace.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [[key, expected]])
}
const target = (key, line, kind) => {
  const transfer = node(key, line, kind)
  return [transfer.scene, transfer.label]
}
const section = JSON.parse(fs.readFileSync('data/sections/after-story/62.json', 'utf8'))
function chartNext(id, ...expected) {
  assert.deepEqual(section.edges.filter(({ from }) => from === id).map(({ to }) => to).sort(), expected.sort(), id)
}

// P62–63. Replay every choice up to the next displayed date or menu,
// including the actual return from the opening Illusionary World scene.
const openingMenus = [62, 63].flatMap((page) =>
  JSON.parse(fs.readFileSync(`data/menus/pages/${page}.json`, 'utf8')).menus,
)
const openingDates = [
  [3125, 5, 'p62_box_3_0', 3443],
  [3647, 6, 'p62_box_7_0', 4303],
  [5108, 9, 'p62_box_13_0', 5482],
  [6476, 12, 'p63_box_0_0', 6560],
  [6704, 13, 'p63_box_4_0', 6897],
  [7625, 16, 'p63_box_13_0', 7835],
]
const openingLandings = new Map([
  ...openingMenus.map(({ menuLine, parentId }) => [menuLine, parentId]),
  ...openingDates.map(([line, , id]) => [line, id]),
  [10221, 'p64_box_0_0'],
  [10357, 'p64_box_1_0'],
])
const openingStops = [...openingLandings.keys()]
assert.deepEqual(target('6800', 27, 'farcall'), ['6900', 'Z11'])
reaches('6900', scenes.get('6900').cfg.labels.get('Z11'), 1366)
node('6900', 1366, 'return')
reaches('6800', node('6800', 27, 'farcall').id, 3125, openingStops)
chartNext('p62_box_0_0', 'p62_box_1_0')
chartNext('p62_box_1_0', 'p62_box_3_0')
const openingCopy = Object.fromEntries(['zh', 'ja', 'en'].map((lang) => [
  lang, JSON.parse(fs.readFileSync(`data/locales/${lang}/sections/after-story/62.json`, 'utf8')).values,
]))
for (const [line, day, id, next] of openingDates) {
  const date = `5月${day}日`
  assert.ok(sourceLine('6800', line).normalize('NFKC').includes(date))
  const textId = `node.${id}.text`
  assert.equal(openingCopy.zh[textId], date)
  assert.equal(openingCopy.ja[textId], date)
  assert.equal(openingCopy.en[textId], `May ${day}`)
  reaches('6800', node('6800', line, 'effect').succ[0], next, openingStops)
  chartNext(id, openingLandings.get(next))
}
reaches('6800', node('6800', 10221, 'effect').succ[0], 10357, openingStops)
chartNext('p64_box_0_0', 'p64_box_1_0')

const openingOutcomes = new Map([
  [3443, [3647, 3647]], [4303, [5108, 4392]], [4392, [5108, 5108]],
  [5482, [6020, 6020]], [6020, [6476, 6476]], [6560, [6704, 6704]],
  [6897, [6911, 7011, 7625]], [6911, [7625, 7011, 7625]], [7011, [7625, 7625, 7625]],
  [7835, [10221, 10221]],
])
assert.deepEqual(openingMenus.map(({ menuLine }) => menuLine).sort((a, b) => a - b), [...openingOutcomes.keys()])
for (const { menuLine, parentId, choices } of openingMenus) {
  const menu = node('6800', menuLine, 'menu')
  const outcomes = openingOutcomes.get(menuLine)
  assert.equal(menu.menu.entries.length, outcomes.length)
  assert.equal(choices.length, outcomes.length)
  chartNext(parentId, ...choices.map(({ nodeId }) => nodeId))
  for (const choice of choices) {
    const destination = outcomes[choice.index]
    reaches('6800', dispatchEntry(menu, choice.index), destination, openingStops)
    chartNext(choice.nodeId, openingLandings.get(destination))
  }
}

// P64. Replay the gate on either Sanae path and trace both FARCALL continuations.
const cd = '＠芳野のＣＤを買った'
const clearedUshio = '＠子育て編クリアした'
assert.equal(sourceLine('0422', 1473), `${cd}=1`)
assert.equal(sourceLine('6514', 729), `＠${cd}=${cd}`)
assert.equal(sourceLine('6800', 12), `${cd}=＠${cd}`)
assert.equal(sourceLine('6802', 8122), `${clearedUshio}=1`)
for (const [gate, call] of [[10748, 10761], [10783, 10788]]) {
  for (const bought of [0, 1]) {
    for (const cleared of [0, 1]) {
      const entry = takeArm('6800', gate, { [cd]: bought, [clearedUshio]: cleared })
      reaches('6800', entry, bought || cleared ? call : 11028, [call, 11028])
    }
  }
  assert.deepEqual(target('6800', call, 'farcall'), ['7100', 'Z02'])
  reaches('6800', node('6800', call, 'farcall').succ[0], 11028)
}
chartNext('p64_box_13_0', 'p64_box_14_0', 'p64_yoshino_radio', 'p64_box_14_1')
chartNext('p64_box_14_0', 'p64_box_15_0')
chartNext('p64_yoshino_radio', 'p65_box_0_0')
chartNext('p64_box_14_1', 'p65_box_0_0')
reaches('7100', scenes.get('7100').cfg.labels.get('Z02'), 1623)
for (const [bought, outcome] of [[0, 1634], [1, 1658]]) {
  reaches('7100', takeArm('7100', 1623, { [cd]: bought }), outcome, [1634, 1658])
}
for (const [menu, index, outcome, card, next] of [
  [1658, 0, 1706, 'p64_box_16_0', 'p64_box_17_0'],
  [1658, 1, 1682, 'p64_box_16_1', 'p65_box_0_0'],
  [1706, 0, 1722, 'p64_box_18_1', 'p65_box_0_0'],
  [1706, 1, 2387, 'p64_box_18_0', 'p64_box_19_0'],
  [2387, 0, 2410, 'p64_box_20_1', 'p65_box_0_0'],
  [2387, 1, 2729, 'p64_box_20_0', 'p64_box_21_0'],
  [2729, 0, 4473, 'p64_box_22_0', 'p65_box_0_0'],
  [2729, 1, 4473, 'p64_box_22_1', 'p65_box_0_0'],
]) {
  reaches('7100', dispatchEntry(node('7100', menu, 'menu'), index), outcome)
  chartNext(card, next)
}
for (const line of [1634, 1682, 1722, 2410, 4478]) node('7100', line, 'return')
reaches('7100', node('7100', 4473, 'effect').id, 4478)
node('6800', 11028, 'menu')

// P65–66. The completed CD scene enables Yoshino's award scene.
const makingCd = '＠芳野ＣＤを作り始めた'
assert.equal(sourceLine('7100', 4473), `${makingCd}=1`)
reaches('6800', takeArm('6800', 12951, { [makingCd]: 1 }), 12953)
assert.equal(takeArm('6800', 12951, { [makingCd]: 0 }), node('6800', 12951, 'if').after)
assert.deepEqual(target('6800', 12953, 'farcall'), ['7100', 'Z03'])
reaches('7100', scenes.get('7100').cfg.labels.get('Z03'), 4932)
for (const cdStarted of [0, 1]) {
  reaches('6800', takeArm('6800', 12951, { [makingCd]: cdStarted }), 13430)
}
chartNext('p65_box_10_0', 'p65_box_11_0', 'p65_box_11_1')
chartNext('p65_box_11_0', 'p65_box_12_0')
chartNext('p65_box_11_1', 'p65_box_13_0')
chartNext('p65_box_12_0', 'p65_box_13_0')

const skippedFather = '＠同棲編・親父に会わなかった'
const leftFather = '＠同棲編・親父に会ったけど途中で帰った'
for (const [line, flag] of [[11170, skippedFather], [11862, leftFather]]) {
  assert.equal(sourceLine('6800', line), `${flag}=1`)
  reaches('6800', node('6800', line, 'effect').id, 12615)
}
for (const [skipped, left] of [[0, 0], [1, 0], [0, 1]]) {
  const entry = takeArm('6800', 14591, { [skippedFather]: skipped, [leftFather]: left })
  reaches('6800', entry, skipped || left ? 14725 : 16396, [14725, 16396])
}
node('6800', 14725, 'title-menu')
chartNext('p66_box_1_0', 'p66_box_2_0')
chartNext('p66_box_1_1', 'p66_box_2_1')
chartNext('p66_box_1_2', 'p66_box_2_0')

// P65. The father visit and homework choices rejoin before Akio's offer.
for (const [menu, index, line, card, next] of [
  [11028, 0, 11170, 'p65_box_1_1', 'p65_box_4_0'],
  [11028, 1, 11780, 'p65_box_1_0', 'p65_box_2_0'],
  [11780, 0, 11862, 'p65_box_3_0', 'p65_box_4_0'],
  [11780, 1, 12615, 'p65_box_3_1', 'p65_box_4_0'],
  [12615, 0, 12666, 'p65_box_5_0', 'p65_box_6_0'],
  [12615, 1, 12951, 'p65_box_5_1', 'p65_box_10_0'],
  [12666, 0, 12704, 'p65_box_7_0', 'p65_box_8_0'],
  [12666, 1, 12951, 'p65_box_7_1', 'p65_box_10_0'],
  [12704, 0, 12951, 'p65_box_9_0', 'p65_box_10_0'],
  [12704, 1, 12951, 'p65_box_9_1', 'p65_box_10_0'],
]) {
  reaches('6800', dispatchEntry(node('6800', menu, 'menu'), index), line)
  chartNext(card, next)
}

const triedTakingUnderwear = '＠同棲編・パンツ取ろうとした'
const searchedDrawers = '＠同棲編・タンスを漁った'
const askedNagisa = '＠同棲編・渚にエッチなことさせようとした'
const borrowedBooks = '＠同棲編・秋生にエロ本を借りた'
const declinedBooks = '＠同棲編・エロ本一度断っている'
for (const [line, flag] of [
  [3560, triedTakingUnderwear], [4516, askedNagisa], [6603, searchedDrawers],
  [13446, borrowedBooks], [13516, borrowedBooks], [13517, declinedBooks],
]) {
  assert.equal(sourceLine('6800', line), `${flag}=1`)
}
for (const [menu, noWriteIndex, noWriteStop, flagWrite] of [
  [3443, 0, 4303, 3560], [4392, 1, 5482, 4516], [6560, 0, 6897, 6603],
]) {
  const source = node('6800', menu, 'menu')
  reaches('6800', dispatchEntry(source, noWriteIndex), noWriteStop, [noWriteStop, flagWrite])
  reaches('6800', dispatchEntry(source, 1 - noWriteIndex), flagWrite, [noWriteStop, flagWrite])
}
reaches('6800', dispatchEntry(node('6800', 4303, 'menu'), 1), 4392)
reaches('6800', dispatchEntry(node('6800', 4303, 'menu'), 0), 5482, [4392, 5482])

const offer = node('6800', 13430, 'menu')
const offerDestinations = [13446, 13598, 13516]
for (const [choice, destination] of offerDestinations.entries()) {
  reaches('6800', dispatchEntry(offer, choice), destination, offerDestinations)
}
reaches('6800', node('6800', 13446, 'effect').id, 13598)
reaches('6800', node('6800', 13516, 'effect').id, 13517)
reaches('6800', node('6800', 13517, 'effect').id, 13598)
reaches('6800', takeArm('6800', 13598, { [borrowedBooks]: 0 }), 14346, [13795, 14346])
reaches('6800', takeArm('6800', 13598, { [borrowedBooks]: 1 }), 13795, [13795, 14346])
reaches('6800', takeArm('6800', 13795, { [declinedBooks]: 1 }), 14080, [13801, 14080])
reaches('6800', takeArm('6800', 13795, { [declinedBooks]: 0 }), 13801, [13801, 14080])
for (let flags = 0; flags < 8; flags++) {
  const entry = takeArm('6800', 13801, {
    [triedTakingUnderwear]: flags & 1,
    [askedNagisa]: (flags >> 1) & 1,
    [searchedDrawers]: (flags >> 2) & 1,
  })
  reaches('6800', entry, flags === 7 ? 13847 : 14080, [13847, 14080])
}
reaches('6800', scenes.get('6800').cfg.labels.get('GOMIBAKO'), 14346)
assert.match(sourceLine('6800', 14086), /^@mes\(19053200,/)
for (const index of [0, 1]) {
  reaches('6800', dispatchEntry(node('6800', 13847, 'menu'), index), 14346, [14080, 14346])
}
reaches('6800', node('6800', 14346, 'if').id, 14591)
chartNext('p65_box_13_0', 'p65_box_14_0', 'p65_box_14_1', 'p65_box_14_2')
chartNext('p65_box_14_0', 'p65_box_15_0')
chartNext('p65_box_15_0', 'p65_box_16_0', 'p65_box_16_1')
chartNext('p65_box_16_0', 'p65_box_17_0')
chartNext('p65_box_17_0', 'p65_box_18_0', 'p65_box_18_1')
chartNext('p65_box_18_0', 'p65_box_19_0')
chartNext('p65_box_19_0', 'p65_box_20_0', 'p65_box_20_1')
chartNext('p65_box_20_0', 'p65_box_21_0')
chartNext('p65_box_21_0', 'p65_box_22_0', 'p65_box_22_1')
for (const id of ['p65_box_14_2', 'p65_box_16_1', 'p65_box_18_1', 'p65_box_20_1']) {
  chartNext(id, 'p65_discard_akios_books')
}
for (const id of ['p65_box_14_1', 'p65_box_22_0', 'p65_box_22_1', 'p65_discard_akios_books']) {
  chartNext(id, 'p66_box_0_0')
}

// P66. The New Year choices rejoin before graduation. Helping Akio
// changes the dialogue about the photos before the shared Birth arc.
for (const [menu, index, line, card, next] of [
  [16396, 0, 17196, 'p66_box_3_1', 'p66_box_6_0'],
  [16396, 1, 16757, 'p66_box_3_0', 'p66_box_4_0'],
  [16757, 0, 17196, 'p66_box_5_0', 'p66_box_6_0'],
  [16757, 1, 17196, 'p66_box_5_1', 'p66_box_6_0'],
]) {
  reaches('6800', dispatchEntry(node('6800', menu, 'menu'), index), line, [16757, 17196])
  chartNext(card, next)
}
reaches('6800', scenes.get('6800').cfg.labels.get('WINTER'), 18075)
reaches('6800', node('6800', 18075, 'effect').id, 20209)
chartNext('p66_box_6_0', 'p66_box_7_0')

const helpedWithPhotos = '＠同棲編・焼き増し条件に協力した'
const photos = node('6800', 20209, 'menu')
reaches('6800', dispatchEntry(photos, 0), 20243, [20243, 20945])
reaches('6800', dispatchEntry(photos, 1), 20945, [20243, 20945])
assert.equal(sourceLine('6800', 20243), `${helpedWithPhotos}=1`)
reaches('6800', node('6800', 20243, 'effect').id, 20945)
for (const [helped, armLine, messageLine, serial] of [[1, 20945, 20950, 19079730], [0, 20968, 20973, 19079820]]) {
  const entry = takeArm('6800', 20945, { [helpedWithPhotos]: helped })
  assert.equal(entry, node('6800', 20945, 'if').arms.find(({ line }) => line === armLine).entry)
  assert.ok(sourceLine('6800', messageLine).startsWith(`@mes(${serial},`))
  reaches('6800', entry, 20996, [20996, 22002])
}
reaches('6800', node('6800', 20996, 'effect').id, 22002)
assert.deepEqual(target('6800', 22002, 'jump'), ['6801', null])
assert.match(sourceLine('6801', 2), /誕\s*生\s*編/)
chartNext('p66_box_7_0', 'p66_box_8_0', 'p66_box_8_1')
for (const id of ['p66_box_8_0', 'p66_box_8_1']) chartNext(id, 'p67_box_0_0')

// P64. Either follow the Akio ending or continue to the Sanae check.
const lights = '＠光'
const bakery = node('6800', 10357, 'menu')
reaches('6800', dispatchEntry(bakery, 0), 10735, [10667, 10735])
reaches('6800', dispatchEntry(bakery, 1), 10667, [10667, 10735])
for (const [held, destination] of [[10, 10735], [11, 10728]]) {
  reaches('6800', takeArm('6800', 10667, { [lights]: held }), destination, [10728, 10735])
}
assert.deepEqual(target('6800', 10728, 'jump'), ['7200', null])
reaches('7200', scenes.get('7200').cfg.labels.get('Z00'), 838)
for (const index of [0, 1]) {
  reaches('7200', dispatchEntry(node('7200', 838, 'menu'), index), 1074)
  reaches('7200', dispatchEntry(node('7200', 1074, 'menu'), index), 2363)
}
const afterCredits = '＠スタッフロール後も続く'
assert.equal(sourceLine('7200', 2363), `${afterCredits}=1`)
assert.deepEqual(target('7200', 2364, 'farcall'), ['9999', 'Z00'])
reaches('9999', scenes.get('9999').cfg.labels.get('Z00'), 267)
reaches('9999', takeArm('9999', 267, { [afterCredits]: 1 }), 274, [274, 284])
node('9999', 274, 'return')
reaches('7200', node('7200', 2364, 'farcall').succ[0], 2369)
reaches('7200', node('7200', 2369, 'if').id, 2383)
node('7200', 2383, 'title-menu')
chartNext('p64_box_2_1', 'p64_box_8_2')
chartNext('p64_box_2_0', 'p64_box_3_0')
chartNext('p64_box_3_0', 'p64_box_4_0', 'p64_box_4_1')
chartNext('p64_box_4_0', 'p64_box_5_0')
chartNext('p64_box_4_1', 'p64_box_8_2')
for (const id of ['p64_box_6_0', 'p64_box_6_1']) chartNext(id, 'p64_box_7_0')
for (const id of ['p64_box_8_0', 'p64_box_8_1']) chartNext(id, 'p64_box_9_0')
chartNext('p64_box_9_0', 'p64_box_10_0')

const likesSanae = '＠早苗さんを好きだと開き直った'
const feelings = node('6502', 725, 'menu')
assert.equal(sourceLine('6502', 10), '＠日付月=5')
assert.equal(sourceLine('6502', 11), '＠日付日=2')
reaches('6502', dispatchEntry(feelings, 0), 736, [736, 751])
reaches('6502', dispatchEntry(feelings, 1), 751, [736, 751])
assert.equal(sourceLine('6502', 736), `${likesSanae}=1`)
assert.equal(sourceLine('6514', 730), `＠${likesSanae}=${likesSanae}`)
assert.equal(sourceLine('6800', 13), `${likesSanae}=＠${likesSanae}`)
for (const [likes, destination] of [[0, 10783], [1, 10738]]) {
  reaches('6800', takeArm('6800', 10735, { [likesSanae]: likes }), destination, [10738, 10783])
}
assert.deepEqual(target('6800', 10738, 'farcall'), ['7000', 'Z00'])
reaches('7000', scenes.get('7000').cfg.labels.get('Z00'), 1070)
for (const index of [0, 1]) {
  reaches('7000', dispatchEntry(node('7000', 1070, 'menu'), index), 2088)
}
reaches('7000', node('7000', 2088, 'if').id, 2099)
node('7000', 2099, 'return')
reaches('6800', node('6800', 10738, 'farcall').succ[0], 10748)
chartNext('p64_box_8_2', 'p64_box_9_1', 'p64_box_9_2')
chartNext('p64_box_9_1', 'p64_box_10_1')
chartNext('p64_box_9_2', 'p64_box_13_0')
for (const id of ['p64_box_11_0', 'p64_box_11_1']) chartNext(id, 'p64_box_12_0')
chartNext('p64_box_12_0', 'p64_box_13_0')
assert.deepEqual(section.nodes.find(({ id }) => id === 'p64_box_8_2').conditionRef, {
  sectionId: 'nagisa/51', nodeId: 'p54_box_5_0',
})

// P67. Check the orb-count boundary and both credits continuations.
for (const [orbs, destination, scene] of [[12, 5235, '6802'], [13, 5057, '6803']]) {
  reaches('6801', takeArm('6801', 5055, { [lights]: orbs }), destination, [5057, 5235])
  assert.equal(node('6801', destination, 'jump').scene, scene)
}
const savedNagisa = '＠渚は助けた'
reaches('6803', takeArm('6803', 46, { [savedNagisa]: 1 }), 48)
reaches('6803', takeArm('6803', 46, { [savedNagisa]: 0 }), 433)
reaches('6803', dispatchEntry(node('6803', 48, 'menu'), 0), 433)
reaches('6803', dispatchEntry(node('6803', 48, 'menu'), 1), 62)
assert.equal(node('6803', 62, 'jump').scene, '6802')
assert.equal(sourceLine('6803', 433), `${savedNagisa}=1`)
reaches('6803', node('6803', 433, 'effect').id, 647)
assert.deepEqual(target('6803', 647, 'farcall'), ['9999', 'Z01'])
assert.equal(sourceLine('6803', 650), 'steam.set_achievement(ACH_TRUE_END)')

// Skipping the April 29 wish and waiting in the park both skip the
// recovery, the wedding and Fuko's visit. The visit still plays when
// Kouko's light has already been collected.
const wishForFuko = '＠風子のために光を使った'
const skippedWedding = '＠子育て編・公子イベントを見なかった'
const park = node('6802', 4468, 'menu')
reaches('6802', takeArm('6802', 4372, { [wishForFuko]: 0 }), 4374, [4374, 4468])
reaches('6802', takeArm('6802', 4372, { [wishForFuko]: 1 }), 4468, [4374, 4468])
reaches('6802', dispatchEntry(park, 0), 5622, [4523, 5622])
reaches('6802', dispatchEntry(park, 1), 4523, [4523, 5622])
for (const write of [4374, 4523]) {
  assert.equal(sourceLine('6802', write), `${skippedWedding}=1`)
  reaches('6802', node('6802', write, 'effect').id, 5633, [5622, 5633])
}
reaches('6802', takeArm('6802', 5696, { [skippedWedding]: 1 }), 6720, [5755, 6673, 6720])
reaches('6802', takeArm('6802', 5696, { [skippedWedding]: 0 }), 5755, [5755, 6673, 6720])
for (const clearedKouko of [0, 1]) {
  reaches('6802', takeArm('6802', 5755, { '＠公子シナリオをクリアした': clearedKouko }), 6673, [6673, 6720])
}
const fukoVisit = '＠子育て編で風子来訪'
assert.equal(sourceLine('6802', 6673), `${fukoVisit}=1`)
reaches('6803', takeArm('6803', 656, { [fukoVisit]: 0 }), 663, [663, 1275])
reaches('6803', takeArm('6803', 656, { [fukoVisit]: 1 }), 1275, [663, 1275])
assert.equal(sourceLine('6803', 1275), '＠トゥルーエンドを見た=1')
reaches('6803', node('6803', 1275, 'effect').id, 1282)
for (const at of [663, 1282]) node('6803', at, 'title-menu')
chartNext('p67_box_4_0', 'p67_nagisa_survives')
chartNext('p67_box_6_0', 'p67_nagisa_survives')
chartNext('p67_nagisa_survives', 'p67_box_7_0')
chartNext('p67_box_13_1', 'p67_box_18_0')
chartNext('p67_box_15_1', 'p67_box_18_0')
chartNext('p67_box_17_0', 'p67_fuko_visits_ushio')
chartNext('p67_fuko_visits_ushio', 'p67_box_18_0')
for (const [conditionId, sourceId] of [
  ['p67_box_3_0', 'p67_nagisa_survives'],
  ['p67_box_8_0', 'p67_fuko_visits_ushio'],
]) {
  assert.deepEqual(section.nodes.find(({ id }) => id === conditionId).conditionRef, {
    sectionId: 'after-story/62', nodeId: sourceId,
  })
}
chartNext('p67_box_7_0', 'p67_box_8_0')
chartNext('p67_box_8_0', 'p67_fuko_visit_yes', 'p67_fuko_visit_no')
chartNext('p67_fuko_visit_yes', 'p67_fuko_epilogue')
chartNext('p67_fuko_epilogue', 'p67_box_9_0')
chartNext('p67_fuko_visit_no', 'p67_box_9_0')

for (const [key, gate] of [['7000', 2088], ['7100', 4932], ['7200', 2369], ['6802', 4028], ['6802', 5622], ['6802', 5755]]) {
  const [, flag] = sourceLine(key, gate).match(/^IF\((＠.+)==0\)\{/)
  assert.equal(sourceLine(key, gate + 1), `${flag}=1`)
  assert.equal(sourceLine(key, gate + 2), '＠光=＠光+1')
  reaches(key, takeArm(key, gate, { [flag]: 0 }), gate + 2)
  assert.equal(takeArm(key, gate, { [flag]: 1 }), node(key, gate, 'if').after)
}

// Cross-check the consequential predicates in the English RealLive edition.
for (const [key, checks] of [
  ['0422', [[4050, 'intF[613] = 1']]],
  ['6502', [[2691, "select('I like her', 'I have Nagisa')"], [2709, 'intF[601] = 1']]],
  ['6514', [[2401, 'intG[56] = intF[601]']]],
  ['6800', [
    [37, 'intF[601] = intG[56]'],
    [47, 'farcall (6900, 11)'], [22429, 'The running of the bulls'],
    [22443, 'The running of the bulls'], [22696, 'The running of the dango'],
    [11781, 'intF[33] = 1'], [14802, 'intF[34] = 1'], [21413, 'intF[43] = 1'],
    [34059, '(intG[0] < 11)'], [34251, '(intG[0] > 10)'], [34252, 'jump (7200)'],
    [34255, 'intF[601] == 1'], [34256, 'farcall (7000)'],
    [34334, '(intF[613] == 1) || (intG[35] == 1)'],
    [34338, 'farcall (7100, 2)'], [34448, '(intF[613] == 1) || (intG[35] == 1)'],
    [34452, 'farcall (7100, 2)'], [41507, '(intF[616] == 1)'],
    [41508, 'farcall (7100, 3)'],
    [43086, 'intF[35] = 1'], [43290, 'intF[35] = 1'], [43291, 'intF[36] = 1'],
    [43545, 'intF[35] == 1'], [44161, 'intF[36] == 1'], [44162, 'goto @660'],
    [44165, '(intF[33] == 1) && (intF[43] == 1) && (intF[34] == 1)'],
    [45029, 'straight into the garbage'], [46706, '(intF[37] == 1) || (intF[38] == 1)'],
    [65077, "select('Help him', 'Run away')"], [65172, 'intF[39] = 1'],
    [67481, 'intF[39] == 1'], [67554, '!intF[39]'], [70955, 'jump (6801)'],
  ]],
  ['6801', [[16650, '(intG[0] == 13)'], [16651, 'jump (6803)']]],
  ['6802', [[14828, 'intF[45] = 1'], [15115, "select('Go look', 'Wait here')"], [15270, 'intF[45] = 1'],
    [19231, 'goto @332'], [22406, 'intG[34] = 1'], [27144, 'intG[35] = 1']]],
  ['6803', [
    [150, '(intG[43] == 1)'], [533, 'intG[43] = 1'], [1146, 'farcall (9999, 1)'],
    [1148, '(!intG[34])'], [1153, 'ReturnMenu'], [3380, 'intG[45] = 1'], [3387, 'ReturnMenu'],
  ]],
  ['7000', [[6606, 'intG[0] = intG[0] + 1'], [6612, 'rtl']]],
  ['7100', [[4997, '(!intF[613])'], [5019, 'rtl'], [13299, 'intF[616] = 1']]],
  ['7200', [[7773, 'intF[821] = 1'], [7774, 'farcall (9999, 0)'],
    [7777, 'intG[0] = intG[0] + 1'], [7787, 'ReturnMenu']]],
]) {
  const lines = fs.readFileSync(path.join(auditDir, 'english', `SEEN${key}.org`), 'utf8').split(/\r?\n/)
  for (const [line, expected] of checks) {
    assert.ok(lines[line - 1]?.includes(expected), `SEEN${key}.org:${line} ${expected}`)
  }
}

console.log('PASS: After Story opening dates and choices, Akio and Sanae paths, Yoshino gates and five returns, father visit, Akio’s offer and Nagisa’s compromise, New Year and graduation photos, orb thresholds and one-time awards, Nagisa’s survival, and Fuko’s visit and epilogue')
