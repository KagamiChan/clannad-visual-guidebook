import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout } from 'node:timers/promises'
import type { Browser, Page } from 'playwright-chromium'
import manifest from '../data/manifest.json' with { type: 'json' }

const chapters = manifest.routes.flatMap(route => route.sections.map(section => section.sectionId))
const start = 'public/apr-14'
const packagePrefix = 'clannad-offline:'

async function waitForWorkerState(check: () => Promise<boolean>, message: string) {
  const deadline = Date.now() + 15_000
  while (!await check()) {
    assert.ok(Date.now() < deadline, message)
    await setTimeout(75)
  }
}

async function openCompanionTab(page: Page, tab: 'plan' | 'progress') {
  if ((await page.locator('.drawer .companion-panel').count()) === 0) {
    await page.locator('.companion-btn').click()
    await page.locator('.drawer .companion-panel').waitFor()
  }
  const tabBtn = page.locator(`[data-companion-tab="${tab}"]`)
  if ((await tabBtn.getAttribute('aria-selected')) !== 'true') {
    await tabBtn.click()
  }
}

export async function saveOfflineGuide(page: Page, label: string) {
  const section = page.locator('.offline-guide')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await openCompanionTab(page, 'progress')
  await section.getByRole('button', { name: label, exact: true }).click()
  await page.locator('.offline-guide progress').waitFor({ state: 'attached' })
  await page.locator('.offline-guide[data-saved=true][data-offline-state=available]').waitFor({ timeout: 120_000 })
  await page.locator('.drawer .close').click()
}

async function checkInstallability(page: Page, url: string) {
  const client = await page.context().newCDPSession(page)
  try {
    const manifest = await client.send('Page.getAppManifest')
    assert.equal(manifest.url, url + '/manifest.webmanifest')
    assert.deepEqual(manifest.errors, [])
    assert.deepEqual((await client.send('Page.getInstallabilityErrors')).installabilityErrors, [])
  } finally {
    await client.detach()
  }

  const installation = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const names = ['/icon-192.png', '/icon-512.png', '/icon-maskable-192.png',
      '/icon-maskable-512.png', '/apple-touch-icon.png', '/og-card.jpg']
    const sizes = await Promise.all(names.map(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }))
    return {
      worker: registration.active?.scriptURL,
      scope: registration.scope,
      sizes,
    }
  })
  assert.equal(installation.worker, url + '/sw.js')
  assert.equal(installation.scope, url + '/')
  assert.deepEqual(installation.sizes, [[192, 192], [512, 512], [192, 192], [512, 512], [180, 180], [1200, 630]])
}

async function inspectPack(page: Page, lang: string, ids: string[]) {
  const payload = await page.evaluate(async lang => {
    const names = (await caches.keys()).filter(name => name.includes(':guide:'))
    const cache = await caches.open(names.find(name => name.includes(':guide:' + lang + ':'))!)
    const groups: Record<string, { count: number; bytes: number }> = {}
    const pages = []
    const markdown = []
    const indexes = []
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname
      if (path.includes('/guide/')) pages.push(path)
      if (path.includes('/guide-markdown/')) markdown.push(path)
      if (path.includes('/_virtual_guide-search-')) indexes.push(path)
      const group = path.includes('/guide/') ? 'HTML' : path.includes('/guide-markdown/') ? 'Markdown'
        : path.endsWith('.woff2') ? 'fonts' : path.endsWith('.js') ? 'JavaScript'
          : path.endsWith('.css') ? 'CSS' : 'other'
      groups[group] ??= { count: 0, bytes: 0 }
      groups[group].count++
      groups[group].bytes += (await (await cache.match(request))!.blob()).size
    }
    return { groups, names, pages, markdown, indexes }
  }, lang)
  assert.equal(payload.names.length, 1, lang + ' has exactly one complete pack')
  assert.deepEqual(payload.pages.sort(), [...ids, 'intro'].map(id => '/' + lang + '/guide/' + id).sort())
  assert.deepEqual(payload.markdown.sort(), ids.map(id => '/' + lang + '/guide-markdown/' + id).sort())
  assert.equal(payload.indexes.length, 1)
  assert.ok(payload.indexes[0].includes('search-' + lang + '-'))
  console.log('Offline payload ' + lang + ' (decoded response bytes): ' + JSON.stringify(payload.groups))
  return payload.names[0]
}

async function loadOptionalFont(page: Page, lang: string) {
  const paths = await page.evaluate(async family => {
    await document.fonts.ready
    const stylesheet = document.querySelector<HTMLLinkElement>('link[href*="/assets/plex-' + family + '-"]')!
    const css = await fetch(stylesheet.href).then(response => response.text())
    const candidates = new Set([...css.matchAll(/url\(["']?([^"')]+\.woff2)/g)]
      .map(match => new URL(match[1], stylesheet.href).href))
    const unused = []
    for (const path of candidates) {
      if (!await caches.match(path)) unused.push(path)
      if (unused.length === 2) break
    }
    return unused
  }, lang === 'zh' ? 'sc' : 'jp')
  assert.equal(paths.length, 2, lang + ' optional font slices were excluded from prefetch')
  const [loaded] = paths
  const fetched = await page.evaluate(async url => {
    const response = await fetch(url)
    return [response.status, (await response.arrayBuffer()).byteLength]
  }, loaded)
  assert.equal(fetched[0], 200)
  assert.ok(fetched[1] > 0)
  await waitForWorkerState(() => page.evaluate(async url => !!await caches.match(url), loaded), 'font slice was cached on demand')
  return paths
}

async function checkOfflineLocale(browser: Browser, url: string, entry: {
  lang: string; documentLang: string; save: string; search: string; query: string; offline: string
}) {
  const { lang, documentLang, save, search, query, offline } = entry
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' })
  const path = '/' + lang + '/guide/'
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.goto(url + path + start)
    await saveOfflineGuide(page, save)
    if (lang === 'en') await checkInstallability(page, url)
    const name = await inspectPack(page, lang, chapters)
    await openCompanionTab(page, 'progress')
    const panel = page.locator('.offline-guide')
    await page.locator('.offline-guide[data-offline-state=available]').waitFor()
    assert.ok(await panel.evaluate(section => {
      const bounds = section.getBoundingClientRect()
      return document.documentElement.scrollWidth <= 320 && section.scrollWidth <= section.clientWidth &&
        bounds.left >= 0 && bounds.right <= 320
    }), lang + ' guide and offline controls fit at 320px')

    if (lang === 'en') {
      await panel.getByRole('button', { name: 'Refresh download' }).click()
      await page.locator('.offline-guide[data-saved=true][data-offline-state=available]').waitFor()
      const afterRefresh = await page.evaluate(() => caches.keys())
      assert.ok(!afterRefresh.includes(name), 'refresh replaced the previous complete cache')
      await page.evaluate(async () => {
        for (const path of ['/sitemap.xml', '/llms.txt', '/robots.txt']) await (await fetch(path)).text()
      })
      await waitForWorkerState(() => page.evaluate(async () => (
        await Promise.all(['/sitemap.xml', '/llms.txt', '/robots.txt'].map(path => caches.match(path)))
      ).every(Boolean)), 'discovery documents were cached')
    }

    const fonts = lang === 'en' ? [] : await loadOptionalFont(page, lang)
    await context.setOffline(true)
    const intro = await page.goto(url + path + 'intro')
    assert.equal(intro?.fromServiceWorker(), true)
    assert.equal(await page.locator('.event-legend li').count(), 8)
    if (fonts.length) {
      const statuses = await page.evaluate(urls => Promise.all(urls.map(async url => (await fetch(url)).status)), fonts)
      assert.deepEqual(statuses, [200, 503], lang + ' cached font loads and the missing font returns a clean offline response')
    }
    for (const suffix of ['/', '?utm_source=bookmark', '/?utm_source=link&node=misae_0140']) {
      const snapshot = await page.goto(url + path + 'misae' + suffix)
      assert.equal(snapshot?.status(), 200)
      assert.equal(snapshot?.fromServiceWorker(), true)
      await page.locator('.node').first().waitFor()
      if (suffix.includes('node=')) {
        await page.locator('.drawer').waitFor()
        assert.equal(new URL(page.url()).searchParams.get('node'), 'misae_0140')
      }
    }
    // These document requests were never made by a browser page before the download.
    const first = await page.goto(url + path + 'public/apr-20')
    assert.equal(first?.status(), 200)
    assert.equal(first?.fromServiceWorker(), true)
    await page.locator('.node').first().waitFor()
    await page.getByRole('combobox', { name: search }).fill(query)
    await page.locator('.results [role=option]').first().waitFor()
    if (lang === 'en') {
      await page.getByRole('option', { name: /Massage her nose.*Fuko Ibuki.*April 30/ }).click()
      await page.waitForURL('**/en/guide/fuuko?node=fuuko_0800')
      await page.locator('.drawer').getByText('Massage her nose', { exact: true }).first().waitFor()
      const bookmark = page.url()
      const reload = await page.reload()
      assert.equal(reload?.status(), 200, 'a bookmark reload serves the saved chapter')
      assert.equal(reload?.fromServiceWorker(), true)
      assert.equal(page.url(), bookmark)
      await page.locator('.node.focused[data-node=fuuko_0800]').waitFor()
      await page.locator('.drawer').getByText('Massage her nose', { exact: true }).first().waitFor()
      await page.locator('.drawer .close').click()
      await page.locator('[data-node=fuuko_0090] .node-main').click()
      await page.locator('.script-note').waitFor()
      await page.locator('.game-menu.referenced .menu-choice').first().waitFor()
      await openCompanionTab(page, 'plan')
      await page.locator('[data-pick-target=misae_0140]').click()
      await page.locator('.planner-panel[data-plan-status=conditional]').waitFor()
      await page.locator('[data-plan-step=critical] [data-plan-node=misae_0030]').click()
      await page.waitForURL('**/en/guide/misae?node=misae_0030')
      await page.locator('.node.focused[data-node=misae_0030][data-planner-node=critical]').waitFor()
    }

    for (const chapter of chapters) {
      const response = await page.goto(url + path + chapter)
      assert.equal(response?.status(), 200, lang + ' ' + chapter)
      assert.equal(response?.fromServiceWorker(), true, lang + ' ' + chapter)
      assert.equal(await page.locator('html').getAttribute('lang'), documentLang)
      await page.locator('.chart-shell .node').first().waitFor({ state: 'attached' })
    }
    const exported = await page.evaluate(async lang => {
      const response = await fetch('/' + lang + '/guide-markdown/fuuko')
      return [response.status, (await response.text()).includes('sectionId: `fuuko`')]
    }, lang)
    assert.deepEqual(exported, [200, true])
    if (lang === 'en') {
      const discovery = await page.evaluate(async () => {
        const results = []
        for (const path of ['/sitemap.xml', '/llms.txt', '/robots.txt']) {
          const response = await fetch(path)
          results.push([response.status, (await response.text()).includes('https://clannad.moe/')])
        }
        return results
      })
      assert.deepEqual(discovery, [[200, true], [200, true], [200, true]])
    }

    const previous = await page.goto(url + '/')
    assert.equal(previous?.fromServiceWorker(), true)
    await page.waitForURL(url + path + start)

    const fallback = await page.goto(url + '/' + lang + '/uncached-page')
    assert.equal(fallback?.status(), 503)
    assert.equal(fallback?.fromServiceWorker(), true)
    await page.getByRole('heading', { name: offline, exact: true }).waitFor()
    if (lang === 'en') {
      const other = await page.goto(url + '/ja/guide/fuuko')
      assert.equal(other?.status(), 503, 'a saved chapter never fills another locale')
      await page.getByRole('heading', { name: 'オフラインです' }).waitFor()

      await page.goto(url + path + start)
      await openCompanionTab(page, 'progress')
      await panel.getByRole('button', { name: 'Refresh download' }).click()
      await page.locator('.offline-guide[data-saved=true][data-offline-state=error]').waitFor()
      await panel.getByRole('button', { name: 'Clear offline cache' }).click()
      await page.locator('.offline-guide[data-saved=false][data-offline-state=available]').waitFor()
      const cleared = await page.goto(url + path + 'fuuko')
      assert.equal(cleared?.status(), 503, 'clearing a pack also removes its visited HTML')
    }
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}

async function checkUpgrade(browser: Browser, url: string) {
  const source = await fetch(url + '/sw.js').then(response => response.text())
  const firstLine = source.indexOf('\n')
  const previous = JSON.parse(source.slice('const config = '.length, firstLine - 1)) as {
    version: string; entries: string[]; immutable: string[]; guides: Record<string, { assets: string[] }>
  }
  const oldVersion = previous.version
  const entryAsset = previous.entries[0]
  assert.ok(entryAsset)
  const retiredAsset = entryAsset.replace(/\.js$/, '-previous.js')
  previous.immutable.push(retiredAsset)
  previous.guides.en.assets.push(retiredAsset)
  const previousWorker = 'const config = ' + JSON.stringify(previous) + ';' + source.slice(firstLine)
  const newVersion = (oldVersion[0] === '0' ? '1' : '0') + oldVersion.slice(1)
  let upgrading = false
  // A serving endpoint is required because Chromium fetches updates outside
  // Playwright page routing. Advance the real worker lifecycle on one origin.
  const server = createServer(async (request, response) => {
    try {
      if (request.url === '/sw.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' })
        response.end(upgrading ? source.replace(oldVersion, newVersion) : previousWorker)
      } else {
        if (request.url === retiredAsset && upgrading) {
          response.writeHead(404).end()
          return
        }
        const upstream = await fetch(url + (request.url === retiredAsset ? entryAsset : request.url), { redirect: 'manual' })
        const headers = new Headers(upstream.headers)
        headers.delete('content-encoding')
        headers.delete('content-length')
        headers.set('X-Test-Build', upgrading ? 'current' : 'previous')
        response.writeHead(upstream.status, Object.fromEntries(headers))
        response.end(Buffer.from(await upstream.arrayBuffer()))
      }
    } catch {
      response.writeHead(502).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const context = await browser.newContext()
  try {
    const old = await context.newPage()
    const entry = origin + '/en/guide/' + start
    await old.goto(entry)
    await old.waitForFunction(() => !!navigator.serviceWorker.controller)
    const oldCache = packagePrefix + oldVersion + ':visited:en'
    const newCache = packagePrefix + newVersion + ':assets'
    await waitForWorkerState(() => old.evaluate(async ({ entry, oldCache }) =>
      !!await caches.match(entry, { cacheName: oldCache }), { entry, oldCache }), 'the first visit was cached')
    await context.setOffline(true)
    assert.equal((await old.reload())?.status(), 200, 'the first visited chapter is cached without a download')
    await openCompanionTab(old, 'progress')
    await old.locator('.offline-guide[data-offline-state=available][data-saved=false]').waitFor()
    await context.setOffline(false)
    await old.locator('.drawer .close').click()
    await saveOfflineGuide(old, 'Save current language guide offline')
    const cachedBeforeUpgrade = origin + '/en/about'
    await old.goto(cachedBeforeUpgrade)
    await waitForWorkerState(() => old.evaluate(async ({ cachedBeforeUpgrade, oldCache }) =>
      !!await caches.match(cachedBeforeUpgrade, { cacheName: oldCache }), { cachedBeforeUpgrade, oldCache }),
    'the pre-upgrade editorial visit was cached')
    await old.goto(origin + '/ja/guide/' + start)
    await saveOfflineGuide(old, 'この言語の攻略をオフライン用に保存')
    const english = packagePrefix + oldVersion + ':guide:en:0'
    const japanese = packagePrefix + oldVersion + ':guide:ja:0'
    await old.evaluate(() => caches.open('unrelated-app-cache'))
    upgrading = true
    await old.evaluate(async () => (await navigator.serviceWorker.ready).update())
    await waitForWorkerState(() => old.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
      'the next worker is waiting while the old tab is open')
    assert.ok(await old.evaluate(name => caches.has(name), oldCache), 'active tabs retain their build caches')

    await old.close()
    const fresh = await context.newPage()
    const errors: string[] = []
    fresh.on('pageerror', error => errors.push(error.message))
    await fresh.goto(origin + '/offline.html')
    await waitForWorkerState(() => fresh.evaluate(async ({ oldCache, newCache }) => !!navigator.serviceWorker.controller &&
      (await caches.has(newCache)) && !(await caches.has(oldCache)),
    { oldCache, newCache }), 'the active upgrade purged previous visit history')
    const names = await fresh.evaluate(() => caches.keys())
    assert.ok(names.includes('unrelated-app-cache'))
    assert.ok(names.includes(english) && names.includes(japanese), 'both completed packs survived activation')
    assert.equal((await fetch(origin + retiredAsset)).status, 404, 'the old asset has disappeared from the server')
    const chapterUrl = origin + '/en/guide/fuuko'
    await fresh.goto(chapterUrl)
    const currentVisits = packagePrefix + newVersion + ':visited:en'
    await waitForWorkerState(() => fresh.evaluate(async ({ chapterUrl, currentVisits }) =>
      !!await caches.match(chapterUrl, { cacheName: currentVisits }), { chapterUrl, currentVisits }),
    'the newly visited chapter was cached by the new worker')
    await context.setOffline(true)
    const fallback = await fresh.goto(cachedBeforeUpgrade)
    assert.equal(fallback?.status(), 503, 'the new worker no longer serves incidental old HTML')
    await fresh.getByRole('heading', { name: 'You’re offline' }).waitFor()

    const archived = await fresh.goto(chapterUrl)
    assert.equal(archived?.headers()['x-test-build'], 'previous', 'offline navigation prefers the complete pack')
    const bookmark = chapterUrl + '?node=fuuko_0090'
    const saved = await fresh.goto(bookmark)
    assert.equal(saved?.status(), 200)
    assert.equal(saved?.fromServiceWorker(), true)
    assert.equal(fresh.url(), bookmark)
    await fresh.locator('.node.focused[data-node=fuuko_0090]').waitFor()
    await fresh.locator('.game-menu.referenced').waitFor()
    assert.equal(await fresh.evaluate(async path => (await fetch(path)).status, retiredAsset), 200,
      'the retired asset loads from the preserved pack')

    await openCompanionTab(fresh, 'progress')
    await fresh.getByRole('button', { name: 'Refresh download' }).click()
    await fresh.locator('.offline-guide[data-saved=true][data-offline-state=error]').waitFor()
    assert.ok(await fresh.evaluate(name => caches.has(name), english), 'failed refresh keeps the inherited download')
    await context.setOffline(false)
    await fresh.getByRole('button', { name: 'Refresh download' }).click()
    await fresh.locator('.offline-guide[data-saved=true][data-offline-state=available]').waitFor()
    const refreshed = packagePrefix + newVersion + ':guide:en:0'
    const afterRefresh = await fresh.evaluate(() => caches.keys())
    assert.ok(afterRefresh.includes(refreshed))
    assert.ok(!afterRefresh.includes(english))
    assert.ok(afterRefresh.includes(japanese))

    await context.setOffline(true)
    const japaneseChapter = origin + '/ja/guide/fuuko'
    assert.equal((await fresh.goto(japaneseChapter))?.status(), 200)
    await openCompanionTab(fresh, 'progress')
    await fresh.getByRole('button', { name: 'オフラインキャッシュを削除' }).click()
    await fresh.locator('.offline-guide[data-saved=false][data-offline-state=available]').waitFor()
    const afterClear = await fresh.evaluate(() => caches.keys())
    assert.ok(afterClear.includes(refreshed))
    assert.ok(!afterClear.includes(japanese))
    assert.equal((await fresh.reload())?.status(), 503, 'clearing an inherited pack removes its offline chapter')
    assert.equal((await fresh.goto(bookmark))?.status(), 200)
    await fresh.locator('.node.focused[data-node=fuuko_0090]').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
    server.close()
  }
}

export async function checkPwaBrowser(browser: Browser, url: string) {
  for (const entry of [
    { lang: 'en', documentLang: 'en', save: 'Save current language guide offline', search: 'Search the guide', query: '伊吹風子 massage her nose', offline: 'You’re offline' },
    { lang: 'zh', documentLang: 'zh-CN', save: '保存当前语言的离线攻略', search: '搜索攻略', query: '风子', offline: '当前处于离线状态' },
    { lang: 'ja', documentLang: 'ja', save: 'この言語の攻略をオフライン用に保存', search: '攻略を検索', query: '風子', offline: 'オフラインです' },
  ]) {
    await checkOfflineLocale(browser, url, entry)
  }
  await checkUpgrade(browser, url)
  console.log('PWA browser checks passed: installability, all 24 offline chapters per locale, bookmark reloads, CJK font fallback, search, planner, and saved packs across upgrade, refresh, and clear.')
}
