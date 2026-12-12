import { AFTER_STORY_CLEAR_FLAGS } from '../web/src/save.ts'
import { syntheticGlobal } from './save-fixture.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import type { Browser } from 'playwright-chromium'
import { createPathPlanner } from '../web/src/path-planner.ts'
import { generatePlanner } from './generate-planner.ts'
import { checkPwaBrowser } from './check-pwa-browser.ts'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'

async function exportNode(url: string, path: string, nodeId: string): Promise<string> {
  const response = await fetch(url + path)
  assert.equal(response.status, 200, path)
  const markdown = await response.text()
  const from = markdown.indexOf('\n`' + nodeId + '` · ')
  assert.ok(from >= 0, path + ' includes ' + nodeId)
  const end = markdown.indexOf('\n## ', from)
  return markdown.slice(from, end === -1 ? undefined : end)
    .replace(/\\([\\`*_[\]~|#!])/g, '$1')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

function assertWordingInOrder(markdown: string, phrases: string[]) {
  let from = 0
  for (const phrase of phrases) {
    const at = markdown.indexOf(phrase, from)
    assert.ok(at >= 0, 'Expected Markdown wording in guide order: ' + phrase)
    from = at + phrase.length
  }
}

async function checkCompanionProgress(browser: Browser, url: string) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 }, reducedMotion: 'reduce' })
  const panel = page.locator('.companion-panel')
  const active = panel.locator('[data-active-target]')
  const progress = panel.locator('[data-companion-tab=progress]')
  const plan = panel.locator('[data-companion-tab=plan]')
  const change = panel.locator('[data-change-target]')
  const button = (name: string | RegExp) => panel.getByRole('button', { name })
  const pick = (id: string) => panel.locator('[data-pick-target="' + id + '"]').click()
  const tick = active.locator('[data-plan-step] input').first()
  const orbs = panel.locator('.orb-count input')
  await page.goto(url + '/zh/guide/after-story?node=after_story_0010')
  await page.locator('.companion-btn').click()
  assert.equal(await panel.evaluate(el => {
    const drag = new DataTransfer()
    drag.setData('text/plain', 'text')
    return el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: drag }))
  }), true)
  await panel.locator('[data-plan-target]').fill('公共路线')
  assert.equal(await panel.locator('[data-pick-target]').count(), 3)
  await button(/^特殊事件/).click()
  await panel.locator('[data-plan-target]').fill('公共路线')
  assert.equal(await panel.locator('[data-pick-target]').count(), 2)
  await panel.locator('[data-plan-target]').clear()
  // The chart is in AFTER STORY, but the target is a School Life award.
  await button(/^光玉（/).click()
  await pick('tomoyo_0930')
  await panel.locator('[data-plan-status=blocked]').waitFor()
  assert.equal(await panel.locator('[data-plan-unlock]').count(), 0)
  assert.equal(await button(/我已解锁 AFTER STORY/).count(), 0)
  const prerequisite = active.getByRole('listitem')
  assert.equal(await prerequisite.count(), 1)
  assert.match(await prerequisite.innerText(), /美佐枝 Good Ending/)
  await prerequisite.locator('[data-plan-pivot=misae_0140]').click()
  await panel.locator('[data-active-target=misae_0140]').waitFor()
  await change.click()
  await progress.click()
  await orbs.fill('13')
  await button(/同步标记已解锁/).waitFor()
  await panel.getByText(/当前为手动数值.*0 颗/).waitFor()
  await button('重置进度').click()
  await button('确认重置').waitFor()
  await plan.click()
  await button(/^特殊事件/).click()
  await pick('after_story_1250')
  const card = panel.locator('[data-plan-unlock]')
  await card.getByText(/学园篇通关 0\/12/).waitFor()
  assert.equal(await active.locator('li:visible').count(), 0)
  assert.equal(await card.locator('[data-plan-pivot]').count(), 12)
  assert.equal(await page.locator('.companion-active-dot').count(), 0)
  assert.equal(await card.locator('details[open]').count(), 0)
  await button(/我已解锁 AFTER STORY/).click()
  await panel.locator('[data-plan-status=reachable]').waitFor()
  await tick.waitFor()
  assert.equal(await panel.locator('[data-plan-history], [data-plan-from-card]').count(), 0)
  await page.locator('.companion-active-dot').waitFor()
  assert.equal(await active.locator('[data-plan-step]').count(), 3)
  await tick.check()
  await change.click()
  await pick('nagisa_1330')
  await change.click()
  await pick('after_story_1250')
  assert.equal(await tick.isChecked(), true)
  await panel.locator('[data-plan-completion]').click()
  await panel.locator('[data-plan-status=collected]').waitFor()
  assert.equal(await page.locator('.companion-active-dot').count(), 0)
  await button('查看重玩路线').click()
  assert.equal(await tick.isChecked(), false)
  await panel.locator('[data-plan-completion]').click()
  assert.equal(await tick.isChecked(), true)
  assert.equal(await button('收起重玩路线').count(), 0)
  await progress.click()
  assert.equal(await button('确认重置').count(), 0)
  assert.equal(await orbs.inputValue(), '13')
  assert.equal(await panel.locator('[data-orb-source]').count(), 14)
  await panel.locator('summary').filter({ hasText: 'AFTER STORY 关键里程碑' }).click()
  assert.deepEqual(await panel.locator('[data-plan-clear]:visible').evaluateAll(elements =>
    elements.map(el => el.getAttribute('data-plan-clear'))), ['32', '43'])
  const tabs = panel.locator('[role=tablist]').locator('..')
  assert.ok(await tabs.evaluate(el => el.clientWidth === el.parentElement!.parentElement!.clientWidth))
  await panel.locator('summary').filter({ hasText: '学园篇通关' }).click()
  await button('清除全部 12 项').click()
  await button(/同步标记已解锁/).click()
  assert.equal(await orbs.inputValue(), '13')
  await orbs.fill('12')
  await panel.locator('summary').filter({ hasText: '14 处光玉' }).click()
  for (const flag of [8, 11, 7, 14]) await panel.locator('[data-orb-source="' + flag + '"]').check()
  await plan.click()
  await change.click()
  await button(/^结局/).click()
  await panel.locator('[data-recommend-target=nagisa_1330]').waitFor()
  await pick('after_story_1740')
  await active.locator('[data-plan-pivot=nagisa_1330]').waitFor()
  await change.click()
  await button(/^光玉（/).click()
  await pick('after_story_1830')
  await panel.locator('[data-plan-status=blocked]').waitFor()
  assert.equal(await active.locator('li').count(), 1)
  await active.locator('[data-plan-pivot=nagisa_1330]').waitFor()
  await page.locator('.spoiler-btn').click()
  await active.getByText('风子的光玉', { exact: true }).waitFor()
  await active.locator('[data-plan-pivot=nagisa_1330]').click()
  await progress.click()
  await panel.locator('[data-plan-clear="32"]').check()
  await plan.click()
  await button('查看重玩路线').click()
  await tick.waitFor()
  await progress.click()
  const flags = new Array<number>(120).fill(0)
  flags[0] = 13
  flags[56] = 2 // Unknown carryover keeps the manual question available.
  flags[32] = 1
  await button('重置进度').click()
  for (const flag of AFTER_STORY_CLEAR_FLAGS) flags[flag] = 1
  await panel.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'replay.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(flags)),
  })
  await panel.locator('.save-result[data-kind=global]').waitFor()
  assert.equal(await button('确认重置').count(), 0)
  await plan.click()
  await button('查看重玩路线').waitFor()
  await change.click()
  await button(/^光玉（/).click()
  await pick('after_story_0630')
  const question = panel.locator('[data-plan-history=nagisa_1780]')
  await question.waitFor()
  assert.equal(await question.locator('option[value=skip]').count(), 0)
  await question.selectOption('nagisa_1800')
  await panel.getByText(/当前记录的学园篇选择与该目标冲突/).waitFor()
  await progress.click()
  await orbs.fill('12')
  await button('按最新进度推荐下一条路线').click()
  await pick('after_story_1860')
  await active.locator('[data-answer=nagisa_1780]').waitFor()
  const optional = active.locator('[data-plan-history=apr20_0210]')
  await optional.waitFor()
  assert.doesNotMatch(await active.innerText(), /必选 ·/)
  await optional.selectOption('skip')
  await active.locator('[data-answer=apr20_0210]').waitFor()
  assert.match(await panel.locator('[data-plan-status]').getAttribute('data-plan-status') ?? '', /^(reachable|conditional)$/)
  await active.locator('[data-answer=apr20_0210]').click()
  await change.click()
  await button(/^特殊事件/).click()
  await pick('nagisa_1360')
  assert.equal(await active.locator('[data-answer]').count(), 0)
  await change.click()
  await pick('after_story_1250')
  await active.locator('[data-answer=nagisa_1780]').waitFor()
  await active.locator('[data-plan-step] [data-plan-node]').first().click()
  await page.locator('.node.focused[data-planner-node=critical]').waitFor()
  await active.locator('[data-plan-from-card]').click()
  await active.locator('[data-plan-from-title]').click()
  await active.locator('[data-answer=nagisa_1780]').waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.drawer:visible').count(), 0)

  await page.locator('.companion-btn').click()
  await progress.click()
  flags[0] = 12
  for (const flag of [7, 8, 10, 11, 14, 33]) flags[flag] = 1
  await panel.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'all.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(flags)),
  })
  await panel.locator('.save-result[data-file="all.sav"]').waitFor()
  await button('按最新进度推荐下一条路线').click()
  const mismatch = panel.getByText(/已勾选全部 14 处/)
  await mismatch.waitFor()
  await panel.locator('[data-plan-target]').fill('公共路线')
  assert.equal(await mismatch.count(), 0)
  await button(/^光玉（/).click()
  assert.equal(await mismatch.count(), 0)
  await page.close()
}

let worker: LocalWorker | undefined
let browser: Browser | undefined
try {
  let url: string = process.argv[2] || ''
  if (!url) {
    worker = await startLocalWorker()
    url = worker.baseUrl
  }
  console.log('Browser checks against ' + url)
  browser = await chromium.launch()
  await checkCompanionProgress(browser, url)
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    locale: 'en-US',
  })
  const errors: string[] = []
  const consoleErrors: string[] = []
  const externalFontRequests: string[] = []
  const searchIndexRequests: string[] = []
  page.on('pageerror', (e: Error) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('request', (request) => {
    const reqUrl = request.url()
    const searchLocale = /guide-search-(en|ja|zh)[-.]/.exec(reqUrl)?.[1]
    if (searchLocale) searchIndexRequests.push(searchLocale)
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(reqUrl)) {
      externalFontRequests.push(reqUrl)
    }
  })
  async function waitChecked(label: string): Promise<void> {
    await page.waitForFunction((text) => {
      const labels = [...document.querySelectorAll('label.check')]
      const target = labels.find((entry) => entry.textContent?.includes(text))
      return target?.querySelector('input')?.checked === true
    }, label)
  }

  // Unprefixed 404s need the default catalog on both sides of hydration.
  const missingPage = await browser.newPage()
  missingPage.on('pageerror', error => errors.push(error.message))
  assert.equal((await missingPage.goto(url + '/nonexistent-page'))?.status(), 404)
  await missingPage.locator('.site-header select:enabled').waitFor()
  assert.equal(await missingPage.locator('main [role="alert"] h1').innerText(), '找不到这个页面')
  assert.equal(await missingPage.locator('.site-shell footer').count(), 1)
  await missingPage.close()

  // The site shell renders MDX pages and switches locale without changing sections.
  await page.goto(url)
  assert.equal(new URL(page.url()).pathname, '/en/')
  await page.getByRole('heading', { name: 'CLANNAD', exact: true }).waitFor()
  assert.equal(await page.locator('.home-continue-link').count(), 0, 'No continue link before visiting a node')
  assert.equal(await page.locator('.spoiler-callout, main section').count(), 0)
  const cta = page.locator('article a[href="/en/guide/public/apr-14"]')
  assert.ok(await cta.isVisible())
  assert.ok(await cta.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight))
  await page.locator('header').getByRole('link', { name: 'Timeline', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: 'Release timeline' }).waitFor()
  assert.ok(await page.locator('article em').first().evaluate(async title => {
    await document.fonts.ready
    return getComputedStyle(title).fontStyle === 'italic' && [...document.fonts].some(face =>
      face.family.replace(/["']/g, '') === 'IBM Plex Sans' && face.style === 'italic' && face.status === 'loaded')
  }), 'English titles use a loaded IBM Plex Sans italic face')
  async function checkTimeline() {
    assert.deepEqual(await page.locator('.release-timeline ol').evaluateAll(lists =>
      lists.map(list => list.querySelectorAll('time').length)), [22, 8])
    const offsets = await page.locator('.release-timeline li > span').evaluateAll(dots =>
      dots.map(dot => {
        const rail = dot.closest('ol')!
        const rect = dot.getBoundingClientRect()
        return rect.left + rect.width / 2 - rail.getBoundingClientRect().left - rail.clientLeft / 2
      }))
    assert.equal(offsets.length, 30)
    assert.ok(offsets.every(offset => Math.abs(offset) <= 1), 'Timeline dots centered on rail')
  }
  await checkTimeline()
  const filters = page.locator('.release-timeline button')
  await page.getByRole('button', { name: 'Drama & Music', exact: true }).press('Enter')
  assert.equal(await page.locator('.release-timeline time').count(), 4)
  assert.equal(await page.locator('.release-timeline ol').count(), 1)
  assert.equal(await page.locator('.release-timeline [aria-pressed="true"]').innerText(), 'Drama & Music')
  await filters.first().click()
  await checkTimeline()
  await setLang('ja')
  await page.getByRole('heading', { level: 1, name: '発売年表' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/ja/timeline')
  await page.locator('header').getByRole('link', { name: '購入', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: 'CLANNAD の購入' }).waitFor()
  assert.equal(await page.locator('.store-edition').count(), 3)
  assert.equal(await page.locator('.edition-specs').count(), 3)
  const japaneseOrder = ['Nintendo Switch', 'PlayStation 4', 'Steam']
  assert.deepEqual(await page.locator('.store-edition h2').allInnerTexts(), japaneseOrder)
  assert.deepEqual(await page.locator('tbody td:first-child').allInnerTexts(), japaneseOrder)
  assert.equal(await page.locator('.site-shell footer').count(), 1)
  assert.equal(await page.locator('.chart-shell').count(), 0)
  assert.equal((await page.context().cookies()).find((cookie) => cookie.name === 'clannad:lang')?.value, 'ja')

  // Legacy chapter links honor the cookie, but a canonical chapter ignores it.
  const deepLink = '/guide/public/apr-20?node=apr20_0360'
  await page.goto(url + deepLink)
  assert.equal(page.url(), url + '/ja' + deepLink)
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
  await page.locator('.drawer').waitFor()
  await page.goto(url + '/en' + deepLink)
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  await page.getByRole('heading', { name: 'April 20', exact: true }).waitFor()
  await page.getByRole('link', { name: 'CLANNAD home' }).click()
  await page.waitForURL(url + '/en/')
  await page.locator('.site-prose').waitFor()
  assert.equal(await page.locator('.app').count(), 0)

  await page.goto(url + '/zh/guide/public/apr-14')
  await page.locator('.node').first().waitFor()
  assert.equal(await page.locator('.nav button[aria-expanded]:not(.sidebar-collapse-btn)').count(), 0)
  assert.equal(await page.locator('.nav > a').count(), 12, 'Introduction and single-section routes')
  assert.equal(await page.locator('.nav a[href*="/guide/public/"]').count(), 13)
  assert.equal(await page.locator('.nav a').first().innerText(), '前言')
  assert.ok((await page.locator('.node').count()) > 0)
  assert.ok((await page.locator('.chapter h1').innerText()).length > 0)

  // The server HTML paints before the client entry finishes loading its
  // catalogs. Selects stay disabled in that gap so a change made before React
  // binds can never be silently reset, then become usable once hydrated.
  {
    if (!browser) throw new Error('Browser not started')
    const firstPaintContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    const firstPaint = await firstPaintContext.newPage()
    let releaseScripts = () => {}
    const heldScripts = new Promise<void>((resolve) => {
      releaseScripts = resolve
    })
    await firstPaint.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'script') {
        await route.continue()
        return
      }
      await heldScripts
      await route.continue()
    })
    await firstPaint.goto(url + '/zh/guide/public/apr-20', { waitUntil: 'commit' })
    await firstPaint.locator('.node').first().waitFor()
    assert.ok(await firstPaint.locator('.lang select').isDisabled(), 'Language waits for hydration')
    releaseScripts()
    await firstPaint.waitForFunction(() =>
      !document.querySelector<HTMLSelectElement>('.lang select')?.disabled,
    )
    assert.ok(await firstPaint.locator('.lang select').isEnabled(), 'Language activates on hydration')
    await firstPaint.locator('.lang select').selectOption('en')
    await firstPaint.locator('.chapter h1').filter({ hasText: 'April 20' }).waitFor()
    await firstPaintContext.close()
  }

  // Browser history still returns to the previous chapter.
  await page.locator('.nav a').filter({ hasText: '4月21日' }).click()
  await page.locator('.chapter h1').filter({ hasText: '4月21日' }).waitFor()
  await page.goBack()
  await page.locator('.chapter h1').filter({ hasText: '4月14日' }).waitFor()

  // Hydration is active: a search performed immediately after the cards
  // appear opens a drawer without waiting for a client-side data fetch.
  const input = page.getByRole('combobox', { name: '搜索攻略' })
  assert.deepEqual(searchIndexRequests, [], 'Guide startup keeps all search indexes lazy')
  await input.fill('寻找范围的确定（一）')
  const firstResult = page.getByRole('option', { name: /寻找范围的确定（一）/ })
  await firstResult.first().click()
  await page.getByRole('heading', { name: '寻找范围的确定（一）', exact: true }).waitFor()
  await page.locator('.drawer header').getByText('寻找范围的确定', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'nagisa_0300')
  assert.deepEqual(searchIndexRequests, ['zh'], 'First search loads only the active locale')
  assert.equal(await page.locator('.eventflags').count(), 2)
  const brokenIcons = await page.evaluate(async () => {
    const results = await Promise.all(
      [...document.images].map(async (img) => {
        try {
          await img.decode()
          return img.naturalWidth > 0 ? null : { src: img.src, reason: 'decoded with zero width' }
        } catch (error) {
          return { src: img.src, reason: String(error) }
        }
      }),
    )
    return results.filter((value): value is { src: string; reason: string } => value !== null)
  })
  assert.deepEqual(brokenIcons, [], 'Icon images must decode')

  // Existing progress still renders, but the detail drawer cannot edit it.
  const visitedUrl = page.url()
  assert.equal(await page.locator('.drawer input[type=checkbox]').count(), 0)
  await page.evaluate(() => localStorage.setItem('clannad:progress', JSON.stringify(['nagisa_0300', 'apr20_0360'])))
  await page.reload()
  await page.locator('.drawer-title').waitFor()
  await page.locator('[data-node=nagisa_0300].visited').waitFor()
  assert.equal(page.url(), visitedUrl)
  assert.equal(await page.locator('.drawer input[type=checkbox]').count(), 0)
  await page.locator('.drawer .close').click()
  await page.locator('.companion-btn').click()
  await page.locator('[data-companion-tab="progress"]').click()
  await page.getByLabel('当前光玉数', { exact: true }).fill('1')
  await page.locator('.drawer .close').click()

  await page.goto(url + '/zh/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  assert.equal(await page.locator('.tools > :not(.chapter-reading)').count(), 0)
  await page.getByRole('button', { name: '全图', exact: true }).click()
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-ssr-chart.png') })

  // Search: case-insensitive, multi-term, cap and empty state.
  await input.fill('true ending')
  await page.locator('.results > small').waitFor()
  assert.ok((await page.locator('.results [role=option]').count()) > 0, 'Case-insensitive search')
  await input.fill('风子 升级')
  assert.ok((await page.locator('.results [role=option]').count()) > 0, 'Multi-term search')
  await input.fill('风子')
  assert.equal(await page.locator('.results [role=option]').count(), 60, 'Result list cap')
  assert.match(await page.locator('.results > small').innerText(), /显示前 60 条/)
  await input.fill('zzzz-no-match')
  await page.locator('.results .empty').waitFor()

  // An ordered multi-step path keeps every step on its openable parent.
  await input.fill('寻找范围的确定（一）')
  await page.locator('.results [role=option]').first().click()
  await page.locator('.choice').first().waitFor()
  assert.equal(await page.locator('.drawer .choice').count(), 4)
  assert.deepEqual(await page.locator('.drawer .choices [aria-hidden]').allInnerTexts(), ['→', '→'])
  assert.equal(await page.locator('.drawer .eventflags').count(), 2)
  assert.match(await page.locator('.drawer').innerText(), /智代有条件参与毕业典礼/)
  await page.locator('.drawer .close').click()
  const p56Parent = page.locator('[data-node="nagisa_0300"]')
  await p56Parent.waitFor()
  assert.equal(
    await p56Parent.locator('.node-actions button.comment').count(),
    1,
    'A multi-step path keeps its note on the parent',
  )
  assert.equal(
    await p56Parent.locator('.node-event').count(),
    1,
    'A multi-step event badge stays on the parent',
  )

  // The other multi-step groups named in review keep the same complete path.
  const multiStepCases: Array<[string, string, string[], string]> = [
    ['/zh/guide/public/apr-15?node=apr15_0110', '庭院中孤单的少女', ['前往中庭', '继续听下去'], '64 连击'],
    ['/zh/guide/public/apr-15?node=apr15_0170', '校门前的骚动，平息骚动的神秘女生', ['看热闹', '兴趣十足'], '业余棒球'],
    ['/zh/guide/nagisa?node=nagisa_0450', '考虑邀请智代', ['能行的', '最后疯狂一次'], '智代参与毕业典礼'],
  ]
  for (const [path, heading, labels, note] of multiStepCases) {
    await page.goto(url + path)
    await page.locator('.drawer header').filter({ hasText: heading }).waitFor()
    assert.deepEqual(await page.locator('.drawer a.choice').allInnerTexts(), labels, heading)
    assert.equal(await page.locator('.drawer [title*="原版箭头"], .drawer .choice[title]').count(), 0)
    const chain = await page.locator('.drawer .choices').innerText()
    assert.equal(chain.replace(/\s/g, ''), labels.join('→'), heading)
    assert.equal(await page.locator('.drawer .eventflags').count(), 1, heading)
    assert.match(await page.locator('.drawer').innerText(), new RegExp(note), heading)
    await page.locator('.drawer .close').click()
  }
  await page.goto(url + '/zh/guide/public/apr-15')
  await page.locator('[data-node="apr15_0110"]').waitFor()
  assert.ok((await page.locator('[data-node="apr15_0110"] .node-event').count()) > 0)
  assert.equal(
    await page.locator('[data-node="apr15_0120"] .node-event').count(),
    0,
    'The first step alone must not carry the path badges',
  )

  // A single-step event belongs exclusively to the child, even if the parent has other notes.
  for (const [chapter, parent, child, title, choice, note] of [
    ['apr-24', 'apr24_0780', 'apr24_0790', '朋也面对哭泣的渚', '保持这样', '若触发此选项，达成风子大师须选此项（未触发同样可行）'],
    ['apr-19', 'apr19_0120', 'apr19_0150', '快下雨的放学后', '去旧教学楼', '有纪宁参与 64 连击'],
  ]) {
    await page.goto(url + '/zh/guide/public/' + chapter)
    const owner = page.locator(`[data-node="${parent}"]`)
    await owner.locator('.node-main').click()
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    const drawer = page.locator('.drawer')
    assert.equal(await drawer.locator('.choices, .eventflags, [title*="原版箭头"]').count(), 0)
    assert.doesNotMatch(await drawer.innerText(), /选项路径/)
    if (parent === 'apr24_0780') {
      assert.match(await drawer.innerText(), /未触发此选项同样满足条件/)
    } else {
      assert.equal(await owner.locator('.node-actions .comment').count(), 0)
      assert.doesNotMatch(await drawer.locator('.drawer-eyebrow').innerText(), /注释/)
    }
    await drawer.locator('.close').click()
    const target = page.locator(`[data-node="${child}"]`)
    assert.ok(await target.locator('.node-event').count())
    await target.locator('.node-main').click()
    await page.getByRole('heading', { name: choice, exact: true }).waitFor()
    assert.equal(await drawer.locator('.choices, [title*="原版箭头"]').count(), 0)
    assert.equal(await drawer.locator('.eventflags').count(), 1)
    assert.ok((await drawer.locator('.eventflags').innerText()).includes(note))
    await drawer.locator('.close').click()
  }

  // The quick reference supports keyboard navigation and links to the full legend.
  await page.locator('.guide-help-btn').click()
  await page.locator('.guide-dialog').waitFor({ state: 'visible' })
  const dialog = page.locator('.guide-dialog')
  const tabs = dialog.getByRole('tab')
  assert.deepEqual(await tabs.allInnerTexts(), ['卡片示例', '卡片类型', '角标与标记'])
  assert.equal(await dialog.locator('details, .node.visited').count(), 0)
  assert.equal(await dialog.locator('ol li').count(), 3)
  assert.equal(await dialog.locator('.node.selection .node-event').count(), 1)
  assert.equal(await dialog.locator('.node.option').count(), 2)
  const dialogHeight = await dialog.evaluate(el => el.clientHeight)
  await tabs.first().press('ArrowRight')
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true')
  assert.deepEqual(await dialog.locator('.node').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-card-kind'))),
    ['date', 'selection', 'option', 'event', 'orb', 'condition', 'condition_branch', 'jump', 'quit', 'quit'])
  assert.equal(await dialog.locator('.quit .lucide-award, .quit .lucide-flag').count(), 2)
  for (const name of ['选项', '剧情事件', '光玉']) await dialog.locator('.node').getByText(name, { exact: true }).waitFor()
  assert.equal(await dialog.evaluate(el => el.clientHeight), dialogHeight)
  await page.keyboard.press('End')
  await dialog.getByText('✓ 关键选项').waitFor()
  assert.equal(await dialog.locator('span.node-source, span.node-jump, span.comment').count(), 3)
  assert.equal(await dialog.getByRole('tabpanel').locator('button').count(), 0)
  assert.equal(await dialog.locator('.event-legend li').count(), 8)
  assert.doesNotMatch(await dialog.innerText(), /已走过/)
  assert.equal(await dialog.evaluate(el => el.clientHeight), dialogHeight)
  const legend = dialog.getByRole('tabpanel')
  const keyBadge = legend.getByText('✓ 关键选项', { exact: true })
  assert.equal(await keyBadge.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(29, 106, 73)')
  assert.match(await legend.innerText(), /其他可行选项/)
  const trapCue = legend.getByText('避免', { exact: true })
  assert.equal(await trapCue.evaluate(el => getComputedStyle(el).outlineStyle), 'dashed')
  assert.equal(await trapCue.evaluate(el => getComputedStyle(el).outlineColor), 'rgb(175, 81, 99)')
  await page.keyboard.press('Home')
  assert.equal(await tabs.first().getAttribute('aria-selected'), 'true')
  await dialog.getByRole('link').click()
  await page.locator('.guide-dialog').waitFor({ state: 'hidden' })
  await page.waitForURL(url + '/zh/guide/intro')
  assert.equal(await page.locator('.nav a[aria-current=page]').innerText(), '前言')
  assert.equal(await page.locator('.event-legend svg').count(), 8)
  await setLang('en')
  await page.waitForURL(url + '/en/guide/intro')
  await page.locator('.companion-btn').click()
  await page.locator('.drawer .companion-panel').waitFor()
  await page.locator('.guide-intro a').click()
  await page.waitForURL(url + '/en/guide/public/apr-14')

  await page.locator('.drawer').waitFor({ state: 'detached' })

  // About page: credits and authentic historical logos.
  await page.goto(url + '/zh/about')
  await page.locator('.site-prose h1').waitFor()
  assert.equal(await page.locator('.app').count(), 0)
  const creditsText = await page.locator('.site-prose').innerText()
  assert.match(creditsText, /©/)
  assert.match(creditsText, /Hæleth/)
  assert.ok(!creditsText.includes('&copy;') && !creditsText.includes('&aelig;'))
  assert.match(creditsText, /http:\/\/www\.kamikey\.com/i)
  assert.equal(
    await page.locator('.site-prose a[href*="kamikey.com"], .site-prose a[href*="keyfc.net"], .site-prose a[href*="haeleth.net"]').count(),
    0,
    'Inactive 2008 domains must stay unlinked archived text',
  )
  assert.ok((await page.locator('.site-prose a[href="https://github.com/KagamiChan/clannad.moe"]').count()) > 0)
  assert.equal(await page.locator('.credit-logos img').count(), 3, 'Exactly three credit logos')
  assert.deepEqual(
    await page.locator('.credit-logos img').evaluateAll((images) =>
      images.map((image) => image.getAttribute('alt')),
    ),
    ['神创工程组标志', 'Key Fans Club 标志', 'CLANNAD 中文化标志'],
  )

  // Shared comments and the P23 judge override.
  await page.goto(url + '/zh/guide/nagisa?node=nagisa_1320')
  await page.getByRole('heading', { name: '为风子许愿的条件' }).waitFor()
  await page.locator('.drawer .close').click()
  await page.goto(url + '/zh/guide/nagisa?node=nagisa_1360')
  await page.getByRole('heading', { name: '为风子许愿消耗光玉' }).waitFor()
  await page.locator('.drawer .close').click()
  await page.goto(url + '/zh/guide/public/apr-26')
  await page.locator('.node').first().waitFor()
  const badEnding = page.locator('[data-node="apr26_0220"]')
  assert.match(await badEnding.locator('.node-main strong').innerText(), /渚 Bad Ending/)
  assert.equal(await badEnding.locator('.node-actions .node-jump').count(), 0)
  await badEnding.locator('.node-main').click()
  await page.getByRole('heading', { name: '渚 Bad Ending' }).waitFor()
  assert.equal(await page.locator('.drawer .jump').count(), 0)
  await page.locator('.drawer .close').click()
  const nagisaEntry = page.locator('[data-node="apr26_0200"]')
  assert.equal(await nagisaEntry.locator('.node-actions button.node-jump').count(), 1)
  assert.match(
    (await nagisaEntry.locator('.node-actions button.node-jump').getAttribute('aria-label')) ?? '',
    /古河\s*渚/,
  )

  // Corrected manuscript copy, option arrows and direct chip navigation.
  await page.goto(url + '/zh/guide/public/apr-17?node=apr17_0450')
  await page.locator('.drawer header').getByText('与风子相遇（风子线未进入版）').waitFor()
  const errataChoices = page.locator('.drawer .choice')
  assert.deepEqual(await page.locator('.drawer .choices [aria-hidden]').allInnerTexts(), ['→', '→'])
  assert.deepEqual(
    await errataChoices.allInnerTexts(),
    ['在校内玩', '睡一会', '打个招呼试试'],
  )
  const errataLinks = page.locator('.drawer a.choice')
  assert.equal(await errataLinks.count(), 3, 'Every choice-path chip is a direct node link')
  assert.deepEqual(
    await errataLinks.evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('node')),
    ),
    ['apr17_0460', 'apr17_0490', 'apr17_0530'],
  )
  await setLang('en')
  assert.deepEqual(
    await page.locator('.drawer a.choice').allInnerTexts(),
    ['Waste time inside school', 'Sleep', 'Try talking to her'],
  )
  await setLang('ja')
  assert.deepEqual(
    await page.locator('.drawer a.choice').allInnerTexts(),
    ['校内で暇を潰す', '寝ていく', '話しかけてみる'],
  )
  await setLang('zh-CN')
  await page.locator('.drawer a.choice').nth(2).click()
  await page.getByRole('heading', { name: '打个招呼试试' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'apr17_0530')

  // A cross-section direct choice token still lands on its canonical card.
  await page.goto(url + '/zh/guide/public/apr-17?node=apr17_0360')
  await page.locator('.drawer header').getByText('与风子相遇（风子线已进入版）').waitFor()
  await page.locator('.drawer .token-ref').filter({ hasText: '古河重新创立话剧社' }).first().click()
  await page.getByRole('heading', { name: '古河重新创立话剧社' }).waitFor()
  assert.match(page.url(), /\/zh\/guide\/public\/apr-16(\?|$)/)
  assert.equal(new URL(page.url()).searchParams.get('node'), 'apr16_0410')
  await page.locator('.drawer .close').click()

  // Both basketball blocks remain reachable without the block selector.
  await page.goto(url + '/zh/guide/nagisa')
  assert.equal(await page.locator('.tools select').count(), 0)
  assert.equal(await page.locator('.nav a[href*="/guide/public/"]').count(), 13)
  for (const entry of ['nagisa_0300', 'nagisa_1420']) {
    await page.goto(url + '/zh/guide/nagisa?node=' + entry)
    await page.locator(`[data-node="${entry}"].focused`).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('node'), entry)
    await page.locator('.drawer .close').click()
  }

  // Language switching preserves the route and progress, and loads localized
  // search/menus on demand.
  async function setLang(value: string): Promise<void> {
    await page.locator('.lang select').selectOption(value)
    await page.waitForFunction(
      (next) => {
        const select = document.querySelector('.lang select')
        return select instanceof HTMLSelectElement &&
          select.value === next && !select.disabled && document.documentElement.lang === next
      },
      value,
      { timeout: 30000 },
    )
    await page.waitForTimeout(200)
  }
  await page.goto(url + '/zh/guide/public/apr-20?node=apr20_0360')
  await page.locator('.node').first().waitFor()
  await page.locator('[data-node=apr20_0360].visited').waitFor()
  await setLang('en')
  assert.equal(page.url(), url + '/en/guide/public/apr-20?node=apr20_0360')
  await page.locator('.drawer-title').waitFor()
  await page.locator('[data-node=apr20_0360].visited').waitFor()
  assert.equal(await page.locator('.drawer input[type=checkbox]').count(), 0)
  assert.match(await page.locator('.chapter h1').innerText(), /April 20/)
  await page.locator('.drawer .close').click()
  const enSearch = page.getByRole('combobox', { name: 'Search the guide' })
  const enSearchRequests = searchIndexRequests.length
  await page.keyboard.press('Control+k')
  assert.equal(await enSearch.evaluate(input => input === document.activeElement), true)
  await enSearch.fill('伊吹風子 massage her nose')
  const mixedResult = page.getByRole('option', { name: /Massage her nose.*Fuko Ibuki.*April 30/ })
  await mixedResult.waitFor()
  assert.deepEqual(searchIndexRequests.slice(enSearchRequests), ['en'], 'Mixed query loads no alternate index')
  await enSearch.press('ArrowDown')
  assert.equal(await mixedResult.getAttribute('aria-selected'), 'true')
  await enSearch.press('Escape')
  await page.locator('.results').waitFor({ state: 'hidden' })
  assert.equal(await enSearch.inputValue(), '')
  await enSearch.fill('massage her')
  const selected = page.locator('.results [role=option][aria-selected=true]')
  await enSearch.press('ArrowDown')
  const firstMatchId = await selected.getAttribute('id')
  await enSearch.press('ArrowDown')
  assert.notEqual(await selected.getAttribute('id'), firstMatchId)
  await enSearch.press('ArrowUp')
  assert.equal(await selected.getAttribute('id'), firstMatchId)
  await enSearch.press('Escape')
  for (const [query, expected] of [
    ['Fuko', 'Fuko'],
    ['Just leave it', 'Just leave it'],
    ['Massage her nose', 'Massage her nose'],
  ]) {
    await enSearch.fill(query)
    await page.locator('.results > small').waitFor({ timeout: 30000 })
    assert.ok((await page.locator('.results [role=option]').count()) > 0, 'English search: ' + query)
    assert.match(await page.locator('.results').innerText(), new RegExp(expected))
  }
  await setLang('ja')
  assert.match(await page.locator('.chapter h1').innerText(), /4月20日/)
  await page.locator('[data-node="apr20_0360"] .node-main').click()
  await page.locator('.drawer-title').waitFor()
  await page.locator('[data-node=apr20_0360].visited').waitFor()
  assert.equal(await page.locator('.drawer input[type=checkbox]').count(), 0)
  await page.locator('.drawer .close').click()
  const jaSearch = page.getByRole('combobox', { name: '攻略を検索' })
  for (const query of ['風子', '鼻を揉む']) {
    await jaSearch.fill(query)
    await page.locator('.results > small').waitFor({ timeout: 30000 })
    assert.ok((await page.locator('.results [role=option]').count()) > 0, 'Japanese search: ' + query)
  }
  await jaSearch.fill('はなをもむ')
  const reading = page.getByRole('option', { name: /鼻を揉む.*伊吹風子.*4月30日/ })
  await reading.waitFor()
  await jaSearch.press('ArrowDown')
  assert.equal(await reading.getAttribute('aria-selected'), 'true')
  await jaSearch.press('Enter')
  await page.waitForURL('**/ja/guide/fuuko?node=fuuko_0800')
  await page.locator('.drawer').getByText('鼻を揉む', { exact: true }).first().waitFor()
  await setLang('zh-CN')
  assert.equal(new URL(page.url()).searchParams.get('node'), 'fuuko_0800')

  // The text section is reachable and follows real chapter and node links with JavaScript disabled.
  {
    const noScript = await browser.newContext({
      javaScriptEnabled: false,
      extraHTTPHeaders: { Cookie: 'clannad:lang=ja', 'Accept-Language': 'zh-CN' },
    })
    try {
      const reader = await noScript.newPage()
      await reader.goto(url + '/en/guide/public/apr-20')
      assert.equal(await reader.locator('html').getAttribute('lang'), 'en')
      await reader.getByText('Read the chapter as text', { exact: true }).click()
      const reading = reader.locator('.chapter-reading')
      await reading.getByRole('heading', { name: 'Committed to Kotomi’s route' }).waitFor()
      const transition = reading.locator('a[href="/en/guide/kotomi#kotomi_0010"]')
      await transition.click()
      await reader.waitForURL('**/en/guide/kotomi#kotomi_0010')
      await reader.locator('.chapter-reading #kotomi_0010 h2').waitFor({ state: 'visible' })
    } finally {
      await noScript.close()
    }
  }

  // Ordinary menus without special outcomes still show the cue and choice jumps.
  await page.goto(url + '/zh/guide/public/apr-14?node=apr14_0020')
  await page.locator('.game-menu.current .menu-prompt').waitFor()
  for (const id of ['apr14_0060', 'apr14_0070']) {
    assert.equal(await page.locator('[data-node=' + id + ']').getAttribute('data-card-kind'), 'condition_branch')
  }
  const currentChoices = page.locator('.game-menu.current .menu-actions button')
  assert.equal(await currentChoices.count(), 2)
  await currentChoices.first().click()
  await page.waitForURL(/node=apr14_0030/)

  await page.goto(url + '/zh/guide/public/apr-25?node=apr25_0050')
  await page.locator('.game-menu.historical summary').click()
  await page.locator('.game-menu.historical .menu-actions button').first().click()
  await page.waitForURL(/node=apr25_0060/)

  await page.goto(url + '/en/guide/public/apr-20')
  await page.locator('[data-node=apr20_0410] .node-main').click()
  await page.waitForURL(/node=apr20_0410/)
  assert.match(await page.locator('.drawer .replay').innerText(), /Replay from.*school gate/i)
  assert.match(await page.locator('.drawer .continue').innerText(), /Continue to.*April 21/)
  await page.locator('.drawer .continue').click()
  await page.waitForURL(/node=apr20_0800/)
  await page.goto(url + '/en/guide/public/apr-18?node=apr18_0290')
  assert.equal(await page.locator('.menu-alternative').count(), 3)
  await page.locator('.drawer .close').click()
  await page.locator('.sidebar-collapse-btn').click()
  await page.locator('.rail-public-btn').click()
  const popover = await page.locator('.rail-public-popover').boundingBox()
  const heading = await page.locator('.chapter h1').boundingBox()
  assert.ok(popover && heading && popover.y >= heading.y + heading.height)
  await page.keyboard.press('Escape')
  await page.locator('.sidebar-collapse-btn').click()
  await page.setViewportSize({ width: 320, height: 640 })
  await page.locator('.guide-help-btn').click()
  await page.locator('.guide-dialog').waitFor()
  for (const tab of await tabs.all()) {
    await tab.click()
    assert.ok(await dialog.getByRole('tabpanel').evaluate(el => {
      el.scrollTop = el.scrollHeight
      return el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + el.scrollTop + 1 &&
        [...el.querySelectorAll('.node, dt, dd, li')].every(item =>
          item.scrollWidth <= item.clientWidth + 1 && item.scrollHeight <= item.clientHeight + 1)
    }), 'Every mobile legend row fits and the last one is reachable')
  }
  assert.equal(await dialog.locator('.event-legend li').count(), 8)
  await page.keyboard.press('Escape')
  await page.locator('.guide-help-btn:focus').waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })

  await page.goto(url + '/en/guide/misae?node=missing')
  await page.waitForURL(url + '/en/guide/misae')
  await page.setViewportSize({ width: 900, height: 768 })
  await page.locator('.companion-btn').press('Enter')
  await page.locator('.drawer:focus-within .companion-panel').waitFor()
  await page.locator('.site-header .menu').click()
  await page.locator('.nav.open a:focus').waitFor()
  assert.equal(await page.locator('.drawer').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.site-header .menu:focus').waitFor()
  await page.goto(url + '/en/guide/misae#tomoyo_0950')
  await page.waitForURL('**/en/guide/tomoyo?node=tomoyo_0950')
  await page.locator('.drawer').waitFor()
  await page.setViewportSize({ width: 960, height: 768 })
  await page.locator('.companion-btn').press('Enter')
  await page.locator('.drawer:focus-within .companion-panel').waitFor()
  await page.locator('.sidebar-collapse-btn').click()
  await page.locator('.app[data-sidebar-collapsed=false]').waitFor()
  assert.equal(await page.locator('.drawer').count(), 0)
  await page.locator('.chapter-reading summary').click()
  await page.locator('.return-public-link').click()
  await page.locator('.chapter-reading:not([open])').waitFor()
  await page.goto(url + '/en/guide/public/apr-18')
  assert.equal(await page.locator('.tools > :not(.chapter-reading)').count(), 0)
  await page.locator('.chapter-reading summary').click()
  await page.locator('#apr18_0290 a[href$="#apr18_0310"]').first().click()
  await page.locator('.chapter-reading[open] #apr18_0310:focus').waitFor()
  await page.locator('.chapter-reading header button').click()
  await page.locator('.chapter-reading:not([open])').waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })

  // P49 live menu, retry and exit outcomes.
  await page.goto(url + '/zh/guide/fuuko?node=fuuko_0190')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .menu-choice').first().waitFor()
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  const p49Choices = page.locator('.drawer .menu-choice')
  assert.match(await p49Choices.nth(0).innerText(), /用鼻子喝饮料/)
  assert.match(await p49Choices.nth(2).innerText(), /失败，返回本菜单/)
  assert.doesNotMatch(await p49Choices.nth(2).innerText(), /前进\/达成/)
  assert.match(await p49Choices.nth(2).innerText(), /重试：返回本菜单/)
  assert.match(await p49Choices.nth(4).innerText(), /离开菜单/)
  const fuukoExport = await exportNode(url, '/zh/guide-markdown/fuuko', 'fuuko_0190')
  const choiceLabels = await p49Choices.locator('.menu-choice-text > span:first-of-type').allTextContents()
  assertWordingInOrder(fuukoExport, choiceLabels)
  for (const [index, outcome] of (await p49Choices.locator('small').allInnerTexts()).entries()) {
    const line = fuukoExport.split('\n').find(line => line.startsWith((index + 1) + '. ') && line.includes(choiceLabels[index]))
    assert.ok(line?.includes(outcome), 'Outcome stays with its own numbered choice: ' + outcome)
    if (index < 2) {
      assert.ok(line?.includes('条件性重试') && line.includes('/zh/guide/fuuko#fuuko_0190'), 'Conditional retry stays scoped')
    }
  }
  await p49Choices.last().locator('button').click()
  await page.waitForURL(/node=fuuko_0220/)
  await page.goto(url + '/zh/guide/fuuko?node=fuuko_0410')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  assert.equal(await page.locator('.drawer .jump').count(), 0)
  await page.locator('.drawer .retry-parent').click()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('node') === 'fuuko_0190')

  // Repeated appearances of one physical menu must keep every chart option.
  await page.goto(url + '/zh/guide/fuuko')
  const occurrences = [
    ['fuuko_1030', ['fuuko_1040', 'fuuko_1050', 'fuuko_1060']],
    ['fuuko_1070', ['fuuko_1080', 'fuuko_1090', 'fuuko_1100']],
    ['fuuko_1110', ['fuuko_1120', 'fuuko_1130', 'fuuko_1140']],
  ] as const
  const choiceNodes = occurrences.flatMap(([, ids]) => [...ids])
  for (const [parent, ownChoices] of occurrences) {
    const successors = page.locator(`[data-kind="flow"][data-from="${parent}"]`)
    for (const own of ownChoices) {
      await page.locator(`[data-kind="flow"][data-from="${parent}"][data-to="${own}"]`)
        .waitFor({ state: 'attached' })
    }
    const targets = await successors.evaluateAll((edges) => edges.map((edge) => edge.getAttribute('data-to')))
    assert.deepEqual(targets.filter((id) => id && choiceNodes.some((choice) => choice === id)).sort(),
      [...ownChoices].sort(), parent + ' must connect only to its own options')
  }

  // P50 titles, prerequisites and referenced conditional menus.
  await page.goto(url + '/zh/guide/fuuko?node=fuuko_0820')
  await page.locator('.node').first().waitFor()
  const p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /风子使/)
  assert.match(p50Text, /风子大师/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /捏捏鼻子/)
  await page.goto(url + '/zh/guide/fuuko?node=fuuko_0090')
  await page.locator('.node').first().waitFor()
  await page.locator('.script-note').waitFor()
  assert.equal(await page.locator('p.script-note:visible').count(), 1)
  assert.match(await page.locator('.script-note').innerText(), /4月24日/)
  assert.equal(await page.locator('.game-menu.current').count(), 0)
  assert.equal(await page.locator('.game-menu.referenced').count(), 1)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /相关条件选项/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /条件性返回/)
  assert.equal(await page.locator('.game-menu.referenced .menu-choice').count(), 5)
  await setLang('en')
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Related condition choices/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Make her drink juice/)
  await setLang('ja')
  assert.match(await page.locator('.game-menu.referenced').innerText(), /関連する条件選択肢/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /鼻からジュースを飲ませる/)
  await setLang('zh-CN')

  await page.locator('.game-menu.referenced .menu-actions button').first().click()
  await page.waitForURL(/node=fuuko_0200/)

  // Compare both choices of every final-shot variant against the rendered Steam menu, in every locale.
  await page.goto(url + '/zh/guide/nagisa?node=nagisa_1630')
  await page.locator('.node').first().waitFor()
  for (const [lang, prefix, activeLabel] of [
    ['en', 'en', 'Drawn in this guide'],
    ['ja', 'ja', 'この攻略図の分岐'],
    ['zh-CN', 'zh', '当前攻略图'],
  ] as const) {
    await setLang(lang)
    const variants = page.locator('.drawer .menu-variants')
    const list = variants.locator('ul > li')
    assert.equal(await list.count(), 4)
    assert.equal(await list.locator('ol button').count(), 8)
    const drawn = page.locator('.game-menu.current')
    assert.ok((await drawn.innerText()).includes(activeLabel))
    assert.equal(await drawn.locator('.menu-choice .menu-actions button').count(), 2)
    const variantLines = await list.evaluateAll(entries => entries.map(entry => [
      entry.querySelector('strong')?.textContent ?? '',
      ...[...entry.querySelectorAll('ol > li')].map(choice => choice.textContent ?? ''),
    ]))
    const markdown = await exportNode(url, '/' + prefix + '/guide-markdown/nagisa', 'nagisa_1630')
    const activeChoices = await drawn.locator('.menu-choice-text > span:first-of-type').allTextContents()
    assertWordingInOrder(markdown, [activeLabel, ...activeChoices])
    assertWordingInOrder(markdown, ['#nagisa_1640)', '#nagisa_1650)'])
    const plainMarkdown = markdown.replace(/\[([^\]]+)\]\(https:[^)]+\)/g, '$1')
    let offset = 0
    for (const [partner, first, second] of variantLines) {
      const block = '- ' + partner + '\n  1. ' + first + '\n  2. ' + second
      const index = plainMarkdown.indexOf(block, offset)
      assert.ok(index >= 0, prefix + ' variant stays grouped beneath ' + partner)
      offset = index + block.length
    }
  }

  // P61 terminal results remain distinct in English.
  await page.goto(url + '/zh/guide/gunfight')
  await page.locator('.node').first().waitFor()
  await setLang('en')
  const p61Cards = await page.locator('.node-main strong').allInnerTexts()
  for (const ending of [
    'Amateur Baseball Good Ending',
    'Loss by 1 run',
    'Loss by 2 runs',
    'Game called off',
  ])
    assert.ok(p61Cards.some((text) => text.includes(ending)), 'P61 terminal missing: ' + ending)
  await setLang('zh-CN')

  await page.goto(url + '/zh/guide/tomoyo')
  await page.locator('.lang select:enabled').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const id of ['tomoyo_0720', 'tomoyo_0760']) {
    const card = page.locator('[data-node=' + id + ']')
    assert.equal(await card.getAttribute('data-card-kind'), 'event')
    assert.equal(await card.evaluate(el => (el as HTMLElement).offsetHeight), 43)
  }
  assert.equal(await page.locator('[data-node=tomoyo_0940]').getAttribute('data-card-kind'), 'orb')
  assert.equal(await page.locator('[data-node=tomoyo_0880]').getAttribute('data-card-kind'), 'option')

  // The May cat condition opens the actual April 20 event in every language.
  for (const [lang, locale, question, yes, no, event] of [
    ['zh-CN', 'zh', '4月20日，找到了美佐枝的猫', '是', '否', '找到了美佐枝的猫'],
    ['en', 'en', 'April 20: found Misae’s cat', 'Yes', 'No', 'Found Misae’s cat'],
    ['ja', 'ja', '4月20日に美佐枝の猫を見つけたか', 'はい', 'いいえ', '美佐枝の猫を見つけた'],
  ] as const) {
    await page.goto(url + '/' + locale + '/guide/tomoyo?node=tomoyo_0840')
    await page.getByRole('heading', { name: question, exact: true }).waitFor()
    assert.equal(await page.locator('[data-node="tomoyo_0850"] .node-main strong').innerText(), yes)
    assert.equal(await page.locator('[data-node="tomoyo_0860"] .node-main strong').innerText(), no)
    await page.locator('.drawer').getByRole('button', { name: event }).click()
    await page.locator('[data-node="apr20_0810"].focused').waitFor()
    assert.equal(new URL(page.url()).pathname, '/' + locale + '/guide/public/apr-20')
    assert.equal(new URL(page.url()).searchParams.get('node'), 'apr20_0810')
    await page.getByRole('heading', { name: event, exact: true }).waitFor()

    await page.goto(url + '/' + locale + '/guide/tomoyo?node=tomoyo_0870')
    // The separate choice advice links to the actual menus and options, not the flag event.
    const tokens = page.locator('.drawer .token-ref')
    await tokens.first().waitFor()
    const links = await tokens.evaluateAll((anchors) =>
      anchors.map((anchor) => {
        const target = new URL((anchor as HTMLAnchorElement).href)
        return { id: target.searchParams.get('node'), path: target.pathname, label: anchor.textContent }
      }),
    )
    const index = JSON.parse(
      readFileSync(new URL('../data/locales/' + locale + '/node-index.json', import.meta.url), 'utf8'),
    ) as Record<string, { sectionId: string; text: string }>
    const expectedIds = [
      'apr18_0860', 'apr18_0870', 'apr20_0120', 'apr20_0160', 'apr20_0180',
      'apr20_0190', 'apr20_0200', 'apr20_0210', 'apr20_0230',
      'tomoyo_0880',
    ]
    assert.deepEqual(
      links,
      expectedIds.map((id) => ({ id, path: '/' + locale + '/guide/' + index[id].sectionId, label: index[id].text })),
      lang + ' exact cat-route choice links',
    )
    await page.locator('.drawer .close').click()
  }
  // Linked advice and caution use the target card's locale text, not a prose copy.
  for (const [lang, locale] of [['zh-CN', 'zh'], ['en', 'en'], ['ja', 'ja']] as const) {
    await setLang(lang)
    const index = JSON.parse(
      readFileSync(new URL('../data/locales/' + locale + '/node-index.json', import.meta.url), 'utf8'),
    ) as Record<string, { sectionId: string; text: string }>
    for (const [source, target] of [
      ['apr23_0500', 'apr22_0680'],
      ['apr24_0490', 'apr22_0440'],
      ['apr24_0490', 'apr23_0570'],
      ['nagisa_1330', 'after_story_1810'],
    ]) {
      await page.goto(url + '/' + locale + '/guide/' + index[source].sectionId + '?node=' + source)
      const targetPath = '/' + locale + '/guide/' + index[target].sectionId
      const link = page.locator('.drawer .token-ref[href*="node=' + target + '"]')
      await link.waitFor()
      assert.equal(await link.textContent(), index[target].text, lang + ' ' + target + ' exact option label')
      const destination = new URL((await link.getAttribute('href'))!, url)
      assert.equal(destination.pathname, targetPath)
      assert.equal(destination.searchParams.get('node'), target)
      await link.click()
      await page.locator('[data-node="' + target + '"].focused').waitFor()
      assert.equal(new URL(page.url()).pathname, targetPath)
    }
  }
  await setLang('zh-CN')

  // Current progress keys survive a reload without compatibility migration.
  await page.evaluate(() =>
    localStorage.setItem(
      'clannad:progress',
      JSON.stringify(['apr26_0010', 'apr21_0080', '光玉 1', 'FakeGF']),
    ),
  )
  await page.reload()
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
    return saved.includes('apr21_0080') && saved.includes('apr26_0010')
  })
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')), [
    'apr26_0010',
    'apr21_0080',
    '光玉 1',
    'FakeGF',
  ])
  await page.locator('.companion-btn').click()
  await page.locator('[data-companion-tab="progress"]').click()
  await page.getByLabel('当前光玉数', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('当前光玉数', { exact: true }).inputValue(), '1')
  await waitChecked('伪女友事件')
  assert.ok(await page.getByLabel('伪女友事件', { exact: true }).isChecked())
  await page.locator('.drawer .close').click()

  async function assertCentered(id: string) {
    await page.locator('.node.focused[data-node="' + id + '"]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => {
      const pane = document.querySelector<HTMLElement>('.viewport')!
      const card = pane.querySelector('.node.focused')!.getBoundingClientRect()
      const bounds = pane.getBoundingClientRect()
      const bottom = Math.min(bounds.bottom, innerWidth <= 760
        ? document.querySelector('.drawer')!.getBoundingClientRect().top : innerHeight)
      const x = card.left + card.width / 2
      const y = card.top + card.height / 2
      return Math.abs(y - (bounds.top + bottom) / 2) < 3 &&
        x > bounds.left && x < bounds.right && document.elementFromPoint(x, y)?.closest('.node.focused')
    })
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), await page.evaluate(() => innerHeight))
  }

  await page.evaluate(() => localStorage.setItem('clannad:zoom', '1.25'))
  await page.goto(url + '/en/guide/public/apr-20?node=apr20_0360')
  await page.locator('.zoom-reset').filter({ hasText: '125%' }).waitFor()
  await assertCentered('apr20_0360')
  await page.locator('.zoom-reset').click()
  await assertCentered('apr20_0360')
  await setLang('ja')
  await assertCentered('apr20_0360')
  const beforeClose = await page.locator('.viewport').evaluate(el => el.scrollTop)
  assert.ok(beforeClose > 300)
  await page.locator('.drawer .close').click()
  await page.locator('.drawer').waitFor({ state: 'detached' })
  assert.ok(Math.abs(await page.locator('.viewport').evaluate(el => el.scrollTop) - beforeClose) < 3)
  await page.goto(url + '/en/guide/public/apr-14?node=fuuko_0800')
  await page.waitForURL('**/en/guide/fuuko?node=fuuko_0800')
  await assertCentered('fuuko_0800')
  await page.goto(url + '/en/guide/fuuko#fuuko_0800')
  await page.waitForURL('**/en/guide/fuuko?node=fuuko_0800')
  await assertCentered('fuuko_0800')
  await page.locator('.chapter-reading summary').click()
  await page.locator('.chapter-reading #fuuko_0800 a[data-chart]').click()
  await assertCentered('fuuko_0800')
  for (const width of [760, 761]) {
    await page.setViewportSize({ width, height: 900 })
    await assertCentered('fuuko_0800')
    assert.equal(await page.locator('.drawer').evaluate(el => el.clientWidth === innerWidth), width === 760,
      'Bottom sheet ends at 760px')
  }
  await page.evaluate(() => localStorage.removeItem('clannad:zoom'))

  // Mobile layout and localized controls.
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(url + '/zh/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  const mobile = await page.evaluate(() => {
    const mast = document.querySelector<HTMLElement>('.site-header')
    const brand = document.querySelector<HTMLElement>('.brand')
    const search = document.querySelector<HTMLInputElement>('.search input')
    const skip = document.querySelector<HTMLElement>('.skip-link')
    const zoomFit = [...document.querySelectorAll<HTMLElement>('.zoom button')].at(-1)
    if (!mast || !brand || !search || !skip) throw new Error('mobile controls missing')
    return {
      mastBg: getComputedStyle(mast).backgroundColor,
      brandColor: getComputedStyle(brand).color,
      searchWidth: search.clientWidth,
      skip: skip.getBoundingClientRect().toJSON(),
      zoomFit: zoomFit?.textContent,
    }
  })
  assert.match(mobile.mastBg, /^rgba?\(255, 255, 255/, 'Light translucent header surface')
  assert.equal(mobile.brandColor, 'rgb(27, 43, 58)', 'Deep twilight-slate brand ink')
  assert.ok(mobile.searchWidth > 200, 'Mobile search field must be usable')
  assert.ok(mobile.skip.top < 0, 'Skip link stays out of the layout until focused')
  assert.equal(mobile.zoomFit, '全图')
  await page.locator('.skip-link').focus()
  await page.waitForTimeout(100)
  const skipBox = await page.locator('.skip-link').boundingBox()
  assert.ok(skipBox && skipBox.y >= 0, 'Skip link shows on focus')
  await setLang('en')
  assert.equal(await page.locator('.zoom button').last().innerText(), 'Fit')
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 320)
  await page.getByRole('combobox', { name: 'Search the guide' }).fill('massage her nose')
  const narrowResults = page.locator('.results')
  await narrowResults.getByRole('option').first().waitFor()
  const resultsBox = await narrowResults.boundingBox()
  assert.ok(resultsBox && resultsBox.x >= 0 && resultsBox.x + resultsBox.width <= 320, 'Search results fit at 320px')
  await narrowResults.getByRole('option').first().click()
  await page.waitForURL('**/en/guide/fuuko?node=fuuko_0800')
  await assertCentered('fuuko_0800')
  await page.locator('.viewport').evaluate(el => { el.scrollTop = 0 })
  await enSearch.fill('massage her nose')
  await narrowResults.getByRole('option').first().click()
  await assertCentered('fuuko_0800')
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-ssr-mobile-en.png') })

  // Verify self-hosted IBM Plex fonts loaded per locale with zero Google Fonts requests.
  for (const [localePath, expectedFamily] of [
    ['/en/', 'IBM Plex Sans'],
    ['/zh/', 'IBM Plex Sans SC'],
    ['/ja/', 'IBM Plex Sans JP'],
  ] as const) {
    await page.goto(url + localePath, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const loadedFamilies = await page.evaluate(() =>
      [...document.fonts]
        .filter((face) => face.status === 'loaded')
        .map((face) => face.family.replace(/^['"]|['"]$/g, '')),
    )
    assert.ok(
      loadedFamilies.includes(expectedFamily),
      `${localePath} must load self-hosted ${expectedFamily} (loaded: ${[...new Set(loadedFamilies)].join(', ')})`,
    )
  }

  // Returning players see a client-side continue link on the homepage with zero hydration mismatch.
  await page.goto(url + '/zh/')
  await page.locator('.home-continue-link').waitFor()
  assert.match(await page.locator('.home-continue-link').innerText(), /继续上次标记的章节/)
  assert.equal(await page.locator('.home-continue-link').getAttribute('href'), '/zh/guide/public/apr-21')

  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    for (const lang of ['zh', 'en', 'ja']) {
      await page.goto(url + '/' + lang + '/buy')
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.locator('table th').count(), 4)
      assert.ok(await page.locator('table').evaluate(table => {
        const wrapper = table.parentElement!
        return wrapper.scrollWidth <= wrapper.clientWidth
      }), lang + ' Buy table fits at ' + width)
    }
  }

  // Compare the same localized navigation before and after entering a chapter.
  for (const [lang, guide, events] of [
    ['zh', '攻略手册', '特殊事件（14）'],
    ['en', 'Guide', 'Special Events (14)'],
    ['ja', '攻略ガイド', '特殊イベント（14）'],
  ]) {
    const navPage = await browser.newPage({ reducedMotion: 'reduce' })
    for (const [width, height] of [[1024, 768], [390, 844], [320, 640]]) {
      await navPage.setViewportSize({ width, height })
      const header = navPage.locator('.site-header')
      const geometry = () => header.locator('.site-brand, nav a, select').evaluateAll(elements =>
        elements.map(el => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [el.textContent, el.getAttribute('href'), x, y, width, height]
        }))
      await navPage.goto(url + '/' + lang + '/')
      await navPage.evaluate(() => document.fonts.ready)
      const home = await geometry()
      assert.equal(home.length, 6)
      assert.equal(home[1][0], guide)
      for (const path of ['timeline', 'guide/public/apr-20']) {
        await navPage.goto(url + '/' + lang + '/' + path)
        await header.locator('select:enabled').waitFor()
        await navPage.evaluate(() => document.fonts.ready)
        assert.deepEqual(await geometry(), home, lang + ' ' + width + ' ' + path)
        assert.equal(await header.locator('nav a').count(), 4)
        assert.equal(await header.locator('.search, .mast-btn').count(), 0)
        assert.ok(await navPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      assert.equal(await header.locator('nav a[aria-current=page]').innerText(), guide)
      assert.ok(await navPage.locator('.mast').evaluate(bar => {
        const rect = bar.getBoundingClientRect()
        let right = 0
        return rect.height === 44 && rect.top === document.querySelector('.site-header')!.getBoundingClientRect().bottom &&
          rect.bottom <= document.querySelector('.chapter')!.getBoundingClientRect().top &&
          (innerWidth < 960 || rect.bottom === 92) &&
          ['.search input', '.spoiler-btn', '.guide-help-btn', '.companion-btn'].every(selector => {
            const box = bar.querySelector(selector)!.getBoundingClientRect()
            const fits = box.width > 0 && box.left >= right && box.right <= innerWidth &&
              box.top >= rect.top && box.bottom <= rect.bottom
            right = box.right
            return fits
          })
      }), lang + ' toolbar at ' + width)
    }
    const reading = navPage.locator('.chapter-reading')
    await reading.locator('summary').click()
    assert.doesNotMatch(await reading.innerText(), /KamiKey|KeyFC|2008/)
    await reading.locator('section > p a small').waitFor()
    await reading.locator('header button').click()
    await navPage.evaluate(() => localStorage.setItem('clannad:progress',
      JSON.stringify(['sunohara_0130', 'fuuko_0850', '64HIT', 'nagisa_1330'])))
    await navPage.reload()
    await navPage.locator('.companion-btn').click()
    await navPage.getByRole('button', { name: events, exact: true }).click()
    assert.equal(await navPage.locator('[data-pick-target]').count(), 14)
    await navPage.locator('[data-plan-filter=incomplete]').click()
    const remaining = await navPage.locator('[data-pick-target]').evaluateAll(items =>
      items.map(item => item.getAttribute('data-pick-target')))
    assert.equal(remaining.length, 11)
    for (const id of ['sunohara_0130', 'tomoyo_0520', 'nagisa_1330']) assert.ok(!remaining.includes(id))
    for (const id of ['sunohara_0170', 'fuuko_0850', 'nagisa_1360']) assert.ok(remaining.includes(id))
    await navPage.close()
  }

  // Narrow mobile (320px): clean site navigation and zero horizontal overflow across locales.
  await page.setViewportSize({ width: 320, height: 640 })
  for (const narrowPath of [
    '/zh/',
    '/en/',
    '/ja/',
    '/zh/timeline',
    '/en/timeline',
    '/ja/timeline',
    '/zh/buy',
    '/en/buy',
    '/ja/buy',
    '/zh/about',
    '/en/about',
    '/ja/about',
    '/zh/guide/public/apr-20',
    '/en/guide/public/apr-20',
    '/ja/guide/public/apr-20',
  ]) {
    await page.goto(url + narrowPath, { waitUntil: 'load' })
    if (narrowPath.includes('/guide/')) {
      await page.locator('.node').first().waitFor()
      assert.ok(await page.evaluate(() => {
        const mast = document.querySelector('.mast')!
        const row = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top
        return document.documentElement.scrollHeight === innerHeight && mast.scrollWidth <= innerWidth &&
          Math.abs(row('.search') - row('.companion-btn')) < 3 && row('.search') > row('.menu')
      }), narrowPath + ' fits two header rows and one viewport')
    } else {
      await page.locator('.site-header nav a').first().waitFor()
      await page.evaluate(() => document.fonts.ready)
      if (narrowPath.endsWith('/timeline')) await checkTimeline()
      if (narrowPath.endsWith('/')) {
        assert.ok(await page.locator('.home-actions a').first().evaluate(link => {
          const rect = link.getBoundingClientRect()
          return rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight
        }), narrowPath + ' walkthrough action above the fold')
      }
      if (narrowPath.endsWith('/buy')) {
        assert.ok(await page.locator('.comparison-hint').isVisible())
        assert.match(await page.locator('th').nth(2).innerText(), /\.sav/)
      }
      if (narrowPath === '/ja/about') assert.doesNotMatch(await page.locator('article').innerText(), /\*\*/)
      assert.ok(await page.locator('.site-header').evaluate(header => {
        const nav = header.querySelector('nav')!
        return header.clientHeight <= 100 && nav.scrollWidth <= nav.clientWidth
      }), narrowPath + ' header fits in two rows')
    }
    const narrowCheck = await page.evaluate(() => {
      const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.site-header nav a')]
      return {
        scrollWidth: document.documentElement.scrollWidth,
        navCount: navLinks.length,
        overflowingNav: navLinks
          .map((link) => {
            const rect = link.getBoundingClientRect()
            return { text: link.textContent?.trim() ?? '', right: rect.right, width: rect.width }
          })
          .filter((item) => item.width <= 0 || item.right > 320.5),
        externalArrowsInNav: navLinks.filter((link) => /↗/.test(link.textContent ?? '')).length,
      }
    })
    assert.ok(
      narrowCheck.scrollWidth <= 320,
      `${narrowPath} must not overflow 320px width (got ${narrowCheck.scrollWidth})`,
    )
    assert.deepEqual(
      narrowCheck.overflowingNav,
      [],
      `${narrowPath} header nav links must stay within 320px viewport`,
    )
    assert.equal(
      narrowCheck.externalArrowsInNav,
      0,
      `${narrowPath} internal header nav links must not include external arrows`,
    )
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // A rejected detail resource must surface a localized error, and retrying by
  // full reload must recover at the same URL including the node search.
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    const retryPage = await context.newPage()
    const retryErrors: string[] = []
    retryPage.on('pageerror', (error: Error) => retryErrors.push(error.message))
    try {
      await retryPage.goto(url + '/zh/guide/public/apr-20')
      await retryPage.locator('.node').first().waitFor()
      let failed = false
      const nodeIndexChunk = /\/assets\/node-index-[^/]+\.js/
      await retryPage.route(nodeIndexChunk, async (route) => {
        if (failed) return route.continue()
        failed = true
        await route.abort('failed')
      })
      await retryPage.locator('[data-node="apr20_0360"] .node-main').click()
      await retryPage.locator('.load-error').waitFor()
      assert.ok(failed, 'The node index chunk must fail once')
      const failedUrl = retryPage.url()
      assert.match(failedUrl, /node=apr20_0360/)
      assert.match(await retryPage.locator('.load-error').innerText(), /载入失败/)
      await retryPage.unroute(nodeIndexChunk)
      await retryPage.locator('.load-error button').click()
      await retryPage.getByRole('heading', { name: '心跳☆高中' }).waitFor()
      assert.equal(retryPage.url(), failedUrl)
      assert.equal(await retryPage.locator('.load-error').count(), 0)
      assert.deepEqual(retryErrors, [])
    } finally {
      await context.close()
    }
  }

  await page.goto(url + '/en/guide/after-story?node=after_story_0810')
  const badgeCard = page.locator('.node[data-node=after_story_0810]')
  await badgeCard.waitFor()
  await page.locator('.drawer').waitFor()
  assert.equal(await page.locator('.spoiler-btn').getAttribute('aria-pressed'), 'true')
  for (const area of [badgeCard, page.locator('.drawer'), page.locator('.chapter-reading')]) {
    assert.match(await area.textContent() ?? '', /Name hidden for spoilers/)
  }
  const shielded = page.locator('.node, .drawer, .chapter-reading')
  assert.doesNotMatch((await shielded.allTextContents()).join(' '), /Ushio|汐/)
  assert.equal(await shielded.locator('[title*="Ushio"]').count(), 0)
  const birth = page.locator('[data-node="after_story_1610"] .node-main strong')
  assert.equal(await birth.innerText(), 'Late Arc')
  assert.doesNotMatch((await shielded.allTextContents()).join(' '), /Birth arc/)
  const branchLink = page.locator('.chapter-reading #after_story_1720 a[href$="#after_story_1750"]')
  assert.equal(await branchLink.textContent(), 'Late Branch')
  await page.locator('.drawer .close').click()
  for (const [id, letter] of [['1751', 'A'], ['1811', 'B'], ['1831', 'C']]) {
    const gate = 'after_story_' + id
    await page.goto(url + '/en/guide/after-story?node=' + gate)
    await page.locator('.drawer').waitFor()
    for (const area of [page.locator('.node[data-node=' + gate + ']'), page.locator('.drawer'), page.locator('.chapter-reading #' + gate)]) {
      assert.match(await area.textContent() ?? '', new RegExp('Late Orb ' + letter))
      assert.doesNotMatch(await area.textContent() ?? '', /(?:Naoyuki|Fuko|Kouko)’s Light Orb/)
    }
    await page.locator('.drawer .close').click()
  }
  await page.locator('.spoiler-btn').click()
  assert.match(await badgeCard.innerText(), /Ushio/)
  assert.equal(await branchLink.textContent(), 'Ushio')
  assert.equal(await birth.innerText(), 'Birth arc')

  const probe = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const field = probe.locator('.search input')
  const options = probe.locator('.results [role=option]')
  const arcReading = probe.locator('.chapter-reading')
  const arcHeading = arcReading.locator('#after_story_1610 h2')
  for (const [lang, original, masked] of [
    ['zh', '诞生篇', '终盘篇章'],
    ['ja', '誕生編', '終盤エピソード'],
    ['en', 'Birth arc', 'Late Arc'],
  ]) {
    await probe.goto(url + '/' + lang + '/guide/after-story')
    assert.equal(await probe.locator('.chapter h1').innerText(), 'AFTER STORY')
    assert.equal(await probe.locator('.chapter-eyebrow').count(), 0)
    await probe.locator('.lang select:enabled').waitFor()
    for (const [step, revealed] of [false, true, false].entries()) {
      if (step === 1) await probe.locator('.spoiler-banner button').click()
      if (step === 2) await probe.locator('.spoiler-btn').click()
      const expected = revealed ? original : masked
      assert.equal(await probe.locator('.spoiler-btn').getAttribute('aria-pressed'), String(!revealed))
      assert.equal(await probe.locator('.spoiler-banner').count(), revealed ? 0 : 1)
      assert.equal(await probe.locator('[data-node=after_story_1610] .node-main strong').innerText(), expected)
      assert.equal(await arcHeading.textContent(), expected)
      await field.fill(original)
      await options.locator('.result-text').filter({ hasText: expected }).first().waitFor()
      assert.equal(await options.first().locator('.result-text').textContent(), expected)
      if (!revealed) {
        assert.ok(!(await arcReading.textContent())?.includes(original))
        assert.ok(!(await options.allTextContents()).join(' ').includes(original))
      }
      await field.press('Escape')
    }
  }
  await field.fill('light orb')
  const protectedPreview = options.locator('.result-snippet').filter({ hasText: /Late Orb B/ })
  await protectedPreview.first().waitFor()
  assert.doesNotMatch((await options.allTextContents()).join(' '), /(?:Naoyuki|Fuko|Kouko)’s Light Orb|Ushio/)
  assert.equal(await options.locator('mark').first().evaluate(el => getComputedStyle(el).color), 'rgb(27, 43, 58)')
  await field.fill('Ushio')
  await options.locator('.result-snippet').filter({ hasText: 'Name hidden for spoilers' }).first().waitFor()
  assert.doesNotMatch((await options.allTextContents()).join(' '), /Ushio|汐/)
  for (const query of ['AFTERSTORY', 'Fūko', 'Ryo', 'Master']) {
    await field.fill(query)
    await options.first().waitFor()
  }
  await field.press('ArrowDown')
  assert.ok(await field.getAttribute('aria-activedescendant'))
  await probe.locator('.lang select').selectOption('ja')
  await probe.waitForURL('**/ja/guide/after-story')
  await options.filter({ hasText: '風子マスター' }).first().waitFor()
  assert.equal(await field.getAttribute('aria-activedescendant'), null)
  await field.press('Escape')
  await probe.locator('.lang select').selectOption('en')
  await probe.waitForURL('**/en/guide/after-story')
  const shield = probe.locator('.spoiler-btn')
  const localReveals = probe.locator('.companion-panel').getByRole('button', {
    name: /spoiler|reveal|hide orb sources/i, includeHidden: true,
  })
  await probe.getByRole('button', { name: 'Turn off Spoiler Shield' }).click()
  await probe.locator('.companion-btn').click()
  await probe.locator('[data-pick-target=fuuko_1860]').click()
  assert.match(await probe.locator('.planner-panel').innerText(), /Call out to Fuko in the hall/)
  await shield.click()
  assert.doesNotMatch(await probe.locator('.planner-panel').innerText(), /Call out to Fuko in the hall/)
  assert.equal(await localReveals.count(), 0)
  assert.doesNotMatch(await arcReading.textContent() ?? '', /Ushio/)
  await probe.locator('[data-companion-tab=progress]').click()
  const orbList = probe.locator('details').filter({ has: probe.locator('[data-orb-source]') })
  await orbList.locator('summary').click()
  assert.equal(await orbList.locator('[data-orb-source]').count(), 14)
  assert.doesNotMatch(await orbList.innerText(), /Fuko’s Light Orb/)
  assert.equal(await localReveals.count(), 0)
  await shield.click()
  assert.match(await orbList.innerText(), /Fuko’s Light Orb/)
  assert.doesNotMatch(await orbList.innerText(), /Obtain /)
  await shield.click()
  assert.doesNotMatch(await orbList.innerText(), /Fuko’s Light Orb/)
  await probe.close()

  const offlinePage = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const plannerRequests: string[] = []
  offlinePage.on('request', request => {
    if (/companion-panel-|guide-planner-data/.test(request.url())) plannerRequests.push(request.url())
  })
  await offlinePage.goto(url + '/en/guide/misae')
  await offlinePage.waitForFunction(() => !!navigator.serviceWorker.controller)
  assert.deepEqual(plannerRequests, [])
  await offlinePage.context().setOffline(true)
  await offlinePage.locator('.companion-btn').click()
  const retry = offlinePage.getByRole('button', { name: 'Retry', exact: true })
  await retry.waitFor()
  const planTab = offlinePage.locator('[data-companion-tab=plan]')
  const progressTab = offlinePage.locator('[data-companion-tab=progress]')
  await planTab.press('ArrowRight')
  assert.equal(await progressTab.evaluate(el => document.activeElement === el), true)
  await offlinePage.locator('.orb-count button').last().click()
  assert.equal(await offlinePage.locator('.orb-count input').inputValue(), '1')
  const events = offlinePage.locator('.progress-panel .check input')
  assert.equal(await events.count(), 8)
  await events.first().check()
  assert.equal(await offlinePage.getByText('0 cards visited').count(), 0)
  await offlinePage.locator('.offline-guide[data-saved=false][data-offline-state=available]').waitFor()
  const fields = new Array<number>(120).fill(0)
  fields[0] = 6
  await offlinePage.locator('.save-import input[accept=".sav"]').setInputFiles({
    name: 'offline.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(syntheticGlobal(fields)),
  })
  await offlinePage.locator('.save-result[data-kind=global]').waitFor()
  assert.equal(await offlinePage.locator('.orb-count input').inputValue(), '6')
  await progressTab.press('Home')
  await offlinePage.context().setOffline(false)
  await retry.click()
  await offlinePage.locator('[data-plan-target]').waitFor()
  // A stalled status port must not leave progress controls bound to the previous locale.
  await offlinePage.clock.install()
  await offlinePage.evaluate(() => {
    const post = ServiceWorker.prototype.postMessage
    ServiceWorker.prototype.postMessage = function (message, transfer) {
      if (message.type === 'status') {
        const port = (transfer as MessagePort[])[0]
        if (message.lang === 'en') port.postMessage({ type: 'status', lang: 'en', savedAt: 42 })
        else {
          ServiceWorker.prototype.postMessage = post
          port.postMessage({ type: 'status', lang: 'en', savedAt: 42 })
          setTimeout(() => port.postMessage({ type: 'progress', lang: 'ja', completed: 1, total: 2 }), 20_000)
        }
        return
      }
      post.call(this, message, transfer as StructuredSerializeOptions)
    }
  })
  await progressTab.click()
  await offlinePage.locator('.offline-guide[data-saved=true]').waitFor()
  await offlinePage.locator('.lang select').selectOption('ja')
  await offlinePage.locator('.offline-guide[data-saved=false][data-offline-state=loading]').waitFor()
  await offlinePage.clock.fastForward(20_000)
  await offlinePage.locator('.offline-guide progress').waitFor()
  await offlinePage.clock.fastForward(15_000)
  assert.equal(await offlinePage.locator('.offline-guide').getAttribute('data-offline-state'), 'busy')
  await offlinePage.clock.fastForward(16_000)
  await offlinePage.locator('.offline-guide[data-offline-state=error]').waitFor()
  await offlinePage.evaluate(() => window.dispatchEvent(new Event('online')))
  await offlinePage.locator('.offline-guide[data-offline-state=available][data-saved=false]').waitFor()
  await offlinePage.close()

  // Companion drawer (planner + progress) loads on demand and the overlay survives a cross-chapter jump.
  const plannerPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const bundles: string[] = []
  const plannerErrors: string[] = []
  plannerPage.on('request', request => {
    if (/\/assets\/companion-panel-[^/]+\.js/.test(request.url())) bundles.push(request.url())
    assert.ok(!request.url().includes('reachability.bdd'))
  })
  plannerPage.on('pageerror', error => plannerErrors.push(error.message))
  await plannerPage.goto(url + '/en/guide/public/apr-14')
  await plannerPage.locator('.node').first().waitFor()
  assert.deepEqual(bundles, [], 'companion graph is absent from initial guide requests')
  await plannerPage.locator('.companion-btn').click()
  const target = plannerPage.locator('[data-plan-target]')
  await target.waitFor()
  const cards = plannerPage.locator('[data-pick-target]')
  const active = plannerPage.locator('[data-active-target]')
  const changeTarget = plannerPage.locator('[data-change-target]')
  const pick = (id: string) => plannerPage.locator('[data-pick-target="' + id + '"]').click()
  const targetLabels = await cards.evaluateAll(items => items.map(item => item.getAttribute('aria-label')))
  assert.equal(targetLabels.length, 48)
  assert.equal(await plannerPage.locator('[data-recommend-target]').first().getAttribute('data-recommend-target'), 'misae_0140')
  await plannerPage.locator('[data-plan-filter=bad]').click()
  assert.equal(await cards.count(), 29)
  await plannerPage.locator('[data-plan-filter=all]').click()
  await target.fill('Misae')
  assert.equal(await cards.count(), 2)
  await target.clear()
  assert.equal(new Set(targetLabels).size, targetLabels.length, 'ending targets have distinct labels')
  for (const [id, recipe, safeTag] of [
    ['fuuko_1860', /April 23, 24 or 25.*Stay like this.*May 11.*Can we stay like this\?/, 'Apr 24 · Stay like this'],
    ['fuuko_1870', /April 23 or 24.*Embrace her.*May 11.*Can we stay like this\?/, 'Apr 24 · Embrace her'],
    ['after_story_1860', /fewer than 13.*Say nothing.*exactly 13/],
  ] as const) {
    if (safeTag) {
      const card = plannerPage.locator('[data-pick-target="' + id + '"]')
      assert.equal(await plannerPage.locator('.spoiler-btn').getAttribute('aria-pressed'), 'true')
      assert.equal(await card.getByText(safeTag, { exact: true }).count(), 1)
      assert.ok((await card.getAttribute('aria-label'))?.endsWith(' · ' + safeTag))
    }
    await pick(id)
    assert.equal(await active.getByRole('button', { name: /spoiler|reveal/i }).count(), 0)
    if (safeTag) {
      const summaryTag = active.locator('div:has(> strong) + p')
      assert.equal(await summaryTag.textContent(), safeTag)
      assert.doesNotMatch(await summaryTag.innerText(), /Good Ending|dating Nagisa/i)
    }
    assert.doesNotMatch(await active.innerText(), recipe)
    await plannerPage.locator('.spoiler-btn').click()
    assert.match(await active.innerText(), recipe)
    if (id.startsWith('fuuko_')) assert.match(await active.innerText(), /Be THE man/)
    await plannerPage.locator('.spoiler-btn').click()
    assert.doesNotMatch(await active.innerText(), recipe)
    await changeTarget.click()
  }
  const overlayToggle = active.locator('[data-planner-overlay-toggle]')
  const pill = plannerPage.locator('.planner-target-pill')
  await pick('fuuko_1700')
  await active.locator('[data-plan-step] [data-plan-node=apr23_0550]').click()
  const keyCard = plannerPage.locator('.node.focused[data-node=apr23_0550][data-planner-node=critical]')
  await keyCard.getByText('✓ Key choice', { exact: true }).waitFor()
  await plannerPage.locator('[data-node=apr23_0530][data-planner-node=path]').waitFor()
  assert.equal(await plannerPage.locator('[data-planner-node=critical]:not([data-card-kind=option])').count(), 0)
  await active.locator('[data-plan-step]').last().scrollIntoViewIfNeeded()
  await pill.locator('button').first().click()
  assert.equal(await plannerPage.locator('.companion-panel').evaluate(el => el.parentElement?.scrollTop), 0)
  assert.equal(await overlayToggle.getAttribute('aria-pressed'), 'true')
  assert.equal(await overlayToggle.innerText(), 'Shown on flowchart')
  await overlayToggle.click()
  assert.equal(await pill.count(), 0)
  assert.equal(await plannerPage.locator('[data-planner-node], [data-planner-edge]').count(), 0)
  await overlayToggle.click()
  await pill.waitFor()
  await keyCard.waitFor()
  await changeTarget.click()
  await pick('tomoyo_0470')
  await plannerPage.locator('[data-plan-step] [data-plan-node=apr15_0120]').waitFor()
  await changeTarget.click()
  await pick('after_story_0590')
  await plannerPage.locator('.planner-panel[data-plan-status=blocked]').waitFor()
  const banner = plannerPage.locator('.planner-panel [role=status]')
  assert.equal(await banner.innerText(), 'Prerequisites')
  assert.equal(await plannerPage.locator('[data-plan-history], [data-plan-step]').count(), 0)
  await plannerPage.locator('[data-plan-unlock] summary').click()
  await plannerPage.locator('[data-plan-pivot=nagisa_2010]').waitFor()
  await plannerPage.locator('[data-plan-pivot=misae_0140]').click()
  assert.equal(await active.getAttribute('data-active-target'), 'misae_0140')
  await plannerPage.locator('.planner-panel[data-plan-status=conditional]').waitFor()
  assert.equal(bundles.length, 1, 'companion graph is requested exactly once on open')
  const decisions = plannerPage.locator('[data-plan-step]')
  assert.equal(await decisions.count(), 9)
  const conditionalLabel = 'Follow these 9 choices (additional route conditions apply)'
  assert.equal(await banner.innerText(), conditionalLabel)
  const freeNote = plannerPage.getByText('Unlisted choices do not affect this target', { exact: false })
  assert.equal(await freeNote.count(), 0)
  assert.equal(await plannerPage.locator('[data-plan-history]').count(), 0)
  const step = plannerPage.locator('[data-plan-step=critical] [data-plan-node=misae_0030]')
  const plannerLabels = JSON.parse(readFileSync(new URL('../data/locales/en/node-index.json', import.meta.url), 'utf8'))
  const notes = plannerPage.locator('[data-plan-notes]')
  const solver = createPathPlanner(generatePlanner())
  async function checkConditions(id: string) {
    const checks = solver.plan(id, []).conditions.filter(check => !check.modeled)
    assert.ok(checks.some(check => check.basis === 'aggregate'))
    assert.ok(checks.some(check => check.basis === 'routeState'))
    assert.ok(checks.some(check => check.basis === 'sourceGuard'))
    assert.equal(await notes.locator('summary').innerText(), 'Route notes (' + checks.length + ')')
    assert.equal(await notes.evaluate(el => el.hasAttribute('open')), false)
    await notes.locator('summary').click()
    const links = await notes.locator('a').evaluateAll(items => items.map(link => [
      link.getAttribute('href'), link.textContent?.trim(),
    ]))
    assert.deepEqual(links, checks.flatMap(({ node, branch }) =>
      (node === branch ? [node] : [node, branch]).map(key => [
        '/en/guide/' + plannerLabels[key].sectionId + '?node=' + key, plannerLabels[key].text,
      ])))
  }
  await checkConditions('misae_0140')
  // Desktop coexistence: clicking a step pans/focuses the card while keeping My Guide open!
  await notes.locator('[data-plan-node=apr18_0260]').click()
  await plannerPage.locator('.node.focused[data-node=apr18_0260]').waitFor()
  assert.equal(await plannerPage.locator('.companion-panel').count(), 1, 'Desktop keeps My Guide open when jumping to a step')
  assert.equal((await step.innerText()).trim(), plannerLabels.misae_0030.text)
  assert.equal(await target.count(), 0)
  assert.equal(await plannerPage.locator('.planner-panel [aria-pressed]:not([data-planner-overlay-toggle])').count(), 0)
  assert.equal(await active.getAttribute('data-active-target'), 'misae_0140')
  assert.equal(await plannerPage.locator('[data-plan-step=free], [data-plan-step=recommended]').count(), 0)
  assert.equal(await decisions.locator('[data-plan-node=misae_0040], strong').count(), 0)
  assert.equal(await decisions.locator('a').count(), await decisions.count())
  assert.doesNotMatch((await decisions.allInnerTexts()).join(' '), /✕|Avoid|Required|Recommended/)
  await step.click()
  const trapCard = plannerPage.locator('.node[data-node=misae_0040]')
  await plannerPage.locator('.node[data-node=misae_0040][data-planner-node=trap]').waitFor()
  const trapButton = trapCard.getByRole('button', { name: /\bAvoid\b/ })
  await trapButton.waitFor()
  assert.ok((await trapButton.innerText()).includes(plannerLabels.misae_0040.text))
  await plannerPage.waitForURL('**/en/guide/misae?node=misae_0030')
  await plannerPage.locator('.node.focused[data-node=misae_0030][data-planner-node=critical]').waitFor()
  await plannerPage.waitForFunction(() => {
    const card = document.querySelector('.node.focused')!
    const style = getComputedStyle(card)
    return style.opacity === '1' && Number(style.zIndex) > 2 &&
      style.boxShadow.includes('rgb(255, 255, 255)') && style.boxShadow.includes('rgb(219, 135, 0)')
  })
  // Clicking the card on canvas opens Node Details with the back-strip to My Guide.
  await plannerPage.locator('[data-node=misae_0030] .node-main').click()
  await plannerPage.locator('[data-start-plan]').waitFor()
  await plannerPage.locator('.back-to-companion').waitFor()
  await plannerPage.locator('.back-to-companion').click()
  await plannerPage.locator('.companion-panel').waitFor()
  const pathEdge = plannerPage.locator('[data-planner-edge=path]').first()
  const trapEdge = plannerPage.locator('[data-planner-edge=trap]').first()
  await pathEdge.waitFor({ state: 'attached' })
  await trapEdge.waitFor({ state: 'attached' })
  assert.equal(await pathEdge.getAttribute('stroke-width'), '2.8')
  assert.equal(await trapEdge.getAttribute('stroke-dasharray'), '5 4')
  const trapLayout = () => trapCard.evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight])
  const highlightedLayout = await trapLayout()
  await plannerPage.locator('.planner-clear-overlay').click()
  assert.equal(await trapButton.count(), 0)
  assert.deepEqual(await trapLayout(), highlightedLayout)
  assert.equal(await pill.count(), 0)
  assert.equal(await overlayToggle.getAttribute('aria-pressed'), 'false')
  assert.equal(await overlayToggle.innerText(), 'Show on flowchart')
  assert.equal(await plannerPage.locator('[data-planner-node], [data-planner-edge]').count(), 0)
  await overlayToggle.click()
  await pill.waitFor()
  await pathEdge.waitFor({ state: 'attached' })
  await overlayToggle.click()
  assert.equal(await plannerPage.locator('[data-planner-node], [data-planner-edge]').count(), 0)

  assert.equal(await active.getAttribute('data-active-target'), 'misae_0140', 'target survives cross-chapter navigation')
  for (const [width, height] of [[820, 900], [390, 844]]) {
    await plannerPage.setViewportSize({ width, height })
    await plannerPage.locator('.planner-panel').waitFor()
    assert.ok(await plannerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await plannerPage.setViewportSize({ width: 1440, height: 900 })
  await changeTarget.click()
  await plannerPage.getByRole('button', { name: /^Light Orbs/ }).click()
  assert.equal(await cards.locator('svg [id^=orb-halo-]').count(), 14)
  for (const name of ['Misae’s Light Orb', 'Koumura’s Light Orb']) {
    assert.equal(await cards.getByText(name, { exact: true }).count(), 1)
  }
  await plannerPage.getByRole('button', { name: /^Special Events/ }).click()
  assert.equal(await cards.locator('.cvg-event-icon').count(), 13)
  assert.equal(await cards.locator('.lucide-sparkles').count(), 1)
  const branches = await plannerPage.locator('[data-pick-target=nagisa_1330], [data-pick-target=nagisa_1360]').allTextContents()
  assert.equal(new Set(branches).size, 2)
  await pick('fuuko_0850')
  await active.locator('.cvg-event-master').waitFor()
  await decisions.first().locator('input').check()
  await checkConditions('fuuko_0850')
  await notes.locator('[data-plan-node=fuuko_0850]').waitFor()
  await plannerPage.evaluate(() => localStorage.setItem('clannad:progress', JSON.stringify(['Master'])))
  await plannerPage.reload()
  await plannerPage.locator('.companion-btn').click()
  assert.equal(await active.getAttribute('data-active-target'), 'fuuko_0850', 'target restored on reload')
  assert.equal(await plannerPage.locator('[data-planner-node], [data-planner-edge]').count(), 0)
  assert.match(await banner.innerText(), /^Achieved/)
  assert.equal(await decisions.count(), 0)
  await plannerPage.setViewportSize({ width: 390, height: 844 })
  await plannerPage.getByRole('button', { name: 'View replay route' }).click()
  assert.equal(await decisions.first().locator('input').isChecked(), false)
  if (await overlayToggle.getAttribute('aria-pressed') === 'false') await overlayToggle.click()
  const replayStep = plannerPage.locator('[data-plan-step=critical] [data-plan-node]').first()
  const replayId = await replayStep.getAttribute('data-plan-node')
  await replayStep.click()
  await plannerPage.locator('.node.focused[data-node="' + replayId + '"][data-planner-node=critical]').waitFor()
  await pathEdge.waitFor({ state: 'attached' })
  await plannerPage.locator('.mobile-companion-bar').waitFor()
  assert.equal(await plannerPage.locator('.planner-target-pill:visible').count(), 0)
  await plannerPage.locator('.mobile-companion-bar button').first().click()
  await plannerPage.getByRole('button', { name: 'Hide replay route' }).waitFor()
  await plannerPage.setViewportSize({ width: 1440, height: 900 })
  // The same target needs no earlier route checks when starting inside Misae's chapter.
  await plannerPage.goto(url + '/en/guide/misae?node=misae_0060')
  await plannerPage.locator('.companion-btn').click()
  await changeTarget.click()
  await plannerPage.getByRole('button', { name: /^Endings/ }).click()
  await pick('misae_0140')
  await plannerPage.locator('[data-plan-from-card]').click()
  await plannerPage.locator('.planner-panel[data-plan-status=reachable]').waitFor()
  assert.equal(await banner.innerText(), 'Follow these 2 key choices to reach this target')
  assert.equal(await freeNote.count(), 1)
  assert.equal(await notes.count(), 0)
  await decisions.first().locator('input').check()
  await plannerPage.reload()
  await plannerPage.locator('.companion-btn').click()
  assert.equal(await banner.innerText(), 'Follow these 2 key choices to reach this target')
  assert.equal(await decisions.first().locator('input').isChecked(), true)
  await plannerPage.locator('.planner-clear-overlay').click()
  await changeTarget.click()
  assert.deepEqual(await plannerPage.evaluate(() => JSON.parse(localStorage.getItem('clannad:plannerHistory')!)), {})
  await pick('misae_0150')
  await active.getByText('Start: April 14', { exact: true }).waitFor()
  assert.equal(await active.locator('[data-plan-from-title]').count(), 0)
  assert.equal(await overlayToggle.getAttribute('aria-pressed'), 'true')
  await pill.waitFor()
  await plannerPage.locator('[data-plan-from-card]').click()
  const recommended = plannerPage.locator('[data-plan-step=recommended]')
  assert.deepEqual(await recommended.locator('a').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/en/guide/misae?node=misae_0130',
  ], 'Only the planned choice is a quick jump')
  await recommended.locator('[data-plan-node=misae_0130]').click()
  await plannerPage.locator('.node.focused[data-node=misae_0130][data-planner-node=critical]').waitFor()
  await plannerPage.locator('[data-plan-from-title]').click()
  await plannerPage.setViewportSize({ width: 320, height: 640 })
  for (const [locale, title] of [['en', 'My Guide'], ['zh', '我的攻略'], ['ja', '攻略ナビ']]) {
    await plannerPage.goto(url + '/' + locale + '/guide/public/apr-14')
    await plannerPage.locator('.companion-btn').click()
    await changeTarget.click()
    await pick('misae_0140')
    await plannerPage.getByRole('heading', { name: title }).waitFor()
    assert.equal(await banner.innerText(), locale === 'en' ? conditionalLabel
      : locale === 'zh' ? '按以下 9 个关键选项推进（需留意附加条件）' : '以下の9個の選択で進行（追加条件あり）')
    assert.ok(await plannerPage.evaluate(() => {
      const contents = document.querySelector<HTMLElement>('.companion-panel')!.parentElement!
      return document.documentElement.scrollWidth <= 320 && contents.scrollWidth <= contents.clientWidth
    }), 'companion fits at 320px in ' + locale)
  }
  await plannerPage.goto(url + '/en')
  const resume = plannerPage.locator('.home-continue-link')
  assert.match(await resume.innerText(), /Resume plan.*Misae/)
  await resume.click()
  await plannerPage.locator('[data-active-target=misae_0140]').waitFor()
  assert.deepEqual(plannerErrors, [])
  await plannerPage.setViewportSize({ width: 390, height: 844 })
  await plannerPage.goto(url + '/en/guide/public/apr-20?node=apr20_0410')
  await plannerPage.locator('.lang select:enabled').waitFor()
  await plannerPage.locator('.companion-btn').click()
  await plannerPage.locator('[data-plan-step=critical] [data-plan-node]').first().click()
  await plannerPage.locator('.mobile-companion-bar button').last().click()
  await plannerPage.goBack()
  await plannerPage.locator('.drawer .replay').waitFor()
  await plannerPage.close()

  assert.deepEqual(externalFontRequests, [], 'Must make zero Google Fonts network requests')
  assert.deepEqual(errors, [])
  assert.ok(
    !consoleErrors.some((message) => /hydrat/i.test(message)),
    'Hydration errors: ' + consoleErrors.filter((message) => /hydrat/i.test(message)).join('\n'),
  )
  console.log(
    'Normal flows passed: SSR entry, hydration, routing, search, progress, language switch, comments, options, menus/variants, assets, browser back/forward, target planner and mobile layout.',
  )
  await checkPwaBrowser(browser, url)
} finally {
  await browser?.close()
  worker?.stop()
}
