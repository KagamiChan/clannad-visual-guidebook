// Adapter for the committed compact tuple Formal Game Logic IR
// (`data/provenance/game-logic-ir.json`, schemaVersion 1).
//
// The snapshot is a closed structural schema:
//   scenes: { "0444": [ ["if", line, [[armLine, expr, body], ...], elseBody], ... ] }
// with integer/register/op expression tuples (see
// `data/provenance/game-logic-ir.schema.json`). It deliberately contains no
// dialogue, choice wording, per-choice line numbers or register names.
//
// This module rebuilds the structural scene/CFG shape consumed by
// `build-cfg.mjs` / `verify.mjs` from those tuples. It never invents evidence:
// a menu tuple has one line and an ordered serial list (its implicit result is
// the zero-based choice index in F1089), so choice entries carry the serial and
// index but no fabricated source line. `nar` spans carry first/last/count and a
// serial-list hash; interior serial-to-line mapping is not representable and is
// reported as unresolved by the witness matcher.

import { buildCfg } from './build-cfg.mjs'

export const IR_SCHEMA_VERSION = 1

const REGISTER = /^([FGZALKS])([0-9]+)$/
const BINARY_OPS = new Set(['==', '!=', '<', '<=', '>', '>=', '&&', '||', '+', '-', '*', '/', '%'])

// The locked implicit menu result register (schema.json menuStatement).
export const MENU_INDEX_REGISTER = 'F1089'

export function normalizeIrScene(key) {
  return String(key || '')
    .replace(/^seen/i, '')
    .replace(/\.ss$/i, '')
    .padStart(4, '0')
}

export function padSceneId(scene) {
  return String(scene || '').padStart(4, '0')
}

export function normalizeSerial(value) {
  return String(value ?? '').replace(/\D/g, '').padStart(8, '0')
}

export function registerName(register) {
  if (!register) return null
  if (typeof register === 'string') return register
  return `${register.scope}[${register.slot}]`
}

export function registerFromToken(token) {
  const match = REGISTER.exec(String(token ?? ''))
  if (!match) return null
  return { op: 'reg', scope: match[1], slot: Number(match[2]) }
}

export function exprFromTuple(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return { op: 'lit', value }
  if (typeof value === 'string') {
    const register = registerFromToken(value)
    return register || { op: 'opaque', code: 'unparsed-register' }
  }
  if (Array.isArray(value)) {
    if (value[0] === 'unknown') return { op: 'opaque', code: String(value[1] ?? 'unknown') }
    if (value[0] === '!') return { op: '!', value: exprFromTuple(value[1]) }
    if (BINARY_OPS.has(value[0])) {
      return {
        op: value[0],
        left: exprFromTuple(value[1]),
        right: exprFromTuple(value[2]),
      }
    }
    return { op: 'opaque', code: `unparsed-op-${String(value[0])}` }
  }
  return { op: 'opaque', code: 'unparsed-expression' }
}

// Canonical text form of a tuple expression. Used for structural diffs and for
// the IF-arm dispatch parser in `build-cfg.mjs`.
export function renderExpr(ast) {
  if (ast == null) return ''
  if (typeof ast === 'number') return String(ast)
  if (typeof ast === 'string') {
    const register = registerFromToken(ast)
    return register ? registerName(register) : ast
  }
  if (!Array.isArray(ast)) return ''
  if (ast[0] === 'unknown') return `unknown(${ast[1]})`
  if (ast[0] === '!') return `!${renderExpr(ast[1])}`
  return `(${renderExpr(ast[1])} ${ast[0]} ${renderExpr(ast[2])})`
}

export function narrativeToken(span) {
  if (!span) return ''
  if (span.hash) {
    return `${span.firstSerial ?? '?'}-${span.lastSerial ?? '?'}#${span.count ?? '?'}@${span.hash}`
  }
  if (span.serials?.length) return span.serials.join(',')
  if (span.firstSerial != null || span.lastSerial != null) {
    return `${span.firstSerial ?? '?'}-${span.lastSerial ?? '?'}#${span.count ?? '?'}`
  }
  return ''
}

export function narrativeHasSerial(span, serial) {
  if (!span || serial == null) return false
  const needle = normalizeSerial(serial)
  for (const value of span.serials || []) {
    if (normalizeSerial(value) === needle) return true
  }
  // Endpoints are exact; the interior of a coalesced contiguous span is not
  // individually addressable in the committed IR.
  if (span.firstSerial != null && normalizeSerial(span.firstSerial) === needle) return true
  if (span.lastSerial != null && normalizeSerial(span.lastSerial) === needle) return true
  return false
}

// Exact line-to-serial pairing against a narrative span. A coalesced span has
// no interior line mapping, so only endpoints (or explicit 1:1 lists) are
// decidable. Returns match | mismatch | unresolved | outside.
export function matchEndingWitnessSpan(span, line, serial) {
  if (!span || line == null || serial == null) return 'unresolved'
  const at = Number(line)
  const start = Number(span.line)
  const end = Number(span.endLine ?? span.line)
  if (!Number.isFinite(at) || !Number.isFinite(start) || !Number.isFinite(end)) return 'unresolved'
  if (at < start || at > end) return 'outside'
  const needle = normalizeSerial(serial)
  const same = (value) => normalizeSerial(value) === needle
  const explicit = (span.serials || []).map(String)
  if (explicit.length) {
    if (at === start && same(explicit[0])) return 'match'
    if (at === end && same(explicit[explicit.length - 1])) return 'match'
    if (at === start && !same(explicit[0])) return 'mismatch'
    if (at === end && !same(explicit[explicit.length - 1])) return 'mismatch'
    const lineCount = end - start + 1
    if (explicit.length === lineCount) return same(explicit[at - start]) ? 'match' : 'mismatch'
    return 'unresolved'
  }
  if (span.firstSerial != null || span.lastSerial != null) {
    if (at === start) return same(span.firstSerial ?? span.lastSerial) ? 'match' : 'mismatch'
    if (at === end) return same(span.lastSerial ?? span.firstSerial) ? 'match' : 'mismatch'
    return 'unresolved'
  }
  return 'unresolved'
}

// Return the IR with derived (schema-preserving, non-file) indexes used by the
// verifier. The tuple is the only source of truth; `choices` merely exposes the
// ordered serial list as index/serial pairs, matching the schema's implicit
// F1089 result semantics. `slots` is not a register-name registry: it counts
// live slot IDs for report metadata only.
export function indexIr(ir) {
  const menus = (ir.menus || []).map((menu) => ({
    scene: normalizeIrScene(menu.scene),
    line: menu.line,
    kind: menu.kind,
    serials: menu.serials.map((serial) => normalizeSerial(serial)),
    choices: menu.serials.map((serial, index) => ({
      index,
      serial: normalizeSerial(serial),
      line: null,
    })),
  }))
  const bySite = new Map()
  for (const menu of menus) {
    const key = `${menu.scene}:${menu.line}`
    if (!bySite.has(key)) bySite.set(key, [])
    bySite.get(key).push(menu)
  }
  return { ...ir, menus, menuBySite: bySite }
}

// ---- Tuple -> internal structural adapter -------------------------------

export function padZ(z) {
  return `Z${String(Number(z) || 0).padStart(2, '0')}`
}

function assignmentOf(registerToken, operator, exprTuple) {
  const reg = registerFromToken(registerToken)
  const expr = exprFromTuple(exprTuple)
  let effective = expr
  if (operator === '+=') effective = { op: '+', left: reg, right: expr }
  else if (operator === '-=') effective = { op: '-', left: reg, right: expr }
  let value = null
  if (operator === '=' && typeof exprTuple === 'number' && Number.isFinite(exprTuple)) value = exprTuple
  return {
    var: registerName(reg),
    op: operator === '=' ? 'set' : operator === '+=' ? 'add' : 'sub',
    value,
    ast: { reg, expr: effective },
  }
}

function narrativeSpanOf(tuple) {
  const [, line, endLine, firstSerial, lastSerial, count, hash] = tuple
  return {
    line,
    endLine,
    serials: [],
    firstSerial,
    lastSerial,
    count,
    hash,
    token: narrativeToken({ firstSerial, lastSerial, count, hash }),
  }
}

function statementItems(body) {
  const items = []
  for (const statement of body || []) {
    const kind = statement[0]
    const line = statement[1]
    switch (kind) {
      case 'label':
        items.push({ kind: 'label', line, label: statement[2] })
        break
      case 'assign': {
        const assignment = assignmentOf(statement[2], statement[3], statement[4])
        items.push({
          kind: 'effect',
          line,
          assignment,
          register: assignment.ast.reg,
          expr: assignment.ast.expr,
        })
        break
      }
      case 'if':
        items.push({
          kind: 'if',
          line,
          arms: statement[2].map((arm) => ({
            line: arm[0],
            cond: renderExpr(arm[1]),
            condAst: exprFromTuple(arm[1]),
            body: statementItems(arm[2]),
          })),
          elseBody: statement[3] ? statementItems(statement[3]) : null,
        })
        break
      case 'switch': {
        const arms = []
        for (const [valueExpr, caseBody] of statement[3]) {
          const caseItems = statementItems(caseBody)
          if (typeof valueExpr === 'number') {
            arms.push({ line, label: String(valueExpr), body: caseItems })
          } else {
            // A non-literal case value is retained as an unresolved arm: the
            // walker must not claim a concrete match for it.
            arms.push({ line, label: null, body: caseItems })
          }
        }
        items.push({
          kind: 'switch',
          line,
          expr: renderExpr(statement[2]),
          exprAst: exprFromTuple(statement[2]),
          arms,
          defaultBody: statement[4] ? statementItems(statement[4]) : null,
        })
        break
      }
      case 'while':
        // Real-time loops only survive in minigame/system scenes. Model the
        // body once and keep the unknown back edge as a gap witness.
        items.push({
          kind: 'if',
          line,
          arms: [
            {
              line,
              cond: renderExpr(statement[2]),
              condAst: exprFromTuple(statement[2]),
              body: statementItems(statement[3]),
            },
          ],
          elseBody: null,
          loop: { condAst: exprFromTuple(statement[2]), body: statement[3] },
        })
        break
      case 'menu': {
        const register = registerFromToken(MENU_INDEX_REGISTER)
        items.push({
          kind: 'menu',
          type: statement[2],
          line,
          endLine: line,
          // Dispatch parsing compares the arm condition text with this token, so
          // it uses the canonical bracketed register name; the typed register
          // object below is what the state-aware walker uses to seed F[1089].
          var: registerName(register),
          register,
          entries: statement[3].map((serial, index) => ({
            index,
            line: null,
            serial: normalizeSerial(serial),
            serialKind: null,
            dynamic: false,
          })),
          serials: statement[3].map((serial) => normalizeSerial(serial)),
          ir: { kind: statement[2], line, serials: statement[3] },
        })
        break
      }
      case 'goto':
      case 'gosub':
        items.push({ kind, line, label: statement[2] })
        break
      case 'jump':
        items.push({
          kind: 'jump',
          line,
          scene: padSceneId(statement[2]),
          entryZ: statement[3],
          label: Number.isInteger(statement[3]) ? padZ(statement[3]) : null,
          unknown: Number.isInteger(statement[3]) ? null : { reason: 'unknown-jump-entry' },
        })
        break
      case 'farcall':
        items.push({
          kind: 'farcall',
          line,
          scene: padSceneId(statement[2]),
          label: padZ(statement[3]),
          z: statement[3],
        })
        break
      case 'return':
      case 'break':
        items.push({ kind, line })
        break
      case 'returnmenu':
        items.push({ kind: 'title-menu', line })
        break
      case 'bg':
        items.push({
          kind: 'effect',
          line,
          endLine: line,
          presentation: {
            kind: 'background',
            line,
            endLine: line,
            serials: [],
            asset: statement[2],
            id: statement[2],
            code: null,
          },
        })
        break
      case 'nar': {
        const span = narrativeSpanOf(statement)
        items.push({
          kind: 'effect',
          line,
          endLine: statement[2],
          narrative: {
            line: span.line,
            endLine: span.endLine,
            serials: [],
            firstSerial: span.firstSerial,
            lastSerial: span.lastSerial,
            count: span.count,
            hash: span.hash,
            spans: [span],
          },
        })
        break
      }
      case 'event':
        // The compiler records achievement/fuko side effects as typed events
        // without register writes. Dialogue/movie presentation is erased, so the
        // event is transparent for control flow; any guard that reads the
        // underlying flag stays unestablished and therefore cannot become a
        // false positive witness.
        items.push({
          kind: 'effect',
          line,
          event: { kind: statement[2], id: statement[3] },
        })
        break
      case 'opaque':
        items.push({
          kind: 'effect',
          line,
          unknown: { reason: `opaque-${statement[2]}` },
          opaque: {
            target: statement[2],
            reads: [...(statement[3]?.reads || [])],
            writes: [...(statement[3]?.writes || [])],
          },
        })
        break
      default:
        items.push({ kind: 'effect', line, unknown: { reason: `unmodelled-op-${kind}` } })
        break
    }
  }
  return items
}

export function adaptIrScene(sceneKey, body) {
  const key = normalizeIrScene(sceneKey)
  const items = statementItems(body)
  const menuItems = []
  const collect = (list) => {
    for (const item of list) {
      if (item.kind === 'menu') menuItems.push(item)
      if (item.arms) for (const arm of item.arms) collect(arm.body)
      if (item.elseBody) collect(item.elseBody)
      if (item.defaultBody) collect(item.defaultBody)
    }
  }
  collect(items)
  const scene = {
    name: `seen${key}.ss`,
    sceneKey: key,
    root: { kind: 'block', body: items },
    menus: menuItems,
  }
  return { scene, cfg: buildCfg(scene), key }
}

export function buildIrScenes(ir) {
  const scenes = new Map()
  for (const [key, body] of Object.entries(ir.scenes || {})) {
    const adapted = adaptIrScene(key, body)
    adapted.ir = { body }
    scenes.set(adapted.key, adapted)
  }
  return scenes
}

// Finite initial value domains. Siglus numeric registers default to 0 and the
// tuple IR only records literal/selection writes. Any arithmetic, string or
// opaque write makes a register unbounded. These domains prune impossible
// fall-throughs; `ir-search` still refuses to treat a merely in-domain nonzero
// value as a concrete pre-state.
export function buildInitialDomains(ir) {
  const writes = new Map()
  const canonical = (key) => {
    const register = registerFromToken(key)
    return register ? registerName(register) : String(key)
  }
  const record = (register, kind, value = null) => {
    const key = canonical(register)
    if (!writes.has(key)) writes.set(key, { literals: new Set(), unbounded: false })
    const entry = writes.get(key)
    if (kind === 'literal') entry.literals.add(value)
    else entry.unbounded = true
  }
  const exprIsLiteral = (value) => typeof value === 'number' && Number.isFinite(value)
  const walkExpr = (value) => {
    if (typeof value === 'number') return
    if (typeof value === 'string') return
    if (Array.isArray(value)) {
      if (value[0] === 'unknown') return
      walkExpr(value[1])
      walkExpr(value[2])
    }
  }
  const walk = (body) => {
    for (const statement of body || []) {
      const kind = statement[0]
      if (kind === 'assign') {
        const key = statement[2]
        if (statement[3] === '=' && exprIsLiteral(statement[4])) record(key, 'literal', statement[4])
        else record(key, 'other')
      } else if (kind === 'menu') {
        for (let index = 0; index < statement[3].length; index++) {
          record(MENU_INDEX_REGISTER, 'literal', index)
        }
      } else if (kind === 'if') {
        for (const arm of statement[2]) {
          walkExpr(arm[1])
          walk(arm[2])
        }
        if (statement[3]) walk(statement[3])
      } else if (kind === 'switch') {
        walkExpr(statement[2])
        for (const arm of statement[3]) {
          walkExpr(arm[0])
          walk(arm[1])
        }
        if (statement[4]) walk(statement[4])
      } else if (kind === 'while') {
        walkExpr(statement[2])
        walk(statement[3])
      } else if (kind === 'opaque') {
        for (const register of statement[3]?.writes || []) {
          const ref = registerFromToken(register)
          if (ref) record(registerName(ref), 'other')
        }
      }
    }
  }
  for (const body of Object.values(ir.scenes || {})) walk(body)
  const domains = new Map()
  for (const [key, entry] of writes) {
    if (entry.unbounded) continue
    const values = new Set(entry.literals)
    if (/^[FGZAL]\[/.test(key)) values.add(0)
    if (!values.size) continue
    const sorted = [...values].sort((a, b) => a - b)
    if (sorted.length > 64 || sorted[sorted.length - 1] - sorted[0] > 512) continue
    domains.set(key, new Set(sorted))
  }
  return domains
}

export function irBodyOf(adapted) {
  return adapted?.scene?.root?.body || []
}
