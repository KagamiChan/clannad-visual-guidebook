import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright-chromium'

let server
let browser
try {
  let url = process.argv[2]
  if (!url) {
    const web = new URL('../web/', import.meta.url)
    const requireWeb = createRequire(new URL('package.json', web))
    const { createServer } = await import(pathToFileURL(requireWeb.resolve('vite')).href)
    server = await createServer({
      root: fileURLToPath(web),
      server: {
        host: '127.0.0.1',
        port: 0,
        fs: { strict: false, allow: [path.resolve(fileURLToPath(web), '..')] },
      },
      logLevel: 'error',
    })
    await server.listen()
    url = 'http://127.0.0.1:' + server.httpServer.address().port
  }
  console.log('Browser checks against ' + url)
  browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.locator('.node').first().waitFor()
  assert.equal(await page.locator('.nav details').count(), 13, 'Route catalogue')
  assert.ok((await page.locator('.node').count()) > 0)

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

  // Progress + language persistence.
  await page.getByLabel('已走过这个节点').check()
  await page.reload()
  await page.getByLabel('已走过这个节点').waitFor()
  assert.ok(await page.getByLabel('已走过这个节点').isChecked())
  await page.getByLabel('关闭详情').click()
  await page.getByRole('button', { name: '游玩记录' }).click()
  await page.getByLabel('光玉 1', { exact: true }).check()
  await page.getByLabel('关闭详情').click()

  // Board/subgraph navigation after block inlining (block nodes are gone).
  await page.goto(url + '/#section=public%2F12')
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  await page.getByLabel('跳转到区块').selectOption({ index: 1 })
  await page.waitForTimeout(300)
  assert.match(await page.evaluate(() => location.hash), /node=p12_box_/)
  if (await page.getByLabel('关闭详情').count()) await page.getByLabel('关闭详情').click()

  await page.goto(url + '/#section=public%2F12')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('路线高亮').selectOption({ index: 1 })
  assert.ok((await page.locator('.node.muted').count()) > 0)
  await page.getByRole('button', { name: '全图', exact: true }).click()
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-v2-chart.png') })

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

  // Manual: contents entries, legend, credits and search anchors.
  await page.locator('.nav .manual-link').click()
  await page.locator('.manual h1').waitFor()
  const tocCount = await page.locator('.toc-entry').count()
  assert.equal(tocCount, 24, 'Original contents entries')
  for (let i = 0; i < tocCount; i++) {
    const entry = page.locator('.toc-entry').nth(i)
    const label = await entry.locator('span').innerText()
    await entry.click()
    const hash = await page.evaluate(() => location.hash)
    assert.ok(hash.includes('section='), 'Contents entry has no target: ' + label)
    assert.ok(!hash.includes('undefined'), 'Contents entry target is undefined: ' + label)
    await page.goto(url + '/#section=manual')
    await page.locator('.manual h1').waitFor()
  }
  for (const [query, id] of [
    ['绿色角标', 'entry-p1_box_0_1'],
    ['制作人员', 'entry-p0_box_25_0'],
    ['原版目录', 'entry-manual'],
  ]) {
    await input.fill(query)
    assert.equal(await page.locator('.results > button').count(), 1, query + ' must match once')
    await page.locator('.results > button').first().click()
    await page.locator('#' + id).waitFor({ state: 'visible' })
    await page.goto(url + '/#section=manual')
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
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_7_0')
  await page.getByRole('heading', { name: '符合风子“光”消失事件触发条件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_9_0')
  await page.getByRole('heading', { name: '风子“光”消失事件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=public%2F23')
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
  await page.goto(url + '/#section=public%2F5&node=p6_box_14_1')
  await page.getByRole('heading', { name: '与风子相遇（风子线未进入版）' }).waitFor()
  const errataChoices = page.locator('.drawer .choice')
  assert.deepEqual(await errataChoices.locator('b').allInnerTexts(), ['→', '→', '↓'])
  assert.deepEqual(
    (await errataChoices.allInnerTexts()).map((text) => text.replace(/[→↓]\s*/, '')),
    ['在校内玩', '睡一会', '向她搭话'],
  )
  await page.getByLabel('关闭详情').click()

  // A node with both a comment and a jump exposes both actions.
  await page.goto(url + '/#section=public%2F12')
  await page.locator('.node').first().waitFor()
  const both = page.locator('[data-node="p12_box_22_0"]')
  assert.equal(await both.locator('.node-actions .comment').count(), 1)
  assert.equal(await both.locator('.node-actions .node-jump').count(), 1)
  await both.locator('.node-actions .comment').click()
  await page.getByRole('heading', { name: '心跳☆高中' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await both.locator('.node-actions .node-jump').click()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.match(await page.evaluate(() => location.hash), /section=events%2F24/)

  // Retired public URLs and anchors.
  await page.goto(url + '/day/04-20')
  await page.locator('h1').filter({ hasText: '4月20日' }).waitFor()
  assert.equal(await page.evaluate(() => location.pathname + location.search), '/')
  assert.match(await page.evaluate(() => location.hash), /section=public%2F12/)
  assert.equal(await page.locator('.legacy').count(), 1)
  await page.goto(url + '/day/04-27?anchor=p43_retKFMT6')
  await page.getByRole('heading', { name: '风子大师（六）' }).waitFor()
  assert.match(await page.evaluate(() => location.hash), /section=fuuko%2F43&node=p43_box_9_1/)
  await page.goto(url + '/day/04-14?anchor=p1_header')
  await page.locator('#entry-p1_box_0_1').waitFor({ state: 'visible' })
  assert.match(await page.evaluate(() => location.hash), /section=manual/)

  // Language switching preserves hash/progress and localized search/menus.
  async function setLang(value) {
    await page.locator('.lang select').selectOption(value)
    await page.waitForTimeout(700)
  }
  await page.goto(url + '/#section=public%2F12&node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('已走过这个节点').check()
  const beforeHash = await page.evaluate(() => location.hash)
  await setLang('en')
  assert.equal(await page.evaluate(() => location.hash), beforeHash)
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
  await page.goto(url + '/#section=events%2F48&node=p49_box_18_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .menu-choice').first().waitFor()
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  const p49Choices = page.locator('.drawer .menu-choice')
  assert.match(await p49Choices.nth(0).innerText(), /用鼻子喝饮料/)
  assert.match(await p49Choices.nth(2).innerText(), /失败，返回本菜单/)
  assert.doesNotMatch(await p49Choices.nth(2).innerText(), /前进\/达成/)
  assert.match(await p49Choices.nth(2).innerText(), /重试：返回本菜单/)
  assert.match(await p49Choices.nth(4).innerText(), /离开菜单/)
  await page.goto(url + '/#section=events%2F48&node=p49_box_21_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  await page.locator('.drawer .retry-parent').click()
  await page.waitForTimeout(300)
  assert.match(await page.evaluate(() => location.hash), /node=p49_box_18_0/)

  // P50 titles, prerequisites and referenced conditional menus.
  await page.goto(url + '/#section=events%2F48&node=p50_box_20_1')
  await page.locator('.node').first().waitFor()
  const p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /风子使/)
  assert.match(p50Text, /风子大师/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /捏捏鼻子/)
  await page.goto(url + '/#section=fuuko%2F43&node=p43_box_6_0')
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
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_17_0')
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
  await page.goto(url + '/#section=gunfight%2F61')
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

  const manifest = JSON.parse(fs.readFileSync('data/manifest.json', 'utf8'))
  for (const [from, target] of Object.entries(manifest.legacyRedirects.sections)) {
    await page.goto(url + '/#section=' + encodeURIComponent(from))
    await page.locator('[data-node="' + target.nodeId + '"].focused').waitFor({ state: 'attached' })
    const address = new URLSearchParams(new URL(page.url()).hash.slice(1))
    assert.equal(address.get('section'), target.sectionId, from)
    assert.equal(address.get('node'), target.nodeId, from)
  }

  for (const [bookmark, node] of [
    ['/#p14_A', 'p14_box_0_1'],
    ['/?section=public%2F23&node=p23_box_9_0', 'p23_box_10_0'],
    ['/#section=public%2F23&node=p23_box_9_0', 'p23_box_10_0'],
  ]) {
    await page.goto(url + bookmark)
    await page.locator('[data-node="' + node + '"].focused').waitFor({ state: 'attached' })
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('node'), node)
  }
  await page.evaluate(() => localStorage.setItem('clannad:progress', JSON.stringify([
    'p23_box_9_0', 'p23_box_10_0', 'p14_box_0_0', '光玉 1', '伪女友事件',
  ])))
  await page.reload()
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('clannad:progress') || '[]')
    return saved.includes('p14_box_0_1') && !saved.includes('p23_box_9_0')
  })
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress'))),
    ['p23_box_10_0', 'p14_box_0_1', '光玉 1', 'FakeGF'])
  await page.getByRole('button', { name: '游玩记录' }).click()
  assert.ok(await page.getByLabel('光玉 1', { exact: true }).isChecked())
  assert.ok(await page.getByLabel('伪女友事件', { exact: true }).isChecked())
  await page.getByLabel('关闭详情').click()

  // Route highlight is stored by semantic badge key, not translated text.
  await page.goto(url + '/#section=public%2F12')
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

  // The legacy multiple-route banner translates its label at render time.
  await page.goto(url + '/day/04-27')
  await page.locator('.legacy').waitFor()
  assert.match(await page.locator('.legacy').innerText(), /4月27日/)
  await setLang('en')
  await page.waitForFunction(() => document.querySelector('.legacy')?.textContent?.includes('April 27'))
  assert.doesNotMatch(await page.locator('.legacy').innerText(), /4月27日/)
  assert.match(await page.locator('.legacy').innerText(), /Fuko/)
  await setLang('zh-CN')
  await page.waitForFunction(() => document.querySelector('.legacy')?.textContent?.includes('4月27日'))

  // Mobile layout and localized controls.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url + '/#section=public%2F12')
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
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-v2-mobile-en.png') })

  // Transient data failures must not be memoised. Each fresh context starts
  // with an empty loader cache, then fails one request and recovers on the next
  // navigation to the same data.
  async function recoveryPage() {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    await context.addInitScript(() => {
      window.__unhandled = []
      window.addEventListener('unhandledrejection', (event) => {
        window.__unhandled.push(String(event.reason))
      })
    })
    const page = await context.newPage()
    return { context, page }
  }

  {
    const { context, page: retry } = await recoveryPage()
    let failed = false
    await retry.route(
      /(\/data\/locales\/en\/sections\/public\/12\.json|\/assets\/12-[^/]*\.js)/,
      async (route) => {
        if (failed) return route.continue()
        failed = true
        await route.abort('failed')
      },
    )
    // Seed the locale/progress fixture exactly once, before the intentional
    // navigation. An init script would run again on "Reload page" and hide
    // whether state actually survived the failed load.
    await retry.goto(url + '/')
    await retry.locator('.node').first().waitFor()
    await retry.evaluate(() => {
      localStorage.setItem('clannad:lang', 'en')
      localStorage.setItem('clannad:progress', JSON.stringify(['p12_box_3_0']))
    })
    assert.equal(failed, false, 'Seeding must not request the failing section')
    await retry.goto(url + '/?section=public%2F12')
    await retry.getByRole('alert').waitFor()
    assert.match(await retry.getByRole('alert').innerText(), /Could not load/)
    assert.ok(failed, 'The section locale request must fail once')
    const failedHash = await retry.evaluate(() => location.hash)
    await retry.getByRole('button', { name: 'Reload page' }).click()
    await retry.locator('.chapter h1').filter({ hasText: 'April 20' }).waitFor()
    assert.equal(await retry.evaluate(() => location.hash), failedHash)
    assert.equal(await retry.locator('.lang select').inputValue(), 'en')
    assert.equal(await retry.evaluate(() => document.documentElement.lang), 'en')
    assert.ok(
      (await retry.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')))
        .includes('p12_box_3_0'),
    )
    assert.equal(await retry.getByRole('alert').count(), 0)
    assert.deepEqual(await retry.evaluate(() => window.__unhandled), [])
    await context.close()
  }

  {
    const { context, page: retry } = await recoveryPage()
    let failed = false
    await retry.route(
      /(\/data\/locales\/zh\/manual\.json|\/assets\/manual-[^/]*\.js)/,
      async (route) => {
        if (failed) return route.continue()
        failed = true
        await route.abort('failed')
      },
    )
    await retry.goto(url + '/#section=manual')
    await retry.locator('.manual .load-error').waitFor()
    assert.ok(failed, 'The manual locale request must fail once')
    const failedHash = await retry.evaluate(() => location.hash)
    await retry.locator('.manual .load-error button').click()
    await retry.locator('.manual h1').waitFor()
    await retry.locator('.toc-entry').first().waitFor()
    assert.equal(await retry.evaluate(() => location.hash), failedHash)
    assert.equal(await retry.locator('.manual .load-error').count(), 0)
    assert.ok((await retry.locator('.toc-entry').count()) > 0)
    assert.deepEqual(await retry.evaluate(() => window.__unhandled), [])
    await context.close()
  }

  {
    const { context, page: retry } = await recoveryPage()
    let failed = false
    await retry.route(
      /(\/data\/locales\/zh\/node-index\.json|\/assets\/node-index-[^/]*\.js)/,
      async (route) => {
        if (failed) return route.continue()
        failed = true
        await route.abort('failed')
      },
    )
    await retry.goto(url + '/#section=public%2F12&node=p12_box_22_0')
    await retry.locator('.drawer .load-error').waitFor()
    assert.ok(failed, 'The node-index request must fail once')
    const failedHash = await retry.evaluate(() => location.hash)
    await retry.locator('.drawer .load-error button').click()
    await retry.locator('.drawer .jump').first().waitFor()
    assert.equal(await retry.evaluate(() => location.hash), failedHash)
    assert.equal(await retry.locator('.drawer .load-error').count(), 0)
    assert.match(await retry.locator('.drawer .jump').first().innerText(), /心跳☆高中/)
    assert.deepEqual(await retry.evaluate(() => window.__unhandled), [])
    await context.close()
  }

  assert.deepEqual(errors, [])
  console.log(
    'Normal flows passed: routing, deep links, legacy day/anchor links, search, progress, language switch, comments, options, menus/variants, assets and mobile layout.',
  )
} finally {
  await browser?.close()
  await server?.close()
}
