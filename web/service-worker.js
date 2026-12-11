/* global config */
const prefix = 'clannad-offline:'
const current = prefix + config.version + ':'
const metadata = current + 'metadata'
const staticCache = current + 'assets'
const discovery = new Set(['/sitemap.xml', '/llms.txt', '/robots.txt'])
const immutable = new Set(config.immutable)
const languages = Object.keys(config.guides)
const operations = new Map()

const absolute = path => new URL(path, self.location.origin).href
const settingsKey = lang => absolute('/_offline/' + lang)
const visitCache = lang => current + 'visited:' + lang
const packName = (lang, slot) => current + 'guide:' + lang + ':' + slot
const match = (name, url) => caches.match(url, { cacheName: name, ignoreVary: true })

async function readPack(lang) {
  const response = await match(metadata, settingsKey(lang))
  return response ? response.json() : null
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(staticCache).then(cache => cache.addAll(
    ['/offline.html', '/favicon.svg'].map(path => new Request(absolute(path), { cache: 'reload' })),
  )))
})

self.addEventListener('activate', event => {
  // Keep the browser's default waiting phase. Existing tabs may still need
  // their previous build's lazy chunks until the last controlled tab closes.
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && !name.startsWith(current)) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

async function packMatch(lang, url) {
  const pack = await readPack(lang)
  return pack ? match(packName(lang, pack.slot), url) : undefined
}

const complete = task => task

async function assetResponse(request, finish = complete) {
  const cached = await match(staticCache, request.url)
  if (cached) return cached
  for (const lang of languages) {
    const saved = await packMatch(lang, request.url)
    if (saved) return saved
  }
  let response
  try {
    response = await fetch(request)
  } catch {
    return new Response(null, { status: 503 })
  }
  if (cacheable(response, request.url) && !isHtml(response)) {
    await finish(store(staticCache, request.url, response.clone()))
  }
  return response
}

const isHtml = response => /^text\/html\b/i.test(response.headers.get('content-type') ?? '')
const cacheable = (response, url) => response.status === 200 && response.url === url

async function isCurrentHtml(response) {
  if (!isHtml(response)) return false
  const html = await response.text()
  const assets = [...html.matchAll(/\b(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1])
  return config.entries.some(entry => assets.includes(entry)) && assets.every(path => immutable.has(path))
}

async function store(name, url, response) {
  try {
    await (await caches.open(name)).put(url, response)
  } catch {
    // A storage failure must never block a live request.
  }
}

async function fallback() {
  const saved = await match(staticCache, absolute('/offline.html'))
  return saved
    ? new Response(saved.body, { status: 503, headers: saved.headers })
    : new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

async function startOffline() {
  let latest
  for (const lang of languages) {
    const pack = await readPack(lang)
    if (pack && (!latest || pack.savedAt > latest.savedAt)) latest = { ...pack, lang }
  }
  return latest ? Response.redirect(absolute(config.guides[latest.lang].pages[0])) : fallback()
}

async function networkFirst(request, lang, kind, finish = complete) {
  const name = lang ? visitCache(lang) : current + 'discovery'
  let response
  try {
    response = await fetch(request, { cache: 'no-store' })
  } catch {
    // Offline, or the connection failed before receiving a response.
  }
  if (response && response.status < 500) {
    if (cacheable(response, request.url) && (kind !== 'document' || lang)) {
      const copy = response.clone()
      await finish((async () => {
        const valid = kind === 'document' ? await isCurrentHtml(copy.clone()) : !isHtml(copy)
        if (valid) await store(name, request.url, copy)
        else void copy.body?.cancel()
      })().catch(() => {}))
    }
    return response
  }
  const cached = await match(name, request.url) ?? (lang && await packMatch(lang, request.url))
  if (cached) return cached
  if (response) return response
  if (kind === 'document' && request.mode === 'navigate') {
    return new URL(request.url).pathname === '/' ? startOffline() : fallback()
  }
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return
  const background = task => event.waitUntil(task)
  if (immutable.has(url.pathname) && !url.search) {
    event.respondWith(assetResponse(request, background))
    return
  }
  if (url.pathname === '/offline.html' || url.pathname === '/favicon.svg') {
    event.respondWith(match(staticCache, request.url).then(saved => saved ?? fetch(request)))
    return
  }
  const [, lang, area] = url.pathname.split('/')
  const locale = Object.hasOwn(config.guides, lang) ? lang : undefined
  if (discovery.has(url.pathname) || (locale && area === 'guide-markdown')) {
    event.respondWith(networkFirst(request, locale, 'text', background))
  } else if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, locale, 'document', background))
  } else if (!url.search && languages.some(key => config.guides[key].assets.includes(url.pathname))) {
    event.respondWith(fetch(request).catch(async () => {
      for (const key of languages) {
        const saved = await packMatch(key, request.url)
        if (saved) return saved
      }
      return Response.error()
    }))
  }
})

async function saveGuide(lang, progress) {
  const guide = config.guides[lang]
  const previous = await readPack(lang)
  const slot = previous?.slot === 0 ? 1 : 0
  const name = packName(lang, slot)
  const previousName = previous && packName(lang, previous.slot)
  const tasks = [
    ...guide.pages.map(path => ({ path, kind: 'document' })),
    ...guide.markdown.map(path => ({ path, kind: 'markdown' })),
    ...guide.assets.map(path => ({ path, kind: 'asset' })),
  ]
  await caches.delete(name)
  const cache = await caches.open(name)
  let completed = 0
  let saved
  try {
    progress(0, tasks.length)
    for (let offset = 0; offset < tasks.length; offset += 12) {
      const batch = await Promise.allSettled(tasks.slice(offset, offset + 12).map(async ({ path, kind }) => {
        const url = absolute(path)
        const existing = immutable.has(path) && (await match(staticCache, url) ??
          (previousName && await match(previousName, url)))
        const response = existing || await fetch(url, { cache: immutable.has(path) ? 'default' : 'reload' })
        if (!cacheable(response, url) ||
          (kind === 'document' && !await isCurrentHtml(response.clone())) ||
          (kind === 'markdown' && !/^text\/markdown\b/i.test(response.headers.get('content-type') ?? '')) ||
          (kind === 'asset' && path !== '/offline.html' && isHtml(response))) {
          throw new Error('Could not save ' + path)
        }
        await cache.put(url, response)
        completed++
      }))
      progress(completed, tasks.length)
      if (batch.some(result => result.status === 'rejected')) throw new Error('Offline download incomplete')
    }
    saved = { slot, savedAt: Date.now() }
    await (await caches.open(metadata)).put(settingsKey(lang), Response.json(saved))
  } catch (error) {
    await caches.delete(name)
    throw error
  }
  if (previousName) await caches.delete(previousName).catch(() => {})
  return saved
}

async function clearGuide(lang) {
  await (await caches.open(metadata)).delete(settingsKey(lang))
  await Promise.all([
    caches.delete(packName(lang, 0)),
    caches.delete(packName(lang, 1)),
    caches.delete(visitCache(lang)),
  ])
  return null
}

self.addEventListener('message', event => {
  const { type, lang, path, resources } = event.data ?? {}
  if (!Object.hasOwn(config.guides, lang)) return

  if (type === 'visit') {
    // TanStack's client navigation does not request an SSR document.
    if (!config.guides[lang].pages.includes(path)) return
    const url = absolute(path)
    event.waitUntil((async () => {
      if (await packMatch(lang, url) || await match(visitCache(lang), url)) return
      const assets = new Set((Array.isArray(resources) ? resources : []).filter(resource =>
        typeof resource === 'string' && resource.startsWith(self.location.origin + '/') &&
        immutable.has(resource.slice(self.location.origin.length)),
      ))
      await Promise.allSettled([...assets].map(async asset => {
        const response = await assetResponse(new Request(asset))
        void response.body?.cancel()
      }))
      await networkFirst(new Request(url), lang, 'document')
    })())
    return
  }

  const port = event.ports[0]
  if (!port || !['status', 'save', 'clear'].includes(type)) return
  let operation = operations.get(lang)
  if (type !== 'status' && operation?.type !== type) {
    const ports = new Set([port])
    const preceding = operation?.run.catch(() => {}) ?? Promise.resolve()
    const run = preceding.then(() => type === 'save'
      ? saveGuide(lang, (completed, total) => {
        for (const listener of ports) listener.postMessage({ type: 'progress', completed, total })
      })
      : clearGuide(lang))
    operation = { type, ports, run }
    operations.set(lang, operation)
  }
  operation?.ports.add(port)
  event.waitUntil((async () => {
    try {
      const status = await (operation?.run ?? readPack(lang))
      port.postMessage({ type: 'status', savedAt: status?.savedAt ?? null })
    } catch {
      const status = await readPack(lang).catch(() => null)
      port.postMessage({ type: 'error', savedAt: status?.savedAt ?? null })
    } finally {
      port.close()
      if (operations.get(lang) === operation) operations.delete(lang)
    }
  })())
})
