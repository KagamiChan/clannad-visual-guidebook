import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { extract } from './extract.mjs'
import { buildNetwork } from './wireNetwork.mjs'
import { applyNodeOverrides, restoreMissingExit } from './corrections.mjs'
import { applyErrata } from './errata.mjs'
import { applyScriptCorrections, applyScriptEdgeCorrections } from './scriptCorrections.mjs'
import { assemble } from './routeCatalog.mjs'
import { assertNoEmptyComments, assertNoEntityLeaks, checkTerminalOutcomes, unexplainedStops } from './validate.mjs'
import { assertStats, buildStats } from './stats.mjs'
import { assertEdgeSets } from './geometry.mjs'
import { validateJumpTargets } from './jumps.mjs'

const pages = Array.from({ length: 69 }, (_, i) => buildNetwork(extract(i)))
for (const page of pages) applyNodeOverrides(page)
for (const page of pages) applyErrata(page)
for (const page of pages) applyScriptCorrections(page)
for (const page of pages) applyScriptEdgeCorrections(page)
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

const errata = pages.flatMap((page) => page.errata)
const errataIds = [...new Set(errata.map((item) => item.id))].sort()
assert.deepEqual(errataIds, [
  'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10', 'B11',
  'B12', 'B13', 'B14', 'B15', 'B16', 'B17', 'B19', 'B20', 'B21', 'B22',
  'B23', 'B24', 'B25', 'B26', 'B27', 'B28', 'B29', 'B30', 'B31', 'B32',
  'B33', 'B34',
])
const bits = (values) => values.map((flag) => (flag ? 1 : 0)).join('')
const p3Events = pages[3].nodes.find((node) => node.id === 'p3_box_19_0').comment
assert.equal(bits(p3Events.optionGroups[0].events), '00000100')
assert.equal(bits(p3Events.events), '00000100')
const p13Events = pages[13].nodes.find((node) => node.id === 'p13_box_3_0').comment
assert.equal(bits(p13Events.optionGroups[0].events), '00010000')
assert.equal(bits(p13Events.events), '00010000')
const p18Events = pages[18].nodes.find((node) => node.id === 'p18_box_14_0').comment
assert.equal(bits(p18Events.optionGroups[0].events), '01010000')
assert.equal(
  bits(p18Events.optionGroups[1].events),
  '01010000',
  'P18 second injection row must stay unchanged',
)
assert.equal(bits(p18Events.events), '01010000')
const p2Events = pages[2].nodes.find((node) => node.id === 'p2_box_17_0').comment
assert.equal(bits(p2Events.events), '11110001', 'B02 FakeGF and 64HIT bits corrected')
assert.equal(bits(p2Events.optionGroups[0].events), '11110001', 'B02 option-group FakeGF and 64HIT bits corrected')
const p6Comment = pages[6].nodes.find((node) => node.id === 'p6_box_14_1').comment
assert.deepEqual(
  p6Comment.optionGroups[0].choices.map((choice) => choice.style + choice.text),
  ['+在校内闲逛', '+睡一觉', '-向她搭话'],
)
assert.equal(pages[1].legendHeader.dateE, 'Legend')
assert.equal(pages[18].header.dateE, 'April 23rd~Part 1')
assert.equal(pages[19].header.dateE, 'April 23rd~Part 2')
assert.equal(pages[20].header.dateE, 'April 23rd~Part 3')
assert.equal(pages[27].header.dateE, 'April 25th~May 2nd')
assert.match(
  pages[2].nodes.find((node) => node.id === 'p2_box_11_0').comment.selectTokens.map((token) => token.text).join(''),
  /我对此也颇感兴趣/,
)
assert.doesNotMatch(
  JSON.stringify(pages[6].nodes.find((node) => node.id === 'p6_box_14_1').comment),
  /进入进入/,
)
assert.match(
  pages[11].nodes.find((node) => node.id === 'p11_box_4_0').comment.selectTokens.map((token) => token.text).join(''),
  /去资料室，如果您要进入有纪宁线/,
)
assert.match(
  pages[53].nodes.find((node) => node.id === 'p53_box_20_0').comment.selectTokens.map((token) => token.text).join(''),
  /在28日的分支/,
)
assert.equal(pages[53].header.dateC, '4月29日～4月30日')
assert.equal(pages[53].header.dateE, 'April 29th~April 30th')
assert.equal(sections.find((item) => item.sectionId === 'nagisa/53').title, '4月29日～4月30日')
assert.equal(pages[50].header.dateC, '风子大师（三）')
assert.equal(pages[50].header.dateE, 'Fuuko Master~Part 3')
assert.equal(pages[57].header.dateC, '3对3篮球赛(二)')
assert.equal(pages[57].header.dateE, '3 on 3 Basketball Match - Part2')
assert.equal(pages[61].nodes.find((node) => node.id === 'p61_box_13_0').text, '28日，春原强迫风子加入')
assert.equal(pages[66].nodes.find((node) => node.id === 'p66_box_0_0').text, '同栖篇,对父亲反应的不解')
assert.equal(pages[44].nodes.find((node) => node.id === 'p44_box_6_0').text, '4月29日')
const correctedTexts = [
  [5, 'p5_box_7_0', '春原挑战智代（四回目）'],
  [5, 'p5_box_7_0', null, '春原挑战智代'],
  [7, 'p7_box_1_0', '17日，春原挑战智代（四回目）'],
  [19, 'p19_box_15_0', '再看一会儿'],
  [20, 'p20_box_5_1', '再继续谈话'],
  [23, 'p23_box_4_0', '再看一会儿'],
  [29, 'p29_box_3_0', '5日，希望和智代的快乐能持续下去'],
  [37, 'p37_box_10_0', '20日，芳野寻求帮手'],
  [38, 'p38_box_4_0', '20日，芳野寻求帮手'],
  [38, 'p38_box_6_0', '憧憬芳野的芽衣'],
  [39, 'p39_box_13_1', '17日，春原挑战智代（四回目）'],
  [41, 'p41_box_11_1', '琴美 BAD ENDING'],
  [41, 'p41_box_15_1', '琴美 BAD ENDING'],
  [41, 'p41_box_21_0', '琴美 BAD ENDING'],
  [42, 'p42_box_7_0', '琴美 BAD ENDING'],
  [42, 'p42_box_23_0', '琴美 BAD ENDING'],
  [42, 'p42_box_24_0', '琴美 GOOD ENDING'],
  [43, 'p43_box_9_0', '公共 BAD ENDING'],
  [49, 'p49_box_9_1', '24日，风子陷入幻想（四）'],
  [49, 'p49_box_16_1', '24日，风子陷入幻想（四）'],
]
for (const [page, id, text, commentTitle] of correctedTexts) {
  const node = pages[page].nodes.find((item) => item.id === id)
  if (text) assert.equal(node.text, text, 'Errata text ' + id)
  if (commentTitle) assert.equal(node.comment.title, commentTitle, 'Errata comment ' + id)
}
assert.ok(
  manifest.searchIndex.some((row) => row.nodeId === 'p61_box_13_0' && row.text.includes('春原')),
)
assert.ok(
  manifest.searchIndex.some((row) => row.nodeId === 'p66_box_0_0' && row.text.includes('反应')),
)

const scriptCorrections = pages.flatMap((page) => page.scriptCorrections)
const scriptIds = [...new Set(scriptCorrections.map((item) => item.id))].sort()
assert.deepEqual(scriptIds, [
  'S01', 'S02', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14',
  'S15', 'S16', 'S17', 'S18', 'S19', 'S20', 'S21', 'S22', 'S23', 'S24', 'S25', 'S26', 'S27',
  'S28', 'S29', 'S30', 'S31', 'S32', 'S33', 'S34', 'S35', 'S36', 'S37', 'S38', 'S39', 'S40',
  'S41', 'S42', 'S43', 'S44', 'S45', 'S46', 'S47', 'S48', 'S49', 'S50', 'S51', 'S52',
])
for (const [page, id, text] of [
  [11, 'p11_box_11_2', '回家'],
  [49, 'p49_box_21_1', '“替换聊天对象”返回本菜单（未完成）'],
  [49, 'p49_box_22_1', '“替换怀中雕刻”返回本菜单（未完成）'],
  [50, 'p50_box_12_0', '4月28日是否进入恶作剧选项菜单'],
  [50, 'p50_box_20_1', '已获得“风子使”且4月27日捏过鼻子'],
  [25, 'p25_box_9_1', '21日与智代共进午餐（24日判定）'],
  [29, 'p29_box_13_0', '18日，美佐枝的猫事件入口'],
  [58, 'p58_box_3_0', '拜托她'],
  [61, 'p61_box_17_1', '1分败北（业余棒球 BAD ENDING）'],
  [61, 'p61_box_17_2', '2分败北（业余棒球 BAD ENDING）'],
  [64, 'p64_box_3_0', '“光”获得数大于等于11'],
  [65, 'p65_box_1_1', '不对'],
  [65, 'p65_box_19_0', '5月12日,独自打发闲暇时间'],
  [68, 'p68_box_19_1', '让渚一个人去'],
]) {
  const node = [...pages[page].metadataNodes, ...pages[page].nodes].find((item) => item.id === id)
  assert.equal(node?.text, text, 'Script correction text ' + id)
}
const p50Note = pages[50].nodes.find((node) => node.id === 'p50_box_14_0').comment.selectTokens
  .map((token) => token.text)
  .join('')
assert.match(p50Note, /若4月28日未进入恶作剧选项菜单，则直接进入/)
const p50Master = pages[50].nodes.find((node) => node.id === 'p50_box_20_1')
assert.equal(p50Master.comment.title, '已获得“风子使”且4月27日捏过鼻子')
assert.match(
  p50Master.comment.selectTokens.map((token) => token.text).join(''),
  /获得称号“风子使”.*升格为“风子大师”/,
)
assert.match(
  p50Master.comment.selectTokens.map((token) => token.text).join(''),
  /成为“风子大师”/,
)
assert.doesNotMatch(
  p50Master.comment.selectTokens.map((token) => token.text).join(''),
  /风子召唤使/,
)
assert.match(
  pages[50].nodes.find((node) => node.id === 'p50_box_14_0').comment.selectTokens
    .map((token) => token.text)
    .join(''),
  /如果4项常规恶作剧全部达成，则获得称号“风子使”/,
)
assert.equal(pages[50].nodes.find((node) => node.id === 'p50_box_22_0').text, '“风子大师”达成')
for (const [page, id] of [
  [25, 'p25_box_10_0'],
  [25, 'p25_box_10_1'],
  [29, 'p29_box_14_0'],
  [29, 'p29_box_14_1'],
  [46, 'p46_box_10_0'],
  [46, 'p46_box_10_0'],
  [46, 'p46_box_16_0'],
  [46, 'p46_box_16_3'],
  [12, 'p12_box_7_0'],
  [19, 'p19_box_7_0'],
  [19, 'p19_box_13_0'],
  [19, 'p19_box_2_0'],
  [39, 'p39_box_6_2'],
  [43, 'p43_box_6_0'],
  [43, 'p43_box_6_1'],
  [43, 'p43_box_8_1'],
  [43, 'p43_box_10_0'],
]) {
  const node = [...pages[page].metadataNodes, ...pages[page].nodes].find((item) => item.id === id)
  assert.ok(node?.scriptNote?.zh && node.scriptNote.en && node.scriptNote.ja, 'Script note ' + id)
}
for (const page of [42]) {
  const p = pages[page]
  for (const id of ['p42_box_2_1', 'p42_box_3_0']) {
    const node = [...p.metadataNodes, ...p.nodes].find((item) => item.id === id)
    assert.ok(node?.scriptNote?.zh && node.scriptNote.en && node.scriptNote.ja, 'Script note ' + id)
  }
  const edges = new Set(p.edges.map((edge) => edge.id))
  assert.ok(edges.has('p42_box_2_0-p42_box_5_0'))
  assert.ok(edges.has('p42_box_2_1-p42_box_3_0'))
  assert.ok(!edges.has('p42_box_2_0-p42_box_3_0'))
  assert.ok(!edges.has('p42_box_2_1-p42_box_8_0'))
}
assert.match(
  pages[26].nodes.find((node) => node.id === 'p26_box_1_0').comment.selectTokens.map((t) => t.text).join(''),
  /喜欢美佐枝的理由（一）和喜欢美佐枝的理由（二）/,
)
assert.match(
  pages[39].nodes.find((node) => node.id === 'p39_box_6_2').comment.selectTokens.map((t) => t.text).join(''),
  /赶去学生食堂.*恢复渚的伪女友候选/,
)
assert.match(
  pages[46].nodes.find((node) => node.id === 'p46_box_10_0').comment.selectTokens.map((t) => t.text).join(''),
  /23日至24日只有2次.*23日至25日最多可能3次/s,
)
assert.match(
  pages[21].nodes.find((node) => node.id === 'p21_box_7_0').comment.selectTokens.map((t) => t.text).join(''),
  /P27～P29（P30为64HIT）/,
)
assert.deepEqual(
  pages[49].nodes.find((node) => node.id === 'p49_box_21_0').asideNotes,
  ['“替换聊天对象”返回本菜单（未完成）'],
)
assert.deepEqual(
  pages[49].nodes.find((node) => node.id === 'p49_box_22_0').asideNotes,
  ['“替换怀中雕刻”返回本菜单（未完成）'],
)
assert.deepEqual(pages[50].nodes.find((node) => node.id === 'p50_box_6_0').asideNotes, ['重新选择'])
assert.match(pages[50].nodes.find((node) => node.id === 'p50_box_5_0').asideNotes[0], /MAX/)
assert.match(pages[50].nodes.find((node) => node.id === 'p50_box_8_0').asideNotes[0], /MAX/)
for (const [page, id, pattern] of [
  [49, 'p49_box_19_0', /MAX/],
  [49, 'p49_box_20_0', /两次/],
  [50, 'p50_box_15_0', /MAX/],
  [50, 'p50_box_18_0', /MAX/],
  [50, 'p50_box_16_0', /前进\/升级/],
]) {
  assert.match(pages[page].nodes.find((node) => node.id === id).asideNotes[0], pattern, id)
}
for (const [page, id, pattern] of [
  [49, 'p49_box_19_1', /MAX/],
  [49, 'p49_box_20_1', /两次/],
  [50, 'p50_box_15_1', /MAX/],
  [50, 'p50_box_18_1', /MAX/],
  [50, 'p50_box_16_1', /前进\/升级/],
]) {
  assert.match(pages[page].nodes.find((node) => node.id === id).text, pattern, id)
}
assert.match(
  pages[42].nodes.find((node) => node.id === 'p42_box_3_0').comment.selectTokens.map((t) => t.text).join(''),
  /不存在“告白不计点”的例外/,
)
assert.equal(pages[13].nodes.find((node) => node.id === 'p13_box_7_0').comment.title, '风子大师')
assert.match(
  pages[19].nodes.find((node) => node.id === 'p19_box_2_0').comment.selectTokens.map((t) => t.text).join(''),
  /另有一条与本路线互斥的分支：/,
)
assert.doesNotMatch(
  pages[19].nodes.find((node) => node.id === 'p19_box_2_0').comment.selectTokens.map((t) => t.text).join(''),
  /不能同时成立/,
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
assert.equal(day0429[0], 'nagisa/53', '04-29 should open the corrected 4/29–4/30 title first')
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
  errata,
  scriptCorrections: pages.flatMap((p) => p.scriptCorrections),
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
