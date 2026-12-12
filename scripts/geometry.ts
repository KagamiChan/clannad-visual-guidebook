import type { LayoutResult } from '../web/src/layout.ts'

type Segment = {
  edge: string
  from: string
  to: string
  orient: 'h' | 'v'
  fixed: number
  lo: number
  hi: number
}

export function segmentsOf(layout: Pick<LayoutResult, 'edges'>): Segment[] {
  const out: Segment[] = []
  for (const route of layout.edges) {
    for (let index = 1; index < route.points.length; index += 1) {
      const a = route.points[index - 1]
      const b = route.points[index]
      const info = { edge: route.id, from: route.from, to: route.to }
      if (Math.abs(a.y - b.y) < 0.01) {
        out.push({ ...info, orient: 'h', fixed: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) })
      } else if (Math.abs(a.x - b.x) < 0.01) {
        out.push({ ...info, orient: 'v', fixed: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) })
      }
    }
  }
  return out
}

// A bend touching the middle of another wire is still an intersection.
// Only discard a point that is a vertex of both segments.
export function crossing(a: Segment, b: Segment) {
  if (a.edge === b.edge || a.orient === b.orient) return
  if (b.fixed < a.lo || b.fixed > a.hi || a.fixed < b.lo || a.fixed > b.hi) return
  if ((b.fixed === a.lo || b.fixed === a.hi) && (a.fixed === b.lo || a.fixed === b.hi)) return
  return a.from === b.from || a.to === b.to ? 'port-crossing' : 'crossing'
}
