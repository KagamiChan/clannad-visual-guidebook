#!/usr/bin/env node
// Raw HTTP checks against the real local Workers runtime.
//
//   pnpm build
//   node scripts/check-http.mjs [base-url]
//
// Without a base URL this starts `vite preview`, which runs the built app in
// workerd through @cloudflare/vite-plugin, then verifies that SSR responses
// contain the requested localized guide content rather than an empty shell.
import { startLocalWorker } from './local-worker.mjs'

const externalUrl = process.argv[2]
let worker

async function get(baseUrl, pathname, cookie) {
  const response = await fetch(baseUrl + pathname, {
    redirect: 'follow',
    headers: cookie ? { Cookie: cookie } : undefined,
  })
  return { response, text: await response.text() }
}

function expect(condition, message) {
  if (!condition) throw new Error(message)
}

let baseUrl = externalUrl
try {
  if (!baseUrl) {
    worker = await startLocalWorker()
    baseUrl = worker.baseUrl
  }
  console.log('Raw HTTP checks against ' + baseUrl)

  const root = await get(baseUrl, '/')
  expect(root.response.ok, '/ returned HTTP ' + root.response.status)
  expect(root.response.headers.get('content-type')?.includes('text/html'), '/ is not HTML')
  expect(root.response.url.endsWith('/guide/public/1'), '/ did not redirect to the prologue: ' + root.response.url)
  expect(root.text.includes('class="app"'), 'prologue HTML has no app tree')
  expect(root.text.includes('data-node="p1_'), 'prologue HTML has no guide cards')
  expect(root.text.includes('href="/manual"'), 'prologue HTML has no manual link')
  expect(root.text.includes('href="/guide/public/12"'), 'prologue HTML has no chapter link')
  expect(!root.text.includes('<div id="root">'), 'prologue HTML is still the old empty SPA shell')

  const chapter = await get(baseUrl, '/guide/public/12')
  expect(chapter.response.ok, 'chapter returned HTTP ' + chapter.response.status)
  expect(chapter.text.includes('<html lang="zh-CN">'), 'chapter is not marked zh-CN')
  expect(chapter.text.includes('4月20日'), 'chapter title missing from SSR HTML')
  expect(chapter.text.includes('p12_box_'), 'chapter cards missing from SSR HTML')
  expect(chapter.text.includes('class="chart-shell"'), 'chart missing from SSR HTML')

  const node = await get(baseUrl, '/guide/public/12?node=p12_box_22_0')
  expect(node.text.includes('心跳☆高中'), 'requested node heading missing from SSR drawer')
  expect(node.text.includes('class="drawer"'), 'requested node drawer missing from SSR HTML')

  const manual = await get(baseUrl, '/manual')
  expect(manual.response.ok, 'manual returned HTTP ' + manual.response.status)
  expect(manual.text.includes('class="manual"'), 'manual body missing from SSR HTML')
  expect(manual.text.includes('原版目录'), 'manual contents missing from SSR HTML')
  expect(manual.text.includes('制作人员'), 'manual credits missing from SSR HTML')
  expect(manual.text.includes('href="/guide/events/24"'), 'manual contents are not SSR links')

  const english = await get(baseUrl, '/guide/public/12', 'clannad:lang=en')
  expect(english.text.includes('<html lang="en">'), 'English cookie did not localize the document')
  expect(english.text.includes('April 20'), 'English chapter title missing from SSR HTML')
  expect(!english.text.includes('4月20日</h1>'), 'English SSR leaked the Chinese chapter title')

  const japanese = await get(baseUrl, '/guide/public/12', 'clannad:lang=ja')
  expect(japanese.text.includes('<html lang="ja">'), 'Japanese cookie did not localize the document')
  expect(japanese.text.includes('4月20日'), 'Japanese chapter title missing from SSR HTML')

  const missing = await fetch(baseUrl + '/guide/public/999', { redirect: 'follow' })
  expect(missing.status === 404, 'unknown section should return 404, got ' + missing.status)

  const scriptPath = root.text.match(/src="([^"]+\.js)"/)?.[1]
  expect(scriptPath, 'SSR HTML did not reference a client module')
  const asset = await fetch(new URL(scriptPath, baseUrl))
  expect(asset.ok, 'client module ' + scriptPath + ' returned HTTP ' + asset.status)
  expect(
    asset.headers.get('content-type')?.includes('javascript'),
    'client module was not served as JavaScript',
  )

  console.log(
    'Raw Worker HTTP passed: redirect, SSR prologue/chapter/node/manual content, cookie-localized English and Japanese HTML, 404, and client asset serving.',
  )
} finally {
  worker?.stop()
}
