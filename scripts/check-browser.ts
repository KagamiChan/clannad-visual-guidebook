import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import type { Browser } from 'playwright-chromium'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'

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
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors: string[] = []
  const consoleErrors: string[] = []
  page.on('pageerror', (e: Error) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  async function waitChecked(label: string): Promise<void> {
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
  assert.match(page.url(), /\/guide\/public\/apr-14$/)
  assert.equal(await page.locator('.nav button[aria-expanded]').count(), 4, 'Route groups')
  assert.equal(await page.locator('.nav > a:not(.about-link)').count(), 9, 'Single-section routes')
  assert.equal(
    await page.locator('.nav button[aria-expanded="true"]').count(),
    1,
    'Current route group is open',
  )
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
    await firstPaint.goto(url + '/guide/public/apr-20', { waitUntil: 'commit' })
    await firstPaint.locator('.node').first().waitFor()
    assert.ok(await firstPaint.locator('.lang select').isDisabled(), 'Language waits for hydration')
    assert.ok(
      await firstPaint.locator('.tools select').first().isDisabled(),
      'Chart filters wait for hydration',
    )
    releaseScripts()
    await firstPaint.waitForFunction(() =>
      [...document.querySelectorAll<HTMLSelectElement>('.lang select, .tools select')].every(
        (select) => !select.disabled,
      ),
    )
    assert.ok(await firstPaint.locator('.lang select').isEnabled(), 'Language activates on hydration')
    assert.ok(
      await firstPaint.locator('.tools select').first().isEnabled(),
      'Chart filters activate on hydration',
    )
    await firstPaint.locator('.tools select').first().selectOption({ index: 1 })
    await firstPaint.locator('.node.muted').first().waitFor()
    const mutedAtFirstPaint = await firstPaint.locator('.node.muted').count()
    assert.ok(mutedAtFirstPaint > 0, 'Route highlight works after hydration')
    await firstPaint.locator('.lang select').selectOption('en')
    await firstPaint.locator('.chapter h1').filter({ hasText: 'April 20' }).waitFor()
    assert.equal(
      await firstPaint.locator('.node.muted').count(),
      mutedAtFirstPaint,
      'Route highlight survives a language switch',
    )
    await firstPaintContext.close()
  }

  // The back control is router-reactive and absent for a first-time visitor.
  const backButton = page.locator('.tools button').filter({ hasText: '返回上一处' })
  assert.equal(await backButton.count(), 0, 'First visit must not offer browser back')
  await page.locator('.nav a').filter({ hasText: '4月21日' }).click()
  await page.locator('.chapter h1').filter({ hasText: '4月21日' }).waitFor()
  await backButton.waitFor()
  await backButton.click()
  await page.locator('.chapter h1').filter({ hasText: '4月14日' }).waitFor()
  assert.equal(await backButton.count(), 0, 'Back state must update after returning')

  // Hydration is active: a search performed immediately after the cards
  // appear opens a drawer without waiting for a client-side data fetch.
  const input = page.getByRole('textbox', { name: '搜索攻略' })
  await input.fill('寻找范围的确定（一）')
  await page.locator('.results > button').first().click()
  await page.getByRole('heading', { name: '寻找范围的确定' }).waitFor()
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
  await page.locator('.drawer .close').click()
  await page.getByRole('button', { name: '游玩记录' }).click()
  await page.getByLabel('当前光玉数', { exact: true }).fill('1')
  await page.locator('.drawer .close').click()

  // Board/subgraph navigation.
  await page.goto(url + '/guide/public/apr-20')
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  await page.getByLabel('跳转到区块').selectOption({ index: 1 })
  await page.waitForFunction(() => new URL(location.href).searchParams.has('node'))
  assert.match(new URL(page.url()).searchParams.get('node') ?? '', /^p12_box_/)
  if (await page.locator('.drawer .close').count()) await page.locator('.drawer .close').click()

  await page.goto(url + '/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('路线高亮').selectOption({ index: 1 })
  await page.locator('.node.muted').first().waitFor()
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

  // An ordered multi-step path keeps every step on its openable parent.
  await input.fill('寻找范围的确定（一）')
  await page.locator('.results > button').first().click()
  await page.locator('.choice').first().waitFor()
  assert.equal(await page.locator('.drawer .choice').count(), 4)
  assert.deepEqual(await page.locator('.drawer .choice b').allInnerTexts(), ['→', '↓', '→', '↓'])
  assert.equal(await page.locator('.drawer .eventflags').count(), 2)
  assert.match(await page.locator('.drawer').innerText(), /智代有条件参与毕业典礼/)
  await page.locator('.drawer .close').click()
  const p56Parent = page.locator('[data-node="p56_box_0_1"]')
  await p56Parent.waitFor()
  assert.equal(
    await p56Parent.locator('.node-actions .comment').count(),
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
    ['/guide/public/apr-15?node=p2_box_7_0', '庭院中孤单的少女', ['前往中庭', '继续听下去'], '64HIT'],
    ['/guide/public/apr-15?node=p2_box_11_0', '校门前的骚动，平息骚动的神秘女生', ['看热闹', '兴趣十足'], '业余棒球'],
    ['/guide/events/basketball/1?node=p56_box_9_0', '考虑邀请智代', ['能行的', '最后疯狂一次'], '智代参与毕业典礼'],
  ]
  for (const [path, heading, labels, note] of multiStepCases) {
    await page.goto(url + path)
    await page.getByRole('heading', { name: heading }).waitFor()
    assert.deepEqual(await page.locator('.drawer .choice b').allInnerTexts(), ['→', '↓'], heading)
    assert.deepEqual(
      (await page.locator('.drawer .choice').allInnerTexts()).map((text) =>
        text.replace(/^[→↓]\s*/, ''),
      ),
      labels,
      heading,
    )
    assert.equal(await page.locator('.drawer .eventflags').count(), 1, heading)
    assert.match(await page.locator('.drawer').innerText(), new RegExp(note), heading)
    await page.locator('.drawer .close').click()
  }
  await page.goto(url + '/guide/public/apr-15')
  await page.locator('[data-node="p2_box_7_0"]').waitFor()
  assert.ok((await page.locator('[data-node="p2_box_7_0"] .node-event').count()) > 0)
  assert.equal(
    await page.locator('[data-node="p2_box_8_0"] .node-event').count(),
    0,
    'The first step alone must not carry the path badges',
  )

  // A linked one-step path keeps its clickable chip on the owning card while
  // its event badge and note follow the child card; neither side repeats the
  // other's UI.
  await page.goto(url + '/guide/public/apr-19?node=p10_box_7_1')
  await page.getByRole('heading', { name: '快下雨的放学后' }).waitFor()
  const attributedChoice = page.locator('.drawer a.choice')
  assert.equal(await attributedChoice.count(), 1, 'A one-step path stays clickable on its owner')
  assert.equal(
    (await attributedChoice.innerText()).replace(/^↓\s*/, ''),
    '去旧教学楼',
    'The path chip uses the canonical child label',
  )
  assert.equal(
    await page.locator('.drawer .eventflags').count(),
    0,
    'Attributed events do not repeat on the parent',
  )
  await attributedChoice.click()
  await page.getByRole('heading', { name: '去旧教学楼' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'p10_box_8_2')
  assert.equal(
    await page.locator('.drawer a.choice').count(),
    0,
    'The child does not repeat the parent path chip',
  )
  assert.equal(
    await page.locator('.drawer .eventflags').count(),
    1,
    'The child card carries the attributed event',
  )
  await page.locator('.drawer .close').click()

  // Guide overlay: node swatches, event icons, 1:1 flowchart card anatomy, accessible from anywhere.
  await page.locator('.guide-help-btn').click()
  await page.locator('.guide-dialog').waitFor({ state: 'visible' })
  assert.equal(await page.locator('.guide-dialog .event-legend svg').count(), 8)
  assert.equal(await page.locator('.guide-dialog .anatomy-row').count(), 3)
  await page.getByLabel('关闭使用指南').click()
  await page.locator('.guide-dialog').waitFor({ state: 'hidden' })

  // About page: credits and authentic historical logos.
  await page.goto(url + '/about')
  await page.locator('.about h1').waitFor()
  const creditsText = await page.locator('.about').innerText()
  assert.match(creditsText, /©/)
  assert.match(creditsText, /Hæleth/)
  assert.ok(!creditsText.includes('&copy;') && !creditsText.includes('&aelig;'))
  assert.ok((await page.locator('.about a[href="http://www.kamikey.com"]').count()) > 0)
  assert.equal(await page.locator('.credit-logos img').count(), 3, 'Exactly three credit logos')
  assert.deepEqual(
    await page.locator('.credit-logos img').evaluateAll((images) =>
      images.map((image) => image.getAttribute('alt')),
    ),
    ['神创工程组标志', 'Key Fans Club 标志', 'CLANNAD 中文化标志'],
  )

  // Shared comments and the P23 judge override.
  await page.goto(url + '/guide/nagisa?node=p53_box_7_0')
  await page.getByRole('heading', { name: '为风子许愿的条件' }).waitFor()
  await page.locator('.drawer .close').click()
  await page.goto(url + '/guide/nagisa?node=p53_box_9_0')
  await page.getByRole('heading', { name: '风子“光”消失事件' }).waitFor()
  await page.locator('.drawer .close').click()
  await page.goto(url + '/guide/public/apr-26')
  await page.locator('.node').first().waitFor()
  const badEnding = page.locator('[data-node="p23_box_17_3"]')
  assert.match(await badEnding.locator('.node-main strong').innerText(), /渚 BAD ENDING/)
  assert.equal(await badEnding.locator('.node-actions .node-jump').count(), 0)
  await badEnding.locator('.node-main').click()
  await page.getByRole('heading', { name: '渚 BAD ENDING' }).waitFor()
  assert.equal(await page.locator('.drawer .jump').count(), 0)
  await page.locator('.drawer .close').click()
  const nagisaEntry = page.locator('[data-node="p23_box_17_1"]')
  assert.equal(await nagisaEntry.locator('.node-actions .node-jump').count(), 1)
  assert.match(
    (await nagisaEntry.locator('.node-actions .node-jump').getAttribute('aria-label')) ?? '',
    /古河\s*渚/,
  )

  // Corrected manuscript copy, option arrows and direct chip navigation.
  await page.goto(url + '/guide/public/apr-17?node=p6_box_14_1')
  await page.getByRole('heading', { name: '与风子相遇（风子线未进入版）' }).waitFor()
  const errataChoices = page.locator('.drawer .choice')
  assert.deepEqual(await errataChoices.locator('b').allInnerTexts(), ['→', '→', '↓'])
  assert.deepEqual(
    (await errataChoices.allInnerTexts()).map((text) => text.replace(/[→↓]\s*/, '')),
    ['在校内玩', '睡一会', '打个招呼试试'],
  )
  const errataLinks = page.locator('.drawer a.choice')
  assert.equal(await errataLinks.count(), 3, 'Every choice-path chip is a direct node link')
  assert.deepEqual(
    await errataLinks.evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('node')),
    ),
    ['p6_box_15_0', 'p6_box_17_0', 'p6_box_19_0'],
  )
  await setLang('en')
  assert.deepEqual(
    (await page.locator('.drawer a.choice').allInnerTexts()).map((text) =>
      text.replace(/[→↓]\s*/, ''),
    ),
    ['Waste time inside school', 'Sleep', 'Try talking to her'],
  )
  await setLang('ja')
  assert.deepEqual(
    (await page.locator('.drawer a.choice').allInnerTexts()).map((text) =>
      text.replace(/[→↓]\s*/, ''),
    ),
    ['校内で暇を潰す', '寝ていく', '話しかけてみる'],
  )
  await setLang('zh-CN')
  await page.locator('.drawer a.choice').nth(2).click()
  await page.getByRole('heading', { name: '打个招呼试试' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'p6_box_19_0')

  // A cross-section direct choice token still lands on its canonical card.
  await page.goto(url + '/guide/public/apr-17?node=p6_box_8_1')
  await page.getByRole('heading', { name: '与风子相遇（风子线已进入版）' }).waitFor()
  await page.locator('.drawer .token-ref').filter({ hasText: '古河重新创立话剧社' }).first().click()
  await page.getByRole('heading', { name: '古河重新创立话剧社' }).waitFor()
  assert.match(page.url(), /\/guide\/public\/apr-16(\?|$)/)
  assert.equal(new URL(page.url()).searchParams.get('node'), 'p4_box_6_0')
  await page.locator('.drawer .close').click()

  // A node with both a comment and a jump exposes both actions.
  await page.goto(url + '/guide/public/apr-20?node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  const both = page.locator('[data-node="p12_box_22_0"]')
  assert.equal(await both.locator('.node-actions .comment').count(), 1)
  assert.equal(await both.locator('.node-actions .node-jump').count(), 1)
  await both.locator('.node-actions .comment').click()
  await page.getByRole('heading', { name: '心跳☆高中' }).waitFor()
  await page.locator('.drawer .close').click()
  await both.locator('.node-actions .node-jump').click()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.match(new URL(page.url()).pathname, /\/guide\/events\/heartbeat-high$/)

  // Browser back/forward returns to the previous canonical chapter URL.
  const beforeBack = page.url()
  await page.goBack()
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  assert.match(page.url(), /\/guide\/public\/apr-20/)
  await page.goForward()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.equal(page.url(), beforeBack)

  // A return card opens its details as the primary action; the jump is explicit.
  await page.goto(url + '/guide/events/basketball/1')
  const oldBuilding = page.locator('[data-node="p56_box_1_1"]')
  assert.match(await oldBuilding.innerText(), /空教室和资料室都找过/)
  await oldBuilding.locator('.node-main').click()
  await page.getByLabel('已走过这个节点').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'p56_box_1_1')
  await page.locator('.drawer .close').click()
  await oldBuilding.locator('.node-jump').getByText('寻找范围的确定（一）').click()
  await page.waitForURL(/\/guide\/events\/basketball\/1\?node=p56_box_0_1$/)
  await page.locator('[data-node="p56_box_0_1"].focused').waitFor()
  await page.locator('.drawer .close').click()
  const returnCard = page.locator('[data-node="p57_box_4_0"]')
  await returnCard.waitFor()
  assert.equal(await returnCard.locator('.node-actions .node-jump').count(), 1)
  await returnCard.locator('.node-main').click()
  await page.getByLabel('已走过这个节点').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('node'), 'p57_box_4_0')
  await page.getByLabel('已走过这个节点').check()
  assert.ok(((await returnCard.getAttribute('class')) ?? '').includes('visited'))
  await page.locator('.drawer .close').click()
  await returnCard.locator('.node-actions .node-jump').click()
  await page.waitForFunction(
    () =>
      new URL(location.href).pathname === '/guide/nagisa' &&
      new URL(location.href).searchParams.get('node') === 'p52_box_1_0',
  )

  // Event stages render one stage, and /all keeps every stage visible.
  await page.goto(url + '/guide/events/basketball/2')
  await page.locator('.stage-tabs').waitFor()
  assert.ok((await page.locator('[data-node="p58_box_10_0"]').count()) > 0)
  assert.equal(await page.locator('[data-node="p56_box_0_1"]').count(), 0, 'Stage 2 hides earlier cards')
  await page.goto(url + '/guide/events/basketball/all')
  await page.locator('.stage-gallery').waitFor()
  assert.equal(await page.locator('.stage-block').count(), 2)
  await page.locator('.stage-block .node').first().waitFor()

  // Language switching preserves the route and progress, and loads localized
  // search/menus on demand.
  async function setLang(value: string): Promise<void> {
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
  await page.goto(url + '/guide/public/apr-20?node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('已走过这个节点').check()
  const beforeLangUrl = page.url()
  await setLang('en')
  assert.equal(page.url(), beforeLangUrl)
  await waitChecked('Visited this node')
  assert.ok(await page.getByLabel('Visited this node').isChecked())
  assert.match(await page.locator('.chapter h1').innerText(), /April 20/)
  await page.locator('.drawer .close').click()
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
  await page.locator('.drawer .close').click()
  const jaSearch = page.getByRole('textbox', { name: '攻略を検索' })
  for (const query of ['風子', '鼻を揉む']) {
    await jaSearch.fill(query)
    await page.locator('.results > small').waitFor({ timeout: 30000 })
    assert.ok((await page.locator('.results > button').count()) > 0, 'Japanese search: ' + query)
  }
  await setLang('zh-CN')

  // P49 live menu, retry and exit outcomes.
  await page.goto(url + '/guide/events/fuko-master?node=p49_box_18_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .menu-choice').first().waitFor()
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  const p49Choices = page.locator('.drawer .menu-choice')
  assert.match(await p49Choices.nth(0).innerText(), /用鼻子喝饮料/)
  assert.match(await p49Choices.nth(2).innerText(), /失败，返回本菜单/)
  assert.doesNotMatch(await p49Choices.nth(2).innerText(), /前进\/达成/)
  assert.match(await p49Choices.nth(2).innerText(), /重试：返回本菜单/)
  assert.match(await p49Choices.nth(4).innerText(), /离开菜单/)
  await page.goto(url + '/guide/events/fuko-master?node=p49_box_21_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  await page.locator('.drawer .retry-parent').click()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('node') === 'p49_box_18_0')

  // P50 titles, prerequisites and referenced conditional menus.
  await page.goto(url + '/guide/events/fuko-master?node=p50_box_20_1')
  await page.locator('.node').first().waitFor()
  const p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /风子使/)
  assert.match(p50Text, /风子大师/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /捏捏鼻子/)
  await page.goto(url + '/guide/fuuko/main?node=p43_box_6_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.script-note').waitFor()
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

  // P53 all final-shot variants stay visible.
  await page.goto(url + '/guide/nagisa?node=p53_box_17_0')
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
  await page.goto(url + '/guide/gunfight')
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
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('clannad:progress') || '[]')), [
    'p23_box_10_0',
    'p14_box_0_1',
    '光玉 1',
    'FakeGF',
  ])
  await page.getByRole('button', { name: '游玩记录' }).click()
  await page.getByLabel('当前光玉数', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('当前光玉数', { exact: true }).inputValue(), '1')
  await waitChecked('伪女友事件')
  assert.ok(await page.getByLabel('伪女友事件', { exact: true }).isChecked())
  await page.locator('.drawer .close').click()

  // Route highlight is stored by semantic badge key, not translated text.
  await page.goto(url + '/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  const highlightZh = page.getByLabel('路线高亮')
  await highlightZh.selectOption('tomoyo')
  assert.equal(await highlightZh.inputValue(), 'tomoyo')
  assert.equal(await highlightZh.locator('option:checked').innerText(), '智代')
  const mutedZh = await page.locator('.node.muted').count()
  assert.ok(mutedZh > 0, 'Selected route must mute unrelated cards')
  await setLang('en')
  await page.waitForFunction(() => {
    const select = document.querySelector<HTMLSelectElement>('.tools select')
    return select?.value === 'tomoyo' && select.selectedOptions[0]?.textContent === 'Tomoyo'
  })
  assert.equal(await page.locator('.node.muted').count(), mutedZh, 'Highlight survives language switch')
  await setLang('zh-CN')
  await page.waitForFunction(() => {
    const select = document.querySelector<HTMLSelectElement>('.tools select')
    return select?.value === 'tomoyo' && select.selectedOptions[0]?.textContent === '智代'
  })

  // Mobile layout and localized controls.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url + '/guide/public/apr-20')
  await page.locator('.node').first().waitFor()
  const mobile = await page.evaluate(() => {
    const mast = document.querySelector<HTMLElement>('.mast')
    const brand = document.querySelector<HTMLElement>('.brand')
    const search = document.querySelector<HTMLInputElement>('.search input')
    const skip = document.querySelector<HTMLElement>('.skip-link')
    const zoomFit = [...document.querySelectorAll<HTMLElement>('.zoom button')].at(-1)
    if (!mast || !brand || !search || !skip) throw new Error('mobile controls missing')
    return {
      mastBg: getComputedStyle(mast).backgroundImage,
      brandColor: getComputedStyle(brand).color,
      searchWidth: search.clientWidth,
      skip: skip.getBoundingClientRect().toJSON(),
      zoomFit: zoomFit?.textContent,
    }
  })
  assert.match(mobile.mastBg, /linear-gradient\(rgb\(35, 71, 61\)/)
  assert.equal(mobile.brandColor, 'rgb(255, 253, 242)')
  assert.ok(mobile.searchWidth > 200, 'Mobile search field must be usable')
  assert.ok(mobile.skip.top < 0, 'Skip link stays out of the layout until focused')
  assert.equal(mobile.zoomFit, '全图')
  await page.locator('.skip-link').focus()
  await page.waitForTimeout(100)
  const skipBox = await page.locator('.skip-link').boundingBox()
  assert.ok(skipBox && skipBox.y >= 0, 'Skip link shows on focus')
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
    const retryErrors: string[] = []
    retryPage.on('pageerror', (error: Error) => retryErrors.push(error.message))
    try {
      await retryPage.goto(url + '/guide/public/apr-20')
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
