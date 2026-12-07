// Shared structural types for the offline script tooling.
//
// Three IR layers are deliberately kept separate:
//   1. RawIr*: the committed, closed schema-v1 tuple document.
//   2. Logic*: the exporter's internal `op`-tagged nodes before serialization.
//   3. Adapted*: the structural scene/CFG rebuilt from the committed tuples for
//      the verifier. Adapted items are not compiler nodes and must not be
//      confused with them.
//
// Guide documents keep their definition-node IDs (`p12_box_...`) distinct from
// CFG node IDs (small integers inside one scene) and from definition IDs
// (`d<nodeId>` / `m<nodeId>`) used by reaching-definition analysis.

// ---------------------------------------------------------------------------
// Generic JSON / runtime boundaries
// ---------------------------------------------------------------------------

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject
export interface JsonObject {
  [key: string]: JsonValue
}

/** Node and browser runtimes both expose console-compatible writers. */
export interface RuntimeWriter {
  log(message: string): void
  error(message: string): void
}

/** Minimal handle returned by the local Workers-preview helper. */
export interface LocalWorker {
  baseUrl: string
  stop(): void
}

export interface CliOptions {
  help: boolean
  error?: string | null
}

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

export type BinaryOperator =
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '&&'
  | '||'
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'

/** A register slot without requiring the AST discriminator. */
export interface Register {
  scope: string
  slot: number
  op?: 'reg'
}

/** The AST form of a register read. */
export interface RegisterExpr {
  op: 'reg'
  scope: string
  slot: number
}

export type ExprAst =
  | { op: 'lit'; value: number }
  | RegisterExpr
  | { op: 'opaque'; code: string; [key: string]: unknown }
  | { op: 'external'; code: string }
  | { op: 'mes'; serial: string }
  | { op: 'search'; source: ExprAst; needle: ExprAst }
  | { op: '!' | 'neg'; value: ExprAst }
  | { op: BinaryOperator; left: ExprAst; right: ExprAst }

export interface ParseExpressionResult {
  ast: ExprAst
  unknown: string[]
  unknownNames: string[]
}

export type SymbolEntry =
  | { kind: 'register'; scope: string; slot: number }
  | { kind: 'constant'; value: number }
  | { kind: 'opaque' }

export type SymbolTable = Map<string, SymbolEntry>

export interface IncEntry {
  kind: string
  name: string
  args: string | null
  params: string[] | null
  fixedArgs: string[] | null
  line: number
  body: string
}

export interface ParsedIncFile {
  name: string
  entries: IncEntry[]
}

// ---------------------------------------------------------------------------
// Layer 1: committed raw IR, schemaVersion 1
// ---------------------------------------------------------------------------

export type MenuKind = 'SELMSG' | 'SELBTN' | 'SEL'
export type AssignOperator = '=' | '+=' | '-='
export type EventKind = 'achievement' | 'fuko_master'

export type RawIrUnknownExpr = ['unknown', string]
export type RawIrUnaryExpr = ['!', RawIrExpr]
export type RawIrBinaryExpr = [BinaryOperator, RawIrExpr, RawIrExpr]
export type RawIrExpr = number | string | RawIrUnknownExpr | RawIrUnaryExpr | RawIrBinaryExpr

export type RawIrLabel = ['label', number, string]
export type RawIrMenu = ['menu', number, MenuKind, number[]]
export type RawIrAssign = ['assign', number, string, AssignOperator, RawIrExpr]
export type RawIrArm = [number, RawIrExpr, RawIrBody]
export type RawIrIf = ['if', number, RawIrArm[], RawIrBody | null]
export type RawIrCase = [RawIrExpr, RawIrBody]
export type RawIrSwitch = ['switch', number, RawIrExpr, RawIrCase[], RawIrBody | null]
export type RawIrWhile = ['while', number, RawIrExpr, RawIrBody]
export type RawIrBreak = ['break', number]
export type RawIrGoto = ['goto' | 'gosub', number, string]
export type RawIrJump = ['jump' | 'farcall', number, string, number]
export type RawIrReturn = ['return' | 'returnmenu', number]
export type RawIrBg = ['bg', number, string]
export type RawIrNar = ['nar', number, number, number, number, number, string]
export type RawIrEvent = ['event', number, EventKind, number | null]
export type RawIrOpaqueEffects = { reads: string[]; writes: string[] }
export type RawIrOpaque = ['opaque', number, string, RawIrOpaqueEffects]

export type RawIrStatement =
  | RawIrLabel
  | RawIrMenu
  | RawIrAssign
  | RawIrIf
  | RawIrSwitch
  | RawIrWhile
  | RawIrBreak
  | RawIrGoto
  | RawIrJump
  | RawIrReturn
  | RawIrBg
  | RawIrNar
  | RawIrEvent
  | RawIrOpaque

export type RawIrBody = RawIrStatement[]

export interface IrMenuRecord {
  scene: string
  line: number
  kind: MenuKind
  serials: number[]
}

export interface IrProvenanceFile {
  file: string
  sha256: string
}

export interface IrProvenance {
  appId: string
  buildId: string
  depotId: string
  scenePck: IrProvenanceFile
  includes: IrProvenanceFile[]
}

export interface SourceFile {
  name: string
  source: string
}

export interface CompileInput {
  sceneFiles: SourceFile[]
  incFiles: SourceFile[]
  provenance: IrProvenance
  onUnknown?: (names: Map<string, number>) => void
}

export interface FixtureContext {
  check(condition: unknown, message: string): void
  equal(actual: unknown, expected: unknown, message: string): void
}

export interface FixtureCase {
  name: string
  failures: string[]
}

export interface IrSuiteOptions {
  compile(input: CompileInput): RawIrDocument
  compileDetailed(input: CompileInput): { ir: RawIrDocument; stats: unknown }
  assertNoGameText(value: unknown): void
  checkIrDomain(ir: RawIrDocument): string[]
  serializeIr(ir: RawIrDocument): string
  checkSerializedIr(text: string, ir: RawIrDocument): string[]
}

export interface IrSuiteResult {
  cases: FixtureCase[]
  passed: boolean
}

export interface SchemaDocument {
  $schema?: string
  $id?: string
  $defs?: Record<string, unknown>
  properties?: Record<string, unknown> & {
    schemaVersion?: { const?: number }
  }
  [key: string]: unknown
}

export interface RawIrDocument {
  schemaVersion: 1
  provenance: IrProvenance
  menus: IrMenuRecord[]
  scenes: Record<string, RawIrBody>
}

/** An indexed IR menu: one occurrence with ordered serial/index pairs. */
export interface IndexedIrChoice {
  index: number
  serial: string
  line: null
}

export interface IndexedIrMenu {
  scene: string
  line: number
  kind: MenuKind
  serials: string[]
  choices: IndexedIrChoice[]
}

export type IndexedIrDocument = Omit<RawIrDocument, 'menus'> & {
  menus: IndexedIrMenu[]
  menuBySite: Map<string, IndexedIrMenu[]>
}

// ---------------------------------------------------------------------------
// Layer 2: exporter-internal `op` nodes (before tuple serialization)
// ---------------------------------------------------------------------------

export interface ParsedMenuChoice {
  index: number
  line: number
  serial: number | null
  serialEvidence: 'literal' | 'variable' | null
  dynamic: boolean
  kind: string
}

export interface LogicArm {
  line: number
  cond: ExprAst
  body: LogicBody
}

export interface LogicCase {
  line: number
  values: ExprAst[]
  body: LogicBody
}

export interface LogicLabelNode {
  op: 'label'
  line: number
  name: string
}

export interface LogicMenuNode {
  op: 'menu'
  line: number
  endLine: number
  kind: string
  var: Register | null
  choices: ParsedMenuChoice[]
}

export interface LogicAssignNode {
  op: 'assign'
  line: number
  reg: Register
  assignOp: string
  expr: ExprAst
}

export interface LogicIfNode {
  op: 'if'
  line: number
  arms: LogicArm[]
  elseBody: LogicBody | null
}

export interface LogicSwitchNode {
  op: 'switch'
  line: number
  expr: ExprAst
  cases: LogicCase[]
}

export interface LogicWhileNode {
  op: 'while'
  line: number
  cond: ExprAst
  body: LogicBody
}

export interface LogicFlowNode {
  op: 'goto' | 'gosub'
  line: number
  label: string
}

export interface LogicCallNode {
  op: 'jump' | 'farcall'
  line: number
  scene: string
  z: number
}

export interface LogicSimpleNode {
  op: 'break' | 'return' | 'returnmenu'
  line: number
}

export interface LogicBgNode {
  op: 'bg'
  line: number
  asset: string
}

export interface LogicNarNode {
  op: 'nar'
  line: number
  endLine: number
  serials: number[]
}

export interface LogicCueNode {
  op: 'cue'
  line: number
  cue: string
}

export interface LogicEventNode {
  op: 'event'
  line: number
  kind: EventKind
  id: number | null
}

export interface LogicOpaqueNode {
  op: 'opaque'
  line: number
  target: string
  reads: string[]
  writes: string[]
}

export type LogicNode =
  | LogicLabelNode
  | LogicMenuNode
  | LogicAssignNode
  | LogicIfNode
  | LogicSwitchNode
  | LogicWhileNode
  | LogicFlowNode
  | LogicCallNode
  | LogicSimpleNode
  | LogicBgNode
  | LogicNarNode
  | LogicCueNode
  | LogicEventNode
  | LogicOpaqueNode

export type LogicBody = LogicNode[]

export interface ParserStats {
  rawIfs: number
  rawMenus: number
  rawAssigns: number
  logicMacroCalls: number
  inlineExpansions: number
  droppedUnresolvedLhs: number
  droppedStringRegister: number
  droppedPresentation: number
  dynamicJumps: number
  opaqueConditions: number
  opaqueStatements: number
  forLoops: number
  [key: string]: number
}

export interface ParsedSceneMenu {
  scene: string | null
  line: number
  endLine: number
  kind: string
  var: Register | null
  serials: Array<number | null>
  dynamic: number
  choices: Array<{
    index: number
    line: number
    serial: number | null
    serialEvidence: 'literal' | 'variable' | null
  }>
}

export interface ParsedScene {
  file: string
  body: LogicBody
  menus: ParsedSceneMenu[]
  stats: ParserStats
  unknownNames: Map<string, number>
}

export interface MacroResolver {
  expand(name: string, argsText: string | null): string | null
  exists?(name: string): boolean
  isPresentation?(name: string): boolean
}

export interface SceneParserOptions {
  file: string
  symbols: SymbolTable
  macros: MacroResolver
  serialByRegister?: Map<string, number>
  lineOverride?: number | null
  depth?: number
}

export interface SceneParseResult {
  body: LogicBody
  menus: ParsedSceneMenu[]
  stats: ParserStats
}

// ---------------------------------------------------------------------------
// Layer 3: structural adapter reconstructed from committed tuples
// ---------------------------------------------------------------------------

export type AdaptedItemKind =
  | 'label'
  | 'effect'
  | 'if'
  | 'switch'
  | 'menu'
  | 'goto'
  | 'gosub'
  | 'jump'
  | 'farcall'
  | 'return'
  | 'break'
  | 'title-menu'

export interface NarrativeSpan {
  line: number
  endLine: number
  serials: Array<string | number>
  firstSerial?: number | string | null
  lastSerial?: number | string | null
  count?: number | null
  hash?: string | null
  token?: string
  spans?: NarrativeSpan[]
}

export interface PresentationSpan {
  kind: string
  line: number
  endLine: number
  serials: Array<string | number>
  asset?: string | null
  id?: string | null
  code?: string | null
}

export interface AdaptedAssignment {
  var: string | null
  op: 'set' | 'add' | 'sub'
  value: number | null
  ast: {
    reg: RegisterExpr | null
    expr: ExprAst
  }
}

export interface AdaptedMenuEntry {
  index: number
  line: number | null
  serial: string | null
  serialKind: string | null
  dynamic: boolean
}

export interface DispatchArm {
  value: number
  entry: number | null
  line: number
}

export interface MenuDispatch {
  kind: 'if' | 'switch' | null
  line: number | null
  arms: DispatchArm[]
  elseEntry: number | null
  after: number | null
  reason?: string
  unrecognizedArm?: boolean
}

export interface AdaptedMenu {
  kind: 'menu'
  type: string
  line: number
  endLine: number
  var: string | null
  register: RegisterExpr | null
  entries: AdaptedMenuEntry[]
  serials: string[]
  ir: { kind: string; line: number; serials: number[] }
  cfgId?: number
  dispatch?: MenuDispatch
}

/**
 * Adapted items share optional fields because the tuple adapter and the CFG
 * builder read them generically. `kind` is still authoritative.
 */
export interface AdaptedItem {
  kind: AdaptedItemKind
  line: number
  endLine?: number
  label?: string | null
  assignment?: AdaptedAssignment | null
  register?: RegisterExpr | null
  expr?: ExprAst | string | null
  narrative?: NarrativeSpan | null
  presentation?: PresentationSpan | null
  unknown?: { reason: string; label?: string } | null
  event?: { kind: string; id: number | null } | null
  opaque?: { target: string; reads: string[]; writes: string[] } | null
  arms?: Array<Partial<AdaptedArm> & Partial<AdaptedSwitchArm> & { line: number; body: AdaptedItem[] }>
  elseBody?: AdaptedItem[] | null
  defaultBody?: AdaptedItem[] | null
  exprAst?: ExprAst | null
  loop?: { condAst: ExprAst; body: RawIrBody } | null
  type?: string
  var?: string | null
  registerRef?: RegisterExpr | null
  entries?: AdaptedMenuEntry[]
  serials?: string[]
  ir?: { kind: string; line: number; serials: number[] }
  cfgId?: number
  dispatch?: MenuDispatch
  scene?: string | null
  entryZ?: number | null
  z?: number
}

export type AdaptedMenuItem = AdaptedItem & AdaptedMenu

/**
 * Checked narrowing for the adapted-item union. A menu cannot cross the CFG
 * boundary unless its required structural fields are present; the tuple adapter
 * and the CFG builder therefore never rely on an unchecked cast.
 */
export function isAdaptedMenu(item: AdaptedItem): item is AdaptedMenuItem {
  if (item.kind !== 'menu') return false
  if (typeof item.type !== 'string' || typeof item.line !== 'number') return false
  if (typeof item.endLine !== 'number') return false
  if (item.var !== null && typeof item.var !== 'string') return false
  if (
    item.register !== null &&
    (typeof item.register !== 'object' || typeof item.register.scope !== 'string')
  ) {
    return false
  }
  if (!Array.isArray(item.entries)) return false
  if (
    !item.entries.every(
      (entry) =>
        typeof entry.index === 'number' &&
        (entry.serial === null || typeof entry.serial === 'string') &&
        typeof entry.dynamic === 'boolean',
    )
  ) {
    return false
  }
  if (!Array.isArray(item.serials) || !item.serials.every((serial) => typeof serial === 'string')) {
    return false
  }
  if (!item.ir || item.ir.kind !== item.type || typeof item.ir.line !== 'number') return false
  if (!Array.isArray(item.ir.serials) || !item.ir.serials.every((serial) => typeof serial === 'number')) {
    return false
  }
  return true
}

export interface AdaptedArm {
  line: number
  cond: string
  condAst: ExprAst
  body: AdaptedItem[]
}

export interface AdaptedSwitchArm {
  line: number
  label: string | null
  body: AdaptedItem[]
}

export type CfgNodeKind =
  | 'label'
  | 'if'
  | 'switch'
  | 'menu'
  | 'goto'
  | 'gosub'
  | 'jump'
  | 'farcall'
  | 'return'
  | 'title-menu'
  | 'break'
  | 'effect'

export interface CfgNode {
  id: number
  kind: CfgNodeKind
  line: number
  endLine?: number
  succ: Array<number | null>
  label?: string | null
  arms?: Array<{
    line: number
    cond?: string
    condAst?: ExprAst | null
    entry: number | null
    label?: string | null
    body?: AdaptedItem[]
  }>
  elseEntry?: number | null
  after?: number | null
  loop?: { condAst: ExprAst; body: RawIrBody } | null
  unknown?: { reason: string; label?: string } | null
  expr?: string | null
  exprAst?: ExprAst | null
  menu?: AdaptedMenu | null
  scene?: string | null
  assignment?: AdaptedAssignment | null
  narrative?: NarrativeSpan | null
  presentation?: PresentationSpan | null
  gap?: { reason: string } | null
  dispatch?: MenuDispatch
}

export type CfgArm = NonNullable<CfgNode['arms']>[number]

export interface Cfg {
  sceneKey: string
  name: string
  nodes: CfgNode[]
  entryId: number | null
  labels: Map<string, number>
  menus: AdaptedMenu[]
  menuNodes: CfgNode[]
  nodeAtLine: Map<number, CfgNode[]>
}

export interface AdaptedSceneBody {
  name: string
  sceneKey: string
  root: { kind: 'block'; body: AdaptedItem[] }
  menus: AdaptedMenu[]
}

export interface AdaptedScene {
  key: string
  scene: AdaptedSceneBody
  cfg: Cfg
  ir?: { body: RawIrBody }
}

// ---------------------------------------------------------------------------
// Guide documents and the prepared verification model
// ---------------------------------------------------------------------------

export interface GuideChoiceVerification {
  proven: boolean
  scriptIndex?: number
  reason: string
}

export interface GuideVariantChoice {
  serial: number | string | null
}

export interface GuideVariant {
  id: string
  choices: GuideVariantChoice[]
}

export interface GuideChoice {
  nodeId?: string | null
  index: number
  serial?: number | string | null
  extra?: boolean
  outcome?: string | null
  [key: string]: unknown
}

export interface GuideMenu {
  id: string
  scriptMenuId?: string | null
  page?: number
  parentId?: string | null
  scene?: string | null
  menuLine?: number
  role?: string
  variants?: GuideVariant[] | null
  choices: GuideChoice[]
  sectionId?: string | null
  sceneKey: string
  scriptMenu?: AdaptedMenu
  choiceVerification?: Map<GuideChoice, GuideChoiceVerification>
  [key: string]: unknown
}

export interface GuidePageNode {
  id?: string
  index?: number | null
  serial?: number | string | null
  menuId?: string | null
  [key: string]: unknown
}

export interface GuidePage {
  page: number
  menus?: GuideMenu[]
  nodes?: Record<string, GuidePageNode>
  [key: string]: unknown
}

export interface EndingWitness {
  scene: string
  line: number
  serial?: number | string | null
  asset?: string | null
}

export interface GuideEdge {
  id: string
  from: string
  to: string
  endingWitness?: EndingWitness
  [key: string]: unknown
}

export type FixtureEdge = Partial<GuideEdge> & { from: string; to: string }

export interface GuideJumpTarget {
  sectionId: string
  nodeId: string
  page?: number
}

export interface GuideSectionNode {
  id: string
  kind: string
  jumps?: Array<{ target?: GuideJumpTarget | null; [key: string]: unknown }>
  conditionRef?: { sectionId: string; nodeId: string } | null
  choiceRef?: { sectionId: string; nodeId: string } | null
  includesSkipped?: boolean
  [key: string]: unknown
}

export interface GuideSection {
  sectionId: string
  sourcePages?: number[]
  nodes?: GuideSectionNode[]
  edges?: GuideEdge[]
  [key: string]: unknown
}

export interface ConditionWitnessBranch {
  arm: 'then' | 'else' | 'elseif'
  armIndex?: number
  targetScene: string
  guideTarget: string
}

export interface ConditionWitness {
  sectionId: string
  nodeId: string
  scene: string
  line: number
  branches?: ConditionWitnessBranch[]
}

export interface OutcomePilotBranch {
  id: string
  menuId: string
  choiceIndex: number
  writeLine: number
  readLine: number
  terminalNode?: string | null
}

export interface OutcomePilot {
  id: string
  sectionId: string
  scene: string
  writeLines: number[]
  branches: OutcomePilotBranch[]
}

export interface NodeAnchor {
  kind: 'menu-parent' | 'menu-choice' | 'condition'
  sceneKey: string
  line: number
  menuId?: string
  index?: number
  serial?: number | string | null
  parentId?: string | null
  role?: string
  witness?: ConditionWitness
}

export interface SiteMenuBucket {
  sceneKey: string
  line: number
  menus: GuideMenu[]
}

export interface GuideModel {
  pages: GuidePage[]
  sections: GuideSection[]
  sectionById: Map<string, GuideSection>
  scenes: Map<string, AdaptedScene>
  pageToSections: Map<number, Set<string>>
  allMenus: GuideMenu[]
  liveMenus: GuideMenu[]
  nodeById: Map<string, { node: GuideSectionNode; sectionId: string }>
  guideOut: Map<string, Set<string>>
  guideIn: Map<string, Set<string>>
  nodeAnchors: Map<string, NodeAnchor[]>
  bySite: Map<string, SiteMenuBucket>
  conditionWitnesses: ConditionWitness[]
}

// ---------------------------------------------------------------------------
// Findings and reports
// ---------------------------------------------------------------------------

export type Level = 'ERROR' | 'WARN' | 'EVIDENCE_GAP' | 'INFO'
export type Rule =
  | 'MENU_BIJECTION'
  | 'UNREACHABLE_EDGE'
  | 'MISSING_GUIDE_EDGE'
  | 'INCOMPATIBLE_ENDING_MERGE'
  | 'POTENTIAL_DUPLICATE_ENDING'
  | 'CONDITION_REF'

export interface Finding {
  level: Level
  code: string
  sectionId?: string | null
  nodeId?: string | null
  menuId?: string | null
  scene?: string | null
  line?: number | null
  from?: string | string[] | null
  to?: string | string[] | null
  index?: number | null
  serial?: number | string | null
  targetScene?: string | null
  targetLine?: number | null
  reason?: string | null
  branch?: string | number | null
  witness?: EndingWitness | null
  breadcrumb?: unknown
  parentId?: string | null
  choiceNode?: string | null
  witnessNodeId?: string | null
  nodes?: string[] | null
  menuLine?: number | null
  page?: number | null
  targetMenuIds?: string[] | null
  [key: string]: unknown
}

export type FindingDetail = Partial<Finding> & Record<string, unknown>

export type FindingSink = (level: Level, code: string, detail?: FindingDetail) => void

export type Counts = Record<Level, number>
export type NumericStats = Record<string, Record<string, number>>

export interface TraversalMenu {
  sceneKey: string
  line: number
  node: CfgNode
}

export interface TraversalScene {
  sceneKey: string
  label: string
  fromScene: string
  line: number
}

export interface TraversalAssignment {
  sceneKey: string
  line: number
  assignment: AdaptedAssignment
}

export interface TraversalNarrative {
  sceneKey: string
  line: number
  endLine: number
  serials: Array<string | number>
  firstSerial: number | string | null
  lastSerial: number | string | null
  count: number | null
  kind?: string
  id?: string | null
  code?: string | null
  asset?: string | null
}

export interface TraversalResult {
  menus: TraversalMenu[]
  scenes: TraversalScene[]
  gaps: Gap[]
  terminals: TerminalFact[]
  assignments: TraversalAssignment[]
  narratives: TraversalNarrative[]
  stopped: Array<{ sceneKey: string; line: number; node: CfgNode }>
  gotos: Array<{ sceneKey: string; line: number; label: string | null | undefined }>
  titleMenus: Array<{ sceneKey: string; line: number }>
  calls: number
  conditionals: number
  budgetExceeded: boolean
  visited: number
}
export type LevelCounts = Record<Level, number>
export type RuleCounts = Record<Rule, number>

export interface Coverage {
  liveMenusMatched: number
  liveMenusTotal: number
  unmatched: Array<{
    sectionId: string | null
    nodeId: string | null
    menuId: string
    scene: string
    line: number
    reason: string
    guideSerials: Array<string | null>
    irSerials: string[] | null
    irMenuCount: number
  }>
}

export interface ReportFinding {
  level: Level
  rule: Rule
  sectionId: string | null
  nodeId: string | null
  scene: string | null
  line: number | null
  message: string
  witness: JsonValue
}

export interface FindingsReport {
  schemaVersion: 1
  irSha256: string
  counts: {
    error: number
    warn: number
    evidenceGap: number
    info: number
  }
  coverage: Coverage
  findings: ReportFinding[]
}

export interface ReportSummary {
  levels: LevelCounts
  rules: RuleCounts
  scenes: number
  irMenus: number
  irScenes: number
  guideSections: number
  guideMenus: number
  liveMenus: number
  legacyStats: Record<string, unknown>
  irStats: Record<string, unknown>
  domains: number
}

export interface BuildReportInput {
  ir: IndexedIrDocument
  irPath: string
  dataRoot: string
  section?: string | null
}

export interface BuildReportSuccess {
  report: FindingsReport
  summary: ReportSummary
}

export interface BuildReportFailure {
  error: string
}

export type BuildReportResult = BuildReportSuccess | BuildReportFailure

export type DiffSectionName =
  | 'scenes'
  | 'menus'
  | 'guards'
  | 'assignments'
  | 'gotos'
  | 'whiles'
  | 'terminals'
  | 'narratives'
  | 'backgrounds'

export interface DiffCounts {
  added: number
  removed: number
  changed: number
}

export interface DiffItem {
  key: string
  [key: string]: unknown
}

export interface DiffSection {
  added: DiffItem[]
  removed: DiffItem[]
  changed: Array<{ key: string; before: unknown; after: unknown }>
}

export type IrDiff = Record<DiffSectionName, DiffSection>

export type DiffSummary = Record<DiffSectionName, DiffCounts> & { total: number }

export interface IrDiffReport {
  schemaVersion: 1
  tool: string
  inputs: {
    baseline: { file: string; sha256: string }
    candidate: { file: string; sha256: string }
  }
  provenance: { before: IrProvenance | null; after: IrProvenance | null }
  summary: DiffSummary
  diff: IrDiff
}

export interface IrDiffResult {
  diff: IrDiff
  summary: DiffSummary
  report: IrDiffReport
}

export type DiffOutcome = IrDiffResult | { error: string }

// ---------------------------------------------------------------------------
// Search / trace types
// ---------------------------------------------------------------------------

export interface Gap {
  sceneKey: string | null
  line: number | null
  reason: string
}

export interface PathNode {
  sceneKey: string
  line: number | null
  kind: string
  narrative?: NarrativeSpan | null
  presentation?: PresentationSpan | null
  prev: PathNode | null
}

export interface TerminalFact {
  sceneKey: string
  line?: number | null
  kind: 'return' | 'title-menu' | 'end' | 'unresolved'
  external?: boolean
}

export interface RegisterSnapshotEntry {
  0: string
  1: number
}

export interface Trace {
  terminal: TerminalFact
  path: PathNode[]
  supported: boolean
  registers: Array<[string, number]>
}

export interface SuccessorSite {
  sceneKey: string
  line: number
  guarded: boolean
  calls: number
  supported: boolean
  path: PathNode[]
}

export interface ExploreOptions {
  maxSteps?: number
  maxVisits?: number
  target?: { sceneKey: string; line: number } | null
  stopAtMenu?: boolean
  seed?: Map<string, number> | Record<string, number> | null
  domains?: Map<string, Set<number>> | null
  defaults?: Map<string, number> | null
  targets?: GuardTarget[]
  expected?: Map<string, DefinitionValue[]>
  callersByScene?: Map<string, CallerSite[]>
  allowDefaults?: boolean
  collectAll?: boolean
  maxExternalReturns?: number | null
  [key: string]: unknown
}

export interface ExploreResult {
  sites: Map<string, SuccessorSite>
  targetReached: boolean
  targetPath: PathNode[] | null
  targetSupported: boolean
  steps: number
  budgetExceeded: boolean
  unsupportedBranches: boolean
  gaps: Gap[]
  terminals: TerminalFact[]
  traces: Trace[]
  calls: number
  guarded: boolean
  complete: boolean
}

export type EdgeProofStatus = 'feasible' | 'unsupported' | 'budget' | 'incomplete' | 'infeasible'

export interface EdgeProof {
  status: EdgeProofStatus
  path?: PathNode[] | null
  result: ExploreResult
}

export interface ValueBound {
  min: number
  max: number
}

export interface Provenance {
  kind?: 'seed' | 'default' | 'menu' | string
  scene?: string
  line?: number
  value?: number | null
}

export interface SearchEnv {
  values: Map<string, number>
  established: Set<string>
  bounds: Map<string, ValueBound>
  excluded: Map<string, Set<number>>
  tainted: Set<string>
  provenance: Map<string, Provenance>
  domains: Map<string, Set<number>> | null
}

export interface GuardTarget {
  scene: string
  line: number
  register: string
  value: number | null
  nodeId?: number
}

export interface DefinitionValue {
  scene?: string
  line: number
  value: number | null
}

export interface CallerSite {
  sceneKey: string
  id: number | null
  label: string
}

export interface GuardEvidenceMatch {
  target: GuardTarget
  definition: Provenance
  source: 'definition' | 'default'
  path: PathNode[]
}

export interface GuardRead {
  guard: { scene: string; line: number; value: number | null }
  definition: { scene?: string; line?: number; value: number | null }
  valueMatch: boolean
}

export interface GuardVisit {
  guard: { scene: string; line: number; value: number | null }
  definition: Provenance
  valueMatch: boolean
  source: string
}

export interface GuardEvidenceResult {
  matched: GuardEvidenceMatch | null
  matches: GuardEvidenceMatch[]
  reads: GuardRead[]
  guardVisits: GuardVisit[]
  steps: number
  budgetExceeded: boolean
  complete: boolean
  gaps: Gap[]
  externalReturns: number
}

// ---------------------------------------------------------------------------
// Definition / CFG analysis
// ---------------------------------------------------------------------------

export interface Definition {
  id: string
  nodeId: number
  line: number
  kind: 'assign' | 'menu'
  register: string
  op: string
  value: number | null
  choices?: Array<{ index: number; serial: string | null; line: number | null }>
}

export interface DefUseAnalysis {
  sceneKey: string
  cfg: Cfg
  preds: Map<number, number[]>
  defs: Map<string, Definition>
  gen: Map<number, Definition[]>
  inSets: Map<number, Set<string>>
  outSets: Map<number, Set<string>>
  reachingAt(nodeId: number): Definition[]
  reachingByRegister(nodeId: number): Map<string, Definition[]>
  guardSites(register: string, value?: number | null): Array<{ node: CfgNode; arm: CfgArm }>
}

export interface DerivedWritesResult {
  registers: string[]
  values: Record<string, number | null>
  defs?: Record<string, Array<{ line: number; value: number | null }>>
  complete: boolean
  reason: string | null
}
