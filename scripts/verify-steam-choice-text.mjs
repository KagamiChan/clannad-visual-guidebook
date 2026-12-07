import fs from 'node:fs'
import path from 'node:path'

const [depot] = process.argv.slice(2)
if (!depot) {
  console.error('Usage: node scripts/verify-steam-choice-text.mjs <local Steam audit directory>')
  process.exit(2)
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const readLines = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
// Columns are documented in docs/steam-script-audit.md. The game text is
// read from the local extraction at each recorded location.
const { literal: englishSites, dynamic: dynamicSites } = readJson(
  new URL('./steam-audit/english-choice-sites.json', import.meta.url),
)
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
  if (dynamic?.[0] === menuLine) {
    const [, englishMenuLine, choices] = dynamic
    const [choiceSerial, definitionLine] = choices[index] ?? []
    if (choiceSerial !== serial) return undefined
    const menu = englishLine(scene, englishMenuLine)
    if (!/^\s*select_s\(/.test(menu ?? '')) return undefined
    const label = strings(menu)[index]
    if (definitionLine == null) return label
    const variable = label?.match(/^\\s\{(strS\[\d+\])\}$/)?.[1]
    const definition = englishLine('9070', definitionLine)
    if (variable && definition?.trimStart().startsWith(`${variable} = `)) return strings(definition)[0]
    return undefined
  }
  const site = englishSites[serial]
  if (site?.[0] !== scene) return undefined
  const [, englishMenuLine, englishIndex] = site
  const menu = englishLine(scene, englishMenuLine)
  if (/^\s*select\(/.test(menu ?? '')) return strings(menu)[englishIndex]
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
const choicesByNode = Object.fromEntries(languages.map((lang) => [lang, new Map()]))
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
        if (choice.nodeId) {
          const labels = choicesByNode[lang].get(choice.nodeId) ?? new Set()
          labels.add(normalize(expected[lang]))
          choicesByNode[lang].set(choice.nodeId, labels)
        }
      }
    }
  }
}

// P52 shows one practice prompt for two branch-specific script occurrences.
const sharedPracticeChecked = { zh: 0, ja: 0, en: 0 }
for (const [index, [first, second]] of [['18081970', '18082250'], ['18081980', '18082260']].entries()) {
  const firstLabel = { ...messages.get(first), en: englishChoice('6428', 4457, { serial: first, index }) }
  const secondLabel = { ...messages.get(second), en: englishChoice('6428', 4542, { serial: second, index }) }
  for (const lang of languages) {
    const id = `${lang} shared practice choice ${first}/${second}`
    const firstText = normalize(firstLabel[lang])
    const secondText = normalize(secondLabel[lang])
    if (!firstText || !secondText) {
      gaps.push(id)
      continue
    }
    sharedPracticeChecked[lang]++
    if (firstText !== secondText) differences.push(id)
  }
}

const chartChecked = { zh: 0, ja: 0, en: 0 }
const quotesChecked = { zh: 0, ja: 0, en: 0 }
const sections = fs.readdirSync('data/sections', { recursive: true })
  .filter((file) => file.endsWith('.json'))
  .map((file) => readJson(path.join('data/sections', file)))
for (const lang of languages) {
  const nodeIndex = readJson(`data/locales/${lang}/node-index.json`)
  const searchLabels = new Map(readJson(`data/locales/${lang}/search.json`).docs.map((doc) => [doc.nodeId, doc.text]))
  const catalogs = new Map(sections.map(({ sectionId }) => [
    sectionId,
    readJson(`data/locales/${lang}/sections/${sectionId}.json`).values,
  ]))
  for (const [nodeId, expected] of choicesByNode[lang]) {
    const entry = nodeIndex[nodeId]
    if (!entry) {
      differences.push(`${lang} missing node index entry ${nodeId}`)
      continue
    }
    const text = catalogs.get(entry.sectionId)?.[`node.${nodeId}.text`]
    chartChecked[lang]++
    if (!expected.has(normalize(text))) differences.push(`${lang} chart ${entry.sectionId}/${nodeId}`)
    if (normalize(entry.text) !== normalize(text)) differences.push(`${lang} node index ${nodeId}`)
    if (normalize(searchLabels.get(nodeId)) !== normalize(text)) differences.push(`${lang} search ${nodeId}`)
  }
  for (const section of sections) {
    const values = catalogs.get(section.sectionId)
    for (const node of section.nodes) {
      for (const token of node.comment?.selectTokens ?? []) {
        const expected = choicesByNode[lang].get(token.ref?.nodeId)
        if (!expected) continue
        const quote = normalize(values[token.textId])?.replace(/^「(.+)」$/, '$1')
        quotesChecked[lang]++
        if (!expected.has(quote)) differences.push(`${lang} choice quoted by ${token.textId}`)
      }
    }
  }
}

console.log(`Menu labels compared: ${JSON.stringify(checked)}`)
console.log(`Shared P52 practice labels compared: ${JSON.stringify(sharedPracticeChecked)}`)
console.log(`Choice cards compared across the chart, node index and search: ${JSON.stringify(chartChecked)}`)
console.log(`Linked choice quotations compared: ${JSON.stringify(quotesChecked)}`)
for (const id of gaps) console.log(`EVIDENCE_GAP ${id}`)
for (const id of differences) console.log(`ERROR ${id}`)
console.log(`${differences.length} differences, ${gaps.length} missing source comparisons`)
process.exitCode = differences.length || gaps.length ? 1 : 0
