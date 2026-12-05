import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-chromium'

// Deterministic Stage-1 audit bundle generator. Read-only workers consume
// tmp/audit-bundles/page-NN; this script only writes temporary evidence.
const root = process.cwd()
const outRoot = path.join(root, 'tmp', 'audit-bundles')
const server = process.argv.includes('--server')
  ? process.argv[process.argv.indexOf('--server') + 1]
  : 'http://127.0.0.1:4183'
const tierArg =
  process.argv.includes('--tier') ? process.argv[process.argv.indexOf('--tier') + 1] : 'all'
const pagesArg = process.argv.includes('--pages')
  ? process.argv[process.argv.indexOf('--pages') + 1].split(',').map(Number)
  : null

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'generated/guide/manifest.json'), 'utf8'))
const pageData = Array.from({ length: 69 }, (_, page) =>
  JSON.parse(fs.readFileSync(path.join(root, `generated/pages/${page}.json`), 'utf8')),
)
const sectionData = new Map()
for (const page of Object.values(manifest.pageIndex)) {
  if (sectionData.has(page)) continue
  sectionData.set(
    page,
    JSON.parse(fs.readFileSync(path.join(root, `generated/guide/sections/${page}.json`), 'utf8')),
  )
}
const sectionOfPage = (page) => (page === 0 ? null : sectionData.get(manifest.pageIndex[page]))

const tierA = [
  1, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23, 33, 46, 48, 49, 50, 51, 56, 57, 59, 61, 64, 65,
  66, 67,
]
const tierB = pageData
  .filter((p) => !tierA.includes(p.page))
  .filter((p) => p.page === 0 || p.boards.length > 0 || p.edges.some((e) => e.source === 'wire_network'))
  .map((p) => p.page)
const tierC = pageData
  .map((p) => p.page)
  .filter((p) => !tierA.includes(p) && !tierB.includes(p))
if (tierA.length !== 27 || tierB.length !== 15 || tierC.length !== 27)
  throw Error(`Tier counts changed: A=${tierA.length} B=${tierB.length} C=${tierC.length}`)

const shardsA = [
  [1, 3, 4],
  [5, 6, 7, 8],
  [18, 19, 20],
  [21, 22, 23, 33],
  [46, 48, 49, 50],
  [51, 56, 57],
  [59, 61, 67],
  [64, 65, 66],
]
const shardsB = [tierB.slice(0, 4), tierB.slice(4, 8), tierB.slice(8, 12), tierB.slice(12)]
const shardsC = Array.from({ length: 7 }, (_, i) => tierC.slice(i * 4, i * 4 + 4)).filter(
  (shard) => shard.length,
)
const shards = [
  ...shardsA.map((pages, index) => ({ id: `A${index + 1}`, tier: 'A', pages })),
  ...shardsB.map((pages, index) => ({ id: `B${index + 1}`, tier: 'B', pages })),
  ...shardsC.map((pages, index) => ({ id: `C${index + 1}`, tier: 'C', pages })),
]
const shardOf = new Map()
for (const shard of shards) for (const page of shard.pages) shardOf.set(page, shard.id)
const tierOf = new Map()
for (const page of tierA) tierOf.set(page, 'A')
for (const page of tierB) tierOf.set(page, 'B')
for (const page of tierC) tierOf.set(page, 'C')

const pageId = (page) => 'page-' + String(page).padStart(2, '0')
const bundleDir = (page) => path.join(outRoot, pageId(page))
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}
const clean = (page) => fs.rmSync(bundleDir(page), { recursive: true, force: true })

async function requireDevServer() {
  let response
  try {
    response = await fetch(server + '/guidebook/cvg.html?page=0&size=0')
  } catch (error) {
    throw Error(
      'No dev server at ' +
        server +
        '. Start `yarn dev --port 4183 --strictPort` first; an HTTP 200 without the /guidebook middleware is not enough.',
    )
  }
  const html = await response.text()
  if (!response.ok || !html.includes('cvg.js'))
    throw Error(
      server +
        ' is not serving the original guidebook middleware. Start `yarn dev --port 4183 --strictPort` first.',
    )
}

function sourceIndex(page) {
  const file = path.join(root, `guidebook/Data/page${page}.js`)
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  const keep = /gotopage|gotolink|addClick|addLink|Board\(|Textbox_|Header|Link\(|line\[|Padding|CmtOption|CmtEvents/
  return lines
    .map((text, index) => ({ line: index + 1, text }))
    .filter((entry) => keep.test(entry.text))
}

function countsOf(pageNumber) {
  const page = pageData[pageNumber]
  const section = sectionOfPage(pageNumber)
  const nodes = section ? section.nodes.filter((n) => n.page === pageNumber) : []
  const ids = new Set(nodes.map((n) => n.id))
  return {
    nodes: nodes.length,
    edges: section ? section.edges.filter((e) => ids.has(e.from) || ids.has(e.to)).length : 0,
    comments: nodes.filter((n) => n.comment).length,
    badgeNodes: nodes.filter((n) => n.routeBadges.length).length,
    badges: nodes.reduce((total, n) => total + n.routeBadges.length, 0),
    jumps:
      nodes.reduce((total, n) => total + n.jumps.length, 0) +
      page.wires.reduce((total, w) => total + w.jumps.length, 0),
    continuations: page.continuations.length,
    boards: page.boards.length,
    padding: page.paddingNodes.length,
    corrections: page.corrections.length,
    nodeOverrides: page.nodeOverrides?.length ?? 0,
  }
}

function checklistFor(pageNumber, counts) {
  const applicable = {
    topology: pageNumber !== 0,
    comments: counts.comments > 0,
    badges: counts.badges > 0,
    jumps: counts.jumps > 0 || counts.continuations > 0 || counts.boards > 0,
    semanticSanity: true,
  }
  return {
    page: pageNumber,
    tier: tierOf.get(pageNumber),
    shard: shardOf.get(pageNumber),
    status: 'TODO',
    checklist: Object.fromEntries(
      Object.entries(applicable).map(([key, applies]) => [key, applies ? 'TODO' : 'N/A']),
    ),
    checkedCounts: counts,
    supplementaryEvidenceUsed: [],
    findings: [],
  }
}

function checklistMarkdown(pageNumber, counts, segments, diffs) {
  const page = pageData[pageNumber]
  return [
    `# P${pageNumber} audit checklist (${tierOf.get(pageNumber)} / ${shardOf.get(pageNumber)})`,
    '',
    `- Bundle: \`tmp/audit-bundles/${pageId(pageNumber)}/\``,
    `- Section: ${sectionOfPage(pageNumber)?.sectionId ?? 'manual (P00)'}`,
    `- Source pages: ${sectionOfPage(pageNumber)?.sourcePages?.join(', ') ?? 'P00 manual'}`,
    `- Counts: ${JSON.stringify(counts)}`,
    '',
    '## Files',
    '- `legacy-dom.json` — live legacy DOM/object fields (comments shown).',
    '- `source/page.js` — exact manuscript copy; `source-lines.json` — key source lines.',
    '- `summary.json` — generated page and section slice.',
    '- `legacy-seg-*.png` / `debug-seg-*.png` / `section-seg-*.png` — readable segments.',
    '- `checklist.json` — worker verdict template (fill status/findings).',
    '',
    '## Required checks',
    '1. Topology: compare legacy vs debug segments; direct/reconstructed/corrected edges.',
    '2. Comments: number/title/summary/highlights/caution/options/event flags/notes.',
    '3. Badges: label, side, polarity (enter/exit/untrigger; right-side inversion).',
    '4. Jumps/anchors/boards: every link resolves to the intended section/node.',
    '5. Semantic sanity: date roles, parent/child text, aside notes, manuscript conflicts.',
    '',
    '## Coordinate differences',
    diffs.length
      ? diffs.map((d) => `- ${d.nodeId}: VM ${d.vm.x},${d.vm.y} vs live ${d.live.x},${d.live.y}`).join('\n')
      : '- none detected by the live DOM comparison',
    '',
    '## Segments',
    ...segments.map((s) => `- ${s.file}: ${s.kind}${s.y !== undefined ? ' y=' + s.y : ''}${s.x !== undefined ? ' x=' + s.x : ''}`),
    '',
    'Status: TODO',
    '',
  ].join('\n')
}

async function legacy(page, pageNumber, dir) {
  const url = `${server}/guidebook/cvg.html?page=${pageNumber}&size=0`
  await page.setViewportSize({ width: 2500, height: 1000 })
  await page.goto(url)
  await page.locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.waitForFunction(() => typeof window.box !== 'undefined' && window.box.length > 0)
  await page.evaluate(() => {
    for (const comment of window.comment || []) comment.show()
  })
  await page.waitForTimeout(250)
  const dump = await page.evaluate(() => {
    const text = (html) => {
      const holder = document.createElement('div')
      holder.innerHTML = html || ''
      return holder.textContent || ''
    }
    const center = (value) => (value ? { x: value.leftx, y: value.topy } : undefined)
    const boxes = []
    window.box.forEach((row, r) =>
      row.forEach((item, c) => {
        const button = item.btn || item
        const route = item.route
          ? {
              side: item.route[0],
              badges: item.route.slice(1).map((badge) => ({
                title: badge.title,
                type: badge.type,
                x: badge.leftx,
                y: badge.topy,
              })),
            }
          : null
        const comment = item.commentObj
          ? {
              num: item.commentObj.num,
              title: item.commentObj.title,
              summary: item.commentObj.summary,
              hint: item.commentObj.hint,
              setsumei: item.commentObj.setsumei,
              option: item.commentObj.option,
              icon: item.commentObj.icon,
              iconillu: item.commentObj.iconillu,
              htmlLength: (item.commentObj.HTML || '').length,
              html: item.commentObj.HTML || '',
            }
          : null
        boxes.push({
          r,
          c,
          type: item.type,
          titleHTML: item.title || '',
          title: text(item.title || ''),
          x: button.leftx,
          y: button.topy,
          width: button.width,
          height: button.height,
          upcenter: center(button.upcenter),
          lowercenter: center(button.lowercenter),
          route,
          comment,
        })
      }),
    )
    const comments = (window.comment || []).map((comment) => ({
      num: comment.num,
      title: comment.title,
      summary: comment.summary,
      hint: comment.hint,
      setsumei: comment.setsumei,
      option: comment.option,
      icon: comment.icon,
      iconillu: comment.iconillu,
      top: comment.topy,
      height:
        (comment.ref && document.getElementById(comment.ref + 'Face')?.offsetHeight) ||
        comment.height ||
        0,
      htmlLength: (comment.HTML || '').length,
      html: comment.HTML || '',
    }))
    const lines = (window.line || []).map((line) => ({
      points: (line.Points || []).map((point) => ({ x: point.leftx, y: point.topy })),
      lines: (line.Lines || []).map((value) => ({
        x: value.leftx,
        y: value.topy,
        length: value.length,
        height: value.height,
        type: value.type,
      })),
      title: line.title || '',
    }))
    const anchors = [...document.querySelectorAll('a[name]')].map((anchor) => ({
      name: anchor.getAttribute('name'),
    }))
    const header = window.hdft && window.hdft.header
      ? {
          route: window.hdft.header.route,
          routeC: window.hdft.header.routeC,
          routeE: window.hdft.header.routeE,
          dateC: window.hdft.header.dateC,
          dateE: window.hdft.header.dateE,
        }
      : null
    const boards = (window.board || []).map((board) => ({
      x: board.leftx,
      y: board.topy,
      height: board.height,
    }))
    const scrollWidth = Math.max(
      document.body.scrollWidth,
      document.documentElement.scrollWidth,
      document.scrollingElement?.scrollWidth || 0,
      ...boxes.map((box) => box.x + (box.width || 0)),
    )
    const contentBottom = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      document.scrollingElement?.scrollHeight || 0,
      ...boxes.map((box) => box.y + (box.height || 0)),
      ...comments.map((comment) => comment.top + (comment.height || 0)),
      ...lines.flatMap((line) => [
        ...line.points.map((point) => point.y),
        ...line.lines.map((value) => value.y + Math.max(0, value.height || 0)),
      ]),
      ...boards.map((board) => board.y + (board.height || 0)),
      0,
    )
    return {
      url: location.href,
      header,
      commentTop: window.commentTop,
      document: {
        width: scrollWidth,
        height: contentBottom,
        body: document.body.scrollHeight,
        documentElement: document.documentElement.scrollHeight,
        scrollingElement: document.scrollingElement?.scrollHeight || 0,
      },
      boxes,
      comments,
      lines,
      anchors,
      boards,
    }
  })
  const generated = pageData[pageNumber]
  const diffs = []
  for (const node of [...generated.metadataNodes, ...generated.nodes]) {
    const match = node.id.match(/_box_(\d+)_(\d+)$/)
    if (!match) continue
    const live = dump.boxes.find((box) => box.r === +match[1] && box.c === +match[2])
    if (!live) continue
    const dx = Math.abs(live.x - node.legacyRect.x)
    const dy = Math.abs(live.y - node.legacyRect.y)
    if (dx > 1 || dy > 1)
      diffs.push({
        nodeId: node.id,
        vm: { x: node.legacyRect.x, y: node.legacyRect.y },
        live: { x: live.x, y: live.y },
        delta: { x: live.x - node.legacyRect.x, y: live.y - node.legacyRect.y },
      })
  }
  writeJson(path.join(dir, 'legacy-dom.json'), { ...dump, coordinateDiffs: diffs })
  fs.mkdirSync(path.join(dir, 'source'), { recursive: true })
  fs.copyFileSync(
    path.join(root, `guidebook/Data/page${pageNumber}.js`),
    path.join(dir, 'source', `page${pageNumber}.js`),
  )
  writeJson(path.join(dir, 'source-lines.json'), sourceIndex(pageNumber))
  const segments = []
  const scrollWidth = Math.max(2500, dump.document.width)
  const scrollHeight = Math.max(1000, dump.document.height)
  await page.setViewportSize({ width: scrollWidth, height: 1000 })
  const step = 900
  const maxScroll = Math.max(0, scrollHeight - 1000)
  let index = 0
  let top = 0
  while (true) {
    await page.evaluate((value) => window.scrollTo(0, value), top)
    await page.waitForTimeout(120)
    const scrollY = await page.evaluate(() => window.scrollY)
    index++
    const file = `legacy-seg-${String(index).padStart(2, '0')}.png`
    await page.screenshot({ path: path.join(dir, file) })
    segments.push({
      file,
      kind: 'legacy',
      y: top,
      scrollY,
      width: scrollWidth,
      height: Math.min(1000, scrollHeight - top),
      atBottom: scrollY + 1000 >= scrollHeight - 2,
    })
    if (top >= maxScroll) break
    top = Math.min(top + step, maxScroll)
  }
  return { diffs, segments }
}

async function debug(page, pageNumber, dir) {
  await page.setViewportSize({ width: 2500, height: 1000 })
  await page.goto(`${server}/debug/page/${pageNumber}`)
  await page.locator('.debug').waitFor()
  await page.frameLocator('iframe').locator('#divHd0Table').waitFor({ state: 'visible' })
  await page.evaluate(() => {
    const range = document.querySelector('.debug input[type=range]')
    if (range) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(range, '1')
      range.dispatchEvent(new Event('input', { bubbles: true }))
    }
    document.querySelector('.debug header')?.style.setProperty('display', 'none')
    document.querySelector('.comparison > div:nth-child(2)')?.style.setProperty('display', 'none')
    document.querySelector('.comparison')?.style.setProperty('grid-template-columns', '1fr')
    document.querySelectorAll('.comparison h2').forEach((element) => {
      element.style.display = 'none'
    })
    const sheet = document.querySelector('.sheet')
    if (sheet) {
      sheet.style.height = '960px'
      sheet.style.width = '100%'
    }
  })
  await page.waitForTimeout(300)
  const height = await page.locator('svg').first().evaluate((svg) => Number(svg.getAttribute('height')))
  const segments = []
  const step = 900
  const sheet = page.locator('.sheet').first()
  let index = 0
  for (let y = 0; y < Math.max(height, 960); y += step) {
    await sheet.evaluate((element, top) => {
      element.scrollTop = top
    }, y)
    await page.waitForTimeout(120)
    index++
    const file = `debug-seg-${String(index).padStart(2, '0')}.png`
    await sheet.screenshot({ path: path.join(dir, file) })
    segments.push({ file, kind: 'debug', y, height: Math.min(960, height - y) })
    if (y + 960 >= height) break
  }
  return segments
}

async function manual(page, dir) {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.goto(`${server}/#section=manual`)
  await page.locator('.manual h1').waitFor()
  await page.waitForTimeout(250)
  const metrics = await page.locator('.manual').evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }))
  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight)
  const segments = []
  const step = Math.max(400, metrics.clientHeight - 80)
  let index = 0
  let top = 0
  while (true) {
    await page.locator('.manual').evaluate((element, value) => {
      element.scrollTo(0, value)
    }, top)
    await page.waitForTimeout(120)
    const scrollTop = await page.locator('.manual').evaluate((element) => element.scrollTop)
    index++
    const file = `manual-seg-${String(index).padStart(2, '0')}.png`
    await page.locator('.manual').screenshot({ path: path.join(dir, file) })
    segments.push({
      file,
      kind: 'manual',
      y: top,
      scrollTop,
      height: metrics.clientHeight,
      atBottom: scrollTop + metrics.clientHeight >= metrics.scrollHeight - 2,
    })
    if (top >= maxScroll) break
    top = Math.min(top + step, maxScroll)
  }
  return segments
}

async function section(page, pageNumber, dir) {
  if (pageNumber === 0) return manual(page, dir)
  const section = sectionOfPage(pageNumber)
  if (!section) return []
  const ids = section.nodes.filter((node) => node.page === pageNumber).map((node) => node.id)
  if (!ids.length) return []
  await page.setViewportSize({ width: 2200, height: 1300 })
  await page.goto(`${server}/#section=${encodeURIComponent(section.sectionId)}`)
  await page.locator('.chapter h1').waitFor()
  await page.waitForFunction(
    (count) => document.querySelectorAll('.node').length === count,
    section.nodes.length,
    { timeout: 30000 },
  )
  const bounds = await page.evaluate((nodeIds) => {
    const viewport = document.querySelector('.viewport')
    const viewportRect = viewport.getBoundingClientRect()
    const rects = nodeIds
      .map((id) => document.querySelector(`[data-node="${id}"]`))
      .filter(Boolean)
      .map((element) => {
        const rect = element.getBoundingClientRect()
        return {
          left: rect.left - viewportRect.left + viewport.scrollLeft,
          top: rect.top - viewportRect.top + viewport.scrollTop,
          right: rect.right - viewportRect.left + viewport.scrollLeft,
          bottom: rect.bottom - viewportRect.top + viewport.scrollTop,
        }
      })
    if (!rects.length) return null
    return {
      left: Math.max(0, Math.min(...rects.map((r) => r.left)) - 30),
      top: Math.max(0, Math.min(...rects.map((r) => r.top)) - 30),
      right: Math.max(...rects.map((r) => r.right)) + 30,
      bottom: Math.max(...rects.map((r) => r.bottom)) + 30,
      viewportWidth: viewport.clientWidth,
      viewportHeight: viewport.clientHeight,
    }
  }, ids)
  if (!bounds) return []
  const prologueSegments = []
  const tileWidth = Math.max(400, bounds.viewportWidth - 20)
  const tileHeight = Math.max(400, bounds.viewportHeight - 20)
  let index = 0
  for (let top = bounds.top; top < bounds.bottom; top += tileHeight - 40) {
    for (let left = bounds.left; left < bounds.right; left += tileWidth - 40) {
      await page.locator('.viewport').evaluate(
        (element, position) => {
          element.scrollTo({ left: position.left, top: position.top, behavior: 'instant' })
        },
        { left, top },
      )
      await page.waitForTimeout(150)
      index++
      const file = `section-seg-${String(index).padStart(2, '0')}.png`
      await page.locator('.viewport').screenshot({ path: path.join(dir, file) })
      prologueSegments.push({
        file,
        kind: 'section',
        x: left,
        y: top,
        width: tileWidth,
        height: tileHeight,
      })
      if (left + tileWidth >= bounds.right) break
    }
    if (top + tileHeight >= bounds.bottom) break
  }
  return pageNumber === 1 ? [...(await manual(page, dir)), ...prologueSegments] : prologueSegments
}

function summary(pageNumber, diffs, segments) {
  const page = pageData[pageNumber]
  const section = sectionOfPage(pageNumber)
  const ids = new Set(section ? section.nodes.filter((n) => n.page === pageNumber).map((n) => n.id) : [])
  return {
    page: pageNumber,
    tier: tierOf.get(pageNumber),
    shard: shardOf.get(pageNumber),
    sectionId: section?.sectionId ?? null,
    sectionTitle: section?.title ?? null,
    sourcePages: section?.sourcePages ?? null,
    counts: countsOf(pageNumber),
    generated: {
      header: page.header,
      nodes: page.nodes.map((node) => ({
        id: node.id,
        kind: node.kind,
        text: node.text,
        originalText: node.originalText,
        originalTooltip: node.originalTooltip,
        tooltip: node.tooltip,
        override: node.override,
        anchors: node.anchors,
        jumps: node.jumps,
        comment: node.comment,
        routeBadges: node.routeBadges,
        asideNotes: node.asideNotes,
        attachedTo: node.attachedTo,
        legacyRect: node.legacyRect,
      })),
      metadataNodes: page.metadataNodes,
      edges: page.edges,
      continuations: page.continuations,
      boards: page.boards,
      corrections: page.corrections,
      nodeOverrides: page.nodeOverrides,
      paddingNodes: page.paddingNodes,
    },
    section: section
      ? {
          sectionId: section.sectionId,
          title: section.title,
          subtitle: section.subtitle,
          sourcePages: section.sourcePages,
          nodes: section.nodes.filter((node) => node.page === pageNumber),
          edges: section.edges.filter((edge) => ids.has(edge.from) || ids.has(edge.to)),
          subgraphs: section.subgraphs.filter((subgraph) =>
            subgraph.members.some((member) => ids.has(member)),
          ),
          externalJumps: section.externalJumps.filter((jump) => ids.has(jump.from)),
        }
      : null,
    coordinateDiffs: diffs,
    segments,
  }
}

function verifyBundles(pages) {
  const problems = []
  let images = 0
  for (const pageNumber of pages) {
    const dir = bundleDir(pageNumber)
    const summaryFile = path.join(dir, 'summary.json')
    for (const required of [
      'legacy-dom.json',
      'source-lines.json',
      'summary.json',
      'checklist.json',
      'checklist.md',
      path.join('source', `page${pageNumber}.js`),
    ])
      if (!fs.existsSync(path.join(dir, required)))
        problems.push(`P${pageNumber}: missing ${required}`)
    if (!fs.existsSync(summaryFile)) continue
    const summary = JSON.parse(fs.readFileSync(summaryFile, 'utf8'))
    const kinds = new Set()
    for (const segment of summary.segments) {
      const file = path.join(dir, segment.file)
      if (!fs.existsSync(file) || fs.statSync(file).size === 0)
        problems.push(`P${pageNumber}: missing/empty ${segment.file}`)
      else {
        images++
        kinds.add(segment.kind)
      }
    }
    if (!kinds.has('legacy')) problems.push(`P${pageNumber}: no legacy segment`)
    if (!kinds.has('debug')) problems.push(`P${pageNumber}: no debug segment`)
    if (summary.page === 0 || summary.page === 1) {
      if (!kinds.has('manual')) problems.push(`P${pageNumber}: no manual/usage-guide segment`)
    }
    if (summary.sectionId && summary.counts.nodes > 0 && !kinds.has('section'))
      problems.push(`P${pageNumber}: no section segment`)
    for (const kind of ['legacy', 'manual']) {
      const group = summary.segments.filter((segment) => segment.kind === kind)
      if (group.length && group.at(-1).atBottom !== true)
        problems.push(`P${pageNumber}: ${kind} segments do not reach the page bottom`)
    }
  }
  if (problems.length)
    throw Error('Audit bundle verification failed:\n' + problems.join('\n'))
  console.log(`Bundle verification: ${pages.length} pages, ${images} readable images.`)
}

async function main() {
  await requireDevServer()
  fs.mkdirSync(outRoot, { recursive: true })
  const wanted =
    pagesArg ??
    (tierArg === 'A'
      ? tierA
      : tierArg === 'B'
        ? tierB
        : tierArg === 'C'
          ? tierC
          : [...tierA, ...tierB, ...tierC])
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    for (const pageNumber of wanted) {
      const dir = bundleDir(pageNumber)
      clean(pageNumber)
      fs.mkdirSync(dir, { recursive: true })
      process.stdout.write(`P${pageNumber} (${tierOf.get(pageNumber)}/${shardOf.get(pageNumber)}) `)
      const legacyResult = await legacy(page, pageNumber, dir)
      const debugSegments = await debug(page, pageNumber, dir)
      const sectionSegments = await section(page, pageNumber, dir)
      const segments = [...legacyResult.segments, ...debugSegments, ...sectionSegments]
      const counts = countsOf(pageNumber)
      const summaryData = summary(pageNumber, legacyResult.diffs, segments)
      writeJson(path.join(dir, 'summary.json'), summaryData)
      writeJson(path.join(dir, 'checklist.json'), checklistFor(pageNumber, counts))
      fs.writeFileSync(
        path.join(dir, 'checklist.md'),
        checklistMarkdown(pageNumber, counts, segments, legacyResult.diffs),
      )
      console.log(`ok (${segments.length} images)`)
    }
  } finally {
    await browser.close()
  }
  verifyBundles(wanted)
  const pages = pageData
    .map((page) => {
      const dir = bundleDir(page.page)
      const summaryFile = path.join(dir, 'summary.json')
      if (!fs.existsSync(summaryFile)) return null
      const data = JSON.parse(fs.readFileSync(summaryFile, 'utf8'))
      return {
        page: page.page,
        tier: data.tier,
        shard: data.shard,
        sectionId: data.sectionId,
        counts: data.counts,
        bundle: `tmp/audit-bundles/${pageId(page.page)}`,
        segments: data.segments.length,
        coordinateDiffs: data.coordinateDiffs.length,
      }
    })
    .filter(Boolean)
  writeJson(path.join(outRoot, 'pages.json'), { server, tiers: { A: tierA, B: tierB, C: tierC }, pages })
  writeJson(path.join(outRoot, 'shards.json'), { server, shards })
  writeJson(path.join(outRoot, 'README.json'), {
    generatedAt: new Date().toISOString(),
    server,
    tiers: { A: tierA.length, B: tierB.length, C: tierC.length },
    shards: shards.length,
  })
  console.log(`TIER ${tierArg.toUpperCase()} READY: ${wanted.length} page(s) in ${outRoot}`)
}

await main()
