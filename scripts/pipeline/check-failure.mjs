import assert from 'node:assert/strict'
import { extract } from './extract.mjs'
import { buildNetwork } from './wireNetwork.mjs'
import { correctedWires, restoreMissingExit } from './corrections.mjs'
import { assertPageGraphs } from './validate.mjs'
import { validateJumpTargets } from './jumps.mjs'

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

// A line.addClick target outside 0..68 must be reported before assemble()
// dereferences pages[99], with manuscript page/line/object/target details.
assert.throws(
  () =>
    validateJumpTargets([
      {
        page: 3,
        metadataNodes: [],
        nodes: [],
        headerAnchors: [],
        continuations: [],
        wires: [
          {
            jumps: [
              {
                kind: 'gotopage',
                toPage: 99,
                line: 156,
                clickLine: 156,
                title: '点击转到第4页',
              },
            ],
          },
        ],
      },
    ]),
  (error) =>
    /target page out of range/.test(error.message) &&
    /"page": 3/.test(error.message) &&
    /"object": "line\[0\]"/.test(error.message) &&
    /"line": 156/.test(error.message) &&
    /"toPage": 99/.test(error.message),
  'Out-of-range line jumps must fail with source details',
)

// An anchor that exists on another page is also a dangling jump.
const pages = Array.from({ length: 69 }, (_, index) => ({
  page: index,
  metadataNodes: [],
  nodes: [],
  headerAnchors: [],
  continuations: [],
  wires: [],
}))
pages[3] = {
  page: 3,
  metadataNodes: [{ id: 'p3_box_0_0', anchors: ['p3_anchor'], jumps: [] }],
  nodes: [],
  headerAnchors: [],
  continuations: [],
  wires: [{ jumps: [{ kind: 'gotopage', toPage: 4, toAnchor: 'p3_anchor', line: 157 }] }],
}
assert.throws(
  () => validateJumpTargets(pages),
  /anchor lives on page 3/,
  'Cross-page anchors must be rejected',
)

// Reproduce the reviewed P03 bad port with the real extracted manuscript:
// the error must carry page 3, line 156, the line object and page 99.
const realPages = Array.from({ length: 69 }, (_, index) => ({
  page: index,
  metadataNodes: [],
  nodes: [],
  headerAnchors: [],
  continuations: [],
  wires: [],
}))
const real3 = buildNetwork(extract(3))
real3.wires.find((wire) => wire.jumps.length).jumps[0].toPage = 99
realPages[3] = real3
assert.throws(
  () => validateJumpTargets(realPages),
  (error) =>
    /"page": 3/.test(error.message) &&
    /"line": 156/.test(error.message) &&
    /"toPage": 99/.test(error.message),
  'Real P03 bad port must report source line 156',
)

console.log('Validation gates reject broken input as expected.')