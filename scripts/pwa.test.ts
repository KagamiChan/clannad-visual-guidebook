import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../web/service-worker.js', import.meta.url), 'utf8')
const entry = '/assets/index-current.js'
const stylesheet = '/assets/guide-current.css'
const config = {
  version: 'new',
  entries: [entry],
  immutable: [entry, stylesheet],
  guides: {},
}

test('complete packs survive activation until a refresh or clear replaces their records', async () => {
  const en = 'https://guide.test/_offline/en'
  const ja = 'https://guide.test/_offline/ja'
  const metadata = 'clannad-offline:metadata'
  const oldEnglish = 'clannad-offline:old:guide:en:1'
  const oldJapanese = 'clannad-offline:older:guide:ja:0'
  const english = { version: 'old', slot: 1, savedAt: 20 }
  const japanese = { version: 'older', slot: 0, savedAt: 10 }
  const storage = new Map<string, Map<string, unknown>>([
    [metadata, new Map([[ja, japanese]])],
    ['clannad-offline:old:metadata', new Map([[en, { slot: english.slot, savedAt: english.savedAt }]])],
    ['clannad-offline:older:metadata', new Map([[en, { slot: 0, savedAt: 9 }]])],
    ['clannad-offline:interrupted:metadata', new Map([[en, { slot: 1, savedAt: 30 }]])],
    [oldEnglish, new Map()],
    [oldJapanese, new Map()],
    ['clannad-offline:older:guide:en:0', new Map()],
    ['clannad-offline:old:assets', new Map()],
    ['clannad-offline:old:visited:en', new Map()],
    ['clannad-offline:new:guide:en:0', new Map()],
    ['clannad-offline:new:assets', new Map()],
    ['another-app', new Map()],
  ])
  const retained = [metadata, oldEnglish, oldJapanese, 'clannad-offline:new:assets', 'another-app']
  let claimCalled = false
  let activation: Promise<void> | undefined
  const guide = { pages: [], markdown: [], assets: [] }
  const context = vm.createContext({
    config: { ...config, guides: { en: guide, ja: guide } },
    URL,
    Response,
    self: {
      location: { origin: 'https://guide.test' },
      clients: { claim: () => {
        claimCalled = true
        assert.deepEqual([...storage.keys()], retained)
      } },
      addEventListener(type: string, callback: (event: { waitUntil: (task: Promise<void>) => void }) => void) {
        if (type === 'activate') callback({ waitUntil: task => { activation = task } })
      },
    },
    caches: {
      keys: () => [...storage.keys()],
      delete: async (name: string) => storage.delete(name),
      match: (url: string, { cacheName }: { cacheName: string }) => {
        const value = storage.get(cacheName)?.get(url)
        return value ? Response.json(value) : undefined
      },
      open: (name: string) => {
        const entries = storage.get(name) ?? new Map<string, unknown>()
        storage.set(name, entries)
        return {
          put: async (url: string, response: Response) => entries.set(url, await response.json()),
          delete: (url: string) => entries.delete(url),
        }
      },
    },
  })
  vm.runInContext(source, context)
  await activation
  assert.equal(claimCalled, true)
  assert.deepEqual(storage.get(metadata)?.get(en), english)
  assert.deepEqual(storage.get(metadata)?.get(ja), japanese)
  const replacement = await vm.runInContext("saveGuide('en', () => {})", context)
  const refreshed = 'clannad-offline:new:guide:en:0'
  assert.equal(storage.has(oldEnglish), false)
  assert.ok(storage.has(refreshed))
  assert.deepEqual(storage.get(metadata)?.get(en), { version: 'new', slot: 0, savedAt: replacement.savedAt })
  assert.ok(storage.has(oldJapanese))
  await vm.runInContext("clearGuide('ja')", context)
  assert.equal(storage.has(oldJapanese), false)
  assert.equal(storage.get(metadata)?.has(ja), false)
  assert.ok(storage.has(refreshed))
})

test('only HTML with the current client entry and known assets can be cached', async () => {
  const context = vm.createContext({ config, self: { addEventListener() {} } })
  vm.runInContext(source, context)
  const isCurrentHtml = vm.runInContext('isCurrentHtml', context) as (response: Response) => Promise<boolean>
  const html = (script: string, style = stylesheet, type = 'text/html') => new Response(
    `<head><link rel="stylesheet" href="${style}"></head><script type="module" src="${script}"></script>`,
    { headers: { 'Content-Type': type } },
  )
  assert.equal(await isCurrentHtml(html(entry)), true)
  assert.equal(await isCurrentHtml(html('/assets/index-deleted.js')), false)
  assert.equal(await isCurrentHtml(html(entry, '/assets/guide-deleted.css')), false)
  assert.equal(await isCurrentHtml(html(entry, stylesheet, 'text/plain')), false)
})

test('offline chapter lookup normalizes bookmarks and ignores evicted packs', async () => {
  const origin = 'https://guide.test'
  const chapter = '/en/guide/misae'
  const packName = 'clannad-offline:new:guide:en:0'
  let saved = true
  const context = vm.createContext({
    config: { ...config, guides: { en: { pages: [chapter] } } },
    URL, Response,
    self: { location: { origin }, addEventListener() {} },
    fetch: async () => { throw new Error('Offline') },
    caches: {
      has: (name: string) => saved && name === packName,
      match(url: string, { cacheName }: { cacheName: string }) {
        if (url === origin + '/_offline/en') return Response.json({ version: 'new', slot: 0, savedAt: 42 })
        if (saved && cacheName === packName && url === origin + chapter) return new Response('<head></head>chapter')
      },
    },
  })
  vm.runInContext(source, context)
  const navigate = vm.runInContext("url => networkFirst({ url, mode: 'navigate' }, 'en', 'document')", context)
  for (const suffix of ['/', '?utm_source=bookmark', '/?utm_source=link&node=misae_0140']) {
    const response = await navigate(origin + chapter + suffix)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /clannadCachedChapter.*chapter/)
  }
  assert.equal((await navigate(origin + chapter + '-other/')).status, 503)
  assert.equal((await vm.runInContext('startOffline()', context)).headers.get('location'), origin + chapter)
  saved = false
  assert.equal(await vm.runInContext("availablePack('en')", context), null)
  assert.equal((await vm.runInContext('startOffline()', context)).status, 503)
})
