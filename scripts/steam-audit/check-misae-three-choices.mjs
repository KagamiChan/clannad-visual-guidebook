import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parseScene } from '../siglus/parse-ss.mjs'
import { buildCfg, dispatchEntry } from '../siglus/build-cfg.mjs'
import { traverse } from '../siglus/verify.mjs'

const depot = process.argv[2]
const dir = process.env.CLANNAD_SS_DIR
const source = fs.readFileSync(path.join(dir, 'seen7500.ss'), 'utf8')
const scene = parseScene(source, 'seen7500.ss')
const cfg = buildCfg(scene)
const model = { scenes: new Map([['7500', { scene, cfg }]]) }
const paths = []
const sites = new Set()

function reaches(from, to) {
  const trace = traverse(model, '7500', from, { stopLines: new Set([to]) })
  assert.equal(trace.budgetExceeded, false)
  assert.deepEqual(trace.gaps, [])
  assert.deepEqual(trace.terminals, [])
  assert.deepEqual(trace.menus, [])
  assert.deepEqual(trace.stopped.map(({ sceneKey, line }) => [sceneKey, line]), [['7500', to]])
  return trace
}

const lines = source.split(/\r?\n/)
const line = (at) => lines[at - 1].trim()
const menuEntry = cfg.nodes[scene.menus.find((item) => item.line === 1243).cfgId]
reaches(cfg.labels.get('Z01'), menuEntry.line)

function visit(menu, prefix) {
  sites.add(menu.line)
  for (const choice of menu.menu.entries) {
    const trace = traverse(model, '7500', dispatchEntry(menu, choice.index), {
      stopLines: new Set([1588]),
    })
    const indexes = [...prefix, choice.index]
    assert.equal(trace.budgetExceeded, false)
    assert.equal(trace.gaps.length, 0)
    assert.equal(trace.terminals.length, 0)
    if (prefix.length < 2) {
      assert.equal(trace.stopped.length, 0)
      assert.equal(trace.menus.length, 1)
      visit(trace.menus[0].node, indexes)
    } else {
      assert.equal(trace.menus.length, 0)
      assert.ok(trace.stopped.some((stop) => stop.line === 1588))
      paths.push({ indexes, writesSuccess: trace.assignments.some((item) => item.line === 1272) })
    }
  }
}

visit(menuEntry, [])
assert.equal(sites.size, 13)
assert.equal(paths.length, 27)
assert.deepEqual(paths.filter((item) => item.writesSuccess).map((item) => item.indexes), [[0, 0, 0]])

const outcome = cfg.nodeAtLine.get(4289).find(({ kind }) => kind === 'if')
const success = '＠好み正解'
assert.equal(line(1272), `${success}=1`)
assert.equal(line(4289), `IF(${success}==0){`)
const postMenu = cfg.nodeAtLine.get(1588).find(({ kind }) => kind === 'if')
assert.ok(!reaches(postMenu.id, 4289).assignments.some(({ line: at }) => line(at).startsWith(`${success}=`)))
reaches(outcome.arms[0].entry, 4351)
assert.equal(line(4351), '@RETURNMENU_NOFADEOUT')
const clear = reaches(outcome.after, 7995).assignments.map(({ line: at }) => line(at))
assert.ok(clear.includes('＠美佐枝シナリオをクリアした=1'))
assert.equal(line(7986), 'steam.set_achievement(ACH_MISAE)')
const credits = cfg.nodeAtLine.get(7995).find(({ kind }) => kind === 'farcall')
assert.deepEqual([credits.scene, credits.label], ['9999', 'Z00'])

const firstPage = JSON.parse(fs.readFileSync('data/menus/pages/26.json', 'utf8'))
const known = Object.fromEntries(
  ['ja', 'zh', 'en'].map((locale) => [
    locale,
    JSON.parse(fs.readFileSync(`data/locales/${locale}/menus/pages/26.json`, 'utf8')).values,
  ]),
)
const texts = new Map()
for (const line of fs.readFileSync(path.join(depot, 'tables/text10.dbs.csv'), 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\d+,,([^,]+),([^,]+),(\d{8})$/)
  if (match) texts.set(match[3], { ja: match[1], zh: match[2] })
}
const englishLines = fs.readFileSync(path.join(depot, 'english/SEEN7500.org'), 'utf8').split(/\r?\n/)
const englishMenuRows = englishLines.slice(4042, 4463).filter((line) => line.startsWith('select('))
assert.equal(englishLines[13289].trim(), 'ReturnMenu')
assert.ok(englishLines[24197].includes('ACH_MISAE'))
const englishByJapanese = new Map()
const chineseByJapanese = new Map()
for (const menu of firstPage.menus) {
  for (const entry of menu.choices) {
    const text = texts.get(entry.serial)
    assert.equal(text.ja, known.ja[entry.textId])
    assert.equal(text.zh, known.zh[entry.textId])
    englishByJapanese.set(text.ja, known.en[entry.textId])
    chineseByJapanese.set(text.ja, text.zh)
  }
}
assert.equal(englishMenuRows.length, 13)
for (const [index, menu] of scene.menus.filter((item) => sites.has(item.line)).sort((a, b) => a.line - b.line).entries()) {
  const english = [...englishMenuRows[index].matchAll(/'((?:\\.|[^'\\])*)'/g)]
    .map((item) => item[1].replace(/\\'/g, "'"))
  assert.deepEqual(menu.entries.map((item) => {
    const text = texts.get(item.serial)
    assert.equal(text.zh, chineseByJapanese.get(text.ja), item.serial)
    return englishByJapanese.get(text.ja)
  }), english)
}
const section = JSON.parse(fs.readFileSync('data/sections/misae/26.json', 'utf8'))
for (const [from, expected] of [
  ['p26_box_2_0', 'p26_box_4_0'], ['p26_box_5_0', 'p26_box_7_0'], ['p26_box_8_0', 'p26_box_9_0'],
  ['p26_box_2_1', 'p26_remaining_questions'], ['p26_box_2_2', 'p26_remaining_questions'],
  ['p26_box_5_1', 'p26_remaining_questions'], ['p26_box_5_2', 'p26_remaining_questions'],
  ['p26_remaining_questions', 'p26_box_10_0'], ['p26_box_8_1', 'p26_box_10_0'], ['p26_box_8_2', 'p26_box_10_0'],
]) {
  assert.deepEqual(section.edges.filter((edge) => edge.from === from).map(({ to }) => to), [expected], from)
}

console.log('PASS: 13 Misae menu sites, 27 answer paths to the two endings, and 39 option labels checked across editions')
