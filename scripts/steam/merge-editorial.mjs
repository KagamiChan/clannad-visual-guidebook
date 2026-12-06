import fs from 'node:fs'
import path from 'node:path'
import { steamDir, repoRoot, readJson, writeJson, readGeneratedPages } from './lib.mjs'

const root = repoRoot()
const dir = steamDir()
const files = fs
  .readdirSync(dir)
  .filter((name) => /^editorial-out-\d+\.json$/i.test(name))
  .sort()
if (!files.length) {
  console.log('No editorial-out-*.json files found in ' + dir)
  process.exit(1)
}

const entries = {}
const conflicts = []
for (const file of files) {
  const data = readJson(path.join(dir, file))
  for (const [source, value] of Object.entries(data)) {
    const en = typeof value?.en === 'string' ? value.en : ''
    const ja = typeof value?.ja === 'string' ? value.ja : ''
    if (!en.trim() && !ja.trim()) continue
    const old = entries[source]
    if (old && (old.en !== en || old.ja !== ja)) {
      conflicts.push({ source, file, old, next: { en, ja } })
      continue
    }
    entries[source] = { en, ja }
  }
}
const overridesFile = path.join(root, 'scripts', 'steam', 'editorial-overrides.json')
const overrideCount = fs.existsSync(overridesFile) ? Object.keys(readJson(overridesFile)).length : 0
if (fs.existsSync(overridesFile)) {
  for (const [source, value] of Object.entries(readJson(overridesFile))) {
    const en = typeof value?.en === 'string' ? value.en : ''
    const ja = typeof value?.ja === 'string' ? value.ja : ''
    if (en.trim() || ja.trim()) entries[source] = { en, ja }
  }
}
const correctionFiles = fs
  .readdirSync(dir)
  .filter((name) => /^editorial-corrections.*\.json$/i.test(name))
  .sort()
for (const file of correctionFiles) {
  for (const [source, value] of Object.entries(readJson(path.join(dir, file)))) {
    const en = typeof value?.en === 'string' ? value.en : ''
    const ja = typeof value?.ja === 'string' ? value.ja : ''
    if (en.trim() || ja.trim()) entries[source] = { en, ja }
  }
}

const missing = Object.entries(entries)
  .filter(([, value]) => !value.en || !value.ja)
  .map(([source, value]) => ({ source, en: !!value.en, ja: !!value.ja }))

const { pages } = readGeneratedPages(root)
const corpus = []
for (const page of pages) {
  for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
    if (node.text) corpus.push(node.text)
    if (node.comment) {
      for (const value of [node.comment.title, node.comment.summary, node.comment.caution, node.comment.eventNote])
        if (value) corpus.push(value)
      const selectText = (node.comment.selectTokens || []).map((token) => token.text).join('')
      if (selectText) corpus.push(selectText)
      for (const group of node.comment.optionGroups || []) {
        if (group.eventNote) corpus.push(group.eventNote)
        for (const choice of group.choices || []) if (choice.text) corpus.push(choice.text)
      }
    }
    for (const note of node.asideNotes || []) corpus.push(note)
  }
  for (const subgraph of page.subgraphs || []) if (subgraph.label) corpus.push(subgraph.label)
}
const manifestFile = path.join(root, 'generated', 'guide', 'manifest.json')
if (fs.existsSync(manifestFile)) {
  const manifest = readJson(manifestFile)
  for (const route of manifest.routes || []) {
    if (route.label) corpus.push(route.label)
    for (const section of route.sections || []) {
      if (section.title) corpus.push(section.title)
      if (section.subtitle) corpus.push(section.subtitle)
    }
  }
  for (const row of manifest.searchIndex || []) if (row.text) corpus.push(row.text)
  if (manifest.legendHeader?.dateC) corpus.push(manifest.legendHeader.dateC)
  for (const item of manifest.legend || []) if (item.text) corpus.push(item.text)
  for (const item of manifest.contents || []) {
    if (item.labelC) corpus.push(item.labelC)
    if (item.text) corpus.push(item.text)
    if (item.credits) corpus.push(item.credits)
  }
}
const corpusSet = new Set(corpus.map((value) => value.trim()).filter(Boolean))
const unreferenced = Object.keys(entries).filter((source) => !corpusSet.has(source.trim()))
const used = new Set(Object.keys(entries).map((source) => source.trim()))
const pending = [...corpusSet]
  .filter((source) => source.length > 1 && !used.has(source))
  .sort((a, b) => a.localeCompare(b))

writeJson(path.join(root, 'generated', 'steam', 'editorial.json'), {
  schemaVersion: 1,
  sourceLocale: 'zh-CN',
  generatedFrom: files,
  correctionFiles,
  overrides: overrideCount,
  counts: {
    entries: Object.keys(entries).length,
    en: Object.values(entries).filter((value) => value.en).length,
    ja: Object.values(entries).filter((value) => value.ja).length,
    missing: missing.length,
    conflicts: conflicts.length,
    unreferenced: unreferenced.length,
    pending: pending.length,
  },
  entries,
  missing,
  conflicts,
  unreferenced,
  pending,
})

console.log(
  `Editorial translations: ${Object.keys(entries).length} entries, ` +
    `${missing.length} incomplete, ${conflicts.length} conflicts, ${pending.length} pending strings`,
)
if (pending.length) {
  console.log('First pending strings:')
  for (const source of pending.slice(0, 10)) console.log('- ' + source.slice(0, 80))
}
