import fs from 'node:fs'
import path from 'node:path'

const [depot] = process.argv.slice(2)
if (!depot) {
  console.error('Usage: node scripts/verify-steam-choice-text.mjs <local Steam audit directory>')
  process.exit(2)
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const readLines = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
const englishSites = readJson(path.join(depot, 'english-shape-candidates.json'))
const dynamicSites = readJson(path.join(depot, 'english-dynamic-evidence.json'))
const englishScripts = new Map()

function englishLine(scene, number) {
  if (!englishScripts.has(scene)) {
    englishScripts.set(scene, readLines(path.join(depot, 'english', `SEEN${scene}.org`)))
  }
  return englishScripts.get(scene)[number - 1]
}

const quoted = /'((?:\\.|[^'\\])*)'/g
const strings = (line) => [...(line ?? '').matchAll(quoted)].map((match) => match[1].replace(/\\(['\\])/g, '$1'))

function englishChoice(scene, menuLine, { serial, index }) {
  const dynamic = dynamicSites[scene]
  if (dynamic?.zhCallLine === menuLine) {
    const witness = dynamic.choices[index]
    if (witness?.serial !== serial) return undefined
    const menu = englishLine(scene, dynamic.enCallLine)
    if (!/^\s*select_s\(/.test(menu ?? '')) return undefined
    const label = strings(menu)[index]
    if (witness.definitionEnLine == null) return label
    const variable = label?.match(/^\\s\{(strS\[\d+\])\}$/)?.[1]
    const definition = englishLine('9070', witness.definitionEnLine)
    if (variable && definition?.trimStart().startsWith(`${variable} = `)) return strings(definition)[0]
    return undefined
  }
  const site = englishSites[serial]
  if (site?.scene !== scene) return undefined
  const menu = englishLine(scene, site.enLine)
  if (/^\s*select\(/.test(menu ?? '')) return strings(menu)[site.enIndex]
  return undefined
}

const messages = new Map()
const tables = path.join(depot, 'tables')
for (const file of fs.readdirSync(tables).filter((name) => /^text\d+\.dbs\.csv$/i.test(name))) {
  for (const line of readLines(path.join(tables, file))) {
    if (!/^\d+,/.test(line)) continue
    const cells = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)]
      .map((match) => match[1]?.replace(/""/g, '"') ?? match[2])
    const serial = cells[4]?.trim()
    if (cells.length !== 5 || !/^\d{1,8}$/.test(serial) || !(cells[2] || cells[3])) continue
    messages.set(serial.padStart(8, '0'), { ja: cells[2], zh: cells[3] })
  }
}

// Guide cards discard padding and use ordinary spaces for game line breaks.
const normalize = (value) => value?.replace(/\s+/g, ' ').trim()
const languages = ['zh', 'ja', 'en']
const checked = { zh: 0, ja: 0, en: 0 }
const gaps = []
const differences = []
const choicesByNode = new Map()
const menuDir = 'data/menus/pages'
for (const file of fs.readdirSync(menuDir).filter((name) => /^\d+\.json$/.test(name))) {
  const { menus } = readJson(path.join(menuDir, file))
  const catalog = Object.fromEntries(languages.map((lang) => [
    lang,
    readJson(`data/locales/${lang}/menus/pages/${file}`).values,
  ]))

  for (const menu of menus) {
    const scene = menu.scene.match(/^seen(\d+)\.ss$/i)?.[1]
    const choices = [...menu.choices, ...(menu.variants ?? []).flatMap((variant) => variant.choices)]
    for (const choice of choices) {
      const expected = { ...messages.get(choice.serial), en: englishChoice(scene, menu.menuLine, choice) }
      for (const lang of languages) {
        const id = `${lang} ${choice.textId}`
        if (!normalize(expected[lang])) {
          gaps.push(id)
          continue
        }
        checked[lang]++
        if (normalize(catalog[lang][choice.textId]) !== normalize(expected[lang])) differences.push(id)
        if (choice.nodeId && menu.role === 'live-choice') {
          const key = `${lang}:${choice.nodeId}`
          if (!choicesByNode.has(key)) choicesByNode.set(key, new Set())
          choicesByNode.get(key).add(normalize(expected[lang]))
        }
      }
    }
  }
}

const chartChecked = { zh: 0, ja: 0, en: 0 }
for (const lang of languages) {
  const nodeIndex = readJson(`data/locales/${lang}/node-index.json`)
  const sections = new Map()
  for (const [nodeId, entry] of Object.entries(nodeIndex)) {
    const expected = choicesByNode.get(`${lang}:${nodeId}`)
    if (!expected) continue
    if (!sections.has(entry.sectionId)) {
      sections.set(entry.sectionId, readJson(`data/locales/${lang}/sections/${entry.sectionId}.json`).values)
    }
    const text = sections.get(entry.sectionId)[`node.${nodeId}.text`]
    chartChecked[lang]++
    if (!expected.has(normalize(text))) differences.push(`${lang} chart ${entry.sectionId}/${nodeId}`)
  }
}

console.log(`Menu labels compared: ${JSON.stringify(checked)}`)
console.log(`Live choice cards compared: ${JSON.stringify(chartChecked)}`)
for (const id of gaps) console.log(`EVIDENCE_GAP ${id}`)
for (const id of differences) console.log(`ERROR ${id}`)
console.log(`${differences.length} differences, ${gaps.length} missing source comparisons`)
process.exitCode = differences.length || gaps.length ? 1 : 0
