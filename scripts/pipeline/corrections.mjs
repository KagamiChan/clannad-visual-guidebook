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

// Judge-approved modern-layer node overrides. The manuscript/source, original
// text and original jump stay in the generated page for audit evidence; only
// the modern section graph and UI use the override.
const nodeOverrides = {
  23: [
    {
      id: 'p23_box_17_3',
      text: '渚 BAD ENDING',
      kind: 'quit',
      source: 'page23.js:151-153',
      edition: 'PC original first-press edition',
      sources: [
        'https://clannad247.cloudfree.jp/guide/badend.html',
        'https://clannad247.cloudfree.jp/guide/common.html',
      ],
      evidence:
        'Nishinado walkthrough (PC original first-press edition, April 26th): https://clannad247.cloudfree.jp/guide/badend.html and https://clannad247.cloudfree.jp/guide/common.html',
      boundary:
        'Corroborated case: the 4/24 Nagisa scene was entered and watched without embracing, the Fuuko flag was active, and "不感兴趣" was chosen on 4/26. The manuscript also groups the scene-never-triggered (+未触发) case; whether both resolve to the same Nagisa BAD ENDING in PC Full Voice / PS2 / PSP / Steam is not independently verified.',
      reason:
        'Judge override: this branch is a Nagisa BAD ENDING, not the P51 Nagisa route entry; keep p23_box_17_1 as the route entry.',
    },
  ],
}

export function applyNodeOverrides(page) {
  page.nodeOverrides = []
  for (const rule of nodeOverrides[page.page] ?? []) {
    const matches = [...page.metadataNodes, ...page.nodes].filter((node) => node.id === rule.id)
    if (matches.length !== 1) throw Error('Node override target changed: ' + rule.id)
    const node = matches[0]
    node.originalText = node.text
    node.originalKind = node.kind
    node.originalTooltip = node.tooltip
    node.originalJumps = node.jumps.map((jump) => ({ ...jump }))
    node.text = rule.text
    node.kind = rule.kind
    node.terminal = true
    // The misleading "点击转到第51页" tooltip is evidence only; it must not
    // reach modern search or the node card.
    node.tooltip = undefined
    node.jumps = node.jumps.map((jump) => ({
      ...jump,
      disabled: true,
      disabledBy: rule.source,
      disabledReason: rule.reason,
    }))
    node.override = {
      ...rule,
      originalText: node.originalText,
      originalKind: node.originalKind,
      originalTooltip: node.originalTooltip,
      originalJumps: node.originalJumps,
    }
    page.nodeOverrides.push({
      page: page.page,
      id: node.id,
      ...rule,
      originalText: node.originalText,
      originalTooltip: node.originalTooltip,
      originalJumps: node.originalJumps,
    })
  }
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
