#!/usr/bin/env node
// Raw HTTP checks against the real local Workers runtime.
//
//   pnpm build
//   node scripts/check-http.ts [base-url]
//
// Without a base URL this starts `vite preview`, which runs the built app in
// workerd through @cloudflare/vite-plugin, then verifies that SSR responses
// contain the requested localized guide content rather than an empty shell.
import { startLocalWorker } from './local-worker.ts'
import type { LocalWorker } from './local-worker.ts'

const externalUrl = process.argv[2]
let worker: LocalWorker | undefined

async function get(baseUrl: string, pathname: string, cookie?: string) {
  const response = await fetch(baseUrl + pathname, {
    redirect: 'follow',
    headers: cookie ? { Cookie: cookie } : undefined,
  })
  return { response, text: await response.text() }
}

function expect(condition: unknown, message: string): void {
  if (!condition) throw new Error(message)
}

let baseUrl: string = externalUrl || ''
try {
  if (!baseUrl) {
    worker = await startLocalWorker()
    baseUrl = worker.baseUrl
  }
  console.log('Raw HTTP checks against ' + baseUrl)

  const root = await get(baseUrl, '/')
  expect(root.response.ok, '/ returned HTTP ' + root.response.status)
  expect(root.response.headers.get('content-type')?.includes('text/html'), '/ is not HTML')
  expect(
    root.response.url.endsWith('/guide/public/apr-14'),
    '/ did not redirect to the semantic prologue: ' + root.response.url,
  )
  expect(root.text.includes('class="app '), 'prologue HTML has no app tree')
  expect(root.text.includes('data-node="p1_'), 'prologue HTML has no guide cards')
  expect(root.text.includes('href="/about"'), 'prologue HTML has no about link')
  expect(root.text.includes('href="/guide/public/apr-20"'), 'prologue HTML has no canonical chapter link')
  expect(!root.text.includes('<div id="root">'), 'prologue HTML is still the old empty SPA shell')

  const legacyChapter = await get(baseUrl, '/guide/public/12')
  expect(
    legacyChapter.response.url.endsWith('/guide/public/apr-20'),
    'numeric chapter URL did not redirect to its canonical path: ' + legacyChapter.response.url,
  )

  const chapter = await get(baseUrl, '/guide/public/apr-20')
  expect(chapter.response.ok, 'chapter returned HTTP ' + chapter.response.status)
  expect(chapter.text.includes('<html lang="zh-CN">'), 'chapter is not marked zh-CN')
  expect(chapter.text.includes('4月20日'), 'chapter title missing from SSR HTML')
  expect(chapter.text.includes('p12_box_'), 'chapter cards missing from SSR HTML')
  expect(chapter.text.includes('class="chart-shell '), 'chart missing from SSR HTML')

  const node = await get(baseUrl, '/guide/public/apr-20?node=p12_box_22_0')
  expect(node.text.includes('心跳☆高中'), 'requested node heading missing from SSR drawer')
  expect(node.text.includes('class="drawer '), 'requested node drawer missing from SSR HTML')

  const stage = await get(baseUrl, '/guide/events/basketball/2')
  expect(stage.response.ok, 'stage returned HTTP ' + stage.response.status)
  expect(stage.text.includes('class="stage-tabs '), 'stage tabs missing from SSR HTML')
  expect(stage.text.includes('data-node="p58_box_10_0"'), 'stage cards missing from SSR HTML')
  expect(!stage.text.includes('data-node="p56_box_0_1"'), 'inactive stage leaked earlier cards')

  const allStages = await get(baseUrl, '/guide/events/basketball/all')
  expect(allStages.response.ok, '/all returned HTTP ' + allStages.response.status)
  expect(allStages.text.includes('class="stage-gallery '), '/all gallery missing from SSR HTML')
  expect(
    (allStages.text.match(/class="stage-block/g) ?? []).length === 2,
    '/all did not render both stage blocks',
  )

  const about = await get(baseUrl, '/about')
  expect(about.response.ok, 'about returned HTTP ' + about.response.status)
  expect(about.text.includes('class="about '), 'about body missing from SSR HTML')
  expect(about.text.includes('制作人员'), 'about credits missing from SSR HTML')

  const english = await get(baseUrl, '/guide/public/apr-20', 'clannad:lang=en')
  expect(english.text.includes('<html lang="en">'), 'English cookie did not localize the document')
  expect(english.text.includes('April 20'), 'English chapter title missing from SSR HTML')
  expect(!english.text.includes('4月20日</h1>'), 'English SSR leaked the Chinese chapter title')

  const japanese = await get(baseUrl, '/guide/public/apr-20', 'clannad:lang=ja')
  expect(japanese.text.includes('<html lang="ja">'), 'Japanese cookie did not localize the document')
  expect(japanese.text.includes('4月20日'), 'Japanese chapter title missing from SSR HTML')

  const missing = await fetch(baseUrl + '/guide/public/999', { redirect: 'follow' })
  expect(missing.status === 404, 'unknown section should return 404, got ' + missing.status)

  const scriptPath = root.text.match(/src="([^"]+\.js)"/)?.[1]
  expect(scriptPath, 'SSR HTML did not reference a client module')
  if (!scriptPath) throw new Error('SSR HTML did not reference a client module')
  const asset = await fetch(new URL(scriptPath, baseUrl))
  expect(asset.ok, 'client module ' + scriptPath + ' returned HTTP ' + asset.status)
  expect(
    asset.headers.get('content-type')?.includes('javascript'),
    'client module was not served as JavaScript',
  )

  console.log(
    'Raw Worker HTTP passed: root and numeric redirects, SSR prologue/chapter/node/about content, event stages and /all, cookie-localized English and Japanese HTML, 404, and client asset serving.',
  )
} finally {
  worker?.stop()
}
