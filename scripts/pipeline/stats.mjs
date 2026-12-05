import assert from 'node:assert/strict'

// Exact counters from the plan's source inventory table. Scope rules:
//   p00      P00 contents page
//   legend   P01 legend, split at the second HeaderBase creation
//   prologue P01 prologue (4月14日)
//   p02_68   P02..P68 story pages
//   story    prologue + p02_68
//   total    p00 + legend + prologue + p02_68
const expected = {
  p00: {
    flow: 0,
    text: 26,
    links: 0,
    double: 0,
    single: 0,
    none: 0,
    directLines: 0,
    crossings: 0,
    comments: 0,
    injections: 0,
    badgeNodes: 0,
    badges: 0,
    boards: 6,
    headerAnchors: 0,
    anchors: 0,
    boxClicks: 24,
    lineClicks: 0,
    gotopage: 24,
    gotolink: 0,
    padding: 0,
  },
  legend: {
    flow: 7,
    text: 7,
    links: 0,
    double: 0,
    single: 0,
    none: 0,
    directLines: 11,
    crossings: 0,
    comments: 1,
    injections: 0,
    badgeNodes: 2,
    badges: 3,
    boards: 0,
    headerAnchors: 1,
    anchors: 1,
    boxClicks: 0,
    lineClicks: 0,
    gotopage: 0,
    gotolink: 0,
    padding: 0,
  },
  prologue: {
    flow: 11,
    text: 0,
    links: 13,
    double: 13,
    single: 0,
    none: 0,
    directLines: 0,
    crossings: 0,
    comments: 2,
    injections: 0,
    badgeNodes: 0,
    badges: 0,
    boards: 0,
    headerAnchors: 1,
    anchors: 1,
    boxClicks: 1,
    lineClicks: 0,
    gotopage: 1,
    gotolink: 0,
    padding: 0,
  },
  p02_68: {
    flow: 1977,
    text: 1,
    links: 2407,
    double: 1996,
    single: 306,
    none: 105,
    directLines: 0,
    crossings: 0,
    comments: 123,
    injections: 4,
    badgeNodes: 309,
    badges: 437,
    boards: 21,
    headerAnchors: 0,
    anchors: 84,
    boxClicks: 165,
    lineClicks: 14,
    gotopage: 156,
    gotolink: 23,
    padding: 1,
  },
  story: {
    flow: 1988,
    text: 1,
    links: 2420,
    double: 2009,
    single: 306,
    none: 105,
    directLines: 0,
    crossings: 0,
    comments: 125,
    injections: 4,
    badgeNodes: 309,
    badges: 437,
    boards: 21,
    headerAnchors: 1,
    anchors: 85,
    boxClicks: 166,
    lineClicks: 14,
    gotopage: 157,
    gotolink: 23,
    padding: 1,
  },
  total: {
    flow: 1995,
    text: 34,
    links: 2420,
    double: 2009,
    single: 306,
    none: 105,
    directLines: 11,
    crossings: 0,
    comments: 126,
    injections: 4,
    badgeNodes: 311,
    badges: 440,
    boards: 27,
    headerAnchors: 2,
    anchors: 86,
    boxClicks: 190,
    lineClicks: 14,
    gotopage: 181,
    gotolink: 23,
    padding: 1,
  },
}

const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0)

function scope(name, label, nodes, wires, boards, headers, directLines, padding, crossings) {
  const jumps = [...nodes.flatMap((n) => n.jumps), ...wires.flatMap((w) => w.jumps)]
  return {
    name,
    label,
    flow: nodes.filter((n) => n.kind !== 'text').length,
    text: nodes.filter((n) => n.kind === 'text').length + padding.length,
    links: wires.length,
    double: wires.filter((w) => w.from && w.to).length,
    single: wires.filter((w) => !!w.from !== !!w.to).length,
    none: wires.filter((w) => !w.from && !w.to).length,
    directLines: directLines.length,
    crossings,
    comments: nodes.filter((n) => n.comment).length,
    injections: nodes.filter((n) => n.comment && n.comment.optionGroups.length > 1).length,
    badgeNodes: nodes.filter((n) => n.routeBadges.length).length,
    badges: sum(nodes, (n) => n.routeBadges.length),
    boards: boards.length,
    // addLink anchors, split into header anchors and all anchors.
    headerAnchors: sum(headers, (h) => h.anchors.length),
    anchors:
      sum(nodes, (n) => n.anchors.length) + sum(headers, (h) => h.anchors.length),
    boxClicks: sum(nodes, (n) => n.clicks.box),
    lineClicks: sum(wires, (w) => w.clicks.line),
    gotopage: jumps.filter((j) => j.kind === 'gotopage').length,
    gotolink: jumps.filter((j) => j.kind === 'gotolink').length,
    padding: padding.length,
  }
}

export function buildStats(pages) {
  const p00 = pages[0],
    p1 = pages[1],
    rest = pages.slice(2)
  const nodesOf = (list) => list.flatMap((p) => p.nodes)
  const wiresOf = (list) => list.flatMap((p) => p.wires)
  const boardsOf = (list) => list.flatMap((p) => p.boards)
  const headersOf = (list) => list.flatMap((p) => p.headers)
  const linesOf = (list) => list.flatMap((p) => p.legendLines)
  const paddingOf = (list) => list.flatMap((p) => p.paddingNodes)
  const crossingsOf = (list) => sum(list, (page) => page.crossings ?? 0)
  const legendHeader = p1.headers[0] ? [p1.headers[0]] : []
  const prologueHeader = p1.headers[1] ? [p1.headers[1]] : []
  const rows = [
    scope(
      'p00',
      'P00',
      p00.metadataNodes,
      p00.wires,
      p00.boards,
      headersOf([p00]),
      linesOf([p00]),
      paddingOf([p00]),
      crossingsOf([p00]),
    ),
    scope('legend', 'P01 图例', p1.metadataNodes, [], [], legendHeader, p1.legendLines, [], 0),
    scope('prologue', 'P01 序章', p1.nodes, p1.wires, [], prologueHeader, [], [], crossingsOf([p1])),
    scope(
      'p02_68',
      'P02–68',
      nodesOf(rest),
      wiresOf(rest),
      boardsOf(rest),
      headersOf(rest),
      linesOf(rest),
      paddingOf(rest),
      crossingsOf(rest),
    ),
  ]
  rows.push(
    scope(
      'story',
      '剧情',
      [...p1.nodes, ...nodesOf(rest)],
      [...p1.wires, ...wiresOf(rest)],
      boardsOf(rest),
      [...prologueHeader, ...headersOf(rest)],
      [],
      paddingOf(rest),
      crossingsOf([p1, ...rest]),
    ),
  )
  rows.push(
    scope(
      'total',
      '全量',
      [...p00.metadataNodes, ...p1.metadataNodes, ...p1.nodes, ...nodesOf(rest)],
      [...p1.wires, ...wiresOf(rest)],
      [...p00.boards, ...boardsOf(rest)],
      [...headersOf([p00]), ...headersOf([p1]), ...headersOf(rest)],
      p1.legendLines,
      paddingOf(rest),
      crossingsOf(pages),
    ),
  )
  const byName = Object.fromEntries(rows.map(({ name, label, ...values }) => [name, values]))
  return { rows, byName }
}

export function assertStats(stats) {
  for (const [name, values] of Object.entries(expected)) {
    assert.deepEqual(stats.byName[name], values, 'Statistics mismatch for ' + name)
  }
}
