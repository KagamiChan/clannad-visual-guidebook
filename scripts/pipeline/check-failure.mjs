import assert from 'node:assert/strict'
import { extract } from './extract.mjs'
import { buildNetwork } from './wireNetwork.mjs'
import { correctedWires, restoreMissingExit } from './corrections.mjs'
import { assertPageGraphs } from './validate.mjs'

// One-page acceptance of the conversion gates. Keeping this out of convert.mjs
// means normal generation never copies and mutates the guide just to prove the
// validator is live.

const page = buildNetwork(extract(2))
assertPageGraphs([page])

// A dropped incoming edge must be reported, not silently accepted.
const broken = structuredClone(page)
const victim = broken.edges.find((e) => !broken.edges.some((o) => o !== e && o.to === e.to))
assert.ok(victim, 'Self-test needs a leaf edge')
broken.edges.splice(broken.edges.indexOf(victim), 1)
assert.throws(() => assertPageGraphs([broken]), /Isolated|Unexplained/, 'Validation gate is inert')

// Corrections are pinned to exact source calls; a changed manuscript must fail
// loudly instead of reusing an override.
assert.throws(
  () => correctedWires({ page: 59, wires: [], nodes: [] }),
  /Source link changed on page 59/,
)
assert.throws(
  () =>
    restoreMissingExit({
      page: 21,
      nodes: [],
      corrections: [],
      edges: [{ from: 'p21_box_16_1', to: 'p21_box_19_0' }],
    }),
  /Source exit changed/,
)

console.log('Validation gates reject broken input as expected.')
