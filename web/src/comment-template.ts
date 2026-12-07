import type { CommentSelectRef, CommentSelectSegment } from './types'

const TOKEN = /<(blue|red)>([\s\S]*?)<\/\1>|\{(\d+)\}/g

export type CommentSelectRefText = (ref: CommentSelectRef) => string

/**
 * Parse the closed comment template grammar into typed segments once in the
 * loader: plain text, `<blue>`/`<red>` emphasis, and `{n}` references resolved
 * to their canonical node / route label. The renderer never parses strings.
 */
export function parseSelectTemplate(
  template: string,
  refs: readonly CommentSelectRef[],
  refText: CommentSelectRefText,
): CommentSelectSegment[] {
  const segments: CommentSelectSegment[] = []
  let last = 0
  for (const match of template.matchAll(TOKEN)) {
    const at = match.index ?? 0
    if (at > last) segments.push({ kind: 'text', text: template.slice(last, at) })
    if (match[3] !== undefined) {
      const ref = refs[Number(match[3])]
      if (ref) {
        segments.push({
          kind: 'ref',
          color: ref.color,
          text: refText(ref),
          ref:
            ref.kind === 'node'
              ? { kind: 'node', sectionId: ref.sectionId, nodeId: ref.nodeId }
              : { kind: 'route', routeId: ref.routeId },
        })
      }
    } else {
      segments.push({
        kind: 'emphasis',
        color: match[1] as 'red' | 'blue',
        text: match[2],
      })
    }
    last = at + match[0].length
  }
  if (last < template.length) segments.push({ kind: 'text', text: template.slice(last) })
  return segments
}

/** Plain search text of an assembled comment select body. */
export function selectSegmentText(segments: readonly CommentSelectSegment[]): string {
  return segments.map((segment) => segment.text).join('')
}
