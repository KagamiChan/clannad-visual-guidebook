import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { generatePlanner } from './generate-planner.ts'
import { syntheticGlobal, syntheticSlot } from './save-fixture.ts'
import { createPathPlanner, type RunHistory } from '../web/src/path-planner.ts'
import type { PersistentGate } from '../web/src/planner-types.ts'
import type { NeutralSection } from '../web/src/types.ts'
import {
  AFTER_STORY_CLEAR_FLAGS, PLANNER_CLEAR_FLAGS, applySaveImport, describeSave,
  parseSaveBuffer, plannerClearKey, setOrbCount, setSchoolClears, countOrbs,
} from '../web/src/save.ts'

const data = generatePlanner()
const planner = createPathPlanner(data)
const unlocked = AFTER_STORY_CLEAR_FLAGS.map(plannerClearKey)

function withTarget(id: string) {
  return createPathPlanner({ ...data, targets: [{ id, kind: 'ending' }] })
}

test('planner catalog is deterministic and distinguishes ending, award, and spend cards', () => {
  assert.deepEqual(generatePlanner(), data)
  assert.equal(data.sections.length, 24)
  assert.equal(data.nodes.length, 1914)
  assert.deepEqual(Object.keys(data.clears).map(Number), PLANNER_CLEAR_FLAGS)
  assert.equal(data.targets.filter(target => target.kind === 'orb').length, 14)
  assert.equal(data.targets.filter(target => ['good', 'true', 'bad', 'ending'].includes(target.kind)).length, 48)
  assert.equal(data.targets.find(target => target.id === 'nagisa_1330')?.kind, 'event')
  assert.ok(data.targets.some(target => target.id === 'apr23_0560' && target.kind === 'ending'))
  const merged = {
    apr20: '0780',
    fuuko: '1180 1340 1350',
    nagisa: '0520 0600 0670 0780 0860 0930 1510 1580 1590',
    sunohara: '0130 0170 0270 0370 0470',
    yukine: '0100 0190 0200 0360 0440 0470 0480',
  }
  for (const [prefix, suffixes] of Object.entries(merged)) {
    for (const suffix of suffixes.split(' ')) {
      const id = prefix + '_' + suffix
      // Merged scenes may be event destinations, never standalone endings.
      const targets = data.targets.filter(target => target.id === id)
      assert.deepEqual(targets, prefix === 'sunohara' ? [{ id, kind: 'event' }] : [], id)
      assert.ok(data.nodes.find(node => node.id === id)?.edges.length, id)
    }
  }
  assert.ok(data.nodes.every(node => node.edges.every(edge => !edge.unresolved)))
})

test('special events reach the intended scene and preserve their prerequisites', () => {
  const events = data.targets.filter(target => target.kind === 'event')
  for (const { id } of events) {
    const file = new URL(`../data/sections/${planner.sectionOf(id)}.json`, import.meta.url)
    const section: NeutralSection = JSON.parse(readFileSync(file, 'utf8'))
    const node = section.nodes.find(node => node.id === id)
    assert.ok(node, id)
    assert.notEqual(node.kind, 'condition', id + ' stops before its branch is evaluated')
  }
  const scenes = [
    'apr20_0360', 'apr23_0660', 'yukine_0050',
    'sunohara_0130', 'sunohara_0170', 'sunohara_0270', 'sunohara_0370', 'sunohara_0470',
    'nagisa_1330', 'nagisa_1360', 'nagisa_1630', 'after_story_1250',
  ]
  assert.deepEqual(events.filter(item => !item.eventKey).map(item => item.id).sort(), scenes.sort())
  assert.deepEqual(events.filter(item => item.eventKey).map(item => item.eventKey).sort(), ['64HIT', 'Master'])
  for (const id of scenes) {
    const graduation = id === 'after_story_1250'
    const wish = id === 'nagisa_1330' || id === 'nagisa_1360'
    const progress = graduation ? setOrbCount(unlocked, 13) : wish ? setOrbCount([], 1) : []
    if (graduation || wish) assert.equal(planner.plan(id, []).status, 'blocked', id)
    if (graduation) assert.equal(planner.plan(id, progress).status, 'reachable')
    const plan = planner.plan(id, progress, graduation
      ? { school: { nagisa_1780: 'nagisa_1790', apr20_0210: 'apr20_0220' } }
      : {})
    assert.ok(['reachable', 'conditional'].includes(plan.status), id)
    assert.equal(plan.path.at(-1), id)
    assert.deepEqual(plan.missing, [])
    if (id === 'nagisa_1630') {
      assert.equal(plan.status, 'conditional')
      assert.ok(plan.path.includes('nagisa_1410'))
      assert.deepEqual(plan.path.slice(-3), ['nagisa_1600', 'nagisa_1610', id])
      assert.ok(plan.conditions.some(check =>
        check.node === 'nagisa_1600' && check.branch === 'nagisa_1610' && !check.modeled))
    }
    if (id.startsWith('sunohara_')) {
      assert.deepEqual(plan.path.filter(node => node.startsWith('sunohara_') && scenes.includes(node)), [id])
    }
  }
})

test('April 20 game overs cannot bypass the choices leading to forced escape', () => {
  const exit = 'apr20_0800'
  const game = withTarget(exit)
  for (const suffix of '0410 0450 0490 0530 0570 0610 0690 0700 0710 0750 0790'.split(' ')) {
    const start = 'apr20_' + suffix
    assert.ok(!data.targets.some(target => target.id === start), start)
    assert.equal(game.plan(exit, [], { start }).status, 'unavailable', start)
  }
  const plan = game.plan(exit, [], { start: 'apr20_0370' })
  assert.equal(plan.status, 'reachable')
  assert.deepEqual(plan.path.slice(-3), ['apr20_0770', 'apr20_0780', exit])
  assert.deepEqual(plan.choices.map(step => step.choice), [
    'apr20_0390', 'apr20_0430', 'apr20_0460', 'apr20_0500', 'apr20_0540',
    'apr20_0590', 'apr20_0620', 'apr20_0730', 'apr20_0770',
  ])
  assert.ok(plan.choices.every(step => step.kind === 'critical'))
})

test('Fuko True Ending marks key options and keeps their prompts on the path', () => {
  const { status, choices, overlay } = planner.plan('fuuko_1700', [])
  assert.equal(status, 'conditional')
  assert.ok(overlay)
  const decisions = choices.filter(step => step.kind === 'critical' || step.traps.length || step.unresolvedAlternatives)
  assert.ok(overlay.critical.has('apr23_0550'))
  assert.deepEqual(overlay.critical, new Set(decisions.map(step => step.choice)))
  assert.ok(decisions.every(step => overlay.nodes.has(step.menu)))
})

test('a mixed menu marks the chosen option even with a free alternative', () => {
  const { overlay } = planner.plan('misae_0150', [], { start: 'misae_0060' })
  assert.deepEqual(overlay?.critical, new Set(['misae_0130']))
  assert.deepEqual(overlay?.traps, new Set(['misae_0110']))
})

test('plans a personal route and retains its common-day entry, traps and flavor choices', () => {
  const plan = planner.plan('misae_0140', [])
  assert.equal(plan.status, 'conditional')
  assert.equal(plan.path[0], 'apr14_0010')
  const entry = plan.path.indexOf('misae_0010')
  assert.ok(['apr21_0600', 'apr21_0650'].includes(plan.path[entry - 1]))
  assert.equal(plan.path.at(-1), 'misae_0140')
  assert.ok(plan.choices.some(step => step.kind === 'free' && step.free.length))
  const critical = plan.choices.find(step => step.menu === 'misae_0020')
  assert.equal(critical?.kind, 'critical')
  assert.equal(critical?.choice, 'misae_0030')
  assert.ok(critical?.traps.includes('misae_0040'))
  assert.ok(plan.overlay?.trapEdges.has('misae_0020--misae_0040'))
  assert.ok(plan.overlay?.edges.has('misae_0020--misae_0030'))
  assert.equal(planner.plan('misae_0140', [], { start: 'misae_0010' }).status, 'reachable')
  assert.ok(planner.plan('gunfight_0830', []).path.includes('apr15_0130'), 'skipping the courtyard conversation takes the supported false arm')
})

test('Tomoyo cannot skip the courtyard conversation even when alternatives are expensive', () => {
  const step = planner.plan('tomoyo_0470', []).choices.find(step => step.menu === 'apr15_0110')
  assert.equal(step?.choice, 'apr15_0120')
  assert.ok(step.unresolvedAlternatives || step.traps.includes('apr15_0130'))
  assert.notEqual(step.kind, 'free')
  const forced = createPathPlanner({ ...data, nodes: data.nodes.map(node =>
    node.id === 'apr15_0110' ? { ...node, edges: node.edges.filter(edge => edge.to === 'apr15_0130') } : node) })
  assert.equal(forced.plan('tomoyo_0470', []).status, 'unavailable')
})

test('a current After Story card can resolve unknown school history but never bypass unlocks', () => {
  const progress = setOrbCount(unlocked, 8)
  const history = { start: 'after_story_0620' }
  assert.equal(planner.plan('after_story_0630', progress).status, 'blocked')
  assert.equal(planner.plan('after_story_0630', progress, history).status, 'reachable')
  assert.equal(planner.plan('after_story_0630', setOrbCount([], 8), history).status, 'blocked')
})

test('April 24 distinguishes both earlier choices and the skipped menu after a merge', () => {
  const start = 'apr24_0080'
  const plain = withTarget('apr24_0110')
  const skipped = withTarget('apr24_0120')
  const run = (choice?: string | null): RunHistory => choice === undefined ? { start } : { start, current: { apr23_1160: choice } }
  assert.equal(plain.plan('apr24_0110', [], run('apr23_1170')).status, 'reachable')
  assert.equal(plain.plan('apr24_0110', [], run('apr23_1190')).status, 'unavailable')
  assert.equal(plain.plan('apr24_0110', [], run(null)).status, 'unavailable')
  assert.equal(skipped.plan('apr24_0120', [], run('apr23_1170')).status, 'unavailable')
  assert.equal(skipped.plan('apr24_0120', [], run(null)).status, 'reachable')
  assert.equal(skipped.plan('apr24_0120', [], run()).status, 'blocked', 'unknown is not a skipped menu')
})

test('repeated script menus retain separate in-game dates and rounds', () => {
  const pick = (id: string) => data.nodes.find(node => node.id === id)?.pick
  assert.deepEqual(pick('apr18_0590'), ['apr18_0580', 'apr18_0590'])
  assert.deepEqual(pick('apr19_0320'), ['apr19_0300', 'apr19_0320'])
  assert.deepEqual(pick('fuuko_1080'), ['fuuko_1070', 'fuuko_1080'])
  assert.deepEqual(pick('fuuko_1120'), ['fuuko_1110', 'fuuko_1120'])
})

test('conditionRef rejects a paraphrased branch that contradicts its earlier option', () => {
  const positive = withTarget('apr17_0030')
  assert.equal(positive.plan('apr17_0030', [], { start: 'apr17_0020', current: { apr16_0200: 'apr16_0210' } }).status, 'reachable')
  const wrong = positive.plan('apr17_0030', [], { start: 'apr17_0020', current: { apr16_0200: 'apr16_0220' } })
  assert.equal(wrong.status, 'unavailable')
  assert.deepEqual(wrong.path, [])
})

test('unlessChoice and excludedChoices reject a shortcut even when the required option is present', () => {
  const start = 'tomoyo_0680'
  const current = { apr19_0230: 'apr19_0240', apr18_0550: 'apr18_0570' }
  const target = 'tomoyo_0690'
  const planner = withTarget(target)
  assert.equal(planner.plan(target, [], { start, current }).status, 'reachable')
  assert.equal(planner.plan(target, [], { start, current: { ...current, apr18_0550: 'apr18_0560' } }).status, 'unavailable')
  assert.equal(planner.plan(target, [], { start, current: { apr19_0230: 'apr19_0240' } }).status, 'blocked')
})

test('After Story checks every clear flag before its title entry and Akio needs 11 orbs', () => {
  const target = 'after_story_0590'
  for (const flag of AFTER_STORY_CLEAR_FLAGS) {
    const progress = setOrbCount(unlocked.filter(key => key !== plannerClearKey(flag)), 13)
    const result = planner.plan(target, progress)
    assert.equal(result.status, 'blocked')
    assert.deepEqual(result.missing, [{ kind: 'clear', flag, matches: true }])
    assert.deepEqual(result.path, [])
  }
  const below = planner.plan(target, setOrbCount(unlocked, 10))
  assert.equal(below.status, 'blocked')
  assert.deepEqual(below.missing, [{ kind: 'progress', matches: true, requirement: { kind: 'orbs', minimum: 11 } }])
  const enough = planner.plan(target, setOrbCount(unlocked, 11))
  assert.equal(enough.status, 'reachable')
  assert.ok(enough.path.includes('after_story_0470'))
  assert.ok(!enough.path.includes('after_story_0480'))
  assert.ok(enough.conditions.some(check => check.basis === 'counter' && check.modeled))
})

test('True End requires exactly 13 at the birth arc and offers a choice only on repeat', () => {
  const start = 'after_story_1620'
  const target = 'after_story_1740'
  assert.equal(planner.plan(target, setOrbCount(unlocked, 12), { start }).status, 'blocked')
  const progress = setOrbCount(unlocked, 13)
  const first = planner.plan(target, progress, { start })
  assert.equal(first.status, 'reachable')
  assert.ok(first.path.includes('after_story_1660'))
  assert.ok(!first.path.includes('after_story_1690'))
  const repeat = planner.plan(target, [...progress, plannerClearKey(43)], { start })
  const replay = planner.plan(target, setOrbCount(PLANNER_CLEAR_FLAGS.map(plannerClearKey), 13), { start }, true)
  assert.ok(replay.path.includes('after_story_1670'))
  assert.ok(!replay.path.includes('after_story_1660'))
  assert.ok(replay.choices.some(step => step.choice === 'after_story_1690'))
  assert.ok(repeat.path.includes('after_story_1670'))
  assert.ok(repeat.choices.some(step => step.choice === 'after_story_1690' && step.traps.includes('after_story_1700')))
})

test('After Story reads transferred School Life choices independently of the current run', () => {
  const start = 'after_story_0550'
  const progress = setOrbCount(unlocked, 12)
  const target = 'after_story_0630'
  const school = { nagisa_1780: 'nagisa_1790' }
  assert.equal(planner.plan(target, progress, { start, school }).status, 'reachable')
  assert.equal(planner.plan(target, progress, { start, current: school }).status, 'blocked')
  assert.equal(planner.plan(target, progress, { start, school: { nagisa_1780: 'nagisa_1800' } }).status, 'unavailable')
})

test('achievement targets guide an unchecked run and recognize manual or imported completion', () => {
  const achievements = [
    { id: 'fuuko_0850', key: 'Master', slot: 117, choice: 'fuuko_0830' },
    { id: 'tomoyo_0520', key: '64HIT', slot: 118, choice: 'tomoyo_0500' },
  ]
  for (const { id, key, slot, choice } of achievements) {
    const plan = planner.plan(id, [id])
    assert.equal(plan.status, 'conditional', id)
    assert.equal(plan.path.at(-1), id)
    assert.ok(plan.path.includes(choice))
    assert.deepEqual(plan.missing, [])
    assert.ok(plan.conditions.some(check => check.node === id && check.basis === 'eventOutcome' && !check.modeled))
    assert.equal(planner.plan(id, [], { start: id }).status, 'conditional')

    const checked = planner.plan(id, [key])
    assert.equal(checked.status, 'collected')
    assert.deepEqual(checked.path, [])
    const flags = new Array<number>(120).fill(0)
    flags[slot] = 1
    const imported = describeSave(parseSaveBuffer(syntheticGlobal(flags))).import
    assert.equal(planner.plan(id, applySaveImport([], imported)).status, 'collected')
  }
})

test('an achievement marker does not satisfy a downstream event prerequisite', () => {
  const start = 'fuuko_0850'
  const goal = 'fuuko_0860'
  const gate: PersistentGate = { kind: 'progress', matches: true, requirement: { kind: 'event', key: 'Master' } }
  const gated = createPathPlanner({
    ...data,
    targets: [...data.targets, { id: goal, kind: 'ending' }],
    nodes: data.nodes.map(node => node.id === goal ? { ...node, gates: [gate] } : node),
  })
  const blocked = gated.plan(goal, [], { start })
  assert.equal(blocked.status, 'blocked')
  assert.deepEqual(blocked.missing, [gate])
  assert.deepEqual(blocked.path, [])
  assert.deepEqual(gated.plan(goal, ['Master'], { start }).path, [start, goal])
})

test('save reports update confirmed orbs and clears without treating visits or slots as proof', () => {
  const prior = ['apr26_0010', 'nagisa_2010']
  const g = new Array<number>(120).fill(0)
  for (const flag of AFTER_STORY_CLEAR_FLAGS) g[flag] = 1
  g[0] = 11
  const apply = (progress: string[], bytes: Uint8Array) => applySaveImport(progress, describeSave(parseSaveBuffer(bytes)).import)
  const progress = apply(prior, syntheticGlobal(g))
  assert.equal(planner.plan('after_story_0590', progress).status, 'reachable')
  assert.equal(planner.plan('after_story_0590', apply(prior, syntheticSlot(37, 204))).status, 'blocked')
  g[0] = 10
  assert.equal(planner.plan('after_story_0590', apply(progress, syntheticGlobal(g))).status, 'blocked')
  g[0] = 11
  g[1] = 0
  assert.equal(planner.plan('after_story_0590', apply(progress, syntheticGlobal(g))).status, 'blocked')
  assert.equal(planner.plan('tomoyo_0940', progress).status, 'collected')
})

test('replay simulates only the requested first award and preserves other prerequisites', () => {
  const progress = [plannerClearKey(3), plannerClearKey(31), plannerClearKey(13)]
  for (const id of ['tomoyo_0940', 'tomoyo_0930']) {
    assert.equal(planner.plan(id, progress).status, 'collected')
    const replay = planner.plan(id, progress, {}, true)
    assert.ok(replay.status === 'reachable' || replay.status === 'conditional')
    assert.equal(replay.path.at(-1), id)
  }
  const missingMisae = planner.plan('tomoyo_0930', [plannerClearKey(31)], {}, true)
  assert.equal(missingMisae.status, 'blocked')
  assert.deepEqual(missingMisae.missing, [{ kind: 'clear', flag: 13, matches: true }])
  assert.deepEqual(progress, ['clear:3', 'clear:31', 'clear:13'])
})

test('first and repeat awards follow different paths, with prerequisite pivots backed by the catalog', () => {
  const history = { start: 'sunohara_0510', current: { apr20_0210: null } }
  const first = planner.plan('sunohara_0560', [], history)
  const repeat = planner.plan('sunohara_0570', [], history)
  assert.ok(first.path.includes('sunohara_0550'))
  const earned = [plannerClearKey(9)]
  assert.equal(planner.plan('sunohara_0560', earned, history).status, 'blocked')
  assert.deepEqual(planner.plan('sunohara_0560', earned, history, true).path, first.path)
  assert.deepEqual(planner.plan('sunohara_0570', earned, history, true).path, ['sunohara_0510', 'sunohara_0541', 'sunohara_0543', 'sunohara_0570'])
  assert.deepEqual(repeat.missing, [{ kind: 'clear', flag: 9, matches: true }])
  assert.ok(data.targets.some(target => target.id === data.clears[9] && target.kind === 'orb'))
  assert.deepEqual(planner.plan('sunohara_0570', [plannerClearKey(9)], history).path,
    ['sunohara_0510', 'sunohara_0541', 'sunohara_0543', 'sunohara_0570'])
})

test('every ending, light and special event has a plan with its prerequisites', () => {
  const school = {
    nagisa_1780: 'nagisa_1790', apr20_0210: 'apr20_0220', apr22_0180: 'apr22_0190',
    nagisa_0520: 'nagisa_0520', apr22_0310: 'apr22_0320', apr23_1100: 'apr23_1110',
    nagisa_0110: 'nagisa_0120',
  }
  assert.equal(data.targets.length, 48 + 14 + 14)
  for (const { id } of data.targets) {
    const after = planner.sectionOf(id) === 'after-story'
    const progress = after ? [...unlocked] : []
    if (id === 'tomoyo_0930') progress.push(plannerClearKey(13))
    if (id === 'sunohara_0570') progress.push(plannerClearKey(9))
    if (['after_story_1830', 'after_story_1840'].includes(id)) progress.push(plannerClearKey(32))
    const orbs = ['after_story_0560', 'after_story_0590', 'after_story_1740'].includes(id) ? 11 : after ? 8 : 1
    const plan = planner.plan(id, setOrbCount(progress, orbs), { school })
    assert.equal(plan.path.at(-1), id, id + ': ' + plan.status)
  }
})

test('first and repeat clears follow opposite arms at each light gate', () => {
  for (const [gate, award, next] of [
    ['tomoyo_0931', 'tomoyo_0940', 'tomoyo_0950'],
    ['yukine_0581', 'yukine_0590', 'yukine_0620'],
    ['nagisa_1671', 'nagisa_1690', 'nagisa_1710'],
    ['after_story_0541', 'after_story_0560', 'after_story_0590'],
    ['after_story_0621', 'after_story_0630', 'after_story_0640'],
    ['after_story_0961', 'after_story_0970', 'after_story_0980'],
    ['after_story_1751', 'after_story_1760', 'after_story_1770'],
    ['after_story_1811', 'after_story_1830', 'after_story_1831'],
    ['after_story_1831', 'after_story_1840', 'after_story_1850'],
  ]) {
    const flag = data.targets.find(t => t.id === award)!.flag!
    const base = gate.startsWith('after_story') ? unlocked : []
    const run = withTarget(next)
    const first = run.plan(next, base, { start: gate })
    const repeat = run.plan(next, [...base, plannerClearKey(flag)], { start: gate })
    assert.equal(first.path.at(-1), next)
    assert.equal(repeat.path.at(-1), next)
    assert.ok(first.path.includes(award), gate)
    assert.ok(!repeat.path.includes(award), gate)
    assert.notEqual(first.path[1], repeat.path[1], gate)
  }
})

test('the April 23 Kappei branch requires the résumé and room choices and allows a skipped Botan menu', () => {
  const start = 'apr23_0010'
  const yes = withTarget('apr23_0012')
  const no = withTarget('apr23_0013')
  const choices = { apr21_0180: 'apr21_0200', apr22_0600: 'apr22_0610', apr22_0850: 'apr22_0870' }
  for (const [override, matches] of [
    [{}, true], [{ apr22_0600: null }, true], [{ apr22_0600: 'apr22_0620' }, false],
    [{ apr21_0180: null }, false], [{ apr22_0850: 'apr22_0860' }, false],
  ] as const) {
    const run = { start, current: { ...choices, ...override } }
    assert.equal(yes.plan('apr23_0012', [], run).status, matches ? 'reachable' : 'unavailable')
    assert.equal(no.plan('apr23_0013', [], run).status, matches ? 'unavailable' : 'reachable')
  }
})

test('award prerequisites prefer satisfied flags and merge upper-bounded counter arms', () => {
  const twelve = setOrbCount([...unlocked, ...[7, 8, 11, 14].map(plannerClearKey)], 12)
  for (const id of ['after_story_1830', 'after_story_1840']) {
    assert.deepEqual(planner.plan(id, twelve).missing, [{ kind: 'clear', flag: 32, matches: true }])
  }
  assert.equal(planner.wishForFuko(twelve)?.id, 'nagisa_1330')
  assert.equal(planner.wishForFuko([...twelve, 'clear:32']), undefined)
  assert.equal(planner.wishForFuko([...twelve, 'clear:33', 'clear:10']), undefined)
  const lowArm = withTarget('after_story_0480').plan('after_story_0480', twelve, { start: 'after_story_0460' })
  assert.deepEqual(lowArm.missing, [{ kind: 'progress', matches: true, requirement: { kind: 'orbs', maximum: 10 } }])
  const upper = [{ kind: 'progress', matches: true, requirement: { kind: 'orbs', maximum: 12 } }]
  const full = setOrbCount([...unlocked, 'clear:8', 'clear:11'], 13)
  assert.deepEqual(planner.plan('after_story_1860', full).missing, upper)
  const all = setOrbCount([...twelve, 'clear:32', 'clear:33', 'clear:10'], 13)
  for (const id of ['after_story_1760', 'after_story_1830', 'after_story_1840']) {
    assert.deepEqual(planner.plan(id, all, {}, true).missing, upper)
    assert.equal(planner.plan(id, [...all, 'clear:43'], {}, true).status, 'reachable')
  }
  for (const id of ['nagisa_1330', 'nagisa_1360']) {
    assert.deepEqual(planner.plan(id, all).missing, [{ kind: 'clear', flag: 32, matches: false }])
    assert.equal(planner.plan(id, all, {}, true).status, 'conditional')
  }
})

test('school questions distinguish critical choices from reconverging flavor branches', () => {
  const full = setOrbCount(unlocked, 13)
  for (const id of ['after_story_1250', 'after_story_1740', 'after_story_1180', 'after_story_1860']) {
    // At 13 the repeat choice leading to Ushio only exists after the first True Ending.
    const progress = id === 'after_story_1860' ? [...full, 'clear:43'] : full
    const plan = planner.plan(id, progress, { school: {} })
    assert.equal(plan.status, 'reachable', id)
    assert.deepEqual(plan.missing, [])
  }
  const sanae = { kind: 'history', school: true, key: 'nagisa_1780', accepts: ['nagisa_1790'] }
  const yoshino = { kind: 'history', school: true, key: 'apr20_0210', accepts: ['apr20_0220'] }
  assert.deepEqual(planner.plan('after_story_0630', full).missing, [sanae])
  assert.deepEqual(planner.plan('after_story_0970', full).missing, [yoshino])
  assert.deepEqual(planner.plan('after_story_1740', setOrbCount(unlocked, 11)).missing, [sanae, yoshino])
  for (const suffix of ['0580', '1350', '1390', '1420', '1460']) {
    const gate = data.nodes.find(node => node.id === 'after_story_' + suffix)?.gates?.[0]
    assert.ok(gate?.kind === 'history')
    assert.equal(planner.allowsSkip(gate), suffix === '1460')
  }
})

test('bulk school clears preserve manual counts and unrelated progress', () => {
  const sources = new Set(data.targets.flatMap(t => t.kind === 'orb' ? [plannerClearKey(t.flag!)] : []))
  const manual = setOrbCount(['Master'], 13)
  const marked = setSchoolClears(manual, true, sources)
  assert.equal(countOrbs(marked), 13)
  assert.deepEqual(setSchoolClears(marked, false, sources), manual)
  assert.equal(countOrbs(setSchoolClears([], true, sources)), 8)
})

test('Ushio opens Yoshino’s route even without April 20 help', () => {
  const full = setOrbCount(unlocked, 13)
  for (const apr20_0210 of ['apr20_0230', null]) {
    const history = { school: { apr20_0210 } }
    assert.equal(planner.plan('after_story_0970', full, history).status, 'unavailable')
    const plan = planner.plan('after_story_0970', [...full, 'after_story_1860'], history)
    assert.equal(plan.status, 'reachable')
    assert.ok(plan.path.includes('after_story_0650'))
    assert.equal(history.school.apr20_0210, apr20_0210)
  }
})
