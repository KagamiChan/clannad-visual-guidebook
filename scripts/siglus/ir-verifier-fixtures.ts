// Offline fixture + mutation suite for the guidebook <-> Formal IR verifier.
//
// Every fixture is built from schemaVersion 1 compact statement tuples and a
// minimal synthetic guide. The suite proves:
//   * positive parity for each rule,
//   * active rejection when a guide edge/menu/merge/ref is mutated,
//   * genuine flows: cross-scene register definitions, an opposite skipped arm,
//     and staged ending presentations,
//   * the locked report shape and CLI exit codes (0 clean / 1 findings /
//     2 invalid inputs), and the IR diff CLI (0 identical / 1 changed).
//
// It never reads Steam `.ss` files or the real guide data.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildReport } from './verify-report.ts'
import { buildIrScenes, indexIr } from './ir-model.ts'
import { diffIrFiles, runCli as runDiffCli } from '../diff-game-logic-ir.ts'
import { runCli as runVerifierCli } from '../verify-script-consistency.ts'
import type {
  BuildReportSuccess,
  CfgArm,
  CfgNode,
  EndingWitness,
  IrDiffResult,
  RawIrJump,
  FindingsReport,
  FixtureCase,
  FixtureEdge,
  GuideEdge,
  GuideMenu,
  GuideSection,
  GuideSectionNode,
  IrMenuRecord,
  Level,
  MenuKind,
  RawIrAssign,
  RawIrBinaryExpr,
  RawIrBody,
  RawIrDocument,
  RawIrExpr,
  RawIrGoto,
  RawIrIf,
  RawIrWhile,
  Rule,
} from './types.ts'

interface FixtureSpec {
  ir: RawIrDocument
  menus: GuideMenu[]
  sections: GuideSection[]
}

const HASH = (char: string): string => char.repeat(8)
const SHA = (char: string): string => char.repeat(64)

// ---- Builders -------------------------------------------------------------

export function irSnapshot(
  scenes: Record<string, unknown[]>,
  menus: IrMenuRecord[],
): RawIrDocument {
  const typedScenes = scenes as Record<string, RawIrBody>
  return {
    schemaVersion: 1,
    provenance: {
      appId: '324160',
      buildId: '6751983',
      depotId: '324163',
      scenePck: { file: 'SceneZH.pck', sha256: SHA('a') },
      includes: [{ file: '_CL_sys01.inc', sha256: SHA('b') }],
    },
    menus,
    scenes: typedScenes,
  }
}

export function menuEntry(
  scene: string,
  line: number,
  serials: number[],
  kind: MenuKind = 'SELMSG',
): IrMenuRecord {
  return { scene, line, kind, serials }
}

export function pageMenu({
  page = 1,
  parentId,
  scene,
  line,
  choices,
}: {
  page?: number
  parentId: string
  scene: string
  line: number
  choices: Array<{ nodeId: string; serial: number | string }>
}): GuideMenu {
  return {
    id: `${page}:${parentId}:${scene}:${line}`,
    scriptMenuId: `${scene}:${line}`,
    page,
    parentId,
    scene: `seen${scene}.ss`,
    sceneKey: scene,
    menuLine: line,
    role: 'live-choice',
    noteId: null,
    variantNoteId: null,
    variants: null,
    choices: choices.map((choice, index) => ({
      nodeId: choice.nodeId,
      serial: String(choice.serial).padStart(8, '0'),
      index,
      extra: false,
      textId: `menu.fixture.choice.${index}.text`,
      outcome: null,
    })),
  }
}

export function guideNode(
  id: string,
  kind = 'selection',
  extra: Partial<GuideSectionNode> = {},
): GuideSectionNode {
  return {
    id,
    kind,
    textId: `node.${id}.text`,
    anchors: [],
    jumps: [],
    clicks: { box: 0, line: 0 },
    page: 1,
    routeBadges: [],
    asideNoteIds: [],
    ...extra,
  }
}

export function sectionDoc(
  sectionId: string,
  nodes: GuideSectionNode[],
  edges: Array<Partial<GuideEdge> & { from: string; to: string }>,
  route = 'fixture',
): GuideSection {
  return {
    schemaVersion: 2,
    sectionId,
    route,
    titleId: `section.${sectionId}.title`,
    subtitle: null,
    sourcePages: [1],
    nodes,
    edges: edges.map((edge, index) => ({
      id: `e${index}`,
      ...edge,
      source: edge.source || 'fixture',
      kind: edge.kind || 'flow',
    })),
    subgraphs: [],
    externalJumps: [],
    dateMilestones: [],
  }
}

export function menuGraph(
  menu: GuideMenu,
  extraEdges: FixtureEdge[] = [],
): { nodes: GuideSectionNode[]; edges: FixtureEdge[] } {
  const nodes: GuideSectionNode[] = [guideNode(menu.parentId ?? '')]
  const edges: FixtureEdge[] = []
  for (const choice of menu.choices) {
    if (!choice.nodeId) continue
    nodes.push(guideNode(choice.nodeId, 'option'))
    edges.push({ id: `e${edges.length}`, from: menu.parentId ?? '', to: choice.nodeId })
  }
  return { nodes, edges: [...edges, ...extraEdges] }
}

function writeFixture({ ir, menus, sections }: FixtureSpec): {
  root: string
  dataRoot: string
  irPath: string
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clannad-ir-fixture-'))
  const dataRoot = path.join(root, 'data')
  const irPath = path.join(root, 'game-logic-ir.json')
  fs.mkdirSync(path.join(dataRoot, 'menus', 'pages'), { recursive: true })
  fs.mkdirSync(path.join(dataRoot, 'sections'), { recursive: true })
  fs.writeFileSync(irPath, `${JSON.stringify(ir, null, 2)}\n`)
  fs.writeFileSync(
    path.join(dataRoot, 'menus', 'pages', '1.json'),
    `${JSON.stringify({ schemaVersion: 2, page: 1, nodes: {}, menus, referencedMenus: [] }, null, 2)}\n`,
  )
  for (const section of sections) {
    const [route, name] = section.sectionId.split('/')
    const dir = path.join(dataRoot, 'sections', route)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(section, null, 2)}\n`)
  }
  return { root, dataRoot, irPath }
}

function cliReport(spec: FixtureSpec): {
  root: string
  dataRoot: string
  irPath: string
  code: number
  report: FindingsReport
} {
  const fixture = writeFixture(spec)
  const reportPath = path.join(fixture.root, 'cli-report.json')
  const code = runVerifierCli(['--ir', fixture.irPath, '--json', reportPath], { dataRoot: fixture.dataRoot })
  return {
    ...fixture,
    code,
    report: JSON.parse(fs.readFileSync(reportPath, 'utf8')) as FindingsReport,
  }
}

function diffOrThrow(baseline: string, candidate: string): IrDiffResult {
  const result = diffIrFiles(baseline, candidate)
  if ('error' in result) throw new Error(result.error)
  return result
}

function reportFor(spec: FixtureSpec & { section?: string | null }): {
  root: string
  dataRoot: string
  irPath: string
  built: BuildReportSuccess
} {
  const fixture = writeFixture(spec)
  const built = buildReport({
    ir: indexIr(spec.ir),
    irPath: fixture.irPath,
    dataRoot: fixture.dataRoot,
    section: spec.section,
  })
  if ('error' in built) throw new Error(built.error)
  return { ...fixture, built }
}

// ---- Assertions -----------------------------------------------------------

function check(failures: string[], condition: unknown, message: string): void {
  if (!condition) failures.push(message)
}

function hasFinding(
  report: FindingsReport,
  query: {
    level?: Level
    rule?: Rule
    code?: string
    nodeId?: string | null
    scene?: string
    line?: number | null
  },
): boolean {
  const { level, rule, code, nodeId, scene, line } = query
  return report.findings.some((finding) => {
    const witness = finding.witness as { code?: string } | null
    return (
      (!level || finding.level === level) &&
      (!rule || finding.rule === rule) &&
      (!code || witness?.code === code) &&
      (!nodeId || finding.nodeId === nodeId) &&
      (!scene || finding.scene === scene) &&
      (line == null || finding.line === line)
    )
  })
}

interface WitnessView {
  code?: string
  definition?: { line?: number }
  reachingDefinitions?: Array<{ line?: number }>
}

function witnessOf(finding: { witness: unknown }): WitnessView {
  return (finding.witness ?? {}) as WitnessView
}

function assertReportShape(failures: string[], report: FindingsReport): void {
  const keys = Object.keys(report).sort().join(',')
  check(
    failures,
    keys === 'counts,coverage,findings,irSha256,schemaVersion',
    `report keys must be exact §1.5 B (got ${keys})`,
  )
  check(failures, report.schemaVersion === 1, 'report.schemaVersion must be 1')
  check(failures, /^[0-9a-f]{64}$/.test(report.irSha256), 'report.irSha256 must be a sha256')
  check(
    failures,
    Object.keys(report.counts).sort().join(',') === 'error,evidenceGap,info,warn',
    'counts keys must be error/warn/evidenceGap/info',
  )
  check(
    failures,
    ['liveMenusMatched', 'liveMenusTotal', 'unmatched'].every((key) => key in report.coverage),
    'coverage must expose liveMenusMatched/liveMenusTotal/unmatched',
  )
  const rules = new Set([
    'MENU_BIJECTION',
    'UNREACHABLE_EDGE',
    'MISSING_GUIDE_EDGE',
    'INCOMPATIBLE_ENDING_MERGE',
    'POTENTIAL_DUPLICATE_ENDING',
    'CONDITION_REF',
  ])
  const levels = new Set(['ERROR', 'WARN', 'EVIDENCE_GAP', 'INFO'])
  let error = 0
  let warn = 0
  let gap = 0
  let info = 0
  for (const finding of report.findings) {
    check(
      failures,
      Object.keys(finding).sort().join(',') === 'level,line,message,nodeId,rule,scene,sectionId,witness',
      `finding keys must be exact (got ${Object.keys(finding).sort().join(',')})`,
    )
    check(failures, levels.has(finding.level), `invalid level ${finding.level}`)
    check(failures, rules.has(finding.rule), `invalid rule ${finding.rule}`)
    check(failures, typeof finding.message === 'string' && finding.message.length > 0, 'finding message required')
    check(failures, finding.witness && typeof finding.witness === 'object', 'finding witness required')
    if (finding.level === 'ERROR') error++
    else if (finding.level === 'WARN') warn++
    else if (finding.level === 'EVIDENCE_GAP') gap++
    else info++
  }
  check(failures, report.counts.error === error, 'counts.error must equal ERROR findings')
  check(failures, report.counts.warn === warn, 'counts.warn must equal WARN findings')
  check(failures, report.counts.evidenceGap === gap, 'counts.evidenceGap must equal EVIDENCE_GAP findings')
  check(failures, report.counts.info === info, 'counts.info must equal INFO findings')
}

// ---- Fixture 1: menus, fan-out, cross-scene successor ---------------------

export function fixtureTwoStep({
  mutateMenus,
  mutateEdges,
}: {
  mutateMenus?: (
    menus: GuideMenu[],
    context: { menuA: GuideMenu; menuB: GuideMenu; menuC: GuideMenu },
  ) => GuideMenu[]
  mutateEdges?: (edges: FixtureEdge[]) => FixtureEdge[]
} = {}) {
  const ir = irSnapshot(
    {
      1000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F10', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F10', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          20,
          [
            [20, ['==', 'F10', 1], [['jump', 22, '1001', 0]]],
            [24, ['==', 'F10', 2], [['jump', 26, '1002', 0]]],
          ],
          null,
        ],
        ['return', 30],
      ],
      1001: [
        ['label', 1, 'Z00'],
        ['menu', 40, 'SELMSG', [300, 400]],
        [
          'if',
          41,
          [
            [41, ['==', 'F1089', 0], [['nar', 42, 42, 7001, 7001, 1, HASH('1')]]],
            [44, ['==', 'F1089', 1], [['nar', 45, 45, 7002, 7002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 50],
      ],
      1002: [
        ['label', 1, 'Z00'],
        ['menu', 50, 'SELMSG', [500, 600]],
        [
          'if',
          51,
          [
            [51, ['==', 'F1089', 0], [['nar', 52, 52, 7003, 7003, 1, HASH('3')]]],
            [54, ['==', 'F1089', 1], [['nar', 55, 55, 7004, 7004, 1, HASH('4')]]],
          ],
          null,
        ],
        ['return', 60],
      ],
    },
    [menuEntry('1000', 10, [100, 200]), menuEntry('1001', 40, [300, 400]), menuEntry('1002', 50, [500, 600])],
  )
  const menuA = pageMenu({
    parentId: 'p1_box_0_0',
    scene: '1000',
    line: 10,
    choices: [
      { nodeId: 'p1_box_1_0', serial: 100 },
      { nodeId: 'p1_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'p2_box_0_0',
    scene: '1001',
    line: 40,
    choices: [
      { nodeId: 'p2_box_1_0', serial: 300 },
      { nodeId: 'p2_box_1_1', serial: 400 },
    ],
  })
  const menuC = pageMenu({
    parentId: 'p3_box_0_0',
    scene: '1002',
    line: 50,
    choices: [
      { nodeId: 'p3_box_1_0', serial: 500 },
      { nodeId: 'p3_box_1_1', serial: 600 },
    ],
  })
  const a = menuGraph(menuA)
  const b = menuGraph(menuB)
  const c = menuGraph(menuC)
  const nodes = [...a.nodes, ...b.nodes, ...c.nodes]
  let edges: FixtureEdge[] = [
    ...a.edges,
    ...b.edges,
    ...c.edges,
    { from: 'p1_box_1_0', to: 'p2_box_0_0' },
    { from: 'p1_box_1_1', to: 'p3_box_0_0' },
  ]
  if (mutateEdges) edges = mutateEdges(edges)
  let menus = [menuA, menuB, menuC]
  if (mutateMenus) menus = mutateMenus(menus, { menuA, menuB, menuC })
  return {
    ir,
    menus,
    sections: [sectionDoc('fixture/two-step', nodes, edges)],
  }
}

export function fixturePostMenuDispatch({
  opaque = false,
  dropEdge = null,
}: { opaque?: boolean; dropEdge?: 'c0' | 'c1' | null } = {}) {
  const ir = irSnapshot(
    {
      1200: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        ...(opaque ? [['opaque', 11, 'system-dialog', { reads: [], writes: [] }]] : []),
        ['assign', 12, 'F10', '=', ['+', 'F1089', 1]],
        ['if', 14, [[14, ['==', 'F1089', 1], [['assign', 13, 'F10', '=', 3]]]], null],
        [
          'if',
          20,
          [
            [20, ['==', 'F10', 1], [['jump', 22, '1201', 0]]],
            [24, ['==', 'F10', 3], [['jump', 26, '1202', 0]]],
          ],
          null,
        ],
        ['return', 30],
      ],
      1201: [
        ['label', 1, 'Z00'],
        ['menu', 40, 'SELMSG', [300, 400]],
        ['if', 41, [[41, ['==', 'F1089', 0], [['nar', 42, 42, 7001, 7001, 1, HASH('1')]]]], null],
        ['return', 50],
      ],
      1202: [
        ['label', 1, 'Z00'],
        ['menu', 50, 'SELMSG', [500, 600]],
        ['if', 51, [[51, ['==', 'F1089', 0], [['nar', 52, 52, 7002, 7002, 1, HASH('2')]]]], null],
        ['return', 60],
      ],
    },
    [menuEntry('1200', 10, [100, 200]), menuEntry('1201', 40, [300, 400]), menuEntry('1202', 50, [500, 600])],
  )
  const menuA = pageMenu({
    parentId: 'p9_box_0_0',
    scene: '1200',
    line: 10,
    choices: [
      { nodeId: 'p9_box_1_0', serial: 100 },
      { nodeId: 'p9_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'p9_box_2_0',
    scene: '1201',
    line: 40,
    choices: [
      { nodeId: 'p9_box_3_0', serial: 300 },
      { nodeId: 'p9_box_3_1', serial: 400 },
    ],
  })
  const menuC = pageMenu({
    parentId: 'p9_box_4_0',
    scene: '1202',
    line: 50,
    choices: [
      { nodeId: 'p9_box_5_0', serial: 500 },
      { nodeId: 'p9_box_5_1', serial: 600 },
    ],
  })
  const a = menuGraph(menuA)
  const b = menuGraph(menuB)
  const c = menuGraph(menuC)
  let edges = [
    ...a.edges,
    ...b.edges,
    ...c.edges,
    { from: 'p9_box_1_0', to: 'p9_box_2_0' },
    { from: 'p9_box_1_1', to: 'p9_box_4_0' },
  ]
  if (dropEdge === 'c0') edges = edges.filter((edge) => !(edge.from === 'p9_box_1_0' && edge.to === 'p9_box_2_0'))
  if (dropEdge === 'c1') edges = edges.filter((edge) => !(edge.from === 'p9_box_1_1' && edge.to === 'p9_box_4_0'))
  const condition = guideNode('p9_box_6_0', 'condition', {
    conditionRef: { sectionId: 'fixture/post-menu', nodeId: 'p9_box_1_1' },
  })
  return {
    ir,
    menus: [menuA, menuB, menuC],
    sections: [sectionDoc('fixture/post-menu', [...a.nodes, ...b.nodes, ...c.nodes, condition], edges)],
  }
}

function casePostMenuDispatch() {
  const failures: string[] = []
  const positive = reportFor(fixturePostMenuDispatch()).built.report
  check(failures, positive.counts.error === 0, 'post-menu dispatch fixture must have 0 ERROR')
  check(failures, positive.coverage.liveMenusMatched === 3, 'post-menu coverage must match all menus')
  check(
    failures,
    !hasFinding(positive, { code: 'SUCCESSOR_UNSUPPORTED_WITNESS' }),
    'selection-dependent assignment and opposite-branch overwrite must be executed before dispatch',
  )
  const consumed = positive.findings.find(
    (finding) => witnessOf(finding).code === 'REF_CHOICE_VALUE_CONSUMED' && finding.nodeId === 'p9_box_6_0',
  )
  check(failures, Boolean(consumed), 'overwritten F10=3 must be proven consumed for choice 1')
  const consumedWitness = consumed ? witnessOf(consumed) : null
  check(failures, consumedWitness?.definition?.line === 13, 'consumed definition must be the overwrite at line 13')
  check(
    failures,
    (consumedWitness?.reachingDefinitions || []).some((definition) => definition.line === 13),
    'reaching definitions must include the overwrite (def-use id keys)',
  )

  for (const dropEdge of ['c0', 'c1'] as const) {
    const missing = reportFor(fixturePostMenuDispatch({ dropEdge })).built.report
    check(
      failures,
      hasFinding(missing, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE', code: 'MISSING_FEASIBLE_SUCCESSOR' }),
      `missing ${dropEdge} successor must be rejected from actual post-menu state`,
    )
  }

  const opaque = reportFor(fixturePostMenuDispatch({ opaque: true })).built.report
  check(failures, opaque.counts.error === 0, 'opaque post-menu boundary must not create a false ERROR')
  check(
    failures,
    hasFinding(opaque, { level: 'EVIDENCE_GAP', code: 'SUCCESSOR_UNSUPPORTED_WITNESS' }),
    'opaque post-menu boundary must leave an evidence gap',
  )
  check(
    failures,
    !hasFinding(opaque, { code: 'REF_CHOICE_VALUE_CONSUMED' }),
    'opaque post-menu boundary must not affirm choice-value consumption',
  )

  const cliMissing = cliReport(fixturePostMenuDispatch({ dropEdge: 'c0' }))
  check(failures, cliMissing.code === 1, 'CLI must exit 1 for post-menu missing successor')
  check(
    failures,
    cliMissing.report.findings.some(
      (finding) => finding.level === 'ERROR' && finding.rule === 'MISSING_GUIDE_EDGE',
    ),
    'CLI report must contain the post-menu missing-edge finding',
  )
  const cliOpaque = cliReport(fixturePostMenuDispatch({ opaque: true }))
  check(failures, cliOpaque.code === 0, 'opaque post-menu gap must keep CLI exit 0')
  check(
    failures,
    cliOpaque.report.findings.some((finding) => witnessOf(finding).code === 'SUCCESSOR_UNSUPPORTED_WITNESS'),
    'CLI report must retain the opaque evidence gap',
  )
  return { name: 'post-menu dispatch state and opaque boundary', failures }
}

export function fixtureUnreachableConsumption() {
  const ir = irSnapshot(
    {
      1300: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F70', '=', 1], ['assign', 13, 'F71', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F70', '=', 2], ['assign', 16, 'F71', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          20,
          [
            [20, ['==', 'F71', 2], [['if', 30, [[30, ['==', 'F70', 1], [['nar', 31, 31, 9001, 9001, 1, HASH('1')], ['return', 40]]]], null]]],
            [22, ['==', 'F71', 3], [['return', 41]]],
          ],
          null,
        ],
        ['return', 50],
      ],
    },
    [menuEntry('1300', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'pa_box_0_0',
    scene: '1300',
    line: 10,
    choices: [
      { nodeId: 'pa_box_1_0', serial: 100 },
      { nodeId: 'pa_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const condition = guideNode('pa_box_2_0', 'condition', {
    conditionRef: { sectionId: 'fixture/unreachable', nodeId: 'pa_box_1_0' },
  })
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/unreachable', [...graph.nodes, condition], graph.edges)],
  }
}

function caseUnreachableConsumption() {
  const failures: string[] = []
  const report = reportFor(fixtureUnreachableConsumption()).built.report
  check(
    failures,
    !hasFinding(report, { code: 'REF_CHOICE_VALUE_CONSUMED' }),
    'guard under the opposite F71 branch must not count as consumed',
  )
  check(
    failures,
    hasFinding(report, { level: 'EVIDENCE_GAP', rule: 'CONDITION_REF', code: 'REF_CHOICE_OUTCOME_UNPROVEN' }),
    'unreachable consumption must remain an evidence gap',
  )
  check(failures, report.counts.error === 0, 'unreachable consumption is a gap, not an ERROR')
  const cli = cliReport(fixtureUnreachableConsumption())
  check(failures, cli.code === 0, 'unreachable consumption must keep CLI exit 0')
  check(
    failures,
    cli.report.findings.some((finding) => witnessOf(finding).code === 'REF_CHOICE_OUTCOME_UNPROVEN'),
    'CLI report must retain the unreachable-consumption gap',
  )
  return { name: 'def-use rejects unreachable guard consumption', failures }
}

export function fixtureEndingWitness({ witness }: { witness: EndingWitness }) {
  const ir = irSnapshot(
    {
      1400: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F80', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F80', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          20,
          [
            [
              20,
              ['==', 'F80', 1],
              [['nar', 21, 21, 8001, 8001, 1, HASH('a')], ['bg', 21, HASH('1')], ['returnmenu', 40]],
            ],
            [
              24,
              ['==', 'F80', 2],
              [['nar', 25, 25, 8002, 8002, 1, HASH('b')], ['bg', 25, HASH('2')], ['returnmenu', 40]],
            ],
          ],
          null,
        ],
      ],
    },
    [menuEntry('1400', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'pb_box_0_0',
    scene: '1400',
    line: 10,
    choices: [
      { nodeId: 'pb_box_1_0', serial: 100 },
      { nodeId: 'pb_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu, [{ from: 'pb_box_1_0', to: 'pb_box_2_0', endingWitness: witness }])
  const nodes = [...graph.nodes, guideNode('pb_box_2_0', 'quit')]
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/ending-witness', nodes, graph.edges)],
  }
}

function caseEndingWitness() {
  const failures: string[] = []
  const good = reportFor(
    fixtureEndingWitness({
      witness: { scene: 'seen1400.ss', line: 21, serial: '00008001', asset: HASH('1') },
    }),
  ).built.report
  check(
    failures,
    hasFinding(good, { level: 'INFO', code: 'ENDING_WITNESS_VERIFIED' }),
    'reachable guarded ending witness must verify',
  )
  check(failures, good.counts.error === 0, 'reachable ending witness must not error')

  const opposite = reportFor(
    fixtureEndingWitness({
      witness: { scene: 'seen1400.ss', line: 25, serial: '00008002', asset: HASH('2') },
    }),
  ).built.report
  check(
    failures,
    hasFinding(opposite, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE', code: 'ENDING_WITNESS_MISMATCH' }),
    'guarded intraterminal alternative behind the opposite F80 value must be rejected',
  )

  const wrongScene = reportFor(
    fixtureEndingWitness({
      witness: { scene: 'seen9999.ss', line: 21, serial: '00008001', asset: HASH('1') },
    }),
  ).built.report
  check(
    failures,
    hasFinding(wrongScene, { level: 'ERROR', code: 'ENDING_WITNESS_MISMATCH' }),
    'same line/serial/asset in a different scene must be rejected',
  )
  check(
    failures,
    !hasFinding(wrongScene, { code: 'ENDING_WITNESS_VERIFIED' }),
    'wrong-scene witness must not verify',
  )

  const wrongAsset = reportFor(
    fixtureEndingWitness({
      witness: { scene: 'seen1400.ss', line: 21, serial: '00008001', asset: HASH('9') },
    }),
  ).built.report
  check(
    failures,
    hasFinding(wrongAsset, { level: 'ERROR', code: 'ENDING_WITNESS_MISMATCH' }),
    'wrong asset at the same line/serial must be rejected',
  )

  const lineOnly = reportFor(
    fixtureEndingWitness({ witness: { scene: 'seen1400.ss', line: 21 } }),
  ).built.report
  check(
    failures,
    hasFinding(lineOnly, { level: 'EVIDENCE_GAP', code: 'ENDING_WITNESS_UNRESOLVED' }),
    'line-only ending witness must stay unresolved without serial or asset',
  )
  check(failures, !hasFinding(lineOnly, { code: 'ENDING_WITNESS_VERIFIED' }), 'line-only witness must not verify')

  const cliWrongScene = cliReport(
    fixtureEndingWitness({ witness: { scene: 'seen9999.ss', line: 21, serial: '00008001', asset: HASH('1') } }),
  )
  check(failures, cliWrongScene.code === 1, 'CLI must exit 1 for a wrong-scene ending witness')
  check(
    failures,
    cliWrongScene.report.findings.some((finding) => witnessOf(finding).code === 'ENDING_WITNESS_MISMATCH'),
    'CLI report must contain the wrong-scene ending mismatch',
  )
  return { name: 'ending witness scene/guard reachability', failures }
}

export function fixtureCallerWitness({
  mode = 'farcall',
}: {
  mode?: 'farcall' | 'jump'
}) {
  const arm =
    mode === 'farcall'
      ? [
          ['farcall', 12, '1501', 0],
          ['nar', 30, 30, 8100, 8100, 1, HASH('c')],
          ['bg', 30, HASH('3')],
          ['returnmenu', 40],
        ]
      : [['jump', 12, '1502', 0]]
  const ir = irSnapshot(
    {
      1500: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        ['if', 11, [[11, ['==', 'F1089', 0], arm], [14, ['==', 'F1089', 1], [['returnmenu', 40]]]], null],
      ],
      1501: [['label', 1, 'Z00'], ['nar', 5, 5, 8050, 8050, 1, HASH('d')], ['return', 6]],
      1502: [['label', 1, 'Z00'], ['nar', 5, 5, 8051, 8051, 1, HASH('e')], ['return', 6]],
    },
    [menuEntry('1500', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'pc_box_0_0',
    scene: '1500',
    line: 10,
    choices: [
      { nodeId: 'pc_box_1_0', serial: 100 },
      { nodeId: 'pc_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu, [
    {
      from: 'pc_box_1_0',
      to: 'pc_box_2_0',
      endingWitness: { scene: 'seen1500.ss', line: 30, serial: '00008100', asset: HASH('3') },
    },
  ])
  const nodes = [...graph.nodes, guideNode('pc_box_2_0', 'quit')]
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/caller-witness', nodes, graph.edges)],
  }
}

function caseCallerAndUnknownReturn() {
  const failures: string[] = []
  const caller = reportFor(fixtureCallerWitness({ mode: 'farcall' })).built.report
  check(
    failures,
    hasFinding(caller, { level: 'INFO', code: 'ENDING_WITNESS_VERIFIED' }),
    'proven local FARCALL continuation must verify a caller-side ending witness',
  )
  check(failures, caller.counts.error === 0, 'caller continuation must not error')

  const unknown = reportFor(fixtureCallerWitness({ mode: 'jump' })).built.report
  check(
    failures,
    hasFinding(unknown, { level: 'EVIDENCE_GAP', code: 'ENDING_WITNESS_UNRESOLVED' }),
    'unframed RETURN to an unknown caller must leave an evidence gap',
  )
  check(
    failures,
    !hasFinding(unknown, { level: 'ERROR', code: 'ENDING_WITNESS_MISMATCH' }),
    'unframed RETURN must not be reported as a mismatch',
  )
  const cli = cliReport(fixtureCallerWitness({ mode: 'jump' }))
  check(failures, cli.code === 0, 'unknown-origin return must keep CLI exit 0')
  check(
    failures,
    cli.report.findings.some((finding) => witnessOf(finding).code === 'ENDING_WITNESS_UNRESOLVED'),
    'CLI report must retain the unknown-origin return gap',
  )
  return { name: 'FARCALL caller continuation and unknown-origin return', failures }
}

export function fixtureExplicitJumpEntry({ swap = false }: { swap?: boolean } = {}) {
  const ir = irSnapshot(
    {
      1600: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, '1601', 1]]],
            [14, ['==', 'F1089', 1], [['jump', 15, '1601', 0]]],
          ],
          null,
        ],
      ],
      1601: [
        ['label', 1, 'Z00'],
        ['menu', 20, 'SELMSG', [300, 400]],
        ['if', 21, [[21, ['==', 'F1089', 0], [['return', 22]]]], null],
        ['return', 23],
        ['label', 30, 'Z01'],
        ['menu', 40, 'SELMSG', [500, 600]],
        ['if', 41, [[41, ['==', 'F1089', 0], [['return', 42]]]], null],
        ['return', 43],
      ],
    },
    [menuEntry('1600', 10, [100, 200]), menuEntry('1601', 20, [300, 400]), menuEntry('1601', 40, [500, 600])],
  )
  const menuA = pageMenu({
    parentId: 'pd_box_0_0',
    scene: '1600',
    line: 10,
    choices: [
      { nodeId: 'pd_box_1_0', serial: 100 },
      { nodeId: 'pd_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'pd_box_2_0',
    scene: '1601',
    line: 20,
    choices: [
      { nodeId: 'pd_box_3_0', serial: 300 },
      { nodeId: 'pd_box_3_1', serial: 400 },
    ],
  })
  const menuC = pageMenu({
    parentId: 'pd_box_4_0',
    scene: '1601',
    line: 40,
    choices: [
      { nodeId: 'pd_box_5_0', serial: 500 },
      { nodeId: 'pd_box_5_1', serial: 600 },
    ],
  })
  const a = menuGraph(menuA)
  const b = menuGraph(menuB)
  const c = menuGraph(menuC)
  const edges = [
    ...a.edges,
    ...b.edges,
    ...c.edges,
    swap
      ? { from: 'pd_box_1_0', to: 'pd_box_2_0' }
      : { from: 'pd_box_1_0', to: 'pd_box_4_0' },
    swap
      ? { from: 'pd_box_1_1', to: 'pd_box_4_0' }
      : { from: 'pd_box_1_1', to: 'pd_box_2_0' },
  ]
  return {
    ir,
    menus: [menuA, menuB, menuC],
    sections: [sectionDoc('fixture/jump-entry', [...a.nodes, ...b.nodes, ...c.nodes], edges)],
  }
}

function caseExplicitJumpEntry() {
  const failures: string[] = []
  const positive = reportFor(fixtureExplicitJumpEntry()).built.report
  check(failures, positive.counts.error === 0, 'explicit jump entry fixture must have 0 ERROR')
  check(failures, positive.coverage.liveMenusMatched === 3, 'explicit jump entry coverage must match all menus')
  check(
    failures,
    !hasFinding(positive, { code: 'SUCCESSOR_UNSUPPORTED_WITNESS' }),
    'explicit Z01 entry must reach the second menu, not the scene entry menu',
  )
  const swapped = reportFor(fixtureExplicitJumpEntry({ swap: true })).built.report
  check(
    failures,
    hasFinding(swapped, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE', code: 'MISSING_FEASIBLE_SUCCESSOR' }),
    'swapped guide edges must be rejected because entry Z01 selects the other menu',
  )

  // Real committed case: seen0421.ss:519 JUMP(seen7500,01); seen7500 Z00:7
  // reaches menu 626 while Z01:795 reaches menu 1243.
  const real = JSON.parse(
    fs.readFileSync(new URL('../../data/provenance/game-logic-ir.json', import.meta.url), 'utf8'),
  ) as RawIrDocument
  const findJump = (body: RawIrBody | null | undefined): RawIrJump | null => {
    for (const statement of body || []) {
      if (statement[0] === 'jump' && statement[1] === 519) return statement
      if (statement[0] === 'if') {
        for (const arm of statement[2]) {
          const found = findJump(arm[2])
          if (found) return found
        }
        const found = findJump(statement[3])
        if (found) return found
      }
    }
    return null
  }
  const jump = findJump(real.scenes['0421'])
  check(failures, Boolean(jump), 'real seen0421 jump at line 519 must exist')
  check(failures, jump?.[2] === '7500' && jump?.[3] === 1, 'real jump must carry explicit seen7500 entry 01')
  const target: RawIrBody = real.scenes['7500'] || []
  check(
    failures,
    target.some((statement) => statement[0] === 'label' && statement[1] === 7 && statement[2] === 'Z00'),
    'real seen7500 Z00 label must be at line 7',
  )
  check(
    failures,
    target.some((statement) => statement[0] === 'label' && statement[1] === 795 && statement[2] === 'Z01'),
    'real seen7500 Z01 label must be at line 795',
  )
  check(
    failures,
    real.menus.some((menu) => menu.scene === '7500' && menu.line === 626),
    'real seen7500 must expose the Z00 menu at line 626',
  )
  check(
    failures,
    real.menus.some((menu) => menu.scene === '7500' && menu.line === 1243),
    'real seen7500 must expose the Z01 menu at line 1243',
  )
  const adapted = buildIrScenes(indexIr(real)).get('7500')
  if (!adapted) throw new Error('real seen7500 must be parseable')
  const menuLineFrom = (label: string): number | null => {
    let id: number | null | undefined = adapted.cfg.labels.get(label)
    let steps = 0
    while (id != null && steps++ < 200) {
      const node: CfgNode | undefined = adapted.cfg.nodes[id]
      if (!node) return null
      if (node.kind === 'menu') return node.line
      if (node.kind === 'if') {
        const arm: CfgArm | undefined = node.arms?.[0]
        id = arm?.entry ?? node.after ?? null
        continue
      }
      if (node.kind === 'return' || node.kind === 'title-menu') return null
      id = node.succ?.[0] ?? null
    }
    return null
  }
  check(failures, menuLineFrom('Z00') === 626, 'real Z00 CFG entry must reach menu 626')
  check(failures, menuLineFrom('Z01') === 1243, 'real Z01 CFG entry must reach menu 1243')
  return { name: 'explicit JUMP entry through CFG (real seen0421/7500)', failures }
}

function structureFixtureBody({ mutated = null }: { mutated?: string | null } = {}): RawIrBody {
  const base: RawIrBody = [
    ['label', 1, 'Z00'],
    ['assign', 2, 'F50', '=', 1],
    ['goto', 3, 'L'],
    ['while', 8, ['<', 'F53', 3], [['assign', 9, 'F53', '+=', 1]]],
    ['label', 5, 'L'],
    ['assign', 6, 'F52', '=', 1],
    ['return', 30],
  ]
  if (!mutated) return base
  const body = structuredClone(base)
  if (mutated === 'assign') (body[1] as RawIrAssign)[4] = 2
  else if (mutated === 'goto') (body[2] as RawIrGoto)[2] = 'M'
  else if (mutated === 'while') (body[3] as RawIrWhile)[2] = 4
  else if (mutated === 'branch') {
    return [
      ['label', 1, 'Z00'],
      ['assign', 2, 'F50', '=', 1],
      ['if', 5, [[5, ['==', 'F50', 1], [['assign', 6, 'F52', '=', 1]]]], null],
      ['assign', 7, 'F51', '=', 1],
      ['return', 30],
    ] as RawIrBody
  }
  return body
}

function caseDiffStructure() {
  const failures: string[] = []
  const fixture = writeFixture({ ir: irSnapshot({ 4000: structureFixtureBody() }, []), menus: [], sections: [] })
  const changes: Record<string, { target: string; diff: IrDiffResult }> = {}
  for (const mutated of ['assign', 'goto', 'while', 'branch']) {
    const target = path.join(fixture.root, `changed-${mutated}.json`)
    fs.writeFileSync(target, `${JSON.stringify(irSnapshot({ 4000: structureFixtureBody({ mutated }) }, []), null, 2)}\n`)
    changes[mutated] = { target, diff: diffOrThrow(fixture.irPath, target) }
  }
  check(failures, changes.assign.diff.summary.assignments.changed === 1, 'assignment RHS change must be detected')
  check(failures, changes.assign.diff.summary.scenes.changed === 1, 'assignment RHS change must alter the scene digest')
  check(failures, changes.goto.diff.summary.gotos.changed === 1, 'goto target change must be detected')
  check(failures, changes.while.diff.summary.whiles.changed === 1, 'while guard change must be detected')
  check(
    failures,
    changes.branch.diff.summary.assignments.added >= 1 && changes.branch.diff.summary.assignments.removed >= 1,
    'moving an assignment between branches at equal counts must be detected',
  )
  check(failures, changes.branch.diff.summary.scenes.changed === 1, 'branch membership change must alter the scene digest')
  check(failures, runDiffCli([fixture.irPath, fixture.irPath]) === 0, 'identical IR diff must exit 0')
  check(
    failures,
    runDiffCli([fixture.irPath, changes.assign.target]) === 1,
    'assignment RHS diff must exit 1',
  )
  return { name: 'IR diff assignment/goto/while/branch structure', failures }
}

function caseTwoStep() {
  const failures: string[] = []
  const positive = reportFor(fixtureTwoStep()).built
  assertReportShape(failures, positive.report)
  const good = positive.report
  check(failures, good.counts.error === 0, `positive flow must have 0 ERROR (got ${good.counts.error})`)
  check(failures, good.coverage.liveMenusMatched === 3, 'positive flow must match all 3 live menus')
  check(
    failures,
    !hasFinding(good, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE' }),
    'positive cross-scene flow must not report a missing guide edge',
  )
  check(
    failures,
    !hasFinding(good, { code: 'SUCCESSOR_UNSUPPORTED_WITNESS' }),
    'cross-scene F10 written in 1000 must be carried into 1001, not reported unsupported',
  )

  // Menu serial mutation.
  const serial = reportFor(
    fixtureTwoStep({
      mutateMenus: (menus, { menuA }) => {
        const clone = structuredClone(menuA)
        clone.choices[0].serial = '00000999'
        return [clone, menus[1], menus[2]]
      },
    }),
  ).built.report
  check(
    failures,
    hasFinding(serial, { level: 'ERROR', rule: 'MENU_BIJECTION', nodeId: null }),
    'mutated guide serial must be rejected by menu bijection',
  )
  check(failures, serial.coverage.liveMenusMatched === 2, 'mutated serial must reduce exact coverage to 2/3')

  // Fan-out mutation.
  const fanout = reportFor(
    fixtureTwoStep({
      mutateEdges: (edges) => edges.filter((edge) => !(edge.from === 'p1_box_0_0' && edge.to === 'p1_box_1_1')),
    }),
  ).built.report
  check(
    failures,
    hasFinding(fanout, { level: 'ERROR', rule: 'MENU_BIJECTION', code: 'MENU_CHOICE_NOT_FANOUT' }),
    'serial-chained / missing sibling edge must be rejected',
  )

  // Missing guide edge.
  const missing = reportFor(
    fixtureTwoStep({
      mutateEdges: (edges) => edges.filter((edge) => !(edge.from === 'p1_box_1_0' && edge.to === 'p2_box_0_0')),
    }),
  ).built.report
  check(
    failures,
    hasFinding(missing, { level: 'ERROR', rule: 'MISSING_GUIDE_EDGE', code: 'MISSING_FEASIBLE_SUCCESSOR' }),
    'feasible cross-scene successor absent from the guide must be rejected',
  )
  return { name: 'menu bijection, fan-out and cross-scene successor', failures }
}

// ---- Fixture 2: guard makes a guide edge unreachable ----------------------

export function fixtureGuardInfeasible({ wrongEdge }: { wrongEdge: boolean }) {
  const ir = irSnapshot(
    {
      1100: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F10', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F10', '=', 2]]],
          ],
          null,
        ],
        ['if', 20, [[20, ['==', 'F10', 2], [['menu', 30, 'SELMSG', [700, 800]]]]], null],
        ['returnmenu', 40],
      ],
    },
    [menuEntry('1100', 10, [100, 200]), menuEntry('1100', 30, [700, 800])],
  )
  const menuA = pageMenu({
    parentId: 'p4_box_0_0',
    scene: '1100',
    line: 10,
    choices: [
      { nodeId: 'p4_box_1_0', serial: 100 },
      { nodeId: 'p4_box_1_1', serial: 200 },
    ],
  })
  const menuD = pageMenu({
    parentId: 'p4_box_2_0',
    scene: '1100',
    line: 30,
    choices: [
      { nodeId: 'p4_box_3_0', serial: 700 },
      { nodeId: 'p4_box_3_1', serial: 800 },
    ],
  })
  const a = menuGraph(menuA)
  const d = menuGraph(menuD)
  const edges = [...a.edges, ...d.edges, { from: 'p4_box_1_1', to: 'p4_box_2_0' }]
  if (wrongEdge) edges.push({ from: 'p4_box_1_0', to: 'p4_box_2_0' })
  return {
    ir,
    menus: [menuA, menuD],
    sections: [sectionDoc('fixture/guard-infeasible', [...a.nodes, ...d.nodes], edges)],
  }
}

function caseGuardInfeasible() {
  const failures: string[] = []
  const positive = reportFor(fixtureGuardInfeasible({ wrongEdge: false })).built.report
  check(failures, positive.counts.error === 0, 'positive guarded flow must have 0 ERROR')
  const negative = reportFor(fixtureGuardInfeasible({ wrongEdge: true })).built.report
  check(
    failures,
    hasFinding(negative, { level: 'ERROR', rule: 'UNREACHABLE_EDGE', code: 'GUIDE_EDGE_INFEASIBLE' }),
    'guide edge under the opposite guard value must be rejected as unreachable',
  )
  return { name: 'guard-infeasible guide edge', failures }
}

// ---- Fixture 3: staged and equivalent ending merges -----------------------

export function fixtureEnding({
  variant,
  split = false,
}: {
  variant: 'same' | 'early' | 'monologue' | 'bg'
  split?: boolean
}) {
  // Every variant starts from the same menu and ends in one identifiable
  // closing scene (2003 for "early", 2000 otherwise).
  const arm = ({
    nar,
    bg,
    variance,
  }: {
    nar?: { line: number; serial: number; hash: string } | null
    bg?: { line: number; hash: string } | null
    variance?: { earlyJump?: string; endJump?: string } | null
  }): RawIrBody => {
    const body: RawIrBody = []
    if (variance?.earlyJump) body.push(['jump', 20, variance.earlyJump, 0])
    if (nar) body.push(['nar', nar.line, nar.line, nar.serial, nar.serial, 1, nar.hash])
    if (bg) body.push(['bg', bg.line, bg.hash])
    if (variance?.endJump) body.push(['jump', 30, variance.endJump, 0])
    if (!variance?.earlyJump && !variance?.endJump) body.push(['returnmenu', 40])
    return body
  }
  const closing = {
    nar: { line: 31, serial: 9001, hash: HASH('a') },
    bg: { line: 33, hash: HASH('b') },
  }
  const earlyA = { line: 12, serial: 8001, hash: HASH('e') }
  const earlyB = { line: 14, serial: 8002, hash: HASH('f') }
  const monoA = { line: 12, serial: 9101, hash: HASH('c') }
  const monoB = { line: 14, serial: 9102, hash: HASH('d') }
  let scenes: Record<string, RawIrBody>
  if (variant === 'early') {
    scenes = {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], arm({ variance: { earlyJump: '2001' } })],
            [14, ['==', 'F1089', 1], arm({ variance: { earlyJump: '2002' } })],
          ],
          null,
        ],
      ],
      2001: [['label', 1, 'Z00'], ['nar', 12, 12, earlyA.serial, earlyA.serial, 1, earlyA.hash], ['jump', 13, '2003', 0]],
      2002: [['label', 1, 'Z00'], ['nar', 14, 14, earlyB.serial, earlyB.serial, 1, earlyB.hash], ['jump', 15, '2003', 0]],
      2003: [
        ['label', 1, 'Z00'],
        ['nar', closing.nar.line, closing.nar.line, closing.nar.serial, closing.nar.serial, 1, closing.nar.hash],
        ['bg', closing.bg.line, closing.bg.hash],
        ['returnmenu', 40],
      ],
    }
  } else {
    const arm0 = arm({
      nar: variant === 'monologue' ? monoA : closing.nar,
      bg: variant === 'bg' ? { line: 34, hash: HASH('9') } : closing.bg,
    })
    const arm1 = arm({
      nar: variant === 'monologue' ? monoB : closing.nar,
      bg: variant === 'bg' ? { line: 36, hash: HASH('8') } : closing.bg,
    })
    scenes = {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        ['if', 11, [[11, ['==', 'F1089', 0], arm0], [14, ['==', 'F1089', 1], arm1]], null],
      ],
    }
  }
  const ir = irSnapshot(scenes, [menuEntry('2000', 10, [100, 200])])
  const menu = pageMenu({
    parentId: 'p5_box_0_0',
    scene: '2000',
    line: 10,
    choices: [
      { nodeId: 'p5_box_1_0', serial: 100 },
      { nodeId: 'p5_box_1_1', serial: 200 },
    ],
  })
  const quits = split
    ? [
        { nodeId: 'p5_box_2_0', kind: 'quit' },
        { nodeId: 'p5_box_2_1', kind: 'quit' },
      ]
    : [{ nodeId: 'p5_box_2_0', kind: 'quit' }]
  const edges = [
    { from: 'p5_box_1_0', to: quits[0].nodeId },
    { from: 'p5_box_1_1', to: (split ? quits[1] : quits[0]).nodeId },
  ]
  const graph = menuGraph(menu, edges)
  const nodes = [...graph.nodes, ...quits.map((quit) => guideNode(quit.nodeId, quit.kind))]
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/ending', nodes, graph.edges)],
  }
}

export function fixtureDuplicateEnding({ distinct = false }: { distinct?: boolean } = {}) {
  const closing = (bgHash: string): RawIrBody => [
    ['label', 1, 'Z00'],
    ['nar', 31, 31, 9001, 9001, 1, HASH('a')],
    ['bg', 33, bgHash],
    ['returnmenu', 40],
  ]
  const ir = irSnapshot(
    {
      2000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, '2010', 0]]],
            [14, ['==', 'F1089', 1], [['jump', 15, '2010', 0]]],
          ],
          null,
        ],
      ],
      2100: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [300, 400]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, distinct ? '2020' : '2010', 0]]],
            [14, ['==', 'F1089', 1], [['jump', 15, distinct ? '2020' : '2010', 0]]],
          ],
          null,
        ],
      ],
      2010: closing(HASH('b')),
      ...(distinct ? { 2020: closing(HASH('c')) } : {}),
    },
    [menuEntry('2000', 10, [100, 200]), menuEntry('2100', 10, [300, 400])],
  )
  const menuA = pageMenu({
    parentId: 'p8_box_0_0',
    scene: '2000',
    line: 10,
    choices: [
      { nodeId: 'p8_box_1_0', serial: 100 },
      { nodeId: 'p8_box_1_1', serial: 200 },
    ],
  })
  const menuB = pageMenu({
    parentId: 'p8_box_2_0',
    scene: '2100',
    line: 10,
    choices: [
      { nodeId: 'p8_box_3_0', serial: 300 },
      { nodeId: 'p8_box_3_1', serial: 400 },
    ],
  })
  const a = menuGraph(menuA, [
    { from: 'p8_box_1_0', to: 'p8_box_4_0' },
    { from: 'p8_box_1_1', to: 'p8_box_4_0' },
  ])
  const b = menuGraph(menuB, [
    { from: 'p8_box_3_0', to: 'p8_box_5_0' },
    { from: 'p8_box_3_1', to: 'p8_box_5_0' },
  ])
  const nodes = [
    ...a.nodes,
    ...b.nodes,
    guideNode('p8_box_4_0', 'quit'),
    guideNode('p8_box_5_0', 'quit'),
  ]
  return {
    ir,
    menus: [menuA, menuB],
    sections: [sectionDoc('fixture/duplicate-endings', nodes, [...a.edges, ...b.edges])],
  }
}

function caseEndingMerges() {
  const failures: string[] = []
  const same = reportFor(fixtureEnding({ variant: 'same' })).built.report
  check(failures, same.counts.error === 0, 'same terminal presentation must not be an ERROR')
  check(
    failures,
    hasFinding(same, { level: 'INFO', code: 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH' }),
    'same staged terminal sequence must be reported as equivalent evidence',
  )

  // Path-specific early dialogue in separate pre-scenes reconverges into a
  // shared closing scene: this must remain ONE ending.
  const early = reportFor(fixtureEnding({ variant: 'early' })).built.report
  check(failures, early.counts.error === 0, 'early-dialogue differences before a shared closing scene must not split the ending')
  check(
    failures,
    hasFinding(early, { level: 'INFO', code: 'MERGED_QUIT_TERMINAL_SIGNATURE_MATCH' }),
    'shared closing scene after early dialogue must be proven equivalent',
  )

  // Differences inside the identifiable closing scene split the ending: a
  // route-specific monologue before identical background/return ...
  const monologue = reportFor(fixtureEnding({ variant: 'monologue' })).built.report
  check(
    failures,
    hasFinding(monologue, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE', code: 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' }),
    'distinct closing-scene monologue in one quit node must be rejected',
  )
  // ... and a distinct background with identical monologue.
  const bg = reportFor(fixtureEnding({ variant: 'bg' })).built.report
  check(
    failures,
    hasFinding(bg, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE', code: 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' }),
    'distinct closing-scene background in one quit node must be rejected',
  )

  // The deliberate split gives each presentation its own quit node and must be
  // clean; remerging the same distinct presentations into one node is the
  // negative control above (monologue/bg).
  const split = reportFor(fixtureEnding({ variant: 'monologue', split: true })).built.report
  check(failures, split.counts.error === 0, 'separate named ending nodes must have zero errors')
  check(
    failures,
    !hasFinding(split, { level: 'ERROR', rule: 'INCOMPATIBLE_ENDING_MERGE' }),
    'split ending nodes must not be reported as an incompatible merge',
  )
  return { name: 'staged endings, early-dialogue reconvergence and split/remerge', failures }
}

// ---- Fixture 4: conditionRef def-use -------------------------------------

export function fixtureConditionRef({ refNode }: { refNode: string }) {
  const ir = irSnapshot(
    {
      3000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['assign', 12, 'F40', '=', 1]]],
            [14, ['==', 'F1089', 1], [['assign', 15, 'F40', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          30,
          [
            [30, ['==', 'F40', 1], [['nar', 31, 31, 9001, 9001, 1, HASH('1')]]],
            [34, ['==', 'F40', 2], [['nar', 35, 35, 9002, 9002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 40],
      ],
    },
    [menuEntry('3000', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'p6_box_0_0',
    scene: '3000',
    line: 10,
    choices: [
      { nodeId: 'p6_box_1_0', serial: 100 },
      { nodeId: 'p6_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const condition = guideNode('p6_box_2_0', 'condition', {
    conditionRef: { sectionId: 'fixture/condition', nodeId: refNode },
  })
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/condition', [...graph.nodes, condition], graph.edges)],
  }
}

function caseConditionRef() {
  const failures: string[] = []
  const positive = reportFor(fixtureConditionRef({ refNode: 'p6_box_1_0' })).built.report
  check(
    failures,
    hasFinding(positive, { level: 'INFO', rule: 'CONDITION_REF', code: 'REF_CHOICE_VALUE_CONSUMED' }),
    'exact conditionRef to a consumed choice value must be verified',
  )
  check(failures, positive.counts.error === 0, 'verified conditionRef must not error')
  const wrong = reportFor(fixtureConditionRef({ refNode: 'p6_box_missing' })).built.report
  check(
    failures,
    hasFinding(wrong, { level: 'EVIDENCE_GAP', rule: 'CONDITION_REF', code: 'REF_TARGET_NOT_A_CHOICE' }),
    'conditionRef to a non-menu card must be rejected',
  )
  return { name: 'conditionRef def-use', failures }
}

// ---- Fixture 5: includesSkipped same vs opposite arm ----------------------

export function fixtureIncludesSkipped({ label }: { label: string }) {
  const ir = irSnapshot(
    {
      3100: [
        ['label', 1, 'Z00'],
        ['if', 5, [[5, ['==', 'F30', 1], [['goto', 6, label]]]], null],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['label', 12, 'SAME'], ['assign', 13, 'F40', '=', 1]]],
            [14, ['==', 'F1089', 1], [['label', 15, 'OPP'], ['assign', 16, 'F40', '=', 2]]],
          ],
          null,
        ],
        [
          'if',
          30,
          [
            [30, ['==', 'F40', 1], [['nar', 31, 31, 9001, 9001, 1, HASH('1')]]],
            [34, ['==', 'F40', 2], [['nar', 35, 35, 9002, 9002, 1, HASH('2')]]],
          ],
          null,
        ],
        ['return', 40],
      ],
    },
    [menuEntry('3100', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'p7_box_0_0',
    scene: '3100',
    line: 10,
    choices: [
      { nodeId: 'p7_box_1_0', serial: 100 },
      { nodeId: 'p7_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const condition = guideNode('p7_box_2_0', 'condition', {
    choiceRef: { sectionId: 'fixture/skipped', nodeId: 'p7_box_1_0' },
    includesSkipped: true,
  })
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/skipped', [...graph.nodes, condition], graph.edges)],
  }
}

function caseIncludesSkipped() {
  const failures: string[] = []
  const same = reportFor(fixtureIncludesSkipped({ label: 'SAME' })).built.report
  check(
    failures,
    hasFinding(same, { level: 'INFO', rule: 'CONDITION_REF', code: 'INCLUDES_SKIPPED_BYPASS_VERIFIED' }),
    'bypass reaching the referenced choice arm must verify includesSkipped',
  )
  check(failures, same.counts.error === 0, 'same-arm skip must not error')
  const opposite = reportFor(fixtureIncludesSkipped({ label: 'OPP' })).built.report
  check(
    failures,
    hasFinding(opposite, { level: 'ERROR', rule: 'CONDITION_REF', code: 'INCLUDES_SKIPPED_OPPOSITE_ARM' }),
    'bypass reaching only the opposite arm must be rejected',
  )
  return { name: 'includesSkipped same/opposite skipped arm', failures }
}

// ---- Fixture 6: IR diff + CLI contract ------------------------------------

function caseIrDiff() {
  const failures: string[] = []
  const base = fixtureTwoStep()
  const fixture = writeFixture(base)
  const identical = diffOrThrow(fixture.irPath, fixture.irPath)
  check(failures, identical.summary.total === 0, 'identical IR must have 0 differences')
  const changed = structuredClone(base.ir)
  const changedScene = changed.scenes['1000']
  if (!changedScene) throw new Error('fixture scene 1000 missing')
  const changedArm = (changedScene[2] as RawIrIf)[2][0]
  const changedCond = changedArm?.[1] as RawIrBinaryExpr | undefined
  if (changedCond) changedCond[2] = 101 as RawIrExpr
  changed.scenes['1000'].push(['bg', 90, HASH('9')])
  changed.scenes['1000'].push(['nar', 91, 91, 9100, 9100, 1, HASH('8')])
  changed.scenes['1000'].push(['returnmenu', 92])
  changed.menus[0].serials = [100, 999]
  const changedPath = path.join(fixture.root, 'changed.json')
  fs.writeFileSync(changedPath, `${JSON.stringify(changed, null, 2)}\n`)
  const diff = diffOrThrow(fixture.irPath, changedPath)
  check(failures, diff.summary.total > 0, 'changed IR must have differences')
  check(failures, diff.summary.menus.changed === 1, 'menu serial change must be detected')
  check(failures, diff.summary.guards.changed === 1, 'nested guard change must be detected')
  check(failures, diff.summary.backgrounds.added === 1, 'background change must be detected')
  check(failures, diff.summary.narratives.added === 1, 'narrative hash change must be detected')
  check(failures, diff.summary.terminals.added === 1, 'terminal change must be detected')
  return { root: fixture.root, irPath: fixture.irPath, changedPath, failures, name: 'IR diff nested guard/background/nar/terminal' }
}

function caseCliContract(diffCase: ReturnType<typeof caseIrDiff>) {
  const failures: string[] = []
  const positive = fixtureTwoStep()
  const fixture = writeFixture(positive)
  check(
    failures,
    runVerifierCli(['--ir', fixture.irPath], { dataRoot: fixture.dataRoot }) === 0,
    'clean fixture must exit 0',
  )
  const reportPath = path.join(fixture.root, 'report.json')
  check(
    failures,
    runVerifierCli(['--ir', fixture.irPath, '--json', reportPath], { dataRoot: fixture.dataRoot }) === 0,
    'clean fixture with --json must exit 0',
  )
  check(failures, fs.existsSync(reportPath), '--json report must be written')
  if (fs.existsSync(reportPath)) {
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
    assertReportShape(failures, report)
  }
  const errorFixture = reportFor(fixtureGuardInfeasible({ wrongEdge: true }))
  check(
    failures,
    runVerifierCli(['--ir', errorFixture.irPath], { dataRoot: errorFixture.dataRoot }) === 1,
    'fixture with an ERROR finding must exit 1',
  )
  const invalidPath = path.join(fixture.root, 'invalid.json')
  fs.writeFileSync(
    invalidPath,
    `${JSON.stringify({ schemaVersion: 1, provenance: {}, menus: [], scenes: {} }, null, 2)}\n`,
  )
  check(
    failures,
    runVerifierCli(['--ir', invalidPath], { dataRoot: fixture.dataRoot }) === 2,
    'schema-invalid provenance must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--ir', path.join(fixture.root, 'missing.json')], { dataRoot: fixture.dataRoot }) === 2,
    'missing IR must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--unknown'], { dataRoot: fixture.dataRoot }) === 2,
    'unknown CLI argument must exit 2',
  )
  check(
    failures,
    runVerifierCli(['--section', 'fixture/nope', '--ir', fixture.irPath], { dataRoot: fixture.dataRoot }) === 2,
    'unknown section must exit 2',
  )
  check(
    failures,
    diffCase.failures.length === 0,
    'IR diff structural expectations must pass',
  )
  check(
    failures,
    runVerifierCli(['--ir', diffCase.irPath, '--ir', diffCase.irPath], { dataRoot: fixture.dataRoot }) === 0,
    'repeated --ir must resolve to the same clean snapshot',
  )
  return { name: 'CLI exit codes and report shape', failures }
}

function caseDuplicateEndings() {
  const failures: string[] = []
  const duplicate = reportFor(fixtureDuplicateEnding({ distinct: false })).built.report
  check(
    failures,
    hasFinding(duplicate, { level: 'WARN', rule: 'POTENTIAL_DUPLICATE_ENDING', code: 'POTENTIAL_DUPLICATE_ENDING' }),
    'two separate ending nodes with the same proven closing presentation must warn',
  )
  check(failures, duplicate.counts.error === 0, 'duplicate-warning fixture must not error')
  const distinct = reportFor(fixtureDuplicateEnding({ distinct: true })).built.report
  check(
    failures,
    !hasFinding(distinct, { code: 'POTENTIAL_DUPLICATE_ENDING' }),
    'distinct closing presentations must not be reported as duplicate endings',
  )
  check(failures, distinct.counts.error === 0, 'distinct split endings must not error')
  return { name: 'potential duplicate endings (positive and distinct control)', failures }
}

// Issue #22: an unframed RETURN has an unknown caller continuation. Ending
// comparison must not turn it into a distinct ending, and edge feasibility must
// not use it as proof that a guide edge is impossible.
export function fixtureUnframedReturnEnding() {
  const ir = irSnapshot(
    {
      3000: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        [
          'if',
          11,
          [
            [11, ['==', 'F1089', 0], [['jump', 12, '3001', 0]]],
            [13, ['==', 'F1089', 1], [['jump', 14, '3002', 0]]],
          ],
          null,
        ],
      ],
      3001: [['label', 1, 'Z00'], ['return', 5]],
      3002: [['label', 1, 'Z00'], ['return', 6]],
    },
    [menuEntry('3000', 10, [100, 200])],
  )
  const menu = pageMenu({
    parentId: 'pr_box_0_0',
    scene: '3000',
    line: 10,
    choices: [
      { nodeId: 'pr_box_1_0', serial: 100 },
      { nodeId: 'pr_box_1_1', serial: 200 },
    ],
  })
  const graph = menuGraph(menu)
  const nodes = [...graph.nodes, guideNode('pr_box_2_0', 'quit')]
  const edges: FixtureEdge[] = [
    ...graph.edges,
    { from: 'pr_box_1_0', to: 'pr_box_2_0' },
    { from: 'pr_box_1_1', to: 'pr_box_2_0' },
  ]
  return {
    ir,
    menus: [menu],
    sections: [sectionDoc('fixture/unframed-return-ending', nodes, edges)],
  }
}

export function caseUnframedReturnEnding() {
  const failures: string[] = []
  const report = reportFor(fixtureUnframedReturnEnding()).built.report
  check(
    failures,
    hasFinding(report, {
      level: 'EVIDENCE_GAP',
      code: 'ENDING_TERMINAL_UNPROVEN',
      nodeId: 'pr_box_2_0',
    }),
    'unframed returns must leave the merged ending unproven',
  )
  check(
    failures,
    !hasFinding(report, { level: 'ERROR', code: 'MERGED_QUIT_DISTINCT_ENDING_PRESENTATION' }),
    'unframed returns must not be treated as distinct terminal presentations',
  )
  const finding = report.findings.find(
    (entry) => witnessOf(entry).code === 'ENDING_TERMINAL_UNPROVEN',
  )
  const witness = finding ? witnessOf(finding) : null
  check(
    failures,
    (witness as { reason?: string } | null)?.reason === 'unframed-return-caller-unknown',
    'ending gap must name the unknown caller',
  )
  return { name: 'unframed RETURN cannot distinguish merged endings', failures }
}

export function fixtureUnframedReturnEdge() {
  const ir = irSnapshot(
    {
      3100: [
        ['label', 1, 'Z00'],
        ['menu', 10, 'SELMSG', [100, 200]],
        ['assign', 11, 'F10', '=', 0],
        [
          'if',
          12,
          [
            [
              12,
              ['==', 'F1089', 0],
              [
                [
                  'if',
                  13,
                  [[13, ['==', 'F10', 1], [['jump', 14, '3101', 0]]]],
                  [['return', 15]],
                ],
              ],
            ],
            [16, ['==', 'F1089', 1], [['return', 17]]],
          ],
          null,
        ],
      ],
      3101: [
        ['label', 1, 'Z00'],
        ['menu', 40, 'SELMSG', [300, 400]],
        [
          'if',
          41,
          [
            [41, ['==', 'F1089', 0], [['return', 42]]],
            [43, ['==', 'F1089', 1], [['return', 44]]],
          ],
          null,
        ],
      ],
    },
    [menuEntry('3100', 10, [100, 200]), menuEntry('3101', 40, [300, 400])],
  )
  const source = pageMenu({
    parentId: 'ps_box_0_0',
    scene: '3100',
    line: 10,
    choices: [
      { nodeId: 'ps_box_1_0', serial: 100 },
      { nodeId: 'ps_box_1_1', serial: 200 },
    ],
  })
  const target = pageMenu({
    parentId: 'pt_box_0_0',
    scene: '3101',
    line: 40,
    choices: [
      { nodeId: 'pt_box_1_0', serial: 300 },
      { nodeId: 'pt_box_1_1', serial: 400 },
    ],
  })
  const a = menuGraph(source)
  const b = menuGraph(target)
  const edges: FixtureEdge[] = [
    ...a.edges,
    ...b.edges,
    { from: 'ps_box_1_0', to: 'pt_box_0_0' },
  ]
  return {
    ir,
    menus: [source, target],
    sections: [
      sectionDoc('fixture/unframed-return-edge', [...a.nodes, ...b.nodes], edges),
    ],
  }
}

export function caseUnframedReturnEdge() {
  const failures: string[] = []
  const report = reportFor(fixtureUnframedReturnEdge()).built.report
  check(
    failures,
    hasFinding(report, {
      level: 'EVIDENCE_GAP',
      code: 'GUIDE_EDGE_FEASIBILITY_LIMIT',
    }),
    'unframed returns must leave the guide-edge feasibility unproven',
  )
  check(
    failures,
    !hasFinding(report, { level: 'ERROR', code: 'GUIDE_EDGE_INFEASIBLE' }),
    'unframed returns must not make a guide edge infeasible',
  )
  const finding = report.findings.find(
    (entry) => witnessOf(entry).code === 'GUIDE_EDGE_FEASIBILITY_LIMIT',
  )
  const witness = finding ? witnessOf(finding) : null
  check(
    failures,
    (witness as { reason?: string } | null)?.reason === 'guarded-search-incomplete',
    'edge gap must be an incomplete guarded search, not a budget or unsupported value',
  )
  return { name: 'unframed RETURN cannot make a guide edge infeasible', failures }
}

export function runIrVerifierSuite(): { cases: FixtureCase[]; passed: boolean } {
  const diffCase = caseIrDiff()
  const cases: FixtureCase[] = []
  const runCase = (name: string, build: () => FixtureCase): void => {
    try {
      cases.push(build())
    } catch (error) {
      const message = error instanceof Error ? error.stack || error.message : String(error)
      cases.push({ name, failures: [message] })
    }
  }
  runCase('explicit JUMP entry through CFG (real seen0421/7500)', caseExplicitJumpEntry)
  runCase('FARCALL caller continuation and unknown-origin return', caseCallerAndUnknownReturn)
  runCase('unframed RETURN cannot distinguish merged endings', caseUnframedReturnEnding)
  runCase('unframed RETURN cannot make a guide edge infeasible', caseUnframedReturnEdge)
  runCase('post-menu dispatch state and opaque boundary', casePostMenuDispatch)
  runCase('def-use rejects unreachable guard consumption', caseUnreachableConsumption)
  runCase('ending witness scene/guard reachability', caseEndingWitness)
  runCase('IR diff assignment/goto/while/branch structure', caseDiffStructure)
  runCase('menu bijection, fan-out and cross-scene successor', caseTwoStep)
  runCase('guard-infeasible guide edge', caseGuardInfeasible)
  runCase('staged endings and equivalent merges', caseEndingMerges)
  runCase('potential duplicate endings (positive and distinct control)', caseDuplicateEndings)
  runCase('conditionRef def-use', caseConditionRef)
  runCase('includesSkipped same/opposite skipped arm', caseIncludesSkipped)
  cases.push({ name: diffCase.name, failures: diffCase.failures })
  runCase('CLI exit codes and report shape', () => caseCliContract(diffCase))
  return { cases, passed: cases.every((item) => item.failures.length === 0) }
}
