import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-chromium'
import { auditEdgeSets } from './geometry.mjs'

// Requires the Vite dev server (`yarn dev`, default port 5173). The /debug
// route and the /guidebook middleware are dev-only, so `vite preview` will not
// work even though the production app itself does.
const url = process.argv[2] || 'http://127.0.0.1:5173'
console.log('Browser checks against dev server ' + url)
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.locator('.node').first().waitFor()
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
  await page.getByLabel('已走过这个节点').check()
  await page.reload()
  await page.getByLabel('已走过这个节点').waitFor()
  assert.ok(await page.getByLabel('已走过这个节点').isChecked())
  await page.getByLabel('关闭详情').click()
  await page.getByRole('button', { name: '游玩记录' }).click()
  await page.getByLabel('光玉 1', { exact: true }).check()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=public%2F12')
  await page.locator('.chapter h1').filter({ hasText: '4月20日' }).waitFor()
  const labelEdges = page.locator('path[data-kind="label"]')
  await labelEdges.first().waitFor({ state: 'attached' })
  assert.ok((await labelEdges.count()) > 0, 'Board entry labels must be linked')
  assert.equal(await labelEdges.first().getAttribute('stroke'), '#a07a4a')
  await page.getByLabel('跳转到区块').selectOption({ index: 1 })
  await page.locator('.jump').first().click()
  await page.getByRole('button', { name: '← 返回上一处' }).click()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=events%2F48')
  await page.locator('.node').first().waitFor()
  assert.ok((await page.locator('.node em').count()) > 0, 'P48 aside notes must stay inline')
  await page.goto(url + '/#section=public%2F12')
  await page.getByLabel('路线高亮').selectOption({ index: 1 })
  assert.ok((await page.locator('.node.muted').count()) > 0)
  await page.getByRole('button', { name: '全图', exact: true }).click()
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-chart.png') })
  // Original search was case-insensitive (new RegExp(str, "i")). Multi-term
  // queries and a result cap keep the dropdown usable.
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
  await input.fill('琴美线完全进入')
  await input.press('Enter')
  await page.getByRole('heading', { name: /琴美线完全进入/ }).waitFor()
  await page.getByLabel('关闭详情').click()
  // Option-path arrows must keep the original direction (+ right, - left).
  await input.fill('寻找范围的确定（一）')
  await page.locator('.results > button').first().click()
  await page.locator('.choice').first().waitFor()
  assert.equal(await page.locator('.choice').count(), 4)
  assert.equal(await page.locator('.choice b').first().innerText(), '→')
  assert.equal(await page.locator('.choice b').nth(1).innerText(), '↓')
  await page.getByLabel('关闭详情').click()
  // Original contents entries (P00) are the legacy entry points; every one
  // must resolve to a real section or stay on the manual page.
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
  // Manual search hits must be unique and scroll to a rendered element
  // (guide heading, legend paragraph, contents button or credits).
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
  // The P01 example comment must be readable in the manual, including the
  // nested-span event note and the 8 bright/gray event icon pairs.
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
  assert.ok((await page.locator('.credits img').count()) === 3, 'Exactly three credit logos')
  const creditAlts = await page.locator('.credits img').evaluateAll((images) =>
    images.map((image) => image.getAttribute('alt')),
  )
  assert.deepEqual(creditAlts, ['神创工程组标志', 'Key Fans Club 标志', 'CLANNAD 中文化标志'])
  await input.fill('图例示例注释')
  assert.equal(await page.locator('.results > button').count(), 1)
  await page.locator('.results > button').first().click()
  await page.locator('#entry-p1_box_1_0').waitFor({ state: 'visible' })
  // P53 cross-reference comments open the shared body comment, not an empty card.
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_7_0')
  await page.getByRole('heading', { name: '符合风子“光”消失事件触发条件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_9_0')
  await page.getByRole('heading', { name: '风子“光”消失事件' }).waitFor()
  await page.getByLabel('关闭详情').click()
  // P23 judge override: box[17][3] is a Nagisa BAD ENDING, not a P51 jump.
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
  // Visible errata regressions: corrected headings, names, dates and the
  // positional P6 option arrows.
  await page.goto(url + '/#section=public%2F5&node=p6_box_14_1')
  await page.getByRole('heading', { name: '与风子相遇（风子线未进入版）' }).waitFor()
  const errataChoices = page.locator('.drawer .choice')
  assert.deepEqual(await errataChoices.locator('b').allInnerTexts(), ['→', '→', '↓'])
  assert.deepEqual(
    (await errataChoices.allInnerTexts()).map((text) => text.replace(/[→↓]\s*/, '')),
    ['在校内玩', '睡一会', '向她搭话'],
  )
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=nagisa%2F53')
  await page.locator('.chapter h1').filter({ hasText: '4月29日～4月30日' }).waitFor()
  await page.goto(url + '/#section=public%2F18')
  await page.locator('.chapter p[lang="en"]').filter({ hasText: 'April 23rd~Part 1' }).waitFor()
  await page.locator('.nav .manual-link').click()
  await page.locator('.manual h1').waitFor()
  await page.locator('.manual span[lang="en"]').filter({ hasText: 'Legend' }).waitFor()
  await input.fill('28日，春原强迫风子加入')
  await page.locator('.results > button').filter({ hasText: '28日，春原强迫风子加入' }).first().click()
  await page.getByRole('heading', { name: '28日，春原强迫风子加入' }).waitFor()
  await page.getByLabel('关闭详情').click()
  await input.fill('同栖篇,对父亲反应的不解')
  await page.locator('.results > button').filter({ hasText: '同栖篇,对父亲反应的不解' }).first().click()
  await page.getByRole('heading', { name: /对父亲反应的不解/ }).waitFor()
  await page.getByLabel('关闭详情').click()
  await page.goto(url + '/#section=missing%2F1')
  await page.getByRole('alert').waitFor()
  assert.match(await page.getByRole('alert').innerText(), /找不到/)
  // Retired public URLs: /day/:dayKey and ?anchor=... must still land on a
  // route section (and the exact anchor node) instead of the prologue.
  await page.goto(url + '/day/04-20')
  await page.locator('h1').filter({ hasText: '4月20日' }).waitFor()
  assert.equal(await page.evaluate(() => location.pathname + location.search), '/')
  assert.match(await page.evaluate(() => location.hash), /section=public%2F12/)
  assert.equal(await page.locator('.legacy').count(), 1)
  await page.getByRole('button', { name: /一之濑 琴美/ }).click()
  assert.match(await page.evaluate(() => location.hash), /section=kotomi%2F40/)
  await page.goto(url + '/day/04-27')
  await page.locator('.legacy').waitFor()
  assert.equal(await page.locator('.legacy button').count(), 5)
  await page.getByRole('button', { name: /古河 渚.*4月26日～4月27日/ }).click()
  assert.match(await page.evaluate(() => location.hash), /section=nagisa%2F51/)
  await page.goto(url + '/day/04-29')
  await page.locator('.legacy').waitFor()
  assert.match(await page.evaluate(() => location.hash), /section=nagisa%2F53/)
  await page.getByRole('button', { name: /一之濑 琴美.*4月25日～5月4日/ }).waitFor()
  await page.getByRole('button', { name: /伊吹 风子.*4月28日～4月30日/ }).click()
  assert.match(await page.evaluate(() => location.hash), /section=fuuko%2F44/)
  await page.goto(url + '/day/04-21')
  await page.locator('.legacy').waitFor()
  assert.match(await page.evaluate(() => location.hash), /section=public%2F13/)
  const day0421 = await page.locator('.legacy button').allInnerTexts()
  const kotomiRange = day0421.findIndex((t) => t.includes('一之濑 琴美'))
  const public20 = day0421.findIndex((t) => t.includes('公共路线') && t.includes('4月20日'))
  assert.ok(kotomiRange >= 0 && public20 >= 0 && kotomiRange < public20, '4/20–4/23 range ranks before bare 4/20')
  await page.goto(url + '/day/04-27?anchor=p43_retKFMT6')
  await page.getByRole('heading', { name: '风子大师（六）' }).waitFor()
  assert.match(await page.evaluate(() => location.hash), /section=fuuko%2F43&node=p43_box_9_1/)
  await page.goto(url + '/day/04-14?anchor=p1_header')
  await page.locator('#entry-p1_box_0_1').waitFor({ state: 'visible' })
  assert.match(await page.evaluate(() => location.hash), /section=manual/)
  // A node with both a comment and a jump exposes the two actions separately.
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
  // Debug overlay: gotolink lines, locatable gotopage targets and P00/P01 view.
  await page.goto(url + '/debug/page/12?node=p12_box_22_0')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.locator('#dbg-p12_box_22_0.focused').waitFor()
  assert.ok((await page.locator('.golink').count()) > 0, 'gotolink targets must be drawn')
  await page.goto(url + '/debug/page/12')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  const linkPoint = await page.locator('.golink-hit').first().evaluate((element) => {
    const path = element
    const total = path.getTotalLength()
    const matrix = path.getScreenCTM()
    for (const ratio of [0.2, 0.3, 0.4, 0.6, 0.7, 0.8]) {
      const point = path.getPointAtLength(total * ratio)
      const x = point.x * matrix.a + point.y * matrix.c + matrix.e
      const y = point.x * matrix.b + point.y * matrix.d + matrix.f
      if (document.elementFromPoint(x, y) === path) return { x, y }
    }
    return null
  })
  assert.ok(linkPoint, 'gotolink line must have a clickable visible point')
  await page.mouse.click(linkPoint.x, linkPoint.y)
  await page.locator('.focused').first().waitFor()
  await page.goto(url + '/debug/page/3')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  const port = page.locator('a[aria-label="转到第4页"]')
  await port.waitFor()
  const portHref = await port.getAttribute('href')
  assert.match(portHref, /^\/debug\/page\/4\?node=p4_box_0_0/)
  await port.locator('circle').click()
  await page.locator('#dbg-p4_box_0_0.focused').waitFor()
  // P4→P3 uses the reverse continuation port (in-port targetNodeIds).
  const back = page.locator('a[aria-label="转到第3页"]')
  await back.waitFor()
  assert.match(await back.getAttribute('href'), /^\/debug\/page\/3\?node=p3_box_16_1/)
  await back.locator('circle').click()
  await page.locator('#dbg-p3_box_16_1.focused').waitFor()
  // An anchorless gotopage targets the target page's entry node.
  await page.goto(url + '/debug/page/2')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  const entry = page.locator('a[href="/debug/page/3?node=p3_box_0_0"]')
  await entry.waitFor()
  await entry.click()
  await page.locator('#dbg-p3_box_0_0.focused').waitFor()
  // P00 box 0 goes to the P01 legend; the anchored 公共线路 entry goes to the
  // P01 prologue via p1_header2. Do not collapse both to the first story node.
  await page.goto(url + '/debug/page/0')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.locator('a[href="/debug/page/1?node=p1_box_0_0"]').click()
  await page.locator('#dbg-p1_box_0_0.focused').waitFor()
  await page.goto(url + '/debug/page/0')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.locator('a[href*="node=p1_box_6_0"]').click()
  await page.locator('#dbg-p1_box_6_0.focused').waitFor()
  await page.goto(url + '/debug/page/1')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.getByText('图例 / 4月14日序章').waitFor()
  await page.getByText('P1：图例').waitFor()
  for (const [pageNumber, title] of [
    [50, '风子大师（三）'],
    [57, '3对3篮球赛(二)'],
  ]) {
    await page.goto(url + '/debug/page/' + pageNumber)
    await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
    await page.locator('.debug h2').filter({ hasText: title }).waitFor()
  }
  // Dual-viewport check: the overlay uses the live iframe box coordinates, so
  // the event key must land where the original DOM renders it, not at y=204.
  for (const viewport of [
    { width: 1200, height: 800 },
    { width: 2000, height: 1200 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto(url + '/debug/page/1')
    await page.waitForFunction(
      () => Number(document.querySelector('main.debug')?.getAttribute('data-live')) > 0,
      null,
      { timeout: 20000 },
    )
    const frame = page.frames().find((candidate) => candidate.url().includes('cvg.html'))
    assert.ok(frame, 'original iframe must be available')
    const live = await frame.evaluate(() => {
      const box = window.box[5][3]
      const button = box.btn || box
      return { x: button.leftx, y: button.topy }
    })
    const rendered = await page.locator('[data-node="p1_box_5_3"] rect').evaluate((element) => ({
      x: Number(element.getAttribute('x')),
      y: Number(element.getAttribute('y')),
    }))
    assert.deepEqual(rendered, live, 'P1 event key must follow live iframe coordinates')
  }
  await page.setViewportSize({ width: 1600, height: 950 })
  await page.goto(url + '/debug/page/0')
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.getByText('P0 目录页').waitFor()
  assert.equal(await page.locator('[data-node^="p0_box_"]').count(), 26)
  await page.goto(url)
  await page.locator('.node').first().waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '目录', exact: true }).click()
  await page.locator('.nav summary').filter({ hasText: '特殊事件' }).click()
  await page.getByRole('button', { name: '心跳☆高中', exact: true }).click()
  await page.locator('h1').filter({ hasText: '心跳☆高中' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-mobile.png') })
  await page.setViewportSize({ width: 1600, height: 950 })
  for (const number of [3, 4, 12, 18, 19, 20, 23, 48, 49, 50, 56, 57, 58, 64, 65, 66]) {
    await page.goto(url + '/debug/page/' + number)
    const frame = page.frameLocator('iframe')
    await frame.locator('#divHd0Table').waitFor({ state: 'visible' })
    const graph = JSON.parse(fs.readFileSync('generated/pages/' + number + '.json'))
    const original = await frame.locator('body').evaluate(() => ({
      nodes: window.box.flatMap((row, r) =>
        row.map((o, c) => ({ r, c, x: (o.btn || o).leftx, y: (o.btn || o).topy, text: o.title })),
      ),
      wires: window.line
        .filter((w) => w.Points)
        .map((w) => w.Points.map((p) => ({ x: p.leftx, y: p.topy }))),
      lines: window.line.flatMap((w) => w.Lines || []).length,
    }))
    assert.deepEqual(
      original.wires,
      graph.wires.map((w) => w.points),
    )
    assert.equal(
      original.lines,
      graph.wires.reduce((total, wire) => total + wire.lines.length, 0),
      'Linkline.Lines must be preserved verbatim',
    )
    const audit = auditEdgeSets([graph])
    const expectedOriginal =
      number === 57 ? ['p57_box_4_0-p57_box_5_0', 'p57_box_4_0-p57_box_5_1'] : []
    const expectedRebuilt =
      number === 57 ? ['p57_box_4_1-p57_box_5_0', 'p57_box_4_1-p57_box_5_1'] : []
    assert.deepEqual(audit.originalOnly, expectedOriginal, 'P' + number + ' manuscript-only edges')
    assert.deepEqual(audit.rebuiltOnly, expectedRebuilt, 'P' + number + ' rebuilt-only edges')
    for (const n of graph.nodes) {
      const [, r, c] = n.id.match(/_box_(\d+)_(\d+)/)
      const o = original.nodes.find((o) => o.r === +r && o.c === +c)
      assert.equal(o.x, n.legacyRect.x)
      assert.equal(o.y, n.legacyRect.y)
      assert.ok((await page.locator('[data-node="' + n.id + '"]').count()) === 1)
    }
    assert.equal(await page.locator('polyline[data-source]').count(), graph.edges.length)
    if ([3, 12, 18, 23, 48, 56, 64].includes(number))
      await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-overlay-' + number + '.png') })
    console.log(
      'Overlay P' +
        number +
        ': ' +
        graph.nodes.length +
        ' positions, ' +
        graph.wires.length +
        ' source links, ' +
        audit.originalEdges +
        ' manuscript edges, ' +
        audit.originalOnly.length +
        '+' +
        audit.rebuiltOnly.length +
        ' adjudicated differences',
    )
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  async function setLang(value) {
    await page.locator('.lang select').selectOption(value)
    await page.waitForTimeout(500)
  }
  // P23: author copy and comments must quote the current game options, not the
  // old manuscript labels.
  await page.goto(url + '/#section=public%2F23&node=p23_box_15_0')
  await page.locator('.node').first().waitFor()
  await page.waitForTimeout(800)
  assert.equal(
    await page.locator('[data-node="p23_box_16_2"] .node-main strong').innerText(),
    '去问个清楚',
  )
  assert.equal(
    await page.locator('[data-node="p23_box_16_3"] .node-main strong').innerText(),
    '没兴趣',
  )
  let p23Text = await page.locator('.drawer').innerText()
  assert.match(p23Text, /去问个清楚/)
  assert.doesNotMatch(p23Text, /问问看他们/)
  await setLang('en')
  assert.equal(
    await page.locator('[data-node="p23_box_16_2"] .node-main strong').innerText(),
    "Ask them what's wrong",
  )
  assert.equal(
    await page.locator('[data-node="p23_box_16_3"] .node-main strong').innerText(),
    "I'm not interested",
  )
  await setLang('ja')
  assert.equal(
    await page.locator('[data-node="p23_box_16_2"] .node-main strong').innerText(),
    '訊いてみる',
  )
  assert.equal(
    await page.locator('[data-node="p23_box_16_3"] .node-main strong').innerText(),
    '興味ない',
  )
  await setLang('zh-CN')
  // P02 event flags: the eight non-interactive marks expose their lit/unlit
  // state through localised accessible names while keeping the bright/gray art.
  await page.goto(url + '/#section=public%2F2&node=p2_box_17_0')
  await page.locator('.drawer').waitFor()
  await page.waitForTimeout(800)
  const p02Flags = page.locator('.drawer .eventflags').first()
  assert.equal(await p02Flags.locator('span[role="img"]').count(), 8)
  async function flagState(name) {
    const flag = p02Flags.locator('span[role="img"]').filter({ hasText: name }).first()
    return flag.getAttribute('aria-label')
  }
  assert.match(await flagState('智代64HIT'), /已点亮/)
  assert.match(await flagState('伪女友事件'), /已点亮/)
  assert.match(await flagState('风子大师'), /已点亮/)
  assert.match(await flagState('枪战游戏/业余棒球'), /未点亮/)
  assert.equal(await p02Flags.locator('img[alt=""]').count(), 8)
  await setLang('en')
  assert.equal(await flagState('Tomoyo’s 64-hit combo'), 'Tomoyo’s 64-hit combo — lit')
  assert.equal(await flagState('The fake girlfriend event'), 'The fake girlfriend event — lit')
  assert.equal(await flagState('Fuko Master'), 'Fuko Master — lit')
  assert.equal(
    await flagState('Gunfight Game / Amateur Baseball'),
    'Gunfight Game / Amateur Baseball — not lit',
  )
  await setLang('ja')
  assert.match(await flagState('智代の64HIT'), /点灯$/)
  assert.match(await flagState('偽彼女イベント'), /点灯$/)
  assert.match(await flagState('風子マスター'), /点灯$/)
  assert.match(await flagState('銃撃戦ゲーム／草野球'), /消灯$/)
  await setLang('zh-CN')
  // P49: one parallel menu, game order, retry and exit outcomes. A failed
  // result card deep link must return to its parent menu without history.
  await page.goto(url + '/#section=events%2F48&node=p49_box_18_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .menu-choice').first().waitFor()
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  let p49Choices = page.locator('.drawer .menu-choice')
  assert.match(await p49Choices.nth(0).innerText(), /用鼻子喝饮料/)
  assert.match(await p49Choices.nth(2).innerText(), /失败，返回本菜单/)
  assert.doesNotMatch(await p49Choices.nth(2).innerText(), /前进\/达成/)
  assert.match(await p49Choices.nth(2).innerText(), /重试：返回本菜单/)
  assert.match(await p49Choices.nth(4).innerText(), /离开菜单/)
  const failedLabel = await p49Choices.nth(2).getAttribute('aria-label')
  assert.match(failedLabel, /替换聊天对象/)
  assert.match(failedLabel, /失败，返回本菜单/)
  assert.match(failedLabel, /·/)
  await page.goto(url + '/#section=events%2F48&node=p49_box_21_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  await page.locator('.drawer .retry-parent').click()
  await page.waitForTimeout(300)
  assert.match(await page.evaluate(() => location.hash), /node=p49_box_18_0/)
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  await setLang('en')
  await page.goto(url + '/#section=events%2F48&node=p49_box_21_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.drawer .retry-parent').waitFor()
  assert.match(await page.locator('.drawer .retry-parent').innerText(), /Retry: return to this menu/)
  await page.locator('.drawer .retry-parent').click()
  await page.waitForTimeout(300)
  assert.match(await page.evaluate(() => location.hash), /node=p49_box_18_0/)
  assert.equal(await page.locator('.drawer .menu-choice').count(), 5)
  assert.match(await page.locator('.drawer .menu-choice').nth(2).innerText(), /Fails; returns to this menu/)
  assert.match(
    await page.locator('.drawer .menu-choice').nth(2).getAttribute('aria-label'),
    /·/,
  )
  await setLang('zh-CN')
  // P50: corrected final title, both title stages and every prerequisite.
  await page.goto(url + '/#section=events%2F48&node=p50_box_20_1')
  await page.locator('.node').first().waitFor()
  await page.waitForTimeout(900)
  let p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /风子使/)
  assert.match(p50Text, /风子大师/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /捏捏鼻子/)
  assert.doesNotMatch(p50Text, /“揉鼻子”/)
  await setLang('en')
  p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /Fuko User/)
  assert.match(p50Text, /Fuko Master/)
  assert.match(p50Text, /April 27/)
  assert.match(p50Text, /April 30/)
  assert.match(p50Text, /Massage her nose/)
  await setLang('ja')
  p50Text = await page.locator('.drawer').innerText()
  assert.match(p50Text, /風子使い/)
  assert.match(p50Text, /風子マスター/)
  assert.match(p50Text, /4月27日/)
  assert.match(p50Text, /4月30日/)
  assert.match(p50Text, /鼻を揉む/)
  // Script correction notes and referenced conditional menus. P43's three
  // April 26 branches carry the same note and reference the P49 menu that the
  // guide does not expand; it must stay clearly separate from live menus.
  await setLang('zh-CN')
  for (const [section, node] of [
    ['public/12', 'p12_box_7_0'],
    ['public/18', 'p19_box_2_0'],
    ['events/25', 'p25_box_10_0'],
    ['tomoyo/29', 'p29_box_14_0'],
    ['events/39', 'p39_box_6_2'],
    ['kotomi/42', 'p42_box_2_1'],
    ['fuuko/43', 'p43_box_6_0'],
    ['fuuko/46', 'p46_box_10_0'],
  ]) {
    await page.goto(url + '/#section=' + encodeURIComponent(section) + '&node=' + node)
    await page.locator('.node').first().waitFor()
    await page.locator('.script-note').waitFor()
    assert.ok((await page.locator('.script-note').innerText()).length > 20)
  }
  await page.goto(url + '/#section=fuuko%2F43&node=p43_box_6_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.script-note').waitFor()
  assert.match(await page.locator('.script-note').innerText(), /4月24日/)
  assert.match(await page.locator('.script-note').innerText(), /4月26日/)
  assert.match(await page.locator('.script-note').innerText(), /4月27日/)
  assert.equal(await page.locator('.game-menu.current').count(), 0)
  assert.equal(await page.locator('.game-menu.referenced').count(), 1)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /引用的条件菜单/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /条件性返回/)
  assert.equal(await page.locator('.game-menu.referenced .menu-choice').count(), 5)
  assert.equal(await page.locator('.game-menu.referenced .menu-actions').count(), 0)
  await setLang('en')
  assert.match(await page.locator('.script-note').innerText(), /April 24/)
  assert.match(await page.locator('.script-note').innerText(), /April 26/)
  assert.match(await page.locator('.script-note').innerText(), /April 27/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Referenced conditional menu/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Conditional return/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /Make her drink juice/)
  await setLang('ja')
  assert.match(await page.locator('.script-note').innerText(), /4月24日/)
  assert.match(await page.locator('.script-note').innerText(), /4月26日/)
  assert.match(await page.locator('.script-note').innerText(), /4月27日/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /参照された条件メニュー/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /条件付きで戻る/)
  assert.match(await page.locator('.game-menu.referenced').innerText(), /鼻からジュースを飲ませる/)
  await setLang('zh-CN')
  // P50 failed result cards return to their actual parent menu, including
  // from a cold deep link, and conditional retries remain distinct.
  for (const [node, parent] of [
    ['p50_box_7_0', 'p50_box_4_0'],
    ['p50_box_17_0', 'p50_box_14_0'],
  ]) {
    await page.goto(url + '/#section=events%2F48&node=' + node)
    await page.locator('.node').first().waitFor()
    await page.locator('.drawer .retry-parent').waitFor()
    await page.locator('.drawer .retry-parent').click()
    await page.waitForTimeout(300)
    assert.match(await page.evaluate(() => location.hash), new RegExp('node=' + parent))
    assert.equal(await page.locator('.game-menu.current').count(), 1)
  }
  await page.goto(url + '/#section=events%2F48&node=p50_box_7_0')
  await page.locator('.node').first().waitFor()
  assert.match(await page.locator('.drawer .retry-parent').innerText(), /重试/)
  await setLang('en')
  assert.match(await page.locator('.drawer .retry-parent').innerText(), /Retry/)
  await setLang('ja')
  assert.match(await page.locator('.drawer .retry-parent').innerText(), /再試行/)
  await setLang('zh-CN')
  // P50 6_0 is an unconditional retry; 5_0 is conditional (MAX-dependent).
  await page.goto(url + '/#section=events%2F48&node=p50_box_6_0')
  await page.locator('.node').first().waitFor()
  let retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /重试/)
  assert.doesNotMatch(retryLabel, /条件性/)
  await setLang('en')
  retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /Retry/)
  assert.doesNotMatch(retryLabel, /Conditional/)
  await setLang('ja')
  retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /再試行/)
  assert.doesNotMatch(retryLabel, /条件付き/)
  await setLang('zh-CN')
  await page.goto(url + '/#section=events%2F48&node=p50_box_5_0')
  await page.locator('.node').first().waitFor()
  retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /条件性重试/)
  await setLang('en')
  retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /Conditional retry/)
  await setLang('ja')
  retryLabel = await page.locator('.drawer .retry-parent').innerText()
  assert.match(retryLabel, /条件付き再試行/)
  await setLang('zh-CN')
  // P13 7_0 comment title follows the corrected event title in all languages.
  await page.goto(url + '/#section=public%2F13&node=p13_box_7_0')
  await page.locator('.node').first().waitFor()
  assert.equal(await page.locator('.drawer h2').innerText(), '风子大师')
  await setLang('en')
  assert.equal(await page.locator('.drawer h2').innerText(), 'Fuko Master')
  await setLang('ja')
  assert.equal(await page.locator('.drawer h2').innerText(), '風子マスター')
  await setLang('zh-CN')
  // P13/P19/P42/P50 corrected copy is the visible source of truth.
  await page.goto(url + '/#section=public%2F13')
  await page.locator('.node').first().waitFor()
  assert.equal(
    await page.locator('[data-node="p13_box_11_0"] .node-main strong').innerText(),
    '让古河再去一次',
  )
  await setLang('en')
  assert.equal(
    await page.locator('[data-node="p13_box_11_0"] .node-main strong').innerText(),
    'Make Furukawa go again',
  )
  await setLang('ja')
  assert.equal(
    await page.locator('[data-node="p13_box_11_0"] .node-main strong').innerText(),
    'もう一度古河に行かせる',
  )
  await setLang('zh-CN')
  await page.goto(url + '/#section=public%2F18&node=p19_box_2_0')
  await page.locator('.node').first().waitFor()
  assert.match(await page.locator('.script-note').innerText(), /4月17日/)
  await setLang('en')
  assert.match(await page.locator('.script-note').innerText(), /April 17/)
  assert.match(await page.locator('.script-note').innerText(), /empty classroom/)
  await setLang('ja')
  assert.match(await page.locator('.script-note').innerText(), /4月17日/)
  assert.match(await page.locator('.script-note').innerText(), /空き教室/)
  await setLang('zh-CN')
  await page.goto(url + '/#section=kotomi%2F42&node=p42_box_2_1')
  await page.locator('.node').first().waitFor()
  assert.match(await page.locator('.script-note').innerText(), /告白/)
  await setLang('en')
  assert.match(await page.locator('.script-note').innerText(), /Confess/)
  assert.match(await page.locator('.script-note').innerText(), /affection/)
  await setLang('ja')
  assert.match(await page.locator('.script-note').innerText(), /告白する/)
  assert.match(await page.locator('.script-note').innerText(), /好感度/)
  await setLang('zh-CN')
  await page.goto(url + '/#section=events%2F48&node=p50_box_20_1')
  await page.locator('.node').first().waitFor()
  assert.match(await page.locator('.drawer').innerText(), /风子使/)
  assert.match(await page.locator('.drawer').innerText(), /风子大师/)
  // P53: all five final-shot variants stay visible in every language.
  await page.goto(url + '/#section=nagisa%2F53&node=p53_box_17_0')
  await page.locator('.node').first().waitFor()
  await page.locator('.menu-variants').waitFor()
  await setLang('en')
  let variants = await page.locator('.menu-variants').innerText()
  for (const name of ['Tomoyo', 'Yoshino Yusuke', 'Misae', 'Akio', 'Kyou']) assert.match(variants, new RegExp(name))
  assert.match(variants, /Drawn in this guide/)
  assert.match(variants, /never changes/)
  await setLang('ja')
  variants = await page.locator('.menu-variants').innerText()
  for (const name of ['智代', '芳野祐介', '美佐枝', 'オッサン', '杏']) assert.match(variants, new RegExp(name))
  assert.match(variants, /この攻略図の分岐/)
  assert.match(variants, /常に同じ/)
  await setLang('zh-CN')
  variants = await page.locator('.menu-variants').innerText()
  for (const name of ['智代', '芳野祐介', '美佐枝', '大叔', '杏']) assert.match(variants, new RegExp(name))
  assert.match(variants, /当前攻略图/)
  assert.match(variants, /始终不变/)
  // P61: the four terminal results stay distinct.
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
    assert.ok(
      p61Cards.some((text) => text.includes(ending)),
      'P61 terminal missing: ' + ending,
    )
  await setLang('zh-CN')
  // Language switching keeps the current hash and progress, and search works
  // in the active language including calibrated game choices.
  await page.goto(url + '/#section=public%2F12&node=p12_box_22_0')
  await page.locator('.node').first().waitFor()
  await page.getByLabel('已走过这个节点').check()
  const beforeHash = await page.evaluate(() => location.hash)
  await setLang('en')
  assert.equal(await page.evaluate(() => location.hash), beforeHash)
  assert.ok(await page.getByLabel('Visited this node').isChecked())
  assert.match(await page.locator('.chapter h1').innerText(), /April 20/)
  await page.getByLabel('Close details').click()
  const sectionHash = await page.evaluate(() => location.hash)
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
  assert.equal(await page.evaluate(() => location.hash), sectionHash)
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
  // Mobile: dark mast contrast, a real search field, hidden skip link, and a
  // localised zoom label.
  await setLang('zh-CN')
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
  assert.equal(
    await page.locator('.zoom button').last().innerText(),
    'Fit',
  )
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await page.screenshot({ path: path.join(os.tmpdir(), 'cvg-mobile-en-latest.png') })
  assert.deepEqual(errors, [])
  console.log(
    'Search (case/multi-term/cap), language switching, P23 official wording, P49 menu/retry, P50 titles/prerequisites, P53 variants, P61 terminals, comments, option arrows, node actions, progress, contents, legacy URLs, debug targets, board navigation, history, highlight, mobile navigation and overlay checks passed.',
  )
} finally {
  await browser.close()
}
