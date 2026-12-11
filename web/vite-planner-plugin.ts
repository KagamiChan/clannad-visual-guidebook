import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { generatePlanner } from '../scripts/generate-planner.ts'

const id = 'virtual:guide-planner-data.js'
const resolvedId = '\0' + id
const dataRoot = fileURLToPath(new URL('../data/', import.meta.url))

export function guidePlannerData(): Plugin {
  return {
    name: 'guide-planner-data',
    resolveId(source) {
      if (source === id) return resolvedId
    },
    load(source) {
      if (source === resolvedId) {
        return 'export default JSON.parse(' + JSON.stringify(JSON.stringify(generatePlanner())) + ')'
      }
    },
    configureServer(server) {
      server.watcher.add(dataRoot)
      server.watcher.on('all', (event, file) => {
        if (!['add', 'change', 'unlink'].includes(event) || !file.startsWith(dataRoot)) return
        const relative = file.slice(dataRoot.length).split('\\').join('/')
        if (!/^(?:manifest\.json|menus\.json|sections\/.+\.json|locales\/en\/node-index\.json)$/.test(relative)) return
        for (const environment of Object.values(server.environments)) {
          const module = environment.moduleGraph.getModuleById(resolvedId)
          if (module) environment.moduleGraph.invalidateModule(module)
        }
        server.ws.send({ type: 'full-reload', path: '*' })
      })
    },
  }
}
