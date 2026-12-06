import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot, readJson } from './lib.mjs'

const root = repoRoot()
const read = (relative) => readJson(path.join(root, relative))
const bindings = read('generated/steam/bindings.json')
const editorial = read('generated/steam/editorial.json')
const meta = read('generated/steam/ui/meta.json')
const pageFiles = fs
  .readdirSync(path.join(root, 'generated', 'pages'))
  .filter((name) => /^\d+\.json$/.test(name))
  .map((name) => readJson(path.join(root, 'generated', 'pages', name)))
const pageById = new Map(pageFiles.map((page) => [page.page, page]))
const pages = [42, 25, 29, 26, 39, 43].map((page) => pageById.get(page))
const bits = (flags) => flags.map((flag) => (flag ? 1 : 0)).join('')

assert.equal(bindings.schemaVersion, 1)
assert.equal(bindings.edition.appId, '324160')
assert.equal(bindings.edition.buildId, '6751983')
assert.equal(bindings.coverage.pages.total, pageFiles.length)
assert.ok(bindings.coverage.pages.bound > 0 && bindings.coverage.pages.bound <= pageFiles.length)
const allChoices = bindings.menus.flatMap((menu) => menu.choices)
const uniqueChoices = new Map(allChoices.map((choice) => [choice.serial, choice]))
assert.equal(bindings.coverage.choices.total, uniqueChoices.size)
assert.equal(bindings.coverage.choices.occurrences, allChoices.length)
assert.equal(bindings.coverage.choices.zh, uniqueChoices.size)
assert.equal(bindings.coverage.choices.ja, uniqueChoices.size)
assert.equal(bindings.coverage.choices.en, uniqueChoices.size)
assert.equal(bindings.coverage.english.missing, 0)
assert.equal(bindings.issues.filter((issue) => issue.level === 'error').length, 0)
const outputNodes = Object.values(bindings.nodes)
assert.equal(bindings.coverage.nodes.bound, outputNodes.length)
assert.equal(
  bindings.coverage.nodes.confirmed,
  outputNodes.filter((node) => node.status === 'confirmed').length,
)
assert.equal(
  bindings.coverage.nodes.authorOnly,
  outputNodes.filter((node) => node.status === 'author-only').length,
)
assert.equal(
  bindings.coverage.nodes.ambiguous,
  outputNodes.filter((node) => node.status === 'ambiguous').length,
)
assert.equal(bindings.coverage.nodes.bound, new Set(outputNodes.map((node) => node.nodeId)).size)

const nodeIds = new Set()
for (const page of pageFiles) {
  for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) nodeIds.add(node.id)
}
for (const id of Object.keys(bindings.nodes)) assert.ok(nodeIds.has(id), 'Binding node missing: ' + id)

const menuIds = new Set()
for (const menu of bindings.menus) {
  assert.ok(menu.scriptMenuId, 'Missing scriptMenuId: ' + menu.id)
  assert.ok(!menuIds.has(menu.id), 'Duplicate menu id: ' + menu.id)
  menuIds.add(menu.id)
  if (menu.parentId) assert.ok(bindings.nodes[menu.parentId], 'Missing menu parent: ' + menu.parentId)
  const indexes = new Set()
  for (const choice of menu.choices) {
    assert.ok(choice.serial, 'Missing serial: ' + menu.id)
    assert.ok(choice.zh, 'Missing zh: ' + menu.id)
    assert.ok(choice.ja, 'Missing ja: ' + menu.id)
    assert.ok(choice.en, 'Missing en: ' + menu.id)
    assert.ok(!indexes.has(choice.index), 'Duplicate choice index: ' + menu.id)
    indexes.add(choice.index)
    if (choice.nodeId) assert.ok(bindings.nodes[choice.nodeId], 'Missing choice node: ' + choice.nodeId)
  }
}

const shared = bindings.menus.filter((menu) => menu.scriptMenuId === '1417:75')
assert.equal(shared.length, 2)
assert.deepEqual(
  shared.map((menu) => menu.parentId).sort(),
  ['p6_box_12_0', 'p6_box_18_0'],
)
assert.deepEqual(
  shared.find((menu) => menu.parentId === 'p6_box_12_0').choices.map((choice) => choice.nodeId).sort(),
  ['p6_box_13_0', 'p6_box_13_1'],
)
assert.deepEqual(
  shared.find((menu) => menu.parentId === 'p6_box_18_0').choices.map((choice) => choice.nodeId).sort(),
  ['p6_box_19_0', 'p6_box_19_1'],
)

const p49 = bindings.menus.find((menu) => menu.scriptMenuId === '1006:52')
assert.equal(p49.parentId, 'p49_box_18_0')
assert.equal(p49.choices.length, 5)
assert.ok(p49.choices.some((choice) => choice.serial === '04013310' && choice.extra))
assert.ok(p49.note.zh && p49.note.en && p49.note.ja)
assert.ok(p49.choices.every((choice) => choice.outcome?.zh && choice.outcome?.en && choice.outcome?.ja))

for (const scriptMenuId of ['1008:21', '1009:54']) {
  const menu = bindings.menus.find((item) => item.scriptMenuId === scriptMenuId)
  assert.equal(menu.parentId, scriptMenuId === '1008:21' ? 'p50_box_4_0' : 'p50_box_14_0')
  assert.equal(menu.choices.length, 5)
  assert.ok(menu.choices.every((choice) => choice.en))
}
const p50retry = ['1006:52', '1008:21', '1009:54'].map((id) =>
  bindings.menus.find((menu) => menu.scriptMenuId === id),
)
const outcomeKinds = new Set(['retry', 'conditional-retry', 'advance', 'exit'])
for (const menu of p50retry) {
  for (const choice of menu.choices) {
    assert.ok(outcomeKinds.has(choice.outcome?.kind), 'Invalid outcome kind ' + menu.scriptMenuId)
  }
}
const kindOf = (menuId, serial) =>
  bindings.menus
    .find((menu) => menu.scriptMenuId === menuId)
    .choices.find((choice) => choice.serial === serial).outcome.kind
assert.equal(kindOf('1006:52', '17001020'), 'conditional-retry')
assert.equal(kindOf('1006:52', '17001030'), 'conditional-retry')
assert.equal(kindOf('1006:52', '17001040'), 'retry')
assert.equal(kindOf('1006:52', '17001050'), 'retry')
assert.equal(kindOf('1006:52', '04013310'), 'exit')
assert.equal(kindOf('1008:21', '17001020'), 'conditional-retry')
assert.equal(kindOf('1008:21', '17001030'), 'retry')
assert.equal(kindOf('1008:21', '17001050'), 'conditional-retry')
assert.equal(kindOf('1009:54', '17001030'), 'advance')
assert.equal(kindOf('1009:54', '04016300'), 'advance')
for (const menu of p50retry) {
  const page = pageById.get(menu.page)
  for (const choice of menu.choices) {
    if (!choice.nodeId) continue
    const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === choice.nodeId)
    const aside = node?.asideNotes?.[0] || ''
    if (choice.outcome.kind === 'conditional-retry') {
      const condition = menu.scriptMenuId === '1006:52' && choice.serial === '17001030' ? /两次/ : /MAX/
      assert.match(aside, condition, 'Conditional card ' + choice.nodeId)
      const hiddenId = choice.nodeId.replace(/_0$/, '_1')
      const hidden = [...page.metadataNodes, ...page.nodes].find((item) => item.id === hiddenId)
      if (hidden) assert.match(hidden.text, condition, 'Conditional aside ' + hiddenId)
    } else if (choice.outcome.kind === 'retry') {
      assert.match(aside, /重新选择|返回本菜单|未完成/, 'Retry card ' + choice.nodeId)
    } else if (choice.outcome.kind === 'advance') {
      assert.match(aside, /前进|升级|达成/, 'Advance card ' + choice.nodeId)
    }
  }
}
const p50bring = bindings.menus
  .find((menu) => menu.scriptMenuId === '1008:21')
  .choices.find((choice) => choice.serial === '17001030')
assert.match(p50bring.outcome.en, /Returns to this menu/)
const p50late = bindings.menus.find((menu) => menu.scriptMenuId === '1009:54')
assert.match(p50late.note.en, /April 29/)
assert.doesNotMatch(p50late.note.en, /April 30/)
assert.match(
  p50late.choices.find((choice) => choice.serial === '17001030').outcome.en,
  /Advance/,
)
const p50cards = pageById.get(50).nodes
assert.deepEqual(p50cards.find((node) => node.id === 'p50_box_6_0').asideNotes, ['重新选择'])
assert.match(p50cards.find((node) => node.id === 'p50_box_5_0').asideNotes[0], /MAX/)
assert.match(p50cards.find((node) => node.id === 'p50_box_8_0').asideNotes[0], /MAX/)
assert.equal(pageById.get(13).nodes.find((node) => node.id === 'p13_box_7_0').comment.title, '风子大师')
assert.match(
  pageById.get(42).nodes.find((node) => node.id === 'p42_box_3_0').comment.selectTokens.map((t) => t.text).join(''),
  /不存在“告白不计点”的例外/,
)
assert.match(
  pageById.get(19).nodes.find((node) => node.id === 'p19_box_2_0').comment.selectTokens.map((t) => t.text).join(''),
  /另有一条与本路线互斥的分支：/,
)
assert.doesNotMatch(
  pageById.get(19).nodes.find((node) => node.id === 'p19_box_2_0').comment.selectTokens.map((t) => t.text).join(''),
  /不能同时成立/,
)

const p53 = bindings.menus.find((menu) => menu.scriptMenuId === '6430:4376')
assert.equal(p53.variants.length, 5)
assert.equal(p53.variants.filter((variant) => variant.active).length, 1)
assert.equal(p53.variants.find((variant) => variant.active).id, 'kyou')
for (const variant of p53.variants) {
  assert.ok(variant.partner.zh && variant.partner.en && variant.partner.ja)
  assert.ok(variant.choices.every((choice) => choice.zh && choice.ja && choice.en))
}

for (const id of ['p46_box_11_0', 'p46_box_11_1', 'p46_box_17_0', 'p46_box_17_1', 'p46_box_17_2', 'p46_box_17_3']) {
  const node = bindings.nodes[id]
  assert.equal(node.witnesses.length, 2, 'Witness set ' + id)
  assert.ok(node.witnesses.every((witness) => witness.serial && witness.zh && witness.ja && witness.en))
  assert.notEqual(node.witnesses[0].serial, node.witnesses[1].serial)
}

const p42 = pageById.get(42)
const p42Edges = new Set(p42.edges.map((edge) => edge.id))
assert.ok(p42Edges.has('p42_box_2_0-p42_box_5_0'))
assert.ok(p42Edges.has('p42_box_2_1-p42_box_3_0'))
assert.ok(!p42Edges.has('p42_box_2_0-p42_box_3_0'))
assert.ok(!p42Edges.has('p42_box_2_1-p42_box_8_0'))
for (const id of ['p42_box_2_1', 'p42_box_3_0']) {
  const node = [...p42.metadataNodes, ...p42.nodes].find((item) => item.id === id)
  assert.ok(node.scriptNote?.zh && node.scriptNote.en && node.scriptNote.ja)
}

for (const [page, id] of [
  [25, 'p25_box_10_0'],
  [29, 'p29_box_14_0'],
  [39, 'p39_box_6_2'],
  [43, 'p43_box_6_0'],
  [43, 'p43_box_10_0'],
  [12, 'p12_box_7_0'],
  [19, 'p19_box_2_0'],
  [19, 'p19_box_7_0'],
  [18, 'p18_box_14_0'],
]) {
  const data = pageById.get(page)
  const node = [...data.metadataNodes, ...data.nodes].find((item) => item.id === id)
  assert.ok(node.scriptNote?.zh && node.scriptNote.en && node.scriptNote.ja, 'Script note ' + id)
}
assert.match(pageById.get(25).nodes.find((node) => node.id === 'p25_box_10_0').scriptNote.zh, /05015470/)
assert.match(pageById.get(29).nodes.find((node) => node.id === 'p29_box_14_0').scriptNote.zh, /00031770/)
assert.equal(bindings.nodes.p25_box_10_0.status, 'confirmed')
assert.equal(bindings.nodes.p25_box_10_0.role, 'historical-reference')
assert.equal(bindings.nodes.p29_box_14_0.status, 'confirmed')
assert.equal(bindings.nodes.p29_box_14_0.role, 'historical-reference')
let scriptNoteCount = 0
for (const page of pageFiles) {
  for (const node of [...(page.metadataNodes || []), ...(page.nodes || [])]) {
    if (!node.scriptNote) continue
    scriptNoteCount++
    assert.ok(
      node.scriptNote.zh && node.scriptNote.en && node.scriptNote.ja,
      'Script note must be trilingual: ' + node.id,
    )
  }
}
assert.ok(scriptNoteCount > 0)
assert.match(
  pageById.get(39).nodes.find((node) => node.id === 'p39_box_6_2').comment.selectTokens.map((t) => t.text).join(''),
  /恢复渚的伪女友候选/,
)
assert.match(
  pageById.get(21).nodes.find((node) => node.id === 'p21_box_7_0').comment.selectTokens.map((t) => t.text).join(''),
  /P27～P29（P30为64HIT）/,
)
assert.match(
  pageById.get(19).nodes.find((node) => node.id === 'p19_box_7_0').comment.selectTokens.map((t) => t.text).join(''),
  /该次相遇没有选择分支，分支出现在22日/,
)
assert.match(
  pageById.get(12).nodes.find((node) => node.id === 'p12_box_7_0').comment.selectTokens.map((t) => t.text).join(''),
  /帮助芳野是柊胜平 GOOD ENDING 的前提/,
)
const p18 = pageById.get(18).nodes.find((node) => node.id === 'p18_box_14_0').comment
assert.equal(bits(p18.events), '01010000')
assert.equal(bits(p18.optionGroups[0].events), '01010000')
assert.equal(bits(p18.optionGroups[1].events), '01010000')
const p33 = pageById.get(33)
const p33Edges = new Set(p33.edges.map((edge) => edge.id))
assert.ok(p33Edges.has('p33_box_25_0-p33_box_26_0'))
assert.ok(p33Edges.has('p33_box_25_1-p33_box_26_1'))
assert.match(p33.nodes.find((node) => node.id === 'p33_box_26_0').text, /A/)
assert.match(p33.nodes.find((node) => node.id === 'p33_box_26_1').text, /B/)
assert.equal(
  pageById.get(50).nodes.find((node) => node.id === 'p50_box_20_1').text,
  '已获得“风子使”且4月27日捏过鼻子',
)
assert.ok(
  Object.values(editorial.entries).some((value) => value.en !== value.en.trim() || value.ja !== value.ja.trim()),
  'Editorial spelling must preserve token-edge whitespace',
)
const p2Page = pageById.get(2).nodes.find((node) => node.id === 'p2_box_17_0').comment
assert.equal(bits(p2Page.events), '11111001')
assert.equal(bits(p2Page.optionGroups[0].events), '11111001')
assert.match(p2Page.eventNote, /64HIT连击/)
assert.match(p2Page.eventNote, /并非渚攻击/)
assert.match(p2Page.eventNote, /风子大师/)
assert.match(p2Page.optionGroups[0].eventNote, /64HIT连击/)
const public2 = read('generated/guide/sections/public/2.json')
const p2Section = public2.nodes.find((node) => node.id === 'p2_box_17_0').comment
assert.equal(bits(p2Section.events), '11111001')
assert.equal(bits(p2Section.optionGroups[0].events), '11111001')
assert.match(p2Section.eventNote, /并非渚攻击/)
assert.match(p2Section.optionGroups[0].eventNote, /风子大师/)

const compact43 = read('generated/steam/ui/pages/43.json')
assert.equal(compact43.referencedMenus[0].scriptMenuId, '1006:52')
assert.ok(compact43.nodes.p43_box_6_0.menuRefs.includes('1006:52'))
const compact25 = read('generated/steam/ui/pages/25.json')
assert.match(compact25.nodes.p25_box_10_0.scriptNote.zh, /05015470/)
assert.match(compact25.nodes.p25_box_10_0.scriptNote.en, /05015470/)
assert.match(compact25.nodes.p25_box_10_0.scriptNote.ja, /05015470/)
const compact49 = read('generated/steam/ui/pages/49.json')
assert.deepEqual(compact49.nodes.p49_box_21_0.asideNotes, [
  '“替换聊天对象”返回本菜单（未完成）',
])
const compact50 = read('generated/steam/ui/pages/50.json')
const compactKind = (serial) =>
  compact50.menus
    .find((menu) => menu.scriptMenuId === '1008:21')
    .choices.find((choice) => choice.serial === serial).outcome.kind
assert.equal(compactKind('17001020'), 'conditional-retry')
assert.equal(compactKind('17001030'), 'retry')
assert.equal(compactKind('17001050'), 'conditional-retry')

const section48 = read('generated/guide/sections/events/48.json')
for (const [id, text] of [
  ['p49_box_21_0', '“替换聊天对象”返回本菜单（未完成）'],
  ['p49_box_22_0', '“替换怀中雕刻”返回本菜单（未完成）'],
]) {
  const node = section48.nodes.find((item) => item.id === id)
  assert.deepEqual(node.asideNotes, [text], 'Section aside note ' + id)
}

assert.ok(editorial.counts.entries > 0)
assert.equal(editorial.counts.missing, 0)
assert.equal(editorial.counts.conflicts, 0)
for (const [source, value] of Object.entries(editorial.entries)) {
  assert.ok(source.trim())
  assert.ok(value.en && value.ja, 'Incomplete editorial entry: ' + source.slice(0, 40))
}

assert.equal(meta.coverage.pages.bound, bindings.coverage.pages.bound)
const maxPage = Math.max(...pageFiles.map((page) => page.page))
for (let page = 1; page <= maxPage; page++) {
  const file = path.join(root, 'generated', 'steam', 'ui', 'pages', page + '.json')
  assert.ok(fs.existsSync(file), 'Missing compact page ' + page)
  const compact = readJson(file)
  assert.equal(compact.page, page)
  assert.ok(compact.nodes && compact.menus)
}
const search = read('generated/steam/ui/search.json')
assert.ok(Object.keys(search).length > 0)

console.log(
  `Steam data verified: ${bindings.coverage.pages.bound}/${bindings.coverage.pages.total} pages, ${bindings.menus.length} menu occurrences ` +
    `(${bindings.coverage.menus.live} live script menus), ${bindings.coverage.choices.total} unique choices, ` +
    `${editorial.counts.entries} editorial entries, ${Object.keys(search).length} search rows.`,
)
