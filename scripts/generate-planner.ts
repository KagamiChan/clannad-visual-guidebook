import { readFileSync } from 'node:fs'
import { AFTER_STORY_CLEAR_FLAGS } from '../web/src/save.ts'
import { boundMenus, type MenuTable } from '../web/src/menu-table.ts'
import type { ChoiceRef, NeutralNode, NeutralSection } from '../web/src/types.ts'
import type { Gate, HistoryGate, PlannerData, PlannerEdge, PlannerNode, TargetKind } from '../web/src/planner-types.ts'

type Award = { cardId: string; flag: number; scene: string; line: number }
type SourceNode = NeutralNode & { unlessChoice?: ChoiceRef | ChoiceRef[]; excludedChoices?: ChoiceRef[]; presentation?: string }
type SourceSection = Omit<NeutralSection, 'nodes' | 'edges'> & {
  nodes: SourceNode[]
  edges: (NeutralSection['edges'][number] & { kind?: string })[]
  clearAwards?: Award[]
  lightOutcomes?: { cardId: string }[]
}

// Player-selectable scenes without a persistent achievement or light cost.
const specialScenes = new Set([
  'apr20_0360', 'apr23_0660', 'yukine_0050',
  'sunohara_0130', 'sunohara_0170', 'sunohara_0270', 'sunohara_0370', 'sunohara_0470',
  'nagisa_1630', 'after_story_1250',
])

const dataRoot = new URL('../data/', import.meta.url)
function read<T>(path: string, root: URL): T {
  return JSON.parse(readFileSync(new URL(path, root), 'utf8'))
}

// These guards have no persistent binding on their branch cards. The
// source coordinates tie the bindings to the same-build script checks.
const clearTests: Record<string, [flag: number, scene: string, line: number, uncollected?: boolean]> = {
  tomoyo_0931: [3, 'seen2514.ss', 2666, true],
  sunohara_0541: [9, 'seen7400.ss', 15128, true],
  yukine_0581: [30, 'seen5430.ss', 6230, true],
  nagisa_1671: [15, 'seen7300.ss', 648, true],
  after_story_0541: [7, 'seen7200.ss', 2369, true],
  after_story_0621: [8, 'seen7000.ss', 2088, true],
  after_story_0961: [11, 'seen7100.ss', 4932, true],
  after_story_1751: [14, 'seen6802.ss', 4028, true],
  after_story_1811: [33, 'seen6802.ss', 5622, true],
  after_story_1831: [10, 'seen6802.ss', 5755, true],
  tomoyo_0900: [13, 'seen2511.ss', 1647],
  tomoyo_0800: [15, 'seen2511.ss', 1026],
  after_story_1650: [43, 'seen6803.ss', 46],
  after_story_1770: [32, 'seen6802.ss', 4372],
}

// The same Nagisa flag selects the route after both shared Fuko scenes
// and at the start of April 25. A skipped lunch menu leaves it unset.
const nagisaBranch = new Set(['apr23_1061', 'apr24_0731', 'apr25_0011'])

// A few old conditionRef cards paraphrase the answer instead of carrying a
// choiceRef. Use an explicit binding when the canonical answer is ambiguous.
const paraphrases: Record<string, string> = {
  apr16_0190: 'apr15_0220',
  apr17_0040: 'apr16_0220',
  apr18_0040: 'apr17_0130',
  apr19_0030: 'apr18_0680',
  apr19_0190: 'apr18_0560',
  apr19_0290: 'apr18_0560',
  apr19_0220: 'apr18_0590',
  apr21_0220: 'apr19_0060',
  apr21_0230: 'apr19_0070',
  apr21_0550: 'apr20_0300',
  apr22_0070: 'apr21_0490',
  apr22_0350: 'apr16_0090',
  apr22_0580: 'apr16_0090',
  apr22_0170: 'apr17_0130',
  after_story_1150: 'after_story_0830',
  after_story_1160: 'after_story_0840',
}

function endingKind(node: SourceNode, title: string): TargetKind | undefined {
  if (node.kind !== 'quit') return
  if (node.presentation || /bad end|game over/i.test(title)) return 'bad'
  if (/true end/i.test(title)) return 'true'
  if (/good end/i.test(title)) return 'good'
  return 'ending'
}

function clear(flag: number, matches = true): Gate {
  return { kind: 'clear', flag, matches }
}

export function generatePlanner(root = dataRoot): PlannerData {
  const manifest = read<{ routes: { sections: { sectionId: string }[] }[] }>('manifest.json', root)
  const sections = manifest.routes.flatMap(route => route.sections.map(section => section.sectionId))
  const source = sections.map(id => read<SourceSection>('sections/' + id + '.json', root))
  const labels = read<Record<string, { text: string }>>('locales/en/node-index.json', root)
  const label = (id: string) => labels[id]?.text.trim() ?? ''
  const sourceNodes = new Map(source.flatMap(section => section.nodes.map(node => [node.id, node])))
  const sectionOf = new Map(source.flatMap((section, index) => section.nodes.map(node => [node.id, index])))
  const menus = boundMenus(read<MenuTable>('menus.json', root))
  const live = menus.filter(menu => menu.role === 'live-choice')
  const choices = new Map<string, [string, string]>()
  const questions: PlannerData['questions'] = {}
  const firstBySite = new Map<string, (typeof live)[number]>()
  const menuByParent = new Map<string, string>()
  for (const menu of live) {
    // The same instruction can host different days, conditional scenes, or
    // game rounds. Only bindings with the same occurrence scope share history.
    const site = JSON.stringify([menu.scriptMenuId, menu.scope, menu.dateWrites, menu.round])
    const first = firstBySite.get(site) ?? menu
    firstBySite.set(site, first)
    menuByParent.set(menu.parentId, first.parentId)
    const options = questions[first.parentId] ??= []
    for (const choice of menu.choices) {
      if (!choice.nodeId || choice.extra) continue
      const option = first.choiceNodes[choice.index] ?? choice.nodeId
      if (!options.includes(option)) options.push(option)
      choices.set(choice.nodeId, [first.parentId, option])
    }
  }
  const lightCosts = new Set(source.flatMap(section => (section.lightOutcomes ?? []).map(outcome => outcome.cardId)))
  const awards = new Map(source.flatMap(section => (section.clearAwards ?? []).map(award => [award.cardId, award])))
  const clears = Object.fromEntries([...awards].map(([id, award]) => [award.flag, id]))
  clears[1] = 'nagisa_2010' // seen6514.ss:713, the After Story title unlock.
  clears[2] = 'fuuko_1700' // seen1518.ss:1081.
  clears[6] = 'yukine_0620' // seen5430.ss:6686, separate from Yukine's light.
  clears[13] = 'misae_0140' // seen7500.ss:7985, separate from Misae's light.
  clears[43] = 'after_story_1740' // seen6803.ss:433, read at the choice on the hill.
  clears[32] = 'nagisa_1330'

  const roots = {
    school: source[0].nodes.find(node => node.dateRole === 'entry')!.id,
    after: source.find(section => section.sectionId === 'after-story')!.nodes.find(node => node.dateRole === 'entry')!.id,
  }
  const targets: PlannerData['targets'] = []
  const nodes: PlannerNode[] = []
  const seenKeys = new Set<string>()
  const links = new Map<string, string[]>()
  const endings = new Set<string>()
  for (const section of source) {
    for (const node of section.nodes) {
      const kind = endingKind(node, label(node.id))
      if (kind) {
        targets.push({ id: node.id, kind })
        endings.add(node.id)
      }
      const award = awards.get(node.id)
      if (award && !lightCosts.has(node.id)) targets.push({ id: node.id, kind: 'orb', flag: award.flag })
      const event = node.progressRequirement
      // On an outcome card the event mark confirms completion. A condition
      // card instead uses the requirement to select its branch.
      if (node.kind !== 'condition' && event?.kind === 'event') {
        targets.push({ id: node.id, kind: 'event', eventKey: event.key })
      } else if (lightCosts.has(node.id) || specialScenes.has(node.id)) {
        targets.push({ id: node.id, kind: 'event' })
      }
    }
    for (const edge of section.edges) {
      if (edge.source === 'retry' || edge.kind === 'retry') continue
      // A menu return's wire to the day exit only reconnects the chart.
      // Keep ordinary continuations when a menu return is optional.
      if (sourceNodes.get(edge.to)?.dateRole === 'exit' &&
          sourceNodes.get(edge.from)?.jumps.some(jump => jump.kind === 'menuReturn')) continue
      const list = links.get(edge.from) ?? []
      if (!list.includes(edge.to)) list.push(edge.to)
      links.set(edge.from, list)
    }
  }
  function school(test: SourceNode, ref: string): boolean {
    return sections[sectionOf.get(test.id)!] === 'after-story' && sections[sectionOf.get(ref)!] !== 'after-story'
  }
  function refId(ref: ChoiceRef): string {
    const index = sectionOf.get(ref.nodeId)
    if (index === undefined || sections[index] !== ref.sectionId) throw Error('Invalid planner reference ' + ref.nodeId)
    return ref.nodeId
  }
  function history(test: SourceNode, ref: string, skip: boolean): HistoryGate {
    const choice = choices.get(ref)
    if (!choice) throw Error('Planner cannot resolve choice ' + ref + ' at ' + test.id)
    return { kind: 'history', key: choice[0], accepts: skip ? [choice[1], null] : [choice[1]], school: school(test, ref) || undefined }
  }
  function observation(test: SourceNode, ref: string, matches: boolean): HistoryGate {
    seenKeys.add(ref)
    return { kind: 'history', key: ref, accepts: [matches ? ref : null], school: school(test, ref) || undefined }
  }
  function applyCondition(parent: SourceNode, child: SourceNode, edge: PlannerEdge) {
    const add = (gate: Gate) => (edge.gates ??= []).push(gate)
    const requirement = parent.progressRequirement
    const priorClear = clearTests[parent.id]
    if (requirement || priorClear) {
      if (parent.conditionBasis) {
        edge.basis = parent.conditionBasis
        edge.modeled = true
      }
      const yes = label(child.id) === 'Yes'
      if (!yes && label(child.id) !== 'No') throw Error('Expected a yes/no branch at ' + child.id)
      if (priorClear && !parent.scriptPoints?.some(p => {
        const guard = p.predicate ?? p
        return guard.scene === priorClear[1] && guard.line === priorClear[2]
      })) {
        throw Error('Persistent guard moved at ' + parent.id)
      }
      add(requirement ? { kind: 'progress', requirement, matches: yes } : clear(priorClear[0], priorClear[3] ? !yes : yes))
      return
    }
    if (nagisaBranch.has(parent.id) || parent.id === 'apr21_0371' || parent.id === 'apr21_0521') {
      const taken = child.scriptPoints![0].branch
      if (nagisaBranch.has(parent.id)) {
        add(history(child, taken ? 'apr21_0070' : 'apr21_0060', !taken))
      } else if (parent.id === 'apr21_0371') {
        add(observation(child, 'apr21_0030', !!taken))
      } else {
        add(history(child, taken ? 'apr20_0230' : 'apr20_0220', !!taken))
      }
      return
    }
    if (!parent.conditionRef) {
      if (parent.conditionBasis) edge.basis = parent.conditionBasis
      return
    }
    if (child.choiceRef) return
    const ref = refId(parent.conditionRef)
    // The original false arm also covers skipping the courtyard conversation
    // (seen0415.ss:1787 tests the flag set only when Tomoya keeps talking).
    const badge = child.id === 'apr15_0250' || child.routeBadges.some(b => b.effect === 'untrigger' && b.key === 'not-triggered')
    if (parent.id === 'after_story_1140') {
      if (child.id === 'after_story_1170') add(history(child, 'after_story_0800', true))
      else {
        add(history(child, 'after_story_0810', false))
        add(history(child, paraphrases[child.id], badge))
      }
      return
    }
    if (label(child.id) === 'Yes' || label(child.id) === 'No') {
      add(observation(child, ref, label(child.id) === 'Yes'))
      return
    }
    const question = menuByParent.get(ref) ?? ref
    const aliases = questions[question] ?? []
    const equal = aliases.filter(id => label(id) === label(child.id))
    const chosen = paraphrases[child.id] ?? (equal.length === 1 ? equal[0] : undefined)
    if (chosen) add(history(child, chosen, badge))
    else if (label(child.id) === label(ref)) {
      add(choices.has(ref) ? history(child, ref, false) : observation(child, ref, true))
    } else if (badge && aliases.length) {
      add({ kind: 'history', key: question, accepts: [null], school: school(child, ref) || undefined })
    } else edge.unresolved = true
  }

  for (const section of source) {
    for (const node of section.nodes) {
      const endsRun = endings.has(node.id) || node.terminal
      const successors = endsRun ? [] : [...(links.get(node.id) ?? []),
        ...node.jumps.filter(jump => jump.kind === 'transition').map(jump => jump.target.nodeId)]
      const edges = [...new Set(successors)].flatMap((to): PlannerEdge[] => {
        const child = sourceNodes.get(to)
        if (!child) throw Error('Unknown planner successor ' + to)
        // F320 reaches 2 at 7600:785 only after returning the résumé,
        // keeping the route open at 3422:733, and declining at 0422:914.
        // Each failed prerequisite independently permits the same No arm.
        if (node.id === 'apr23_0011') {
          if (child.scriptPoints![0].branch) return [{ to, gates: [
            history(child, 'apr21_0200', false),
            history(child, 'apr22_0610', true),
            history(child, 'apr22_0870', false),
          ] }]
          return [
            history(child, 'apr21_0210', true),
            history(child, 'apr22_0620', false),
            history(child, 'apr22_0860', true),
          ].map(gate => ({ to, gates: [gate] }))
        }
        const edge: PlannerEdge = { to }
        if (node.kind === 'condition') applyCondition(node, child, edge)
        return [edge]
      })
      const out: PlannerNode = { id: node.id, section: sectionOf.get(node.id)!, edges }
      if (node.dateRole && node.dateRole !== 'exit') out.date = true
      if (node.visibility === 'hidden') out.hidden = true
      if (choices.has(node.id)) out.pick = choices.get(node.id)
      if (menuByParent.has(node.id)) out.menu = true
      const effects = node.routeBadges.filter(badge => badge.effect === 'enter' || badge.effect === 'exit')
        .map(badge => badge.effect + ':' + badge.key).sort()
      if (effects.length) out.routeEffects = effects.join(',')
      const gates: Gate[] = []
      if (node.id === roots.after) gates.push(...AFTER_STORY_CLEAR_FLAGS.map(flag => clear(flag)))
      if (node.progressRequirement?.kind === 'orbs' && node.kind !== 'condition') {
        gates.push({ kind: 'progress', requirement: node.progressRequirement, matches: true })
      }
      if (node.choiceRef) gates.push(history(node, refId(node.choiceRef), !!node.includesSkipped))
      const exclusions = [...(Array.isArray(node.unlessChoice) ? node.unlessChoice : node.unlessChoice ? [node.unlessChoice] : []), ...(node.excludedChoices ?? [])]
      for (const ref of exclusions) {
        const gate = history(node, refId(ref), false)
        gate.accepts = [...questions[gate.key].filter(option => !gate.accepts.includes(option)), null]
        // These exclusions are in the current run even on a loaded branch.
        delete gate.school
        gates.push(gate)
      }
      const award = awards.get(node.id)
      if (award) {
        const cost = lightCosts.has(node.id)
        gates.push(clear(award.flag, false))
        if (cost) gates.push({ kind: 'progress', requirement: { kind: 'orbs', minimum: 1 }, matches: true })
        out.award = { flag: award.flag, orbs: cost ? -1 : 1 }
      }
      const earned = Object.entries(clears).find(([, id]) => id === node.id)
      if (!award && earned) out.award = { flag: Number(earned[0]), orbs: 0 }
      if (gates.length) out.gates = gates
      nodes.push(out)
    }
  }
  for (const node of nodes) if (seenKeys.has(node.id)) node.seen = true
  return { sections, roots, nodes, targets, questions, clears }
}
