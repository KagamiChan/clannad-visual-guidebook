import fs from 'node:fs'
import vm from 'node:vm'

const runtime = new vm.Script(fs.readFileSync('guidebook/cvg.js', 'utf8'), { filename: 'cvg.js' })
const entities = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  copy: '©',
  aelig: 'æ',
  AElig: 'Æ',
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  reg: '®',
  trade: '™',
}
function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code =
        body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return entities[body] ?? entities[body.toLowerCase()] ?? match
  })
}
const plain = (s = '') =>
  decodeEntities(
    s
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .trim(),
  )

// The P00 credits cell is a nested table: keep row/paragraph boundaries and
// drop images so the manual can render readable lines and link URLs.
function blockText(html) {
  return decodeEntities(
    html
      .replace(/<img\b[^>]*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|tr|table|div)>/gi, '\n')
      .replace(/<\/td>/gi, '\t')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
const point = (p) => ({ x: p.leftx, y: p.topy })
const flags = (s) => Array.from({ length: 8 }, (_, i) => s[i] === '1')
const pageFrame = /page(\d+)\.js:(\d+):(\d+)/
const lineOf = (error) => {
  const match = String(error.stack).match(pageFrame)
  return match ? Number(match[2]) : undefined
}

// Trust boundary: the VM only ever executes two fixed repository files —
// guidebook/cvg.js (renderer) and guidebook/Data/pageN.js (manuscript). No
// external input reaches the VM. We deliberately do not try to sandbox the
// manuscript with token blacklists: that neither proves isolation nor survives
// guide prose.

// The manuscripts use a tiny literal callback shape. Parse it without eval so
// the runtime interception below has an independent second opinion.
function parseClick(source) {
  const body = source.replace(/\s+/g, ' ').trim()
  let match = body.match(
    /^function ?\(\) ?\{ ?gotopage\( ?(\d+) ?(?:, ?(['"])([^'"]*)\2 ?)?\) ?;? ?\}$/,
  )
  if (match) return { kind: 'gotopage', toPage: Number(match[1]), toAnchor: match[3] }
  match = body.match(/^function ?\(\) ?\{ ?gotolink\( ?(['"])([^'"]*)\1 ?\) ?;? ?\}$/)
  if (match) return { kind: 'gotolink', toAnchor: match[2] }
  throw Error('Unsupported addClick callback: ' + body.slice(0, 120))
}

// P00 renders each menu row as table cells (section label / Chinese title /
// English title / page number). Keep the cells apart instead of flattening
// them into one run-together string.
function readMenu(html) {
  const match = (name) => html.match(new RegExp('class="' + name + '\\w*"[^>]*>([^<]*)<'))
  const labelC = plain(match('menu(?:SC|L)')?.[1] ?? '')
  const labelE = plain(match('menuSE')?.[1] ?? '')
  const pageNumber = plain(match('menuN')?.[1] ?? '')
  return labelC || labelE || pageNumber ? { labelC, labelE, pageNumber } : undefined
}

// CommentBase renders one option row followed by its event row. Four pages
// embed a second such pair in the first option. Read the rendered cell classes
// so the original renderer also handles +/- paths within either group.
function readComment(args, html = '') {
  const [, , , number, summary, hint, caution, , bits, eventNote, title] = args
  const groups = []
  let choices = []
  let events = [],
    style
  for (const match of html.matchAll(
    /background="([^"]*Comment_Option_[AB][^"]*)"|background:url\(([^)]*Comment_Option_[AB][^)]*)\)|<div class="cmtopt\w*">([^<]*)|<img[^>]+src="([^"]*Comment_Mark_[^"]*\[[AB]\][^"]*)"|class="cmtEvnt\w*"[^>]*>([\s\S]*?)<\/td>/g,
  )) {
    if (match[3] !== undefined) choices.push({ text: plain(match[3]), style: style })
    else if (match[4]) events.push(match[4].includes('[A]'))
    else if (match[5] !== undefined) {
      groups.push({ choices, events, eventNote: plain(match[5]) })
      choices = []
      events = []
    } else style = (match[1] || match[2]).includes('_A') ? '+' : '-'
  }
  if (choices.length) groups.push({ choices, events, eventNote: '' })
  return {
    number,
    title: plain(title),
    summary: plain(summary),
    caution: plain(caution),
    selectTokens: plain(hint)
      .split(/(\[[^\]]*\]|\{[^}]*\})/)
      .filter(Boolean)
      .map((t) =>
        /^[\[{]/.test(t)
          ? { color: t[0] === '[' ? 'red' : 'blue', text: t.slice(1, -1) }
          : { text: t },
      ),
    events: flags(bits),
    eventNote: plain(eventNote),
    optionGroups: groups,
  }
}

export function extract(page) {
  const ctx = vm.createContext({
    location: { search: '?size=0' },
    navigator: { appVersion: '', userAgent: '' },
    document: { body: {}, getElementById: () => ({ style: {} }) },
    $: () => ({ append() {} }),
  })
  runtime.runInContext(ctx)
  ctx.include_css = () => {}
  const metadata = new WeakMap()
  const meta = (obj) => {
    if (!metadata.has(obj)) metadata.set(obj, { anchors: [], jumps: [], clicks: { box: 0, line: 0 } })
    return metadata.get(obj)
  }
  const boardCalls = []
  const headerCalls = []
  const paddingCalls = []
  let sequence = 0
  let destination
  ctx.gotopage = (toPage, toAnchor) => {
    destination = { kind: 'gotopage', toPage, toAnchor, line: lineOf(new Error()) }
  }
  ctx.gotolink = (toAnchor) => {
    destination = { kind: 'gotolink', toAnchor, line: lineOf(new Error()) }
  }
  for (const name of Object.keys(ctx).filter((n) =>
    /^Textbox_|^(HeaderBase|ButtonBase|TextboxBase|Link|Board)$/.test(n),
  )) {
    const original = ctx[name]
    ctx[name] = function (...args) {
      const obj =
        name === 'Link'
          ? new ctx.Linkline(args, 'Ligueston')
          : name.endsWith('Base')
            ? Reflect.construct(original, args)
            : original(...args)
      if (obj.type === 'ccheck') return obj
      const info = meta(obj)
      info.seq = ++sequence
      const isWire = name === 'Link'
      if (name === 'HeaderBase') {
        const [, , route, routeC, routeE, dateC, dateE] = args
        info.header = { route, routeC, routeE, dateC, dateE }
        headerCalls.push({ seq: info.seq, header: info.header, anchors: info.anchors })
      }
      if (name === 'Board') boardCalls.push({ y1: args[0], y2: args[1] })
      if (name === 'TextboxBase' && args[3] === 'Padding')
        paddingCalls.push({ seq: info.seq, text: 'Padding' })
      if (isWire) info.ends = [args.at(-1), args[0]]
      if (name === 'Textbox_Quit') info.kind = 'quit'
      if (name === 'Textbox_Date') info.dateRole = args[3] === 'top' ? 'entry' : 'exit'
      if (name.endsWith('_C')) info.comment = readComment(args, obj.commentObj?.HTML)
      obj.addLink = (anchor) => info.anchors.push(anchor)
      obj.addTitle = (tooltip) => {
        info.tooltip = tooltip
      }
      obj.addClick = (callback) => {
        const clickLine = lineOf(new Error())
        const parsed = parseClick(Function.prototype.toString.call(callback))
        destination = undefined
        callback()
        const run = destination
        if (!run)
          throw Error(
            'addClick did not call gotopage/gotolink on page ' + page + ', line ' + clickLine,
          )
        if (
          parsed.kind !== run.kind ||
          parsed.toPage !== run.toPage ||
          (parsed.toAnchor ?? '') !== (run.toAnchor ?? '')
        )
          throw Error(
            'addClick mismatch on page ' +
              page +
              ', line ' +
              clickLine +
              ': parsed ' +
              JSON.stringify(parsed) +
              ' runtime ' +
              JSON.stringify(run),
          )
        info.clicks[isWire ? 'line' : 'box']++
        info.jumps.push({ ...run, line: run.line ?? clickLine, clickLine })
      }
      return obj
    }
  }
  const filename = 'guidebook/Data/page' + page + '.js'
  const source = fs.readFileSync(filename, 'utf8')
  new vm.Script(source, { filename }).runInContext(ctx, { timeout: 5000 })
  const ids = new Map()
  const nodes = [],
    metadataNodes = []
  // The P01 split is the actual second HeaderBase creation, not a row count.
  const legendBoundary =
    page === 1 && headerCalls.length > 1 ? headerCalls[1].seq : Number.POSITIVE_INFINITY
  const header = headerCalls.at(-1)?.header ?? (ctx.hdft.header && meta(ctx.hdft.header).header)
  const headerAnchors = headerCalls.flatMap((call) => [...call.anchors])
  ctx.box.forEach((row, r) =>
    row.forEach((obj, c) => {
      const id = 'p' + page + '_box_' + r + '_' + c
      const info = meta(obj)
      if (info.header) return
      if (obj.title === 'Padding') {
        paddingCalls.push({ id, text: 'Padding', seq: info.seq })
        return
      }
      ids.set(obj, id)
      const btn = obj.btn || obj
      const rect = {
        ...point(btn),
        width: btn.width,
        height: btn.height,
        upcenter: btn.upcenter && point(btn.upcenter),
        lowercenter: btn.lowercenter && point(btn.lowercenter),
      }
      const node = {
        id,
        kind: info.kind || obj.type,
        text: plain(String(obj.title ?? '')),
        credits: page === 0 ? blockText(String(obj.title ?? '')) : undefined,
        ...readMenu(String(obj.title ?? '')),
        dateRole: info.dateRole,
        legacyRect: rect,
        anchors: info.anchors,
        jumps: info.jumps.map((j) => ({ ...j, title: j.title ?? info.tooltip })),
        tooltip: info.tooltip,
        comment: info.comment,
        clicks: info.clicks,
        routeBadges: (obj.route || [])
          .slice(1)
          .map((b) => ({
            side: obj.route[0] === 'l' ? 'left' : 'right',
            label: b.title,
            effect: b.type,
          })),
      }
      if (!page || (page === 1 && info.seq < legendBoundary)) metadataNodes.push(node)
      else nodes.push(node)
    }),
  )
  const wires = ctx.line
    .filter((l) => l.Points)
    .map((l) => {
      const info = meta(l)
      return {
        points: Array.from(l.Points, point),
        lines: Array.from(l.Lines ?? [], (line) => ({
          x: line.leftx,
          y: line.topy,
          length: line.length,
          height: line.height,
          type: line.type,
          bgsrc: line.bgsrc,
          times: line.times,
        })),
        from: ids.get(info.ends[0]),
        to: ids.get(info.ends[1]),
        jumps: info.jumps.map((j) => ({ ...j, title: j.title ?? info.tooltip })),
        clicks: info.clicks,
        title: info.tooltip,
      }
    })
  const legendLines = Array.from(ctx.line)
    .filter((l) => !l.Points)
    .map((l) => ({
      ...point(l),
      length: l.length,
      height: l.height,
      type: l.type,
      bgsrc: l.bgsrc,
      times: l.times,
    }))
  // Some nodes (e.g. P53 box[7][0]/box[9][0]) only display a comment number and
  // borrow the body comment from the same page. Match by both text and number,
  // never by number alone: P53 reuses 1/2 later for different branches.
  const pageNodes = [...metadataNodes, ...nodes]
  const blankComment = (comment) =>
    !comment ||
    (!comment.title &&
      !comment.summary &&
      !comment.caution &&
      !comment.eventNote &&
      comment.optionGroups.length === 0 &&
      comment.selectTokens.every((token) => !token.text) &&
      comment.events.every((flag) => !flag))
  for (const node of pageNodes) {
    if (!node.comment || !blankComment(node.comment)) continue
    const donor = pageNodes.find(
      (candidate) =>
        candidate !== node &&
        candidate.text === node.text &&
        candidate.comment &&
        !blankComment(candidate.comment) &&
        candidate.comment.number === node.comment.number,
    )
    if (donor) node.comment = { ...donor.comment, sharedFrom: donor.id }
  }
  const boards = boardCalls.map((b, i) => ({ boardId: 'p' + page + '_board_' + i, ...b }))
  return {
    page,
    legendLines,
    legendHeader: page === 1 ? headerCalls[0]?.header : undefined,
    headers: headerCalls.map(({ seq, header, anchors }) => ({
      seq,
      header,
      anchors: [...anchors],
    })),
    header,
    headerAnchors,
    nodes,
    metadataNodes,
    paddingNodes: paddingCalls.map((padding, index) => ({
      id: padding.id ?? 'p' + page + '_padding_' + index,
      ...padding,
    })),
    wires,
    boards,
  }
}
