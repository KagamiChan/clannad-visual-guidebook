// Intra-scene control-flow graph builder for the parsed Siglus subset.
//
// The graph is intentionally small: every recognized statement becomes a node
// with explicit successors. Structured IF/SWITCH arms, labels, GOTO, JUMP and
// FARCALL are modelled. Anything the parser could not resolve is retained as an
// `unknown` node or a recorded gap so callers can report EVIDENCE_GAP instead of
// a false proof.

import { isAdaptedMenu } from './types.ts'
import type {
  AdaptedAssignment,
  AdaptedItem,
  AdaptedMenu,
  AdaptedSceneBody,
  Cfg,
  CfgNode,
  MenuDispatch,
} from './types.ts'

type NewCfgNode = Partial<CfgNode> & Pick<CfgNode, 'kind' | 'line'>

export function buildCfg(scene: AdaptedSceneBody): Cfg {
  const nodes: CfgNode[] = []
  const labels = new Map<string, number>()
  const menus: AdaptedMenu[] = []

  const add = (node: NewCfgNode): number => {
    const created = node as CfgNode
    created.id = nodes.length
    created.succ = created.succ || []
    nodes.push(created)
    return created.id
  }

  function buildBody(body: AdaptedItem[], next: number | null): number | null {
    let succ = next
    for (let i = body.length - 1; i >= 0; i--) succ = buildItem(body[i], succ)
    return succ
  }

  function buildItem(item: AdaptedItem, next: number | null): number | null {
    switch (item.kind) {
      case 'label': {
        const id = add({ kind: 'label', line: item.line, label: item.label, succ: [next] })
        labels.set(item.label ?? '', id)
        return id
      }
      case 'if': {
        const arms = (item.arms || []).map((arm) => ({
          line: arm.line,
          cond: arm.cond || '',
          condAst: arm.condAst || null,
          entry: buildBody(arm.body, next),
        }))
        const elseEntry = item.elseBody ? buildBody(item.elseBody, next) : null
        const succ: Array<number | null> = arms.map((arm) => arm.entry)
        if (item.elseBody) succ.push(elseEntry)
        else succ.push(next)
        return add({
          kind: 'if',
          line: item.line,
          arms,
          elseEntry,
          after: next,
          succ,
          loop: item.loop || null,
          unknown: item.unknown || null,
        })
      }
      case 'switch': {
        const arms = (item.arms || []).map((arm) => ({
          line: arm.line,
          label: arm.label,
          entry: buildBody(arm.body, next),
        }))
        // A SWITCH default body executes only when no case matches, then
        // continues after the switch. Matched cases continue at `next`.
        const after = item.defaultBody ? buildBody(item.defaultBody, next) : next
        return add({
          kind: 'switch',
          line: item.line,
          expr: typeof item.expr === 'string' ? item.expr : null,
          exprAst: item.exprAst || null,
          arms,
          after,
          succ: [...arms.map((arm) => arm.entry), after],
        })
      }
      case 'menu': {
        if (!isAdaptedMenu(item)) {
          throw new Error(`malformed adapted menu at line ${item.line}`)
        }
        const id = add({ kind: 'menu', line: item.line, menu: item, succ: [next] })
        item.cfgId = id
        menus.push(item)
        return id
      }
      case 'goto':
        return add({ kind: 'goto', line: item.line, label: item.label, succ: [] })
      case 'gosub':
        return add({
          kind: 'gosub',
          line: item.line,
          label: item.label,
          succ: [next],
          gap: { reason: 'unresolved-gosub-return' },
        })
      case 'jump':
        return add({
          kind: 'jump',
          line: item.line,
          scene: item.scene,
          label: item.label || null,
          unknown: item.unknown || null,
          succ: [],
        })
      case 'farcall':
        return add({
          kind: 'farcall',
          line: item.line,
          scene: item.scene,
          label: item.label,
          unknown: item.unknown || null,
          succ: [next],
        })
      case 'return':
        return add({ kind: 'return', line: item.line, succ: [] })
      case 'title-menu':
        return add({ kind: 'title-menu', line: item.line, succ: [] })
      case 'break':
        return add({ kind: 'break', line: item.line, succ: [next] })
      case 'effect':
      default:
        return add({
          kind: 'effect',
          line: item.line,
          endLine: item.endLine ?? item.line,
          assignment: item.assignment || null,
          narrative: item.narrative || null,
          presentation: item.presentation || null,
          unknown: item.unknown || null,
          succ: [next],
        })
    }
  }

  const entryId = buildBody(scene.root.body, null)

  // Resolve intra-scene GOTO/GOSUB labels.
  for (const node of nodes) {
    if (node.kind === 'goto' || node.kind === 'gosub') {
      const target = node.label == null ? null : labels.get(node.label)
      if (target == null) {
        node.unknown = { reason: 'missing-label', label: node.label ?? undefined }
      } else if (node.kind === 'goto') {
        node.succ = [target]
      } else {
        node.succ = [target, ...node.succ]
      }
    }
  }

  // Entry point: #IN when present, otherwise the first statement.
  const resolvedEntry = labels.get('IN') ?? labels.get('in') ?? entryId

  for (const menuItem of menus) {
    const node = nodes[menuItem.cfgId ?? -1]
    if (node) resolveDispatch(node, nodes)
  }

  return {
    sceneKey: scene.sceneKey,
    name: scene.name,
    nodes,
    entryId: resolvedEntry,
    labels,
    menus,
    menuNodes: menus.map((menu) => nodes[menu.cfgId ?? -1]).filter((node): node is CfgNode => Boolean(node)),
    nodeAtLine: buildLineIndex(nodes),
  }
}

function buildLineIndex(nodes: CfgNode[]): Map<number, CfgNode[]> {
  const byLine = new Map<number, CfgNode[]>()
  for (const node of nodes) {
    if (!byLine.has(node.line)) byLine.set(node.line, [])
    byLine.get(node.line)?.push(node)
  }
  return byLine
}

function skipEffects(
  nodes: CfgNode[],
  startId: number | null,
  limit = 32,
): {
  id: number | null
  wroteSelection: AdaptedAssignment | null
  unknown: { reason: string; label?: string } | null
} {
  let id = startId
  let wroteSelection: AdaptedAssignment | null = null
  let unknown: { reason: string; label?: string } | null = null
  for (let i = 0; id != null && i < limit; i++) {
    const node = nodes[id]
    if (!node) break
    if (node.kind === 'label') {
      id = node.succ[0] ?? null
      continue
    }
    if (node.kind !== 'effect') break
    if (node.unknown) unknown = node.unknown
    if (node.assignment) wroteSelection = node.assignment
    id = node.succ[0] ?? null
  }
  return { id, wroteSelection, unknown }
}

function extractEquality(cond: string | null | undefined, varName: string | null | undefined): number | null {
  if (!cond || !varName) return null
  // Accept only the simple `var == N` form, optionally wrapped in parentheses.
  const cleaned = cond.replace(/[()\s]/g, '')
  const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = cleaned.match(new RegExp(`^${escaped}==(\\d+)$`))
  if (match) return Number(match[1])
  return null
}

function resolveDispatch(menuNode: CfgNode, nodes: CfgNode[]): void {
  const skipped = skipEffects(nodes, menuNode.succ[0] ?? null)
  const afterMenu = skipped.id
  const line = afterMenu != null ? nodes[afterMenu]?.line ?? null : null
  const unresolved = (reason: string): void => {
    menuNode.dispatch = {
      kind: null,
      line,
      arms: [],
      elseEntry: null,
      after: null,
      reason,
    }
  }
  if (afterMenu == null) return unresolved('no-statement-after-menu')
  const menu = menuNode.menu
  if (!menu?.var) return unresolved('menu-result-not-assigned')
  if (skipped.unknown) return unresolved(skipped.unknown.reason)
  if (skipped.wroteSelection) {
    const assigned = skipped.wroteSelection.var
    if (assigned === menu.var) return unresolved('selection-var-written-before-dispatch')
  }
  const node = nodes[afterMenu]
  if (node.kind === 'if') {
    const arms: MenuDispatch['arms'] = []
    let unrecognizedArm = false
    for (const arm of node.arms || []) {
      const value = extractEquality(arm.cond, menu.var)
      if (value == null) unrecognizedArm = true
      else arms.push({ value, entry: arm.entry, line: arm.line })
    }
    const seen = new Set<number>()
    for (const arm of arms) {
      if (seen.has(arm.value)) unrecognizedArm = true
      seen.add(arm.value)
    }
    menuNode.dispatch = {
      kind: 'if',
      line: node.line,
      arms,
      elseEntry: node.elseEntry ?? null,
      after: node.after ?? null,
      unrecognizedArm,
    }
    return
  }
  if (node.kind === 'switch') {
    const expr = String(node.expr || '').replace(/[()\s]/g, '')
    if (expr !== menu.var) return unresolved('switch-discriminant-mismatch')
    const arms: MenuDispatch['arms'] = []
    for (const arm of node.arms || []) {
      const value = arm.label != null ? Number(String(arm.label).replace(/[^\d-]/g, '')) : null
      if (value != null && Number.isFinite(value)) arms.push({ value, entry: arm.entry, line: arm.line })
    }
    menuNode.dispatch = {
      kind: 'switch',
      line: node.line,
      arms,
      elseEntry: null,
      after: node.after ?? null,
      unrecognizedArm: false,
    }
    return
  }
  return unresolved('dispatch-is-not-if-or-switch')
}

// Sentinel for a valid fall-through to the end of the scene.
export const END_ENTRY = -1

// Map a menu choice index to the CFG entry for its selected branch.
export function dispatchEntry(menuNode: CfgNode | null | undefined, index: number): number | null {
  const dispatch = menuNode?.dispatch
  if (!dispatch || !dispatch.kind) return null
  const arm = dispatch.arms.find((item) => item.value === Number(index))
  if (arm) return arm.entry ?? END_ENTRY
  if (dispatch.unrecognizedArm) return null
  return dispatch.elseEntry ?? dispatch.after ?? END_ENTRY
}

export function nodeLabel(node: CfgNode | null | undefined, sceneName: string): string {
  if (!node) return `${sceneName}:?`
  return `${sceneName}:${node.line}`
}
