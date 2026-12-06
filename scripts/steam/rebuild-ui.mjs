import path from 'node:path'
import { repoRoot, readJson } from './lib.mjs'
import { writeUiArtifacts } from './ui-artifacts.mjs'

// Public, reproducible rebuild: uses only committed persistent sources.
// No private Steam extraction or shard files are required.
const root = repoRoot()
const bindings = readJson(path.join(root, 'generated', 'steam', 'bindings.json'))
const editorial = readJson(path.join(root, 'generated', 'steam', 'editorial.json'))
const result = writeUiArtifacts({ root, bindings, editorial })
console.log(
  `Rebuilt compact frontend data: ${result.pages} pages, ${result.menus} menus, ${result.nodes} nodes.`,
)
