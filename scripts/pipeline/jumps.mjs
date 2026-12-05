import assert from 'node:assert/strict'

// Validate every box, line and continuation target before assemble() starts
// following references. A bad target must be reported with its manuscript
// location instead of crashing on pages[99] or a missing anchor.
export function validateJumpTargets(pages) {
  const anchors = new Map()
  for (const page of pages) {
    for (const name of page.headerAnchors) if (!anchors.has(name)) anchors.set(name, page.page)
    for (const node of [...page.metadataNodes, ...page.nodes])
      for (const name of node.anchors) if (!anchors.has(name)) anchors.set(name, page.page)
  }
  const issues = []
  let total = 0
  let withTitle = 0
  const issue = (page, object, jump, reason) => {
    issues.push({
      page,
      object,
      line: jump.line ?? null,
      kind: jump.kind,
      toPage: jump.toPage ?? null,
      toAnchor: jump.toAnchor ?? null,
      title: jump.title ?? null,
      reason,
    })
  }
  for (const page of pages) {
    const objects = [
      ...page.metadataNodes.map((node) => ({ id: node.id, object: node })),
      ...page.nodes.map((node) => ({ id: node.id, object: node })),
      ...page.wires.map((wire, index) => ({ id: 'line[' + index + ']', object: wire })),
    ]
    for (const { id, object } of objects) {
      for (const jump of object.jumps) {
        total++
        if (jump.title) withTitle++
        if (jump.kind === 'gotopage' && !Number.isInteger(jump.toPage)) {
          issue(page.page, id, jump, 'gotopage without an integer toPage')
          continue
        }
        const targetPage = jump.toPage ?? page.page
        if (
          !Number.isInteger(targetPage) ||
          targetPage < 0 ||
          targetPage > 68 ||
          !pages[targetPage]
        ) {
          issue(page.page, id, jump, 'target page out of range: ' + targetPage)
          continue
        }
        if (jump.kind === 'gotolink' && !jump.toAnchor) {
          issue(page.page, id, jump, 'gotolink without an anchor')
          continue
        }
        if (jump.toAnchor) {
          const anchorPage = anchors.get(jump.toAnchor)
          if (anchorPage === undefined)
            issue(page.page, id, jump, 'anchor not found: ' + jump.toAnchor)
          else if (anchorPage !== targetPage)
            issue(page.page, id, jump, 'anchor lives on page ' + anchorPage)
        }
      }
    }
    for (const port of page.continuations ?? []) {
      if (
        !Number.isInteger(port.targetPage) ||
        port.targetPage < 0 ||
        port.targetPage > 68 ||
        !pages[port.targetPage]
      )
        issues.push({
          page: page.page,
          object: 'port',
          line: null,
          kind: port.direction === 'out' ? 'gotopage' : 'gotolink',
          toPage: port.targetPage ?? null,
          toAnchor: null,
          title: port.title ?? null,
          reason: 'continuation target page out of range',
        })
    }
  }
  assert.deepEqual(issues, [], 'Invalid jump targets: ' + JSON.stringify(issues, null, 2))
  return { total, withTitle, withoutTitle: total - withTitle, issues }
}
