import type { Plugin } from 'vite'
import { generatePlanner } from '../scripts/generate-planner.ts'

const id = 'virtual:guide-planner-data.js'

export function guidePlannerData(): Plugin {
  return {
    name: 'guide-planner-data',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    load(source) {
      if (source === '\0' + id) {
        return 'export default JSON.parse(' + JSON.stringify(JSON.stringify(generatePlanner())) + ')'
      }
    },
  }
}
