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

test('activation purges obsolete guide caches before taking control', async () => {
  const names = new Set([
    'clannad-offline:old:assets',
    'clannad-offline:old:visited:en',
    'clannad-offline:old:guide:zh:0',
    'clannad-offline:new:assets',
    'another-app',
  ])
  const retained = ['clannad-offline:new:assets', 'another-app']
  let claimCalled = false
  let activation: Promise<void> | undefined
  vm.runInNewContext(source, {
    config,
    self: {
      clients: { claim: () => {
        claimCalled = true
        assert.deepEqual([...names], retained)
      } },
      addEventListener(type: string, callback: (event: { waitUntil: (task: Promise<void>) => void }) => void) {
        if (type === 'activate') callback({ waitUntil: task => { activation = task } })
      },
    },
    caches: { keys: () => [...names], delete: (name: string) => names.delete(name) },
  })
  await activation
  assert.equal(claimCalled, true)
  assert.deepEqual([...names], retained)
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
