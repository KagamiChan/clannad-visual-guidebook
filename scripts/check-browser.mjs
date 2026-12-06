import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import { startLocalWorker } from './local-worker.mjs'

let worker
let browser
try {
  let url = process.argv[2]
  if (!url) {
    worker = await startLocalWorker()
    url = worker.baseUrl
  }
  console.log('Browser checks against ' + url)
  browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  const consoleErrors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  async function waitChecked(label) {
    await page.waitForFunction((text) => {
      const labels = [...document.querySelectorAll('label.check')]
      const target = labels.find((entry) => entry.textContent?.includes(text))
      return target?.querySelector('input')?.checked === true
    }, label)
  }

  // Canonical SSR entry: / redirects to the prologue and the first HTML
  // already contains the localized chapter and chart cards.
  await page.goto(url)
  await page.locator('.node').first().waitFor()
  assert.match(page.url(), /\/guide\/public\/1$/)
  assert.equal(await page.locator('.nav details').count(), 13, 'Route catalogue')
  assert.ok((await page.locator('.node').count()) > 0)
  assert.ok((await page.locator('.chapter h1').innerText()).length > 0)

  // The back control is router-reactive and absent for a first-time visitor.
  const backButton = page.locator('.tools button').filter({ hasText: '返回上一处' })
  assert.equal(await backButton.count(), 0, 'First visit must not offer browser back')
  await page
    .locator('.nav details')
    .first()
    .locator('a')
    .filter({ hasText: '4月21日' })
    .click()
  await page.locator('.chapter h1').filter({ hasText: '4月21日' }).waitFor()
  await backButton.waitFor()
  await backButton.click()
  await page.locator('.chapter h1').filter({ hasText: '4月14日' }).waitFor()
  assert.equal(await backButton.count(), 0, 'Back state must update after returning')

  // Hydration is active: a search performed immediately after the cards
  // appear opens a drawer without waiting for a client-side data fetch.
  const input = page.getByRole('textbox', { name: '搜索攻略' })
  await input.fill('杏抓朋也跟她出去谈话')
  await page.locator('.results > button').first().click()
  await page.getByRole('heading', { name: '杏抓朋也跟她出去谈话' }).waitFor()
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
    return results.filter(Boolean)
  })
  assert.deepEqual(brokenIcons, [], 'Icon images must decode')

  // Progress survives reloads and stays in the current storage format.
  await page.getByLabel('已走过这个节点').check()
  const visitedUrl = page.url()
  await page.waitForFunction(
    () => (JSON.parse(localStorage.getItem('clannad:progress') || '[]')).length > 0,
  )
  await page.reload()
  await page.getByLabel('已走过这个节点').waitFor()
  assert.equal(page.url(), visitedUrl)
  await waitChecked('已走过这个节点')
  assert.ok(await page.getByLabel('已走过这个节点').isChecked())
  await page.getByLabel('关闭详情').click()
  await page.getByRole('button', { name: '游玩记录' }).click()
  await page.getByLabel('光玉 1', { exact: true }).check()
  await page.getByLabel('关闭详情').click()

  // Board/subgraph navigation.
  await page.goto(url + '/guide/public/12')
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  await page.getByLabel('跳转到区块').selectOption({ index: 1 })
  await page.waitForFunction(() => new URL(location.href).searchParams.has('node'))
  assert.match(new URL(page.url()).searchParams.get('node'), /^p12_box_/)
  if (await page.getByLabel('关闭详情').count()) await page.getByLabel('关闭详情').click()

  await page.goto(url + '/guide/public/12')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('路线高亮').selectOption({ index: 1 })
  assert.ok((await page.locator('.node.muted').count()) > 0)
  await page.getByRole('button', { name: '全图', exact: true }).click()
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-ssr-chart.png') })

  // Search: case-insensitive, multi-term, cap and empty state.
  await input.fill('true ending')
  await page.locator('.results > small').waitFor()
  assert.ok((await page.locator('.results > button').count()) > 0, 'Case-insensitive search')
  await input.fill('风子 升级')
  assert.ok((await page.locator('.results > button').count()) > 0, 'Multi-term search')
  await input.fill('风子')
  assert.equal(await page.locator('.results > button').count(), 60, 'Result list cap')
  assert.match(await page.locator('.results > small').innerText(), /显示前 60 条/)
  await input.fill('zzzz-no-match')
  await page.locator('.results .empty').waitFor()

  // Option-path arrows must keep original directions.
  await input.fill('寻找范围的确定（一）')
  await page.locator('.results > button').first().click()
  await page.locator('.choice').first().waitFor()
  assert.equal(await page.locator('.choice').count(), 4)
  assert.equal(await page.locator('.choice b').first().innerText(), '→')
  assert.equal(await page.locator('.choice b').nth(1).innerText(), '↓')
  await page.getByLabel('关闭详情').click()

  // Manual: contents links, legend, credits and search links.
  await page.goto(url + '/manual')
  await page.locator('.manual h1').waitFor()
  const tocCount = await page.locator('.toc-entry').count()
  assert.equal(tocCount, 24, 'Original contents entries')
  for (let i = 0; i < tocCount; i++) {
    const entry = page.locator('.toc-entry').nth(i)
    const label = await entry.locator('span').innerText()
    await entry.click()
    await page.waitForURL((next) => /\/guide\/|\/manual/.test(next.pathname))
    const address = new URL(page.url())
    assert.ok(
      address.pathname.startsWith('/guide/') || address.pathname === '/manual',
      'Contents entry has no target: ' + label,
    )
    assert.ok(!address.href.includes('undefined'), 'Contents entry target is undefined: ' + label)
    await page.goto(url + '/manual')
    await page.locator('.manual h1').waitFor()
  }
  for (const [query, id] of [
    ['绿色角标', 'entry-p1_box_0_1'],
    ['制作人员', 'entry-p0_box_25_0'],
    ['原版目录', 'entry-manual'],
  ]) {
    await input.fill(query)
    await page.locator('.results > button').first().waitFor()
    assert.equal(await page.locator('.results > button').count(), 1, query + ' must match once')
    await page.locator('.results > button').first().click()
    await page.locator('#' + id).waitFor({ state: 'visible' })
    await page.goto(url + '/manual')
    await page.locator('.manual h1').waitFor()
  }
  assert.equal(await page.locator('.legend-comment').count(), 1)
  const example = page.locator('.legend-comment').first()
  assert.match(await example.locator('h3').first().innerText(), /图例示例注释 0 · 标题/)
  await example.getByText('特殊事件注释', { exact: false }).first().waitFor()
  assert.equal(await example.locator('.eventflags img').count(), 8)
  assert.equal(await page.locator('.event-legend img').count(), 16)
  assert.equal(await example.locator('.choice b').first().innerText(), '→')
  assert.equal(await example.locator('.choice b').nth(1).innerText(), '↓')
  const creditsText = await page.locator('.credits').innerText()
  assert.match(creditsText, /©/)
  assert.match(creditsText, /Hæleth/)
  assert.ok(!creditsText.includes('&copy;') && !creditsText.includes('&aelig;'))
  assert.ok((await page.locator('.credits a[href="http://www.kamikey.com"]').count()) > 0)
  assert.equal(await page.locator('.credits img').count(), 3, 'Exactly three credit logos')
  assert.deepEqual(
    await page.locator('.credits img').evaluateAll((images) =>
      images.map((image) => image.getAttribute('alt')),
    ),
    ['神创工程组标志', 'Key Fans Club 标志', 'CLANNAD 中文化标志'],
  )

  // Shared comments and the P23 judge override.
  await page.goto(url + '/guide/nagisa/51?node=p53_box_7_0')
  await page.getByRole('heading', { name: '符合风子“光”消失事件触发条件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/guide/nagisa/51?node=p53_box_9_0')
  await page.getByRole('heading', { name: '风子“光”消失事件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/guide/public/23')
  await page.locator('.node').first().waitFor()
  const badEnding = page.locator('[data-node="p23_box_17_3"]')
  assert.match(await badEnding.locator('.node-main strong').innerText(), /渚 BAD ENDING/)
  assert.equal(await badEnding.locator('.node-actions .node-jump').count(), 0)
  await badEnding.locator('.node-main').click()
  await page.getByRole('heading', { name: '渚 BAD ENDING' }).waitFor()
  assert.equal(await page.locator('.drawer .jump').count(), 0)
  await page.getByLabel('关闭详情').click()
  const nagisaEntry = page.locator('[data-node="p23_box_17_1"]')
  assert.equal(await nagisaEntry.locator('.node-actions .node-jump').count(), 1)
  assert.match(
    await nagisaEntry.locator('.node-actions .node-jump').getAttribute('aria-label'),
    /第51页/,
  )

  // Corrected manuscript copy and option arrows.
  await page.goto(url + '/guide/public/5?node=p6_box_14_1')
  await page.getByRole('heading', { name: '与风子相遇（风子线未进入版）' }).waitFor()
  const errataChoices = page.locator('.drawer .choice')
  assert.deepEqual(await errataChoices.locator('b').allInnerTexts(), ['→', '→', '↓'])
  assert.deepEqual(
    (await errataChoices.allInnerTexts()).map((text) => text.replace(/[→↓]\s*/, '')),
    ['在校内玩', '睡一会', '向她搭话'],
  )
  await page.getByLabel('关闭详情').click()

  // A node with both a comment and a jump exposes both actions.
  await page.goto(url + '/guide/public/12?node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  const both = page.locator('[data-node="p12_box_22_0"]')
  assert.equal(await both.locator('.node-actions .comment').count(), 1)
  assert.equal(await both.locator('.node-actions .node-jump').count(), 1)
  await both.locator('.node-actions .comment').click()
  await page.getByRole('heading', { name: '心跳☆高中' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await both.locator('.node-actions .node-jump').click()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.match(new URL(page.url()).pathname, /\/guide\/events\/24$/)

  // Browser back/forward returns to the previous canonical chapter URL.
  const beforeBack = page.url()
  await page.goBack()
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  assert.match(page.url(), /\/guide\/public\/12/)
  await page.goForward()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.equal(page.url(), beforeBack)

  // Language switching preserves the route and progress, and loads localized
  // search/menus on demand.
  async function setLang(value) {
    await page.locator('.lang select').selectOption(value)
    await page.waitForFunction(
      (next) => {
        const select = document.querySelector('.lang select')
        return select instanceof HTMLSelectElement && select.value === next && !select.disabled
      },
      value,
      { timeout: 30000 },
    )
    await page.waitForTimeout(200)
  }
  await page.goto(url + '/guide/public/12?node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('已走过这个节点').check()
  const beforeLangUrl = page.url()
  await setLang('en')
  assert.equal(page.url(), beforeLangUrl)
  await waitChecked('Visited this node')
  assert.ok(await page.getByLabel('Visited this node').isChecked())
  assert.match(await page.locator('.chapter h1').innerText(), /April 20/)
  await page.getByLabel('Close details').click()
  const enSearch = page.getByRole('textbox', { name: 'Search the guide' })
  for (const [query, expected] of [
    ['Fuko', 'Fuko'],
    ['Just leave it', 'Just leave it'],
    ['Massage her nose', 'Massage her nose'],
  ]) {
    await enSearch.fill(query)
    await page.locator('.results > small').waitFor({ timeout: 30000 })
    assert.ok((await page.locator('.results > button').count()) > 0, 'English search: ' + query)
    assert.match(await page.locator('.results').innerText(), new RegExp(expected))
  }
  await setLang('ja')
  assert.match(await page.locator('.chapter h1').innerText(), /4月20日/)
  await page.locator('[data-node="p12_box_22_0"] .node-main').click()
  await page.getByLabel('このノードを訪問済み').waitFor()
  await waitChecked('このノードを訪問済み')
  assert.ok(await page.getByLabel('このノードを訪問済み').isChecked())
  await page.getByLabel('詳細を閉じる').click()
  const jaSearch = page.getByRole('textbox', { name: '攻略を検索' })
  for (const query of ['風子', '鼻を揉む']) {
    await jaSearch.fill(query)
    await page.locator('.results > small').waitFor({ timeout: 30000 })
    assert.ok((await page.locator('.results > button').count()) > 0, 'Japanese search: ' + query)
  }
  await setLang('zh-CN')

  // P49 live menu, retry and exit outcomes.
  await page.goto(url + '/guide/events/48?node=p49_box_18_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .menu-choice').first().waitFor()
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  const p49Choices = page.locator('.drawer .menu-choice')
  assert.match(await p49Choices.nth(0).innerText(), /用鼻子喝饮料/)
  assert.match(await p49Choices.nth(2).innerText(), /失败，返回本菜单/)
  assert.doesNotMatch(await p49Choices.nth(2).innerText(), /前进\/达成/)
  assert.match(await p49Choices.nth(2).innerText(), /重试：返回本菜单/)
  assert.match(await p49Choices.nth(4).innerText(), /离开菜单/)
  await page.goto(url + '/guide/events/48?node=p49_box_21_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  await page.locator('.drawer .retry-parent').click()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('node') === 'p49_box_18_0')

  // P50 titles, prerequisites and referenced conditional menus.
  await page.goto(url + '/guide/events/48?node=p50_box_20_1')
  await page.locator('.node').first().waitFor()
  const p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /风子使/)
  assert.match(p50Text, /风子大师/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /捏捏鼻子/)
  await page.goto(url + '/guide/fuuko/43?node=p43_box_6_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.script-note').waitFor()
  assert.match(await page.locator('.script-note').innerText(), /4月24日/)
  assert.equal(await page.locator('.game-menu.current').count(), 0)
  assert.equal(await page.locator('.game-menu.referenced').count(), 1)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /引用的条件菜单/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /条件性返回/)
  assert.equal(await page.locator('.game-menu.referenced .menu-choice').count(), 5)
  await setLang('en')
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Referenced conditional menu/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Make her drink juice/)
  await setLang('ja')
  assert.match(await page.locator('.game-menu.referenced').innerText(), /参照された条件メニュー/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /鼻からジュースを飲ませる/)
  await setLang('zh-CN')

  // P53 all final-shot variants stay visible.
  await page.goto(url + '/guide/nagisa/51?node=p53_box_17_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.menu-variants').waitFor()
  await setLang('en')
  const variantsEn = await page.locator('.menu-variants').innerText()
  for (const name of ['Tomoyo', 'Yoshino Yusuke', 'Misae', 'Akio', 'Kyou'])
    assert.match(variantsEn, new RegExp(name))
  assert.match(variantsEn, /Drawn in this guide/)
  await setLang('ja')
  const variantsJa = await page.locator('.menu-variants').innerText()
  for (const name of ['智代', '芳野祐介', '美佐枝', 'オッサン', '杏'])
    assert.match(variantsJa, new RegExp(name))
  assert.match(variantsJa, /この攻略図の分岐/)
  await setLang('zh-CN')
  const variantsZh = await page.locator('.menu-variants').innerText()
  for (const name of ['智代', '芳野祐介', '美佐枝', '大叔', '杏'])
    assert.match(variantsZh, new RegExp(name))
  assert.match(variantsZh, /当前攻略图/)

  // P61 terminal results remain distinct in English.
  await page.goto(url + '/guide/gunfight/59')
  await page.locator('.node').first().waitFor()
  await setLang('en')
  const p61Cards = await page.locator('.node-main strong').allInnerTexts()
  for (const ending of [
    'Amateur Baseball GOOD ENDING',
    'Loss by 1 run',
    'Loss by 2 runs',
    'Game called off',
  ])
    assert.ok(p61Cards.some((text) => text.includes(ending)), 'P61 terminal missing: ' + ending)
  await setLang('zh-CN')

  // Current progress keys survive a reload without compatibility migration.
  await page.evaluate(() =>
    localStorage.setItem(
      'clannad:progress',
      JSON.stringify(['p23_box_10_0', 'p14_box_0_1', '光玉 1', 'FakeGF']),
    ),
  )
  await page.reload()
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
    return saved.includes('p14_box_0_1') && saved.includes('p23_box_10_0')
  })
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress'))), [
    'p23_box_10_0',
    'p14_box_0_1',
    '光玉 1',
    'FakeGF',
  ])
  await page.getByRole('button', { name: '游玩记录' }).click()
  await waitChecked('光玉 1')
  await waitChecked('伪女友事件')
  assert.ok(await page.getByLabel('光玉 1', { exact: true }).isChecked())
  assert.ok(await page.getByLabel('伪女友事件', { exact: true }).isChecked())
  await page.getByLabel('关闭详情').click()

  // Route highlight is stored by semantic badge key, not translated text.
  await page.goto(url + '/guide/public/12')
  await page.locator('.node').first().waitFor()
  const highlightZh = page.getByLabel('路线高亮')
  await highlightZh.selectOption('tomoyo')
  assert.equal(await highlightZh.inputValue(), 'tomoyo')
  assert.equal(await highlightZh.locator('option:checked').innerText(), '智代')
  const mutedZh = await page.locator('.node.muted').count()
  assert.ok(mutedZh > 0, 'Selected route must mute unrelated cards')
  await setLang('en')
  await page.waitForFunction(() => {
    const select = document.querySelector('.tools select')
    return select?.value === 'tomoyo' && select.selectedOptions[0]?.textContent === 'Tomoyo'
  })
  assert.equal(await page.locator('.node.muted').count(), mutedZh, 'Highlight survives language switch')
  await setLang('zh-CN')
  await page.waitForFunction(() => {
    const select = document.querySelector('.tools select')
    return select?.value === 'tomoyo' && select.selectedOptions[0]?.textContent === '智代'
  })

  // Mobile layout and localized controls.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url + '/guide/public/12')
  await page.locator('.node').first().waitFor()
  const mobile = await page.evaluate(() => {
    const mast = document.querySelector('.mast')
    const brand = document.querySelector('.brand')
    const search = document.querySelector('.search input')
    const skip = document.querySelector('.skip-link')
    const zoomFit = [...document.querySelectorAll('.zoom button')].at(-1)
    return {
      mastBg: getComputedStyle(mast).backgroundColor,
      brandColor: getComputedStyle(brand).color,
      searchWidth: search.clientWidth,
      skip: skip.getBoundingClientRect().toJSON(),
      zoomFit: zoomFit?.textContent,
    }
  })
  assert.equal(mobile.mastBg, 'rgb(38, 73, 63)')
  assert.equal(mobile.brandColor, 'rgb(255, 253, 242)')
  assert.ok(mobile.searchWidth > 200, 'Mobile search field must be usable')
  assert.ok(mobile.skip.top < 0, 'Skip link stays out of the layout until focused')
  assert.equal(mobile.zoomFit, '全图')
  await page.locator('.skip-link').focus()
  await page.waitForTimeout(100)
  assert.ok((await page.locator('.skip-link').boundingBox()).y >= 0, 'Skip link shows on focus')
  await setLang('en')
  assert.equal(await page.locator('.zoom button').last().innerText(), 'Fit')
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-ssr-mobile-en.png') })

  // A rejected detail resource must surface a localized error, and retrying by
  // full reload must recover at the same URL including the node search.
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    const retryPage = await context.newPage()
    const retryErrors = []
    retryPage.on('pageerror', (error) => retryErrors.push(error.message))
    try {
      await retryPage.goto(url + '/guide/public/12')
      await retryPage.locator('.node').first().waitFor()
      let failed = false
      const nodeIndexChunk = /\/assets\/node-index-[^/]+\.js/
      await retryPage.route(nodeIndexChunk, async (route) => {
        if (failed) return route.continue()
        failed = true
        await route.abort('failed')
      })
      await retryPage.locator('[data-node="p12_box_22_0"] .node-main').click()
      await retryPage.locator('.load-error').waitFor()
      assert.ok(failed, 'The node index chunk must fail once')
      const failedUrl = retryPage.url()
      assert.match(failedUrl, /node=p12_box_22_0/)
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

  assert.deepEqual(errors, [])
  assert.ok(
    !consoleErrors.some((message) => /hydrat/i.test(message)),
    'Hydration errors: ' + consoleErrors.filter((message) => /hydrat/i.test(message)).join('\n'),
  )
  console.log(
    'Normal flows passed: SSR entry, hydration, routing, search, progress, language switch, comments, options, menus/variants, assets, browser back/forward and mobile layout.',
  )
} finally {
  await browser?.close()
  worker?.stop()
}
