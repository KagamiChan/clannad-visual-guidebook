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
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import type { Browser, Locator, Page } from 'playwright-chromium'
import {
  AFTER_STORY_CLEAR_FLAGS,
  countOrbs,
  describeSave,
  parseSaveBuffer,
} from '../web/src/save.ts'
import type { SaveReport } from '../web/src/save.ts'
import { syntheticGlobal, syntheticSlot } from './save-fixture.ts'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'
import { saveOfflineGuide } from './check-pwa-browser.ts'

declare global {
  interface Window {
    __arrayBufferCalls: number
    releaseSaveRead: () => void
  }
}

interface Language {
  prefix: 'zh' | 'en' | 'ja'
  orbLabel: string
  met: string
}

const LANGS: Language[] = [
  { prefix: 'zh', orbLabel: '当前光玉数', met: '游玩进度已确认' },
  { prefix: 'en', orbLabel: 'Current Light Orbs', met: 'Confirmed by your progress' },
  { prefix: 'ja', orbLabel: '現在の光の玉の数', met: 'プレイ記録で確認済み' },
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

async function openCompanionTab(page: Page, tab: 'plan' | 'progress'): Promise<void> {
  if ((await page.locator('.drawer .companion-panel').count()) === 0) {
    await page.locator('.companion-btn').click()
    await page.locator('.drawer .companion-panel').waitFor()
  }
  const tabBtn = page.locator(`[data-companion-tab="${tab}"]`)
  if ((await tabBtn.getAttribute('aria-selected')) !== 'true') {
    await tabBtn.click()
  }
}

async function openProgress(page: Page): Promise<void> {
  await openCompanionTab(page, 'progress')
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
  await page.goto(baseUrl + '/' + lang.prefix + '/guide/' + sectionId + (node ? '?node=' + node : ''), {
    waitUntil: 'load',
  })
  await page.locator('.node').first().waitFor({ timeout: 20000 })
  await openProgress(page)
  assert.equal(
    await page.getByLabel(lang.orbLabel, { exact: true }).count(),
    1,
    `localized orb control in ${lang.prefix}`,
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

async function checkFolder(browser: Browser, url: string) {
  const root = await mkdtemp(path.join(tmpdir(), 'clannad-folder-'))
  const dir = path.join(root, 'CLANNAD')
  const saves = path.join(dir, 'savedata')
  const page = await browser.newPage({ viewport: { width: 1400, height: 1120 }, reducedMotion: 'reduce' })
  try {
    fs.mkdirSync(saves, { recursive: true })
    fs.writeFileSync(path.join(saves, 'read.sav'), '')
    fs.writeFileSync(path.join(dir, 'ignore.txt'), 'ignored')
    await page.goto(url + '/zh/guide/after-story')
    await page.locator('.node').first().waitFor()
    await page.locator('.spoiler-btn').click()
    await openProgress(page)
    const input = page.locator('.save-import input[webkitdirectory][multiple]')
    const screens = process.env.CLANNAD_SAVE_SCREENSHOTS
    if (screens) {
      fs.mkdirSync(screens, { recursive: true })
      await page.screenshot({ path: path.join(screens, 'folder-import-idle.png') })
    }
    const before = await readProgress(page)
    await page.evaluate(() => Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, configurable: true }))
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '选择存档文件夹' }).click()
    await (await chooser).setFiles(dir)
    await page.locator('.save-error').waitFor()
    assert.deepEqual(await readProgress(page), before)

    const fields = new Array<number>(123).fill(0)
    fields[0] = 11
    for (const flag of [...AFTER_STORY_CLEAR_FLAGS, 35, 42, 113, 120, 122, 56, 62]) fields[flag] = 1
    fs.writeFileSync(path.join(saves, 'global.sav'), syntheticGlobal(fields))
    fs.writeFileSync(path.join(saves, '0000.sav'), syntheticSlot(0, 0, 'seen0419'))
    const recent = syntheticSlot(0, 0, 'seen0420')
    new DataView(recent.buffer).setInt32(28, 45, true)
    fs.writeFileSync(path.join(saves, '0001.sav'), recent)
    await input.setInputFiles(dir)
    const result = page.locator('.save-result')
    await result.locator('[data-save-school]').waitFor()
    await waitOrbValue(page, 11)
    const progress = await readProgress(page)
    assert.ok(isSubset(AFTER_STORY_CLEAR_FLAGS.map(flag => 'clear:' + flag), progress))
    assert.ok(isSubset(['after_story_1860', 'gunfight_0760', 'fujibayashi_0490', 'apr20_0360', 'apr23_0560'], progress))
    const school = await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:plannerHistory')!).school)
    assert.equal(Object.keys(school).length, 8)
    assert.equal(school.nagisa_1780, 'nagisa_1790')
    assert.equal(school.apr20_0210, 'apr20_0230')
    assert.equal(await result.locator('[data-save-target]').count(), 5)
    assert.match(await result.innerText(), /已同步 5 项结局与事件记录/)
    assert.match(await result.innerText(), /汐 Ending/)
    assert.match(await result.innerText(), /4 个 .sav 文件.*CLANNAD/)
    assert.match(await result.innerText(), /read\.sav/)
    const slots = result.locator('[data-save-slot]')
    assert.equal(await slots.locator('button').count(), 2)
    assert.match(await slots.first().innerText(), /seen0420/)
    if (screens) {
      await result.evaluate(element => element.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: path.join(screens, 'folder-import-result.png') })
    }
    await openCompanionTab(page, 'plan')
    await page.getByRole('button', { name: /^光玉（/ }).click()
    await page.locator('[data-pick-target=after_story_0630]').click()
    await page.locator('.planner-panel[data-plan-status=reachable]').waitFor()
    assert.equal(await page.locator('[data-plan-history=nagisa_1780]').count(), 0)
    await openProgress(page)
    await slots.first().locator('button').click()
    await page.waitForURL(/guide\/public\/apr-20/)
    // The URL changes before the new chapter replaces the previous drawer and its file input.
    await page.locator('.node.focused[data-node="apr20_0010"]').waitFor()
    await openProgress(page)
    await page.locator('.save-import input[accept=".sav"]').setInputFiles({
      name: 'fresh.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(new Array(123).fill(0))),
    })
    await result.locator('[data-save-blank="true"]').waitFor()
    assert.equal(await result.getAttribute('data-file'), 'fresh.sav')
    await waitOrbValue(page, 0)
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:plannerHistory')!).school), school)
    assert.ok(!(await readProgress(page)).includes('after_story_1860'))

    // A native read-only parent selection includes savedata, never unrelated subfolders.
    await page.evaluate(bytes => {
      const file = new File([new Uint8Array(bytes)], 'global.sav')
      const entry = { kind: 'file', name: file.name, getFile: async () => file }
      Object.defineProperty(window, 'showDirectoryPicker', {
        configurable: true,
        value: async ({ mode }: { mode: string }) => {
          if (mode !== 'read') throw new Error('Expected read-only picker')
          return {
            name: 'CLANNAD',
            async *values() {
              yield { kind: 'directory', name: 'savedata', async *values() { yield entry } }
              yield { kind: 'directory', name: 'backup', async *values() { yield entry } }
            },
          }
        },
      })
    }, Array.from(syntheticGlobal(fields)))
    await page.getByRole('button', { name: '选择存档文件夹' }).click()
    await waitOrbValue(page, 11)
    assert.match(await result.innerText(), /1 个 .sav 文件/)
    await page.evaluate(() => Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => { throw new DOMException('Canceled', 'AbortError') },
    }))
    await page.getByRole('button', { name: '选择存档文件夹' }).click()
    assert.equal(await page.locator('.save-error').count(), 0)
    assert.match(await result.innerText(), /CLANNAD/)

    const synced = await readProgress(page)
    await page.locator('.companion-panel').evaluate((panel, bytes) => {
      const dataTransfer = new DataTransfer()
      for (let i = 0; i < 4; i++) dataTransfer.items.add(new File([new Uint8Array(bytes)], i + '.sav'))
      panel.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
    }, Array.from(recent))
    await result.locator('[data-save-slot]').first().waitFor()
    assert.equal(await slots.count(), 3)
    assert.deepEqual(await readProgress(page), synced)

    // Exercise Chromium's directory entries with a real folder drop.
    const client = await page.context().newCDPSession(page)
    const box = await page.locator('.save-import').boundingBox()
    assert.ok(box)
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      await client.send('Input.dispatchDragEvent', {
        type, x: box.x + 20, y: box.y + 20,
        data: { items: [], files: [dir], dragOperationsMask: 1 },
      })
    }
    await result.locator('[data-save-school]').waitFor()
    assert.equal(await slots.count(), 2)
    assert.match(await result.innerText(), /4 个 .sav 文件.*CLANNAD/)
  } finally {
    await page.close()
    await rm(root, { recursive: true, force: true })
  }
}

async function checkInstalledOfflineSave(url: string) {
  const profile = await mkdtemp(path.join(tmpdir(), 'clannad-offline-save-'))
  try {
    const context = await chromium.launchPersistentContext(profile, { channel: 'chromium' })
    try {
      const page = context.pages()[0]
      await page.goto(url + '/en/guide/public/apr-14')
      await saveOfflineGuide(page, 'Save current language guide offline')
      const client = await context.newCDPSession(page)
      const manifestId = url + '/'
      await client.send('PWA.install', { manifestId, installUrlOrBundleUrl: page.url() })
      try {
        await client.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' })
        const [app] = await Promise.all([
          context.waitForEvent('page'),
          client.send('PWA.launch', { manifestId }),
        ])
        await app.waitForFunction(() => matchMedia('(display-mode: standalone)').matches)
        await context.setOffline(true)
        const launch = await app.goto(manifestId)
        assert.equal(launch?.fromServiceWorker(), true)
        assert.equal(app.url(), url + '/en/guide/public/apr-14')
        assert.equal(await app.evaluate(() => navigator.onLine), false)

        const chapter = await app.goto(url + '/en/guide/after-story')
        assert.equal(chapter?.status(), 200)
        assert.equal(chapter?.fromServiceWorker(), true)
        await openProgress(app)
        const fields = new Array<number>(120).fill(0)
        fields[0] = 11
        fields[22] = 1
        const writes: string[] = []
        app.on('request', request => {
          if (request.method() !== 'GET') writes.push(request.url())
        })
        await app.locator('.save-import input[accept=".sav"]').setInputFiles({
          name: 'offline.sav',
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(syntheticGlobal(fields)),
        })
        await app.locator('.save-result[data-kind=global][data-file="offline.sav"]').waitFor()
        await waitOrbValue(app, 11)
        await app.reload()
        await openProgress(app)
        await waitOrbValue(app, 11)
        assert.ok((await readProgress(app)).includes('Master'))
        assert.deepEqual(writes, [])
      } finally {
        await client.send('PWA.uninstall', { manifestId })
      }
    } finally {
      await context.close()
    }
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
  console.log('Installed standalone PWA passed offline launch, synthetic save import, and progress after reload.')
}

let worker: LocalWorker | undefined
let browser: Browser | undefined
try {
  worker = await startLocalWorker()
  const ssr = await fetch(worker.baseUrl + '/en/guide/after-story').then((response) => response.text())
  assert.ok(ssr.includes('data-node="after_story_0460"'), 'SSR chart has the P64 condition')
  assert.ok(!ssr.includes('data-met="true"'), 'SSR starts without browser progress')

  browser = await chromium.launch()
  await checkFolder(browser, worker.baseUrl)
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

  await page.goto(worker.baseUrl + '/zh/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  await openProgress(page)
  await page.locator('[data-orb-source]').first().evaluate(input => input.closest('details')!.open = true)
  const sources = page.locator('[data-orb-source]')
  assert.equal(await sources.count(), 14)
  await sources.first().check()
  await waitOrbValue(page, 1)
  await page.locator('[data-plan-clear="32"]').check()
  await waitOrbValue(page, 0)
  await page.locator('[data-plan-clear="32"]').uncheck()
  await waitOrbValue(page, 1)
  await sources.first().uncheck()
  await waitOrbValue(page, 0)
  const manual = ['apr26_0010', ...FULL_ORBS, 'Master', '64HIT', 'FakeGF']
  await seedProgress(page, manual)

  // Manual progress reaches the chart in all three languages after hydration.
  for (const lang of LANGS) {
    await gotoSection(page, worker.baseUrl, 'after-story', lang, 13)
    await assertNodeMet(page, 'after_story_0460', true, lang.met)
    await assertNodeMet(page, 'after_story_1620', true, lang.met)
    await gotoSection(page, worker.baseUrl, 'fuuko', lang, 13, 'fuuko_0850')
    await assertNodeMet(page, 'fuuko_0850', true, lang.met)
    await gotoSection(page, worker.baseUrl, 'tomoyo', lang, 13)
    await assertNodeMet(page, 'tomoyo_0520', true, lang.met)
  }

  // File picker: invalid .sav reads bytes; a wrong extension is rejected first.
  const fileTestManual = ['apr26_0010', ...FULL_ORBS, 'FakeGF']
  await page.goto(worker.baseUrl + '/en/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  await seedProgress(page, fileTestManual)
  await openProgress(page)
  const fileInput = page.locator('.save-import input[accept=".sav"]')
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
  const wrong = page.locator('.save-import input[accept=".sav"]')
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

  // Identical slot metadata does not imply identical or known route state.
  await page.reload()
  await page.locator('.node').first().waitFor()
  await openProgress(page)
  for (const [index, bytes] of [syntheticSlot(), syntheticSlot(37, 204)].entries()) {
    const name = '000' + index + '.sav'
    await page.locator('.save-import input[accept=".sav"]').setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    })
    const slot = page.locator('.save-result[data-kind="slot"][data-file="' + name + '"]')
    await slot.waitFor()
    await assertFacts(slot, describeSave(parseSaveBuffer(bytes)))
    assert.equal(await slot.locator('[data-fact="orbs"]').count(), 0, 'slot shows no orb value')
    await waitOrbValue(page, 13)
    assert.deepEqual(await readProgress(page), fileTestManual, 'slot inspection changes no progress')
  }

  await page.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'day.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticSlot(0, 0, 'seen0421')),
  })
  const slotJump = page.getByRole('button', { name: /Go to April 21/ })
  assert.ok(await slotJump.evaluate(el => el.previousSibling?.textContent?.endsWith(' ')))
  await slotJump.click()
  await page.waitForURL('**/en/guide/public/apr-21?node=apr21_0010')
  assert.deepEqual(await readProgress(page), fileTestManual)

  // A verified current count replaces the manual total, including lowering it.
  await page.reload()
  await page.locator('.node').first().waitFor()
  await openProgress(page)
  const second = await context.newPage()
  await second.goto(worker.baseUrl + '/en/guide/public/apr-14')
  await openProgress(second)
  const lowerG = new Array(120).fill(0)
  lowerG[0] = 4
  lowerG[22] = 1
  lowerG[118] = 1
  const lowerBytes = syntheticGlobal(lowerG)
  const lowerReport = describeSave(parseSaveBuffer(lowerBytes))
  await page.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'lower.sav',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(lowerBytes),
  })
  const lowerResult = page.locator('.save-result[data-kind="global"][data-file="lower.sav"]')
  await lowerResult.waitFor()
  await assertFacts(lowerResult, lowerReport)
  await waitOrbValue(page, 4)
  await waitOrbValue(second, 4)
  await second.locator('[data-orb-source]').first().evaluate(input => input.closest('details')!.open = true)
  const syncCount = page.getByRole('button', { name: 'Sync count to checked sources (1)' })
  await second.locator('[data-orb-source]').first().check()
  await syncCount.waitFor()
  assert.equal(countOrbs(await readProgress(page)), 4, 'retrospective checks preserve the imported count')
  await syncCount.click()
  await waitOrbValue(second, 1)
  assert.equal(await syncCount.count(), 0)
  for (let index = 1; index < 4; index++) await second.locator('[data-orb-source]').nth(index).check()
  await waitOrbValue(page, 4)
  await second.locator('[data-plan-clear="32"]').check()
  await waitOrbValue(page, 3)
  await second.locator('[data-plan-clear="32"]').uncheck()
  await waitOrbValue(page, 4)
  await second.close()
  const orbInput = page.locator('.orb-count input')
  await orbInput.clear()
  assert.equal(countOrbs(await readProgress(page)), 4)
  await orbInput.blur()
  await waitOrbValue(page, 4)
  await page.reload()
  await openProgress(page)
  assert.match(await page.locator('[data-last-sync]').innerText(), /lower.sav/)
  const afterLower = await readProgress(page)
  assert.equal(countOrbs(afterLower), 4, 'lower verified count replaces the total')
  assert.ok(isSubset(['apr26_0010', 'FakeGF', 'Master', '64HIT'], afterLower))
  assert.equal(countOrbs(afterLower), lowerReport.import.orbs)
  await closeDrawer(page)

  await gotoSection(page, worker.baseUrl, 'after-story', LANGS[1], 4)
  await assertNodeMet(page, 'after_story_0460', false, LANGS[1].met)
  await assertNodeMet(page, 'after_story_1620', false, LANGS[1].met)

  // The two verified orb thresholds change the chart independently.
  await openProgress(page)
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('11')
  await waitOrbValue(page, 11)
  await closeDrawer(page)
  await assertNodeMet(page, 'after_story_0460', true, LANGS[1].met)
  await assertNodeMet(page, 'after_story_1620', false, LANGS[1].met)

  await openProgress(page)
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('13')
  await waitOrbValue(page, 13)
  await closeDrawer(page)
  await assertNodeMet(page, 'after_story_0460', true, LANGS[1].met)
  await assertNodeMet(page, 'after_story_1620', true, LANGS[1].met)

  // Imported events use the same chart outcomes as manual checks.
  await gotoSection(page, worker.baseUrl, 'fuuko', LANGS[1], 13, 'fuuko_0850')
  await assertNodeMet(page, 'fuuko_0850', true, LANGS[1].met)
  await gotoSection(page, worker.baseUrl, 'tomoyo', LANGS[1], 13)
  await assertNodeMet(page, 'tomoyo_0520', true, LANGS[1].met)

  // A selected target responds to both the checked count and a global import
  // in the same document. A lower save removes its overlay immediately.
  await gotoSection(page, worker.baseUrl, 'after-story', LANGS[1], 13)
  await openCompanionTab(page, 'plan')
  const planTarget = page.locator('[data-active-target]')
  await page.locator('[data-pick-target=after_story_0590]').click()
  await page.locator('.planner-panel[data-plan-status=blocked]').waitFor()
  await page.locator('[data-plan-unlock] summary').click()
  await page.locator('[data-plan-pivot=nagisa_2010]').waitFor()
  await page.evaluate(() => { document.documentElement.dataset.plannerTestSession = 'current' })
  const readyG = new Array<number>(120).fill(0)
  for (const flag of AFTER_STORY_CLEAR_FLAGS) readyG[flag] = 1
  readyG[56] = 2 // Exercise manual answers when carryover is invalid.
  readyG[0] = 11
  await openProgress(page)
  const activeSave = page.locator('.save-import input[accept=".sav"]')
  await activeSave.setInputFiles({
    name: 'planner-ready.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(readyG)),
  })
  await waitOrbValue(page, 11)
  await page.locator('[data-planner-node=critical]').first().waitFor()
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('10')
  await waitOrbValue(page, 10)
  assert.equal(await page.locator('[data-planner-node]').count(), 0)
  await page.getByLabel(LANGS[1].orbLabel, { exact: true }).fill('11')
  await page.locator('[data-planner-node=critical]').first().waitFor()
  readyG[0] = 10
  await activeSave.setInputFiles({
    name: 'planner-lower.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(readyG)),
  })
  await waitOrbValue(page, 10)
  assert.equal(await page.locator('[data-planner-node]').count(), 0)
  await openCompanionTab(page, 'plan')
  await page.locator('.planner-panel[data-plan-status=blocked]').waitFor()
  assert.equal(await planTarget.getAttribute('data-active-target'), 'after_story_0590')
  assert.equal(await page.locator('html').getAttribute('data-planner-test-session'), 'current')

  await openProgress(page)
  await page.getByRole('button', { name: 'Recommend next route from save' }).click()
  await page.locator('[data-smart-next=orbs]').waitFor()
  assert.equal(await page.locator('[data-recommend-target=after_story_0560]').count(), 0)
  await page.locator('[data-recommend-target=after_story_0630]').click()
  const question = page.locator('[data-plan-history=nagisa_1780]')
  await question.selectOption('nagisa_1790')
  await page.locator('[data-answer=nagisa_1780]').click()
  await question.waitFor()
  await openProgress(page)
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      const bytes = await read.call(this)
      await new Promise<void>(resolve => { window.releaseSaveRead = resolve })
      File.prototype.arrayBuffer = read
      return bytes
    }
  })
  await activeSave.setInputFiles({
    name: 'delayed.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(readyG)),
  })
  await page.waitForFunction(() => Boolean(window.releaseSaveRead))
  await page.getByRole('button', { name: 'Reset progress' }).click()
  await page.getByRole('button', { name: 'Confirm reset' }).click()
  await waitOrbValue(page, 0)
  await page.evaluate(() => window.releaseSaveRead())
  assert.deepEqual(await readProgress(page), [], 'reset invalidates pending file reads')
  assert.equal(await page.locator('.save-result').count(), 0)

  // Blank global.sav onto empty progress does not falsely report updated route clears.
  await seedProgress(page, [])
  await openProgress(page)
  await page.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'blank.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(new Array<number>(123).fill(0))),
  })
  await page.locator('.save-result[data-file="blank.sav"] [data-save-blank="true"]').waitFor()
  assert.doesNotMatch(
    await page.locator('.save-result[data-file="blank.sav"]').innerText(),
    /Route clears and awards updated|Synced \d+ ending and event records/,
  )
  await seedProgress(page, ['apr26_0010', 'FakeGF'])

  // A real copied global.sav sets the exact current count and keeps events.
  const samples = process.env.CLANNAD_SAVE_SAMPLES
  if (samples) {
    const globalPath = path.join(samples, 'global.sav')
    const globalReport = describeSave(
      parseSaveBuffer(new Uint8Array(fs.readFileSync(globalPath))),
    )
    await openProgress(page)
    const beforeGlobal = await readProgress(page)
    await page.locator('.save-import input[accept=".sav"]').setInputFiles(globalPath)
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
    await gotoSection(page, worker.baseUrl, 'after-story', LANGS[1], currentOrbs)
    await assertNodeMet(page, 'after_story_0460', currentOrbs >= 11, LANGS[1].met)
    await assertNodeMet(page, 'after_story_1620', currentOrbs === 13, LANGS[1].met)
  }

  assert.deepEqual(errors, [])
  assert.ok(
    (await readProgress(page)).includes('apr26_0010') ||
      (await readProgress(page)).includes('FakeGF'),
    'visited/event progress survives imports',
  )
  console.log(
    'Save browser check passed: wrong extension and invalid .sav, exact lower/zero counts, ' +
      'slot inspection, two orb thresholds, manual/imported outcomes, three locales, hydration, and ' +
      (samples ? 'real global.sav regression.' : 'synthetic regression.'),
  )
  await checkInstalledOfflineSave(worker.baseUrl)
} finally {
  await browser?.close()
  worker?.stop()
}
