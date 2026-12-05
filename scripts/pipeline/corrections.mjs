const rules = [
  [46, '8_0', '16_0', '9_0', 'page46.js:128'],
  [57, '4_0', '5_0', '4_1', 'page57.js:45'],
  [57, '4_0', '5_1', '4_1', 'page57.js:47'],
  [59, '4_0', '4_1', '3_0', 'page59.js:32'],
  [61, '3_0', '3_0', '2_0', 'page61.js:25'],
  [64, '14_0', '16_0', '15_0', 'page64.js:125'],
  [64, '14_0', '16_1', '15_0', 'page64.js:127'],
  [67, '0_0', '0_0', null, 'page67.js:9'],
]

// Reviewed against the original page scripts. Each exception must match
// exactly once so a change to the source cannot silently reuse a correction.
export function correctedWires(page) {
  const corrections = []
  const wires = page.wires.slice()
  for (const [p, parent, child, fixedParent, source] of rules.filter((r) => r[0] === page.page)) {
    const prefix = 'p' + p + '_box_'
    const matches = wires.filter((w) => w.from === prefix + parent && w.to === prefix + child)
    if (matches.length !== 1) throw Error('Source link changed on page ' + p)
    const [old] = matches
    const node = page.nodes.find((n) => n.id === prefix + fixedParent)
    const replacement = node && {
      ...old,
      from: node.id,
      points: [old.points[0], node.legacyRect.lowercenter],
    }
    wires.splice(wires.indexOf(old), 1, ...(replacement ? [replacement] : []))
    corrections.push({
      from: old.from,
      to: old.to,
      correctedFrom: node?.id ?? null,
      source,
    })
  }
  page.corrections = corrections
  return wires
}

// These exits are absent from the manuscript. Add them after tracing the
// drawn wires so a reconstructed edge cannot accidentally join another bus.
const missingExits = {
  21: { endpoints: ['16_1', '19_0'], source: 'page21.js:145-173' },
  22: { endpoints: ['1_1', '5_0'], source: 'page22.js:19-50' },
}
export function restoreMissingExit(page) {
  const rule = missingExits[page.page]
  if (!rule) return
  const [from, to] = rule.endpoints.map((s) => 'p' + page.page + '_box_' + s)
  if (page.edges.some((e) => e.from === from)) throw Error('Source exit changed: ' + from)
  const start = page.nodes.find((n) => n.id === from).legacyRect.lowercenter
  const end = page.nodes.find((n) => n.id === to).legacyRect.upcenter
  page.edges.push({
    id: from + '-' + to,
    from,
    to,
    source: 'restored',
    adjudicated: true,
    correction: rule.source,
    legacySegments: [start, end],
  })
  page.corrections.push({ from, to, correctedFrom: from, added: true, source: rule.source })
}
