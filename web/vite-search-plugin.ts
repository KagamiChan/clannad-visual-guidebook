import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { generateSearchIndexes, serializeSearchIndex } from '../scripts/generate-search.ts'
import { searchLocales, type SearchLocale } from './src/search-types.ts'

const dataRoot = fileURLToPath(new URL('../data/', import.meta.url))
const moduleId = (lang: SearchLocale) => 'virtual:guide-search-' + lang + '.js'

export function guideSearchIndexes(): Plugin {
  let payloads: Map<string, string> | undefined

  function generate() {
    const indexes = generateSearchIndexes()
    return new Map(searchLocales.map(lang => [moduleId(lang), serializeSearchIndex(indexes[lang])]))
  }

  return {
    name: 'guide-search-indexes',
    buildStart() {
      payloads ??= generate()
    },
    resolveId(id) {
      if (searchLocales.some(lang => id === moduleId(lang))) return '\0' + id
    },
    load(id) {
      if (!id.startsWith('\0virtual:guide-search-')) return
      const payload = (payloads ??= generate()).get(id.slice(1))
      if (!payload) throw new Error('Missing generated guide search module ' + id.slice(1))
      return 'export default JSON.parse(' + JSON.stringify(payload) + ')'
    },
    configureServer(server) {
      server.watcher.add(dataRoot)
      server.watcher.on('all', (event, file) => {
        if (!['add', 'change', 'unlink'].includes(event) || !file.startsWith(dataRoot)) return
        const relative = file.slice(dataRoot.length).split('\\').join('/')
        if (!/^(?:manifest\.json|menus\.json|search-aliases\.json|sections\/.+\.json|locales\/[^/]+\/(?:sections\/.+|menus|core)\.json)$/.test(relative)) return
        payloads = undefined
        for (const environment of Object.values(server.environments)) {
          for (const lang of searchLocales) {
            const module = environment.moduleGraph.getModuleById('\0' + moduleId(lang))
            if (module) environment.moduleGraph.invalidateModule(module)
          }
        }
        server.ws.send({ type: 'full-reload', path: '*' })
      })
    },
  }
}
