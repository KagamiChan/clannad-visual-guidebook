#!/usr/bin/env node
// Raw HTTP checks against the real local Workers runtime.
//
//   pnpm build
//   node scripts/check-http.ts [base-url]
//
// Without a base URL this starts the built app in workerd through Vite preview.
import assert from 'node:assert/strict'
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'

let baseUrl = process.argv[2] || ''
let worker: LocalWorker | undefined

async function get(pathname: string, headers?: HeadersInit) {
  const response = await fetch(baseUrl + pathname, { redirect: 'manual', headers })
  assert.equal(response.status, 200, pathname)
  assert.match(response.headers.get('content-type') ?? '', /text\/html/, pathname)
  const html = await response.text()
  assert.doesNotMatch(
    html,
    /<link\b[^>]*\bfonts\.(?:googleapis|gstatic)\.com\b/i,
    pathname + ' SSR must not link to Google Fonts',
  )
  return html
}

async function expectRedirect(pathname: string, target: string, headers?: HeadersInit) {
  const response = await fetch(baseUrl + pathname, { redirect: 'manual', headers })
  assert.equal(response.status, 307, pathname)
  assert.equal(response.headers.get('location'), target, pathname)
  assert.match(response.headers.get('vary') ?? '', /Cookie, Accept-Language/i, pathname)
}

try {
  if (!baseUrl) {
    worker = await startLocalWorker()
    baseUrl = worker.baseUrl
  }
  console.log('Raw HTTP checks against ' + baseUrl)

  await expectRedirect('/', '/zh/')
  await expectRedirect('/', '/en/', {
    Cookie: 'clannad:lang=en',
    'Accept-Language': 'ja',
  })
  await expectRedirect('/', '/ja/', {
    Cookie: 'clannad:lang=unknown',
    'Accept-Language': 'fr, EN-US;q=0.4, ja-JP;q=0.9, zh-CN;q=0',
  })
  await expectRedirect('/', '/zh/', { 'Accept-Language': 'en;q=0, fr' })
  await expectRedirect('/about', '/ja/about', { 'Accept-Language': 'ja' })
  await expectRedirect('/guide/public', '/zh/guide/public/apr-14')
  const nodeQuery = '?node=apr20_0360'
  await expectRedirect('/guide/public/apr-20' + nodeQuery, '/en/guide/public/apr-20' + nodeQuery, {
    Cookie: 'clannad:lang=en',
    'Accept-Language': 'zh-CN',
  })
  await expectRedirect('/guide/nagisa?node=nagisa_0450', '/ja/guide/nagisa?node=nagisa_0450', {
    'Accept-Language': 'ja',
  })

  for (const { prefix, lang, cookie, accepted, overview, headline, timeline, buy, credits } of [
    {
      prefix: 'zh', lang: 'zh-CN', cookie: 'en', accepted: 'ja',
      overview: '视觉小说', headline: '4月20日', timeline: '发行时间线',
      buy: '购买 CLANNAD', credits: '原版制作人员',
    },
    {
      prefix: 'en', lang: 'en', cookie: 'ja', accepted: 'zh-CN',
      overview: 'visual novel by Key', headline: 'April 20', timeline: 'Release timeline',
      buy: 'Where to buy CLANNAD', credits: 'Original Staff &amp; Credits',
    },
    {
      prefix: 'ja', lang: 'ja', cookie: 'zh-CN', accepted: 'en',
      overview: 'ビジュアルノベル', headline: '4月20日', timeline: '発売年表',
      buy: 'CLANNAD の購入', credits: '原版制作スタッフ',
    },
  ]) {
    const path = '/' + prefix
    const headers = { Cookie: 'clannad:lang=' + cookie, 'Accept-Language': accepted }
    const htmlLang = '<html lang="' + lang + '">'
    for (const [section, copy] of [['/', overview], ['/timeline', timeline], ['/buy', buy], ['/about', credits]]) {
      const html = await get(path + section, headers)
      assert.ok(html.includes(htmlLang), path + section + ' document language')
      assert.ok(html.includes(copy), path + section + ' localized content')
      assert.match(html, /class="site-shell /, path + section + ' site shell')
      assert.doesNotMatch(html, /class="chart-shell /, path + section + ' guide workspace')
      assert.ok(html.includes('href="' + path + '/guide/public/apr-14"'), path + section + ' guide link')
      if (lang === 'zh-CN') assert.match(html, /href="\/assets\/fonts-zh-[^"]+\.css"/, path + section + ' self-hosted SC fonts')
      if (lang === 'ja') assert.match(html, /href="\/assets\/fonts-ja-[^"]+\.css"/, path + section + ' self-hosted JP fonts')
      if (section === '/timeline') assert.match(html, /<time datetime="2004-04-28"[\s>]/i)
      if (section === '/buy') assert.match(html, /href="https:\/\/store\.steampowered\.com\/app\/324160\/CLANNAD\/"/)
      if (section === '/about') {
        assert.match(html, /class="credit-logos /)
        assert.match(html, /<table/)
      }
    }

    const chapter = await get(path + '/guide/public/apr-20' + nodeQuery, headers)
    assert.ok(chapter.includes(htmlLang), lang + ' guide document language')
    assert.ok(chapter.includes(headline + '</h1>'), lang + ' chapter heading')
    assert.match(chapter, /class="chart-shell /, lang + ' chart SSR')
    assert.match(chapter, /class="drawer /, lang + ' node drawer SSR')
    assert.ok(chapter.includes('href="' + path + '/"'), lang + ' link back to the site')
  }

  const common = await fetch(baseUrl + '/en/guide/public', { redirect: 'manual' })
  assert.equal(common.status, 307)
  assert.equal(common.headers.get('location'), '/en/guide/public/apr-14')

  const prologue = await get('/zh/guide/public/apr-14')
  assert.match(prologue, /data-node="apr14_/)
  assert.match(prologue, /href="\/zh\/guide\/public\/apr-20"/)
  assert.doesNotMatch(prologue, /<div id="root">/, 'Empty SPA shell')

  const node = await get('/zh/guide/public/apr-20' + nodeQuery)
  assert.match(node, /心跳☆高中/, 'Requested node heading')

  const basketball = await get('/zh/guide/nagisa')
  for (const entry of ['nagisa_0300', 'nagisa_1420']) {
    assert.ok(basketball.includes('data-node="' + entry + '"'), 'Missing inline basketball entry ' + entry)
  }

  for (const path of ['/zh/guide/public/42', '/zh/guide/public/999', '/fr/', '/fr/about']) {
    const response = await fetch(baseUrl + path, { redirect: 'manual' })
    assert.equal(response.status, 404, path)
  }

  const scriptPath = prologue.match(/src="([^"]+\.js)"/)?.[1]
  assert.ok(scriptPath, 'SSR HTML did not reference a client module')
  const asset = await fetch(new URL(scriptPath, baseUrl))
  assert.ok(asset.ok, 'Client module returned HTTP ' + asset.status)
  assert.match(asset.headers.get('content-type') ?? '', /javascript/)

  console.log('Raw Worker HTTP passed: canonical SSR in three locales, preference redirects, guide node links, MDX pages, no Google Fonts links, 404s, and client assets.')
} finally {
  worker?.stop()
}
