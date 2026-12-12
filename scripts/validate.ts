#!/usr/bin/env node
// Canonical V2 data validator.
//
//   node scripts/validate.ts
//
// Exits non-zero with a complete list of failures. Does not touch data.
import { boundMenus, type MenuTable } from '../web/src/menu-table.ts'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Manifest, NeutralComment, NeutralNode, NeutralSection } from '../web/src/types.ts'
import { checkManualRequiredFields, checkRouteRequiredFields } from './validate-fields.ts'

interface ValidateJump {
  target?: { sectionId: string; nodeId: string }
  title?: unknown
  internal?: boolean
}

interface ManualEntry {
  id: string
  labelId?: string
  textId?: string
  dateId?: string
  jumps?: ValidateJump[]
  comment?: NeutralComment
}

interface ManualDoc {
  header?: { dateId: string }
  contents: ManualEntry[]
  legendText: ManualEntry[]
  legendComments: ManualEntry[]
  credits?: { id?: string; textId?: string }
}

interface MenuChoice {
  nodeId?: string | null
  serial?: string | null
  index: number
  extra?: boolean
  textId?: string
  outcome?: { textId: string } | null
}

type ValidateManifest = Manifest & {
  steam?: { choices: number; menus: number; choiceOccurrences: number; choiceNodeIds: number }
}

const ROOT = process.cwd()
const readJson = <T = unknown>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')) as T
const sha256 = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const errors: string[] = []
const check = (condition: unknown, message: string): void => {
  if (!condition) errors.push(message)
}

const CANONICAL = {
  public: ['public/apr-14', 'public/apr-15', 'public/apr-16', 'public/apr-17', 'public/apr-18', 'public/apr-19', 'public/apr-20', 'public/apr-21', 'public/apr-22', 'public/apr-23', 'public/apr-24', 'public/apr-25', 'public/apr-26'],
  misae: ['misae'],
  tomoyo: ['tomoyo'],
  yukine: ['yukine'],
  fujibayashi: ['fujibayashi'],
  kappei: ['kappei'],
  sunohara: ['sunohara'],
  kotomi: ['kotomi'],
  fuuko: ['fuuko'],
  nagisa: ['nagisa'],
  gunfight: ['gunfight'],
  'after-story': ['after-story'],
}
const CANONICAL_IDS = Object.values(CANONICAL).flat()
const CANONICAL_SET = new Set(CANONICAL_IDS)

const TERMINAL_ROUTE_EXITS = ['apr21_0600', 'apr21_0650', 'apr24_0410', 'apr24_0480', 'apr24_0550']
const EXPLICIT_DATE_EDGE = ['nagisa_1850', 'nagisa_1860']

const EXPECTED_DATES: Record<string, string[]> = {
  'public/apr-14': ['4月14日', '4月15日'],
  'public/apr-15': ['4月15日', '4月16日'],
  'public/apr-16': ['4月16日', '4月17日'],
  'public/apr-17': ['4月17日', '4月18日'],
  'public/apr-18': ['4月18日', '4月19日'],
  'public/apr-19': ['4月19日', '4月20日'],
  'public/apr-20': ['4月20日', '4月21日'],
  'public/apr-21': ['4月21日', '4月22日'],
  'public/apr-22': ['4月22日', '4月23日'],
  'public/apr-23': ['4月23日', '4月24日'],
  'public/apr-24': ['4月24日', '4月25日'],
  'public/apr-25': ['4月25日', '4月26日'],
  'public/apr-26': ['4月26日'],
  'misae': ['4月21日'],
  'tomoyo': ['4月25日', '4月26日', '5月2日', '5月3日', '5月4日', '5月5日', '5月6日', '5月11日'],
  'yukine': ['4月24日', '有纪宁'],
  'fujibayashi': ['4月25日', '4月26日', '4月28日', '5月1日', '5月3日', '5月4日', '5月5日', '5月7日'],
  'kappei': ['4月25日', '胜平'],
  'sunohara': ['4月24日', '芽衣'],
  'kotomi': ['4月20日', '4月21日', '4月23日', '4月25日', '4月29日', '4月30日', '5月3日', '5月4日', '5月5日', '5月8日', '琴美'],
  'fuuko': ['4月26日', '4月27日', '4月28日', '4月29日', '4月30日', '5月2日', '5月3日', '5月11日', '风子', '风子 · 回顾此前的选择'],
  'nagisa': ['4月26日', '4月27日', '4月28日', '4月29日', '4月30日', '5月1日', '5月2日', '5月5日', '5月6日', '5月10日', '5月11日'],
  'gunfight': ['4月25日', '4月26日', '4月27日', '4月28日', '4月29日'],
  'after-story': ['渚·后日', '5月5日', '5月6日', '5月9日', '5月12日', '5月13日', '5月16日', '同栖篇', '诞生篇', '汐'],
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------
let manifest: ValidateManifest
try {
  manifest = readJson<ValidateManifest>('data/manifest.json')
} catch (error) {
  console.error(
    'Cannot read data/manifest.json:',
    error instanceof Error ? error.message : String(error),
  )
  process.exit(1)
}
const assets = manifest.assets
const eventMarks: string[] = assets?.eventMarks ?? []

const sections = new Map<string, NeutralSection>()
const sectionDir = path.join(ROOT, 'data/sections')
if (!fs.existsSync(sectionDir)) {
  console.error('data/sections is missing')
  process.exit(1)
}
for (const relative of fs.readdirSync(sectionDir, { recursive: true })) {
  const name = String(relative)
  if (!name.endsWith('.json')) continue
  const rel = name.replace(/\\/g, '/')
  const section = readJson<NeutralSection>('data/sections/' + rel)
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
check(manifest.routes?.length === 12, `expected 12 routes, got ${manifest.routes?.length}`)
check(sections.size === 24, `expected 24 section files, got ${sections.size}`)
for (const [route, ids] of Object.entries(CANONICAL)) {
  const entry = manifest.routes?.find((item) => item.id === route)
  check(!!entry, 'missing route ' + route)
  if (!entry) continue
  check(
    JSON.stringify(entry.sections?.map((s) => s.sectionId)) === JSON.stringify(ids),
    `route ${route} section list mismatch`,
  )
  check(entry.labelId && typeof entry.labelId === 'string', 'route labelId missing: ' + route)
  for (const section of entry.sections as unknown as Array<{ titleId?: unknown }>)
    check(
      section.titleId === undefined,
      `route ${route} section keeps titleId; section titles live only in core.json`,
    )
  for (const sectionId of ids) check(sections.has(sectionId), 'missing canonical section ' + sectionId)
}
checkRouteRequiredFields(manifest.routes, check)
for (const id of sections.keys()) check(CANONICAL_SET.has(id), 'unexpected section file ' + id)

// ---------------------------------------------------------------------------
// Per-section structure
// ---------------------------------------------------------------------------
const manual = readJson<ManualDoc>('data/manual.json')
checkManualRequiredFields(manual, check)
const manualContents: ManualEntry[] = Array.isArray(manual.contents) ? manual.contents : []
const manualLegendText: ManualEntry[] = Array.isArray(manual.legendText)
  ? manual.legendText
  : []
const manualLegendComments: ManualEntry[] = Array.isArray(manual.legendComments)
  ? manual.legendComments
  : []
const manualEntryIds = new Set(
  [
    'manual',
    ...manualContents.map((entry) => entry.id),
    ...manualLegendText.map((entry) => entry.id),
    ...manualLegendComments.map((entry) => entry.id),
    manual.credits?.id,
  ].filter(Boolean),
)
let totalNodes = 0
let totalEdges = 0
let totalCommentRefs = 0
let totalNodeRefs = 0
let totalRouteRefs = 0
const routeIds = new Set(manifest.routes.map((route) => route.id))
const nodeIndex = new Map<string, { sectionId: string; node: NeutralNode }>() // nodeId -> { sectionId, node }
for (const [sectionId, section] of sections) {
  check(section.route === sectionId.split('/')[0], 'route/section mismatch ' + sectionId)
  check(
    (section as NeutralSection & { titleId?: unknown }).titleId === undefined,
    `section ${sectionId} still carries titleId; keep section.<id>.title only in core.json`,
  )
  check(typeof section.subtitle === 'string', 'subtitle missing ' + sectionId)
  check(Array.isArray(section.nodes), 'nodes missing ' + sectionId)
  check(Array.isArray(section.edges), 'edges missing ' + sectionId)
  check(Array.isArray(section.subgraphs), 'subgraphs missing ' + sectionId)

  const local = new Map<string, NeutralNode>()
  for (const node of section.nodes || []) {
    totalNodes++
    check(node.visibility === undefined || node.visibility === 'visible' || node.visibility === 'hidden',
      `invalid visibility on ${node.id}`)
    const prefix = sectionId.replace('public/apr-', 'apr').replaceAll('-', '_')
    check(new RegExp(`^${prefix}_[0-9]{4}$`).test(node.id), `invalid node id ${node.id}`)
    check(!local.has(node.id), `duplicate node ${node.id} in ${sectionId}`)
    check(!nodeIndex.has(node.id), `node ${node.id} appears in more than one section`)
    local.set(node.id, node)
    nodeIndex.set(node.id, { sectionId, node })
    check(typeof node.textId === 'string' && node.textId === `node.${node.id}.text`, `textId ${node.id}`)
    check(node.kind !== 'block', `block node still present: ${node.id}`)
    if (node.kind === 'quit')
      check(!section.edges.some(edge => edge.from === node.id), `ending has outgoing edges: ${node.id}`)
    const rawNode = node as NeutralNode & { text?: unknown; asideNotes?: unknown; label?: unknown }
    check(rawNode.text === undefined, `raw text leaked in node ${node.id}`)
    check(rawNode.asideNotes === undefined, `raw asideNotes leaked in node ${node.id}`)
    check(Array.isArray(node.jumps), `jumps missing on ${node.id}`)
    check(Array.isArray(node.asideNoteIds), `asideNoteIds missing on ${node.id}`)
    check(Array.isArray(node.routeBadges), `routeBadges missing on ${node.id}`)
    for (const [i, badge] of node.routeBadges.entries()) {
      check(
        (badge as { labelId?: unknown }).labelId === undefined,
        `badge.labelId still present on ${node.id}[${i}]; labels live in core.json`,
      )
      check(typeof badge.key === 'string' && badge.key.length > 0, `badge.key ${node.id}[${i}]`)
      check((badge as { label?: unknown }).label === undefined, `raw badge label leaked ${node.id}[${i}]`)
    }
    for (const [i, jump] of node.jumps.entries()) {
      check((jump as { title?: unknown }).title === undefined, `jump title leaked ${node.id}[${i}]`)
      check(!!jump.target, `jump target missing ${node.id}[${i}]`)
    }
    if (node.comment) {
      check((node.comment as NeutralComment & { title?: unknown }).title === undefined, `raw comment title leaked ${node.id}`)
      if (node.comment.titleId !== undefined)
        check(typeof node.comment.titleId === 'string', `comment titleId ${node.id}`)
      check(typeof node.comment.summaryId === 'string', `comment summaryId ${node.id}`)
      check(typeof node.comment.cautionId === 'string', `comment cautionId ${node.id}`)
      check(typeof node.comment.eventNoteId === 'string', `comment eventNoteId ${node.id}`)
      check(
        Array.isArray(node.comment.events) && node.comment.events.length === eventMarks.length,
        `comment event flags ${node.id} must have ${eventMarks.length} entries`,
      )
      if (node.comment.selectId !== undefined)
        check(typeof node.comment.selectId === 'string', `comment selectId ${node.id}`)
      if (node.comment.rules !== undefined) {
        check(Array.isArray(node.comment.rules) && node.comment.rules.length > 0, `empty rules ${node.id}`)
        for (const rule of node.comment.rules) {
          check(['require', 'exclude', 'case', 'checklist', 'outcome'].includes(rule.kind), `invalid rule kind ${node.id}`)
          check(typeof rule.textId === 'string' && !!rule.textId, `missing rule textId ${node.id}`)
          if (rule.date !== undefined) check(/^\d{1,2}\/\d{1,2}(?:–\d{1,2})?$/.test(rule.date), `invalid rule date ${node.id}`)
        }
      }
      check(Array.isArray(node.comment.selectRefs ?? []), `comment selectRefs ${node.id}`)
      for (const ref of node.comment.selectRefs ?? []) {
        check(ref.kind === 'node' || ref.kind === 'route', `comment selectRef kind ${node.id}`)
        check(ref.color === 'red' || ref.color === 'blue', `comment selectRef color ${node.id}`)
        if (ref.kind === 'node') {
          check(typeof ref.sectionId === 'string' && ref.sectionId.length > 0, `comment selectRef sectionId ${node.id}`)
          check(typeof ref.nodeId === 'string' && ref.nodeId.length > 0, `comment selectRef nodeId ${node.id}`)
        } else {
          check(typeof ref.routeId === 'string' && ref.routeId.length > 0, `comment selectRef routeId ${node.id}`)
          check(ref.effect === 'enter', `comment selectRef route effect ${node.id}`)
        }
      }
      for (const group of node.comment.optionGroups) {
        check(typeof group.eventNoteId === 'string', `comment option note ${node.id}`)
        check(
          Array.isArray(group.events) && group.events.length === eventMarks.length,
          `comment option event flags ${node.id} must have ${eventMarks.length} entries`,
        )
        for (const choice of group.choices) {
          check(choice.choiceRef !== undefined, `comment option choiceRef missing ${node.id}`)
          check(choice.textId === undefined, `comment option textId leaked ${node.id}`)
          if (choice.choiceRef) {
            check(
              typeof choice.choiceRef.sectionId === 'string' && choice.choiceRef.sectionId.length > 0,
              `comment option choiceRef sectionId ${node.id}`,
            )
            check(
              typeof choice.choiceRef.nodeId === 'string' && choice.choiceRef.nodeId.length > 0,
              `comment option choiceRef nodeId ${node.id}`,
            )
          }
        }
      }
    }
  }

  // Edges and jumps.
  let edges = 0
  for (const edge of section.edges || []) {
    edges++
    check(edge.id === edge.from + '--' + edge.to, `invalid edge id ${edge.id}`)
    check(local.has(edge.from), `dangling edge from ${edge.from} in ${sectionId}`)
    check(local.has(edge.to), `dangling edge to ${edge.to} in ${sectionId}`)
    check(typeof edge.source === 'string', `edge source missing ${edge.id}`)
  }
  totalEdges += edges
  // A selected outer arm can contain a second historical test without a separate heading.
  const isNestedChoiceParent = (parent: NeutralNode): boolean => {
    if (parent.kind !== 'selection') return false
    const outer = section.edges.filter((edge) => edge.to === parent.id)
    if (outer.length !== 1 || local.get(outer[0].from)?.kind !== 'condition') return false
    const arms = section.edges.filter((edge) => edge.from === parent.id).map((edge) => local.get(edge.to))
    if (arms.length !== 2 || !arms.every((arm) => arm?.kind === 'selection' && arm.choiceRef)) return false
    const [left, right] = arms.map((arm) => arm?.scriptPoints?.length === 1 ? arm.scriptPoints[0] : undefined)
    if (!left || !right || typeof left.branch !== 'boolean' || right.branch !== !left.branch ||
        left.scene !== right.scene || left.line !== right.line) return false
    return [left, right].every(({ scope }) => scope && parent.scriptPoints?.some((point) =>
      point.scene === scope.scene && point.line === scope.line && point.branch === scope.taken))
  }
  for (const node of section.nodes || []) {
    for (const jump of node.jumps || []) {
      const targetSection = sections.get(jump.target.sectionId)
      if (jump.target.sectionId === 'manual') {
        check(
          jump.target.nodeId === '' || manualEntryIds.has(jump.target.nodeId),
          `jump to unknown manual entry ${jump.target.nodeId} from ${node.id}`,
        )
        continue
      }
      check(!!targetSection, `jump to unknown section ${jump.target.sectionId} from ${node.id}`)
      if (!targetSection) continue
      const target = targetSection.nodes.find((item) => item.id === jump.target.nodeId)
      check(!!target, `jump to unknown node ${jump.target.nodeId} in ${jump.target.sectionId}`)
      check(
        (jump.target.sectionId === sectionId ? ['retry', 'menuReturn'].includes(jump.kind) : jump.kind === 'transition') &&
          jump.internal === (jump.target.sectionId === sectionId),
        `jump kind or scope wrong ${node.id}`,
      )
    }
    const conditionRef = node.conditionRef
    const conditionBasis = node.conditionBasis
    if (conditionBasis !== undefined) {
      check(
        ['counter', 'aggregate', 'routeState', 'sourceGuard', 'retired'].includes(conditionBasis),
        `unknown conditionBasis on ${node.id}`,
      )
      check(node.kind === 'condition' && !conditionRef, `conditionBasis requires a condition without conditionRef on ${node.id}`)
    }
    if (node.kind === 'condition') {
      check(!!conditionRef || !!conditionBasis, `missing conditionRef or conditionBasis on ${node.id}`)
    }
    if (conditionRef) {
      check(node.kind === 'condition', `conditionRef on non-condition node ${node.id}`)
      const targetSection = sections.get(conditionRef.sectionId)
      check(!!targetSection, `conditionRef to unknown section ${conditionRef.sectionId} from ${node.id}`)
      if (targetSection) {
        const target = targetSection.nodes.find((item) => item.id === conditionRef.nodeId)
        check(!!target, `conditionRef to unknown node ${conditionRef.nodeId} in ${conditionRef.sectionId}`)
      }
    }
    if (node.includesSkipped !== undefined) {
      check(node.includesSkipped === true, `includesSkipped must be true on ${node.id}`)
      check(!!node.choiceRef, `includesSkipped requires a choiceRef on ${node.id}`)
    }
    if (node.choiceRef) {
      const parents = (section.edges || [])
        .filter((edge) => edge.to === node.id)
        .map((edge) => edge.from)
      check(
        parents.length > 0 &&
          parents.every((id) => {
            const parent = local.get(id)
            return parent && (parent.kind === 'condition' || isNestedChoiceParent(parent))
          }),
        `choiceRef on non-condition-branch node ${node.id}`,
      )
      const targetSection = sections.get(node.choiceRef.sectionId)
      check(
        !!targetSection,
        `choiceRef to unknown section ${node.choiceRef.sectionId} from ${node.id}`,
      )
      if (targetSection) {
        const target = targetSection.nodes.find((item) => item.id === node.choiceRef!.nodeId)
        check(
          !!target,
          `choiceRef to unknown node ${node.choiceRef.nodeId} in ${node.choiceRef.sectionId}`,
        )
        if (target) {
          check(
            target.kind === 'option' || target.kind === 'selection',
            `choiceRef target must be a choice node, got ${target.kind} ${target.id}`,
          )
          check(target.id !== node.id, `choiceRef self-reference on ${node.id}`)
        }
      }
    }
    for (const ref of node.comment?.selectRefs ?? []) {
      if (ref.kind !== 'node') continue
      const targetSection = sections.get(ref.sectionId)
      check(
        !!targetSection,
        `comment selectRef to unknown section ${ref.sectionId} from ${node.id}`,
      )
      if (!targetSection) continue
      const target = targetSection.nodes.find((item) => item.id === ref.nodeId)
      check(
        !!target,
        `comment selectRef to unknown node ${ref.nodeId} in ${ref.sectionId} from ${node.id}`,
      )
    }
    for (const group of node.comment?.optionGroups ?? []) {
      for (const choice of group.choices) {
        const ref = choice.choiceRef
        if (!ref) continue
        const targetSection = sections.get(ref.sectionId)
        check(
          !!targetSection,
          `option chip choiceRef to unknown section ${ref.sectionId} from ${node.id}`,
        )
        if (!targetSection) continue
        const target = targetSection.nodes.find((item) => item.id === ref.nodeId)
        check(
          !!target,
          `option chip choiceRef to unknown node ${ref.nodeId} in ${ref.sectionId} from ${node.id}`,
        )
        if (target) {
          check(
            target.kind === 'option',
            `option chip choiceRef target must be an option node, got ${target.kind} ${target.id}`,
          )
          check(target.id !== node.id, `option chip choiceRef self-reference on ${node.id}`)
        }
      }
    }
  }
  const externalJumps = (
    section as NeutralSection & {
      externalJumps?: Array<{ from: string; internal?: boolean; title?: unknown; target?: { sectionId?: string } }>
    }
  ).externalJumps
  for (const jump of externalJumps || []) {
    check(local.has(jump.from), `externalJump from missing node ${jump.from} in ${sectionId}`)
    check(jump.internal === undefined, `externalJumps must not carry internal in ${sectionId}`)
    check(jump.title === undefined, `externalJump title leaked in ${sectionId}`)
    const targetSection = jump.target?.sectionId
    check(
      targetSection != null && sections.has(targetSection),
      `externalJump target section missing in ${sectionId}`,
    )
  }

  // No structural cycles.
  const children = new Map<string, string[]>()
  for (const node of section.nodes || []) children.set(node.id, [])
  for (const edge of section.edges || []) {
    if (edge.source === 'retry') {
      check(local.get(edge.from)?.jumps.some(j => j.kind === 'retry' && j.target.sectionId === sectionId &&
        j.target.nodeId === edge.to), `retry has no visible return link: ${edge.id}`)
      check(section.edges.some(e => e.from === edge.to && e.to === edge.from),
        `retry does not return to the option's menu: ${edge.id}`)
    } else children.get(edge.from)?.push(edge.to)
  }
  const active = new Set<string>()
  const done = new Set<string>()
  const visit = (id: string): void => {
    if (done.has(id)) return
    if (active.has(id)) {
      check(false, `cycle at ${id} in ${sectionId}`)
      return
    }
    active.add(id)
    for (const child of children.get(id) || []) visit(child)
    active.delete(id)
    done.add(id)
  }
  for (const id of children.keys()) visit(id)

  // Inlined block groups: reachability.
  const boards = new Map(section.subgraphs.map((board) => [board.boardId, board]))
  for (const board of section.subgraphs || []) {
    const inlinedBoard = board as typeof board & { entries?: string[]; inlined?: boolean }
    check(typeof board.labelId === 'string', `subgraph labelId ${sectionId} ${board.boardId}`)
    check(Array.isArray(board.members) && board.members.length > 0, `subgraph members ${board.boardId}`)
    check(
      Array.isArray(inlinedBoard.entries) && inlinedBoard.entries.length > 0,
      `subgraph entries ${board.boardId}`,
    )
    check(inlinedBoard.inlined === true, `subgraph not marked inlined: ${board.boardId}`)
    for (const member of board.members) {
      const node = local.get(member)
      check(!!node, `subgraph member missing ${member}`)

    }
    for (const entry of inlinedBoard.entries || []) {
      check(board.members.includes(entry), `subgraph entry not a member ${board.boardId}/${entry}`)
    }
    const members = new Set(board.members)
    const reachable = new Set<string>()
    const stack = [...(inlinedBoard.entries || [])]
    while (stack.length) {
      const id = stack.pop()
      if (id == null) continue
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
    if (node.boardId) check(boards.get(node.boardId)?.members.includes(node.id), `node ${node.id} has unknown boardId ${node.boardId}`)
  }
}

// Commentary token references. Targets are checked only after every section has
// been indexed, so a token may point forward to a section loaded later.
// Branch labels are occasionally modelled as `option` nodes in the canonical
// graph; commentary blue text may point at those labels as well as selections.
const blueRefKinds = new Set(['selection', 'condition', 'option'])
for (const [sectionId, section] of sections) {
  for (const node of section.nodes || []) {
    for (const [index, ref] of (node.comment?.selectRefs ?? []).entries()) {
      totalCommentRefs++
      check(
        ref.color === 'blue' || ref.color === 'red',
        `comment ref color ${sectionId}/${node.id}[${index}]`,
      )
      if (ref.kind === 'node') {
        totalNodeRefs++
        check(
          typeof ref.sectionId === 'string' && ref.sectionId.length > 0,
          `comment ref sectionId ${sectionId}/${node.id}[${index}]`,
        )
        check(
          typeof ref.nodeId === 'string' && ref.nodeId.length > 0,
          `comment ref nodeId ${sectionId}/${node.id}[${index}]`,
        )
        const target = nodeIndex.get(ref.nodeId)
        check(!!target, `comment ref missing node ${ref.nodeId} from ${sectionId}/${node.id}[${index}]`)
        if (!target) continue
        check(
          target.sectionId === ref.sectionId,
          `comment ref section mismatch ${ref.sectionId}/${ref.nodeId} from ${sectionId}/${node.id}[${index}]`,
        )
        if (ref.color === 'red') {
          check(
            target.node.kind === 'option',
            `red comment ref must target option, got ${target.node.kind} ${ref.nodeId}`,
          )
        } else {
          check(
            blueRefKinds.has(target.node.kind),
            `blue comment ref must target selection/condition/option, got ${target.node.kind} ${ref.nodeId}`,
          )
        }
      } else if (ref.kind === 'route') {
        totalRouteRefs++
        check(ref.effect === 'enter', `route comment ref effect ${sectionId}/${node.id}[${index}]`)
        check(ref.color === 'blue', `route comment ref must be blue ${sectionId}/${node.id}[${index}]`)
        check(
          typeof ref.routeId === 'string' && routeIds.has(ref.routeId),
          `comment ref unknown route ${ref.routeId} from ${sectionId}/${node.id}[${index}]`,
        )
      } else {
        check(false, `comment ref kind ${sectionId}/${node.id}[${index}]`)
      }
    }
  }
}

check(totalNodes === 1861, `expected 1861 nodes, got ${totalNodes}`)
check(totalEdges === 2417, `expected 2417 edges, got ${totalEdges}`)
check(manifest.counts?.sections === 24, 'manifest.counts.sections')
check(manifest.counts?.nodes === totalNodes, 'manifest.counts.nodes')
check(manifest.counts?.edges === totalEdges, 'manifest.counts.edges')
check(manifest.counts?.blocks === undefined || manifest.counts.blocks === 0, 'manifest.counts.blocks')

// Terminal route exits.
for (const id of TERMINAL_ROUTE_EXITS) {
  const entry = nodeIndex.get(id)
  check(!!entry, 'terminal route exit missing: ' + id)
  if (!entry) continue
  const section = sections.get(entry.sectionId)
  if (!section) continue
  const out = section.edges.filter((edge) => edge.from === id).length
  check(out === 0, `terminal route exit ${id} has ${out} outgoing edges`)
  check(entry.node.kind !== 'block', `terminal route exit ${id} is a block`)
}

// ---------------------------------------------------------------------------
// Date transitions
// ---------------------------------------------------------------------------
const zhValues: Record<string, Record<string, string>> = {}
try {
  for (const id of CANONICAL_IDS)
    zhValues[id] = readJson<{ values: Record<string, string> }>(
      'data/locales/zh/sections/' + id + '.json',
    ).values
} catch (error) {
  errors.push(
    'cannot read zh section locale chunks: ' + (error instanceof Error ? error.message : String(error)),
  )
}
for (const [sectionId, section] of sections) {
  const dates = section.nodes.filter((node) => node.kind === 'date')
  const milestones = dates.map((node) => node.id)
  const texts = dates.map((node) => zhValues[sectionId]?.[node.textId])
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
const nagisa = sections.get('nagisa')
check(
  !!nagisa?.edges.find((edge) => edge.from === EXPLICIT_DATE_EDGE[0] && edge.to === EXPLICIT_DATE_EDGE[1]),
  'explicit nagisa date edge (5月6日 → 5月10日) missing',
)

// ---------------------------------------------------------------------------
// Canonical jump targets
// ---------------------------------------------------------------------------
for (const entry of manualContents) {
  for (const jump of entry.jumps || []) {
    const target = jump.target
    check(!!target, `manual contents ${entry.id} jump has no target`)
    if (!target) continue
    if (target.sectionId === 'manual') {
      check(
        target.nodeId === '' || manualEntryIds.has(target.nodeId),
        `manual contents ${entry.id} -> unknown manual entry ${target.nodeId}`,
      )
      continue
    }
    const section = sections.get(target.sectionId)
    check(!!section, `manual contents ${entry.id} -> unknown section ${target.sectionId}`)
    check(
      !!section?.nodes.find((node) => node.id === target.nodeId),
      `manual contents ${entry.id} -> missing node ${target.nodeId}`,
    )
  }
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
      check(
        false,
        `credit logo pattern invalid for ${logo.key}: ${error instanceof Error ? error.message : String(error)}`,
      )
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
const menuTable = readJson<MenuTable>('data/menus.json')
const menus = boundMenus(menuTable)
for (const menu of menus) {
  menuCount++
  check(Array.isArray(menu.choices) && menu.choices.length > 0, `menu ${menu.scriptMenuId} has no choices`)
  const menuIndexes = menu.choices.map((choice) => choice.index)
  check(new Set(menuIndexes).size === menuIndexes.length, `duplicate choice index in ${menu.scriptMenuId}`)
  check(
    menuIndexes.every((index, position) => position === 0 || index >= menuIndexes[position - 1]),
    `choice indexes not ordered in ${menu.scriptMenuId}`,
  )
  for (const variant of menu.variants ?? []) {
    const variantIndexes = variant.choices.map((choice) => choice.index)
    check(new Set(variantIndexes).size === variantIndexes.length, `duplicate variant choice index in ${variant.id}`)
    check(
      variantIndexes.every((index, position) => position === 0 || index >= variantIndexes[position - 1]),
      `variant choice indexes not ordered in ${variant.id}`,
    )
  }
  const menuSectionId = nodeIndex.get(menu.parentId ?? '')?.sectionId
  const section = menuSectionId ? sections.get(menuSectionId) : undefined
  if (section) {
    const children = new Set(section.edges.filter(edge => edge.from === menu.parentId).map(edge => edge.to))
    const expected = menu.choices
      .filter((choice) => choice.nodeId != null && children.has(choice.nodeId))
      .sort((a, b) => a.index - b.index)
      .map(choice => choice.nodeId as string)
    if (expected.length > 1) {
      const actual = section.nodes.filter(node => expected.includes(node.id)).map(node => node.id)
      check(JSON.stringify(expected) === JSON.stringify(actual), `game choice order mismatch in ${menu.scriptMenuId}`)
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
check(menuCount === 399, `expected 399 guide menus, got ${menuCount}`)
check(choiceOccurrences === 861, `expected 861 choice occurrences, got ${choiceOccurrences}`)
check(serials.size === 609, `expected 609 unique Steam choice serials, got ${serials.size}`)
check(choiceNodeIds.size === 843, `expected 843 Steam choice nodes, got ${choiceNodeIds.size}`)
check(manifest.build?.buildId === '6751983', 'manifest.build.buildId must be 6751983')
check(
  (manifest.build?.coverage?.choices as { total?: number } | undefined)?.total === 606,
  'manifest build coverage choices',
)
check(manifest.steam?.menus === menuCount, 'manifest.steam.menus')
check(manifest.steam?.choices === serials.size, 'manifest.steam.choices')
check(manifest.steam?.choiceOccurrences === choiceOccurrences, 'manifest.steam.choiceOccurrences')
check(manifest.steam?.choiceNodeIds === choiceNodeIds.size, 'manifest.steam.choiceNodeIds')

// ---------------------------------------------------------------------------
// Locale key parity
// ---------------------------------------------------------------------------
const LANGS = ['zh', 'en', 'ja'] as const
const localePresent = LANGS.every((lang) => fs.existsSync(path.join(ROOT, 'data/locales', lang)))
check(localePresent, 'Missing locale directory under data/locales/{zh,en,ja}')
if (localePresent) {
  const keysByChunk = new Map<string, string>()
  function chunkValues(lang: string, name: string): Record<string, string> {
    const values = readJson<{ values: Record<string, string> }>(
      'data/locales/' + lang + '/' + name + '.json',
    ).values
    const keys = new Set<string>()
    for (const key of Object.keys(values)) {
      const plural = name === 'core' && /^(ui\..+)_(one|other)$/.exec(key)
      if (plural) {
        for (const form of new Intl.PluralRules(lang).resolvedOptions().pluralCategories)
          check(typeof values[plural[1] + '_' + form] === 'string', `missing ${lang} plural form for ${plural[1]}`)
        keys.add(plural[1] + ':plural')
      } else keys.add(key)
    }
    const signature = JSON.stringify([...keys].sort())
    // Locale menu chunks may legitimately differ by one occurrence-specific
    // label (see §1.5 F.3); their keys are checked per language below.
    const strictParity = name === 'core' || name.startsWith('sections/')
    if (!strictParity) return values
    if (!keysByChunk.has(name)) keysByChunk.set(name, signature)
    else check(signature === keysByChunk.get(name), `locale key mismatch in ${lang}/${name}`)
    return values
  }
  const referenced = new Set<string>()
  const choiceRefNodes: Array<{ node: NeutralNode; target: NeutralNode | undefined }> = []
  const selectComments: Array<{ node: NeutralNode; comment: NeutralComment }> = []
  const optionChips: Array<{
    node: NeutralNode
    choice: NonNullable<NeutralNode['comment']>['optionGroups'][number]['choices'][number]
  }> = []
  for (const section of sections.values()) {
    referenced.add(`section.${section.sectionId}.title`)
    for (const node of section.nodes) {
      if (node.choiceRef) {
        const target = sections
          .get(node.choiceRef.sectionId)
          ?.nodes.find((item) => item.id === node.choiceRef!.nodeId)
        choiceRefNodes.push({ node, target })
      } else referenced.add(node.textId)
      for (const id of node.asideNoteIds) referenced.add(id)
      for (const badge of node.routeBadges) referenced.add(`badge.${badge.key}.label`)
      if (node.comment) {
        if (node.comment.sharedFrom !== undefined) {
          const source = nodeIndex.get(node.comment.sharedFrom)
          check(source && source.sectionId !== section.sectionId && source.node.comment?.rules?.length &&
            !source.node.comment.sharedFrom && !node.comment.rules, `invalid shared rules for ${node.id}`)
        }
        for (const rule of node.comment.rules ?? []) referenced.add(rule.textId)
        if (node.comment.titleId) referenced.add(node.comment.titleId)
        referenced.add(node.comment.summaryId)
        referenced.add(node.comment.cautionId)
        referenced.add(node.comment.eventNoteId)
        if (node.comment.selectId) referenced.add(node.comment.selectId)
        selectComments.push({ node, comment: node.comment })
        for (const group of node.comment.optionGroups) {
          referenced.add(group.eventNoteId)
          for (const choice of group.choices) if (choice.choiceRef) optionChips.push({ node, choice })
        }
      }
    }
    for (const board of section.subgraphs) referenced.add(board.labelId)
  }
  for (const route of manifest.routes) {
    if (route.labelId) referenced.add(route.labelId)
  }
  const localeKeys: Record<string, Set<string>> = {}
  const values: Record<string, Record<string, string>> = {}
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
  // PR 5b hard gates: section titles live only in core.json; badge labels and
  // duplicated comment titles may not survive in section chunks.
  const commentTitleKeys = new Set<string>()
  for (const section of sections.values())
    for (const node of section.nodes)
      if (node.comment?.titleId) commentTitleKeys.add(node.comment.titleId)
  for (const lang of LANGS) {
    for (const key of Object.keys(chunkValues(lang, 'core'))) {
      const title = /^section\.(.+)\.title$/.exec(key)
      if (!key.startsWith('section.')) continue
      check(!!title, `core ${lang} has a non-title section key ${key}`)
      check(
        !!title && CANONICAL_SET.has(title[1]),
        `core ${lang} keeps a dead section title ${key}`,
      )
    }
    for (const id of CANONICAL_IDS) {
      for (const key of Object.keys(chunkValues(lang, 'sections/' + id))) {
        check(
          !/^section\..+\.title$/.test(key),
          `locale ${lang}/${id} duplicates the section title in the chunk: ${key}`,
        )
        check(
          !/^node\..+\.badge\.\d+\.label$/.test(key),
          `locale ${lang}/${id} keeps a per-node badge label: ${key}`,
        )
        check(
          !/^node\..+\.comment\.title$/.test(key) || commentTitleKeys.has(key),
          `locale ${lang}/${id} keeps an orphan comment title: ${key}`,
        )
      }
    }
  }
  for (const section of sections.values())
    for (const lang of LANGS)
      check(
        typeof values[lang][`section.${section.sectionId}.title`] === 'string',
        `core ${lang} missing section.${section.sectionId}.title`,
      )
  const nodeIndices: Record<string, Record<string, { sectionId: string; text: string }>> = {}
  for (const lang of LANGS) {
    const file = 'data/locales/' + lang + '/node-index.json'
    check(fs.existsSync(path.join(ROOT, file)), `missing node index ${lang} ${file}`)
    nodeIndices[lang] = fs.existsSync(path.join(ROOT, file))
      ? readJson<Record<string, { sectionId: string; text: string }>>(file)
      : {}
  }
  // Optional comment titles: omit the key only when every locale repeats the
  // owning card label; a retained titleId must genuinely differ somewhere.
  for (const section of sections.values()) {
    for (const node of section.nodes) {
      const comment = node.comment
      if (!comment) continue
      const nodeTexts = LANGS.map((lang) => {
        if (!node.choiceRef) return values[lang][node.textId]
        const target = sections
          .get(node.choiceRef.sectionId)
          ?.nodes.find((item) => item.id === node.choiceRef!.nodeId)
        return target ? values[lang][target.textId] : undefined
      })
      if (comment.titleId) {
        const differs = LANGS.some(
          (lang, index) =>
            typeof values[lang][comment.titleId!] === 'string' &&
            values[lang][comment.titleId!] !== nodeTexts[index],
        )
        check(
          differs,
          `comment title ${comment.titleId} duplicates ${node.id} in every locale; omit titleId`,
        )
      } else {
        for (const lang of LANGS)
          check(
            !(node.comment && `node.${node.id}.comment.title` in values[lang]),
            `locale ${lang} keeps comment title for ${node.id} without titleId`,
          )
      }
    }
  }
  for (const { node, target } of choiceRefNodes) {
    for (const lang of LANGS) {
      check(
        !localeKeys[lang].has(node.textId),
        `choiceRef node ${node.id} still has duplicate ${lang} text key ${node.textId}`,
      )
      const canonical = target ? values[lang][target.textId] : undefined
      check(
        typeof canonical === 'string' && canonical.length > 0,
        `choiceRef target ${node.choiceRef?.sectionId}/${node.choiceRef?.nodeId} has no ${lang} text`,
      )
      const indexed = nodeIndices[lang][node.id]
      const targetIndexed = node.choiceRef
        ? nodeIndices[lang][node.choiceRef.nodeId]
        : undefined
      check(!!indexed, `node index ${lang} missing choiceRef node ${node.id}`)
      check(
        !!targetIndexed,
        `node index ${lang} missing choiceRef target ${node.choiceRef?.nodeId}`,
      )
      if (indexed && targetIndexed)
        check(
          indexed.text === targetIndexed.text,
          `node index ${lang} text for ${node.id} still copies a stale canonical ${node.choiceRef?.nodeId}`,
        )
      if (targetIndexed && typeof canonical === 'string')
        check(
          targetIndexed.text === canonical,
          `node index ${lang} text for ${node.choiceRef?.nodeId} does not match its locale source`,
        )
    }
  }
  for (const { node, choice } of optionChips) {
    const ref = choice.choiceRef!
    const target = sections.get(ref.sectionId)?.nodes.find((item) => item.id === ref.nodeId)
    for (const lang of LANGS) {
      const indexed = nodeIndices[lang][ref.nodeId]
      check(
        !!indexed && indexed.text.length > 0,
        `node index ${lang} missing option chip target ${ref.sectionId}/${ref.nodeId} from ${node.id}`,
      )
      if (!indexed || !target) continue
      const canonical = target.choiceRef
        ? nodeIndices[lang][target.choiceRef.nodeId]?.text
        : values[lang][target.textId]
      if (typeof canonical === 'string')
        check(
          indexed.text === canonical,
          `node index ${lang} text for option chip target ${ref.nodeId} does not match its locale source`,
        )
    }
  }
  const manifestRouteIds = new Set(manifest.routes.map((route) => route.id))
  for (const { node, comment } of selectComments) {
    const refs = comment.selectRefs ?? []
    for (const ref of refs) {
      if (ref.kind === 'route') {
        check(
          manifestRouteIds.has(ref.routeId),
          `comment selectRef route ${ref.routeId} missing from manifest on ${node.id}`,
        )
        continue
      }
      const target = sections.get(ref.sectionId)?.nodes.find((item) => item.id === ref.nodeId)
      for (const lang of LANGS) {
        check(
          !!nodeIndices[lang][ref.nodeId]?.text,
          `node index ${lang} missing comment selectRef target ${ref.sectionId}/${ref.nodeId} from ${node.id}`,
        )
        if (target && !target.choiceRef && nodeIndices[lang][ref.nodeId]?.text !== undefined)
          check(
            nodeIndices[lang][ref.nodeId].text === values[lang][target.textId],
            `node index ${lang} text for comment selectRef target ${ref.nodeId} does not match its locale source`,
          )
      }
    }
    for (const lang of LANGS) {
      const used = new Set<number>()
      const caution = values[lang][comment.cautionId]
      const templateIds = [comment.selectId, ...comment.rules?.map(rule => rule.textId) ?? []]
      if (/\{\d+\}/.test(caution ?? '')) templateIds.push(comment.cautionId)
      for (const templateId of templateIds) {
        if (!templateId) continue
        const template = values[lang][templateId]
        check(typeof template === 'string', `locale ${lang} missing comment template ${templateId}`)
        if (typeof template !== 'string') continue
        if (comment.rules?.some(rule => rule.textId === templateId))
          check(!!template.trim(), `empty rule ${lang} ${templateId}`)
        for (const match of template.matchAll(/\{(\d+)\}/g)) {
          const index = Number(match[1])
          used.add(index)
          check(
            index >= 0 && index < refs.length,
            `locale ${lang} comment ${templateId} placeholder {${index}} out of range`,
          )
        }
        const withoutPlaceholders = template.replace(/\{\d+\}/g, '')
        let depth = 0
        let open = ''
        for (const match of withoutPlaceholders.matchAll(/<(\/?)([^<>]*)>/g)) {
          if (match[1] === '') {
            check(depth === 0, `locale ${lang} comment ${templateId} nests a tag`)
            check(
              match[2] === 'blue' || match[2] === 'red',
              `locale ${lang} comment ${templateId} uses unknown <${match[2]}> tag`,
            )
            open = match[2]
            depth = 1
          } else {
            check(
              depth === 1 && match[2] === open,
              `locale ${lang} comment ${templateId} closes </${match[2]}> out of order`,
            )
            open = ''
            depth = 0
          }
        }
        check(depth === 0, `locale ${lang} comment ${templateId} leaves a tag open`)
        const leftover = withoutPlaceholders.replace(/<(blue|red)>[^<>]*<\/\1>/g, '')
        check(
          !/[<>{}]/.test(leftover),
          `locale ${lang} comment ${templateId} contains stray markup`,
        )
      }
      for (let index = 0; index < refs.length; index++)
        check(
          used.has(index),
          `locale ${lang} comment ${node.id} drops selectRefs[${index}]`,
        )
    }
  }
  // PR 5a hard gate: no legacy positional token / option keys survive.
  for (const lang of LANGS) {
    for (const id of CANONICAL_IDS) {
      for (const key of Object.keys(chunkValues(lang, 'sections/' + id)))
        check(
          !/\.comment\.(?:token|option)\./.test(key),
          `legacy comment key survives in ${lang}/${id}: ${key}`,
        )
    }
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
  const labelsByKey = new Map<string, { zh: Set<string>; en: Set<string>; ja: Set<string> }>()
  const keysByLabel = {
    zh: new Map<string, string>(),
    en: new Map<string, string>(),
    ja: new Map<string, string>(),
  }
  let badgeOccurrences = 0
  for (const section of sections.values()) {
    for (const node of section.nodes) {
      for (const badge of node.routeBadges) {
        badgeOccurrences++
        const entry = labelsByKey.get(badge.key) ?? { zh: new Set(), en: new Set(), ja: new Set() }
        labelsByKey.set(badge.key, entry)
        for (const lang of LANGS) {
          const label = values[lang][`badge.${badge.key}.label`]
          check(!!label, `badge label missing ${lang}/badge.${badge.key}.label`)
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
  for (const lang of LANGS)
    for (const key of Object.keys(chunkValues(lang, 'core'))) {
      const badge = /^badge\.(.+)\.label$/.exec(key)
      if (badge) check(labelsByKey.has(badge[1]), `core ${lang} keeps an unused badge label ${key}`)
    }

  // Manual page.
  const manualKeys = new Set<string>()
  if (manual.header) manualKeys.add(manual.header.dateId)
  for (const entry of manualContents) if (entry.labelId) manualKeys.add(entry.labelId)
  for (const entry of manualLegendText) if (entry.textId) manualKeys.add(entry.textId)
  for (const entry of manualLegendComments) {
    if (entry.textId) manualKeys.add(entry.textId)
    const comment = entry.comment
    if (!comment) continue
    check(typeof comment.titleId === 'string', `manual comment titleId ${entry.id}`)
    if (comment.titleId) manualKeys.add(comment.titleId)
    manualKeys.add(comment.summaryId)
    manualKeys.add(comment.cautionId)
    manualKeys.add(comment.eventNoteId)
    if (comment.selectId) {
      manualKeys.add(comment.selectId)
      check(comment.selectRefs === undefined, `manual sample must not carry selectRefs ${entry.id}`)
    }
    for (const group of comment.optionGroups) {
      manualKeys.add(group.eventNoteId)
      for (const choice of group.choices) if (choice.textId) manualKeys.add(choice.textId)
    }
  }
  if (manual.credits?.textId) manualKeys.add(manual.credits.textId)
  for (const lang of LANGS) {
    const manualValues = chunkValues(lang, 'manual')
    for (const key of manualKeys) check(manualValues[key] !== undefined, `manual locale ${lang} missing ${key}`)
    for (const entry of manualLegendComments) {
      const comment = entry.comment
      if (!comment?.selectId) continue
      const template = manualValues[comment.selectId] ?? ''
      check(!/\{\d+\}/.test(template), `manual sample must not use placeholders ${comment.selectId}`)
      const leftover = template.replace(/<(blue|red)>[^<>]*<\/\1>/g, '')
      check(
        !/[<>{}]/.test(leftover),
        `manual sample template has stray markup ${comment.selectId} (${lang})`,
      )
    }
  }

  // Menu chunk parity: shared ids must exist in every language. Graph choices
  // resolve from the node index; only a non-graph choice (shared Fuko label and
  // route variants) or an occurrence-specific wording exception keeps a key.
  const menuKeys = new Set<string>()
  const menuTextKeys: Record<(typeof LANGS)[number], Set<string>> = {
    zh: new Set(),
    en: new Set(),
    ja: new Set(),
  }
  const graphChoices: Array<{ choice: MenuChoice; label: string }> = []
  for (const menu of menus) {
    if (menu.promptId !== undefined) {
      check(menu.promptId === `menu.${menu.scriptMenuId}.prompt`, `invalid prompt id for ${menu.scriptMenuId}`)
      menuKeys.add(menu.promptId)
    }
    if (menu.noteId) menuKeys.add(menu.noteId)
    if (menu.variantNoteId) menuKeys.add(menu.variantNoteId)
    for (const variant of menu.variants || []) {
      menuKeys.add(variant.partnerId)
      for (const choice of variant.choices) {
        menuKeys.add(choice.textId)
        for (const lang of LANGS) menuTextKeys[lang].add(choice.textId)
      }
    }
    for (const choice of menu.choices) {
      if (choice.nodeId) {
        graphChoices.push({ choice, label: `${menu.scriptMenuId}[${choice.index}]` })
      } else {
        check(
          typeof choice.textId === 'string' && choice.textId.length > 0,
          `non-graph menu choice ${menu.scriptMenuId}[${choice.index}] has no textId`,
        )
        if (choice.textId) {
          menuKeys.add(choice.textId)
          for (const lang of LANGS) menuTextKeys[lang].add(choice.textId)
        }
      }
      if (choice.outcome) menuKeys.add(choice.outcome.textId)
    }
  }
  for (const node of Object.values(menuTable.nodes)) if (node.scriptNoteId) menuKeys.add(node.scriptNoteId)
  const menuValues: Record<(typeof LANGS)[number], Record<string, string>> = {
    zh: {},
    en: {},
    ja: {},
  }
  for (const lang of LANGS) {
    menuValues[lang] = chunkValues(lang, 'menus')
  }
  for (const { choice, label } of graphChoices) {
    if (!choice.textId) continue
    let present = false
    for (const lang of LANGS) {
      const nodeText = nodeIndices[lang][choice.nodeId!]?.text
      check(!!nodeText, `menu choice ${label} node ${choice.nodeId} missing from ${lang} node index`)
      const text = menuValues[lang][choice.textId]
      if (text === undefined) continue
      present = true
      menuTextKeys[lang].add(choice.textId)
      check(
        nodeText === undefined || text !== nodeText,
        `menu choice ${label} keeps a redundant ${lang} label ${choice.textId}`,
      )
      check(text.length > 0, `menu choice ${label} keeps an empty ${lang} label ${choice.textId}`)
    }
    check(present, `menu choice ${label} keeps textId ${choice.textId} in no locale`)
  }
  for (const lang of LANGS) {
    for (const key of menuKeys) check(menuValues[lang][key] !== undefined, `menu locale ${lang} missing ${key}`)
    for (const key of menuTextKeys[lang])
      check(menuValues[lang][key] !== undefined, `menu locale ${lang} missing ${key}`)
    for (const [key, value] of Object.entries(menuValues[lang])) {
      if (/^menu\..*\.text$/.test(key))
        check(
          menuTextKeys[lang].has(key),
          `menu locale ${lang} keeps a stale choice text ${key}`,
        )
      if (key.endsWith('.prompt'))
        check(menuKeys.has(key) && !!value.trim() && !/[\r\n�]/.test(value), `invalid menu prompt ${lang} ${key}`)
      if (key.endsWith('.text') || key.endsWith('.outcome'))
        check(value.length > 0, `menu locale ${lang} empty ${key}`)
    }
  }
}

// ---------------------------------------------------------------------------
// UI message catalogs (Paraglide / inlang)
// ---------------------------------------------------------------------------
const MESSAGE_LOCALES = { zh: 'zh-CN', en: 'en', ja: 'ja' } as const
const MESSAGE_FORMAT_SCHEMA = 'https://inlang.com/schema/inlang-message-format'
const messageCatalogs = new Map<(typeof LANGS)[number], Record<string, unknown>>()
for (const lang of LANGS) {
  const relative = 'web/messages/' + MESSAGE_LOCALES[lang] + '.json'
  check(fs.existsSync(path.join(ROOT, relative)), `missing UI message catalog ${relative}`)
  if (!fs.existsSync(path.join(ROOT, relative))) continue
  const catalog = readJson<Record<string, unknown>>(relative)
  check(catalog.$schema === MESSAGE_FORMAT_SCHEMA, `message catalog schema ${relative}`)
  messageCatalogs.set(lang, catalog)
}

function messageTexts(value: unknown): unknown[] {
  if (typeof value === 'string') return [value]
  if (!Array.isArray(value)) return []
  return value.flatMap((variant) =>
    Object.values((variant as { match?: Record<string, unknown> } | null)?.match || {}),
  )
}
function messagePlaceholders(value: unknown): string[] {
  const found = new Set<string>()
  for (const text of messageTexts(value))
    for (const match of String(text).matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
      if (match[1]) found.add(match[1])
    }
  return [...found].sort()
}
function messagePluralCategories(value: unknown): Set<string> | null {
  if (!Array.isArray(value)) return null
  for (const variant of value as Array<{ declarations?: string[]; match?: Record<string, unknown> }>) {
    if (!(variant.declarations || []).some((line) => /:\s*plural\b/.test(line))) continue
    const categories = new Set<string>()
    for (const key of Object.keys(variant.match || {})) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*=(.+)$/.exec(key)
      if (match?.[1]) categories.add(match[1])
    }
    return categories
  }
  return null
}

if (messageCatalogs.size === LANGS.length) {
  let referenceSignature: string | undefined
  let referenceLang: string | undefined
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
  if (!first) throw new Error('missing reference message catalog')
  for (const key of Object.keys(first).filter((key) => key !== '$schema')) {
    const expected = messagePlaceholders(first[key])
    for (const lang of LANGS.slice(1)) {
      const catalog = messageCatalogs.get(lang)
      if (!catalog) continue
      const actual = messagePlaceholders(catalog[key])
      check(
        JSON.stringify(actual) === JSON.stringify(expected),
        `UI message placeholders differ for ${lang}/${key}: ${expected} vs ${actual}`,
      )
    }
  }

  // UI chrome must have exactly one home: the message catalogs. The domain
  // core carries route/section/event identities only.
  for (const lang of LANGS) {
    const core = readJson<{ values: Record<string, string> }>('data/locales/' + lang + '/core.json')
    for (const key of Object.keys(core.values)) {
      check(
        !key.startsWith('ui.'),
        `UI chrome key ${key} still in data/locales/${lang}/core.json; move it to web/messages`,
      )
    }
  }

  // Every compiled message referenced by the maintained app must exist in the
  // catalogs. Scan the current Guide and route modules, not the retired entry.
  const uiSources = [
    'web/src/i18n.ts',
    'web/src/chart.tsx',
    'web/src/Guide.tsx',
    ...fs
      .readdirSync(path.join(ROOT, 'web/src/routes'), { recursive: true })
      .map((entry) => 'web/src/routes/' + String(entry).replace(/\\/g, '/'))
      .filter((entry) => entry.endsWith('.tsx')),
  ]
  for (const relative of uiSources) {
    check(fs.existsSync(path.join(ROOT, relative)), `missing maintained UI source ${relative}`)
    if (!fs.existsSync(path.join(ROOT, relative))) continue
    const source = fs.readFileSync(path.join(ROOT, relative), 'utf8')
    for (const match of source.matchAll(/\bm\.([a-z0-9_]+)\s*\(/g)) {
      const messageId = match[1]
      if (messageId) check(!!first[messageId], `missing UI message ${messageId} referenced by ${relative}`)
    }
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
  `OK: ${manifest.routes.length} routes, ${sections.size} sections, ${totalNodes} nodes, ${totalEdges} edges, ` +
    `${serials.size} Steam choices, ${totalCommentRefs} comment refs ` +
    `(${totalNodeRefs} node, ${totalRouteRefs} route).`,
)
