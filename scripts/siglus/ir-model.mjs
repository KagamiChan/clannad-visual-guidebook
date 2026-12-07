// Adapt the committed Formal Game Logic IR (`data/provenance/game-logic-ir.json`)
// into the structural scene shape consumed by `build-cfg.mjs` / `verify.mjs`.
//
// The IR is a reduced, presentation-free AST with exact `(line, serial)`
// coordinates. Rebuilding the same intra-scene CFG from it lets the read-only
// verifier run offline (no Steam `.ss` files) while keeping the original
// data-driven checks intact. The adapter never invents coordinates: every label,
// menu, guard, assignment and control-flow edge comes from the IR.

import { buildCfg } from './build-cfg.mjs'

export const IR_SCENE_FILE = /^seen(\d{4})\.ss$/

export function normalizeIrScene(key) {
  return String(key || '')
    .replace(/^seen/i, '')
    .replace(/\.ss$/i, '')
    .padStart(4, '0')
}

export function registerName(register) {
  if (!register) return null
  return `${register.scope}[${register.slot}]`
}

function narrativeSpanOf(op) {
  return {
    line: op.line,
    endLine: op.endLine ?? op.line,
    serials: op.serials || (op.serial != null ? [op.serial] : []),
    firstSerial: op.firstSerial ?? null,
    lastSerial: op.lastSerial ?? null,
    count: op.count ?? null,
  }
}

// Compact identity for a narrative span. Contiguous blocks carry
// firstSerial/lastSerial/count instead of an explicit list.
export function narrativeToken(span) {
  if (!span) return ''
  if (span.serials?.length) return span.serials.join(',')
  if (span.firstSerial != null || span.lastSerial != null) {
    return `${span.firstSerial ?? '?'}-${span.lastSerial ?? '?'}#${span.count ?? '?'}`
  }
  return ''
}

export function narrativeHasSerial(span, serial) {
  if (!span || serial == null) return false
  const needle = String(serial).replace(/\D/g, '').padStart(8, '0')
  for (const value of span.serials || []) {
    if (String(value).replace(/\D/g, '').padStart(8, '0') === needle) return true
  }
  if (span.firstSerial != null || span.lastSerial != null) {
    const first = Number(String(span.firstSerial ?? span.lastSerial).replace(/\D/g, ''))
    const last = Number(String(span.lastSerial ?? span.firstSerial).replace(/\D/g, ''))
    const value = Number(needle)
    if (Number.isFinite(first) && Number.isFinite(last) && Number.isFinite(value)) {
      return value >= Math.min(first, last) && value <= Math.max(first, last)
    }
  }
  return false
}

// Exact line-to-serial pairing. A serial range is NOT a Cartesian product: an
// endpoint serial only belongs to its endpoint line. Explicit serial lists map
// by index only when one serial exists per line (or for unambiguous endpoints).
// Returns match | mismatch | unresolved.
export function matchEndingWitnessSpan(span, line, serial) {
  if (!span || line == null || serial == null) return 'unresolved'
  const at = Number(line)
  const start = Number(span.line)
  const end = Number(span.endLine ?? span.line)
  if (!Number.isFinite(at) || !Number.isFinite(start) || !Number.isFinite(end)) return 'unresolved'
  if (at < start || at > end) return 'outside'
  const needle = String(serial).replace(/\D/g, '').padStart(8, '0')
  const same = (value) => String(value).replace(/\D/g, '').padStart(8, '0') === needle
  const explicit = (span.serials || []).map((value) => String(value))
  if (explicit.length) {
    // Unambiguous endpoints even when multiple messages share the span.
    if (at === start && same(explicit[0])) return 'match'
    if (at === end && same(explicit[explicit.length - 1])) return 'match'
    if (at === start && !same(explicit[0])) return 'mismatch'
    if (at === end && !same(explicit[explicit.length - 1])) return 'mismatch'
    const lineCount = end - start + 1
    if (explicit.length === lineCount) {
      return same(explicit[at - start]) ? 'match' : 'mismatch'
    }
    if (explicit.length === 1 && at === start) return same(explicit[0]) ? 'match' : 'mismatch'
    return 'unresolved'
  }
  if (span.firstSerial != null || span.lastSerial != null) {
    const first = span.firstSerial ?? span.lastSerial
    const last = span.lastSerial ?? span.firstSerial
    if (at === start) return same(first) ? 'match' : 'mismatch'
    if (at === end) return same(last) ? 'match' : 'mismatch'
    return 'unresolved'
  }
  return 'unresolved'
}

function padScene(scene) {
  return String(scene || '').padStart(4, '0')
}

function padZ(z) {
  return `Z${String(Number(z) || 0).padStart(2, '0')}`
}

// Canonical text form, matching the parser's condition strings so the existing
// dispatch resolver can extract `F[k] == v` arms without a second grammar.
export function renderExpr(ast) {
  if (ast == null) return ''
  switch (ast.op) {
    case 'lit':
      return String(ast.value)
    case 'reg':
      return registerName(ast)
    case 'neg':
      return `-${renderExpr(ast.value ?? ast.operand ?? ast.left)}`
    case '!':
      return `!${renderExpr(ast.value ?? ast.operand ?? ast.left)}`
    case 'opaque':
      return `opaque(${ast.code || 'unknown'})`
    case 'mes':
      return `mes(${ast.serial || '?'})`
    case 'search':
      return `search(${renderExpr(ast.source ?? ast.index ?? ast.expr)},${renderExpr(ast.needle)})`
    case 'external':
      return `external(${ast.code || '?'})`
    default: {
      const left = renderExpr(ast.left)
      const right = renderExpr(ast.right)
      if (left === '' && right === '') return `opaque(${ast.op || 'unknown'})`
      return `(${left} ${ast.op} ${right})`
    }
  }
}

function assignmentOf(op) {
  const name = registerName(op.reg)
  const expr = op.expr
  let assignment
  if (expr && expr.op === 'lit' && typeof expr.value === 'number') {
    assignment = { var: name, op: 'set', value: expr.value }
  } else if (
    expr &&
    (expr.op === '+' || expr.op === '-') &&
    expr.left &&
    expr.left.op === 'reg' &&
    expr.left.scope === op.reg.scope &&
    expr.left.slot === op.reg.slot &&
    expr.right &&
    expr.right.op === 'lit'
  ) {
    assignment = { var: name, op: expr.op === '+' ? 'add' : 'sub', value: expr.right.value }
  } else {
    assignment = { var: name, op: 'expr', value: null }
  }
  return { ...assignment, ast: { reg: op.reg, expr } }
}

function statementItems(body, sceneKey) {
  const items = []
  for (const op of body || []) {
    switch (op.op) {
      case 'label':
        items.push({ kind: 'label', line: op.line, label: op.name })
        break
      case 'assign':
        items.push({
          kind: 'effect',
          line: op.line,
          assignment: assignmentOf(op),
          register: op.reg,
          expr: op.expr,
        })
        break
      case 'if':
        items.push({
          kind: 'if',
          line: op.line,
          arms: (op.arms || []).map((arm) => ({
            line: arm.line,
            cond: renderExpr(arm.cond),
            condAst: arm.cond,
            body: statementItems(arm.body, sceneKey),
          })),
          elseBody: op.elseBody ? statementItems(op.elseBody, sceneKey) : null,
        })
        break
      case 'switch': {
        const arms = []
        for (const arm of op.cases || []) {
          const armBody = statementItems(arm.body, sceneKey)
          const values = (arm.values || []).filter((value) => value && value.op === 'lit')
          const numeric = values.map((value) => value.value).filter((value) => Number.isFinite(value))
          if (!numeric.length) {
            arms.push({ line: arm.line, label: null, body: armBody })
            continue
          }
          for (const value of numeric) {
            arms.push({ line: arm.line, label: String(value), body: armBody })
          }
        }
        // Statement after the switch is represented by buildCfg falling
        // through to `next`; only the discriminant and arms matter here.
        items.push({
          kind: 'switch',
          line: op.line,
          expr: renderExpr(op.expr),
          exprAst: op.expr,
          arms,
        })
        break
      }
      case 'menu':
        items.push({
          kind: 'menu',
          type: op.kind,
          line: op.line,
          endLine: op.endLine,
          var: registerName(op.var),
          register: op.var,
          entries: (op.choices || []).map((choice) => ({
            index: choice.index,
            line: choice.line,
            serial: choice.serial || null,
            serialKind: choice.kind || null,
            dynamic: choice.dynamic === true,
          })),
          ir: op,
        })
        break
      case 'goto':
      case 'gosub':
        items.push({ kind: op.op, line: op.line, label: op.label })
        break
      case 'jump':
        items.push({ kind: 'jump', line: op.line, scene: padScene(op.scene) })
        break
      case 'farcall':
        items.push({
          kind: 'farcall',
          line: op.line,
          scene: padScene(op.scene),
          label: padZ(op.z),
          z: op.z,
        })
        break
      case 'return':
        items.push({ kind: 'return', line: op.line })
        break
      case 'returnmenu':
        items.push({ kind: 'title-menu', line: op.line })
        break
      case 'break':
        items.push({ kind: 'break', line: op.line })
        break
      case 'while':
        // The reduced IR only keeps real-time loops in the minigame scenes.
        // Model the body once and record the unresolved back edge as a gap.
        items.push({
          kind: 'if',
          line: op.line,
          arms: [
            {
              line: op.line,
              cond: renderExpr(op.cond),
              condAst: op.cond,
              body: statementItems(op.body, sceneKey),
            },
          ],
          elseBody: null,
          loop: { condAst: op.cond, body: op.body },
        })
        break
      case 'mes':
        items.push({ kind: 'effect', line: op.line, dialogue: true })
        break
      case 'narrative': {
        // Typed narrative span retained by the compiler. It has no control-flow
        // effect (menu reachability treats it as transparent) but its serial
        // coordinates are useful as outcome evidence and in the IR diff.
        // Consecutive spans are compacted into one node; all serials and
        // coordinates are preserved for terminal-presentation comparisons.
        const span = narrativeSpanOf(op)
        const previous = items[items.length - 1]
        if (
          previous &&
          previous.kind === 'effect' &&
          previous.narrative &&
          !previous.assignment &&
          !previous.unknown
        ) {
          previous.narrative.spans.push(span)
          previous.narrative.serials.push(...span.serials)
          previous.narrative.endLine = span.endLine
          previous.endLine = span.endLine
        } else {
          items.push({
            kind: 'effect',
            line: op.line,
            endLine: op.endLine ?? op.line,
            narrative: {
              line: op.line,
              endLine: op.endLine ?? op.line,
              serials: [...span.serials],
              spans: [span],
            },
          })
        }
        break
      }
      case 'background':
      case 'bg':
      case 'staging': {
        // Compiler-side staging/background observation. Presentation-only,
        // therefore transparent for menu reachability, but retained as terminal
        // staging evidence (distinct staging must remain distinguishable). For
        // `staging`, the asset ID is the equivalence token: the same asset on
        // different lines denotes the same resource.
        items.push({
          kind: 'effect',
          line: op.line,
          endLine: op.endLine ?? op.line,
          presentation: {
            kind: op.kind || (op.op === 'staging' ? 'staging' : 'background'),
            line: op.line,
            endLine: op.endLine ?? op.line,
            serials: op.serials || (op.serial != null ? [op.serial] : []),
            asset: op.asset ?? null,
            id: op.id ?? null,
            code: op.code ?? null,
          },
        })
        break
      }
      case 'opaque':
        items.push({
          kind: 'effect',
          line: op.line,
          unknown: { reason: `opaque-${op.code || 'statement'}` },
        })
        break
      default:
        items.push({
          kind: 'effect',
          line: op.line,
          unknown: { reason: `unmodelled-op-${op.op}` },
        })
        break
    }
  }
  return items
}

// Build one `{ scene, cfg }` entry from a reduced IR scene body.
export function adaptIrScene(sceneKey, irScene) {
  const key = normalizeIrScene(sceneKey)
  const body = statementItems(irScene?.body, key)
  const menuItems = []
  const collect = (items) => {
    for (const item of items) {
      if (item.kind === 'menu') menuItems.push(item)
      if (item.arms) for (const arm of item.arms) collect(arm.body)
      if (item.elseBody) collect(item.elseBody)
    }
  }
  collect(body)
  const scene = {
    name: irScene?.file || `seen${key}.ss`,
    sceneKey: key,
    root: { kind: 'block', body },
    menus: menuItems,
    ir: irScene,
  }
  return { scene, cfg: buildCfg(scene), key, ir: irScene }
}

export function buildIrScenes(ir) {
  const scenes = new Map()
  for (const [key, irScene] of Object.entries(ir.scenes || {})) {
    if (!irScene || irScene.opaque) {
      scenes.set(normalizeIrScene(key), {
        scene: { name: irScene?.file || key, sceneKey: normalizeIrScene(key), root: { body: [] }, menus: [] },
        cfg: null,
        opaque: true,
        ir: irScene,
      })
      continue
    }
    const adapted = adaptIrScene(key, irScene)
    scenes.set(adapted.key, adapted)
  }
  return scenes
}

// Finite initial value domains derived from the whole IR. Siglus registers
// start at 0; if every write is a literal (or a menu selection), the possible
// values are bounded by those literals. Any arithmetic/opaque/string write makes
// the register unbounded and it is left out of the map (callers then explore all
// integer values). This lets guarded searches prune "impossible other value"
// fall-throughs without inventing game data.
export function buildInitialDomains(ir) {
  const writes = new Map()
  const record = (key, kind, value = null) => {
    if (!writes.has(key)) writes.set(key, { literals: new Set(), unbounded: false })
    const entry = writes.get(key)
    if (kind === 'literal') entry.literals.add(value)
    else entry.unbounded = true
  }
  const walk = (body, sceneLocal) => {
    for (const op of body || []) {
      if (op.op === 'assign' && op.reg) {
        const key = registerName(op.reg)
        if (op.expr?.op === 'lit' && typeof op.expr.value === 'number') record(key, 'literal', op.expr.value)
        else record(key, 'other')
      } else if (op.op === 'menu' && op.var) {
        const key = registerName(op.var)
        for (const choice of op.choices || []) record(key, 'literal', choice.index)
      } else if (op.op === 'if') {
        for (const arm of op.arms || []) walk(arm.body, sceneLocal)
        if (op.elseBody) walk(op.elseBody, sceneLocal)
      } else if (op.op === 'switch') {
        for (const arm of op.cases || []) walk(arm.body, sceneLocal)
      } else if (op.op === 'while') {
        walk(op.body, sceneLocal)
      }
    }
  }
  for (const [key, scene] of Object.entries(ir.scenes || {})) {
    if (!scene || scene.opaque) continue
    walk(scene.body, key)
  }
  const domains = new Map()
  for (const [key, entry] of writes) {
    if (entry.unbounded) continue
    const values = new Set(entry.literals)
    // F/G/Z/A/L registers default to zero; S/K string registers do not.
    if (/^[FGZAL]\[/.test(key)) values.add(0)
    if (!values.size) continue
    const sorted = [...values].sort((a, b) => a - b)
    if (sorted.length > 64 || sorted[sorted.length - 1] - sorted[0] > 512) continue
    domains.set(key, new Set(sorted))
  }
  return domains
}

// Expose the reduced statement list for IR-native analyses (def-use, symbolic
// traversal) without forcing every caller to know the adapter internals.
export function irBodyOf(adapted) {
  return adapted?.scene?.root?.body || []
}
