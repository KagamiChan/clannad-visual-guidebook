// Minimal recursive-descent parser for the Siglus expression subset used by
// CLANNAD scripts. Output is a numeric/boolean AST that never contains game
// text: unknown identifiers, string literals and engine member reads collapse
// to an explicit `opaque` node with a stable enum code.
//
// Grammar (lowest to highest precedence):
//   or   := and ('||' and)*
//   and  := cmp ('&&' cmp)*
//   cmp  := add (('=='|'!='|'<='|'>='|'<'|'>') add)?
//   add  := mul (('+'|'-') mul)*
//   mul  := unary (('*'|'/'|'%') unary)*
//   unary:= ('!'|'-') unary | primary
//   primary := number | register | constant | '(' or ')' | opaque
//
// Registers are `F[n]`, `G[n]`, `Z[n]`, `A[n]`, `L[n]` (and `S[n]`, which is a
// string register and always opaque). A constant register subscript such as
// `G[＠アチーブメントベース + 4]` is folded to a literal slot.

import type { BinaryOperator, ExprAst, ParseExpressionResult, SymbolTable } from './types.ts'

const BUILTIN_CONSTANTS = new Map<string, number>([
  ['@ON', 1],
  ['@OFF', 0],
  ['@on', 1],
  ['@off', 0],
])


const REGISTER_LETTERS = new Set(['F', 'G', 'Z', 'A', 'L', 'S', 'K'])
// Engine-local temporaries (A/L) are still real registers for the IR graph;
// only string registers (S/K) are inherently opaque.

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_＠@$]/.test(ch)
}

function isIdentPart(ch: string): boolean {
  return !/[\s=!<>&|()+\-*/%,[\]]/.test(ch)
}

function classifyUnknown(name: string): string {
  if (name.startsWith('＠')) return 'unmapped-variable'
  if (name.startsWith('$')) return 'macro-parameter'
  if (name.startsWith('@')) return 'macro-parameter'
  if (/^(?:input|front|script|syscom|counter|mouse|screen|bgm|pcmch|steam)\b/.test(name)) {
    return 'engine-state'
  }
  return 'engine-state'
}

class Parser {
  text: string
  symbols: SymbolTable
  pos: number
  unknown: string[]
  unknownNames: string[]
  allowStringRegister: boolean

  constructor(text: string, symbols: SymbolTable) {
    this.text = text
    this.symbols = symbols
    this.pos = 0
    this.unknown = []
    this.unknownNames = []
    this.allowStringRegister = false
  }

  skip(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos] ?? '')) this.pos++
  }

  peek(): string {
    this.skip()
    return this.text.slice(this.pos, this.pos + 2)
  }

  eat(token: string): boolean {
    this.skip()
    if (this.text.slice(this.pos, this.pos + token.length) !== token) return false
    this.pos += token.length
    return true
  }

  parse(): ExprAst {
    const ast = this.parseOr()
    this.skip()
    if (this.pos < this.text.length) {
      // Trailing tokens mean the expression was only partially understood.
      this.unknown.push('trailing-tokens')
      return { op: 'opaque', code: 'unparsed-tail' }
    }
    return ast
  }

  parseOr(): ExprAst {
    let left = this.parseAnd()
    for (;;) {
      const op = this.peek()
      if (op !== '||') return left
      this.pos += 2
      left = { op: op as BinaryOperator, left, right: this.parseAnd() }
    }
  }

  parseAnd(): ExprAst {
    let left = this.parseCmp()
    for (;;) {
      const op = this.peek()
      if (op !== '&&') return left
      this.pos += 2
      left = { op: op as BinaryOperator, left, right: this.parseCmp() }
    }
  }

  parseCmp(): ExprAst {
    let left = this.parseAdd()
    for (;;) {
      const two = this.peek()
      const one = two.slice(0, 1)
      let op: BinaryOperator | null = null
      if (two === '<=' || two === '>=' || two === '==' || two === '!=') op = two as BinaryOperator
      else if (one === '<' || one === '>') op = one as BinaryOperator
      if (!op) return left
      this.pos += op.length
      left = { op, left, right: this.parseAdd() }
    }
  }

  parseAdd(): ExprAst {
    let left = this.parseMul()
    for (;;) {
      const op = this.peek().slice(0, 1)
      if (op !== '+' && op !== '-') return left
      this.pos += 1
      left = { op: op as BinaryOperator, left, right: this.parseMul() }
    }
  }

  parseMul(): ExprAst {
    let left = this.parseUnary()
    for (;;) {
      const op = this.peek().slice(0, 1)
      if (op !== '*' && op !== '/' && op !== '%') return left
      this.pos += 1
      left = { op: op as BinaryOperator, left, right: this.parseUnary() }
    }
  }

  parseUnary(): ExprAst {
    const ch = this.peek().slice(0, 1)
    if (ch === '!') {
      this.pos += 1
      return { op: '!', value: this.parseUnary() }
    }
    if (ch === '-') {
      this.pos += 1
      return { op: 'neg', value: this.parseUnary() }
    }
    return this.parsePrimary()
  }

  parsePrimary(): ExprAst {
    this.skip()
    const ch = this.text[this.pos]
    if (ch === '(') {
      this.pos++
      const ast = this.parseOr()
      this.skip()
      if (this.text[this.pos] === ')') this.pos++
      else this.unknown.push('unbalanced-paren')
      return ast
    }
    if (ch === '"' || ch === "'") {
      this.pos++
      while (this.pos < this.text.length) {
        if (this.text[this.pos] === '\\') this.pos += 2
        else if (this.text[this.pos] === ch) {
          this.pos++
          break
        } else this.pos++
      }
      this.unknown.push('string-literal')
      return { op: 'opaque', code: 'string-literal' }
    }
    if (/[0-9]/.test(ch)) {
      let end = this.pos
      while (end < this.text.length && /[0-9]/.test(this.text[end])) end++
      const value = Number(this.text.slice(this.pos, end))
      this.pos = end
      return { op: 'lit', value }
    }
    if (isIdentStart(ch)) return this.parseIdentifier()
    // Unknown punctuation: consume one character so parsing terminates.
    this.pos++
    this.unknown.push('engine-expression')
    return { op: 'opaque', code: 'engine-expression' }
  }

  parseIdentifier(): ExprAst {
    const start = this.pos
    while (this.pos < this.text.length && isIdentPart(this.text[this.pos])) this.pos++
    const name = this.text.slice(start, this.pos)

    // Register reference with an optional computed subscript.
    if (name.length === 1 && REGISTER_LETTERS.has(name)) {
      this.skip()
      if (this.text[this.pos] === '[') {
        this.pos++
        const index = this.parseOr()
        this.skip()
        if (this.text[this.pos] === ']') this.pos++
        else this.unknown.push('unbalanced-bracket')
        const folded = foldConstant(index)
        if (folded == null) {
          this.unknown.push('dynamic-register-index')
          return { op: 'opaque', code: 'dynamic-register-index' }
        }
        const isString = name === 'S' || name === 'K'
        this.skip()
        if (this.text[this.pos] === '.') {
          return this.parseMemberChain({ op: 'reg', scope: name, slot: folded }, isString)
        }
        if (isString) {
          if (!this.allowStringRegister) {
            this.unknown.push('string-register')
            return { op: 'opaque', code: 'string-register' }
          }
          return { op: 'reg', scope: name, slot: folded }
        }
        return { op: 'reg', scope: name, slot: folded }
      }
      // A bare F/G/... is a macro parameter or malformed; treat it as unknown.
      return { op: 'opaque', code: 'bare-register-letter' }
    }

    // Player-name input is external state, not an unknown expression.
    this.skip()
    if (name === 'namae' && this.text[this.pos] === '(') {
      this.skipBalanced()
      this.unknown.push('external-player-name')
      return { op: 'external', code: 'player-name' }
    }
    // `@mes_str(serial, ...)` / `@mes_sel(serial, ...)` are string operands
    // whose stable identifier is the message serial, never the game text.
    if ((name === '@mes_str' || name === '@mes_sel') && this.text[this.pos] === '(') {
      const raw = this.consumeFirstArg()
      const digits = String(raw).match(/\d+/)
      if (!digits) {
        this.unknown.push('string-literal')
        return { op: 'opaque', code: 'string-literal' }
      }
      return { op: 'mes', serial: digits[0].padStart(8, '0') }
    }

    // Member access on a known register (`＠string.len`) or engine object.
    if (name.includes('.')) {
      const dot = name.indexOf('.')
      const base = name.slice(0, dot)
      const rest = name.slice(dot + 1)
      const symbol = this.symbols.get(base)
      this.skip()
      const isString =
        symbol && symbol.kind === 'register' && (symbol.scope === 'S' || symbol.scope === 'K')
      if (isString && rest === 'search' && this.text[this.pos] === '(') {
        const args = this.parseCallArgs()
        return {
          op: 'search',
          source: { op: 'reg', scope: symbol.scope, slot: symbol.slot },
          needle: args[0] || { op: 'opaque', code: 'string-literal' },
        }
      }
      if (this.text[this.pos] === '(') this.skipBalanced()
      this.unknown.push(isString ? 'string-register' : 'engine-state')
      return { op: 'opaque', code: isString ? 'string-register' : 'engine-state' }
    }

    // Engine member reads (`front.object[...].x`, `input.decide...`).
    let callOrMember = false
    while (this.text[this.pos] === '.' || this.text[this.pos] === '[') {
      callOrMember = true
      if (this.text[this.pos] === '[') {
        let depth = 0
        do {
          if (this.text[this.pos] === '[') depth++
          else if (this.text[this.pos] === ']') depth--
          this.pos++
          if (depth === 0) break
          if (this.pos >= this.text.length) break
        } while (depth > 0)
      } else {
        this.pos++
        while (this.pos < this.text.length && isIdentPart(this.text[this.pos])) this.pos++
      }
    }
    this.skip()
    let isCall = false
    if (this.text[this.pos] === '(') {
      isCall = true
      this.skipBalanced()
    }
    if (callOrMember || isCall) {
      this.unknown.push('engine-state')
      return { op: 'opaque', code: 'engine-state' }
    }

    const symbol = this.symbols.get(name)
    if (symbol) {
      if (symbol.kind === 'register') {
        return { op: 'reg', scope: symbol.scope, slot: symbol.slot }
      }
      if (symbol.kind === 'constant') return { op: 'lit', value: symbol.value }
      this.unknown.push('opaque-define')
      return { op: 'opaque', code: 'opaque-define' }
    }
    if (BUILTIN_CONSTANTS.has(name)) return { op: 'lit', value: BUILTIN_CONSTANTS.get(name) ?? 0 }

    this.unknown.push(classifyUnknown(name))
    this.unknownNames.push(name)
    return { op: 'opaque', code: classifyUnknown(name) }
  }

  // Consume a call's first argument text and the whole balanced call. Used for
  // `@mes_str(serial, ...)` where only the serial is retained.
  consumeFirstArg(): string {
    let depth = 0
    let quote = ''
    let first = ''
    let inFirst = true
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos]
      if (quote) {
        if (inFirst) first += ch
        if (ch === '\\') {
          this.pos++
          if (inFirst && this.pos < this.text.length) first += this.text[this.pos]
        } else if (ch === quote) quote = ''
        this.pos++
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        if (inFirst) first += ch
        this.pos++
        continue
      }
      if (ch === '(') {
        depth++
        this.pos++
        continue
      }
      if (ch === ')') {
        depth--
        this.pos++
        if (depth === 0) break
        if (inFirst) first += ch
        continue
      }
      if (ch === ',' && depth === 1) inFirst = false
      else if (inFirst) first += ch
      this.pos++
    }
    return first.trim()
  }

  parseCallArgs(): ExprAst[] {
    const args: ExprAst[] = []
    const previous = this.allowStringRegister
    this.allowStringRegister = true
    this.pos++ // consume '('
    for (;;) {
      this.skip()
      if (this.text[this.pos] === ')') {
        this.pos++
        break
      }
      if (this.text[this.pos] === ',') {
        this.pos++
        continue
      }
      args.push(this.parseOr())
      this.skip()
      if (this.text[this.pos] === ',') {
        this.pos++
        continue
      }
      if (this.text[this.pos] === ')') {
        this.pos++
        break
      }
      // Unknown separator: consume one token so the loop terminates.
      this.pos++
      if (this.pos >= this.text.length) break
    }
    this.allowStringRegister = previous
    return args
  }

  parseMemberChain(base: ExprAst, isString: boolean): ExprAst {
    let node = base
    for (;;) {
      this.skip()
      if (this.text[this.pos] !== '.') break
      this.pos++
      const start = this.pos
      while (this.pos < this.text.length && /[A-Za-z0-9_]/.test(this.text[this.pos])) this.pos++
      const method = this.text.slice(start, this.pos)
      this.skip()
      const args = this.text[this.pos] === '(' ? this.parseCallArgs() : []
      if (method === 'search' && isString) {
        node = {
          op: 'search',
          source: node,
          needle: args[0] || { op: 'opaque', code: 'string-literal' },
        }
      } else {
        this.unknown.push(isString ? 'string-register' : 'engine-state')
        node = { op: 'opaque', code: isString ? 'string-register' : 'engine-state' }
      }
    }
    return node
  }

  skipBalanced(): void {
    let depth = 0
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos]
      if (ch === '(') depth++
      else if (ch === ')') {
        depth--
        this.pos++
        if (depth === 0) return
        continue
      } else if (ch === '"' || ch === "'") {
        const quote = ch
        this.pos++
        while (this.pos < this.text.length) {
          if (this.text[this.pos] === '\\') this.pos += 2
          else if (this.text[this.pos] === quote) {
            this.pos++
            break
          } else this.pos++
        }
        continue
      }
      this.pos++
    }
  }
}

export function foldConstant(ast: ExprAst | null | undefined): number | null {
  if (!ast) return null
  if (ast.op === 'lit') return ast.value
  if (ast.op === 'neg') {
    const value = foldConstant(ast.value)
    return value == null ? null : -value
  }
  if (ast.op === '+' || ast.op === '-' || ast.op === '*' || ast.op === '/' || ast.op === '%') {
    const left = foldConstant(ast.left)
    const right = foldConstant(ast.right)
    if (left == null || right == null) return null
    if (ast.op === '+') return left + right
    if (ast.op === '-') return left - right
    if (ast.op === '*') return left * right
    if (ast.op === '/') return right === 0 ? null : Math.trunc(left / right)
    return right === 0 ? null : left % right
  }
  return null
}

// Returns { ast, unknown } where `unknown` is a list of stable diagnostic codes.
// Names are never returned, so callers can log counts without leaking text.
export function parseExpression(text: unknown, symbols: SymbolTable): ParseExpressionResult {
  const parser = new Parser(String(text || ''), symbols)
  const ast = parser.parse()
  return { ast, unknown: parser.unknown, unknownNames: parser.unknownNames }
}

// Collect every register read by an AST.
export function collectRegisterReads(ast: ExprAst | null | undefined, out = new Set<string>()): Set<string> {
  if (!ast || typeof ast !== 'object') return out
  if (ast.op === 'reg') {
    out.add(`${ast.scope}[${ast.slot}]`)
    return out
  }
  for (const key of ['left', 'right', 'value', 'source', 'needle']) {
    const child = (ast as unknown as Record<string, unknown>)[key]
    if (child && typeof child === 'object') collectRegisterReads(child as ExprAst, out)
  }
  return out
}

export function isNumericAst(ast: ExprAst | null | undefined): boolean {
  if (!ast || typeof ast !== 'object') return false
  if (ast.op === 'reg' || ast.op === 'lit') return true
  if (ast.op === 'opaque') return false
  if ('value' in ast) return isNumericAst(ast.value)
  if ('left' in ast && 'right' in ast) return isNumericAst(ast.left) && isNumericAst(ast.right)
  return false
}
