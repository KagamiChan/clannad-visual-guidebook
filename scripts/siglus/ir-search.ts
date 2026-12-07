// Path-sensitive (guarded) exploration of the reduced game-logic IR.
//
// The existing `verify.ts` traversal is deliberately path-insensitive: it
// unions every branch and reports conditional dependence as an evidence gap.
// That is sound but cannot prove that a guide edge is actually possible (or
// impossible) when guards disagree with the branch taken. This module performs
// a bounded symbolic walk over the same CFG.
//
// State model (integers, matching Siglus F/G/Z/A/L registers):
//   * exact values when the IR assigns a literal or a menu choice seeds one;
//   * inclusive min/max bounds and excluded values from ordered guards;
//   * ELSEIF arms are evaluated in order: a later arm is only possible when all
//     earlier arms may be false, and its guards see those negative constraints;
//   * SWITCH dispatches to the matching case, or to the statement after the
//     switch when no case matches;
//   * FARCALL/GOSUB entry and RET use a return-continuation stack;
//   * values read from opaque/external/string-search expressions are tainted.
//     A witness that depends on such a value is `supported: false` and callers
//     must treat it as EVIDENCE_GAP, never as a concrete proof.
//
// No game text is read or produced.

import { END_ENTRY } from './build-cfg.ts'
import { registerName } from './ir-model.ts'
import type {
  AdaptedItem,
  CallerSite,
  CfgNode,
  DefinitionValue,
  EdgeProof,
  ExprAst,
  ExploreOptions,
  ExploreResult,
  GuardEvidenceResult,
  GuardTarget,
  GuideModel,
  PathNode,
  Provenance,
  Register,
  RegisterExpr,
  SearchEnv,
  SuccessorSite,
  ValueBound,
} from './types.ts'

export function registerKey(register: Register | string | null | undefined): string {
  return registerName(register) ?? ''
}

function readRegisters(ast: ExprAst | null | undefined, out: RegisterExpr[] = []): RegisterExpr[] {
  if (!ast || typeof ast !== 'object') return out
  if (ast.op === 'reg') out.push(ast)
  for (const value of Object.values(ast)) {
    if (value && typeof value === 'object') readRegisters(value as ExprAst, out)
  }
  return out
}

export function createEnv(
  seed: Map<string, number> | Record<string, number> | null | undefined,
  domains: Map<string, Set<number>> | null = null,
): SearchEnv {
  const values = new Map<string, number>()
  const established = new Set<string>()
  if (seed instanceof Map) {
    for (const [key, value] of seed) {
      values.set(key, value)
      established.add(key)
    }
  } else if (seed && typeof seed === 'object') {
    for (const [key, value] of Object.entries(seed)) {
      values.set(key, value)
      established.add(key)
    }
  }
  const env: SearchEnv = {
    values,
    established,
    bounds: new Map<string, ValueBound>(),
    excluded: new Map<string, Set<number>>(),
    tainted: new Set<string>(),
    provenance: new Map<string, Provenance>([...values].map(([key, value]) => [key, { kind: 'seed', value }])),
    domains,
  }
  if (domains instanceof Map) {
    for (const [key, domain] of domains) {
      if (values.has(key)) continue
      const sorted = [...domain].sort((a, b) => a - b)
      if (!sorted.length) continue
      env.bounds.set(key, { min: sorted[0] ?? 0, max: sorted[sorted.length - 1] ?? 0 })
      if (sorted.length > 1) {
        const set = new Set<number>()
        for (let value = sorted[0] ?? 0; value <= (sorted[sorted.length - 1] ?? 0); value++) {
          if (!domain.has(value)) set.add(value)
        }
        if (set.size) env.excluded.set(key, set)
      }
    }
  }
  return env
}

export function cloneEnv(env: SearchEnv): SearchEnv {
  // Bounds and excluded value sets are treated as immutable (updates replace
  // their entry), so a shallow map copy is sufficient and much cheaper.
  return {
    values: new Map(env.values),
    established: new Set(env.established),
    bounds: new Map(env.bounds),
    excluded: new Map(env.excluded),
    tainted: new Set(env.tainted),
    provenance: new Map(env.provenance || []),
    domains: env.domains,
  }
}

function boundOf(env: SearchEnv, key: string): ValueBound {
  if (!env.bounds.has(key)) env.bounds.set(key, { min: -Infinity, max: Infinity })
  return env.bounds.get(key) ?? { min: -Infinity, max: Infinity }
}

function isExcluded(env: SearchEnv, key: string, value: number): boolean {
  return env.excluded.get(key)?.has(value) === true
}

function setExact(env: SearchEnv, key: string, value: number): boolean {
  if (isExcluded(env, key, value)) return false
  const bound = boundOf(env, key)
  if (value < bound.min || value > bound.max) return false
  const existing = env.values.get(key)
  if (existing != null && existing !== value) return false
  env.values.set(key, value)
  return true
}

function setBound(env: SearchEnv, key: string, kind: 'min' | 'max', value: number): boolean {
  const bound = boundOf(env, key)
  const exact = env.values.get(key)
  const next = { min: bound.min, max: bound.max }
  if (kind === 'min') {
    if (value > next.max) return false
    next.min = Math.max(next.min, value)
  } else {
    if (value < next.min) return false
    next.max = Math.min(next.max, value)
  }
  if (exact != null && (exact < next.min || exact > next.max)) return false
  if (next.min === next.max && isExcluded(env, key, next.min)) return false
  env.bounds.set(key, next)
  if (next.min === next.max) env.values.set(key, next.min)
  return true
}

function exclude(env: SearchEnv, key: string, value: number): boolean {
  if (env.values.get(key) === value) return false
  const previous = env.excluded.get(key)
  if (previous?.has(value)) {
    // Idempotent; still check the finite-domain contradiction below.
  }
  const excluded = new Set(previous || [])
  excluded.add(value)
  env.excluded.set(key, excluded)
  const bound = boundOf(env, key)
  // Only a unit interval can be excluded into a contradiction.
  if (bound.min === bound.max && bound.min === value) return false
  // Small finite domains additionally become impossible when every value in
  // the interval is excluded (the initial-domain map keeps ranges small).
  if (
    Number.isFinite(bound.min) &&
    Number.isFinite(bound.max) &&
    bound.max - bound.min <= 1024
  ) {
    let all = true
    for (let candidate = bound.min; candidate <= bound.max; candidate++) {
      if (!excluded.has(candidate)) {
        all = false
        break
      }
    }
    if (all) return false
  }
  return true
}

function clearRegister(env: SearchEnv, key: string, tainted: boolean): void {
  env.values.delete(key)
  env.bounds.delete(key)
  env.excluded.delete(key)
  if (tainted) env.tainted.add(key)
  else env.tainted.delete(key)
}

function registerValue(env: SearchEnv, key: string): number | undefined {
  if (env.values.has(key)) return env.values.get(key)
  const bound = env.bounds.get(key)
  if (bound && bound.min === bound.max && Number.isFinite(bound.min)) return bound.min
  return undefined
}

function constantValue(ast: ExprAst | null | undefined): number | undefined {
  if (!ast || typeof ast !== 'object') return undefined
  if (ast.op === 'lit' && typeof ast.value === 'number') return ast.value
  if (ast.op === 'neg') {
    const value = constantValue(ast.value)
    return value == null ? undefined : -value
  }
  return undefined
}

// Returns { value, supported }. `value === undefined` means "not decidable".
export function evaluate(
  ast: ExprAst | null | undefined,
  env: SearchEnv,
): { value: number | undefined; supported: boolean } {
  if (!ast || typeof ast !== 'object') return { value: undefined, supported: true }
  switch (ast.op) {
    case 'lit':
      return { value: typeof ast.value === 'number' ? ast.value : undefined, supported: true }
    case 'reg': {
      const key = registerName(ast) ?? ''
      return { value: registerValue(env, key), supported: !env.tainted.has(key) }
    }
    case 'neg': {
      const inner = evaluate(ast.value, env)
      return { value: inner.value == null ? undefined : -inner.value, supported: inner.supported }
    }
    case '!': {
      const inner = evaluate(ast.value, env)
      return { value: inner.value == null ? undefined : inner.value === 0 ? 1 : 0, supported: inner.supported }
    }
    case '&&':
    case '||': {
      const left = evaluate(ast.left, env)
      const right = evaluate(ast.right, env)
      const supported = left.supported && right.supported
      if (ast.op === '&&') {
        if (left.value === 0 || right.value === 0) return { value: 0, supported }
        if (left.value != null && right.value != null) return { value: 1, supported }
        return { value: undefined, supported }
      }
      if (left.value != null && left.value !== 0) return { value: 1, supported }
      if (right.value != null && right.value !== 0) return { value: 1, supported }
      if (left.value != null && right.value != null) return { value: 0, supported }
      return { value: undefined, supported }
    }
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const left = evaluate(ast.left, env)
      const right = evaluate(ast.right, env)
      const supported = left.supported && right.supported
      if (left.value == null || right.value == null) return { value: undefined, supported }
      switch (ast.op) {
        case '==':
          return { value: left.value === right.value ? 1 : 0, supported }
        case '!=':
          return { value: left.value !== right.value ? 1 : 0, supported }
        case '<':
          return { value: left.value < right.value ? 1 : 0, supported }
        case '<=':
          return { value: left.value <= right.value ? 1 : 0, supported }
        case '>':
          return { value: left.value > right.value ? 1 : 0, supported }
        default:
          return { value: left.value >= right.value ? 1 : 0, supported }
      }
    }
    case '+':
    case '-':
    case '*':
    case '/':
    case '%': {
      const left = evaluate(ast.left, env)
      const right = evaluate(ast.right, env)
      const supported = left.supported && right.supported
      if (left.value == null || right.value == null) return { value: undefined, supported }
      switch (ast.op) {
        case '+':
          return { value: left.value + right.value, supported }
        case '-':
          return { value: left.value - right.value, supported }
        case '*':
          return { value: left.value * right.value, supported }
        case '/':
          return { value: right.value === 0 ? undefined : Math.trunc(left.value / right.value), supported }
        default:
          return { value: right.value === 0 ? undefined : left.value % right.value, supported }
      }
    }
    case 'search':
    case 'external':
    case 'opaque':
    case 'mes':
    default:
      return { value: undefined, supported: false }
  }
}

// Bind a `reg == literal` equality or a comparison bound for the true outcome.
// Returns false when the constraint is impossible.
export function refineTrue(ast: ExprAst | null | undefined, env: SearchEnv): boolean {
  if (!ast || typeof ast !== 'object') return true
  if (ast.op === '&&') return refineTrue(ast.left, env) && refineTrue(ast.right, env)
  const compare = comparisonSides(ast)
  if (!compare) return true
  const { reg, value } = compare
  if (reg === null) return true
  const key = registerName(reg) ?? ''
  switch (ast.op) {
    case '==':
      return setExact(env, key, value)
    case '!=':
      return exclude(env, key, value)
    case '>=':
      return setBound(env, key, 'min', value)
    case '>':
      return setBound(env, key, 'min', value + 1)
    case '<=':
      return setBound(env, key, 'max', value)
    case '<':
      return setBound(env, key, 'max', value - 1)
    default:
      return true
  }
}

// Constrain the state to the false outcome of a guard. Used for ordered
// ELSEIF arms and the ELSE arm.
export function refineFalse(ast: ExprAst | null | undefined, env: SearchEnv): boolean {
  if (!ast || typeof ast !== 'object') return true
  if (ast.op === '||') return refineFalse(ast.left, env) && refineFalse(ast.right, env)
  // For `&&`, at least one side is false; no single-register constraint is
  // implied, so leave the state open (still a sound over-approximation).
  if (ast.op === '&&') return true
  const compare = comparisonSides(ast)
  if (!compare) return true
  const { reg, value } = compare
  if (reg === null) return true
  const key = registerName(reg) ?? ''
  switch (ast.op) {
    case '==':
      return exclude(env, key, value)
    case '!=':
      return setExact(env, key, value)
    case '>=':
      return setBound(env, key, 'max', value - 1)
    case '>':
      return setBound(env, key, 'max', value)
    case '<=':
      return setBound(env, key, 'min', value + 1)
    case '<':
      return setBound(env, key, 'min', value)
    default:
      return true
  }
}

function comparisonSides(
  ast: ExprAst | null | undefined,
): { reg: RegisterExpr; value: number } | null {
  if (!ast || !['==', '!=', '<', '<=', '>', '>='].includes(ast.op)) return null
  const node = ast as { left?: ExprAst; right?: ExprAst }
  const leftConst = constantValue(node.left)
  const rightConst = constantValue(node.right)
  if (node.left?.op === 'reg' && rightConst != null) return { reg: node.left, value: rightConst }
  if (node.right?.op === 'reg' && leftConst != null) {
    return { reg: node.right, value: leftConst }
  }
  return null
}

// A guard witness is concrete only when every register it reads is either set
// on the current path (assignment/menu seed) or can still be at its default 0.
// A nonzero value that is merely "inside the inferred domain" depends on
// incoming reachability we cannot prove from the committed IR, so the caller
// must downgrade that witness to EVIDENCE_GAP.
function supportsRegister(key: string, env: SearchEnv): boolean {
  if (env.established.has(key)) return true
  // Finite domains still bound what values are possible (used to prune
  // impossible fall-throughs), but a nonzero value that was not written on this
  // path depends on incoming save reachability, which the committed IR does not
  // prove. Only the default 0 is treated as a concrete pre-state here.
  const value = env.values.get(key)
  if (value != null) return value === 0
  const bound = env.bounds.get(key)
  if (bound && (0 < bound.min || 0 > bound.max)) return false
  if (env.excluded.get(key)?.has(0)) return false
  return true
}

export function supportsGuard(ast: ExprAst | null | undefined, env: SearchEnv): boolean {
  for (const register of readRegisters(ast)) {
    if (!supportsRegister(registerName(register) ?? '', env)) return false
  }
  return true
}

function supportsSkipped(conditions: Array<ExprAst | null | undefined>, env: SearchEnv): boolean {
  for (const condition of conditions) {
    for (const register of readRegisters(condition)) {
      if (!supportsRegister(registerName(register) ?? '', env)) return false
    }
  }
  return true
}

function applyAssignment(assignment: AdaptedItem['assignment'] | undefined, env: SearchEnv): void {
  if (!assignment?.ast) return
  const key = registerName(assignment.ast.reg) ?? ''
  const { value, supported } = evaluate(assignment.ast.expr, env)
  if (!supported) {
    clearRegister(env, key, true)
    env.established.delete(key)
    return
  }
  if (value == null) {
    clearRegister(env, key, false)
    env.established.delete(key)
    return
  }
  clearRegister(env, key, false)
  if (!setExact(env, key, value)) {
    // A literal write overrides earlier exclusions/bounds.
    env.excluded.delete(key)
    env.bounds.delete(key)
    env.values.set(key, value)
  }
  env.established.add(key)
}

function siteKey(sceneKey: string, line: number | null): string {
  return `${sceneKey}:${line}`
}

function pathOf(link: PathNode | null): PathNode[] {
  const out: PathNode[] = []
  for (let item = link; item; item = item.prev) out.push(item)
  return out.reverse()
}

function registerSnapshot(env: SearchEnv): Array<[string, number]> {
  return [...env.values.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([register, value]) => [register, value])
}

function labelEntry(
  model: GuideModel,
  sceneKey: string,
  label: string,
): { id: number | null; reason: string | null } {
  const cfg = model.scenes.get(sceneKey)?.cfg
  if (!cfg) return { id: null, reason: 'scene-not-parsed' }
  if (label === 'IN') return { id: cfg.labels.get('IN') ?? cfg.entryId, reason: null }
  const id = cfg.labels.get(label) ?? (label === 'Z00' ? cfg.entryId : null)
  if (id == null) return { id: null, reason: 'label-missing' }
  return { id, reason: null }
}

interface WalkState {
  sceneKey: string
  id: number | null
  env: SearchEnv
  frames: Array<{ sceneKey: string; id: number | null }>
  guarded: boolean
  calls: number
  unsupported: boolean
  path: PathNode | null
  externalReturns?: number
}

// Enumerate the first live menus reachable from `startId`, with one concrete
// guard-consistent witness path per site. `options.target` limits the walk to a
// single site (used for direct edge feasibility).
export function exploreSuccessors(
  model: GuideModel,
  sceneKey: string,
  startId: number | null,
  options: ExploreOptions = {},
): ExploreResult {
  const maxSteps = options.maxSteps ?? 200000
  const maxVisits = options.maxVisits ?? 64
  const target = options.target || null
  const result: ExploreResult = {
    sites: new Map<string, SuccessorSite>(),
    targetReached: false,
    targetPath: null,
    targetSupported: false,
    steps: 0,
    budgetExceeded: false,
    unsupportedBranches: false,
    gaps: [],
    terminals: [],
    traces: [],
    calls: 0,
    guarded: false,
    complete: true,
  }
  if (startId == null) {
    result.gaps.push({ sceneKey, line: null, reason: 'no-dispatch-entry' })
    result.complete = false
    return result
  }
  const visits = new Map<string, number>()
  const stack: WalkState[] = [
    {
      sceneKey,
      id: startId,
      env: createEnv(options.seed, options.domains),
      frames: [],
      guarded: false,
      calls: 0,
      unsupported: false,
      path: null,
    },
  ]
  while (stack.length) {
    const state = stack.pop()
    if (!state) continue
    if (state.id === END_ENTRY || state.id == null) continue
    if (++result.steps > maxSteps) {
      result.budgetExceeded = true
      result.complete = false
      break
    }
    const visitKey = `${state.sceneKey}:${state.id}`
    const count = (visits.get(visitKey) || 0) + 1
    visits.set(visitKey, count)
    if (count > maxVisits) {
      result.budgetExceeded = true
      result.complete = false
      continue
    }
    const adapted = model.scenes.get(state.sceneKey)
    const cfg = adapted?.cfg
    const node = cfg?.nodes?.[state.id]
    if (!node) {
      result.gaps.push({ sceneKey: state.sceneKey, line: null, reason: 'cfg-node-missing' })
      result.complete = false
      continue
    }
    const nextPath = {
      sceneKey: state.sceneKey,
      line: node.line,
      kind: node.kind,
      narrative: node.narrative || null,
      presentation: node.presentation || null,
      prev: state.path,
    }
    if (node.unknown) {
      result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: node.unknown.reason })
      result.complete = false
      // An opaque/unmodelled statement can write registers the IR does not
      // model. Any witness that depends on state after it is therefore not
      // proven, never a concrete ERROR.
      state.unsupported = true
    }

    if (node.kind === 'menu') {
      if (target && target.sceneKey === state.sceneKey && target.line === node.line) {
        result.targetReached = true
        result.targetPath = pathOf(nextPath)
        result.targetSupported = !state.unsupported
        result.guarded = result.guarded || state.guarded
        return result
      }
      const key = siteKey(state.sceneKey, node.line)
      if (!result.sites.has(key)) {
        result.sites.set(key, {
          sceneKey: state.sceneKey,
          line: node.line,
          guarded: state.guarded,
          calls: state.calls,
          supported: !state.unsupported,
          path: pathOf(nextPath),
        })
      }
      if (options.stopAtMenu !== false) continue
      // Explicitly walking through a menu: normal Siglus semantics set the
      // selection register to the chosen index and continue at the statement
      // after the menu call. Any assignments between the menu and a later IF are
      // therefore executed; this also handles delayed dispatch and choices that
      // reconverge before their guard.
      const choices = node.menu?.entries?.length ? node.menu.entries : [{ index: 0 }]
      for (const choice of choices) {
        const env = cloneEnv(state.env)
        if (node.menu?.register) {
          const key = registerName(node.menu.register)
          clearRegister(env, key, false)
          env.established.add(key)
          setExact(env, key, choice.index)
        }
        stack.push({ ...state, id: node.succ[0], env, path: nextPath })
      }
      continue
    }

    switch (node.kind) {
      case 'effect': {
        if (!node.assignment) {
          stack.push({ ...state, id: node.succ[0], path: nextPath })
          break
        }
        const env = cloneEnv(state.env)
        applyAssignment(node.assignment, env)
        stack.push({ ...state, id: node.succ[0], env, path: nextPath })
        break
      }
      case 'if': {
        let guarded = state.guarded
        const loopUnsupported = !!node.loop
        if (loopUnsupported) result.unsupportedBranches = true
        const skipEnv = cloneEnv(state.env)
        let skipPossible = true
        let skipUnsupported = false
        for (const arm of (node.arms || [])) {
          if (readRegisters(arm.condAst).length) guarded = true
          const condition = evaluate(arm.condAst, skipEnv)
          const unsupported = !condition.supported
          if (condition.value === 0) {
            if (unsupported) skipUnsupported = true
            if (!refineFalse(arm.condAst, skipEnv)) {
              skipPossible = false
              break
            }
            continue
          }
          // The arm can be taken under the current "all previous false" state.
          const takeEnv = cloneEnv(skipEnv)
          const canTake = condition.value == null ? refineTrue(arm.condAst, takeEnv) : true
          const takeSupported = supportsGuard(arm.condAst, takeEnv)
          if (canTake) {
            if (unsupported || !takeSupported) result.unsupportedBranches = true
            stack.push({
              ...state,
              id: arm.entry,
              env: takeEnv,
              guarded,
              unsupported: state.unsupported || unsupported || !takeSupported || loopUnsupported,
              path: nextPath,
            })
          }
          if (condition.value != null && condition.value !== 0) {
            // A definitely-true arm makes all later arms and ELSE unreachable.
            skipPossible = false
            break
          }
          // Unknown arm: also continue with the arm being false.
          if (unsupported) {
            skipUnsupported = true
            result.unsupportedBranches = true
          }
          if (!refineFalse(arm.condAst, skipEnv)) {
            skipPossible = false
            break
          }
        }
        if (skipPossible) {
          const skipSupported = supportsSkipped(
            (node.arms || []).map((arm) => arm.condAst),
            skipEnv,
          )
          if (!skipSupported) {
            skipUnsupported = true
            result.unsupportedBranches = true
          }
          if (node.elseEntry != null) {
            stack.push({
              ...state,
              id: node.elseEntry,
              env: skipEnv,
              guarded,
              unsupported: state.unsupported || skipUnsupported || loopUnsupported,
              path: nextPath,
            })
          } else if (node.after != null) {
            stack.push({
              ...state,
              id: node.after,
              env: skipEnv,
              guarded,
              unsupported: state.unsupported || skipUnsupported || loopUnsupported,
              path: nextPath,
            })
          }
        }
        break
      }
      case 'switch': {
        const condition = evaluate(node.exprAst, state.env)
        let guarded = state.guarded
        if (readRegisters(node.exprAst).length) guarded = true
        const unsupported = !condition.supported
        if (unsupported) result.unsupportedBranches = true
        if (condition.value != null) {
          const matched = (node.arms || []).find((arm) => arm.label != null && Number(arm.label) === condition.value)
          if (matched) {
            const caseSupported = supportsGuard(node.exprAst, state.env)
            if (!caseSupported) result.unsupportedBranches = true
            stack.push({
              ...state,
              id: matched.entry,
              guarded,
              unsupported: state.unsupported || unsupported || !caseSupported,
              path: nextPath,
            })
          } else if (node.after != null) {
            const defaultSupported = supportsGuard(node.exprAst, state.env)
            if (!defaultSupported) result.unsupportedBranches = true
            stack.push({
              ...state,
              id: node.after,
              guarded,
              unsupported: state.unsupported || unsupported || !defaultSupported,
              path: nextPath,
            })
          }
        } else {
          // Every case value is a possible match; no matching case falls
          // through to the statement after the switch.
          for (const arm of (node.arms || [])) {
            const env = cloneEnv(state.env)
            if (node.exprAst?.op === 'reg' && arm.label != null) {
              if (!setExact(env, registerName(node.exprAst), Number(arm.label))) continue
            }
            const caseSupported = supportsGuard(node.exprAst, env)
            if (!caseSupported) result.unsupportedBranches = true
            stack.push({
              ...state,
              id: arm.entry,
              env,
              guarded,
              unsupported: state.unsupported || unsupported || !caseSupported,
              path: nextPath,
            })
          }
          if (node.after != null) {
            const defaultEnv = cloneEnv(state.env)
            let defaultPossible = true
            if (node.exprAst?.op === 'reg') {
              const key = registerName(node.exprAst)
              for (const arm of (node.arms || [])) {
                if (arm.label == null) continue
                if (!exclude(defaultEnv, key, Number(arm.label))) {
                  defaultPossible = false
                  break
                }
              }
            }
            if (defaultPossible) {
              const defaultSupported = supportsSkipped([node.exprAst], defaultEnv)
              if (!defaultSupported) result.unsupportedBranches = true
              stack.push({
                ...state,
                id: node.after,
                env: defaultEnv,
                guarded,
                unsupported: state.unsupported || unsupported || !defaultSupported,
                path: nextPath,
              })
            }
          }
        }
        break
      }
      case 'label':
      case 'break':
        stack.push({ ...state, id: node.succ[0], path: nextPath })
        break
      case 'goto':
        if (node.unknown) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: node.unknown.reason })
          break
        }
        stack.push({ ...state, id: node.succ[0], path: nextPath })
        break
      case 'gosub': {
        if (node.unknown) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: node.unknown.reason })
          break
        }
        const frames = [...state.frames, { sceneKey: state.sceneKey, id: node.succ[1] ?? null }]
        stack.push({
          ...state,
          id: node.succ[0],
          frames,
          calls: state.calls + 1,
          path: nextPath,
        })
        break
      }
      case 'jump': {
        const scene = node.scene
        if (node.unknown || !scene) {
          result.complete = false
          result.gaps.push({
            sceneKey: state.sceneKey,
            line: node.line,
            reason: node.unknown?.reason || 'unresolved-jump-target',
          })
          break
        }
        const entry = labelEntry(model, scene, node.label || 'IN')
        if (entry.id == null) {
          result.complete = false
          result.gaps.push({ sceneKey: scene, line: null, reason: entry.reason ?? 'label-missing' })
          break
        }
        stack.push({
          ...state,
          sceneKey: scene,
          id: entry.id,
          frames: [],
          path: nextPath,
        })
        break
      }
      case 'farcall': {
        const scene = node.scene
        if (!scene || !model.scenes.get(scene)?.cfg) {
          result.complete = false
          result.gaps.push({ sceneKey: scene || state.sceneKey, line: node.line, reason: 'unresolved-farcall-target' })
          break
        }
        const entry = labelEntry(model, scene, node.label ?? '')
        if (entry.id == null) {
          result.complete = false
          result.gaps.push({ sceneKey: scene, line: null, reason: entry.reason ?? 'label-missing' })
          break
        }
        const frames = [...state.frames, { sceneKey: state.sceneKey, id: node.succ[0] ?? null }]
        stack.push({
          ...state,
          sceneKey: scene,
          id: entry.id,
          frames,
          calls: state.calls + 1,
          path: nextPath,
        })
        break
      }
      case 'return': {
        if (state.frames.length) {
          const frame = state.frames[state.frames.length - 1]
          stack.push({
            ...state,
            sceneKey: frame.sceneKey,
            id: frame.id,
            frames: state.frames.slice(0, -1),
            path: nextPath,
          })
          break
        }
        result.terminals.push({ sceneKey: state.sceneKey, line: node.line, kind: 'return', external: true })
        // An unframed RETURN leaves the caller continuation unknown. It is not a
        // terminal outcome by itself: ending comparison must not split on the
        // return scene, and edge feasibility must not claim the target is
        // impossible. Report the uncertainty and stop this path.
        result.complete = false
        result.gaps.push({
          sceneKey: state.sceneKey,
          line: node.line,
          reason: 'unframed-return-caller-unknown',
        })
        if (result.traces.length < 512) {
          result.traces.push({
            terminal: { sceneKey: state.sceneKey, line: node.line, kind: 'return', external: true },
            path: pathOf(nextPath),
            supported: !state.unsupported,
            registers: registerSnapshot(state.env),
          })
        } else {
          result.budgetExceeded = true
          result.complete = false
        }
        break
      }
      case 'title-menu':
        result.terminals.push({ sceneKey: state.sceneKey, line: node.line, kind: 'title-menu' })
        if (result.traces.length < 512) {
          result.traces.push({
            terminal: { sceneKey: state.sceneKey, line: node.line, kind: 'title-menu' },
            path: pathOf(nextPath),
            supported: !state.unsupported,
            registers: registerSnapshot(state.env),
          })
        } else {
          result.budgetExceeded = true
          result.complete = false
        }
        break
      default:
        for (const next of node.succ) {
          stack.push({ ...state, id: next, path: nextPath })
        }
        break
    }
    if (result.budgetExceeded) break
  }
  result.guarded = result.guarded || [...result.sites.values()].some((site) => site.guarded)
  return result
}

export function stateAwareSuccessors(
  model: GuideModel,
  sceneKey: string,
  startId: number | null,
  options: ExploreOptions = {},
): ExploreResult {
  return exploreSuccessors(model, sceneKey, startId, { ...options, stopAtMenu: true })
}

// Choice entry for the state-aware walker. Always resume at the statement after
// the menu call with the selection register bound to the chosen index. Static
// dispatch arms must not be jumped to directly: intervening assignments before
// the dispatch guard (and opaque boundaries) are part of the executed state and
// can change later guards.
export function resolveChoiceEntry(
  model: GuideModel,
  menuNode: CfgNode | null | undefined,
  _index: number,
): {
  entry: number | null
  delayed: boolean
  staticDispatch: string | null
  reason: string | null
} {
  if (!menuNode) return { entry: null, delayed: false, staticDispatch: null, reason: 'menu-node-missing' }
  const entry = menuNode.succ?.[0] ?? null
  if (entry == null) return { entry: null, delayed: false, staticDispatch: null, reason: 'no-statement-after-menu' }
  return {
    entry,
    delayed: !menuNode.dispatch?.kind,
    staticDispatch: menuNode.dispatch?.kind || null,
    reason: null,
  }
}

// Direct feasibility of a guide edge: is the target menu reachable under a
// coherent guard assignment that does not depend on unsupported values?
// `status` is one of feasible | infeasible | budget | unsupported | incomplete.
// Bounded inter-scene evidence walk: follow jumps, calls and returns (including
// returning to known call sites) while carrying concrete register values and
// their latest definition coordinates. A target guard is only a match when the
// guard's exact compared value equals a definition from the source choice path.
export function findGuardEvidence(
  model: GuideModel,
  sceneKey: string,
  startId: number | null,
  options: ExploreOptions = {},
): GuardEvidenceResult {
  const maxSteps = options.maxSteps ?? 120000
  const maxVisits = options.maxVisits ?? 16
  const maxExternalReturns = options.maxExternalReturns ?? 32
  const targets: GuardTarget[] = options.targets || []
  const expected: Map<string, DefinitionValue[]> = options.expected || new Map()
  const callers: Map<string, CallerSite[]> = options.callersByScene || new Map()
  const targetsBySite = new Map<string, GuardTarget[]>()
  for (const target of targets) {
    if (target.value == null) continue
    const key = `${target.scene}:${target.line}`
    if (!targetsBySite.has(key)) targetsBySite.set(key, [])
    targetsBySite.get(key)?.push(target)
  }
  const result: GuardEvidenceResult = {
    matched: null,
    matches: [],
    reads: [],
    guardVisits: [],
    steps: 0,
    budgetExceeded: false,
    complete: true,
    gaps: [],
    externalReturns: 0,
  }
  if (startId == null || startId === -1) {
    result.complete = false
    result.gaps.push({ sceneKey, line: null, reason: 'no-dispatch-entry' })
    return result
  }
  const originCfg = model.scenes.get(sceneKey)?.cfg
  const reaches = (entry: number | null, target: number | null): boolean => {
    if (entry == null || entry === target) return entry === target
    const seen = new Set<number>()
    const stack: Array<number | null> = [entry]
    let steps = 0
    while (stack.length && steps++ < 50000) {
      const id = stack.pop()
      if (id === -1 || id == null || seen.has(id)) continue
      if (id === target) return true
      seen.add(id)
      const node = originCfg?.nodes?.[id]
      if (!node) continue
      for (const next of node.succ || []) stack.push(next)
    }
    return false
  }
  // A return may only resume a caller whose farcall label can actually reach
  // the origin choice. This prevents arbitrary cross-route caller fan-out.
  const originCallers = (callers.get(sceneKey) || []).filter((site: CallerSite) => {
    if (!originCfg) return false
    const entry =
      originCfg.labels.get(site.label || 'Z00') ??
      ((site.label || 'Z00') === 'Z00' ? originCfg.entryId : null)
    return reaches(entry, startId)
  })
  const visits = new Map<string, number>()
  const initialEnv = createEnv(options.seed, options.domains)
  if (options.defaults instanceof Map) {
    for (const [key, value] of options.defaults) {
      if (initialEnv.values.has(key)) continue
      initialEnv.values.set(key, value)
      initialEnv.established.add(key)
      initialEnv.provenance.set(key, { kind: 'default', value })
    }
  }
  const stack: WalkState[] = [
    {
      sceneKey,
      id: startId,
      env: initialEnv,
      frames: [],
      guarded: false,
      calls: 0,
      unsupported: false,
      path: null,
      externalReturns: 0,
    },
  ]
  const pathOfLink = (link: PathNode | null): PathNode[] => {
    const out: PathNode[] = []
    for (let item = link; item; item = item.prev) out.push(item)
    return out.reverse()
  }
  const push = (state: WalkState, next: Partial<WalkState>): void => {
    stack.push({ ...state, ...next })
  }
  while (stack.length) {
    const state = stack.pop()
    if (!state) continue
    if (++result.steps > maxSteps) {
      result.budgetExceeded = true
      result.complete = false
      break
    }
    if (state.id === -1 || state.id == null) continue
    const adapted = model.scenes.get(state.sceneKey)
    const cfg = adapted?.cfg
    const node = cfg?.nodes?.[state.id]
    if (!node) {
      result.complete = false
      result.gaps.push({ sceneKey: state.sceneKey, line: null, reason: 'cfg-node-missing' })
      continue
    }
    const visitKey = `${state.sceneKey}:${state.id}`
    const count = (visits.get(visitKey) || 0) + 1
    visits.set(visitKey, count)
    if (count > maxVisits) {
      result.budgetExceeded = true
      result.complete = false
      continue
    }
    const nextPath = { sceneKey: state.sceneKey, line: node.line, kind: node.kind, prev: state.path }
    if (node.unknown) {
      result.complete = false
      result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: node.unknown.reason })
      continue
    }
    if (node.kind === 'if') {
      for (const arm of (node.arms || [])) {
        for (const target of targetsBySite.get(`${state.sceneKey}:${arm.line}`) || []) {
          const provenance = state.env.provenance.get(target.register)
          if (!provenance) continue
          const defs = expected.get(target.register) || []
          const def = defs.find((item) => item.line === provenance.line && item.value === provenance.value)
          const usable = def || (options.allowDefaults === true && provenance.kind === 'default')
          const valueMatch = target.value === provenance.value
          result.guardVisits.push({
            guard: { scene: target.scene, line: target.line, value: target.value },
            definition: provenance,
            valueMatch,
            source: def ? 'definition' : provenance.kind === 'default' ? 'default' : 'other',
          })
          if (!usable) continue
          if (valueMatch) {
            result.matched = {
              target,
              definition: provenance,
              source: def ? 'definition' : 'default',
              path: pathOfLink(nextPath),
            }
            result.matches.push(result.matched)
            if (options.collectAll !== true) return result
            continue
          }
          result.reads.push({
            guard: { scene: target.scene, line: target.line, value: target.value },
            definition: { scene: provenance.scene, line: provenance.line, value: provenance.value ?? null },
            valueMatch: false,
          })
        }
      }
      const skipEnv = cloneEnv(state.env)
      let skipPossible = true
      for (const arm of (node.arms || [])) {
        const condition = evaluate(arm.condAst, skipEnv)
        if (condition.value === 0) {
          if (!refineFalse(arm.condAst, skipEnv)) {
            skipPossible = false
            break
          }
          continue
        }
        const take = cloneEnv(skipEnv)
        const canTake = condition.value == null ? refineTrue(arm.condAst, take) : true
        if (canTake) push(state, { id: arm.entry, env: take, path: nextPath })
        if (condition.value != null) {
          skipPossible = false
          break
        }
        if (!refineFalse(arm.condAst, skipEnv)) {
          skipPossible = false
          break
        }
      }
      if (skipPossible) {
        const next = node.elseEntry ?? node.after
        if (next != null) push(state, { id: next, env: skipEnv, path: nextPath })
      }
      continue
    }
    switch (node.kind) {
      case 'effect': {
        const env = cloneEnv(state.env)
        if (node.assignment?.ast?.reg) {
          const key = registerName(node.assignment.ast.reg)
          const value = evaluate(node.assignment.ast.expr, env)
          if (value.value != null) {
            clearRegister(env, key, false)
            setExact(env, key, value.value)
            env.provenance.set(key, { scene: state.sceneKey, line: node.line, value: value.value })
          } else {
            clearRegister(env, key, false)
            env.provenance.delete(key)
          }
        }
        push(state, { id: node.succ[0], env, path: nextPath })
        break
      }
      case 'label':
      case 'break':
        push(state, { id: node.succ[0], path: nextPath })
        break
      case 'goto': {
        const unknown = node.unknown as { reason: string } | null
        if (unknown) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: unknown.reason })
          break
        }
        push(state, { id: node.succ[0], path: nextPath })
        break
      }
      case 'gosub': {
        const frames = [...state.frames, { sceneKey: state.sceneKey, id: node.succ[1] ?? null }]
        push(state, { id: node.succ[0], frames, path: nextPath })
        break
      }
      case 'jump': {
        const unknown = node.unknown as { reason: string } | null
        if (unknown) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: unknown.reason })
          break
        }
        if (!node.scene) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: 'unresolved-jump-target' })
          break
        }
        const entry = labelEntry(model, node.scene, node.label || 'IN')
        if (entry.id == null) {
          result.complete = false
          result.gaps.push({ sceneKey: node.scene, line: null, reason: entry.reason ?? 'label-missing' })
          break
        }
        push(state, { sceneKey: node.scene, id: entry.id, frames: [], path: nextPath })
        break
      }
      case 'farcall': {
        const scene = node.scene ?? state.sceneKey
        const target = model.scenes.get(scene)
        const entry = target?.cfg
          ? (target.cfg.labels.get(node.label ?? '') ?? (node.label === 'Z00' ? target.cfg.entryId : null))
          : null
        if (entry == null) {
          result.complete = false
          result.gaps.push({ sceneKey: scene, line: null, reason: 'farcall-entry-missing' })
          break
        }
        const frames = [...state.frames, { sceneKey: state.sceneKey, id: node.succ[0] ?? null }]
        push(state, { sceneKey: scene, id: entry, frames, path: nextPath })
        break
      }
      case 'return': {
        if (state.frames.length) {
          const frame = state.frames[state.frames.length - 1]
          push(state, {
            sceneKey: frame.sceneKey,
            id: frame.id,
            frames: state.frames.slice(0, -1),
            path: nextPath,
          })
          break
        }
        // External return: resume a known caller of the origin scene only when
        // that call label can reach the origin choice. Scenes reached by JUMP
        // do not return through arbitrary callers.
        const sites = state.sceneKey === sceneKey ? originCallers : []
        if (!sites.length) {
          result.complete = false
          result.gaps.push({ sceneKey: state.sceneKey, line: node.line, reason: 'unframed-return-caller-unknown' })
          break
        }
        for (const site of sites) {
          if ((state.externalReturns ?? 0) + 1 > maxExternalReturns) {
            result.budgetExceeded = true
            result.complete = false
            break
          }
          result.externalReturns++
          push(state, {
            sceneKey: site.sceneKey,
            id: site.id,
            frames: [],
            path: nextPath,
            externalReturns: (state.externalReturns ?? 0) + 1,
          })
        }
        break
      }
      case 'menu': {
        const choices = node.menu?.entries?.length ? node.menu.entries : [{ index: 0 }]
        for (const choice of choices) {
          const env = cloneEnv(state.env)
          if (node.menu?.register) {
            const key = registerName(node.menu.register)
            clearRegister(env, key, false)
            setExact(env, key, choice.index)
            env.provenance.set(key, { scene: state.sceneKey, line: node.line, kind: 'menu', value: choice.index })
          }
          push(state, { id: node.succ[0], env, path: nextPath })
        }
        break
      }
      case 'title-menu':
        break
      default:
        for (const next of node.succ || []) push(state, { id: next, path: nextPath })
        break
    }
    if (result.budgetExceeded) break
  }
  return result
}

export function proveEdgeFeasible(
  model: GuideModel,
  sceneKey: string,
  startId: number | null,
  target: { sceneKey: string; line: number },
  options: ExploreOptions = {},
): EdgeProof {
  const result = exploreSuccessors(model, sceneKey, startId, {
    ...options,
    stopAtMenu: true,
    target,
  })
  if (result.targetReached) {
    return result.targetSupported
      ? { status: 'feasible', path: result.targetPath, result }
      : { status: 'unsupported', result }
  }
  if (result.budgetExceeded) return { status: 'budget', result }
  if (!result.complete) return { status: 'incomplete', result }
  if (result.unsupportedBranches) return { status: 'unsupported', result }
  return { status: 'infeasible', result }
}
