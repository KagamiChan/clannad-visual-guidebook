import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { extract } from './extract.mjs'
import { buildNetwork } from './wireNetwork.mjs'
import { applyNodeOverrides, restoreMissingExit } from './corrections.mjs'
import { assemble } from './routeCatalog.mjs'
import { assertNoEmptyComments, assertNoEntityLeaks, checkTerminalOutcomes, unexplainedStops } from './validate.mjs'
import { assertStats, buildStats } from './stats.mjs'
import { assertEdgeSets } from './geometry.mjs'
import { validateJumpTargets } from './jumps.mjs'

const pages = Array.from({ length: 69 }, (_, i) => buildNetwork(extract(i)))
for (const page of pages) applyNodeOverrides(page)
for (const page of pages) restoreMissingExit(page)
const jumpAudit = validateJumpTargets(pages)
const { manifest, sections } = assemble(pages)
const nodes = pages.flatMap((p) => p.nodes)
const all = [...nodes, ...pages.flatMap((p) => p.metadataNodes)]
const wires = pages.flatMap((p) => p.wires)
const clicks = [...all, ...wires].flatMap((n) => n.jumps)
const totals = {
  pages: pages.length,
  storyNodes: nodes.length,
  links: wires.length,
  comments: all.filter((n) => n.comment).length,
  storyComments: nodes.filter((n) => n.comment).length,
  badges: all.flatMap((n) => n.routeBadges).length,
  badgeNodes: all.filter((n) => n.routeBadges.length).length,
  anchors: Object.keys(manifest.anchorIndex).length,
  boards: pages.flatMap((p) => p.boards).length,
  gotopage: clicks.filter((j) => j.kind === 'gotopage').length,
  gotolink: clicks.filter((j) => j.kind === 'gotolink').length,
  ports: pages.flatMap((p) => p.continuations).length,
}
assert.deepEqual(totals, {
  pages: 69,
  storyNodes: 1988,
  links: 2420,
  comments: 126,
  storyComments: 125,
  badges: 440,
  badgeNodes: 311,
  anchors: 86,
  boards: 27,
  gotopage: 181,
  gotolink: 23,
  ports: 14,
})
const stats = buildStats(pages)
assertStats(stats)

const sharedComments = pages.flatMap((page) =>
  [...page.metadataNodes, ...page.nodes]
    .filter((node) => node.comment?.sharedFrom)
    .map((node) => ({
      page: page.page,
      id: node.id,
      sharedFrom: node.comment.sharedFrom,
      title: node.comment.title,
    })),
)
assert.deepEqual(
  sharedComments.map(({ page, id, sharedFrom }) => [page, id, sharedFrom]),
  [
    [53, 'p53_box_7_0', 'p53_box_5_1'],
    [53, 'p53_box_9_0', 'p53_box_7_1'],
  ],
  'Cross-reference comments must borrow the same-page body comment',
)
const exampleComment = pages[1].metadataNodes.find((node) => node.id === 'p1_box_1_0').comment
assert.ok(
  exampleComment.optionGroups.every((group) => group.eventNote.includes('特殊事件注释')),
  'P01 example event note must survive nested spans',
)
assert.doesNotMatch(
  JSON.stringify(all),
  /&(?:copy|aelig|amp|lt|gt|quot|#\d+);/,
  'HTML entities must be decoded in generated text',
)
const credits = pages[0].metadataNodes.at(-1)
assert.ok(credits.credits.includes('©') && credits.credits.includes('Hæleth'))
assert.match(credits.credits, /https?:\/\//)
assert.ok(credits.credits.split('\n').length > 5)

const nodeOverrides = pages.flatMap((page) =>
  page.nodeOverrides.map((override) => {
    const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === override.id)
    return {
      ...override,
      originalText: node.originalText,
      originalTooltip: node.originalTooltip,
      originalJumps: node.originalJumps,
    }
  }),
)
assert.deepEqual(
  nodeOverrides.map(({ page, id, source }) => [page, id, source]),
  [[23, 'p23_box_17_3', 'page23.js:151-153']],
  'Approved node overrides changed',
)
assert.equal(nodeOverrides[0].edition, 'PC original first-press edition')
assert.deepEqual(nodeOverrides[0].sources, [
  'https://clannad247.cloudfree.jp/guide/badend.html',
  'https://clannad247.cloudfree.jp/guide/common.html',
])
assert.match(nodeOverrides[0].boundary, /entered and watched without embracing/)
assert.match(nodeOverrides[0].boundary, /\+未触发/)
assert.match(nodeOverrides[0].boundary, /not independently verified/)
assert.equal(nodeOverrides[0].originalText, '渚线完全进入')
assert.equal(nodeOverrides[0].originalTooltip, '点击转到第51页')
assert.equal(nodeOverrides[0].originalJumps[0].toPage, 51)
assert.doesNotMatch(JSON.stringify(nodeOverrides), /永久版/)
const p23PageNode = pages[23].nodes.find((node) => node.id === 'p23_box_17_3')
assert.equal(p23PageNode.text, '渚 BAD ENDING')
assert.equal(p23PageNode.originalText, '渚线完全进入')
assert.equal(p23PageNode.originalTooltip, '点击转到第51页')
assert.equal(p23PageNode.tooltip, undefined)
assert.equal(p23PageNode.jumps.length, 1)
assert.equal(p23PageNode.jumps[0].toPage, 51)
assert.equal(p23PageNode.jumps[0].disabled, true)
const p23Search = manifest.searchIndex.find((row) => row.nodeId === 'p23_box_17_3')
assert.ok(p23Search && !p23Search.keywords.includes('点击转到第51页'))
const p23Section = sections.find((section) => section.sectionId === 'public/23')
const p23Override = p23Section.nodes.find((node) => node.id === 'p23_box_17_3')
assert.equal(p23Override.kind, 'quit')
assert.equal(p23Override.text, '渚 BAD ENDING')
assert.equal(p23Override.jumps.length, 0, 'The P51 jump must be disabled in the modern graph')
const p23Entry = p23Section.nodes.find((node) => node.id === 'p23_box_17_1')
assert.equal(
  p23Entry.jumps[0].target.sectionId,
  'nagisa/51',
  'The real Nagisa entry p23_box_17_1 must keep its jump',
)

// Rebuild the manuscript's visible edge set from Linkline.Lines and compare
// the complete set, not just the edges we happened to keep. The only accepted
// differences are the reviewed P21/P22/P57/P61 corrections: two manuscript-only
// P57 links and five converted-only links. P46/P59/P64 corrections already
// agree with the drawing and therefore appear in both sets.
const edgeAudit = assertEdgeSets(pages)

// Every continuation port must have exactly one reverse port, and the final
// section stitching must contain exactly the cross-product of both sides.
const portChecks = []
for (const p of pages) {
  for (const c of p.continuations.filter((c) => c.direction === 'out')) {
    const partners = pages[c.targetPage].continuations.filter(
      (k) => k.direction === 'in' && k.targetPage === p.page,
    )
    assert.equal(
      partners.length,
      1,
      'Port P' + p.page + '->P' + c.targetPage + ' reverse count ' + partners.length,
    )
    c.targetNodeIds = partners[0].connectedNodeIds
    portChecks.push({
      page: p.page,
      direction: 'out',
      targetPage: c.targetPage,
      nodeIds: c.connectedNodeIds,
      targetNodeIds: c.targetNodeIds,
      title: c.title,
    })
  }
  for (const c of p.continuations.filter((c) => c.direction === 'in')) {
    const partners = pages[c.targetPage].continuations.filter(
      (k) => k.direction === 'out' && k.targetPage === p.page,
    )
    assert.equal(
      partners.length,
      1,
      'Port P' + p.page + '<-P' + c.targetPage + ' reverse count ' + partners.length,
    )
    c.targetNodeIds = partners[0].connectedNodeIds
    assert.deepEqual(
      partners[0].targetNodeIds,
      c.connectedNodeIds,
      'Port P' + p.page + ' node sets differ',
    )
    portChecks.push({
      page: p.page,
      direction: 'in',
      targetPage: c.targetPage,
      nodeIds: c.connectedNodeIds,
      targetNodeIds: partners[0].connectedNodeIds,
      title: c.title,
    })
  }
}
assert.equal(portChecks.length, 14, 'Port count')
for (const s of sections) {
  const expected = new Set()
  const outs = s.sourcePages.flatMap((page) =>
    pages[page].continuations.filter((c) => c.direction === 'out' && s.sourcePages.includes(c.targetPage)),
  )
  for (const c of outs)
    for (const from of c.connectedNodeIds)
      for (const to of c.targetNodeIds) expected.add(from + '-' + to)
  const actual = new Set(s.edges.filter((e) => e.source === 'continuation').map((e) => e.id))
  assert.deepEqual(
    [...expected].sort(),
    [...actual].sort(),
    'Section continuation stitching mismatch in ' + s.sectionId,
  )
}

assert.deepEqual(
  [...Object.keys(manifest.pageIndex).map(Number)].sort((a, b) => a - b),
  Array.from({ length: 68 }, (_, i) => i + 1),
  'Every guide page must belong to exactly one section',
)
assert.equal(manifest.anchorIndex.p1_header.sectionId, 'manual')
assert.ok(
  pages[1].metadataNodes.some(
    (n) => n.kind === 'text' && n.id === manifest.anchorIndex.p1_header.nodeId,
  ),
  'Manual anchor must point at a rendered legend paragraph',
)
assert.equal(manifest.legacyDays['04-14'].candidates[0], 'public/1')
assert.equal(manifest.legacyDays['04-20'].candidates[0], 'public/12')
const day0429 = manifest.legacyDays['04-29'].candidates
assert.equal(day0429[0], 'gunfight/61', '04-29 should open the date-matching range first')
assert.ok(day0429.includes('fuuko/44'), '04-29 must keep Fuuko route 44 from the old index')
assert.ok(day0429.includes('kotomi/41'), '04-29 must keep Kotomi route 41 from the old index')
assert.deepEqual(
  manifest.legacyDays['04-21'].candidates,
  ['public/13', 'misae/26', 'kotomi/40', 'public/12'],
  '04-21: explicit dates first, then the 4/20–4/23 range, then unrelated 4/20',
)
for (const [key, entry] of Object.entries(manifest.legacyDays)) {
  assert.ok(entry.candidates.length, 'Legacy day has no section: ' + key)
  for (const id of entry.candidates)
    assert.equal(manifest.pageIndex[Number(id.split('/')[1])], id, 'Legacy day target: ' + id)
}
const manualDocs = manifest.searchIndex.filter((r) => r.sectionId === 'manual')
assert.equal(
  manualDocs.length,
  1 +
    pages[0].metadataNodes.filter((n) => n.jumps.length).length +
    pages[1].metadataNodes.filter((n) => n.kind === 'text').length +
    pages[1].metadataNodes.filter((n) => n.comment).length +
    1,
  'Every manual search hit must map to a rendered element',
)
assert.equal(new Set(manualDocs.map((r) => r.nodeId)).size, manualDocs.length)
assert.ok(manualDocs.every((r) => r.text.trim()))
assert.deepEqual(
  [0, 1, 2].map((count) => wires.filter((w) => Number(!!w.from) + Number(!!w.to) === count).length),
  [105, 306, 2009],
)
assert.equal(nodes.flatMap((n) => n.routeBadges).length, 437)
assert.equal(pages[1].legendLines.length, 11)
for (const s of sections)
  for (const b of s.subgraphs) {
    assert.ok(b.anchor && b.entries.length && b.members.length, 'Unresolved Board ' + b.boardId)
  }
assert.deepEqual(
  pages.filter((p) => p.nodes.some((n) => n.comment?.optionGroups.length > 1)).map((p) => p.page),
  [18, 20, 51, 56],
)
for (const n of all) {
  for (const j of n.jumps) {
    const dest = j.toPage ?? Number(n.id.match(/^p(\d+)/)[1])
    assert.ok(pages[dest])
    if (j.toAnchor) assert.equal(manifest.anchorIndex[j.toAnchor]?.page, dest)
  }
  for (const badge of n.routeBadges)
    assert.ok(badge.label && ['enter', 'exit', 'untrigger'].includes(badge.effect), 'Badge ' + n.id)
  if (n.comment) {
    assert.doesNotMatch(JSON.stringify(n.comment), /<\/?\w+[^>]*>/)
    for (const group of n.comment.optionGroups)
      for (const choice of group.choices)
        assert.ok(choice.style === '+' || choice.style === '-', 'Option arrow ' + n.id)
  }
}
const sectionNodeIds = sections.flatMap((s) => s.nodes.map((n) => n.id))
const indexedNodeIds = new Set(
  manifest.searchIndex.filter((r) => r.sectionId !== 'manual').map((r) => r.nodeId),
)
assert.deepEqual(
  sectionNodeIds.filter((id) => !indexedNodeIds.has(id)),
  [],
  'Every section node must be searchable',
)

// P33 (体育仓库事件) records each branch's outcome as a terminal label with
// no drawn exit. validate.mjs owns that verified exception list.
checkTerminalOutcomes(pages)
assertNoEmptyComments(pages)
assertNoEntityLeaks(pages)
const stops = unexplainedStops(pages)
assert.deepEqual(stops, [], 'Unexplained branch exits: ' + JSON.stringify(stops))

for (const s of sections) {
  const children = new Map(s.nodes.map((n) => [n.id, []]))
  for (const e of s.edges) children.get(e.from).push(e.to)
  const active = new Set(),
    done = new Set()
  function visit(id) {
    if (done.has(id)) return
    assert.ok(!active.has(id), 'Cycle at ' + id)
    active.add(id)
    for (const child of children.get(id)) visit(child)
    active.delete(id)
    done.add(id)
  }
  for (const id of children.keys()) visit(id)
}

// Nothing is written until every gate above has passed. Writes then overwrite
// files in place; there is no transactional commit, so an interruption during
// the write phase can leave a mixed tree (a rerun repairs it). Stale section
// files are removed only after the new set has been written.
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
}
const written = new Set()
for (const p of pages) {
  write('generated/pages/' + p.page + '.json', p)
  written.add(path.resolve('generated/pages/' + p.page + '.json'))
}
for (const s of sections) {
  write('generated/guide/sections/' + s.sectionId + '.json', s)
  written.add(path.resolve('generated/guide/sections/' + s.sectionId + '.json'))
}
write('generated/guide/manifest.json', manifest)
const sectionsDir = 'generated/guide/sections'
if (fs.existsSync(sectionsDir))
  for (const relative of fs.readdirSync(sectionsDir, { recursive: true })) {
    const file = path.resolve(sectionsDir, relative)
    if (fs.statSync(file).isFile() && !written.has(file)) fs.rmSync(file)
  }
const report = {
  totals,
  stats: stats.byName,
  statsLabels: Object.fromEntries(stats.rows.map((row) => [row.name, row.label])),
  unexplainedStops: stops,
  sections: sections.length,
  edges: sections.flatMap((s) => s.edges).length,
  edgeSources: sections
    .flatMap((s) => s.edges)
    .reduce((counts, edge) => {
      counts[edge.source] = (counts[edge.source] ?? 0) + 1
      return counts
    }, {}),
  adjudicatedEdges: sections
    .flatMap((s) => s.edges)
    .filter((edge) => edge.adjudicated)
    .map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      source: edge.source,
      correction: edge.correction,
      inferred: edgeAudit.rebuiltOnly.includes(edge.id),
    })),
  geometry: edgeAudit,
  searchDocuments: manifest.searchIndex.length,
  corrections: pages.flatMap((p) => p.corrections),
  sharedComments,
  nodeOverrides,
  ports: portChecks,
  jumps: {
    total: jumpAudit.total,
    withTitle: jumpAudit.withTitle,
    withoutTitle: jumpAudit.withoutTitle,
    issues: jumpAudit.issues,
  },
  pages: pages.map((p) => ({
    page: p.page,
    nodes: p.nodes.length,
    edges: p.edges.length,
    continuations: p.continuations,
  })),
}
write('generated/validation-report.json', report)
console.table(stats.rows)
console.log(
  sections.length +
    ' sections, ' +
    report.edges +
    ' edges (' +
    Object.entries(report.edgeSources)
      .map(([source, count]) => count + ' ' + source)
      .join(', ') +
    '), ' +
    report.adjudicatedEdges.length +
    ' adjudicated, ' +
    report.geometry.originalEdges +
    ' manuscript edges (' +
    report.geometry.segments +
    ' segments; ' +
    report.geometry.originalOnly.length +
    ' manuscript-only, ' +
    report.geometry.rebuiltOnly.length +
    ' rebuilt-only), ' +
    portChecks.length +
    ' port endpoints, ' +
    report.searchDocuments +
    ' search documents validated.',
)
