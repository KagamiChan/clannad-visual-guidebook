#!/usr/bin/env node
// Canonical V2 data validator.
//
//   node scripts/validate.mjs
//
// Exits non-zero with a complete list of failures. Does not touch data.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = process.cwd()
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'))
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const errors = []
const check = (condition, message) => {
  if (!condition) errors.push(message)
}

const CANONICAL = {
  public: ['public/1', 'public/2', 'public/3', 'public/5', 'public/7', 'public/10', 'public/12', 'public/13', 'public/15', 'public/18', 'public/21', 'public/23'],
  misae: ['misae/26'],
  tomoyo: ['tomoyo/27'],
  yukine: ['yukine/31'],
  fujibayashi: ['fujibayashi/34'],
  kappei: ['kappei/37'],
  sunohara: ['sunohara/38'],
  kotomi: ['kotomi/40'],
  fuuko: ['fuuko/43', 'fuuko/46'],
  nagisa: ['nagisa/51'],
  gunfight: ['gunfight/59'],
  events: ['events/24', 'events/25', 'events/30', 'events/32', 'events/33', 'events/39', 'events/47', 'events/48', 'events/56'],
  'after-story': ['after-story/62', 'after-story/68'],
}
const CANONICAL_IDS = Object.values(CANONICAL).flat()
const CANONICAL_SET = new Set(CANONICAL_IDS)

const RETIRED_SECTIONS = [
  'tomoyo/28', 'tomoyo/29', 'fujibayashi/35', 'fujibayashi/36', 'kotomi/41', 'kotomi/42',
  'fuuko/44', 'fuuko/45', 'nagisa/52', 'nagisa/53', 'nagisa/54', 'nagisa/55',
  'gunfight/60', 'gunfight/61', 'after-story/63', 'after-story/64', 'after-story/67',
]

const BLOCK_NODE_IDS = [
  'p10_box_9_0', 'p11_box_0_0', 'p12_box_14_0', 'p12_box_16_0', 'p13_box_18_0', 'p13_box_3_1',
  'p14_box_0_0', 'p14_box_10_0', 'p15_box_18_0', 'p15_box_3_1', 'p15_box_9_0', 'p16_box_0_0',
  'p17_box_0_0', 'p17_box_8_0', 'p21_box_20_0', 'p21_box_3_0', 'p21_box_9_0', 'p22_box_0_0',
  'p25_box_13_0', 'p25_box_14_0', 'p25_box_16_0', 'p25_box_8_0', 'p25_box_8_1', 'p25_box_8_2',
  'p56_box_4_0', 'p56_box_4_1', 'p56_box_4_2', 'p56_box_4_3', 'p56_box_5_0', 'p57_box_0_0',
  'p57_box_10_0', 'p58_box_0_0', 'p63_box_11_0', 'p63_box_7_0', 'p63_box_7_1', 'p63_box_9_0',
  'p6_box_14_0', 'p6_box_2_1', 'p6_box_4_0', 'p6_box_8_0', 'p7_box_19_0', 'p7_box_21_0',
  'p9_box_0_0', 'p9_box_12_0',
]
const BLOCK_ANCHOR_IDS = [
  'p10_retA', 'p11_A', 'p12_A', 'p12_retA', 'p13_retA', 'p13_retB', 'p14_A', 'p14_B',
  'p15_retA', 'p15_retB', 'p15_retC', 'p16_A', 'p17_B', 'p17_C', 'p21_A', 'p21_retA',
  'p21_retB', 'p22_B', 'p25_A', 'p25_B', 'p25_retA', 'p25_retB', 'p56_A', 'p56_retA',
  'p56_retB', 'p56_retC', 'p56_retD', 'p57_B', 'p57_C', 'p58_D', 'p63_A', 'p63_B',
  'p63_retA', 'p63_retB', 'p6_A', 'p6_B', 'p6_retA', 'p6_retB', 'p7_retA', 'p7_retB',
  'p9_A', 'p9_B',
]
const FUSED_DATE_IDS = [
  'p23_box_9_0', 'p27_box_13_0', 'p27_box_3_0', 'p27_box_7_0', 'p28_box_13_0', 'p28_box_17_0',
  'p28_box_7_0', 'p29_box_7_0', 'p31_box_4_0', 'p34_box_15_0', 'p34_box_19_0', 'p34_box_5_0',
  'p34_box_9_0', 'p35_box_18_0', 'p35_box_3_0', 'p35_box_7_0', 'p37_box_6_0', 'p38_box_2_0',
  'p40_box_17_0', 'p40_box_21_0', 'p40_box_3_0', 'p41_box_11_0', 'p41_box_15_0', 'p41_box_22_0',
  'p41_box_3_0', 'p41_box_7_0', 'p42_box_14_0', 'p42_box_8_0', 'p43_box_10_0', 'p43_box_18_0',
  'p44_box_11_0', 'p44_box_18_0', 'p44_box_6_0', 'p45_box_3_0', 'p45_box_8_0', 'p51_box_18_0',
  'p51_box_9_0', 'p52_box_15_0', 'p53_box_12_0', 'p53_box_19_0', 'p54_box_16_0', 'p54_box_3_0',
  'p54_box_9_0', 'p59_box_17_0', 'p60_box_13_0', 'p60_box_9_0', 'p61_box_11_0', 'p62_box_12_0',
  'p62_box_18_0', 'p62_box_2_0', 'p62_box_6_0', 'p63_box_16_0', 'p63_box_3_0', 'p63_box_8_0',
  'p66_box_9_0', 'p67_box_8_1',
]
const TERMINAL_ROUTE_EXITS = ['p14_box_14_1', 'p14_box_16_0', 'p22_box_4_0', 'p22_box_9_0', 'p22_box_14_0']
const EXPLICIT_DATE_EDGE = ['p54_box_12_0', 'p54_box_13_0']

const EXPECTED_DATES = {
  'public/1': ['4月14日', '4月15日'],
  'public/2': ['4月15日', '4月16日'],
  'public/3': ['4月16日', '4月17日'],
  'public/5': ['4月17日', '4月18日'],
  'public/7': ['4月18日', '4月19日'],
  'public/10': ['4月19日', '4月20日'],
  'public/12': ['4月20日', '4月21日'],
  'public/13': ['4月21日', '4月22日'],
  'public/15': ['4月22日', '4月23日'],
  'public/18': ['4月23日', '4月24日'],
  'public/21': ['4月24日', '4月25日'],
  'public/23': ['4月25日', '4月26日'],
  'misae/26': ['4月21日'],
  'tomoyo/27': ['4月25日', '4月26日', '5月2日', '5月3日', '5月4日', '5月5日', '5月6日', '5月11日'],
  'yukine/31': ['4月24日', '有纪宁'],
  'fujibayashi/34': ['4月25日', '4月26日', '4月28日', '5月1日', '5月3日', '5月4日', '5月5日', '5月7日'],
  'kappei/37': ['4月25日', '胜平'],
  'sunohara/38': ['4月24日', '芽衣'],
  'kotomi/40': ['4月20日', '4月21日', '4月23日', '4月25日', '4月29日', '4月30日', '5月3日', '5月4日', '5月5日', '5月8日', '琴美'],
  'fuuko/43': ['4月26日', '4月27日', '4月28日', '4月29日', '4月30日', '5月2日', '5月3日', '5月11日', '风子'],
  'fuuko/46': ['风子'],
  'nagisa/51': ['4月26日', '4月27日', '4月28日', '4月29日', '4月30日', '5月1日', '5月2日', '5月5日', '5月6日', '5月10日', '5月11日'],
  'gunfight/59': ['4月25日', '4月26日', '4月27日', '4月28日', '4月29日'],
  'events/24': [], 'events/25': [], 'events/30': [], 'events/32': [], 'events/33': [],
  'events/39': [], 'events/47': [], 'events/48': [], 'events/56': [],
  'after-story/62': ['渚·后日', '5月5日', '5月6日', '5月9日', '5月12日', '5月13日', '5月16日', '同栖篇', '诞生篇', '汐'],
  'after-story/68': [],
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------
let manifest
try {
  manifest = readJson('data/manifest.json')
} catch (error) {
  console.error('Cannot read data/manifest.json:', error.message)
  process.exit(1)
}
const assets = manifest.assets
const eventMarks = assets?.eventMarks ?? []

const sections = new Map()
const sectionDir = path.join(ROOT, 'data/sections')
if (!fs.existsSync(sectionDir)) {
  console.error('data/sections is missing')
  process.exit(1)
}
for (const relative of fs.readdirSync(sectionDir, { recursive: true })) {
  if (!relative.endsWith('.json')) continue
  const rel = relative.replace(/\\/g, '/')
  const section = readJson('data/sections/' + rel)
  const expectedId = rel.replace(/\.json$/, '')
  check(section.sectionId === expectedId, `section id/path mismatch: ${section.sectionId} vs ${rel}`)
  check(!sections.has(section.sectionId), 'duplicate section ' + section.sectionId)
  sections.set(section.sectionId, section)
}

// ---------------------------------------------------------------------------
// Route / section shape
// ---------------------------------------------------------------------------
check(manifest.schemaVersion === 2, 'manifest.schemaVersion must be 2')
check(Array.isArray(manifest.routes), 'manifest.routes missing')
check(manifest.routes?.length === 13, `expected 13 routes, got ${manifest.routes?.length}`)
check(sections.size === 34, `expected 34 section files, got ${sections.size}`)
for (const [route, ids] of Object.entries(CANONICAL)) {
  const entry = manifest.routes?.find((item) => item.id === route)
  check(!!entry, 'missing route ' + route)
  if (!entry) continue
  check(
    JSON.stringify(entry.sections?.map((s) => s.sectionId)) === JSON.stringify(ids),
    `route ${route} section list mismatch`,
  )
  check(entry.labelId && typeof entry.labelId === 'string', 'route labelId missing: ' + route)
  for (const sectionId of ids) check(sections.has(sectionId), 'missing canonical section ' + sectionId)
}
for (const id of sections.keys()) check(CANONICAL_SET.has(id), 'unexpected section file ' + id)

// ---------------------------------------------------------------------------
// Per-section structure
// ---------------------------------------------------------------------------
let totalNodes = 0
let totalEdges = 0
const nodeIndex = new Map() // nodeId -> { sectionId, node }
for (const [sectionId, section] of sections) {
  check(section.route === sectionId.split('/')[0], 'route/section mismatch ' + sectionId)
  check(section.titleId === `section.${sectionId}.title`, 'titleId mismatch ' + sectionId)
  check(typeof section.subtitle === 'string', 'subtitle missing ' + sectionId)
  check(Array.isArray(section.sourcePages) && section.sourcePages.length > 0, 'sourcePages ' + sectionId)
  check(Array.isArray(section.nodes), 'nodes missing ' + sectionId)
  check(Array.isArray(section.edges), 'edges missing ' + sectionId)
  check(Array.isArray(section.subgraphs), 'subgraphs missing ' + sectionId)

  const local = new Map()
  for (const node of section.nodes || []) {
    totalNodes++
    check(!local.has(node.id), `duplicate node ${node.id} in ${sectionId}`)
    check(!nodeIndex.has(node.id), `node ${node.id} appears in more than one section`)
    local.set(node.id, node)
    nodeIndex.set(node.id, { sectionId, node })
    check(typeof node.textId === 'string' && node.textId === `node.${node.id}.text`, `textId ${node.id}`)
    check(node.kind !== 'block', `block node still present: ${node.id}`)
    check(node.text === undefined, `raw text leaked in node ${node.id}`)
    check(node.asideNotes === undefined, `raw asideNotes leaked in node ${node.id}`)
    check(Array.isArray(node.anchors), `anchors missing on ${node.id}`)
    check(Array.isArray(node.jumps), `jumps missing on ${node.id}`)
    check(Array.isArray(node.asideNoteIds), `asideNoteIds missing on ${node.id}`)
    check(Array.isArray(node.routeBadges), `routeBadges missing on ${node.id}`)
    for (const [i, badge] of node.routeBadges.entries()) {
      check(typeof badge.labelId === 'string', `badge.labelId ${node.id}[${i}]`)
      check(typeof badge.key === 'string' && badge.key.length > 0, `badge.key ${node.id}[${i}]`)
      check(badge.label === undefined, `raw badge label leaked ${node.id}[${i}]`)
    }
    for (const [i, jump] of node.jumps.entries()) {
      check(jump.title === undefined, `jump title leaked ${node.id}[${i}]`)
      check(!!jump.target, `jump target missing ${node.id}[${i}]`)
    }
    if (node.comment) {
      check(node.comment.title === undefined, `raw comment title leaked ${node.id}`)
      check(typeof node.comment.titleId === 'string', `comment titleId ${node.id}`)
      check(typeof node.comment.summaryId === 'string', `comment summaryId ${node.id}`)
      check(typeof node.comment.cautionId === 'string', `comment cautionId ${node.id}`)
      check(typeof node.comment.eventNoteId === 'string', `comment eventNoteId ${node.id}`)
      check(
        Array.isArray(node.comment.events) && node.comment.events.length === eventMarks.length,
        `comment event flags ${node.id} must have ${eventMarks.length} entries`,
      )
      for (const token of node.comment.selectTokens) check(typeof token.textId === 'string', `comment token ${node.id}`)
      for (const group of node.comment.optionGroups) {
        check(typeof group.eventNoteId === 'string', `comment option note ${node.id}`)
        check(
          Array.isArray(group.events) && group.events.length === eventMarks.length,
          `comment option event flags ${node.id} must have ${eventMarks.length} entries`,
        )
        for (const choice of group.choices) check(typeof choice.textId === 'string', `comment option ${node.id}`)
      }
    }
  }

  // Edges and jumps.
  let edges = 0
  for (const edge of section.edges || []) {
    edges++
    check(local.has(edge.from), `dangling edge from ${edge.from} in ${sectionId}`)
    check(local.has(edge.to), `dangling edge to ${edge.to} in ${sectionId}`)
    check(typeof edge.source === 'string', `edge source missing ${edge.id}`)
  }
  totalEdges += edges
  for (const node of section.nodes || []) {
    for (const jump of node.jumps || []) {
      const targetSection = sections.get(jump.target.sectionId)
      if (jump.target.sectionId === 'manual') continue
      check(!!targetSection, `jump to unknown section ${jump.target.sectionId} from ${node.id}`)
      if (!targetSection) continue
      const target = targetSection.nodes.find((item) => item.id === jump.target.nodeId)
      check(!!target, `jump to unknown node ${jump.target.nodeId} in ${jump.target.sectionId}`)
      if (target) check(target.page === jump.target.page, `jump page mismatch ${node.id} -> ${jump.target.nodeId}`)
      check(
        jump.internal === (jump.target.sectionId === sectionId),
        `jump internal flag wrong ${node.id}`,
      )
    }
  }
  for (const jump of section.externalJumps || []) {
    check(local.has(jump.from), `externalJump from missing node ${jump.from} in ${sectionId}`)
    check(jump.internal === undefined, `externalJumps must not carry internal in ${sectionId}`)
    check(jump.title === undefined, `externalJump title leaked in ${sectionId}`)
    check(sections.has(jump.target?.sectionId), `externalJump target section missing in ${sectionId}`)
  }

  // No structural cycles.
  const children = new Map()
  for (const node of section.nodes || []) children.set(node.id, [])
  for (const edge of section.edges || []) children.get(edge.from)?.push(edge.to)
  const active = new Set()
  const done = new Set()
  const visit = (id) => {
    if (done.has(id)) return
    check(!active.has(id), `cycle at ${id} in ${sectionId}`)
    active.add(id)
    for (const child of children.get(id) || []) visit(child)
    active.delete(id)
    done.add(id)
  }
  for (const id of children.keys()) visit(id)

  // Inlined block groups: reachability.
  const boardByNode = new Map()
  for (const board of section.subgraphs || []) {
    check(typeof board.labelId === 'string', `subgraph labelId ${sectionId} ${board.boardId}`)
    check(Array.isArray(board.members) && board.members.length > 0, `subgraph members ${board.boardId}`)
    check(Array.isArray(board.entries) && board.entries.length > 0, `subgraph entries ${board.boardId}`)
    check(board.inlined === true, `subgraph not marked inlined: ${board.boardId}`)
    for (const member of board.members) {
      const node = local.get(member)
      check(!!node, `subgraph member missing ${member}`)
      if (node) check(node.boardId === board.boardId, `boardId mismatch ${member} vs ${board.boardId}`)
      boardByNode.set(member, board.boardId)
    }
    for (const entry of board.entries) {
      check(board.members.includes(entry), `subgraph entry not a member ${board.boardId}/${entry}`)
    }
    const members = new Set(board.members)
    const reachable = new Set()
    const stack = [...board.entries]
    while (stack.length) {
      const id = stack.pop()
      if (reachable.has(id)) continue
      if (!members.has(id)) {
        check(false, `subgraph reachability escaped ${board.boardId} at ${id}`)
        continue
      }
      reachable.add(id)
      for (const edge of section.edges || []) if (edge.from === id && members.has(edge.to)) stack.push(edge.to)
    }
    check(
      reachable.size === members.size,
      `subgraph ${board.boardId} has unreachable members: ${[...members].filter((id) => !reachable.has(id)).join(',')}`,
    )
  }
  for (const node of section.nodes || []) {
    if (node.boardId) check(boardByNode.has(node.id), `node ${node.id} has unknown boardId ${node.boardId}`)
  }
}

check(totalNodes === 1862, `expected 1862 nodes, got ${totalNodes}`)
check(totalEdges === 2199, `expected 2199 edges, got ${totalEdges}`)
check(manifest.counts?.sections === 34, 'manifest.counts.sections')
check(manifest.counts?.nodes === totalNodes, 'manifest.counts.nodes')
check(manifest.counts?.edges === totalEdges, 'manifest.counts.edges')
check(manifest.counts?.blocks === undefined || manifest.counts.blocks === 0, 'manifest.counts.blocks')

// Terminal route exits.
for (const id of TERMINAL_ROUTE_EXITS) {
  const entry = nodeIndex.get(id)
  check(!!entry, 'terminal route exit missing: ' + id)
  if (!entry) continue
  const section = sections.get(entry.sectionId)
  const out = section.edges.filter((edge) => edge.from === id).length
  check(out === 0, `terminal route exit ${id} has ${out} outgoing edges`)
  check(entry.node.kind !== 'block', `terminal route exit ${id} is a block`)
}

// ---------------------------------------------------------------------------
// Date transitions
// ---------------------------------------------------------------------------
const zhValues = {}
try {
  for (const id of CANONICAL_IDS)
    zhValues[id] = readJson('data/locales/zh/sections/' + id + '.json').values
} catch (error) {
  errors.push('cannot read zh section locale chunks: ' + error.message)
}
for (const [sectionId, section] of sections) {
  const dates = section.nodes.filter((node) => node.kind === 'date')
  const milestones = manifest.dateMilestones?.[sectionId]
  check(Array.isArray(milestones), 'dateMilestones missing for ' + sectionId)
  if (!Array.isArray(milestones)) continue
  check(
    JSON.stringify([...dates.map((n) => n.id)].sort()) === JSON.stringify([...milestones].sort()),
    `dateMilestones set mismatch for ${sectionId}`,
  )
  const texts = milestones.map((id) => zhValues[sectionId]?.[nodeIndex.get(id)?.node.textId])
  check(
    JSON.stringify(texts) === JSON.stringify(EXPECTED_DATES[sectionId]),
    `date sequence for ${sectionId}: expected ${JSON.stringify(EXPECTED_DATES[sectionId])}, got ${JSON.stringify(texts)}`,
  )
  const inDegree = new Map()
  const outDegree = new Map()
  for (const edge of section.edges) {
    outDegree.set(edge.from, (outDegree.get(edge.from) || 0) + 1)
    inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1)
  }
  for (const [index, id] of milestones.entries()) {
    check(!!nodeIndex.get(id), `date milestone node missing ${id}`)
    check((inDegree.get(id) || 0) === (index === 0 ? 0 : inDegree.get(id) || 0), `entry date has incoming edges ${id}`)
    if (index > 0) check((inDegree.get(id) || 0) > 0, `date milestone has no incoming path ${id}`)
  }
  // Consecutive milestones must be connected by a forward path.
  const children = new Map()
  for (const node of section.nodes) children.set(node.id, [])
  for (const edge of section.edges) children.get(edge.from)?.push(edge.to)
  for (let i = 0; i < milestones.length - 1; i++) {
    const from = milestones[i]
    const to = milestones[i + 1]
    const seen = new Set([from])
    const queue = [from]
    while (queue.length) {
      const id = queue.shift()
      for (const child of children.get(id) || []) {
        if (seen.has(child)) continue
        seen.add(child)
        queue.push(child)
      }
    }
    check(seen.has(to), `no structural path from date ${from} to ${to} in ${sectionId}`)
  }
}
const nagisa = sections.get('nagisa/51')
check(
  !!nagisa?.edges.find((edge) => edge.from === EXPLICIT_DATE_EDGE[0] && edge.to === EXPLICIT_DATE_EDGE[1]),
  'explicit nagisa date edge (5月6日 → 5月10日) missing',
)

// ---------------------------------------------------------------------------
// Legacy redirects / indexes
// ---------------------------------------------------------------------------
const redirects = manifest.legacyRedirects || {}
check(!!redirects.sections && !!redirects.nodes && !!redirects.anchors, 'legacyRedirects triple missing')
const redirectSections = Object.keys(redirects.sections || {}).sort()
check(
  JSON.stringify(redirectSections) === JSON.stringify([...RETIRED_SECTIONS].sort()),
  `legacyRedirects.sections coverage: ${redirectSections.length}`,
)
for (const [from, target] of Object.entries(redirects.sections || {})) {
  const page = Number(from.split('/')[1])
  check(target?.sectionId === manifest.pageIndex[page], `retired section ${from} -> wrong section`)
  check(target?.nodeId === manifest.pageEntry[page], `retired section ${from} -> wrong page entry`)
}

const redirectNodes = Object.keys(redirects.nodes || {})
check(
  JSON.stringify(redirectNodes.sort()) === JSON.stringify([...BLOCK_NODE_IDS, ...FUSED_DATE_IDS].sort()),
  `legacyRedirects.nodes coverage: ${redirectNodes.length} (expected 100)`,
)
for (const [from, target] of Object.entries(redirects.nodes || {})) {
  check(CANONICAL_SET.has(target.sectionId), `node redirect ${from} -> unknown section ${target.sectionId}`)
  const section = sections.get(target.sectionId)
  check(!!section?.nodes.find((node) => node.id === target.nodeId), `node redirect ${from} -> missing node`)
}

const redirectAnchors = Object.keys(redirects.anchors || {})
check(
  JSON.stringify(redirectAnchors.sort()) === JSON.stringify([...BLOCK_ANCHOR_IDS].sort()),
  `legacyRedirects.anchors coverage: ${redirectAnchors.length} (expected 42)`,
)
for (const [from, target] of Object.entries(redirects.anchors || {})) {
  check(CANONICAL_SET.has(target.sectionId), `anchor redirect ${from} -> unknown section`)
  const section = sections.get(target.sectionId)
  check(!!section?.nodes.find((node) => node.id === target.nodeId), `anchor redirect ${from} -> missing node`)
}

// Retired progress values for the eight event flags map to current mark keys.
const progressRedirects = redirects.progress || {}
check(Object.keys(progressRedirects).length > 0, 'legacyRedirects.progress missing')
for (const [from, to] of Object.entries(progressRedirects)) {
  check(typeof from === 'string' && from.length > 0, 'legacy progress key empty')
  check(eventMarks.includes(to), `legacy progress ${from} -> unknown event mark ${to}`)
}
for (const mark of eventMarks) check(Object.values(progressRedirects).includes(mark), `event mark ${mark} has no legacy progress alias`)

check(Object.keys(manifest.pageIndex || {}).length === 68, 'pageIndex must cover pages 1..68')
for (const page of Array.from({ length: 68 }, (_, i) => i + 1))
  check(CANONICAL_SET.has(manifest.pageIndex?.[page]), `pageIndex ${page} -> unknown section`)
for (const [page, nodeId] of Object.entries(manifest.pageEntry || {})) {
  if (!nodeId || Number(page) < 2) continue
  const target = nodeIndex.get(nodeId)
  check(!!target, `pageEntry ${page} -> missing node ${nodeId}`)
  if (target) check(manifest.pageIndex[page] === target.sectionId, `pageEntry ${page} section mismatch`)
}
check(Object.keys(manifest.anchorIndex || {}).length === 86, 'anchorIndex must keep 86 anchors')
for (const [anchor, target] of Object.entries(manifest.anchorIndex || {})) {
  if (target.sectionId === 'manual') continue
  const section = sections.get(target.sectionId)
  check(!!section, `anchorIndex ${anchor} -> unknown section`)
  check(!!section?.nodes.find((node) => node.id === target.nodeId), `anchorIndex ${anchor} -> missing node`)
}
for (const [day, entry] of Object.entries(manifest.legacyDays || {})) {
  check(typeof entry.labelId === 'string', `legacyDays ${day} labelId`)
  check(Array.isArray(entry.candidates) && entry.candidates.length > 0, `legacyDays ${day} candidates`)
  for (const id of entry.candidates) check(CANONICAL_SET.has(id), `legacyDays ${day} -> unknown ${id}`)
}

// ---------------------------------------------------------------------------
// Assets / credits
// ---------------------------------------------------------------------------
check(!!assets && typeof assets.root === 'string', 'manifest.assets.root missing')
if (assets) {
  const assetRoot = path.join(ROOT, assets.root)
  check(fs.existsSync(assetRoot), `asset root missing: ${assets.root}`)
  check(
    Array.isArray(assets.files) && assets.files.length > 0,
    'manifest.assets.files must list the runtime artwork',
  )
  for (const asset of assets.files ?? []) {
    const file = path.join(assetRoot, asset.path)
    check(fs.existsSync(file), `missing asset ${asset.path}`)
    if (!fs.existsSync(file)) continue
    check(sha256(file) === asset.sha256, `asset hash changed ${asset.path}`)
  }
  check(eventMarks.length === 8, `expected 8 event marks, got ${eventMarks.length}`)
  check(new Set(eventMarks).size === eventMarks.length, 'event marks must be unique')
  for (const mark of eventMarks) {
    for (const state of ['A', 'B']) {
      const file = path.join(assetRoot, 'Comment', `Comment_Mark_${mark}[${state}].png`)
      check(fs.existsSync(file), `missing event icon ${mark}[${state}]`)
    }
  }
  const routeIcons = assets.routeIcons ?? {}
  for (const route of manifest.routes) {
    const icon = routeIcons[route.id]
    check(typeof icon === 'string' && icon.length > 0, `route icon missing for ${route.id}`)
    if (icon) check(fs.existsSync(path.join(assetRoot, icon)), `route icon file missing for ${route.id}: ${icon}`)
  }
  const creditKeys = new Set()
  for (const logo of assets.creditLogos ?? []) {
    check(typeof logo.key === 'string' && logo.key.length > 0, 'credit logo key missing')
    check(!creditKeys.has(logo.key), `duplicate credit logo key ${logo.key}`)
    creditKeys.add(logo.key)
    check(fs.existsSync(path.join(assetRoot, logo.file)), `credit logo file missing: ${logo.file}`)
    try {
      new RegExp(logo.match, 'i')
    } catch (error) {
      check(false, `credit logo pattern invalid for ${logo.key}: ${error.message}`)
    }
  }
  check(creditKeys.has('kami') && creditKeys.has('keyfc') && creditKeys.has('clannad'), 'credit logo keys')
}

// ---------------------------------------------------------------------------
// Steam choices (frontend menu data)
// ---------------------------------------------------------------------------
let menuCount = 0
let choiceOccurrences = 0
const serials = new Set()
const choiceNodeIds = new Set()
const menuPages = []
for (const file of fs.readdirSync(path.join(ROOT, 'data/menus/pages')).filter((name) => name.endsWith('.json')))
  menuPages.push(readJson('data/menus/pages/' + file))
for (const page of menuPages) {
  for (const menu of page.menus) {
    menuCount++
    check(Array.isArray(menu.choices) && menu.choices.length > 0, `menu ${menu.id} has no choices`)
    const menuIndexes = menu.choices.map((choice) => choice.index)
    check(new Set(menuIndexes).size === menuIndexes.length, `duplicate choice index in ${menu.id}`)
    check(
      menuIndexes.every((index, position) => position === 0 || index >= menuIndexes[position - 1]),
      `choice indexes not ordered in ${menu.id}`,
    )
    for (const variant of menu.variants ?? []) {
      const variantIndexes = variant.choices.map((choice) => choice.index)
      check(new Set(variantIndexes).size === variantIndexes.length, `duplicate variant choice index in ${variant.id}`)
      check(
        variantIndexes.every((index, position) => position === 0 || index >= variantIndexes[position - 1]),
        `variant choice indexes not ordered in ${variant.id}`,
      )
    }
    const section = sections.get(nodeIndex.get(menu.parentId)?.sectionId)
    if (section) {
      const children = new Set(section.edges.filter(edge => edge.from === menu.parentId).map(edge => edge.to))
      const expected = menu.choices.filter(choice => children.has(choice.nodeId))
        .sort((a, b) => a.index - b.index).map(choice => choice.nodeId)
      if (expected.length > 1) {
        const actual = section.nodes.filter(node => expected.includes(node.id)).map(node => node.id)
        check(JSON.stringify(expected) === JSON.stringify(actual), `game choice order mismatch in ${menu.id}`)
      }
    }
    for (const choice of menu.choices) {
      choiceOccurrences++
      if (choice.serial) serials.add(choice.serial)
      if (choice.nodeId) {
        choiceNodeIds.add(choice.nodeId)
        check(!!nodeIndex.get(choice.nodeId), `Steam choice node missing from topology: ${choice.nodeId}`)
      }
    }
  }
}
check(menuCount === 393, `expected 393 guide menus, got ${menuCount}`)
check(choiceOccurrences === 846, `expected 846 choice occurrences, got ${choiceOccurrences}`)
check(serials.size === 606, `expected 606 unique Steam choice serials, got ${serials.size}`)
check(choiceNodeIds.size === 829, `expected 829 Steam choice nodes, got ${choiceNodeIds.size}`)
check(manifest.build?.buildId === '6751983', 'manifest.build.buildId must be 6751983')
check(manifest.build?.coverage?.choices?.total === 606, 'manifest build coverage choices')
check(manifest.steam?.choices === 606, 'manifest.steam.choices')

// ---------------------------------------------------------------------------
// Locale key parity
// ---------------------------------------------------------------------------
const LANGS = ['zh', 'en', 'ja']
const localePresent = LANGS.every((lang) => fs.existsSync(path.join(ROOT, 'data/locales', lang)))
check(localePresent, 'Missing locale directory under data/locales/{zh,en,ja}')
if (localePresent) {
  const keysByChunk = new Map()
  function chunkValues(lang, name) {
    const values = readJson('data/locales/' + lang + '/' + name + '.json').values
    const keys = new Set()
    for (const key of Object.keys(values)) {
      const plural = name === 'core' && /^(ui\..+)_(one|other)$/.exec(key)
      if (plural) {
        for (const form of new Intl.PluralRules(lang).resolvedOptions().pluralCategories)
          check(typeof values[plural[1] + '_' + form] === 'string', `missing ${lang} plural form for ${plural[1]}`)
        keys.add(plural[1] + ':plural')
      } else keys.add(key)
    }
    const signature = JSON.stringify([...keys].sort())
    if (!keysByChunk.has(name)) keysByChunk.set(name, signature)
    else check(signature === keysByChunk.get(name), `locale key mismatch in ${lang}/${name}`)
    return values
  }
  const referenced = new Set()
  for (const section of sections.values()) {
    referenced.add(section.titleId)
    for (const node of section.nodes) {
      referenced.add(node.textId)
      for (const id of node.asideNoteIds) referenced.add(id)
      for (const badge of node.routeBadges) referenced.add(badge.labelId)
      if (node.comment) {
        referenced.add(node.comment.titleId)
        referenced.add(node.comment.summaryId)
        referenced.add(node.comment.cautionId)
        referenced.add(node.comment.eventNoteId)
        for (const token of node.comment.selectTokens) referenced.add(token.textId)
        for (const group of node.comment.optionGroups) {
          referenced.add(group.eventNoteId)
          for (const choice of group.choices) referenced.add(choice.textId)
        }
      }
    }
    for (const board of section.subgraphs) referenced.add(board.labelId)
  }
  for (const route of manifest.routes) {
    referenced.add(route.labelId)
    for (const section of route.sections) referenced.add(section.titleId)
  }
  for (const entry of Object.values(manifest.legacyDays)) referenced.add(entry.labelId)

  const localeKeys = {}
  const values = {}
  for (const lang of LANGS) {
    const map = { ...chunkValues(lang, 'core') }
    for (const id of CANONICAL_IDS) {
      const file = 'data/locales/' + lang + '/sections/' + id + '.json'
      check(fs.existsSync(path.join(ROOT, file)), `missing locale chunk ${lang} ${id}`)
      if (fs.existsSync(path.join(ROOT, file))) Object.assign(map, chunkValues(lang, 'sections/' + id))
    }
    localeKeys[lang] = new Set(Object.keys(map))
    values[lang] = map
  }
  for (const key of referenced) {
    for (const lang of LANGS) {
      check(localeKeys[lang].has(key), `locale ${lang} missing key ${key}`)
      if (values[lang][key] !== undefined) check(typeof values[lang][key] === 'string', `locale ${lang} non-string ${key}`)
    }
    if (key.endsWith('.text'))
      for (const lang of LANGS) check((values[lang][key] || '').length > 0, `locale ${lang} empty node text ${key}`)
  }

  // Route-highlight badge identities. Neutral sections carry the semantic key;
  // every occurrence of a key must have the same localized label in each
  // language, and a label must not collapse two different keys.
  const labelsByKey = new Map()
  const keysByLabel = { zh: new Map(), en: new Map(), ja: new Map() }
  let badgeOccurrences = 0
  for (const section of sections.values()) {
    for (const node of section.nodes) {
      for (const badge of node.routeBadges) {
        badgeOccurrences++
        const entry = labelsByKey.get(badge.key) ?? { zh: new Set(), en: new Set(), ja: new Set() }
        labelsByKey.set(badge.key, entry)
        for (const lang of LANGS) {
          const label = values[lang][badge.labelId]
          check(!!label, `badge label missing ${lang}/${badge.labelId}`)
          if (!label) continue
          entry[lang].add(label)
          const known = keysByLabel[lang].get(label)
          check(
            known === undefined || known === badge.key,
            `badge label ${lang}/${JSON.stringify(label)} maps to ${known} and ${badge.key}`,
          )
          keysByLabel[lang].set(label, badge.key)
        }
      }
    }
  }
  check(badgeOccurrences > 0, 'no route badges found for the highlight filter')
  for (const [key, entry] of labelsByKey) {
    for (const lang of LANGS) {
      check(entry[lang].size === 1, `badge key ${key} has multiple ${lang} labels: ${[...entry[lang]].join(', ')}`)
    }
  }

  // Manual page.
  const manual = readJson('data/manual.json')
  const manualKeys = new Set()
  if (manual.header) manualKeys.add(manual.header.dateId)
  for (const entry of manual.contents) manualKeys.add(entry.labelId)
  for (const entry of manual.legendText) manualKeys.add(entry.textId)
  for (const entry of manual.legendComments) {
    manualKeys.add(entry.textId)
    manualKeys.add(entry.comment.titleId)
    manualKeys.add(entry.comment.summaryId)
    manualKeys.add(entry.comment.cautionId)
    manualKeys.add(entry.comment.eventNoteId)
    for (const token of entry.comment.selectTokens) manualKeys.add(token.textId)
    for (const group of entry.comment.optionGroups) {
      manualKeys.add(group.eventNoteId)
      for (const choice of group.choices) manualKeys.add(choice.textId)
    }
  }
  if (manual.credits) manualKeys.add(manual.credits.textId)
  for (const lang of LANGS) {
    const manualValues = chunkValues(lang, 'manual')
    for (const key of manualKeys) check(manualValues[key] !== undefined, `manual locale ${lang} missing ${key}`)
  }

  // Menu chunk parity: every referenced menu id must exist in all languages.
  const menuKeys = new Set()
  for (const page of menuPages) {
    for (const menu of [...page.menus, ...(page.referencedMenus || [])]) {
      if (menu.noteId) menuKeys.add(menu.noteId)
      if (menu.variantNoteId) menuKeys.add(menu.variantNoteId)
      for (const variant of menu.variants || []) {
        menuKeys.add(variant.partnerId)
        for (const choice of variant.choices) menuKeys.add(choice.textId)
      }
      for (const choice of menu.choices) {
        menuKeys.add(choice.textId)
        if (choice.outcome) menuKeys.add(choice.outcome.textId)
      }
    }
    for (const node of Object.values(page.nodes)) if (node.scriptNoteId) menuKeys.add(node.scriptNoteId)
  }
  for (const lang of LANGS) {
    const map = {}
    for (const page of menuPages) {
      const file = 'data/locales/' + lang + '/menus/pages/' + page.page + '.json'
      check(fs.existsSync(path.join(ROOT, file)), `missing menu locale ${lang} page ${page.page}`)
      if (fs.existsSync(path.join(ROOT, file))) Object.assign(map, chunkValues(lang, 'menus/pages/' + page.page))
    }
    for (const key of menuKeys) {
      check(map[key] !== undefined, `menu locale ${lang} missing ${key}`)
      if (key.endsWith('.text') || key.endsWith('.outcome'))
        check((map[key] || '').length > 0, `menu locale ${lang} empty ${key}`)
    }
  }
}

// ---------------------------------------------------------------------------
// UI message catalogs (Paraglide / inlang)
// ---------------------------------------------------------------------------
const MESSAGE_LOCALES = { zh: 'zh-CN', en: 'en', ja: 'ja' }
const MESSAGE_FORMAT_SCHEMA = 'https://inlang.com/schema/inlang-message-format'
const messageCatalogs = new Map()
for (const lang of LANGS) {
  const relative = 'web/messages/' + MESSAGE_LOCALES[lang] + '.json'
  check(fs.existsSync(path.join(ROOT, relative)), `missing UI message catalog ${relative}`)
  if (!fs.existsSync(path.join(ROOT, relative))) continue
  const catalog = readJson(relative)
  check(catalog.$schema === MESSAGE_FORMAT_SCHEMA, `message catalog schema ${relative}`)
  messageCatalogs.set(lang, catalog)
}

function messageTexts(value) {
  if (typeof value === 'string') return [value]
  if (!Array.isArray(value)) return []
  return value.flatMap((variant) => Object.values(variant?.match || {}))
}
function messagePlaceholders(value) {
  const found = new Set()
  for (const text of messageTexts(value))
    for (const match of String(text).matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g))
      found.add(match[1])
  return [...found].sort()
}
function messagePluralCategories(value) {
  if (!Array.isArray(value)) return null
  for (const variant of value) {
    if (!(variant?.declarations || []).some((line) => /:\s*plural\b/.test(line))) continue
    const categories = new Set()
    for (const key of Object.keys(variant.match || {})) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*=(.+)$/.exec(key)
      if (match) categories.add(match[1])
    }
    return categories
  }
  return null
}

if (messageCatalogs.size === LANGS.length) {
  let referenceSignature
  let referenceLang
  for (const [lang, catalog] of messageCatalogs) {
    const keys = Object.keys(catalog).filter((key) => key !== '$schema')
    const signature = JSON.stringify([...keys].sort())
    if (referenceSignature === undefined) {
      referenceSignature = signature
      referenceLang = lang
    } else {
      check(
        signature === referenceSignature,
        `UI message key mismatch between ${referenceLang} and ${lang}`,
      )
    }
    for (const key of keys) {
      const texts = messageTexts(catalog[key])
      check(texts.length > 0, `empty UI message ${lang}/${key}`)
      check(
        texts.every((text) => typeof text === 'string' && text.length > 0),
        `empty UI message text ${lang}/${key}`,
      )
      const plural = messagePluralCategories(catalog[key])
      if (plural) {
        const required = new Intl.PluralRules(MESSAGE_LOCALES[lang]).resolvedOptions()
          .pluralCategories
        for (const category of required)
          check(
            plural.has(category) || plural.has('*'),
            `UI message ${lang}/${key} missing plural category ${category}`,
          )
      }
    }
  }
  const first = messageCatalogs.get(LANGS[0])
  for (const key of Object.keys(first).filter((key) => key !== '$schema')) {
    const expected = messagePlaceholders(first[key])
    for (const lang of LANGS.slice(1)) {
      const actual = messagePlaceholders(messageCatalogs.get(lang)[key])
      check(
        JSON.stringify(actual) === JSON.stringify(expected),
        `UI message placeholders differ for ${lang}/${key}: ${expected} vs ${actual}`,
      )
    }
  }

  // UI chrome must have exactly one home: the message catalogs. The domain
  // core carries route/section/event/legacy identities only.
  for (const lang of LANGS) {
    const core = readJson('data/locales/' + lang + '/core.json')
    for (const key of Object.keys(core.values)) {
      check(
        !key.startsWith('ui.'),
        `UI chrome key ${key} still in data/locales/${lang}/core.json; move it to web/messages`,
      )
    }
  }

  // Every compiled message referenced by the app must exist in the catalogs.
  for (const relative of ['web/src/i18n.ts', 'web/src/main.tsx', 'web/src/chart.tsx']) {
    if (!fs.existsSync(path.join(ROOT, relative))) continue
    const source = fs.readFileSync(path.join(ROOT, relative), 'utf8')
    for (const match of source.matchAll(/\bm\.([a-z0-9_]+)\s*\(/g))
      check(!!first[match[1]], `missing UI message ${match[1]} referenced by ${relative}`)
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
if (errors.length) {
  console.error(`\n${errors.length} validation failure(s):`)
  for (const error of errors) console.error('  - ' + error)
  process.exit(1)
}
console.log(
  `OK: 13 routes, 34 sections, ${totalNodes} nodes, ${totalEdges} edges, 0 block nodes, ` +
    `${Object.keys(manifest.legacyRedirects.sections).length} section + ` +
    `${Object.keys(manifest.legacyRedirects.nodes).length} node + ` +
    `${Object.keys(manifest.legacyRedirects.anchors).length} anchor redirects, ` +
    `${serials.size} Steam choices.`,
)
