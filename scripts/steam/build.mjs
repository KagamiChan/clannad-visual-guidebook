import path from 'node:path'
import fs from 'node:fs'
import { writeUiArtifacts } from './ui-artifacts.mjs'
import {
  STEAM_APP,
  STEAM_BUILD,
  steamDir,
  repoRoot,
  readJson,
  readGeneratedPages,
  loadShards,
  normalizeShards,
  addDynamicChoices,
  attachGenerated,
  enrichEnglish,
  enrichTables,
  enrichWitnesses,
  enrichMenuNotes,
  enrichMenuVariants,
  enrichMenuRefs,
  computeCoverage,
  writeJson,
} from './lib.mjs'

const root = repoRoot()
const dir = steamDir()
const generated = readGeneratedPages(root)
const shards = loadShards(dir)
const normalized = normalizeShards(shards, generated)
const dynamic = addDynamicChoices(normalized.menus, dir)
const attached = attachGenerated(normalized.bindings, normalized.menus, generated)
const english = enrichEnglish(normalized.menus, normalized.bindings, dir)
const tables = enrichTables(normalized.menus, normalized.bindings, dir)
const enrichedBindings = [...attached.byNode.values()]
const witnesses = enrichWitnesses(enrichedBindings, root, dir)
const menuNotes = enrichMenuNotes(normalized.menus, root)
const menuVariants = enrichMenuVariants(normalized.menus, root, dir)
const menuRefs = enrichMenuRefs(enrichedBindings, root)

const issues = [...attached.issues, ...english.issues, ...tables.issues, ...witnesses, ...menuNotes, ...menuVariants, ...menuRefs].sort(
  (a, b) =>
    String(a.level).localeCompare(String(b.level)) ||
    String(a.code).localeCompare(String(b.code)) ||
    String(a.page ?? '').localeCompare(String(b.page ?? '')) ||
    String(a.menuId ?? '').localeCompare(String(b.menuId ?? '')) ||
    String(a.nodeId ?? '').localeCompare(String(b.nodeId ?? '')),
)
const reportFile = path.join(root, 'generated', 'validation-report.json')
const correctedText = new Map()
if (fs.existsSync(reportFile)) {
  for (const item of readJson(reportFile).scriptCorrections || []) {
    if (item.path === 'text') correctedText.set(item.nodeId, item.corrected)
  }
}
const filteredIssues = issues.filter(
  (issue) =>
    !(
      issue.code === 'guide-text-mismatch' &&
      correctedText.get(issue.nodeId) === issue.actual
    ),
)

const nodes = {}
const choiceByNode = new Map()
for (const menu of normalized.menus) {
  for (const choice of menu.choices) {
    if (choice.nodeId) choiceByNode.set(choice.nodeId, choice)
  }
}
for (const binding of enrichedBindings) {
  const record = { ...binding }
  const choice = choiceByNode.get(binding.nodeId)
  if (choice) {
    for (const key of ['zh', 'ja', 'en', 'enStatus', 'jaStatus', 'enLine', 'serial', 'line', 'index']) {
      if (choice[key] != null && choice[key] !== '') record[key] = choice[key]
    }
  }
  delete record.pageDoc
  nodes[binding.nodeId] = record
}

const pages = generated.pages
  .filter((page) => page.page > 0)
  .map((page) => {
    const pageMenus = normalized.menus.filter((menu) => menu.page === page.page)
    const pageNodes = Object.values(nodes).filter((node) => node.page === page.page)
    return {
      page: page.page,
      sequenceReview:
        shards
          .map(({ data }) => data.pages?.find((item) => Number(item.page) === page.page)?.sequenceReview)
          .find(Boolean) || '',
      nodes: pageNodes.length,
      parents: pageNodes.filter((node) => node.kind === 'parent').length,
      menus: pageMenus.length,
      liveMenus: pageMenus.filter((menu) => menu.role === 'live-choice').length,
      historicalMenus: pageMenus.filter((menu) => menu.role === 'historical-reference').length,
      choices: pageMenus.reduce((sum, menu) => sum + menu.choices.length, 0),
      english: pageMenus.reduce(
        (sum, menu) => sum + menu.choices.filter((choice) => choice.en).length,
        0,
      ),
    }
  })

const coverage = computeCoverage(generated, normalized.bindings, normalized.menus)
coverage.english = {
  shapeCandidates: english.verified,
  dynamicChoices: dynamic.matched,
  extraChoices: dynamic.added,
  missing: normalized.menus.flatMap((menu) => menu.choices).filter((choice) => !choice.en).length,
}
coverage.sources = {
  shards: shards.map(({ name }) => name),
  englishShapeCandidates: fs.existsSync(path.join(dir, 'english-shape-candidates.json')),
  englishDynamicEvidence: fs.existsSync(path.join(dir, 'english-dynamic-evidence.json')),
  importedTables: tables.tables,
}

const findings = []
for (const { data } of shards) {
  for (const item of data.findings || []) findings.push(item)
}

const output = {
  schemaVersion: 1,
  edition: {
    appId: STEAM_APP,
    buildId: STEAM_BUILD,
    sourceLocale: 'zh-CN',
    japaneseSource: 'same-build SceneZH text column 0',
    englishSource: 'official Steam English depot',
    note:
      'Choice text is official game text. Japanese is a game-text column only; Steam does not expose a Japanese in-game UI.',
  },
  pages,
  menus: normalized.menus.map((menu) => ({
    ...menu,
    choices: menu.choices.map((choice) => ({ ...choice })),
  })),
  nodes,
  coverage,
  findings,
  issues: filteredIssues,
}

const editorialFile = path.join(root, 'generated', 'steam', 'editorial.json')
const editorialEntries = fs.existsSync(editorialFile) ? readJson(editorialFile).entries || {} : {}
function translated(source) {
  if (!source) return null
  const value = editorialEntries[source.trim()]
  if (!value || (!value.en && !value.ja)) return null
  return { en: value.en || '', ja: value.ja || '' }
}
const i18nByNode = new Map()
for (const page of generated.pages) {
  for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
    const text = translated(node.text)
    const comment = node.comment
    const selectText = comment ? translated(comment.selectTokens.map((token) => token.text).join('')) : null
    const data = {
      text,
      comment: comment
        ? {
            title: translated(comment.title),
            summary: translated(comment.summary),
            caution: translated(comment.caution),
            eventNote: translated(comment.eventNote),
            selectText,
          }
        : null,
    }
    if (
      text ||
      data.comment?.title ||
      data.comment?.summary ||
      data.comment?.caution ||
      data.comment?.eventNote ||
      selectText
    )
      i18nByNode.set(node.id, data)
  }
}

writeUiArtifacts({ root, bindings: output, editorial: { entries: editorialEntries }, generated })

writeJson(path.join(root, 'generated', 'steam', 'bindings.json'), output)
writeJson(path.join(root, 'generated', 'steam', 'coverage.json'), {
  edition: output.edition,
  coverage,
  pages,
  issues: filteredIssues,
  findings,
})

const errors = filteredIssues.filter((issue) => issue.level === 'error')
const warnings = filteredIssues.filter((issue) => issue.level === 'warning')
console.log(
  `Steam bindings: ${coverage.pages.bound}/${coverage.pages.total} pages, ` +
    `${coverage.menus.live} live + ${coverage.menus.historical} historical menus, ` +
    `${coverage.choices.zh} zh / ${coverage.choices.ja} ja / ${coverage.choices.enVerified} en choices`,
)
console.log(`Issues: ${errors.length} errors, ${warnings.length} warnings`)
for (const issue of filteredIssues.slice(0, 20)) {
  console.log(
    `- [${issue.level}] ${issue.code} ${issue.page ? 'P' + issue.page + ' ' : ''}${
      issue.nodeId || issue.menuId || ''
    }`,
  )
}
if (errors.length) process.exitCode = 1
