import fs from 'node:fs'
import vm from 'node:vm'

const runtime = new vm.Script(fs.readFileSync('guidebook/cvg.js', 'utf8'), { filename: 'cvg.js' })
const plain = (s = '') =>
  s
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .trim()
const point = (p) => ({ x: p.leftx, y: p.topy })
const flags = (s) => Array.from({ length: 8 }, (_, i) => s[i] === '1')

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
    /background="([^"]*Comment_Option_[AB][^"]*)"|background:url\(([^)]*Comment_Option_[AB][^)]*)\)|<div class="cmtopt\w*">([^<]*)|<img[^>]+src="([^"]*Comment_Mark_[^"]*\[[AB]\][^"]*)"|class="cmtEvnt\w*"[^>]*>([^<]*)/g,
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
    if (!metadata.has(obj)) metadata.set(obj, { anchors: [], jumps: [] })
    return metadata.get(obj)
  }
  const boardCalls = []
  let destination
  ctx.gotopage = (toPage, toAnchor) => {
    destination = { kind: 'gotopage', toPage, toAnchor }
  }
  ctx.gotolink = (toAnchor) => {
    destination = { kind: 'gotolink', toAnchor }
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
      if (name === 'HeaderBase') {
        const [, , route, routeC, routeE, dateC, dateE] = args
        info.header = { route, routeC, routeE, dateC, dateE }
      }
      if (name === 'Board') boardCalls.push({ y1: args[0], y2: args[1] })
      if (name === 'Link') info.ends = [args.at(-1), args[0]]
      if (name === 'Textbox_Quit') info.kind = 'quit'
      if (name === 'Textbox_Date') info.dateRole = args[3] === 'top' ? 'entry' : 'exit'
      if (name.endsWith('_C')) info.comment = readComment(args, obj.commentObj?.HTML)
      obj.addLink = (anchor) => info.anchors.push(anchor)
      obj.addTitle = (title) => {
        info.tooltip = title
      }
      obj.addClick = (callback) => {
        destination = undefined
        callback()
        if (!destination) throw Error('Unexpected page callback: ' + callback)
        info.jumps.push(destination)
      }
      return obj
    }
  }
  const filename = 'guidebook/Data/page' + page + '.js'
  new vm.Script(fs.readFileSync(filename, 'utf8'), { filename }).runInContext(ctx, {
    timeout: 5000,
  })
  const ids = new Map()
  const nodes = [],
    metadataNodes = []
  let header = ctx.hdft.header && meta(ctx.hdft.header).header
  const headerAnchors = ctx.hdft.header ? [...meta(ctx.hdft.header).anchors] : []
  ctx.box.forEach((row, r) =>
    row.forEach((obj, c) => {
      const id = 'p' + page + '_box_' + r + '_' + c
      const info = meta(obj)
      if (info.header) {
        header = info.header
        headerAnchors.push(...info.anchors)
        return
      }
      if (obj.title === 'Padding') return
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
        ...readMenu(String(obj.title ?? '')),
        dateRole: info.dateRole,
        legacyRect: rect,
        anchors: info.anchors,
        jumps: info.jumps,
        tooltip: info.tooltip,
        comment: info.comment,
        routeBadges: (obj.route || [])
          .slice(1)
          .map((b) => ({
            side: obj.route[0] === 'l' ? 'left' : 'right',
            label: b.title,
            effect: b.type,
          })),
      }
      if (!page || (page === 1 && r < 6)) metadataNodes.push(node)
      else nodes.push(node)
    }),
  )
  const wires = ctx.line
    .filter((l) => l.Points)
    .map((l) => {
      const info = meta(l)
      return {
        points: Array.from(l.Points, point),
        from: ids.get(info.ends[0]),
        to: ids.get(info.ends[1]),
        jumps: info.jumps,
        title: info.tooltip,
      }
    })
  const legendLines = Array.from(ctx.line)
    .filter((l) => !l.Points)
    .map((l) => ({ ...point(l), length: l.length, height: l.height }))
  const boards = boardCalls.map((b, i) => ({ boardId: 'p' + page + '_board_' + i, ...b }))
  return {
    page,
    legendLines,
    legendHeader: page === 1 ? meta(ctx.hdft.header).header : undefined,
    header,
    headerAnchors,
    nodes,
    metadataNodes,
    wires,
    boards,
  }
}
