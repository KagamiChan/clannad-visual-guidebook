import assert from 'node:assert/strict'

// Rebuild the manuscript's visible edge set from Linkline.Lines and compare it
// with the converted edge set. Horizontal segments run both ways, vertical
// segments only downwards, and a path stops at the first node top it reaches.
// This is a set comparison, so deleted edges and upward detours cannot hide.
const TOL = 4
const HORIZONTAL_OFFSET = 3 // size=0 vmlline horizontal topy is 3px above the port line

function visibleSegments(page) {
  const segments = []
  const add = (x1, y1, x2, y2) => {
    if (x1 === x2 && y1 === y2) return
    segments.push({
      x1: Math.min(x1, x2),
      y1: Math.min(y1, y2),
      x2: Math.max(x1, x2),
      y2: Math.max(y1, y2),
    })
  }
  const line = (value) => {
    if (value.length && !value.height)
      add(value.x, value.y + HORIZONTAL_OFFSET, value.x + value.length, value.y + HORIZONTAL_OFFSET)
    else if (value.height && !value.length)
      add(value.x, value.y, value.x, value.y + value.height)
  }
  for (const wire of page.wires) for (const value of wire.lines ?? []) line(value)
  for (const value of page.legendLines ?? []) line(value)
  return segments
}

function samePoint(a, b) {
  return Math.abs(a.x - b.x) <= TOL && Math.abs(a.y - b.y) <= TOL
}

function onSegment(segment, point) {
  if (segment.y1 === segment.y2)
    return (
      Math.abs(point.y - segment.y1) <= TOL &&
      point.x >= segment.x1 - TOL &&
      point.x <= segment.x2 + TOL
    )
  return (
    Math.abs(point.x - segment.x1) <= TOL &&
    point.y >= segment.y1 - TOL &&
    point.y <= segment.y2 + TOL
  )
}

function visibleEdgeSet(page) {
  const segments = visibleSegments(page)
  const clusters = []
  const cluster = (point) => {
    const found = clusters.find((candidate) => samePoint(candidate, point))
    if (found) return found
    const created = { x: point.x, y: point.y, next: new Set(), targets: new Set() }
    clusters.push(created)
    return created
  }
  for (const segment of segments) {
    cluster({ x: segment.x1, y: segment.y1 })
    cluster({ x: segment.x2, y: segment.y2 })
  }
  const sources = new Map()
  for (const node of [...page.metadataNodes, ...page.nodes]) {
    if (node.legacyRect.lowercenter) sources.set(node.id, cluster(node.legacyRect.lowercenter))
    if (node.legacyRect.upcenter) cluster(node.legacyRect.upcenter).targets.add(node.id)
  }
  for (const segment of segments) {
    const hits = clusters
      .filter((point) => onSegment(segment, point))
      .sort((a, b) => (segment.y1 === segment.y2 ? a.x - b.x : a.y - b.y))
    for (let index = 1; index < hits.length; index++) {
      const upper = hits[index - 1],
        lower = hits[index]
      if (segment.y1 === segment.y2) {
        upper.next.add(lower)
        lower.next.add(upper)
      } else upper.next.add(lower)
    }
  }
  const edges = new Set()
  for (const [from, start] of sources) {
    const seen = new Set([start])
    const stack = [start]
    while (stack.length) {
      const current = stack.pop()
      for (const next of current.next) {
        if (next.targets.size) {
          for (const to of next.targets) if (to !== from) edges.add(from + '-' + to)
          continue
        }
        if (seen.has(next)) continue
        seen.add(next)
        stack.push(next)
      }
    }
  }
  return { edges, segments: segments.length }
}

export function auditEdgeSets(pages) {
  const original = new Set()
  const rebuilt = new Set()
  let segments = 0
  for (const page of pages) {
    const visible = visibleEdgeSet(page)
    segments += visible.segments
    for (const id of visible.edges) original.add(id)
    for (const edge of page.edges) rebuilt.add(edge.id)
  }
  const originalOnly = [...original].filter((id) => !rebuilt.has(id)).sort()
  const rebuiltOnly = [...rebuilt].filter((id) => !original.has(id)).sort()
  return {
    segments,
    originalEdges: original.size,
    rebuiltEdges: rebuilt.size,
    originalOnly,
    rebuiltOnly,
  }
}

export function assertEdgeSets(pages) {
  const audit = auditEdgeSets(pages)
  assert.deepEqual(
    audit.originalOnly,
    [
      'p42_box_2_0-p42_box_3_0',
      'p42_box_2_1-p42_box_8_0',
      'p57_box_4_0-p57_box_5_0',
      'p57_box_4_0-p57_box_5_1',
    ],
    'Unexpected manuscript-only edges: ' + audit.originalOnly.join(', '),
  )
  assert.deepEqual(
    audit.rebuiltOnly,
    [
      'p21_box_16_1-p21_box_19_0',
      'p22_box_1_1-p22_box_5_0',
      'p42_box_2_0-p42_box_5_0',
      'p42_box_2_1-p42_box_3_0',
      'p57_box_4_1-p57_box_5_0',
      'p57_box_4_1-p57_box_5_1',
      'p61_box_2_0-p61_box_3_0',
    ],
    'Unexpected converted-only edges: ' + audit.rebuiltOnly.join(', '),
  )
  return audit
}
