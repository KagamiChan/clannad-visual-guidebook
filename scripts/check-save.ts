#!/usr/bin/env node
// Save-import checks. The parser is browser code with no DOM dependency.
//
//   CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save.ts
//
// The sample directory is optional. It is never read from the game directory
// and no save bytes are written to this repository.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  applySaveImport,
  countOrbs,
  describeSave,
  PLANNER_CLEAR_FLAGS,
  plannerClearKey,
  isSaveFileName,
  isFreshSave,
  parseSaveBuffer,
  SaveFormatError,
  setOrbCount,
  summarizeSaveSync,
  toggleProgressMark,
} from '../web/src/save.ts'
import type { NeutralSection } from '../web/src/types.ts'
import { syntheticGlobal, syntheticSlot } from './save-fixture.ts'

assert.throws(() => parseSaveBuffer(new Uint8Array([1, 2, 3])), SaveFormatError, 'invalid input')
assert.throws(
  () => parseSaveBuffer(new TextEncoder().encode('not a CLANNAD save')),
  SaveFormatError,
  'unsupported input',
)

const existing = ['apr26_0010', '光玉 5', '光玉 13', 'Master', 'FakeGF']
assert.equal(countOrbs(existing), 2, 'orb keys represent the current count')
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, orbs: 2, events: ['64HIT'] }),
  ['apr26_0010', 'Master', 'FakeGF', '光玉 1', '光玉 2', '64HIT'],
  'a confirmed count is normalized to the same total and events are added',
)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, orbs: 3, events: [] }),
  ['apr26_0010', 'Master', 'FakeGF', '光玉 1', '光玉 2', '光玉 3'],
  'a confirmed count replaces the current total',
)
const fullOrbs = Array.from({ length: 13 }, (_, index) => '光玉 ' + (index + 1))
assert.deepEqual(
  applySaveImport(fullOrbs, { inspectOnly: false, orbs: 4, events: [] }),
  fullOrbs.slice(0, 4),
  'a lower confirmed count removes spent orbs',
)
assert.deepEqual(
  applySaveImport(fullOrbs, { inspectOnly: false, orbs: 0, events: [] }),
  [],
  'a confirmed zero count clears the orb control',
)
assert.deepEqual(
  setOrbCount(existing, 13),
  ['apr26_0010', 'Master', 'FakeGF', ...fullOrbs],
  'manual adjustment keeps visited and event keys',
)
const sources = new Set([3, 4, 5, 7, 8, 9, 10, 11, 12, 14, 15, 30, 31, 33].map(plannerClearKey))
const toggle = (progress: string[], flag: number) => toggleProgressMark(progress, plannerClearKey(flag), sources)
const spentAtZero = toggle([], 32)
assert.equal(countOrbs(spentAtZero), 0)
assert.deepEqual(toggle(spentAtZero, 32), [], 'undoing a spend at zero cannot grant an orb')
const thirteen = setOrbCount([...sources].slice(0, 13), 13)
const fourteen = toggle(thirteen, 33)
assert.ok(fourteen.includes('clear:33'))
assert.equal(countOrbs(fourteen), 13)
assert.deepEqual(toggle(fourteen, 33), thirteen, 'undoing the fourteenth source keeps all thirteen held orbs')
assert.equal(countOrbs(toggle(fourteen, 32)), 13, 'fourteen sources minus one spend still yields thirteen')
const adjusted = setOrbCount(['Master'], 5)
const retrospective = toggle(adjusted, 3)
assert.equal(countOrbs(retrospective), 5, 'recording an earlier award preserves a manually entered count')
assert.ok(retrospective.includes('clear:3'))
assert.deepEqual(toggle(retrospective, 3), adjusted)
assert.equal(isSaveFileName('global.sav'), true)
assert.equal(isSaveFileName('0000.SAV'), true)
assert.equal(isSaveFileName('global.sav.txt'), false)
assert.equal(isSaveFileName('global'), false)

const syntheticG = new Array(120).fill(0)
syntheticG[0] = 3
syntheticG[22] = 1
syntheticG[118] = 1
syntheticG[13] = 1
const syntheticSave = parseSaveBuffer(syntheticGlobal(syntheticG))
assert.equal(syntheticSave.kind, 'global')
assert.deepEqual(
  syntheticSave.G.slice(0, syntheticG.length),
  syntheticG,
  'synthetic global bytes decode to exact G values',
)
const syntheticReport = describeSave(syntheticSave)
assert.deepEqual(
  syntheticReport.import,
  {
    inspectOnly: false, orbs: 3, events: ['Master', '64HIT'],
    clears: PLANNER_CLEAR_FLAGS.map(flag => ({ flag, cleared: flag === 13 })),
  },
  'positive flags are extracted from decoded G data',
)
assert.deepEqual(
  syntheticReport.facts,
  [
    { key: 'orbs', value: '3' },
    { key: 'master', value: 'true' },
    { key: 'hit64', value: 'true' },
  ],
  'decoded G values are reported as facts',
)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, events: [] }),
  existing,
  'an unknown orb count leaves orbs untouched',
)
const zeroReport = describeSave(
  parseSaveBuffer(syntheticGlobal(new Array(120).fill(0))),
)
assert.deepEqual(
  zeroReport.import,
  { inspectOnly: false, orbs: 0, events: [], clears: PLANNER_CLEAR_FLAGS.map(flag => ({ flag, cleared: false })) },
  'a verified zero is reported as a count, not as unknown',
)
assert.deepEqual(
  applySaveImport([...fullOrbs, plannerClearKey(13)], zeroReport.import),
  [],
  'a verified zero import clears the current count',
)
const overlapping = syntheticGlobal([9])
overlapping[66] ^= 1
assert.throws(() => parseSaveBuffer(overlapping), SaveFormatError)
assert.equal(countOrbs([...Array(13).fill('光玉 1'), 'orb:1', 'orb:2', '光玉 01', '光玉 14', 'orb:0', '光玉 x']), 2)
assert.ok(isFreshSave(zeroReport))
for (const values of [[], [99], [0]]) {
  const report = describeSave(parseSaveBuffer(syntheticGlobal(values)))
  assert.equal(isFreshSave(report), false)
  assert.deepEqual(report.facts.map(fact => fact.value), [values[0] === 0 ? '0' : '—', '—', '—'])
  const before = [...existing, 'clear:13']
  const sync = summarizeSaveSync(before, applySaveImport(before, report.import), report.import)
  assert.equal(sync.orbsAfter, values[0] === 0 ? 0 : undefined)
  assert.equal(sync.schoolClearsCount, undefined)
  assert.equal(sync.clearedTotal, undefined)
  assert.equal(sync.clearsChanged, false)
}
const blankSync = summarizeSaveSync([], applySaveImport([], zeroReport.import), zeroReport.import)
assert.equal(blankSync.anyChange, false, 'blank global.sav onto empty progress reports no changes')
assert.equal(blankSync.clearedTotal, 0, 'blank global.sav has zero cleared flags')
assert.equal(blankSync.clearsChanged, false, 'blank global.sav does not claim clears changed')
const populatedAfter = applySaveImport([], syntheticReport.import)
const populatedSync = summarizeSaveSync([], populatedAfter, syntheticReport.import)
assert.equal(populatedSync.anyChange, true, 'populated global.sav reports changes')
assert.equal(populatedSync.clearedTotal, 1, 'populated global.sav counts verified clears')
assert.equal(populatedSync.clearsChanged, true, 'populated global.sav marks clears changed')
assert.equal(populatedSync.orbsChanged, true, 'populated global.sav marks orbs changed')
const resetSync = summarizeSaveSync(populatedAfter, applySaveImport(populatedAfter, zeroReport.import), zeroReport.import)
assert.equal(resetSync.clearsChanged, true, 'zeroing prior clears marks clears changed')
assert.equal(resetSync.clearedTotal, 0)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: true, events: [] }),
  existing,
  'inspection-only saves leave progress untouched',
)

const slotBytes = syntheticSlot()
const otherSlotBytes = syntheticSlot(37, 204)
assert.notDeepEqual(slotBytes, otherSlotBytes, 'the opaque slot and stream bytes differ')
const slotInspection = {
  kind: 'slot',
  facts: [
    { key: 'savedAt', value: '2026-12-11 16:15' },
    { key: 'title', value: 'Synthetic checkpoint' },
    { key: 'scene', value: 'seen2424' },
  ],
  import: { inspectOnly: true, events: [] },
}
for (const bytes of [slotBytes, otherSlotBytes]) {
  const report = describeSave(parseSaveBuffer(bytes))
  assert.deepEqual(report, slotInspection, 'reported metadata does not recover route state')
  assert.deepEqual(applySaveImport(existing, report.import), existing, 'slot inspection changes no progress')
}

const rewardNodes = ['tomoyo', 'fuuko'].flatMap((section) => {
  const data: NeutralSection = JSON.parse(fs.readFileSync(`data/sections/${section}.json`, 'utf8'))
  return data.nodes
})
const eventKeys = rewardNodes.flatMap(({ progressRequirement }) =>
  progressRequirement?.kind === 'event' ? [progressRequirement.key] : [],
)
assert.deepEqual(eventKeys.sort(), [...syntheticReport.import.events].sort())

const samples = process.env.CLANNAD_SAVE_SAMPLES
if (!samples) {
  console.log('Synthetic save checks passed. Set CLANNAD_SAVE_SAMPLES to test copied samples.')
} else {
  const globalPath = path.join(samples, 'global.sav')
  const global = parseSaveBuffer(new Uint8Array(fs.readFileSync(globalPath)))
  assert.equal(global.kind, 'global')
  const globalReport = describeSave(global)
  assert.equal(globalReport.kind, 'global')
  const orbCount =
    Number.isInteger(global.G[0]) && global.G[0] >= 0 && global.G[0] <= 13
      ? global.G[0]
      : undefined
  const master = global.G[22] === 1 || global.G[117] === 1
  const hit64 = global.G[118] === 1
  assert.deepEqual(
    globalReport.facts,
    [
      { key: 'orbs', value: orbCount === undefined ? '—' : String(orbCount) },
      { key: 'master', value: String(master) },
      { key: 'hit64', value: String(hit64) },
    ],
    'the copied global report matches its decoded G values',
  )
  assert.deepEqual(
    globalReport.import,
    {
      inspectOnly: false,
      orbs: orbCount,
      events: [...(master ? ['Master'] : []), ...(hit64 ? ['64HIT'] : [])],
      clears: PLANNER_CLEAR_FLAGS.filter(flag => global.G[flag] === 0 || global.G[flag] === 1)
        .map(flag => ({ flag, cleared: global.G[flag] === 1 })),
    },
    'the copied global import matches its decoded G values',
  )
  if (globalReport.import.orbs !== undefined) {
    assert.equal(
      countOrbs(applySaveImport(fullOrbs, globalReport.import)),
      globalReport.import.orbs,
      'the copied global sets the exact current orb count',
    )
  }

  const slotPath = path.join(samples, '0000.sav')
  const slot = parseSaveBuffer(new Uint8Array(fs.readFileSync(slotPath)))
  assert.equal(slot.kind, 'slot')
  assert.ok(slot.savedAt.year >= 1970)
  assert.equal(typeof slot.title, 'string')
  assert.equal(typeof slot.scene, 'string')
  const slotReport = describeSave(slot)
  assert.equal(slotReport.import.inspectOnly, true)
  assert.deepEqual(
    slotReport.facts.map((fact) => fact.key),
    ['savedAt', 'title', 'scene'],
  )
  assert.match(slotReport.facts[0].value, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(slotReport.facts[1].value, slot.title || '—')
  assert.equal(slotReport.facts[2].value, slot.scene || '—')

  const readPath = path.join(samples, 'read.sav')
  if (fs.existsSync(readPath)) {
    assert.throws(
      () => parseSaveBuffer(new Uint8Array(fs.readFileSync(readPath))),
      SaveFormatError,
      'read.sav is not guide progress',
    )
  }

  console.log(
    'Copied sample checks passed: global.sav, 0000.sav, and read.sav rejection. ' +
      `Global report: ${JSON.stringify(globalReport.facts)}. Slot: ${slot.title} / ${slot.scene}.`,
  )
}
