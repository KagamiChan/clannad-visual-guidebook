#!/usr/bin/env node
// Browser checks for the local save import, orb counter and chart conditions.
//
//   pnpm build
//   CLANNAD_SAVE_SAMPLES=/path/to/copied/saves node scripts/check-save-browser.ts
//
// The real sample path is optional. Synthetic and invalid-input checks always
// run. No save bytes are written to the repository.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import type { Browser, Locator, Page } from 'playwright-chromium'
import {
  countOrbs,
  describeSave,
  parseSaveBuffer,
} from '../web/src/save.ts'
import type { SaveReport } from '../web/src/save.ts'
import { syntheticGlobal } from './save-fixture.ts'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './siglus/types.ts'

declare global {
  interface Window {
    __arrayBufferCalls: number
  }
}

interface Language {
  code: string
  orbLabel: string
  met: string
}

const LANGS: Language[] = [
  { code: 'zh-CN', orbLabel: '当前光玉数', met: '游玩进度已确认' },
  { code: 'en', orbLabel: 'Current orbs of light', met: 'Confirmed by your progress' },
  { code: 'ja', orbLabel: '現在の光の玉数', met: 'プレイ記録で確認済み' },
]
const FULL_ORBS = Array.from({ length: 13 }, (_, index) => '光玉 ' + (index + 1))

function isSubset(required: readonly string[], actual: readonly string[]): boolean {
  return required.every((key) => actual.includes(key))
}

async function readProgress(page: Page): Promise<string[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]') as string[])
}

async function seedProgress(page: Page, keys: string[]): Promise<void> {
  await page.evaluate((value) => {
    sessionStorage.setItem('__progress_seed', JSON.stringify(value))
  }, keys)
  await page.reload()
  await page.waitForFunction((expected) => {
    const saved = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
    return expected.every((key) => saved.includes(key))
  }, keys)
}

async function openProgress(page: Page): Promise<void> {
  if ((await page.locator('.drawer .orb-count input').count()) === 0) {
    await page.locator('.progress-btn').click()
  }
  await page.locator('.drawer .orb-count input').waitFor()
}

async function closeDrawer(page: Page): Promise<void> {
  const close = page.locator('.drawer .close')
  if (await close.count()) await close.click()
}

async function waitOrbValue(page: Page, value: number): Promise<void> {
  await page.waitForFunction(
    (expected) => document.querySelector<HTMLInputElement>('.orb-count input')?.value === String(expected),
    value,
  )
}

async function gotoSection(
  page: Page,
  baseUrl: string,
  sectionId: string,
  lang: Language,
  orbs: number,
  node = '',
): Promise<void> {
  await page.goto(baseUrl + '/guide/' + sectionId + (node ? '?node=' + node : ''), {
    waitUntil: 'load',
  })
  await page.locator('.node').first().waitFor({ timeout: 20000 })
  await openProgress(page)
  assert.equal(
    await page.getByLabel(lang.orbLabel, { exact: true }).count(),
    1,
    `localized orb control in ${lang.code}`,
  )
  await waitOrbValue(page, orbs)
  await closeDrawer(page)
}

async function assertNodeMet(
  page: Page,
  nodeId: string,
  expected: boolean,
  metLabel: string,
): Promise<void> {
  const node = page.locator(`.node[data-node="${nodeId}"]`)
  await node.waitFor()
  await page.waitForFunction(
    ({ id, value }) =>
      document.querySelector(`.node[data-node="${id}"]`)?.getAttribute('data-met') === value,
    { id: nodeId, value: expected ? 'true' : null },
  )
  if (expected) {
    assert.equal(
      await node.locator('.node-met-mark').getAttribute('aria-label'),
      metLabel,
      `localized met indicator on ${nodeId}`,
    )
  } else {
    assert.equal(await node.locator('.node-met-mark').count(), 0)
  }
}

async function assertFacts(result: Locator, report: SaveReport): Promise<void> {
  for (const fact of report.facts) {
    assert.equal(
      await result.locator(`[data-fact="${fact.key}"]`).getAttribute('data-value'),
      fact.value,
      `verified ${fact.key} value`,
    )
  }
}

async function instrumentArrayBuffer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer
    window.__arrayBufferCalls = 0
    File.prototype.arrayBuffer = function arrayBuffer() {
      window.__arrayBufferCalls += 1
      return original.call(this)
    }
  })
}

let worker: LocalWorker | undefined
let browser: Browser | undefined
try {
  worker = await startLocalWorker()
  const ssr = await fetch(worker.baseUrl + '/guide/after-story/main', {
    headers: { Cookie: 'clannad:lang=en' },
  }).then((response) => response.text())
  assert.ok(ssr.includes('data-node="p64_box_3_0"'), 'SSR chart has the P64 condition')
  assert.ok(!ssr.includes('data-met="true"'), 'SSR starts without browser progress')

  browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  await context.addInitScript(() => {
    const seed = sessionStorage.getItem('__progress_seed')
    if (seed !== null) {
      localStorage.setItem('clannad:progress', seed)
      sessionStorage.removeItem('__progress_seed')
    }
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(error.message))

  await page.goto(worker.baseUrl + '/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  const manual = ['p23_box_10_0', ...FULL_ORBS, 'Master', '64HIT', 'FakeGF']
  await seedProgress(page, manual)

  // Manual progress reaches the chart in all three languages after hydration.
  for (const lang of LANGS) {
    await context.addCookies([{ name: 'clannad:lang', value: lang.code, url: worker.baseUrl }])
    await page.reload()
    await page.locator('.node').first().waitFor()
    await gotoSection(page, worker.baseUrl, 'after-story/main', lang, 13)
    await assertNodeMet(page, 'p64_box_3_0', true, lang.met)
    await assertNodeMet(page, 'p67_box_1_0', true, lang.met)
    await gotoSection(page, worker.baseUrl, 'events/fuko-master', lang, 13, 'p50_box_22_0')
    await assertNodeMet(page, 'p50_box_22_0', true, lang.met)
    await gotoSection(page, worker.baseUrl, 'events/64hit', lang, 13)
    await assertNodeMet(page, 'p30_box_0_0', true, lang.met)
  }

  // File picker: invalid .sav reads bytes; a wrong extension is rejected first.
  const fileTestManual = ['p23_box_10_0', ...FULL_ORBS, 'FakeGF']
  await context.addCookies([{ name: 'clannad:lang', value: 'en', url: worker.baseUrl }])
  await page.goto(worker.baseUrl + '/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  await seedProgress(page, fileTestManual)
  await openProgress(page)
  const fileInput = page.locator('.save-import input[type=file]')
  assert.equal(await fileInput.getAttribute('accept'), '.sav')
  await instrumentArrayBuffer(page)

  await fileInput.setInputFiles({
    name: 'broken.sav',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a CLANNAD save'),
  })
  await page.locator('.save-error').waitFor()
  await page.waitForFunction(() => window.__arrayBufferCalls > 0)
  assert.deepEqual(await readProgress(page), fileTestManual, 'invalid .sav changes nothing')

  await page.reload()
  await page.locator('.node').first().waitFor()
  await openProgress(page)
  await instrumentArrayBuffer(page)
  const wrong = page.locator('.save-import input[type=file]')
  assert.equal(await page.locator('.save-error').count(), 0)
  await wrong.setInputFiles({
    name: 'global.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a save extension'),
  })
  await page.locator('.save-error').waitFor()
  assert.equal(
    await page.evaluate(() => window.__arrayBufferCalls),
    0,
    'wrong extension is rejected before File.arrayBuffer',
  )
  assert.deepEqual(await readProgress(page), fileTestManual, 'wrong extension changes nothing')

  // A verified current count replaces the manual total, including lowering it.
  await page.reload()
  await page.locator('.node').first().waitFor()
  await openProgress(page)
  const lowerG = new Array(120).fill(0)
  lowerG[0] = 4
  lowerG[22] = 1
  lowerG[118] = 1
  const lowerBytes = syntheticGlobal(lowerG)
  const lowerReport = describeSave(parseSaveBuffer(lowerBytes))
  await page.locator('.save-import input[type=file]').setInputFiles({
    name: 'lower.sav',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(lowerBytes),
  })
  const lowerResult = page.locator('.save-result[data-kind="global"][data-file="lower.sav"]')
  await lowerResult.waitFor()
  await assertFacts(lowerResult, lowerReport)
  await waitOrbValue(page, 4)
  const afterLower = await readProgress(page)
  assert.equal(countOrbs(afterLower), 4, 'lower verified count replaces the total')
  assert.ok(isSubset(['p23_box_10_0', 'FakeGF', 'Master', '64HIT'], afterLower))
  assert.equal(countOrbs(afterLower), lowerReport.import.orbs)
  await closeDrawer(page)

  await gotoSection(page, worker.baseUrl, 'after-story/main', LANGS[1], 4)
  await assertNodeMet(page, 'p64_box_3_0', false, LANGS[1].met)
  await assertNodeMet(page, 'p67_box_1_0', false, LANGS[1].met)

  // The two verified orb thresholds change the chart independently.
  await openProgress(page)
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('11')
  await waitOrbValue(page, 11)
  await closeDrawer(page)
  await assertNodeMet(page, 'p64_box_3_0', true, LANGS[1].met)
  await assertNodeMet(page, 'p67_box_1_0', false, LANGS[1].met)

  await openProgress(page)
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('13')
  await waitOrbValue(page, 13)
  await closeDrawer(page)
  await assertNodeMet(page, 'p64_box_3_0', true, LANGS[1].met)
  await assertNodeMet(page, 'p67_box_1_0', true, LANGS[1].met)

  // Imported events use the same chart outcomes as manual checks.
  await gotoSection(page, worker.baseUrl, 'events/fuko-master', LANGS[1], 13, 'p50_box_22_0')
  await assertNodeMet(page, 'p50_box_22_0', true, LANGS[1].met)
  await gotoSection(page, worker.baseUrl, 'events/64hit', LANGS[1], 13)
  await assertNodeMet(page, 'p30_box_0_0', true, LANGS[1].met)

  // A real copied global.sav sets the exact current count and keeps events.
  const samples = process.env.CLANNAD_SAVE_SAMPLES
  if (samples) {
    const globalPath = path.join(samples, 'global.sav')
    const globalReport = describeSave(
      parseSaveBuffer(new Uint8Array(fs.readFileSync(globalPath))),
    )
    await openProgress(page)
    const beforeGlobal = await readProgress(page)
    await page.locator('.save-import input[type=file]').setInputFiles(globalPath)
    const globalResult = page.locator(
      `.save-result[data-kind="global"][data-file="${path.basename(globalPath)}"]`,
    )
    await globalResult.waitFor()
    await assertFacts(globalResult, globalReport)
    if (globalReport.import.orbs !== undefined) {
      await waitOrbValue(page, globalReport.import.orbs)
    }
    const afterGlobal = await readProgress(page)
    const currentOrbs = countOrbs(afterGlobal)
    if (globalReport.import.orbs !== undefined) {
      assert.equal(currentOrbs, globalReport.import.orbs)
    } else {
      assert.equal(
        currentOrbs,
        countOrbs(beforeGlobal),
        'an unknown global orb count keeps the current count',
      )
    }
    assert.ok(
      isSubset(
        beforeGlobal.filter((key) => !key.startsWith('光玉 ')),
        afterGlobal,
      ),
      'global import keeps visited and manual event marks',
    )
    await closeDrawer(page)
    await gotoSection(page, worker.baseUrl, 'after-story/main', LANGS[1], currentOrbs)
    await assertNodeMet(page, 'p64_box_3_0', currentOrbs >= 11, LANGS[1].met)
    await assertNodeMet(page, 'p67_box_1_0', currentOrbs === 13, LANGS[1].met)
  }

  assert.deepEqual(errors, [])
  assert.ok(
    (await readProgress(page)).includes('p23_box_10_0') ||
      (await readProgress(page)).includes('FakeGF'),
    'visited/event progress survives imports',
  )
  console.log(
    'Save browser check passed: wrong extension and invalid .sav, exact lower/zero counts, ' +
      'two orb thresholds, manual/imported event outcomes, three locales, hydration, and ' +
      (samples ? 'real global.sav regression.' : 'synthetic regression.'),
  )
} finally {
  await browser?.close()
  worker?.stop()
}
