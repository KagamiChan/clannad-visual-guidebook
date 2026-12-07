// Structured parser for the story subset of Siglus `.ss` that emits the
// Formal Game Logic IR. It intentionally keeps no dialogue or choice text:
// presentation statements are discarded at parse time, and expressions are
// reduced to register/literal/opaque ASTs.
//
// Dialogue is not allowed to disappear completely, though. Messages on
// consecutive source lines become a text-free `narrative` span carrying source
// lines and message serials (so `line + index` maps each serial exactly);
// distinct terminal presentation (ending movies, credits and CG calls) becomes
// a text-free `narrative` cue. Static background changes
// become text-free `staging` observations with an opaque asset-equivalence ID.
// All three count as observable effects, so a guard whose only remaining body
// is presentation is not collapsed and the flags it reads stay live.
//
// Structural constructs mirrored from the actual Build 6751983 scripts:
//   - `IF/ELSEIF/ELSE` with both block and inline (`{ ... }`) bodies.
//   - `SWITCH/CASE` (no fallthrough in the CLANNAD scripts; `BREAK` is kept).
//   - `SELMSG/SELBTN/SEL` menus with `@mes_sel`/`@mes_str` serials.
//   - `GOTO/GOSUB`, `JUMP`, `FARCALL`, `RETURN`, `RETURNMENU`.
//   - Logic-bearing `.inc` macros, expanded at the call site.
//
// `@@IF(...)` is a naming variant macro (`#define @@IF(呼称＿渚→朋也){...}`).
// It only switches which name is printed, so it is represented as an opaque
// guard and its branches are reduced normally instead of inlining string ops.

import crypto from 'node:crypto'
import { foldConstant, parseExpression } from './parse-expr.mjs'
import { stripBlockComments, stripLineComment } from './parse-inc.mjs'

// Real-time visual subroutines are compiled like every other scene: counters,
// entry labels and guards are kept at their own coordinates, while front/screen
// drawing calls are erased by the statement parser. This set is the escape
// hatch for a scene that later proves untranslatable; it is intentionally empty
// for Build 6751983.
export const OPAQUE_SCENES = new Set()

const IF_RE = /^\s*(?:(@@?)IF|IF)\s*\(/i
const ELSEIF_RE = /^\s*ELSEIF\s*\(/i
const ELSE_RE = /^\s*ELSE\b/i
const CLOSE_ELSE_RE = /^\s*\}\s*ELSE\b/i
const CLOSE_ELSEIF_RE = /^\s*\}\s*ELSE\s*IF\s*\(/i
const SWITCH_RE = /^\s*SWITCH\s*\(/i
const WHILE_RE = /^\s*WHILE\s*\(/i
const CASE_RE = /^\s*(CASE|DEFAULT)\s*(?:\(([^)]*)\))?/i
const GOTO_RE = /^\s*GOTO\s+#([A-Za-z_][A-Za-z0-9_]*)/i
const GOSUB_RE = /^\s*GOSUB\b.*?#([A-Za-z_][A-Za-z0-9_]*)/i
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

// Message statements are dialogue/narration. `@mes_par0..3` are the parallel
// display variants; both keep their source serials and nothing else. Some
// Build 6751983 lines prefix the message with a presentation command
// (`@SIZE(36)@mes(...)`), so the scan is not anchored to the line start.
const MESSAGE_RE = /@?mes(?:_par\d+)?\s*\(\s*(\d+)/g
// A `@BC00` with a non-numeric second argument displays a CG asset.
const CG_RE = /^@BC00\s*\(([^)]*)\)/i
// Named ending presentations and movie calls. These are rare enough to keep
// whenever they occur; CG cues are scoped to terminal tails below so ordinary
// scene visuals do not flood the IR.
const NAMED_CUE_RES = [
  [/^@KOTOMI_EPILOGUE\b/i, 'epilogue'],
  // `@You_Are_Die!` is a logic macro (FARCALL(seen9074,01)); it is kept as
  // structured control flow instead of being swallowed as a cue.
  [/^@?MOVPLAY(?:WAIT|WAITKEY)?\b/i, 'movie'],
  [/(?:^|\.)create_movie(?:_loop)?\b/i, 'movie'],
  [/(?:^|\.)resume_movie\b/i, 'movie'],
  [/\bmov\.play_wait(?:_key)?\b/i, 'movie'],
]

function namedCue(text) {
  for (const [re, cue] of NAMED_CUE_RES) {
    if (re.test(text)) return cue
  }
  return null
}

function isCgCall(text) {
  const match = text.match(CG_RE)
  if (!match) return false
  const asset = (match[1].split(',')[1] ?? '').trim()
  return Boolean(asset) && !/^\d*$/.test(asset)
}

// Static background changes use `@HAIKEI=(resource)` (the common story
// macro) and `@BG(resource, mode)`. The engine treats resource names
// case-insensitively, so normalise before deriving an opaque equivalence ID.
// The ID is a truncated SHA-256 digest: equal resources share it, differing
// resources do not, and no raw filename reaches the IR.
const HAIKEI_RE = /^@HAIKEI\s*=\s*\(([\s\S]*)\)\s*$/i
const BG_RE = /^@BG\s*\(([^)]*)\)/i

function normalizeAsset(value) {
  let text = String(value || '').trim()
  const translated = text.match(/^\$filename_translate\s*\(([\s\S]*)\)$/i)
  if (translated) text = translated[1].trim()
  return text
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

function assetId(value) {
  const normalized = normalizeAsset(value)
  if (!normalized) return null
  return `a${crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`
}

function backgroundAsset(text) {
  const haikei = text.match(HAIKEI_RE)
  if (haikei) return assetId(haikei[1])
  const bg = text.match(BG_RE)
  if (bg) return assetId((bg[1].split(',')[0] ?? '').trim())
  return null
}

// Backward walk from terminal returns. A CG cue is in a terminal tail when the
// following code reaches RETURN/RETURNMENU (a common return after an IF counts)
// or a credits FARCALL before hitting a label, menu or scene transfer.
function collectTerminalCgCues(body, keep, terminal) {
  for (let i = body.length - 1; i >= 0; i--) {
    const node = body[i]
    if (node.op === 'return' || node.op === 'returnmenu') {
      terminal = true
      continue
    }
    if (node.op === 'farcall' && node.scene === '9999') {
      terminal = true
      continue
    }
    if (node.op === 'narrative' && node.cue === 'cg') {
      if (terminal) keep.add(node)
      continue
    }
    if (node.op === 'if') {
      for (const arm of node.arms) collectTerminalCgCues(arm.body, keep, terminal)
      if (node.elseBody) collectTerminalCgCues(node.elseBody, keep, terminal)
      // The last branch is the ending-presentation boundary; CGs before it
      // belong to ordinary scene visuals, not the terminal sequence.
      terminal = false
      continue
    }
    if (node.op === 'switch') {
      for (const item of node.cases) collectTerminalCgCues(item.body, keep, terminal)
      terminal = false
      continue
    }
    if (node.op === 'while') {
      collectTerminalCgCues(node.body, keep, false)
      terminal = false
      continue
    }
    if (
      node.op === 'label' ||
      node.op === 'goto' ||
      node.op === 'jump' ||
      node.op === 'farcall' ||
      node.op === 'menu' ||
      node.op === 'break'
    ) {
      terminal = false
    }
  }
}

function pruneNonTerminalCgCues(body, keep) {
  for (let i = body.length - 1; i >= 0; i--) {
    const node = body[i]
    if (node.op === 'narrative' && node.cue === 'cg' && !keep.has(node)) {
      body.splice(i, 1)
      continue
    }
    if (node.op === 'if') {
      for (const arm of node.arms) pruneNonTerminalCgCues(arm.body, keep)
      if (node.elseBody) pruneNonTerminalCgCues(node.elseBody, keep)
    } else if (node.op === 'switch') {
      for (const item of node.cases) pruneNonTerminalCgCues(item.body, keep)
    } else if (node.op === 'while') {
      pruneNonTerminalCgCues(node.body, keep)
    }
  }
}

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return starts
}

function lineAt(starts, offset) {
  let lo = 0
  let hi = starts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return hi + 1
}

function findMatching(text, openIndex, openChar, closeChar) {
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

function splitTopLevel(body, starts, baseOffset) {
  const args = []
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

function normalizeSerial(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  return digits ? digits.padStart(8, '0') : null
}

function normalizeRegister(value, symbols, presentationSlots) {
  return lookupRegister(value, symbols, presentationSlots)
}

function lookupRegister(value, symbols, presentationSlots) {
  const text = String(value || '').trim()
  if (!text) return null
  const direct = text.match(/^([FGZALS])\s*\[\s*([\s\S]+?)\s*\]$/)
  if (direct) {
    const { ast } = parseExpression(direct[2], symbols, presentationSlots)
    const slot = foldConstant(ast)
    if (slot == null || slot < 0) return null
    const register = { scope: direct[1], slot }
    if (presentationSlots?.has(`${register.scope}[${register.slot}]`)) register.presentation = true
    return register
  }
  if (!/^[＠@]/.test(text)) return null
  const symbol = symbols.get(text)
  if (symbol && symbol.kind === 'register') {
    return { scope: symbol.scope, slot: symbol.slot, presentation: symbol.presentation === true }
  }
  return null
}

function assignmentOperator(text) {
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
    if ((ch === '+' || ch === '-' || ch === '*' || ch === '/') && text[i + 1] === '=') {
      return { index: i, op: `${ch}=` }
    }
  }
  return null
}

// Split statements that share a line, e.g. `＠x = @STR FARCALL(seen9071,12)`
// or `@mes(...)FARCALL(seen0001)@RET` (no whitespace between commands).
function splitStatements(text) {
  const parts = []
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
    if (!/^(?:FARCALL|JUMP|GOTO|GOSUB|RETURNMENU|RETURN)\b/i.test(text.slice(i))) continue
    parts.push(text.slice(start, i).trim())
    start = i
  }
  parts.push(text.slice(start).trim())
  return parts.filter(Boolean)
}

class SceneParser {
  constructor(source, options) {
    this.file = options.file
    this.symbols = options.symbols
    this.macros = options.macros
    // S-register -> `@mes_str` serial map, used for SELBTN slots whose text is
    // a pre-composed string variable (seen1002/1003/1004/1005/1006/1008/1009).
    this.serialByRegister = options.serialByRegister || new Map()
    this.presentationSlots = options.presentationSlots || null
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
    }
    this.unknownNames = new Map()
    this.narrative = null
    this.root = { body: [] }
    this.stack = [{ type: 'root', body: this.root.body }]
  }

  lineOf(index) {
    return this.lineOverride == null ? index + 1 : this.lineOverride
  }

  push(node) {
    this.flushNarrative()
    this.stack[this.stack.length - 1].body.push(node)
  }

  noteNarrative(serial, line) {
    // Group only messages on consecutive source lines. Erased presentation
    // lines (or repeated messages on one line) split the span so that
    // `line + index` identifies every serial exactly.
    if (this.narrative && line !== this.narrative.endLine + 1) this.flushNarrative()
    if (!this.narrative) this.narrative = { line, endLine: line, serials: [] }
    this.narrative.endLine = line
    this.narrative.serials.push(String(serial).padStart(8, '0'))
  }

  flushNarrative() {
    const span = this.narrative
    if (!span) return
    this.narrative = null
    const node = { op: 'narrative', line: span.line, endLine: span.endLine }
    if (span.serials.length === 1) {
      node.serial = span.serials[0]
    } else if (span.serials.length > 1) {
      let consecutive = true
      for (let i = 1; i < span.serials.length; i++) {
        if (Number(span.serials[i]) !== Number(span.serials[i - 1]) + 1) {
          consecutive = false
          break
        }
      }
      if (consecutive) {
        node.firstSerial = span.serials[0]
        node.lastSerial = span.serials[span.serials.length - 1]
        node.count = span.serials.length
      } else {
        node.serials = span.serials
      }
    }
    this.stack[this.stack.length - 1].body.push(node)
  }

  top() {
    return this.stack[this.stack.length - 1]
  }

  noteUnknown(name) {
    this.unknownNames.set(name, (this.unknownNames.get(name) || 0) + 1)
  }

  parseCondition(text) {
    const parsed = parseExpression(text, this.symbols, this.presentationSlots)
    this.noteUnknownFrom(parsed)
    if (parsed.ast.op === 'opaque') this.stats.opaqueConditions++
    return parsed.ast
  }

  noteUnknownFrom(parsed) {
    for (const name of parsed.unknownNames || []) {
      if (String(name).startsWith('＠')) this.noteUnknown(name)
    }
  }

  run() {
    for (let i = 0; i < this.lines.length; i++) {
      const raw = this.lines[i]
      let text = stripLineComment(raw).trim()
      if (!text) continue
      if (DIRECTIVE_RE.test(text)) continue

      // `}else{` and `}elseIF(...)` must be handled before the generic brace.
      if (CLOSE_ELSEIF_RE.test(text) || CLOSE_ELSE_RE.test(text)) {
        this.flushNarrative()
        const ifNode = this.top()
        if (ifNode.type === 'if') {
          const isElseIf = CLOSE_ELSEIF_RE.test(text)
          if (isElseIf) {
            const open = text.indexOf('(', text.indexOf('IF'))
            const close = findMatching(text, open, '(', ')')
            const cond = close >= 0 ? text.slice(open + 1, close) : ''
            const body = []
            ifNode.node.arms.push({ line: this.lineOf(i), cond: this.parseCondition(cond), body })
            ifNode.body = body
            const after = close >= 0 ? text.slice(close + 1).trim() : ''
            if (after.startsWith('{') && after.includes('}')) {
              const inner = after.slice(1, after.lastIndexOf('}')).trim()
              body.push(...this.parseInlineNodes(inner, this.lineOf(i)))
            }
          } else {
            const body = []
            ifNode.node.elseBody = body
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
        this.flushNarrative()
        const top = this.top()
        let target = top.type === 'if' ? top : null
        if (!target) {
          const body = top.body
          const last = body[body.length - 1]
          if (last && last.op === 'if' && last.elseBody == null) {
            target = { type: 'if', node: last, body: last.arms[0].body }
          }
        }
        if (target) {
          const body = []
          target.node.elseBody = body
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
        this.flushNarrative()
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const cond = close >= 0 ? text.slice(open + 1, close) : ''
        const top = this.top()
        let target = top.type === 'if' ? top : null
        if (!target) {
          const body = top.body
          const last = body[body.length - 1]
          if (last && last.op === 'if') {
            target = { type: 'if', node: last, body: last.arms[0].body }
          }
        }
        if (target) {
          const body = []
          target.node.arms.push({ line: this.lineOf(i), cond: this.parseCondition(cond), body })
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
        const open = text.indexOf('(', ifMatch.index)
        const close = findMatching(text, open, '(', ')')
        const condText = close >= 0 ? text.slice(open + 1, close) : ''
        const isNameVariant = ifMatch[1] === '@@'
        const arm = {
          line: this.lineOf(i),
          cond: isNameVariant
            ? { op: 'opaque', code: 'name-variant' }
            : this.parseCondition(condText),
          body: [],
        }
        const node = { op: 'if', line: this.lineOf(i), arms: [arm], elseBody: null }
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
        } else {
          // Two Build 6751983 lines put the body after a tab rather than `{`.
          this.stack.push({ type: 'if', node, body: arm.body })
        }
        continue
      }

      if (SWITCH_RE.test(text)) {
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const exprText = close >= 0 ? text.slice(open + 1, close) : ''
        const node = {
          op: 'switch',
          line: this.lineOf(i),
          expr: this.parseCondition(exprText),
          cases: [],
        }
        this.push(node)
        this.stack.push({ type: 'switch', node, body: null })
        continue
      }

      if (WHILE_RE.test(text)) {
        const open = text.indexOf('(')
        const close = findMatching(text, open, '(', ')')
        const condText = close >= 0 ? text.slice(open + 1, close) : ''
        const node = {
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
        } else {
          this.stack.push({ type: 'while', node, body: node.body })
        }
        continue
      }

      if (CASE_RE.test(text) && this.top().type === 'switch') {
        this.flushNarrative()
        const match = text.match(CASE_RE)
        const switchNode = this.top().node
        const values = []
        if (match[1].toUpperCase() !== 'DEFAULT' && match[2] != null) {
          for (const part of match[2].split(',')) {
            const parsed = parseExpression(part.trim(), this.symbols, this.presentationSlots)
            this.noteUnknownFrom(parsed)
            values.push(parsed.ast)
          }
        }
        const body = []
        switchNode.cases.push({ line: this.lineOf(i), values, body })
        this.top().body = body
        const rest = text.slice(match[0].length).trim()
        if (rest) this.appendInline(rest, this.lineOf(i))
        continue
      }

      if (/^\s*\}/.test(text)) {
        this.flushNarrative()
        const next = this.nextCodeLine(i + 1)
        // A standalone `}` before `ELSE`/`ELSEIF` closes an arm, not the IF.
        // A following `}else{` belongs to an enclosing block and must NOT
        // suppress this pop (seen3418:ss:760/762).
        if (next != null && (ELSEIF_RE.test(next) || ELSE_RE.test(next))) {
          continue
        }
        if (this.stack.length > 1) this.stack.pop()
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
        const node = { op: isFar ? 'farcall' : 'jump', line: this.lineOf(i), scene: jump[1].padStart(4, '0') }
        if (jump[2] != null) node.z = Number(jump[2])
        else if (isFar) node.z = 0
        this.push(node)
        if (isFar && node.scene === '9999') {
          this.push({ op: 'narrative', line: this.lineOf(i), endLine: this.lineOf(i), cue: 'credits' })
        }
        continue
      }
      if (JUMP_ANY_RE.test(text) || FARCALL_ANY_RE.test(text)) {
        this.stats.dynamicJumps++
        this.push({
          op: 'opaque',
          line: this.lineOf(i),
          code: /^JUMP/i.test(text) ? 'dynamic-jump' : 'dynamic-farcall',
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
    this.flushNarrative()
    return { body: this.root.body, menus: this.menus, stats: this.stats }
  }

  nextCodeLine(start) {
    for (let i = start; i < this.lines.length; i++) {
      const text = stripLineComment(this.lines[i]).trim()
      if (text) return text
    }
    return null
  }

  parseInlineNodes(inner, line, depth = this.depth) {
    const sub = new SceneParser(inner, {
      file: this.file,
      symbols: this.symbols,
      macros: this.macros,
      presentationSlots: this.presentationSlots,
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

  appendInline(inner, line) {
    if (!inner) return
    for (const node of this.parseInlineNodes(inner, line)) this.push(node)
  }

  mergeStats(stats) {
    for (const key of Object.keys(this.stats)) {
      if (typeof stats[key] === 'number') this.stats[key] += stats[key]
    }
  }

  tryParseMenu(start) {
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
    const choices = args.map((arg, index) => {
      const mesSel = arg.text.match(/@mes_sel\s*\(\s*(\d+)/)
      const mesStr = mesSel ? null : arg.text.match(/@mes_str\s*\(\s*(\d+)/)
      const serialMatch = mesSel || mesStr
      let serial = serialMatch ? normalizeSerial(serialMatch[1]) : null
      let evidence = serial ? 'literal' : null
      if (!serial) {
        const ref = lookupRegister(arg.text.replace(/\s+/g, ''), this.symbols, this.presentationSlots)
        if (ref && ref.scope === 'S') {
          const mapped = this.serialByRegister.get(`S[${ref.slot}]`)
          if (mapped) {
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
        dynamic: !serial,
        kind: mesSel ? 'mes_sel' : mesStr ? 'mes_str' : serial ? 'variable' : 'dynamic',
      }
    })
    const register = normalizeRegister(match[1], this.symbols, this.presentationSlots)
    const node = {
      op: 'menu',
      line: this.lineOf(start),
      endLine,
      kind: match[2],
      var:
        register && register.scope !== 'S' && register.scope !== 'K' && !register.presentation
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

  parseSimple(text, line) {
    const jump = text.match(JUMP_RE) || text.match(FARCALL_RE)
    if (jump) {
      const isFar = /^FARCALL/i.test(text)
      const node = { op: isFar ? 'farcall' : 'jump', line, scene: jump[1].padStart(4, '0') }
      if (jump[2] != null) node.z = Number(jump[2])
      else if (isFar) node.z = 0
      this.push(node)
      if (isFar && node.scene === '9999') {
        this.push({ op: 'narrative', line, endLine: line, cue: 'credits' })
      }
      return
    }
    if (JUMP_ANY_RE.test(text) || FARCALL_ANY_RE.test(text)) {
      this.stats.dynamicJumps++
      this.push({
        op: 'opaque',
        line,
        code: /^JUMP/i.test(text) ? 'dynamic-jump' : 'dynamic-farcall',
      })
      return
    }
    const goto = text.match(GOTO_RE)
    if (goto) {
      this.push({ op: 'goto', line, label: goto[1].toUpperCase() })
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

    const asset = backgroundAsset(text)
    if (asset) {
      this.push({ op: 'staging', line, endLine: line, kind: 'background', asset })
      return
    }

    const cue = namedCue(text)
    if (cue) {
      this.push({ op: 'narrative', line, endLine: line, cue })
      return
    }
    if (isCgCall(text)) {
      this.push({ op: 'narrative', line, endLine: line, cue: 'cg' })
      return
    }
    MESSAGE_RE.lastIndex = 0
    const messages = [...text.matchAll(MESSAGE_RE)]
    if (messages.length) {
      for (const message of messages) this.noteNarrative(message[1], line)
      return
    }

    const assignment = assignmentOperator(text)
    if (assignment) {
      const lhs = text.slice(0, assignment.index).trim()
      const rhs = text.slice(assignment.index + assignment.op.length).trim()
      const register = lookupRegister(lhs, this.symbols, this.presentationSlots)
      if (!register) {
        if (/^＠/.test(lhs)) {
          this.stats.droppedUnresolvedLhs++
          this.noteUnknown(lhs)
        }
        return
      }
      if (register.scope === 'S' || register.scope === 'K') {
        if (!rhs) return
        const parsed = parseExpression(rhs, this.symbols, this.presentationSlots)
        this.noteUnknownFrom(parsed)
        this.push({ op: 'assign', line, reg: { scope: register.scope, slot: register.slot }, expr: parsed.ast })
        return
      }
      if (register.presentation) {
        this.stats.droppedPresentation++
        return
      }
      if (!rhs) return
      this.stats.rawAssigns++
      const parsed = parseExpression(rhs, this.symbols, this.presentationSlots)
      this.noteUnknownFrom(parsed)
      let expr = parsed.ast
      if (assignment.op !== '=') {
        const operator = assignment.op.slice(0, 1)
        expr = {
          op: operator,
          left: { op: 'reg', scope: register.scope, slot: register.slot },
          right: parsed.ast,
        }
      }
      this.push({ op: 'assign', line, reg: { scope: register.scope, slot: register.slot }, expr })
      return
    }

    const call = text.match(/^(@[^\s(]+?)(?:\(([\s\S]*)\))?$/)
    if (call) {
      this.expandMacro(call[1], call[2] == null ? null : call[2], line)
      return
    }
    this.stats.droppedPresentation++
  }

  expandMacro(name, argsText, line) {
    const expansion = this.macros.expand(name, argsText)
    if (!expansion) {
      this.stats.droppedPresentation++
      return
    }
    if (this.depth > 12) {
      this.push({ op: 'opaque', line, code: 'macro-recursion' })
      return
    }
    this.stats.logicMacroCalls++
    this.stats.inlineExpansions++
    const sub = new SceneParser(expansion, {
      file: this.file,
      symbols: this.symbols,
      macros: this.macros,
      presentationSlots: this.presentationSlots,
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

export function parseSceneIr(source, file, { symbols, macros, presentationSlots, serialByRegister }) {
  const parser = new SceneParser(source, { file, symbols, macros, presentationSlots, serialByRegister })
  const result = parser.run()
  const terminalCues = new Set()
  collectTerminalCgCues(result.body, terminalCues, false)
  pruneNonTerminalCgCues(result.body, terminalCues)
  return {
    file,
    body: result.body,
    menus: result.menus,
    stats: result.stats,
    unknownNames: parser.unknownNames,
  }
}
