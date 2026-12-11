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
  return response.text()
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
      overview: '长篇视觉小说', headline: '4月20日', timeline: '发行时间线',
      buy: '购买 CLANNAD', credits: '原版制作人员',
    },
    {
      prefix: 'en', lang: 'en', cookie: 'ja', accepted: 'zh-CN',
      overview: 'long-form visual novel', headline: 'April 20', timeline: 'Release timeline',
      buy: 'Where to buy CLANNAD', credits: 'Original Staff &amp; Credits',
    },
    {
      prefix: 'ja', lang: 'ja', cookie: 'zh-CN', accepted: 'en',
      overview: '長編ビジュアルノベル', headline: '4月20日', timeline: '発売年表',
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
      assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/i, path + section + ' zero Google Fonts links')
      assert.match(html, /href="[^"]*plex-sans[^"]*\.css"/, path + section + ' self-hosted IBM Plex Sans CSS')
      if (prefix === 'zh') {
        assert.match(html, /href="[^"]*plex-sc[^"]*\.css"/, path + section + ' self-hosted IBM Plex Sans SC CSS')
        assert.doesNotMatch(html, /href="[^"]*plex-jp[^"]*\.css"/, path + section + ' must not load JP font CSS')
      } else if (prefix === 'ja') {
        assert.match(html, /href="[^"]*plex-jp[^"]*\.css"/, path + section + ' self-hosted IBM Plex Sans JP CSS')
        assert.doesNotMatch(html, /href="[^"]*plex-sc[^"]*\.css"/, path + section + ' must not load SC font CSS')
      } else {
        assert.doesNotMatch(html, /href="[^"]*plex-(sc|jp)[^"]*\.css"/, path + section + ' English must not load CJK font CSS')
      }
      if (section === '/') {
        assert.match(html, /Lean 4/, path + '/ Lean 4 mention')
        assert.match(html, /6751983/, path + '/ Steam build mention')
        assert.match(html, /<details class="spoiler-callout /, path + '/ spoiler callout')
        assert.ok(html.includes('href="' + path + '/timeline"'), path + '/ timeline entry link')
        assert.ok(html.includes('href="' + path + '/buy"'), path + '/ buy entry link')
      }
      if (section === '/timeline') {
        for (const date of ['2004-04-28', '2007-10-04', '2015-11-23', '2018-06-14', '2019-07-04', '2019-10-18']) {
          assert.match(html, new RegExp('<time datetime="' + date + '"[\\s>]', 'i'), path + '/timeline date ' + date)
        }
        assert.match(html, /href="https:\/\/www\.prot\.co\.jp\/switch\/clannad\/"/)
      }
      if (section === '/buy') {
        assert.match(html, /href="https:\/\/store\.steampowered\.com\/app\/324160\/CLANNAD\/"/)
        assert.match(html, /href="https:\/\/www\.prot\.co\.jp\/ps4\/clannad\/"/)
        if (prefix === 'en') {
          assert.match(html, /href="https:\/\/www\.nintendo\.com\/us\/store\/products\/clannad-switch\/"/)
        } else {
          assert.match(html, /href="https:\/\/store-jp\.nintendo\.com\/item\/software\/D70010000016445"/)
        }
        assert.match(html, /global\.sav/)
      }
      if (section === '/about') {
        assert.match(html, /class="credit-logos /)
        assert.match(html, /<table/)
        assert.match(html, /href="https:\/\/github\.com\/KagamiChan\/clannad\.moe"/)
        assert.match(html, /Lean 4/)
        assert.match(html, /6751983/)
      }
    }

    const chapter = await get(path + '/guide/public/apr-20' + nodeQuery, headers)
    assert.ok(chapter.includes(htmlLang), lang + ' guide document language')
    assert.ok(chapter.includes(headline + '</h1>'), lang + ' chapter heading')
    assert.match(chapter, /class="chart-shell /, lang + ' chart SSR')
    assert.match(chapter, /class="drawer /, lang + ' node drawer SSR')
    assert.ok(chapter.includes('href="' + path + '/"'), lang + ' link back to the site')
    assert.doesNotMatch(chapter, /fonts\.googleapis\.com|fonts\.gstatic\.com/i, lang + ' guide zero Google Fonts links')
    assert.match(chapter, /href="[^"]*plex-sans[^"]*\.css"/, lang + ' guide self-hosted IBM Plex Sans CSS')
    if (prefix === 'zh') {
      assert.match(chapter, /href="[^"]*plex-sc[^"]*\.css"/, lang + ' guide self-hosted IBM Plex Sans SC CSS')
    } else if (prefix === 'ja') {
      assert.match(chapter, /href="[^"]*plex-jp[^"]*\.css"/, lang + ' guide self-hosted IBM Plex Sans JP CSS')
    }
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

  // Verify self-hosted IBM Plex stylesheets and unicode-range split woff2 assets serve cleanly with font-display: swap.
  for (const fontPattern of [/href="([^"]*plex-sans[^"]*\.css)"/, /href="([^"]*plex-sc[^"]*\.css)"/]) {
    const cssPath = prologue.match(fontPattern)?.[1]
    assert.ok(cssPath, 'Missing self-hosted font stylesheet matching ' + fontPattern)
    const cssResponse = await fetch(new URL(cssPath, baseUrl))
    assert.ok(cssResponse.ok, 'Font stylesheet returned HTTP ' + cssResponse.status + ': ' + cssPath)
    assert.match(cssResponse.headers.get('content-type') ?? '', /text\/css/)
    const cssText = await cssResponse.text()
    assert.match(cssText, /font-display:\s*swap/i, cssPath + ' must declare font-display: swap')
    assert.match(cssText, /unicode-range:/i, cssPath + ' must serve unicode-range split subsets')
    const woffPath = cssText.match(/url\(([^)]+\.woff2)\)/)?.[1]?.replace(/^['"]|['"]$/g, '')
    assert.ok(woffPath, cssPath + ' did not reference a woff2 asset')
    const woffUrl = new URL(woffPath, new URL(cssPath, baseUrl))
    const woffResponse = await fetch(woffUrl)
    assert.ok(woffResponse.ok, 'Font woff2 returned HTTP ' + woffResponse.status + ': ' + woffUrl)
  }

  console.log('Raw Worker HTTP passed: canonical SSR in three locales, preference redirects, self-hosted IBM Plex fonts, guide node links, MDX pages, 404s, and client assets.')
} finally {
  worker?.stop()
}
