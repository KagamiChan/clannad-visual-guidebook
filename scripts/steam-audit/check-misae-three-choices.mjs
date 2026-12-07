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

function visit(menu, prefix) {
  sites.add(menu.line)
  for (const choice of menu.menu.entries) {
    const trace = traverse(model, '7500', dispatchEntry(menu, choice.index), {
      stopLines: new Set([1588]),
    })
    const indexes = [...prefix, choice.index]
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

visit(cfg.nodes[scene.menus.find((item) => item.line === 1243).cfgId], [])
assert.equal(sites.size, 13)
assert.equal(paths.length, 27)
assert.deepEqual(paths.filter((item) => item.writesSuccess).map((item) => item.indexes), [[0, 0, 0]])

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
const englishMenuRows = fs.readFileSync(path.join(depot, 'english/SEEN7500.org'), 'utf8')
  .split(/\r?\n/).slice(4042, 4463).filter((line) => line.startsWith('select('))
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
console.log('PASS: 13 menu sites, 27 three-choice paths, one success path, 39 option labels checked across editions')
