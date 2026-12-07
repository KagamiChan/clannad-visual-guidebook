// Structured parser for the story subset of Siglus `.ss` that emits the
// internal Formal Game Logic IR nodes later serialized as compact tuples.
// Dialogue and choice text never reach the IR: presentation statements are
// discarded at parse time, and expressions are reduced to register/literal/
// opaque ASTs.
//
// Dialogue is not allowed to disappear completely, though. Every `@mes` call
// becomes a text-free `nar` span carrying source lines and message serials.
// Distinct terminal presentation (ending movies, credits and CG calls) becomes
// a text-free cue boundary. Static background changes become text-free `bg`
// observations with an opaque asset-equivalence ID. All of them count as
// observable effects, so a guard whose only remaining body is presentation is
// not collapsed and the flags it reads stay live.
//
// Structural constructs mirrored from the actual Build 6751983 scripts:
//   - `IF/ELSEIF/ELSE` with both block and inline (`{ ... }`) bodies.
//   - `SWITCH/CASE` (no fallthrough in the CLANNAD scripts; `BREAK` is kept).
//   - `WHILE`, `FOR` (lowered to initializer + WHILE + step) and `BREAK`.
//   - `SELMSG/SELBTN/SEL` menus with `@mes_sel`/`@mes_str` serials.
//   - `GOTO/GOSUB`, `JUMP`, `FARCALL`, `RETURN`, `RETURNMENU`.
//   - Logic-bearing `.inc` macros, expanded at the call site.
//
// `@@IF(...)` is a naming variant macro (`#define @@IF(呼称＿渚→朋也){...}`).
// It only switches which name is printed, so it is represented as an opaque
// guard and its branches are reduced normally instead of inlining string ops.

import crypto from 'node:crypto'
import { foldConstant, parseExpression } from './parse-expr.ts'
import { stripBlockComments, stripLineComment } from './parse-inc.ts'
import type {
  BinaryOperator,
  ExprAst,
  LogicArm,
  LogicBody,
  LogicIfNode,
  LogicMenuNode,
  LogicNode,
  LogicSwitchNode,
  LogicWhileNode,
  MacroResolver,
  ParsedMenuChoice,
  ParsedScene,
  ParsedSceneMenu,
  ParseExpressionResult,
  ParserStats,
  Register,
  SceneParseResult,
  SceneParserOptions,
  SymbolTable,
} from './types.ts'

interface BlockFrame {
  type: 'root' | 'if' | 'switch' | 'while'
  node?: LogicNode
  body: LogicBody
  onClose?: () => void
}

// Real-time visual subroutines are compiled like every other scene: counters,
// entry labels and guards are kept at their own coordinates, while front/screen
// drawing calls are erased by the statement parser. This set is the escape
// hatch for a scene that later proves untranslatable; it is intentionally empty
// for Build 6751983.
export const OPAQUE_SCENES = new Set<string>()

const IF_RE = /^\s*(?:(@@?)IF|IF)\s*\(/i
const ELSEIF_RE = /^\s*ELSEIF\s*\(/i
const ELSE_RE = /^\s*ELSE\b/i
const CLOSE_ELSE_RE = /^\s*\}\s*ELSE\b/i
const CLOSE_ELSEIF_RE = /^\s*\}\s*ELSE\s*IF\s*\(/i
const SWITCH_RE = /^\s*SWITCH\s*\(/i
const WHILE_RE = /^\s*WHILE\s*\(/i
const FOR_RE = /^\s*FOR\s*\(/i
const CASE_RE = /^\s*(CASE|DEFAULT)\s*(?:\(([^)]*)\))?/i
const GOTO_RE = /^\s*GOTO\s+#([A-Za-z_][A-Za-z0-9_]*)/i
const GOSUB_RE = /^\s*GOSUB\b.*?#([A-Za-z_][A-Za-z0-9_]*)/i
const DYNAMIC_GOSUB_RE = /\bGOSUB\s*\(/i
const JUMP_RE = /^\s*JUMP\s*\(\s*"?seen(\d+)"?\s*(?:,\s*(\d+))?\s*\)/i
const JUMP_ANY_RE = /^\s*JUMP\s*\(/i
const FARCALL_RE = /^\s*FARCALL\s*\(\s*"?seen(\d+)"?\s*(?:,\s*(\d+))?[^)]*\)/i
const FARCALL_ANY_RE = /^\s*FARCALL\s*\(/i
const RETURN_RE = /^\s*RETURN\b/i
const RETURNMENU_RE = /^\s*@?RETURNMENU(?:_NOFADEOUT)?\b/i
const BREAK_RE = /^\s*BREAK\b/i
const LABEL_RE = /^\s*#([A-Za-z_][A-Za-z0-9_]*)/
const DIRECTIVE_RE = /^\s*#\s*(IN|OUT)\b/i
const MENU_RE = /^\s*(?:([^\s=]+)\s*=\s*)?(SELMSG|SELBTN|SEL)\s*\(/
const REGISTER_REF_RE = /\b([FGZALKS])\s*\[\s*0*(\d+)\s*\]/g

// Message statements are dialogue/narration. `@mes_par0..3` are the parallel
// display variants; both keep their source serials and nothing else. Some
// Build 6751983 lines prefix the message with a presentation command
// (`@SIZE(36)@mes(...)`), so the scan is not anchored to the line start.
const MESSAGE_RE = /@?mes(?:_par\d+)?\s*\(\s*(\d+)/g
// Named ending presentations and movie calls. These are rare enough to keep
// whenever they occur; CG cues are scoped to terminal tails below so ordinary
// scene visuals do not flood the IR.
const NAMED_CUE_RES: Array<[RegExp, string]> = [
  [/^@KOTOMI_EPILOGUE\b/i, 'epilogue'],
  // `@You_Are_Die!` is a logic macro (FARCALL(seen9074,01)); it is kept as
  // structured control flow instead of being swallowed as a cue.
  [/^@?MOVPLAY(?:WAIT|WAITKEY)?\b/i, 'movie'],
  [/(?:^|\.)create_movie(?:_loop)?\b/i, 'movie'],
  [/(?:^|\.)resume_movie\b/i, 'movie'],
  [/\bmov\.play_wait(?:_key)?\b/i, 'movie'],
]

// Presentation commands are erased before coalescing. This list is applied
// only to statements that the structural parser did not already understand;
// anything with register/control effects that is not listed here becomes an
// explicit `opaque` boundary instead of being silently dropped.
const PRESENTATION_COMMAND_RE = new RegExp(
  '^(?:' +
    [
      '@?(?:MPLAY|MPLAYONESHOT|BC|BG|HAIKEI|KOE|FADE|WAIT|TIMEWAIT|SHAKE|SIZE|pcmplay|shake|fade)',
      '@?(?:wipe_|PSC_|OBJ_|obj_|DNAME_|MASTER_COUNTER|CC|ON|OFF|ゾリオン)',
      'front\\.',
      'disp\\b',
      'input\\.',
      'counter\\[',
      'script\\.',
      'syscom\\.',
      'mouse\\.',
      'screen\\.',
      'bgm\\.',
      'pcmch\\.',
      'PRINT\\b',
      '\\$[A-Za-z_]',
    ].join('|') +
    ')',
  'i',
)

function namedCue(text: string): string | null {
  for (const [re, cue] of NAMED_CUE_RES) {
    if (re.test(text)) return cue
  }
  return null
}

// Static background changes use `@HAIKEI=(resource)` (the common story
// macro) and `@BG(resource, mode)`. The engine treats resource names
// case-insensitively, so normalise before deriving an opaque equivalence ID.
// The ID is a truncated SHA-256 digest: equal resources share it, differing
// resources do not, and no raw filename reaches the IR.
const HAIKEI_RE = /^@HAIKEI\s*=\s*\(([\s\S]*)\)\s*$/i
const BG_RE = /^@BG\s*\(([^)]*)\)/i

function normalizeAsset(value: unknown): string {
  let text = String(value || '').trim()
  const translated = text.match(/^\$filename_translate\s*\(([\s\S]*)\)$/i)
  if (translated) text = translated[1].trim()
  return text
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

function assetId(value: unknown): string | null {
  const normalized = normalizeAsset(value)
  if (!normalized) return null
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 8)
}

function backgroundAsset(text: string): string | null {
  const haikei = text.match(HAIKEI_RE)
  if (haikei) return assetId(haikei[1])
  const bg = text.match(BG_RE)
  if (bg) return assetId((bg[1].split(',')[0] ?? '').trim())
  return null
}

function registerTokensIn(text: unknown): string[] {
  const tokens = new Set<string>()
  REGISTER_REF_RE.lastIndex = 0
  let match
  while ((match = REGISTER_REF_RE.exec(String(text || '')))) {
    tokens.add(`${match[1]}${Number(match[2])}`)
  }
  return [...tokens].sort()
}

function exprRegisters(ast: ExprAst | null | undefined, out: Set<string>): Set<string> {
  if (!ast || typeof ast !== 'object') return out
  if (ast.op === 'reg') {
    out.add(`${ast.scope}${ast.slot}`)
    return out
  }
  const record = ast as unknown as Record<string, unknown>
  for (const key of ['left', 'right', 'value', 'source', 'needle']) {
    const child = record[key]
    if (child && typeof child === 'object') exprRegisters(child as ExprAst, out)
  }
  return out
}

// Conservative but honest effect summary for an opaque interaction boundary:
// reads are guard/expression reads, writes are assignment/menu targets and
// explicit opaque writes. No register is invented.
function collectNodeEffects(body: LogicBody, reads: Set<string>, writes: Set<string>): { reads: string[]; writes: string[] } {
  for (const node of body) {
    if (node.op === 'assign') {
      exprRegisters(node.expr, reads)
      if (node.assignOp !== '=') reads.add(`${node.reg.scope}${node.reg.slot}`)
      writes.add(`${node.reg.scope}${node.reg.slot}`)
    } else if (node.op === 'menu') {
      if (node.var) writes.add(`${node.var.scope}${node.var.slot}`)
    } else if (node.op === 'opaque') {
      for (const register of node.reads || []) reads.add(register)
      for (const register of node.writes || []) writes.add(register)
    } else if (node.op === 'if') {
      for (const arm of node.arms) {
        exprRegisters(arm.cond, reads)
        collectNodeEffects(arm.body, reads, writes)
      }
      if (node.elseBody) collectNodeEffects(node.elseBody, reads, writes)
    } else if (node.op === 'switch') {
      exprRegisters(node.expr, reads)
      for (const item of node.cases) {
        for (const value of item.values) exprRegisters(value, reads)
        collectNodeEffects(item.body, reads, writes)
      }
    } else if (node.op === 'while') {
      exprRegisters(node.cond, reads)
      collectNodeEffects(node.body, reads, writes)
    }
  }
  return { reads: [...reads].sort(), writes: [...writes].sort() }
}

function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return starts
}

function lineAt(starts: number[], offset: number): number {
  let lo = 0
  let hi = starts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return hi + 1
}

function findMatching(text: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0
  let quote = ''
  let escaped = false
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function splitTopLevel(
  body: string,
  starts: number[],
  baseOffset: number,
): Array<{ text: string; offset: number }> {
  const args: Array<{ text: string; offset: number }> = []
  let value = ''
  let depth = 0
  let quote = ''
  let escaped = false
  let argOffset = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      value += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      value += ch
      continue
    }
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      args.push({ text: value, offset: argOffset })
      value = ''
      argOffset = i + 1
      continue
    }
    value += ch
  }
  if (value.trim()) args.push({ text: value, offset: argOffset })
  return args.map((arg) => {
    const leading = arg.text.length - arg.text.trimStart().length
    return { text: arg.text.trim(), offset: baseOffset + arg.offset + leading }
  })
}

function normalizeSerial(raw: unknown): number | null {
  const digits = String(raw || '').replace(/\D/g, '')
  return digits ? Number(digits) : null
}

function lookupRegister(value: unknown, symbols: SymbolTable): Register | null {
  const text = String(value || '').trim()
  if (!text) return null
  const direct = text.match(/^([FGZALKS])\s*\[\s*([\s\S]+?)\s*\]$/)
  if (direct) {
    const { ast } = parseExpression(direct[2], symbols)
    const slot = foldConstant(ast)
    if (slot == null || slot < 0) return null
    return { scope: direct[1], slot }
  }
  if (!/^[＠@]/.test(text)) return null
  const symbol = symbols.get(text)
  if (symbol && symbol.kind === 'register') {
    return { scope: symbol.scope, slot: symbol.slot }
  }
  return null
}

function assignmentOperator(text: string): { index: number; op: string } | null {
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (depth !== 0) continue
    if (ch === '=' && text[i + 1] !== '=' && !/[=!<>]/.test(text[i - 1] || '')) {
      return { index: i, op: '=' }
    }
    if ((ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') && text[i + 1] === '=') {
      return { index: i, op: `${ch}=` }
    }
  }
  return null
}

// Split statements that share a line, e.g. `＠x = @STR FARCALL(seen9071,12)`
// or `@mes(...)FARCALL(seen0001)@RET` (no whitespace between commands).
function splitStatements(text: string): string[] {
  const parts: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(' || ch === '[') {
      depth++
      continue
    }
    if (ch === ')' || ch === ']') {
      depth--
      continue
    }
    if (depth !== 0 || i === start) continue
    if (!/[\s)]/.test(text[i - 1])) continue
    // `L[12] = GOSUB(K[0])` is a call whose return value is assigned; splitting
    // before GOSUB would turn the dynamic call into a false static label jump.
    if (/[=+\-*/]\s*$/.test(text.slice(start, i))) continue
    if (!/^(?:FARCALL|JUMP|GOTO|GOSUB|RETURNMENU|RETURN)\b/i.test(text.slice(i))) continue
    parts.push(text.slice(start, i).trim())
    start = i
  }
  parts.push(text.slice(start).trim())
  return parts.filter(Boolean)
}

class SceneParser {
  file: string
  symbols: SymbolTable
  macros: MacroResolver
  serialByRegister: Map<string, number>
  lineOverride: number | null
  depth: number
  cleaned: string
  starts: number[]
  lines: string[]
  menus: ParsedSceneMenu[]
  stats: ParserStats
  unknownNames: Map<string, number>
  root: { body: LogicBody }
  stack: BlockFrame[]

  constructor(source: unknown, options: SceneParserOptions) {
    this.file = options.file
    this.symbols = options.symbols
    this.macros = options.macros
    // S-register -> `@mes_str` serial map, used for SELBTN slots whose text is
    // a pre-composed string variable (seen1002/1003/1004/1005/1006/1008/1009).
    this.serialByRegister = options.serialByRegister || new Map()
    this.lineOverride = options.lineOverride ?? null
    this.depth = options.depth ?? 0
    this.cleaned = stripBlockComments(String(source || '').replace(/^\uFEFF/, ''))
    this.starts = lineStarts(this.cleaned)
    this.lines = this.cleaned.split(/\r?\n/)
    this.menus = []
    this.stats = {
      rawIfs: 0,
      rawMenus: 0,
      rawAssigns: 0,
      logicMacroCalls: 0,
      inlineExpansions: 0,
      droppedUnresolvedLhs: 0,
      droppedStringRegister: 0,
      droppedPresentation: 0,
      dynamicJumps: 0,
      opaqueConditions: 0,
      opaqueStatements: 0,
      forLoops: 0,
    }
    this.unknownNames = new Map()
    this.root = { body: [] }
    this.stack = [{ type: 'root', body: this.root.body }]
  }

  lineOf(index: number): number {
    return this.lineOverride == null ? index + 1 : this.lineOverride
  }

  push(node: LogicNode): void {
    this.top().body.push(node)
  }

  pushNarrative(serials: number[], line: number): void {
    if (!serials.length) return
    this.push({ op: 'nar', line, endLine: line, serials })
  }

  top(): BlockFrame {
    return this.stack[this.stack.length - 1] ?? { type: 'root', body: this.root.body }
  }

  noteUnknown(name: string): void {
    this.unknownNames.set(name, (this.unknownNames.get(name) || 0) + 1)
  }

  parseCondition(text: string): ExprAst {
    const parsed = parseExpression(text, this.symbols)
    this.noteUnknownFrom(parsed)
    if (parsed.ast.op === 'opaque') this.stats.opaqueConditions++
    return parsed.ast
  }

  noteUnknownFrom(parsed: ParseExpressionResult): void {
    for (const name of parsed.unknownNames || []) {
      if (String(name).startsWith('＠')) this.noteUnknown(name)
    }
  }

  opaque(line: number, target: string, text: unknown): LogicNode {
    this.stats.opaqueStatements++
    return { op: 'opaque', line, target, reads: registerTokensIn(text), writes: [] }
  }

  loopSourceText(lineIndex: number): string {
    const brace = this.lines[lineIndex].indexOf('{')
    if (brace < 0) return ''
    const open = this.starts[lineIndex] + brace
    const close = findMatching(this.cleaned, open, '{', '}')
    return close < 0 ? '' : this.cleaned.slice(open + 1, close)
  }

  insertLoopBoundary(
    parentBody: LogicBody,
    node: LogicWhileNode,
    lineIndex: number,
    extraBody: LogicNode[] = [],
  ): void {
    const bodyText = this.loopSourceText(lineIndex)
    const interactive = /\binput\.|mouse\.|script\.check_skip/i.test(bodyText)
    const animated = /front\.object|rotate_z_eve|\.wait_key|counter\[|@PSC_/i.test(bodyText)
    if (!interactive && !animated) return
    const reads = new Set<string>()
    exprRegisters(node.cond, reads)
    collectNodeEffects([...node.body, ...extraBody], reads, new Set<string>())
    const writes = new Set<string>()
    collectNodeEffects([...node.body, ...extraBody], new Set<string>(), writes)
    const index = parentBody.indexOf(node)
    if (index < 0) return
    this.stats.opaqueStatements++
    parentBody.splice(index, 0, {
      op: 'opaque',
      line: node.line,
      target: interactive ? 'interaction-loop' : 'animation-loop',
      reads: [...reads].sort(),
      writes: [...writes].sort(),
    })
  }

  run(): SceneParseResult {
    for (let i = 0; i < this.lines.length; i++) {
      const raw = this.lines[i] ?? ''
      const text = stripLineComment(raw).trim()
      if (!text) continue
      if (DIRECTIVE_RE.test(text)) continue

      // `}else{` and `}elseIF(...)` must be handled before the generic brace.
      if (CLOSE_ELSEIF_RE.test(text) || CLOSE_ELSE_RE.test(text)) {
        const ifNode = this.top()
        if (ifNode.type === 'if') {
          const node = ifNode.node as LogicIfNode
          const isElseIf = CLOSE_ELSEIF_RE.test(text)
          if (isElseIf) {
            const open = text.indexOf('(', text.indexOf('IF'))
            const close = findMatching(text, open, '(', ')')
            const cond = close >= 0 ? text.slice(open + 1, close) : ''
            const body: LogicBody = []
            node.arms.push({ line: this.lineOf(i), cond: this.parseCondition(cond), body })
            ifNode.body = body
            const after = close >= 0 ? text.slice(close + 1).trim() : ''
            if (after.startsWith('{') && after.includes('}')) {
              const inner = after.slice(1, after.lastIndexOf('}')).trim()
              body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
            }
          } else {
            const body: LogicBody = []
            node.elseBody = body
            ifNode.body = body
            const after = text.replace(/^\s*\}\s*ELSE\s*/i, '').trim()
            if (after.startsWith('{') && after.includes('}')) {
              const inner = after.slice(1, after.lastIndexOf('}')).trim()
              body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
            }
          }
          continue
        }
      }

      if (ELSE_RE.test(text)) {
        const top = this.top()
        let target: BlockFrame | null = top.type === 'if' ? top : null
        if (!target) {
          const body = top.body
          const last = body[body.length - 1]
          if (last && last.op === 'if' && last.elseBody == null) {
            target = { type: 'if', node: last, body: last.arms?.[0]?.body ?? [] }
          }
        }
        if (target) {
          const node = target.node as LogicIfNode
          const body: LogicBody = []
          node.elseBody = body
          const after = text.replace(/^\s*ELSE\s*/i, '').trim()
          if (after.startsWith('{') && after.includes('}')) {
            const inner = after.slice(1, after.lastIndexOf('}')).trim()
            body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
          } else {
            target.body = body
            if (this.top() !== target) this.stack.push(target)
          }
        }
        continue
      }

      if (ELSEIF_RE.test(text)) {
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const cond = close >= 0 ? text.slice(open + 1, close) : ''
        const top = this.top()
        let target: BlockFrame | null = top.type === 'if' ? top : null
        if (!target) {
          const body = top.body
          const last = body[body.length - 1]
          if (last && last.op === 'if') {
            target = { type: 'if', node: last, body: last.arms?.[0]?.body ?? [] }
          }
        }
        if (target) {
          const node = target.node as LogicIfNode
          const body: LogicBody = []
          node.arms.push({ line: this.lineOf(i), cond: this.parseCondition(cond), body })
          const after = close >= 0 ? text.slice(close + 1).trim() : ''
          if (after.startsWith('{') && after.includes('}')) {
            const inner = after.slice(1, after.lastIndexOf('}')).trim()
            body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
          } else {
            target.body = body
            if (this.top() !== target) this.stack.push(target)
          }
        }
        continue
      }

      const ifMatch = text.match(IF_RE)
      if (ifMatch) {
        const open = text.indexOf('(', ifMatch.index ?? 0)
        const close = findMatching(text, open, '(', ')')
        const condText = close >= 0 ? text.slice(open + 1, close) : ''
        const isNameVariant = ifMatch[1] === '@@'
        const arm: LogicArm = {
          line: this.lineOf(i),
          cond: isNameVariant
            ? { op: 'opaque', code: 'name-variant' }
            : this.parseCondition(condText),
          body: [],
        }
        const node: LogicIfNode = { op: 'if', line: this.lineOf(i), arms: [arm], elseBody: null }
        this.stats.rawIfs++
        this.push(node)
        const after = close >= 0 ? text.slice(close + 1).trim() : ''
        if (after.startsWith('{')) {
          const inline = after.slice(1)
          if (inline.includes('}')) {
            const inner = inline.slice(0, inline.lastIndexOf('}')).trim()
            arm.body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
          } else {
            this.stack.push({ type: 'if', node, body: arm.body })
          }
        } else if (after) {
          // Brace-less single-statement body on the IF line itself:
          // `IF(cond)\t＠x=1`.
          arm.body.push(...this.parseInlineNodes(after, this.lineOf(i)))
        } else {
          const nextIndex = this.nextCodeIndex(i + 1)
          const next = nextIndex >= 0 ? stripLineComment(this.lines[nextIndex]).trim() : ''
          const singleLineBody =
            next &&
            !next.startsWith('{') &&
            !next.startsWith('}') &&
            !/^(?:ELSE|ELSEIF)\b/i.test(next) &&
            !MENU_RE.test(next) &&
            !/^(?:IF|SWITCH|WHILE|FOR)\b/i.test(next)
          if (singleLineBody) {
            // Brace-less body on the following line; consume exactly that line
            // so later statements stay in the enclosing block.
            arm.body.push(...this.parseInlineNodes(next, this.lineOf(nextIndex)))
            i = nextIndex
          } else {
            this.stack.push({ type: 'if', node, body: arm.body })
          }
        }
        continue
      }

      const forMatch = text.match(FOR_RE)
      if (forMatch) {
        const open = text.indexOf('(', forMatch.index)
        const close = findMatching(text, open, '(', ')')
        const inner = close >= 0 ? text.slice(open + 1, close) : ''
        const args = splitTopLevel(inner, this.starts, this.starts[i] + open + 1).map((arg) => arg.text)
        const init = args[0] ? this.parseAssignment(args[0], this.lineOf(i)) : null
        const cond: ExprAst = args[1]
          ? this.parseCondition(args[1])
          : { op: 'opaque', code: 'unparsed-tail' }
        const step = args[2] ? this.parseAssignment(args[2], this.lineOf(i)) : null
        this.stats.forLoops++
        if (init?.node) this.push(init.node)
        const parentBody = this.top().body
        const node: LogicWhileNode = { op: 'while', line: this.lineOf(i), cond, body: [] }
        this.push(node)
        const stepNode = step?.node ?? null
        const stepNodes: LogicNode[] = stepNode ? [stepNode] : []
        const appendStep = stepNode ? () => node.body.push(stepNode) : null
        const after = close >= 0 ? text.slice(close + 1).trim() : ''
        if (after.startsWith('{')) {
          const inline = after.slice(1)
          if (inline.includes('}')) {
            const innerBody = inline.slice(0, inline.lastIndexOf('}')).trim()
            node.body.push(...this.parseInlineNodes(innerBody, this.lineOf(i)))
            if (appendStep) appendStep()
            this.insertLoopBoundary(parentBody, node, i, stepNodes)
          } else {
            this.stack.push({
              type: 'while',
              node,
              body: node.body,
              onClose: () => {
                if (appendStep) appendStep()
                this.insertLoopBoundary(parentBody, node, i, stepNodes)
              },
            })
          }
        } else {
          this.stack.push({
            type: 'while',
            node,
            body: node.body,
            onClose: () => {
              if (appendStep) appendStep()
              this.insertLoopBoundary(parentBody, node, i, stepNodes)
            },
          })
        }
        continue
      }

      if (SWITCH_RE.test(text)) {
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const exprText = close >= 0 ? text.slice(open + 1, close) : ''
        const node: LogicSwitchNode = {
          op: 'switch',
          line: this.lineOf(i),
          expr: this.parseCondition(exprText),
          cases: [],
        }
        this.push(node)
        this.stack.push({ type: 'switch', node, body: [] })
        continue
      }

      if (WHILE_RE.test(text)) {
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const condText = close >= 0 ? text.slice(open + 1, close) : ''
        const parentBody = this.top().body
        const node: LogicWhileNode = {
          op: 'while',
          line: this.lineOf(i),
          cond: this.parseCondition(condText),
          body: [],
        }
        this.push(node)
        const after = close >= 0 ? text.slice(close + 1).trim() : ''
        if (after.startsWith('{') && after.slice(1).includes('}')) {
          const inner = after.slice(1).slice(0, after.slice(1).lastIndexOf('}')).trim()
          node.body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
          this.insertLoopBoundary(parentBody, node, i)
        } else {
          this.stack.push({
            type: 'while',
            node,
            body: node.body,
            onClose: () => this.insertLoopBoundary(parentBody, node, i),
          })
        }
        continue
      }

      if (CASE_RE.test(text) && this.top().type === 'switch') {
        const match = text.match(CASE_RE)
        if (!match) continue
        const switchNode = this.top().node as LogicSwitchNode
        const values: ExprAst[] = []
        if ((match[1] ?? '').toUpperCase() !== 'DEFAULT' && match[2] != null) {
          for (const part of match[2].split(',')) {
            const parsed = parseExpression(part.trim(), this.symbols)
            this.noteUnknownFrom(parsed)
            values.push(parsed.ast)
          }
        }
        const body: LogicBody = []
        switchNode.cases.push({ line: this.lineOf(i), values, body })
        this.top().body = body
        const rest = text.slice(match[0].length).trim()
        if (rest) this.appendInline(rest, this.lineOf(i))
        continue
      }

      if (/^\s*\}/.test(text)) {
        const next = this.nextCodeLine(i + 1)
        // A standalone `}` before `ELSE`/`ELSEIF` closes an arm, not the IF.
        // A following `}else{` belongs to an enclosing block and must NOT
        // suppress this pop (seen3418:ss:760/762).
        if (next != null && (ELSEIF_RE.test(next) || ELSE_RE.test(next))) {
          continue
        }
        if (this.stack.length > 1) {
          const frame = this.stack.pop()
          if (frame && typeof frame.onClose === 'function') frame.onClose()
        }
        continue
      }

      if (RETURNMENU_RE.test(text)) {
        this.push({ op: 'returnmenu', line: this.lineOf(i) })
        continue
      }
      if (RETURN_RE.test(text)) {
        this.push({ op: 'return', line: this.lineOf(i) })
        continue
      }
      const jump = text.match(JUMP_RE) || text.match(FARCALL_RE)
      if (jump) {
        const isFar = /^FARCALL/i.test(text)
        const node: LogicNode = {
          op: isFar ? 'farcall' : 'jump',
          line: this.lineOf(i),
          scene: (jump[1] ?? '').padStart(4, '0'),
          z: jump[2] != null ? Number(jump[2]) : 0,
        }
        this.push(node)
        if (isFar && node.op === 'farcall' && node.scene === '9999')
          this.push({ op: 'cue', line: this.lineOf(i), cue: 'credits' })
        continue
      }
      if (JUMP_ANY_RE.test(text) || FARCALL_ANY_RE.test(text)) {
        this.stats.dynamicJumps++
        this.push({
          op: 'opaque',
          line: this.lineOf(i),
          target: /^JUMP/i.test(text) ? 'dynamic-jump' : 'dynamic-farcall',
          reads: registerTokensIn(text),
          writes: [],
        })
        continue
      }
      const goto = text.match(GOTO_RE)
      if (goto) {
        this.push({ op: 'goto', line: this.lineOf(i), label: goto[1].toUpperCase() })
        continue
      }
      const gosub = text.match(GOSUB_RE)
      if (gosub) {
        this.push({ op: 'gosub', line: this.lineOf(i), label: gosub[1].toUpperCase() })
        continue
      }
      if (BREAK_RE.test(text)) {
        this.push({ op: 'break', line: this.lineOf(i) })
        continue
      }

      const menu = this.tryParseMenu(i)
      if (menu) {
        i = menu.endLine - 1
        continue
      }

      const label = text.match(LABEL_RE)
      if (label) {
        this.push({ op: 'label', line: this.lineOf(i), name: label[1].toUpperCase() })
        continue
      }

      for (const statement of splitStatements(text)) {
        this.parseSimple(statement, this.lineOf(i))
      }
    }
    return { body: this.root.body, menus: this.menus, stats: this.stats }
  }

  nextCodeIndex(start: number): number {
    for (let i = start; i < this.lines.length; i++) {
      const text = stripLineComment(this.lines[i]).trim()
      if (text) return i
    }
    return -1
  }

  nextCodeLine(start: number): string | null {
    const index = this.nextCodeIndex(start)
    return index < 0 ? null : stripLineComment(this.lines[index]).trim()
  }

  parseInlineNodes(inner: string, line: number, depth = this.depth): LogicBody {
    const sub = new SceneParser(inner, {
      file: this.file,
      symbols: this.symbols,
      macros: this.macros,
      serialByRegister: this.serialByRegister,
      lineOverride: line,
      depth,
    })
    const result = sub.run()
    for (const menu of result.menus) this.menus.push(menu)
    this.mergeStats(result.stats)
    for (const [name, count] of sub.unknownNames) {
      this.unknownNames.set(name, (this.unknownNames.get(name) || 0) + count)
    }
    return result.body
  }

  appendInline(inner: string, line: number): void {
    if (!inner) return
    for (const node of this.parseInlineNodes(inner, line)) this.push(node)
  }

  mergeStats(stats: ParserStats): void {
    for (const key of Object.keys(this.stats)) {
      if (typeof stats[key] === 'number') this.stats[key] += stats[key]
    }
  }

  tryParseMenu(start: number): { endLine: number } | null {
    const line = this.lines[start]
    const match = line.match(MENU_RE)
    if (!match) return null
    const keywordIndex = line.indexOf(match[2], match.index)
    const openIndex = this.starts[start] + line.indexOf('(', keywordIndex)
    const closeIndex = findMatching(this.cleaned, openIndex, '(', ')')
    if (closeIndex < 0) return null
    const endLine = lineAt(this.starts, closeIndex)
    const body = this.cleaned.slice(openIndex + 1, closeIndex)
    const args = splitTopLevel(body, this.starts, openIndex + 1)
    const choices: ParsedMenuChoice[] = args.map((arg, index) => {
      const mesSel = arg.text.match(/@mes_sel\s*\(\s*(\d+)/)
      const mesStr = mesSel ? null : arg.text.match(/@mes_str\s*\(\s*(\d+)/)
      const serialMatch = mesSel || mesStr
      let serial = serialMatch ? normalizeSerial(serialMatch[1]) : null
      let evidence: 'literal' | 'variable' | null = serial != null ? 'literal' : null
      if (serial == null) {
        const ref = lookupRegister(arg.text.replace(/\s+/g, ''), this.symbols)
        if (ref && (ref.scope === 'S' || ref.scope === 'K')) {
          const mapped = this.serialByRegister.get(`${ref.scope}[${ref.slot}]`)
          if (mapped != null) {
            serial = mapped
            evidence = 'variable'
          }
        }
      }
      return {
        index,
        line: lineAt(this.starts, arg.offset),
        serial,
        serialEvidence: evidence,
        dynamic: serial == null,
        kind: mesSel ? 'mes_sel' : mesStr ? 'mes_str' : serial != null ? 'variable' : 'dynamic',
      }
    })
    const register = lookupRegister(match[1], this.symbols)
    const node: LogicMenuNode = {
      op: 'menu',
      line: this.lineOf(start),
      endLine,
      kind: match[2] ?? 'SEL',
      var:
        register && register.scope !== 'S' && register.scope !== 'K'
          ? { scope: register.scope, slot: register.slot }
          : null,
      choices,
    }
    this.stats.rawMenus++
    this.push(node)
    this.menus.push({
      scene: null,
      line: node.line,
      endLine,
      kind: node.kind,
      var: node.var,
      serials: choices.map((choice) => choice.serial),
      dynamic: choices.filter((choice) => choice.dynamic).length,
      choices: choices.map((choice) => ({
        index: choice.index,
        line: choice.line,
        serial: choice.serial,
        serialEvidence: choice.serialEvidence,
      })),
    })
    return { endLine }
  }

  parseAssignment(text: string, line: number): { matched: boolean; node: LogicNode | null } {
    const assignment = assignmentOperator(text)
    if (!assignment) return { matched: false, node: null }
    const lhs = text.slice(0, assignment.index).trim()
    const rhs = text.slice(assignment.index + assignment.op.length).trim()
    const register = lookupRegister(lhs, this.symbols)
    if (!register) {
      if (/^＠/.test(lhs)) {
        this.stats.droppedUnresolvedLhs++
        this.noteUnknown(lhs)
        return {
          matched: true,
          node: { op: 'opaque', line, target: 'unresolved-assign', reads: registerTokensIn(rhs), writes: [] },
        }
      }
      if (/^[FGZALKS]\s*\[/.test(lhs)) {
        return {
          matched: true,
          node: { op: 'opaque', line, target: 'dynamic-register-index', reads: registerTokensIn(text), writes: [] },
        }
      }
      return { matched: true, node: null }
    }
    if (register.scope === 'S' || register.scope === 'K') {
      if (!rhs) return { matched: true, node: null }
      const parsed = parseExpression(rhs, this.symbols)
      this.noteUnknownFrom(parsed)
      return {
        matched: true,
        node: { op: 'assign', line, reg: register, assignOp: '=', expr: parsed.ast },
      }
    }
    if (!rhs) return { matched: true, node: null }
    this.stats.rawAssigns++
    const parsed = parseExpression(rhs, this.symbols)
    this.noteUnknownFrom(parsed)
    let op = assignment.op
    let expr = parsed.ast
    if (op !== '=' && op !== '+=' && op !== '-=') {
      // The tuple contract only has =, += and -=. Preserve *=, /= and %= by
      // lowering them to an explicit binary expression under `=`.
      op = '='
      expr = {
        op: assignment.op.slice(0, 1) as BinaryOperator,
        left: { op: 'reg', scope: register.scope, slot: register.slot },
        right: parsed.ast,
      }
    }
    return { matched: true, node: { op: 'assign', line, reg: register, assignOp: op, expr } }
  }

  parseSimple(text: string, line: number): void {
    const jump = text.match(JUMP_RE) || text.match(FARCALL_RE)
    if (jump) {
      const isFar = /^FARCALL/i.test(text)
      const node: LogicNode = {
        op: isFar ? 'farcall' : 'jump',
        line,
        scene: (jump[1] ?? '').padStart(4, '0'),
        z: jump[2] != null ? Number(jump[2]) : 0,
      }
      this.push(node)
      if (isFar && node.op === 'farcall' && node.scene === '9999')
        this.push({ op: 'cue', line, cue: 'credits' })
      return
    }
    if (JUMP_ANY_RE.test(text) || FARCALL_ANY_RE.test(text)) {
      this.stats.dynamicJumps++
      this.push({
        op: 'opaque',
        line,
        target: /^JUMP/i.test(text) ? 'dynamic-jump' : 'dynamic-farcall',
        reads: registerTokensIn(text),
        writes: [],
      })
      return
    }
    const goto = text.match(GOTO_RE)
    if (goto) {
      this.push({ op: 'goto', line, label: goto[1].toUpperCase() })
      return
    }
    if (DYNAMIC_GOSUB_RE.test(text)) {
      const assignment = assignmentOperator(text)
      const writes = assignment ? registerTokensIn(text.slice(0, assignment.index)) : []
      const reads = registerTokensIn(text).filter((token) => !writes.includes(token))
      this.stats.opaqueStatements++
      this.push({ op: 'opaque', line, target: 'dynamic-gosub', reads, writes })
      return
    }
    const gosub = text.match(GOSUB_RE)
    if (gosub) {
      this.push({ op: 'gosub', line, label: gosub[1].toUpperCase() })
      return
    }
    if (RETURN_RE.test(text)) {
      this.push({ op: 'return', line })
      return
    }
    if (RETURNMENU_RE.test(text)) {
      this.push({ op: 'returnmenu', line })
      return
    }
    if (BREAK_RE.test(text)) {
      this.push({ op: 'break', line })
      return
    }

    // `wait_key` is an input wait, not a pure visual delay: keep it as an
    // explicit interaction boundary. `timewait_key` is the timed variant and
    // matches the same suffix.
    if (/\bwait_key\b/i.test(text)) {
      this.push(this.opaque(line, 'input-wait', text))
      return
    }

    const asset = backgroundAsset(text)
    if (asset) {
      this.push({ op: 'bg', line, asset })
      return
    }

    const cue = namedCue(text)
    if (cue) {
      this.push({ op: 'cue', line, cue })
      return
    }
    MESSAGE_RE.lastIndex = 0
    const messages = [...text.matchAll(MESSAGE_RE)]
    if (messages.length) {
      this.pushNarrative(messages.map((message) => Number(message[1])), line)
      return
    }

    const assignment = this.parseAssignment(text, line)
    if (assignment.matched) {
      if (assignment.node) this.push(assignment.node)
      else this.stats.droppedPresentation++
      return
    }

    if (/^\$disp_dialog\b/i.test(text)) {
      this.push(this.opaque(line, 'interactive-dialog', text))
      return
    }

    const call = text.match(/^(@[^\s(]+?)(?:\(([\s\S]*)\))?$/)
    if (call) {
      this.expandMacro(call[1], call[2] == null ? null : call[2], line)
      return
    }
    if (PRESENTATION_COMMAND_RE.test(text)) {
      this.stats.droppedPresentation++
      return
    }
    if (/[FGZALKS]\s*\[|＠/.test(text)) {
      this.push(this.opaque(line, 'unparsed-statement', text))
      return
    }
    this.stats.droppedPresentation++
  }

  expandMacro(name: string, argsText: string | null, line: number): void {
    // Achievement and Fuko-master macros are observable events in their own
    // right. Keep the event statement and also expand the body so its guards,
    // counters and scene calls are not silently lost.
    if (name === '@アチーブメント') {
      const digits = String(argsText || '').match(/\d+/)
      this.push({ op: 'event', line, kind: 'achievement', id: digits ? Number(digits[0]) : null })
    } else if (name === '@風子スキルマスター') {
      this.push({ op: 'event', line, kind: 'fuko_master', id: null })
    } else if (name === '@プレイデータ＿セーブ') {
      // The save macro asks the engine to display an interactive YES/NO dialog.
      // Record the boundary and the result write, then keep expanding so the
      // branch logic that consumes the answer survives.
      const result = lookupRegister(String(argsText || '').trim(), this.symbols)
      this.stats.opaqueStatements++
      this.push({
        op: 'opaque',
        line,
        target: 'interactive-dialog',
        reads: [],
        writes: result ? [`${result.scope}${result.slot}`] : [],
      })
    }
    const expansion = this.macros.expand(name, argsText)
    if (expansion == null) {
      if (this.macros.isPresentation?.(name) || PRESENTATION_COMMAND_RE.test(name)) {
        this.stats.droppedPresentation++
      } else if (this.macros.exists?.(name)) {
        this.push(this.opaque(line, 'unexpanded-macro', argsText || ''))
      } else {
        this.push(this.opaque(line, 'unrecognized-command', argsText || ''))
      }
      return
    }
    if (this.depth > 12) {
      this.push(this.opaque(line, 'macro-recursion', argsText || ''))
      return
    }
    this.stats.logicMacroCalls++
    this.stats.inlineExpansions++
    const sub = new SceneParser(expansion, {
      file: this.file,
      symbols: this.symbols,
      macros: this.macros,
      serialByRegister: this.serialByRegister,
      lineOverride: line,
      depth: this.depth + 1,
    })
    const result = sub.run()
    for (const node of result.body) this.push(node)
    for (const menu of result.menus) this.menus.push(menu)
    this.mergeStats(result.stats)
    for (const [unknown, count] of sub.unknownNames) {
      this.unknownNames.set(unknown, (this.unknownNames.get(unknown) || 0) + count)
    }
  }
}

export function parseSceneIr(
  source: string,
  file: string,
  {
    symbols,
    macros,
    serialByRegister,
  }: { symbols: SymbolTable; macros: MacroResolver; serialByRegister?: Map<string, number> },
): ParsedScene {
  const parser = new SceneParser(source, { file, symbols, macros, serialByRegister })
  const result = parser.run()
  return {
    file,
    body: result.body,
    menus: result.menus,
    stats: result.stats,
    unknownNames: parser.unknownNames,
  }
}
