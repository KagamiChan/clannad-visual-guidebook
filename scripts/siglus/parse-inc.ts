// Read-only parser for the Siglus `.inc` definition files shipped with CLANNAD.
//
// It extracts three things without retaining any game text:
//   - `#DEFINE name body` entries. A body that is a single `F[n]`/`G[n]`/`Z[n]`/
//     `A[n]`/`L[n]`/`S[n]` reference becomes a register symbol; a decimal body
//     becomes an integer constant; everything else is kept as an opaque define.
//   - `#MACRO name(params) body` entries with their formal parameter list.
//   - a classification of every macro as `presentation` (touches no story
//     register or control flow) or `logic` (inline it at call sites).
//
// The parser is deliberately tolerant: Build 6751983 mixes `#DEFINE` overloads
// with literal arguments (`#DEFINE @MPLAY(＠町) ...`), multi-line bodies and
// commented-out definitions. Only directives are interpreted; body text is
// returned verbatim to the caller, which is responsible for never writing it to
// the IR.

import type { IncEntry, ParsedIncFile, Register, SymbolEntry, SymbolTable } from './types.ts'

type MutableIncEntry = Omit<IncEntry, 'body'> & { body: string[] }

const DIRECTIVE_RE = /^\s*#\s*(macro|define)\b(.*)$/i
const REGISTER_BODY_RE = /^([FGZALKS])\s*\[\s*0*(\d+)\s*\]$/
const CONST_BODY_RE = /^-?\d+$/
const REGISTER_REF_RE = /\b[FGZAL]\s*\[\s*\d+\s*\]/
const FULLWIDTH_VAR_RE = /＠[^\s=!<>&|()+\-*/[\]]+/g
const CONTROL_FLOW_RE =
  /\b(?:IF|ELSEIF|SWITCH|CASE|GOTO|GOSUB|JUMP|FARCALL|RETURN|RETURNMENU|SELMSG|SELBTN|SEL)\b/i

export function stripBlockComments(source: string): string {
  let out = ''
  let inBlock = false
  let quote = ''
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inBlock) {
      if (ch === '*' && source[i + 1] === '/') {
        out += '  '
        i++
        inBlock = false
      } else {
        out += ch === '\n' ? '\n' : ' '
      }
      continue
    }
    if (quote) {
      out += ch
      if (ch === '\\') {
        if (i + 1 < source.length) {
          out += source[i + 1]
          i++
        }
      } else if (ch === quote) {
        quote = ''
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
      continue
    }
    // `//****` and `;****` are line comments: the `*` must never be read as the
    // tail of a block-comment opener (the .inc files use those divider lines
    // heavily and a naive scan swallows hundreds of live definitions).
    if (ch === ';' || (ch === '/' && source[i + 1] === '/')) {
      const end = source.indexOf('\n', i)
      if (end < 0) {
        out += source.slice(i)
        break
      }
      out += source.slice(i, end)
      i = end - 1
      continue
    }
    if (ch === '/' && source[i + 1] === '*') {
      out += '  '
      i++
      inBlock = true
      continue
    }
    out += ch
  }
  return out
}

export function stripLineComment(line: string): string {
  let quote = ''
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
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
    if (ch === ';') return line.slice(0, i)
    if (ch === '/' && line[i + 1] === '/') return line.slice(0, i)
  }
  return line
}

function splitHeader(rest: string): { name: string; args: string | null; tail: string } | null {
  const text = rest.replace(/^\s+/, '')
  if (!text) return null
  let end = 0
  while (end < text.length && !/\s/.test(text[end])) end++
  const token = text.slice(0, end)
  const tail = text.slice(end)
  // A whitespace-delimited token may still contain a literal argument list,
  // e.g. `@MPLAY(＠町)` or `@@IF(呼称＿渚→朋也){`.
  const open = token.indexOf('(')
  if (open < 0) return { name: token, args: null, tail }
  const close = token.lastIndexOf(')')
  if (close < open) return { name: token, args: null, tail }
  return {
    name: token.slice(0, open),
    args: token.slice(open + 1, close),
    tail: token.slice(close + 1) + tail,
  }
}

function splitArgs(args: string | null | undefined): string[] {
  const out = []
  let value = ''
  let depth = 0
  let quote = ''
  for (const ch of args || '') {
    if (quote) {
      value += ch
      if (ch === quote) quote = ''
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
      out.push(value.trim())
      value = ''
      continue
    }
    value += ch
  }
  if (value.trim() || out.length) out.push(value.trim())
  return out
}

function normalizeRegisterBody(body: unknown): { scope: string; slot: number } | null {
  const text = String(body || '').trim()
  const match = text.match(REGISTER_BODY_RE)
  if (!match) return null
  return { scope: match[1], slot: Number(match[2]) }
}

// Parse one `.inc` (or `.ss`, for scene-local definitions) into raw entries.
export function parseInc(source: unknown, name = ''): ParsedIncFile {
  const cleaned = stripBlockComments(String(source || '').replace(/^\uFEFF/, ''))
  const lines = cleaned.split(/\r?\n/)
  const entries: IncEntry[] = []
  let current: MutableIncEntry | null = null

  const flush = (): void => {
    if (!current) return
    const body = current.body.join('\n').trim()
    let params = current.params
    let fixedArgs = current.fixedArgs
    // `#DEFINE name(@PARAM) body` is a parameterised preprocessor macro when
    // every argument is an ASCII `@`/`$` placeholder used in the body. Literal
    // selector overloads such as `#DEFINE @MPLAY(＠町) ...` stay fixed.
    if (current.kind === 'define' && fixedArgs && fixedArgs.length) {
      const names: Array<string | null> = fixedArgs.map((arg) => {
        const match = String(arg).match(/^([@$][A-Za-z_][A-Za-z0-9_]*)/)
        return match ? match[1] ?? null : null
      })
      if (names.every((name): name is string => Boolean(name)) && names.some((name) => name && body.includes(name))) {
        params = names as string[]
        fixedArgs = null
      }
    }
    entries.push({ ...current, body, params, fixedArgs })
    current = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const match = line.match(DIRECTIVE_RE)
    if (match) {
      flush()
      const kind = match[1].toLowerCase()
      const header = splitHeader(match[2])
      if (!header) continue
      current = {
        kind,
        name: header.name,
        args: header.args,
        params: kind === 'macro' && header.args != null ? splitArgs(header.args) : null,
        fixedArgs: kind === 'define' && header.args != null ? splitArgs(header.args) : null,
        line: i + 1,
        body: [],
      }
      const initial = header.tail.trim()
      if (initial) current.body.push(initial)
      continue
    }
    if (!current) continue
    if (/^\s*#\s*(?:macro|define|command)\b/i.test(line)) {
      flush()
      continue
    }
    current.body.push(line)
  }
  flush()

  return { name, entries }
}

function bodyResolvesToRegister(body: unknown): { scope: string; slot: number } | null {
  const text = stripLineComment(String(body || '').split(/\r?\n/)[0] || '').trim()
  return normalizeRegisterBody(text)
}

function bodyResolvesToConstant(body: unknown): number | null {
  const text = stripLineComment(String(body || '').split(/\r?\n/)[0] || '').trim()
  return CONST_BODY_RE.test(text) ? Number(text) : null
}

// Build the symbol table. Registers win over constants; a name is only entered
// once so scene-local definitions can be layered on top of the global files.
// Both `_CL_sys01.inc` and `_CL_forCLANNAD.inc` aliases resolve to real
// registers: state classification is by actual effects in the reduced graph,
// never by which file happened to declare the name. `＠選択` (F[1089]) is the
// menu result variable.
function sourceRank(name: string): number {
  return /(^|[\\/])_CL_sys01\.inc$/i.test(name) ? 0 : 1
}

export function buildSymbolTable(
  parsedFiles: Iterable<ParsedIncFile>,
  { sceneLocal = [] }: { sceneLocal?: ParsedIncFile[] } = {},
): SymbolTable {
  const symbols: SymbolTable = new Map()
  const add = (name: string, symbol: SymbolEntry): void => {
    if (!name || symbols.has(name)) return
    symbols.set(name, symbol)
  }
  const consume = (entries: IncEntry[]): void => {
    for (const entry of entries) {
      if (entry.kind !== 'define') continue
      const register = bodyResolvesToRegister(entry.body)
      if (register) {
        add(entry.name, { kind: 'register', ...register })
        continue
      }
      const constant = bodyResolvesToConstant(entry.body)
      if (constant != null) {
        add(entry.name, { kind: 'constant', value: constant })
        continue
      }
      add(entry.name, { kind: 'opaque' })
    }
  }
  const ordered = [...parsedFiles].sort((a, b) => sourceRank(a.name) - sourceRank(b.name))
  for (const file of ordered) consume(file.entries)
  for (const file of sceneLocal) consume(file.entries)
  return symbols
}

function calledNames(body: string): Set<string> {
  const calls = new Set<string>()
  // Parenthesised calls (`@foo(args)`) and bare define calls (`@INNER`) both
  // carry ancestry: a macro may invoke a logic-bearing define without passing
  // arguments. Register/constant aliases are filtered out by `isAliasEntry`.
  const re = /(^|[\s;{])(@[^\s(=+*/<>!]+)/g
  let match
  while ((match = re.exec(body))) {
    const name = match[2]
    if (name) calls.add(name)
  }
  return calls
}

function firstBodyLine(entry: IncEntry): string {
  return stripLineComment(String(entry.body || '').split(/\r?\n/)[0] || '').trim()
}

function registerAliasSlot(entry: IncEntry): string | null {
  if (entry.kind !== 'define') return null
  const match = firstBodyLine(entry).match(REGISTER_BODY_RE)
  return match ? `${match[1]}${Number(match[2])}` : null
}

function isAliasEntry(entry: IncEntry): boolean {
  const first = firstBodyLine(entry)
  return REGISTER_BODY_RE.test(first) || /^-?\d+$/.test(first)
}

function escapeRegExp(value: unknown): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Merely passing an alias to a drawing call is presentation. Assigning through
// it is a real register write, even though the source only names the alias.
// Only register aliases are considered; integer constants and member/property
// writes (`@color.x = ...`) are deliberately excluded.
function aliasAssignmentPattern(registerAliasNames: Set<string>): RegExp | null {
  if (!registerAliasNames.size) return null
  const names = [...registerAliasNames]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  return new RegExp(`(?:^|[\\s;{])(?:${names})\\s*(?:[+\\-*/%]?=)(?!=)`, 'm')
}

// Classify every macro/define as presentation or logic. The rule is the one
// from the execution plan: an entry is logic-bearing only if it touches an F/G
// register, references a ＠ variable, contains control flow, or calls an entry
// that does. Z/A/L/S-only bodies (BGM memory, window state, skill strings) are
// presentation.
export function classifyEntries(parsedFiles: ParsedIncFile[]): Map<string, boolean> {
  const macros = new Map<string, IncEntry[]>()
  const defines: IncEntry[] = []
  const definesByName = new Map<string, IncEntry[]>()
  for (const file of parsedFiles) {
    for (const entry of file.entries) {
      if (entry.kind === 'macro') {
        if (!macros.has(entry.name)) macros.set(entry.name, [])
        macros.get(entry.name)?.push(entry)
      } else {
        defines.push(entry)
        if (!definesByName.has(entry.name)) definesByName.set(entry.name, [])
        definesByName.get(entry.name)?.push(entry)
      }
    }
  }

  const registerAliasNames = new Set(
    [...definesByName.values()]
      .flat()
      .filter((entry) => registerAliasSlot(entry))
      .map((entry) => entry.name),
  )
  const aliasWriteRe = aliasAssignmentPattern(registerAliasNames)
  const logic = new Map()
  const visiting = new Set()

  // Resolve a call name through the complete entry table, so #MACRO bodies that
  // call logic-bearing #DEFINE entries (including recursive chains) inherit
  // that logic. When a name has both macro and define overloads the macro
  // classification wins, preserving existing presentation overloads such as
  // @MPLAY.
  const nameIsLogic = (name: string): boolean => {
    const macroEntries = macros.get(name)
    if (macroEntries) return macroEntries.some((entry) => isLogic(entry))
    const defineEntries = definesByName.get(name)
    return defineEntries ? defineEntries.some((entry) => isLogic(entry)) : false
  }

  const isLogic = (entry: IncEntry): boolean => {
    if (logic.has(entry)) return logic.get(entry)
    if (visiting.has(entry)) return false
    // A `#DEFINE name F[n]` / `#DEFINE name 10` is a symbol alias, not a
    // statement macro. Its register/constant body must not make callers look
    // logic-bearing.
    if (isAliasEntry(entry)) {
      logic.set(entry, false)
      return false
    }
    visiting.add(entry)
    const body = stripCommentsAndStrings(entry.body)
    let result =
      REGISTER_REF_RE.test(body) ||
      CONTROL_FLOW_RE.test(body) ||
      [...body.matchAll(FULLWIDTH_VAR_RE)].some((m) => !isBuiltinConstant(m[0]))
    // Voice/audio helpers such as `@KOE2` expand to `FARCALL(seen9600,...)`
    // with extra arguments. That is playback, not a story transfer: treat a
    // body as presentation when every call targets seen9600 and it touches no
    // F/G register or ＠ variable and has no other control flow.
    if (result) {
      const voiceCalls = [...body.matchAll(/FARCALL\s*\(\s*"?seen(\d+)/gi)].map((m) => m[1])
      const otherControl = body
        .replace(/FARCALL\s*\([^)]*\)/gi, '')
        .match(/\b(?:IF|ELSEIF|SWITCH|CASE|GOTO|GOSUB|JUMP|RETURN|RETURNMENU|SELMSG|SELBTN|SEL)\b/i)
      if (
        voiceCalls.length &&
        voiceCalls.every((target) => target === '9600') &&
        !REGISTER_REF_RE.test(body) &&
        ![...body.matchAll(FULLWIDTH_VAR_RE)].some((m) => !isBuiltinConstant(m[0])) &&
        !otherControl
      ) {
        result = false
      }
    }
    // Executable #MACRO and #DEFINE bodies that assign through a register alias
    // are logic. The alias definition itself (`#DEFINE @color F[110]`) and
    // integer constants never reach this point; dead writes are left to the
    // reducer.
    if (!result && aliasWriteRe && aliasWriteRe.test(body)) result = true
    if (!result) {
      for (const call of calledNames(body)) {
        const macroEntries = macros.get(call) || []
        const defineEntries = definesByName.get(call) || []
        if (!macroEntries.length && !defineEntries.length) continue
        if (!macroEntries.length && defineEntries.every((candidate) => isAliasEntry(candidate))) {
          continue
        }
        if (nameIsLogic(call)) {
          result = true
          break
        }
      }
    }
    visiting.delete(entry)
    logic.set(entry, result)
    return result
  }

  const decisions = new Map<string, boolean>()
  for (const [name, entries] of macros) decisions.set(name, entries.some((entry) => isLogic(entry)))
  for (const [name, entries] of definesByName) {
    if (!decisions.has(name)) decisions.set(name, entries.some((entry) => isLogic(entry)))
  }
  return decisions
}

function stripCommentsAndStrings(body: unknown): string {
  return String(body || '')
    .split(/\r?\n/)
    .map((line) => stripLineComment(line))
    .join('\n')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
}

function isBuiltinConstant(name: string): boolean {
  return name === '@ON' || name === '@OFF'
}

export function registerKey(register: Register): string {
  return `${register.scope}[${register.slot}]`
}

// Scene files use `#DEFINE` only for local aliases (seen9070/seen9999). Capture
// the single definition line; .ss continuation lines are not macro bodies.
export function parseLocalDefines(source: unknown, name = ''): ParsedIncFile {
  const cleaned = stripBlockComments(String(source || '').replace(/^\uFEFF/, ''))
  const entries = []
  for (const [index, line] of cleaned.split(/\r?\n/).entries()) {
    const match = line.match(DIRECTIVE_RE)
    if (!match || match[1].toLowerCase() !== 'define') continue
    const header = splitHeader(match[2])
    if (!header) continue
    entries.push({
      kind: 'define',
      name: header.name,
      args: header.args,
      params: null,
      fixedArgs: header.args != null ? splitArgs(header.args) : null,
      line: index + 1,
      body: header.tail.trim(),
    })
  }
  return { name, entries }
}
