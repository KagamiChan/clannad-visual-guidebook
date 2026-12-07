// Semantics-preserving reduction passes for the Formal Game Logic IR.
//
// Three passes run to a fixed point:
//   1. Empty-branch collapse: an IF/SWITCH whose every arm is empty carries no
//      state effect and is removed. Narrative/cue, event, opaque and background
//      nodes count as effects, so a presentation-only arm keeps its guard alive.
//      Non-empty IFs keep empty arms because removing one would change which
//      later arm is reachable.
//   2. Transitive dead-write elimination: F/Z/A/L/S/K writes are dropped unless
//      a surviving guard, switch label, assignment RHS, opaque read, or
//      persistent G write reads them. G writes are roots (cross-playthrough
//      state). Liveness is computed over *all* scene bodies at once: a flag
//      written in seen6424 is live because seen6426 reads it.
//   3. Trivial contraction: labels no GOTO/GOSUB targets are removed. `#Znn`
//      entry labels are preserved because cross-scene FARCALL targets them.
//
// After the fixed point, adjacent `nar` nodes are coalesced inside every block.
// Presentation erasure leaves them adjacent, and dead-write elimination can
// make two narrative spans neighbours that were not adjacent before.
//
// No pass reads or writes game text.

import type { ExprAst, LogicBody, Register } from './types.ts'

const REGISTER_SCOPES = ['F', 'G', 'Z', 'A', 'L', 'S', 'K'] as const

function registerKey(register: Register): string {
  return `${register.scope}[${register.slot}]`
}

// Opaque effects store compact tokens (`F1`), while liveness keys use the
// bracketed internal form (`F[1]`). Normalise before comparing.
function tokenKey(token: unknown): string {
  const match = String(token).match(/^([A-Z])(\d+)$/)
  return match ? `${match[1]}[${Number(match[2])}]` : String(token)
}

function readsOfExpression(ast: ExprAst | null | undefined, out: Set<string>): void {
  if (!ast || typeof ast !== 'object') return
  if (ast.op === 'reg') {
    out.add(registerKey(ast))
    return
  }
  const record = ast as unknown as Record<string, unknown>
  for (const key of ['left', 'right', 'value', 'source', 'needle']) {
    const child = record[key]
    if (child && typeof child === 'object') readsOfExpression(child as ExprAst, out)
  }
}

function collectReads(body: LogicBody, live: Set<string>, out: Set<string>): void {
  for (const node of body) {
    if (node.op === 'if') {
      for (const arm of node.arms) {
        readsOfExpression(arm.cond, out)
        collectReads(arm.body, live, out)
      }
      if (node.elseBody) collectReads(node.elseBody, live, out)
    } else if (node.op === 'switch') {
      readsOfExpression(node.expr, out)
      for (const item of node.cases) {
        for (const value of item.values) readsOfExpression(value, out)
        collectReads(item.body, live, out)
      }
    } else if (node.op === 'while') {
      readsOfExpression(node.cond, out)
      collectReads(node.body, live, out)
    } else if (node.op === 'assign') {
      const key = registerKey(node.reg)
      // `+=` and `-=` read their target before writing it.
      if (node.assignOp !== '=') out.add(key)
      if (node.reg.scope === 'G' || live.has(key)) readsOfExpression(node.expr, out)
    } else if (node.op === 'opaque') {
      for (const register of node.reads || []) out.add(tokenKey(register))
    }
  }
}

function pruneEmptyBody(body: LogicBody): { body: LogicBody; changed: boolean } {
  const out: LogicBody = []
  let changed = false
  for (const node of body) {
    if (node.op === 'if') {
      const next = { ...node, arms: node.arms.map((arm) => ({ ...arm, body: pruneEmptyBody(arm.body).body })) }
      if (node.elseBody) next.elseBody = pruneEmptyBody(node.elseBody).body
      if (next.elseBody && next.elseBody.length === 0) next.elseBody = null
      const hasEffect = next.arms.some((arm) => arm.body.length > 0) || (next.elseBody?.length || 0) > 0
      if (!hasEffect) {
        changed = true
        continue
      }
      if (next.arms.some((arm, index) => arm.body.length !== node.arms[index].body.length)) changed = true
      if ((next.elseBody?.length || 0) !== (node.elseBody?.length || 0)) changed = true
      out.push(next)
      continue
    }
    if (node.op === 'switch') {
      const cases = node.cases
        .map((item) => ({ ...item, body: pruneEmptyBody(item.body).body }))
        .filter((item) => item.body.length > 0)
      if (!cases.length) {
        changed = true
        continue
      }
      if (cases.length !== node.cases.length) changed = true
      out.push({ ...node, cases })
      continue
    }
    if (node.op === 'while') {
      // A loop is control flow even when its body is presentation-only after
      // erasure; keep the bounded boundary instead of silently dropping it.
      const pruned = pruneEmptyBody(node.body)
      if (pruned.changed) changed = true
      out.push({ ...node, body: pruned.body })
      continue
    }
    out.push(node)
  }
  return { body: out, changed }
}

function pruneDeadBody(body: LogicBody, live: Set<string>): { body: LogicBody; changed: boolean } {
  let changed = false
  const out: LogicBody = []
  for (const node of body) {
    if (node.op === 'assign') {
      if (node.reg.scope !== 'G' && !live.has(registerKey(node.reg))) {
        changed = true
        continue
      }
      out.push(node)
      continue
    }
    if (node.op === 'if') {
      const arms = node.arms.map((arm) => {
        const pruned = pruneDeadBody(arm.body, live)
        if (pruned.changed) changed = true
        return { ...arm, body: pruned.body }
      })
      const elseBody = node.elseBody
        ? (() => {
            const pruned = pruneDeadBody(node.elseBody, live)
            if (pruned.changed) changed = true
            return pruned.body
          })()
        : null
      out.push({ ...node, arms, elseBody })
      continue
    }
    if (node.op === 'switch') {
      const cases = node.cases.map((item) => {
        const pruned = pruneDeadBody(item.body, live)
        if (pruned.changed) changed = true
        return { ...item, body: pruned.body }
      })
      out.push({ ...node, cases })
      continue
    }
    if (node.op === 'while') {
      const pruned = pruneDeadBody(node.body, live)
      if (pruned.changed) changed = true
      out.push({ ...node, body: pruned.body })
      continue
    }
    out.push(node)
  }
  return { body: out, changed }
}

// Cross-scene liveness: a write is live if any scene reads the slot. Assignment
// RHS reads only count once the write itself is live or persistent (G).
export function computeGlobalLive(bodies: Iterable<LogicBody>): Set<string> {
  const live = new Set<string>()
  for (let pass = 0; pass < 64; pass++) {
    const reads = new Set<string>()
    for (const body of bodies) collectReads(body, live, reads)
    let grew = false
    for (const key of reads) {
      if (!live.has(key)) {
        live.add(key)
        grew = true
      }
    }
    if (!grew) break
  }
  return live
}

function labelTargets(body: LogicBody, targets: Set<string>): void {
  for (const node of body) {
    if (node.op === 'goto' || node.op === 'gosub') targets.add(node.label)
    else if (node.op === 'if') {
      for (const arm of node.arms) labelTargets(arm.body, targets)
      if (node.elseBody) labelTargets(node.elseBody, targets)
    } else if (node.op === 'switch') {
      for (const item of node.cases) labelTargets(item.body, targets)
    } else if (node.op === 'while') {
      labelTargets(node.body, targets)
    }
  }
}

function pruneUnusedLabelsBody(body: LogicBody, targets: Set<string>): { body: LogicBody; changed: boolean } {
  const out: LogicBody = []
  let changed = false
  for (const node of body) {
    if (node.op === 'label' && !targets.has(node.name) && !/^Z\d+$/.test(node.name)) {
      changed = true
      continue
    }
    if (node.op === 'if') {
      const arms = node.arms.map((arm) => {
        const pruned = pruneUnusedLabelsBody(arm.body, targets)
        if (pruned.changed) changed = true
        return { ...arm, body: pruned.body }
      })
      const elseBody = node.elseBody
        ? (() => {
            const pruned = pruneUnusedLabelsBody(node.elseBody, targets)
            if (pruned.changed) changed = true
            return pruned.body
          })()
        : null
      out.push({ ...node, arms, elseBody })
      continue
    }
    if (node.op === 'switch') {
      const cases = node.cases.map((item) => {
        const pruned = pruneUnusedLabelsBody(item.body, targets)
        if (pruned.changed) changed = true
        return { ...item, body: pruned.body }
      })
      out.push({ ...node, cases })
      continue
    }
    if (node.op === 'while') {
      const pruned = pruneUnusedLabelsBody(node.body, targets)
      if (pruned.changed) changed = true
      out.push({ ...node, body: pruned.body })
      continue
    }
    out.push(node)
  }
  return { body: out, changed }
}

// Merge adjacent `nar` nodes in every block. `serials` is kept whole here so
// the exporter can compute the required digest and count.
export function coalesceNarrativeBody(body: LogicBody): LogicBody {
  const out: LogicBody = []
  for (const node of body) {
    let next = node
    if (node.op === 'if') {
      next = {
        ...node,
        arms: node.arms.map((arm) => ({ ...arm, body: coalesceNarrativeBody(arm.body) })),
        elseBody: node.elseBody ? coalesceNarrativeBody(node.elseBody) : null,
      }
    } else if (node.op === 'switch') {
      next = {
        ...node,
        cases: node.cases.map((item) => ({ ...item, body: coalesceNarrativeBody(item.body) })),
      }
    } else if (node.op === 'while') {
      next = { ...node, body: coalesceNarrativeBody(node.body) }
    }
    const previous = out[out.length - 1]
    if (next.op === 'nar' && previous?.op === 'nar') {
      previous.endLine = Math.max(previous.endLine, next.endLine)
      previous.serials.push(...next.serials)
      continue
    }
    out.push(next)
  }
  return out
}

export function coalesceScenes(scenes: Record<string, LogicBody>): Record<string, LogicBody> {
  return Object.fromEntries(
    Object.entries(scenes).map(([key, body]) => [key, coalesceNarrativeBody(body)]),
  )
}

// Reduce every scene together so dead-write elimination sees cross-scene reads.
export function reduceScenes(bodiesByScene: Record<string, LogicBody>): Record<string, LogicBody> {
  const current: Record<string, LogicBody> = Object.fromEntries(
    Object.entries(bodiesByScene).map(([key, body]) => [key, body]),
  )
  for (let pass = 0; pass < 32; pass++) {
    let changed = false
    for (const key of Object.keys(current)) {
      const empty = pruneEmptyBody(current[key])
      current[key] = empty.body
      changed = changed || empty.changed
    }
    const live = computeGlobalLive(Object.values(current))
    for (const key of Object.keys(current)) {
      const dead = pruneDeadBody(current[key], live)
      current[key] = dead.body
      changed = changed || dead.changed
    }
    if (!changed) break
  }

  for (const key of Object.keys(current)) {
    const targets = new Set<string>()
    labelTargets(current[key] ?? [], targets)
    current[key] = pruneUnusedLabelsBody(current[key], targets).body
  }
  return coalesceScenes(current)
}

export function reduceBody(body: LogicBody): LogicBody {
  return reduceScenes({ scene: body }).scene ?? []
}

export function collectRegisters(body: LogicBody, live = new Set<string>()): Set<string> {
  for (const node of body) {
    if (node.op === 'assign') live.add(registerKey(node.reg))
    else if (node.op === 'menu' && node.var) live.add(registerKey(node.var))
    else if (node.op === 'if') {
      for (const arm of node.arms) {
        readsOfExpression(arm.cond, live)
        collectRegisters(arm.body, live)
      }
      if (node.elseBody) collectRegisters(node.elseBody, live)
    } else if (node.op === 'switch') {
      readsOfExpression(node.expr, live)
      for (const item of node.cases) {
        for (const value of item.values) readsOfExpression(value, live)
        collectRegisters(item.body, live)
      }
    } else if (node.op === 'while') {
      readsOfExpression(node.cond, live)
      collectRegisters(node.body, live)
    } else if (node.op === 'opaque') {
      for (const register of node.reads || []) live.add(register)
      for (const register of node.writes || []) live.add(register)
    }
  }
  return live
}

export function countOperations(body: LogicBody, counts: Record<string, number> = {}): Record<string, number> {
  for (const node of body) {
    counts[node.op] = (counts[node.op] || 0) + 1
    if (node.op === 'if') {
      counts.arms = (counts.arms || 0) + node.arms.length
      for (const arm of node.arms) countOperations(arm.body, counts)
      if (node.elseBody) {
        counts.else = (counts.else || 0) + 1
        countOperations(node.elseBody, counts)
      }
    } else if (node.op === 'switch') {
      counts.cases = (counts.cases || 0) + node.cases.length
      for (const item of node.cases) countOperations(item.body, counts)
    } else if (node.op === 'while') {
      countOperations(node.body, counts)
    }
  }
  return counts
}

export function walkExpressions(body: LogicBody, visit: (ast: ExprAst) => void): void {
  for (const node of body) {
    if (node.op === 'assign') visit(node.expr)
    else if (node.op === 'if') {
      for (const arm of node.arms) {
        visit(arm.cond)
        walkExpressions(arm.body, visit)
      }
      if (node.elseBody) walkExpressions(node.elseBody, visit)
    } else if (node.op === 'switch') {
      visit(node.expr)
      for (const item of node.cases) {
        for (const value of item.values) visit(value)
        walkExpressions(item.body, visit)
      }
    } else if (node.op === 'while') {
      visit(node.cond)
      walkExpressions(node.body, visit)
    }
  }
}

export function collectOpaqueCodes(body: LogicBody): Record<string, number> {
  const codes: Record<string, number> = {}
  walkExpressions(body, (ast) => {
    const stack: unknown[] = [ast]
    while (stack.length) {
      const value = stack.pop()
      if (!value || typeof value !== 'object') continue
      const node = value as { op?: string; code?: string; [key: string]: unknown }
      if (node.op === 'opaque') {
        const code = node.code ?? 'opaque'
        codes[code] = (codes[code] || 0) + 1
        continue
      }
      for (const key of ['left', 'right', 'value', 'source', 'needle']) {
        const child = node[key]
        if (child && typeof child === 'object') stack.push(child)
      }
    }
  })
  return codes
}

export function registersByScope(keys: Iterable<string>): Record<string, number[]> {
  const result: Record<string, number[]> = Object.fromEntries(REGISTER_SCOPES.map((scope) => [scope, []]))
  for (const key of keys) {
    const match = String(key).match(/^([A-Z])(?:\[(\d+)\]|(\d+))$/)
    const scope = match?.[1]
    if (!scope || !result[scope]) continue
    result[scope].push(Number(match[2] ?? match[3]))
  }
  for (const scope of REGISTER_SCOPES) {
    result[scope] = [...new Set(result[scope])].sort((a, b) => a - b)
  }
  return result
}
