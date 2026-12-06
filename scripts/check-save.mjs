#!/usr/bin/env node
// Save-import checks. The parser is browser code with no DOM dependency.
//
//   CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save.mjs
//
// The sample directory is optional. It is never read from the game directory
// and no save bytes are written to this repository.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  applySaveImport,
  describeSave,
  parseSaveBuffer,
  SaveFormatError,
} from '../web/src/save.ts'

assert.throws(() => parseSaveBuffer(new Uint8Array([1, 2, 3])), SaveFormatError, 'invalid input')
assert.throws(
  () => parseSaveBuffer(new TextEncoder().encode('not a CLANNAD save')),
  SaveFormatError,
  'unsupported input',
)

const existing = ['p23_box_10_0', '光玉 5', '光玉 13', 'Master', 'FakeGF']
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, orbs: 2, events: ['64HIT'] }),
  ['p23_box_10_0', '光玉 5', '光玉 13', 'Master', 'FakeGF', '64HIT'],
  'a save matching the manual orb total adds no orbs and keeps every key',
)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, orbs: 3, events: [] }),
  ['p23_box_10_0', '光玉 5', '光玉 13', 'Master', 'FakeGF', '光玉 1'],
  'a save with one more orb fills exactly one missing slot',
)

const syntheticG = new Array(120).fill(0)
syntheticG[0] = 3
syntheticG[22] = 1
syntheticG[118] = 1
const syntheticReport = describeSave({ kind: 'global', G: syntheticG })
assert.deepEqual(
  syntheticReport.import,
  { inspectOnly: false, orbs: 3, events: ['Master', '64HIT'] },
  'positive flags are extracted from synthetic G data',
)
assert.deepEqual(
  syntheticReport.facts,
  [
    { key: 'orbs', value: '3' },
    { key: 'master', value: 'true' },
    { key: 'hit64', value: 'true' },
  ],
  'synthetic G values are reported as facts',
)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: false, events: [] }),
  existing,
  'an unknown orb count leaves orbs untouched',
)
assert.deepEqual(
  applySaveImport(existing, { inspectOnly: true, events: [] }),
  existing,
  'inspection-only saves leave progress untouched',
)

const samples = process.env.CLANNAD_SAVE_SAMPLES
if (!samples) {
  console.log('Synthetic save checks passed. Set CLANNAD_SAVE_SAMPLES to test copied samples.')
} else {
  const globalPath = path.join(samples, 'global.sav')
  const global = parseSaveBuffer(new Uint8Array(fs.readFileSync(globalPath)))
  assert.equal(global.kind, 'global')
  const globalReport = describeSave(global)
  assert.equal(globalReport.kind, 'global')
  assert.ok(globalReport.facts.some((fact) => fact.key === 'orbs'))
  assert.ok(globalReport.facts.some((fact) => fact.key === 'master'))
  assert.ok(globalReport.facts.some((fact) => fact.key === 'hit64'))

  const slotPath = path.join(samples, '0000.sav')
  const slot = parseSaveBuffer(new Uint8Array(fs.readFileSync(slotPath)))
  assert.equal(slot.kind, 'slot')
  assert.ok(slot.savedAt.year >= 1970)
  assert.ok(slot.title.length > 0)
  assert.ok(slot.scene.length > 0)
  const slotReport = describeSave(slot)
  assert.equal(slotReport.import.inspectOnly, true)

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
