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

const TPC = Uint8Array.from(
  Buffer.from(
    '8be55dc3a1e030440085c074095f5e33c05b8be55dc38b450c85c075148b55ec83c220526a00e8f528010083c40889450c8b45e46a006a005053ff1534b143008b451085c074058b4dec89088a45f084c07578a1e03044008b7de88b750c85c075448b1dd0b0430085ff763781ff000004006a0076438b45f88d55fc5268000004005650ff152cb143006a05ffd3a1e030440081ef0000040081c60000040085c074c58b5df853e8f4fbffff8b450c83c4045f5e5b8be55dc38b55f88d4dfc51575652ff152cb14300ebd88b45e883c020506a00e8472801008b7de88945f48bf0a1e030440083c40885c075568b1dd0b0430085ff764981ff000004006a0076',
    'hex',
  ),
)

function concat(parts) {
  const size = parts.reduce((total, part) => total + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function i32(value) {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setInt32(0, value, true)
  return out
}

function u32(value) {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value, true)
  return out
}

function fixedList(values, start) {
  const out = new Uint8Array(8 + values.length * 4)
  const view = new DataView(out.buffer)
  view.setInt32(0, start + out.length, true)
  view.setInt32(4, values.length, true)
  values.forEach((value, index) => view.setInt32(8 + index * 4, value, true))
  return out
}

function emptyStringList(start) {
  return concat([i32(start + 8), i32(0)])
}

function literalLzss(data) {
  const header = new Uint8Array(8)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0, true)
  view.setUint32(4, data.length, true)
  const out = [header]
  for (let offset = 0; offset < data.length; offset += 8) {
    const chunk = data.subarray(offset, offset + 8)
    const flags = new Uint8Array(1 + chunk.length)
    flags[0] = (1 << chunk.length) - 1
    flags.set(chunk, 1)
    out.push(flags)
  }
  return concat(out)
}

function syntheticGlobal(G) {
  const leading64 = new Uint8Array(8).fill(0xff)
  leading64[7] = 0x7f
  const gStart = 8
  const zStart = gStart + 8 + G.length * 4
  const messageStart = zStart + 8
  const nameStart = messageStart + 8
  const cgStart = nameStart + 8 + 4
  const payload = concat([
    leading64,
    fixedList(G, gStart),
    fixedList([], zStart),
    emptyStringList(messageStart),
    emptyStringList(nameStart),
    u32(0),
    fixedList([], cgStart),
    u32(0),
  ])
  const packed = literalLzss(payload).map((byte, index) => byte ^ TPC[index % TPC.length])
  const header = new Uint8Array(12)
  const view = new DataView(header.buffer)
  view.setInt32(0, 2, true)
  view.setInt32(4, 0, true)
  view.setInt32(8, packed.length, true)
  return concat([header, packed])
}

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
  { inspectOnly: false, orbs: 3, events: ['Master', '64HIT'] },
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
    },
    'the copied global import matches its decoded G values',
  )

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
