import assert from 'node:assert/strict'

// P33 (体育仓库事件) records each branch's outcome as a terminal label with
// no drawn exit. These seven leaves were checked against the manuscript; the
// list is asserted so a source change cannot silently reuse it.
export const terminalOutcomes = new Set([
  'p33_box_2_1',
  'p33_box_8_0',
  'p33_box_8_1',
  'p33_box_18_0',
  'p33_box_24_0',
  'p33_box_26_0',
  'p33_box_26_1',
])

export function checkTerminalOutcomes(pages) {
  for (const id of terminalOutcomes) {
    const node = pages[33].nodes.find((n) => n.id === id)
    assert.ok(node && /仓库剧情/.test(node.text), 'Terminal outcome changed: ' + id)
  }
}

// A branch must either continue (drawn edge, block boundary, page port or
// jump), end (quit/date exit/ENDING) or be a verified P33 event outcome.
// Everything else is a reconstruction bug and fails the build.
export function unexplainedStops(pages) {
  const stops = []
  for (const p of pages) {
    const exits = new Set([
      ...p.edges.map((e) => e.from),
      ...p.continuations.filter((c) => c.direction === 'out').flatMap((c) => c.connectedNodeIds),
      ...p.boundaries
        .filter((b) => b.direction === 'out')
        .flatMap((b) => b.connections.map((c) => c.nodeId)),
    ])
    for (const n of p.nodes) {
      if (
        !exits.has(n.id) &&
        !n.attachedTo &&
        !n.jumps.length &&
        !['block', 'jump', 'quit'].includes(n.kind) &&
        n.dateRole !== 'exit' &&
        !/ENDING/.test(n.text) &&
        !terminalOutcomes.has(n.id)
      ) {
        stops.push({ page: p.page, nodeId: n.id, text: n.text })
      }
    }
    const attached = new Set(p.edges.flatMap((e) => [e.from, e.to]))
    for (const n of p.nodes) assert.ok(attached.has(n.id) || n.attachedTo, 'Isolated ' + n.id)
    for (const e of p.edges) {
      const parent = p.nodes.find((n) => n.id === e.from)
      const child = p.nodes.find((n) => n.id === e.to)
      assert.ok(parent && child, 'Edge endpoint missing: ' + e.id)
      assert.ok(parent.legacyRect.y < child.legacyRect.y, e.id)
    }
  }
  return stops
}

export function assertPageGraphs(pages) {
  const stops = unexplainedStops(pages)
  assert.deepEqual(stops, [], 'Unexplained branch exits: ' + JSON.stringify(stops))
}

// Permanent regressions from the proofreading acceptance:
// no comment object may render as an empty drawer, and no raw HTML entity may
// leak into the generated P00/comment text.
export function assertNoEmptyComments(pages) {
  const blank = []
  for (const page of pages) {
    for (const node of [...page.metadataNodes, ...page.nodes]) {
      const comment = node.comment
      if (!comment) continue
      const empty =
        !comment.title &&
        !comment.summary &&
        !comment.caution &&
        !comment.eventNote &&
        comment.optionGroups.length === 0 &&
        comment.selectTokens.every((token) => !token.text) &&
        comment.events.every((flag) => !flag)
      if (empty) blank.push({ page: page.page, id: node.id })
    }
  }
  assert.deepEqual(blank, [], 'Empty comment objects: ' + JSON.stringify(blank))
}

export function assertNoEntityLeaks(pages) {
  const leaks = []
  for (const page of pages) {
    for (const node of [...page.metadataNodes, ...page.nodes]) {
      const text = JSON.stringify([node.text, node.tooltip, node.comment, node.credits])
      const match = text.match(/&(?:copy|aelig|amp|lt|gt|quot|#\d+);/)
      if (match) leaks.push({ page: page.page, id: node.id, entity: match[0] })
    }
  }
  assert.deepEqual(leaks, [], 'Raw HTML entities leaked: ' + JSON.stringify(leaks))
}
