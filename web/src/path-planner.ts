import { countOrbs, MAX_ORBS, plannerClearKey } from './save.ts'
import type {
  Gate, HistoryGate, PathOverlay, PersistentGate, PlannerData, PlannerEdge, PlannerNode,
} from './planner-types.ts'

type History = Readonly<Record<string, string | null>>
export type RunHistory = {
  start?: string
  current?: History
  school?: History
}

export type ChoiceStep = {
  menu: string
  choice: string
  date?: string
  kind: 'critical' | 'recommended' | 'free'
  free: string[]
  unresolvedAlternatives: boolean
  traps: string[]
}

export function isKeyChoice(step: ChoiceStep) {
  return step.kind === 'critical' || step.traps.length > 0 || step.unresolvedAlternatives
}

export type Plan = {
  status: 'reachable' | 'conditional' | 'blocked' | 'unavailable' | 'collected'
  missing: Gate[]
  path: string[]
  choices: ChoiceStep[]
  conditions: {
    node: string
    branch: string
    basis: NonNullable<PlannerEdge['basis']> | 'eventOutcome'
    modeled?: true
    date?: string
  }[]
  overlay?: PathOverlay
}

type State = {
  current: History
  school: History
  orbs: number
  clears: bigint
  checked: bigint
  orbOptions: number[]
}
type Visit = { node: PlannerNode; state: State; next?: Visit; edge?: PlannerEdge; missing: Gate[]; allowed: number[] }
type Facts = Map<string, Set<string | null>>
const orbKey = 'orbs'
const allCounts = Array.from({ length: MAX_ORBS + 1 }, (_, count) => count)

function restrict(facts: Facts, key: string, allowed: (string | null)[]) {
  const existing = facts.get(key)
  facts.set(key, new Set(existing ? allowed.filter(value => existing.has(value)) : allowed))
}

function addFact(facts: Facts, gate: Gate) {
  if (gate.kind === 'history') restrict(facts, (gate.school ? 's:' : 'r:') + gate.key, gate.accepts)
  else if (gate.kind === 'clear') restrict(facts, 'c:' + gate.flag, [String(gate.matches)])
  else if (gate.requirement.kind === 'event') restrict(facts, 'e:' + gate.requirement.key, [String(gate.matches)])
  else restrict(facts, orbKey, allCounts.filter(count => orbMatches(gate, count)).map(String))
}

const flagBit = (flag: number) => 1n << BigInt(flag)
const orbMatches = (gate: Extract<PersistentGate, { kind: 'progress' }>, orbs: number) => {
  const r = gate.requirement
  return r.kind === 'orbs' && ('exact' in r ? orbs === r.exact : 'maximum' in r ? orbs <= r.maximum : orbs >= r.minimum) === gate.matches
}

export function createPathPlanner(data: PlannerData) {
  const nodes = new Map(data.nodes.map(node => [node.id, node]))
  const reverse = new Map<string, string[]>()
  for (const node of data.nodes) for (const edge of node.edges) {
    if (edge.unresolved) continue
    const parents = reverse.get(edge.to) ?? []
    parents.push(node.id)
    reverse.set(edge.to, parents)
  }

  // A skipped menu is meaningful only where the script models a fallback.
  function branchHistory(edge: PlannerEdge) {
    return [...(edge.gates ?? []), ...(nodes.get(edge.to)?.gates ?? [])]
      .filter((gate): gate is HistoryGate => gate.kind === 'history')
  }
  const targets = new Map(data.targets.map(target => [target.id, target]))
  const sectionOf = (id: string) => data.sections[nodes.get(id)?.section ?? -1]
  const blank = (status: Plan['status'], missing: Gate[] = []): Plan => ({
    status, missing, path: [], choices: [], conditions: [],
  })

  function plan(targetId: string, progress: readonly string[], history: RunHistory = {}, replay = false): Plan {
    const target = targets.get(targetId)
    if (!target) return blank('unavailable')
    const orbs = countOrbs(progress)
    const keys = new Set(progress)
    if (replay) {
      // Some first endings can only be entered through their award card.
      // Simulate just that first award, retaining repeat-route flags such as 43.
      const parents = reverse.get(targetId)
      const node = nodes.get(targetId)
      const awardNode = node?.award ? node : parents?.length === 1 ? nodes.get(parents[0]) : undefined
      const flag = awardNode?.award?.flag
      if (flag !== undefined && awardNode?.gates?.some(gate =>
        gate.kind === 'clear' && gate.flag === flag && !gate.matches)) {
        keys.delete(plannerClearKey(flag))
      }
    }
    if (!replay && target.eventKey && keys.has(target.eventKey)) return blank('collected')
    const clears = Object.keys(data.clears).reduce((bits, flag) =>
      keys.has(plannerClearKey(Number(flag))) ? bits | flagBit(Number(flag)) : bits, 0n)
    if (!replay && target.kind === 'orb' && target.flag !== undefined && (clears & flagBit(target.flag))) {
      return blank('collected')
    }
    const after = sectionOf(targetId) === sectionOf(data.roots.after)
    const start = history.start ?? (after ? data.roots.after : data.roots.school)
    if (after) {
      const unlock = nodes.get(data.roots.after)?.gates?.filter(gate =>
        gate.kind === 'clear' && gate.matches && !(clears & flagBit(gate.flag))) ?? []
      if (unlock.length) return blank('blocked', unlock)
    }

    // Project history onto the guards still ahead on a path to the target.
    // This merges histories after reconvergence once the old choices stop mattering.
    const relevant = new Map<string, Set<string>>([[targetId, new Set()]])
    const pending = [targetId]
    for (let i = 0; i < pending.length; i++) {
      const id = pending[i]
      const node = nodes.get(id)!
      for (const parent of reverse.get(id) ?? []) {
        if (parent === targetId) continue
        const keys = relevant.get(parent) ?? new Set<string>()
        const oldSize = keys.size
        const edgeGates = nodes.get(parent)!.edges.filter(edge => edge.to === id).flatMap(edge => edge.gates ?? [])
        for (const gate of [...(node.gates ?? []), ...edgeGates]) {
          if (gate.kind === 'history') keys.add((gate.school ? 's:' : 'r:') + gate.key)
        }
        for (const key of relevant.get(id)!) {
          if (key !== 'r:' + node.pick?.[0] && !(node.seen && key === 'r:' + id)) keys.add(key)
        }
        if (!relevant.has(parent) || keys.size !== oldSize) {
          relevant.set(parent, keys)
          pending.push(parent)
        }
      }
    }

    const projected = new Map([...relevant].map(([id, keys]) => [id, [...keys].sort()]))
    // Backward necessary conditions let the forward search reject an
    // incompatible choice before replaying days of otherwise identical flow.
    // Each join takes the union, so correlations still need exact replay.
    const factCache = new Map<string, Facts | undefined>()
    function futureFacts(id: string): Facts | undefined {
      if (id === targetId) return new Map()
      if (factCache.has(id)) return factCache.get(id)
      factCache.set(id, undefined)
      let merged: Facts | undefined
      for (const edge of nodes.get(id)!.edges) {
        if (edge.unresolved || !relevant.has(edge.to)) continue
        const next = futureFacts(edge.to)
        if (!next) continue
        const child = nodes.get(edge.to)!
        const before = new Map(next)
        if (child.pick) {
          const key = 'r:' + child.pick[0]
          const accepts = before.get(key)
          if (accepts && !accepts.has(child.pick[1])) continue
          before.delete(key)
        }
        if (child.seen) before.delete('r:' + child.id)
        if (child.award) {
          const key = 'c:' + child.award.flag
          const clear = before.get(key)
          if (clear && !clear.has('true')) continue
          before.delete(key)
          const need = before.get(orbKey)
          const shift = child.award.orbs
          if (need) before.set(orbKey, new Set(allCounts.filter(count =>
            need.has(String(Math.min(MAX_ORBS, count + shift)))).map(String)))
        }
        for (const gate of [...(edge.gates ?? []), ...(child.gates ?? [])]) addFact(before, gate)
        if ([...before.values()].some(set => !set.size)) continue
        if (!merged) merged = before
        else for (const [key, values] of merged) {
          const other = before.get(key)
          if (!other) merged.delete(key)
          else merged.set(key, new Set([...values, ...other]))
        }
      }
      factCache.set(id, merged)
      return merged
    }

    const knownStart = start === data.roots.school || start === data.roots.after
    function valueOf(gate: HistoryGate, state: State) {
      const recorded = (gate.school ? state.school : state.current)[gate.key]
      return recorded === undefined && !gate.school && knownStart ? null : recorded
    }

    function compatible(id: string, state: State, mode: 'strict' | 'history' | 'all') {
      const facts = futureFacts(id)
      if (!facts) return false
      for (const [key, values] of facts) {
        if (key.startsWith('r:') || key.startsWith('s:')) {
          const school = key.startsWith('s:')
          const value = valueOf({ key: key.slice(2), kind: 'history', accepts: [], school }, state)
          if (value === undefined && (school || mode !== 'strict')) continue
          if (value === undefined || !values.has(value)) return false
        } else if (mode !== 'all') {
          const value = key === orbKey ? String(state.orbs)
            : key.startsWith('c:') ? String(Boolean(state.clears & flagBit(Number(key.slice(2)))))
            : String(keys.has(key.slice(2)))
          if (!values.has(value)) return false
        }
      }
      return true
    }

    function permits(
      gates: readonly Gate[] | undefined,
      previous: State,
      missing: Gate[],
      mode: 'strict' | 'history' | 'all',
    ): State | undefined {
      let state = previous
      for (const gate of gates ?? []) {
        if (gate.kind === 'history') {
          const value = valueOf(gate, state)
          if (value !== undefined && gate.accepts.includes(value)) continue
          if (value !== undefined || mode === 'strict' || !gate.accepts.length) return
          const field = gate.school ? 'school' : 'current'
          const accepted = gate.accepts[0]
          state = { ...state, [field]: { ...state[field], [gate.key]: accepted } }
          missing.push(gate)
          continue
        }
        if (gate.kind === 'clear') {
          const bit = flagBit(gate.flag)
          const met = Boolean(state.clears & bit) === gate.matches
          if (!met && (mode !== 'all' || state.checked & bit)) return
          if (!met) missing.push(gate)
          const next = gate.matches ? state.clears | bit : state.clears & ~bit
          state = { ...state, clears: next, checked: state.checked | bit }
        } else if (gate.requirement.kind === 'event') {
          if (keys.has(gate.requirement.key) !== gate.matches) {
            if (mode !== 'all') return
            missing.push(gate)
          }
        } else {
          if (mode !== 'all' && !orbMatches(gate, state.orbs)) return
          if (mode === 'all') {
            const orbOptions = state.orbOptions.map(count => count !== -1 && orbMatches(gate, count) ? count : -1)
            if (orbOptions.every(count => count === -1)) return
            state = { ...state, orbOptions }
          }
        }
      }
      return state
    }

    function enter(node: PlannerNode, previous: State, missing: Gate[], mode: 'strict' | 'history' | 'all'): State | undefined {
      let state = permits(node.gates, previous, missing, mode)
      if (!state) return
      if (node.pick) {
        const [key, option] = node.pick
        state = { ...state, current: { ...state.current, [key]: option } }
      }
      if (node.seen) state = { ...state, current: { ...state.current, [node.id]: node.id } }
      if (node.award) {
        const bit = flagBit(node.award.flag)
        const n = node.award.orbs
        state = {
          ...state, clears: state.clears | bit, checked: state.checked | bit,
          orbs: Math.min(MAX_ORBS, state.orbs + n),
          orbOptions: state.orbOptions.map(count => count === -1 ? -1 : Math.min(MAX_ORBS, count + n)),
        }
      }
      return state
    }

    const signature = (id: string, state: State) => {
      const values = projected.get(id)!.map(key => {
        const school = key.startsWith('s:')
        const value = (school ? state.school : state.current)[key.slice(2)]
        if (value === null || value === undefined && !school && knownStart) return ''
        return value ?? '?'
      })
      return [id, state.orbs, state.clears, state.checked, state.orbOptions.join(','), ...values].join('|')
    }

    function cost(visit: Visit) {
      return visit.missing.length + Number(!visit.allowed.includes(orbs))
    }
    function prepend(visit: Visit, state: State, missing: Gate[]) {
      return { ...visit, state, missing: [...missing, ...visit.missing] }
    }
    function solver(mode: 'strict' | 'history' | 'all') {
      const memo = new Map<string, Visit | null>()
      const inStack = new Set<string>()
      let budget = Infinity
      // Compare only decisions that can actually prevent the target. Optional
      // menus on one arm need not exist on the other arm.
      function criticalChoices(path: Visit) {
        const choices: string[] = []
        for (let item: Visit | undefined = path; item; item = item.next) {
          if (!item.node.menu || !item.next?.node.pick) continue
          for (const edge of item.node.edges) {
            if (edge === item.edge) continue
            const state = permits(edge.gates, item.state, [], mode)
            if (edge.unresolved || !state || !solve(edge.to, state)) choices.push(edge.to)
          }
        }
        return choices.join('|')
      }
      function solve(id: string, previous: State): Visit | undefined {
        if (--budget < 0 || !relevant.has(id) || inStack.has(id)) return
        const missing: Gate[] = []
        const node = nodes.get(id)!
        const state = enter(node, previous, missing, mode)
        if (!state || !compatible(id, state, mode)) return
        if (id === targetId) return { node, state, missing, allowed: mode === 'all' ? allCounts.filter(n => state.orbOptions[n] !== -1) : allCounts }

        const key = signature(id, state)
        if (memo.has(key)) {
          const cached = memo.get(key)
          return cached ? prepend(cached, state, missing) : undefined
        }
        inStack.add(id)
        let result: Visit | undefined
        const question = after && node.edges.flatMap(branchHistory).find(g => g.school && state.school[g.key] === undefined)
        const branches: Visit[] = []
        for (const edge of node.edges) {
          if (edge.unresolved || !relevant.has(edge.to)) continue
          const edgeMissing: Gate[] = []
          const gate = question && branchHistory(edge).find(g => g.school && g.key === question.key)
          const before = gate ? { ...state, school: { ...state.school, [gate.key]: gate.accepts[0] } } : state
          const nextState = permits(edge.gates, before, edgeMissing, mode)
          if (!nextState) continue
          const next = solve(edge.to, nextState)
          if (!next) continue
          const branch = { node, state, next, edge, missing: [...edgeMissing, ...next.missing], allowed: next.allowed }
          if (question) branches.push(branch)
          if (!result || cost(branch) < cost(result) ||
              (cost(branch) === cost(result) && branch.missing.length < result.missing.length)) {
            result = branch
          } else if (!question && mode === 'all' && JSON.stringify(result.missing) === JSON.stringify(branch.missing)) {
            // Different counter arms can jointly cover an entire interval.
            result.allowed = [...new Set([...result.allowed, ...branch.allowed])].sort((a, b) => a - b)
          }
          if (!question && (!cost(result) || mode === 'history')) break
          // Stop once the solution meets the necessary conditions' lower
          // bound and covers every initial count that can still succeed.
          if (!question && mode === 'all') {
            const facts = futureFacts(id)!
            const counts = facts.get(orbKey)
            const possible = allCounts.filter(n => state.orbOptions[n] !== -1 &&
              (!counts || counts.has(String(state.orbOptions[n]))))
            let bound = Number(!possible.includes(orbs))
            for (const [key, values] of facts) {
              if (key.startsWith('c:') && !values.has(String(Boolean(state.clears & flagBit(Number(key.slice(2))))))) bound++
            }
            if (cost(result) === bound && possible.every(n => result!.allowed.includes(n))) break
          }
        }
        if (question && result) {
          const common = result.allowed.filter(n => branches.every(branch => branch.allowed.includes(n)))
          const equivalent = common.length > 0 && branches.length === node.edges.length &&
            branches.every(branch => JSON.stringify(branch.missing) === JSON.stringify(result!.missing) &&
              branch.allowed.includes(orbs) === result!.allowed.includes(orbs)) &&
            new Set(branches.map(criticalChoices)).size === 1
          if (equivalent) {
            result.allowed = common
          } else {
            if (mode === 'strict') result = undefined
            else {
              const gate = branchHistory(result.edge!).find(g => g.school && g.key === question.key)!
              result = prepend(result, state, [gate])
            }
          }
        }
        inStack.delete(id)
        if (budget >= 0) memo.set(key, result ?? null)
        return result ? prepend(result, state, missing) : undefined
      }
      return (id: string, state: State, limit = Infinity) => {
        budget = limit
        const result = solve(id, state)
        return { result, limited: budget < 0 }
      }
    }
    // seen6800.ss:10748 tests F[613] OR G[35]. Only the planner's branch
    // evaluation changes after Ushio, never the recorded April 20 answer.
    const school = after && keys.has('after_story_1860')
      ? { ...history.school, apr20_0210: 'apr20_0220' }
      : history.school ?? {}
    const initial = {
      current: knownStart ? {} : history.current ?? {}, school, orbs, clears,
      checked: 0n, orbOptions: allCounts,
    }
    const solve = solver('strict')
    const first = solve(start, initial).result
    if (!first) {
      const candidate = solver('history')(start, initial).result ?? solver('all')(start, initial).result
      if (!candidate) return blank('unavailable')
      const blockers = [...new Map(candidate.missing.map(gate => [JSON.stringify(gate), gate])).values()]
      const allowed = candidate.allowed
      if (!allowed.includes(orbs)) {
        const minimum = allowed[0]
        const nearest = allowed.reduce((best, count) => Math.abs(count - orbs) < Math.abs(best - orbs) ? count : best)
        const maximum = allowed[allowed.length - 1]
        const requirement = allowed.length === MAX_ORBS - minimum + 1 ? { minimum }
          : minimum === 0 && allowed.length === maximum + 1 ? { maximum } : { exact: nearest }
        blockers.unshift({ kind: 'progress', matches: true, requirement: { kind: 'orbs', ...requirement } })
      }
      return blank('blocked', blockers)
    }

    const path: string[] = []
    const choices: ChoiceStep[] = []
    const conditions: Plan['conditions'] = []
    const overlay = {
      nodes: new Set<string>(), edges: new Set<string>(), critical: new Set<string>(),
      traps: new Set<string>(), trapEdges: new Set<string>(),
    }
    let date: string | undefined
    let lastVisible: string | undefined
    for (let item: Visit | undefined = first; item; item = item.next) {
      const { node, next, edge } = item
      path.push(node.id)
      if (node.date) date = node.id
      if (!node.hidden) {
        overlay.nodes.add(node.id)
        if (lastVisible && sectionOf(lastVisible) === sectionOf(node.id)) {
          overlay.edges.add(lastVisible + '--' + node.id)
        }
        lastVisible = node.id
      }
      if (edge?.basis) conditions.push({ node: node.id, branch: edge.to, basis: edge.basis, modeled: edge.modeled, date })
      const eventKey = targets.get(node.id)?.eventKey
      if (eventKey && (!keys.has(eventKey) || replay && node.id === targetId)) {
        conditions.push({ node: node.id, branch: node.id, basis: 'eventOutcome', date })
      }
      if (!next?.node.pick || !edge) continue
      const [menu] = next.node.pick
      if (!node.menu) continue
      const options = node.edges.filter(e => nodes.get(e.to)?.pick?.[0] === menu && e.to !== next.node.id)
      if (!options.length) continue
      const free: string[] = []
      const traps: string[] = []
      // A flavor option can rejoin the recommended continuation without
      // another player choice or an extra unmodeled test.
      const continuation = new Map<string, State>()
      for (let follow = next.next; follow && !follow.node.pick; follow = follow.next) {
        if (follow.node.routeEffects) break
        continuation.set(follow.node.id, follow.state)
        if (follow.edge?.basis && !follow.edge.modeled) break
      }
      let unresolvedAlternatives = false
      for (const option of options) {
        if (option.unresolved) {
          unresolvedAlternatives = true
          continue
        }
        const afterGate = permits(option.gates, item.state, [], 'strict')
        const attempt = afterGate && solve(option.to, afterGate, 3200)
        if (attempt?.limited) {
          unresolvedAlternatives = true
          continue
        }
        const alternative = attempt?.result
        if (!alternative) {
          traps.push(option.to)
          overlay.traps.add(option.to)
          overlay.trapEdges.add(node.id + '--' + option.to)
          continue
        }
        if (alternative.node.routeEffects !== next.node.routeEffects) continue
        for (let follow: Visit | undefined = alternative; follow; follow = follow.next) {
          if (follow !== alternative && follow.node.routeEffects) break
          const shared = continuation.get(follow.node.id)
          if (shared && signature(follow.node.id, shared) === signature(follow.node.id, follow.state)) {
            free.push(option.to)
            break
          }
          if (follow.edge?.basis && !follow.edge.modeled || follow.next?.node.pick) break
        }
      }
      const kind: ChoiceStep['kind'] = traps.length === options.length ? 'critical' : free.length === options.length ? 'free' : 'recommended'
      const step = { menu: node.id, choice: next.node.id, date, kind, free, traps, unresolvedAlternatives }
      if (isKeyChoice(step)) overlay.critical.add(step.choice)
      choices.push(step)
    }
    return { status: conditions.some(check => !check.modeled) ? 'conditional' : 'reachable', missing: [], path, choices, conditions, overlay }
  }
  function wishForFuko(progress: readonly string[]) {
    if (progress.includes(plannerClearKey(32))) return
    if ([33, 10].some(flag => !progress.includes(plannerClearKey(flag)))) return targets.get(data.clears[32])
  }
  function allowsSkip(gate: HistoryGate) {
    return data.nodes.some(node => {
      const alternatives = node.edges.flatMap(branchHistory).filter(other =>
        other.key === gate.key && Boolean(other.school) === Boolean(gate.school))
      return alternatives.includes(gate) && alternatives.some(other => other.accepts.includes(null))
    })
  }
  return { plan, sectionOf, allowsSkip, wishForFuko }
}
