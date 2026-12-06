#!/usr/bin/env node
// Tiny browser check for the local save import.
//
//   pnpm build
//   CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save-browser.mjs
//
// The real sample path is optional. The invalid-input check always runs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import {
  applySaveImport,
  describeSave,
  parseSaveBuffer,
} from '../web/src/save.ts'
import { startLocalWorker } from './local-worker.mjs'

function isSubset(required, actual) {
  return required.every((key) => actual.includes(key))
}

async function readProgress(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]'))
}

async function assertFacts(result, report) {
  for (const fact of report.facts) {
    assert.equal(
      await result.locator(`[data-fact="${fact.key}"]`).getAttribute('data-value'),
      fact.value,
      `verified ${fact.key} value`,
    )
  }
}

let worker
let browser
try {
  worker = await startLocalWorker()
  browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto(worker.baseUrl + '/guide/public/12')
  await page.locator('.node').first().waitFor()
  const initial = ['p23_box_10_0', '光玉 5', '光玉 13', 'Master', 'FakeGF']
  await page.evaluate((value) => {
    localStorage.setItem('clannad:progress', JSON.stringify(value))
  }, initial)
  await page.reload()
  await page.locator('.node').first().waitFor()
  await page.locator('.progress-btn').click()

  const input = page.locator('.save-import input[type=file]')
  await input.setInputFiles({
    name: 'broken.sav',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a CLANNAD save'),
  })
  await page.locator('.save-error').waitFor()
  assert.ok((await page.locator('.save-error').innerText()).length > 0)
  assert.deepEqual(
    await readProgress(page),
    initial,
    'invalid save must not change progress',
  )

  const samples = process.env.CLANNAD_SAVE_SAMPLES
  if (samples) {
    const globalPath = path.join(samples, 'global.sav')
    const globalReport = describeSave(
      parseSaveBuffer(new Uint8Array(fs.readFileSync(globalPath))),
    )
    const expectedGlobal = applySaveImport(initial, globalReport.import)
    const globalName = path.basename(globalPath)
    await input.setInputFiles(globalPath)
    const globalResult = page.locator(
      `.save-result[data-kind="global"][data-file="${globalName}"]`,
    )
    await globalResult.waitFor()
    await assertFacts(globalResult, globalReport)

    const afterGlobal = await readProgress(page)
    assert.ok(isSubset(initial, afterGlobal), 'global import keeps every original mark')
    assert.deepEqual(afterGlobal, expectedGlobal, 'global storage matches verified input')
    const added = expectedGlobal.filter((key) => !initial.includes(key))
    if (added.length) assert.ok(added.every((key) => afterGlobal.includes(key)))

    const postGlobal = [...afterGlobal]
    const slotPath = path.join(samples, '0000.sav')
    if (fs.existsSync(slotPath)) {
      const slotReport = describeSave(
        parseSaveBuffer(new Uint8Array(fs.readFileSync(slotPath))),
      )
      const slotName = path.basename(slotPath)
      await input.setInputFiles(slotPath)
      const slotResult = page.locator(
        `.save-result[data-kind="slot"][data-file="${slotName}"]`,
      )
      await slotResult.waitFor()
      await assertFacts(slotResult, slotReport)

      const afterSlot = await readProgress(page)
      assert.ok(isSubset(initial, afterSlot), 'slot import keeps every original mark')
      assert.deepEqual(afterSlot, postGlobal, 'slot import leaves post-global state unchanged')
    }
  }

  assert.deepEqual(errors, [])
  console.log('Save import browser check passed: invalid input, verified sample facts, and progress survival.')
} finally {
  await browser?.close()
  worker?.stop()
}
