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
import { startLocalWorker } from './local-worker.mjs'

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
    await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')),
    initial,
    'invalid save must not change progress',
  )

  const samples = process.env.CLANNAD_SAVE_SAMPLES
  if (samples) {
    await input.setInputFiles(path.join(samples, 'global.sav'))
    await page.locator('.save-result').waitFor()
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')),
      initial,
      'global save import keeps existing manual progress',
    )

    const slot = path.join(samples, '0000.sav')
    if (fs.existsSync(slot)) {
      await input.setInputFiles(slot)
      await page.waitForFunction(() =>
        document.querySelector('.save-result')?.textContent?.includes('seen0414'),
      )
      assert.deepEqual(
        await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')),
        initial,
        'slot import is inspection-only',
      )
    }
  }

  assert.deepEqual(errors, [])
  console.log('Save import browser check passed: invalid input, sample import, and progress survival.')
} finally {
  await browser?.close()
  worker?.stop()
}
