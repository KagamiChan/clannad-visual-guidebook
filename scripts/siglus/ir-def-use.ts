// Reaching definitions and local bypass analysis for the reduced IR.
//
// Rule 4 needs to answer two structural questions:
//   1. which IR writes/definitions can reach a given guard (`ReachingDefs`), and
//   2. can control flow skip an upstream menu and still reach its continuation
//      (the `includesSkipped` local bypass check)?
//
// Both answers are computed on the scene CFG reconstructed from the committed
// IR. Cross-scene register flow is approximated by the register slots being
// global, which matches Siglus F[]/G[] semantics; call-site return flow is
// reported as an evidence gap rather than guessed.

import { registerName } from './ir-model.ts'
import type {
  AdaptedAssignment,
  AdaptedScene,
  Cfg,
  CfgArm,
  CfgNode,
  DefUseAnalysis,
  Definition,
  DerivedWritesResult,
  ExprAst,
  GuideModel,
  Register,
  RegisterExpr,
} from './types.ts'

function keyOf(register: Register): string {
  return registerName(register)
}

function readsOf(ast: ExprAst | null | undefined, out = new Set<string>()): Set<string> {
  if (!ast || typeof ast !== 'object') return out
  if (ast.op === 'reg') out.add(keyOf(ast))
  for (const value of Object.values(ast)) {
    if (value && typeof value === 'object') readsOf(value, out)
  }
  return out
}

function assignmentValue(assignment: AdaptedAssignment | null | undefined): {
  op: 'set' | 'add' | 'sub' | 'string' | 'expr' | 'unknown'
  value: number | null
} {
  if (!assignment?.ast) return { op: 'unknown', value: null }
  const { expr } = assignment.ast
  if (expr?.op === 'lit' && typeof expr.value === 'number') return { op: 'set', value: expr.value }
  if (expr?.op === '+' || expr?.op === '-') {
    if (expr.left?.op === 'reg' && expr.right?.op === 'lit') {
      return { op: expr.op === '+' ? 'add' : 'sub', value: expr.right.value }
    }
  }
  if (expr?.op === 'mes') return { op: 'string', value: null }
  return { op: 'expr', value: null }
}

function buildPredecessors(cfg: Cfg): Map<number, number[]> {
  const preds = new Map<number, number[]>()
  for (const node of cfg.nodes) {
    for (const next of node.succ || []) {
      if (next == null || next === -1) continue
      if (!preds.has(next)) preds.set(next, [])
      const list = preds.get(next) ?? []
      if (!list.includes(node.id)) list.push(node.id)
    }
  }
  return preds
}

// Definitions are effect assignments and menu selections. A menu writes its
// selection register to any of its choice indexes; keeping all possible values
// is the correct may-definition for a later historical re-check.
function definitionOf(node: CfgNode): Definition | null {
  if (node.kind === 'effect' && node.assignment?.ast?.reg) {
    return {
      id: `d${node.id}`,
      nodeId: node.id,
      line: node.line,
      kind: 'assign',
      register: keyOf(node.assignment.ast.reg),
      ...assignmentValue(node.assignment),
    }
  }
  if (node.kind === 'menu' && node.menu?.register) {
    return {
      id: `m${node.id}`,
      nodeId: node.id,
      line: node.line,
      kind: 'menu',
      register: keyOf(node.menu.register),
      op: 'choice',
      value: null,
      choices: (node.menu.entries || []).map((entry) => ({
        index: entry.index,
        serial: entry.serial,
        line: entry.line,
      })),
    }
  }
  return null
}

export function buildDefUse(adapted: AdaptedScene | null | undefined): DefUseAnalysis | null {
  const cfg = adapted?.cfg
  if (!cfg) return null
  const preds = buildPredecessors(cfg)
  const defs = new Map<string, Definition>()
  const gen = new Map<number, Definition[]>()
  for (const node of cfg.nodes) {
    const def = definitionOf(node)
    if (!def) continue
    defs.set(def.id, def)
    if (!gen.has(node.id)) gen.set(node.id, [])
    gen.get(node.id)?.push(def)
  }
  const inSets = new Map<number, Set<string>>()
  const outSets = new Map<number, Set<string>>()
  for (const node of cfg.nodes) {
    inSets.set(node.id, new Set())
    outSets.set(node.id, new Set())
  }
  let changed = true
  let iterations = 0
  const limit = cfg.nodes.length * 8 + 100
  while (changed && iterations++ < limit) {
    changed = false
    for (const node of cfg.nodes) {
      const incoming = new Set<string>()
      for (const pred of preds.get(node.id) || []) {
        for (const defId of outSets.get(pred) || []) incoming.add(defId)
      }
      // Rebuild by definition object id so callers can inspect values.
      const inList = [...incoming]
        .map((id) => defs.get(id))
        .filter((def): def is Definition => Boolean(def))
      const killed = new Set(
        inList
          .filter((def) => gen.get(node.id)?.some((g) => g.register === def.register))
          .map((d) => d.id),
      )
      const out = new Set([...incoming].filter((id) => !killed.has(id)))
      for (const def of gen.get(node.id) || []) out.add(def.id)
      const before = inSets.get(node.id) ?? new Set<string>()
      const after = new Set(inList.map((d) => d.id))
      if (after.size !== before.size || [...after].some((id) => !before.has(id))) {
        inSets.set(node.id, after)
        changed = true
      }
      const prevOut = outSets.get(node.id) ?? new Set<string>()
      if (out.size !== prevOut.size || [...out].some((id) => !prevOut.has(id))) {
        outSets.set(node.id, out)
        changed = true
      }
    }
  }
  return {
    sceneKey: adapted.key,
    cfg,
    preds,
    defs,
    gen,
    inSets,
    outSets,
    reachingAt(nodeId: number) {
      return [...(inSets.get(nodeId) || [])]
        .map((id) => defs.get(id))
        .filter((def): def is Definition => Boolean(def))
    },
    reachingByRegister(nodeId: number) {
      const map = new Map<string, Definition[]>()
      for (const def of this.reachingAt(nodeId)) {
        if (!map.has(def.register)) map.set(def.register, [])
        map.get(def.register)?.push(def)
      }
      return map
    },
    guardSites(register: string, value: number | null = null) {
      const sites: Array<{ node: CfgNode; arm: CfgArm }> = []
      for (const node of cfg.nodes) {
        if (node.kind !== 'if') continue
        for (const arm of node.arms || []) {
          if (!arm.condAst) continue
          const reads = readsOf(arm.condAst)
          if (!reads.has(register)) continue
          if (value != null) {
            const matchesValue = JSON.stringify(arm.condAst).includes(`"value":${value}`)
            if (!matchesValue) continue
          }
          sites.push({ node, arm })
        }
      }
      return sites
    },
  }
}

// Registers written on paths that leave a menu through `choiceIndex` before the
// next player-visible menu. Used to show that a historical choice is actually
// consumed later (choiceRef/conditionRef partial proof).
export function derivedWrites(
  model: GuideModel,
  sceneKey: string,
  choiceIndex: number,
  options: { menuNode?: CfgNode | null; entryId?: number | null; maxSteps?: number } = {},
): DerivedWritesResult {
  const cfg = model.scenes.get(sceneKey)?.cfg
  const menuNode = options.menuNode
  if (!cfg || !menuNode)
    return { registers: [], values: {}, complete: false, reason: 'menu-or-scene-missing' }
  const entry = options.entryId
  if (entry == null) return { registers: [], values: {}, complete: false, reason: 'dispatch-unresolved' }
  const writes = new Map<string, number | null>()
  const defs = new Map<string, Array<{ line: number; value: number | null }>>()
  const ambiguous = new Set<string>()
  const stack: Array<number | null> = [entry]
  const visited = new Set<number>()
  let steps = 0
  while (stack.length && steps++ < (options.maxSteps ?? 50000)) {
    const id = stack.pop()
    if (id == null || id === -1 || visited.has(id)) continue
    visited.add(id)
    const node = cfg.nodes[id]
    if (!node) continue
    if (node.kind === 'menu') continue
    if (node.kind === 'effect' && node.assignment?.ast?.reg) {
      const key = keyOf(node.assignment.ast.reg)
      const info = assignmentValue(node.assignment)
      if (info.op === 'set') {
        if (!defs.has(key)) defs.set(key, [])
        defs.get(key)?.push({ line: node.line, value: info.value })
        if (writes.has(key) && writes.get(key) !== info.value) ambiguous.add(key)
        else writes.set(key, info.value)
      } else {
        ambiguous.add(key)
        if (!writes.has(key)) writes.set(key, null)
      }
    }
    if (node.kind === 'return' || node.kind === 'title-menu') continue
    for (const next of node.succ || []) stack.push(next)
  }
  const values: Record<string, number | null> = {}
  for (const [key, value] of writes) {
    if (ambiguous.has(key) || value == null) values[key] = null
    else values[key] = value
  }
  return {
    registers: [...writes.keys()].sort(),
    values,
    defs: Object.fromEntries(defs),
    complete: steps <= (options.maxSteps ?? 50000),
    reason: null,
  }
}

function sameRegister(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Register
  const right = b as Register
  return left.scope === right.scope && left.slot === right.slot
}

// Literal value compared against `register` by a simple guard (possibly inside
// &&), or null when the guard does not pin an exact value.
export function guardCompareValue(ast: ExprAst | null | undefined, register: Register): number | null {
  if (!ast || typeof ast !== 'object') return null
  if (ast.op === '&&') {
    return guardCompareValue(ast.left, register) ?? guardCompareValue(ast.right, register)
  }
  if (ast.op !== '==') return null
  if (sameRegister(ast.left, register) && ast.right?.op === 'lit' && typeof ast.right.value === 'number') {
    return ast.right.value
  }
  if (sameRegister(ast.right, register) && ast.left?.op === 'lit' && typeof ast.left.value === 'number') {
    return ast.left.value
  }
  return null
}

// Which menu choice arm contains `nodeId`? Used to prove that a skip/bypass
// path reaches the same advertised card outcome rather than the opposite arm.
export function armRegionIndices(
  adapted: AdaptedScene | null | undefined,
  menuLine: number,
  nodeId: number | null,
  options: { maxSteps?: number } = {},
): { indices: number[]; known: boolean; reason: string | null } {
  const cfg = adapted?.cfg
  if (!cfg) return { indices: [], known: false, reason: 'scene-not-parsed' }
  const menuNode = cfg.nodes.find((node) => node.kind === 'menu' && node.line === menuLine)
  if (!menuNode) return { indices: [], known: false, reason: 'menu-site-not-found' }
  if (!menuNode.dispatch?.kind || !menuNode.dispatch.arms?.length) {
    return { indices: [], known: false, reason: 'dispatch-not-structural' }
  }
  const stop = menuNode.dispatch.after ?? null
  const indices = new Set<number>()
  for (const arm of menuNode.dispatch.arms) {
    if (arm.entry == null) continue
    const stack: Array<number | null> = [arm.entry]
    const visited = new Set<number>()
    let steps = 0
    while (stack.length && steps++ < (options.maxSteps ?? 20000)) {
      const id = stack.pop()
      if (id == null || id === -1 || id === stop || visited.has(id)) continue
      if (id === nodeId) {
        indices.add(arm.value)
        break
      }
      visited.add(id)
      const node = cfg.nodes[id]
      if (!node) continue
      for (const next of node.succ || []) stack.push(next)
    }
  }
  return { indices: [...indices].sort((a, b) => a - b), known: true, reason: null }
}

// A menu can be skipped locally when some node in the post-menu region is
// reachable from the scene entry without traversing the menu node. "Post-menu
// region" means anything reachable from the menu's continuation, so an else arm
// that jumps past the menu to a later label still counts.
export function findLocalBypass(
  adapted: AdaptedScene | null | undefined,
  menuLine: number,
  options: { maxSteps?: number } = {},
): {
  bypass: boolean
  complete: boolean
  after?: number | null
  entry?: number | null
  entries?: Array<number | null>
  reason: string | null
} {
  const cfg = adapted?.cfg
  if (!cfg) return { bypass: false, complete: false, reason: 'scene-not-parsed' }
  const menuNode = cfg.nodes.find((node) => node.kind === 'menu' && node.line === menuLine)
  if (!menuNode) return { bypass: false, complete: false, reason: 'menu-site-not-found' }
  const after = menuNode.succ?.[0] ?? null
  if (after == null) return { bypass: false, complete: true, reason: 'no-continuation' }
  const maxSteps = options.maxSteps ?? 50000
  // Region reachable after the menu was executed.
  const downstream = new Set<number>()
  const downStack: Array<number | null> = [after]
  let downSteps = 0
  while (downStack.length) {
    const id = downStack.pop()
    if (id == null || id === -1 || downstream.has(id)) continue
    if (++downSteps > maxSteps) {
      return { bypass: false, complete: false, after, reason: 'bypass-budget-exceeded' }
    }
    downstream.add(id)
    const node = cfg.nodes[id]
    if (!node) continue
    for (const next of node.succ || []) downStack.push(next)
  }
  const start = cfg.labels.get('IN') ?? cfg.entryId
  const stack: Array<number | null> = [start]
  const visited = new Set<number>([menuNode.id])
  const entries: Array<number | null> = []
  let steps = 0
  while (stack.length) {
    const id = stack.pop()
    if (id == null || id === -1 || visited.has(id)) continue
    if (downstream.has(id)) {
      if (!entries.includes(id)) entries.push(id)
      continue
    }
    visited.add(id)
    if (++steps > maxSteps) {
      return { bypass: entries.length > 0, complete: false, after, entry: entries[0] ?? null, entries, reason: 'bypass-budget-exceeded' }
    }
    const node = cfg.nodes[id]
    if (!node) continue
    for (const next of node.succ || []) {
      if (next === menuNode.id) continue
      stack.push(next)
    }
  }
  return {
    bypass: entries.length > 0,
    complete: true,
    after,
    entry: entries[0] ?? null,
    entries,
    reason: null,
  }
}

export function guardReads(ast: ExprAst | null | undefined): string[] {
  return [...readsOf(ast)].sort()
}

function collectRegisterObjects(ast: ExprAst | null | undefined, out: RegisterExpr[]): RegisterExpr[] {
  if (!ast || typeof ast !== 'object') return out
  if (ast.op === 'reg') out.push(ast)
  for (const value of Object.values(ast)) {
    if (value && typeof value === 'object') collectRegisterObjects(value, out)
  }
  return out
}

export function guardRegisters(ast: ExprAst | null | undefined): RegisterExpr[] {
  return collectRegisterObjects(ast, [])
}
