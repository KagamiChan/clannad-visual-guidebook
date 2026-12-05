const publicDays = [
  [1],
  [2],
  [3, 4],
  [5, 6],
  [7, 8, 9],
  [10, 11],
  [12],
  [13, 14],
  [15, 16, 17],
  [18, 19, 20],
  [21, 22],
  [23],
]
const characterPages = {
  misae: [26],
  tomoyo: [27, 28, 29],
  yukine: [31],
  fujibayashi: [34, 35, 36],
  kappei: [37],
  sunohara: [38],
  kotomi: [40, 41, 42],
  fuuko: [43, 44, 45, 46],
  nagisa: [51, 52, 53, 54, 55],
  gunfight: [59, 60, 61],
}
const eventPages = [[24], [25], [30], [32], [33], [39], [47], [48, 49, 50], [56, 57, 58]]
const afterStory = [[62], [63], [64, 65, 66], [67], [68]]
// Page groups from the retired /day/:dayKey app, kept only so old public links
// can be resolved to a route section instead of falling back to the prologue.
const legacyDayPages = {
  '04-14': [1],
  '04-15': [1, 2],
  '04-16': [2, 3],
  '04-17': [4, 5],
  '04-18': [6, 7, 9],
  '04-19': [8, 10, 11],
  '04-20': [10, 12, 40],
  '04-21': [12, 13, 14, 26, 40],
  '04-22': [13, 15, 16, 17],
  '04-23': [15, 18, 19, 40],
  '04-24': [20, 21, 22, 31, 38],
  '04-25': [21, 23, 27, 34, 37, 40, 41, 59],
  '04-26': [23, 27, 34, 43, 51, 59, 60],
  '04-27': [43, 44, 51, 60],
  '04-28': [34, 43, 44, 51, 52, 60, 61],
  '04-29': [41, 44, 52, 53, 61],
  '04-30': [41, 44, 53],
  '05-01': [34, 53, 54],
  '05-02': [27, 44, 45, 54],
  '05-03': [27, 28, 34, 35, 41, 45],
  '05-04': [28, 35, 41],
  '05-05': [28, 35, 41, 42, 54, 62],
  '05-06': [28, 29, 54, 62],
  '05-07': [35, 36],
  '05-08': [42],
  '05-09': [62],
  '05-10': [54],
  '05-11': [29, 45, 54, 55],
  '05-12': [62, 63],
  '05-13': [63],
  '05-16': [63],
}
const indexText = (value) =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? Object.values(value).map(indexText).filter(Boolean).join(' ')
      : ''
const kindLabels = {
  date: '日期',
  selection: '剧情分支',
  condition: '条件',
  option: '选项',
  block: '区块',
  quit: '终点',
  jump: '跳转',
  title_badge: '事件',
  aside: '旁注',
}

// Section titles are either a single date ("4月21日"), a closed range
// ("4月20日～4月23日", "4月25日～5月2日") or a range with an open side
// ("序章～4月14日", "4月24日～有纪宁"). Compare as MMDD so ranges work across
// months.
function titleRange(title) {
  const dates = [...title.matchAll(/(\d{1,2})月(\d{1,2})日/g)].map((m) => ({
    value: Number(m[1]) * 100 + Number(m[2]),
    index: m.index,
  }))
  if (!dates.length) return null
  if (dates.length >= 2)
    return {
      start: Math.min(dates[0].value, dates[1].value),
      end: Math.max(dates[0].value, dates[1].value),
    }
  const separator = title.search(/[～~]/)
  if (separator < 0) return { start: dates[0].value, end: dates[0].value }
  return dates[0].index < separator
    ? { start: dates[0].value, end: Infinity }
    : { start: 0, end: dates[0].value }
}
function coversDay(title, value) {
  const range = titleRange(title)
  return !!range && value >= range.start && value <= range.end
}

export function assemble(pages) {
  const sections = [],
    routes = [],
    pageIndex = {},
    anchorIndex = {},
    searchIndex = []
  function add(route, label, groups) {
    const branch = { id: route, label, sections: [] }
    routes.push(branch)
    for (const group of groups) {
      const p = pages[group[0]],
        title = group.length > 1 ? p.header.dateC.replace(/（一）$|\(一\)$/, '') : p.header.dateC
      const sectionId = route + '/' + group[0]
      const section = {
        sectionId,
        route,
        title,
        subtitle: p.header.dateE,
        sourcePages: group,
        nodes: [],
        edges: [],
        subgraphs: [],
        externalJumps: [],
      }
      sections.push(section)
      branch.sections.push({ sectionId, title, sourcePages: group })
      for (const i of group) {
        if (pageIndex[i]) throw Error('Page assigned twice: ' + i)
        pageIndex[i] = sectionId
        const source = pages[i]
        for (const name of source.headerAnchors)
          anchorIndex[name] = { sectionId, nodeId: source.nodes[0].id, page: i }
        for (const { legacyRect, ...n } of source.nodes) {
          for (const name of n.anchors) {
            if (anchorIndex[name]) throw Error('Duplicate anchor ' + name)
            anchorIndex[name] = { sectionId, nodeId: n.id, page: i }
          }
          if (n.kind === 'aside') continue
          section.nodes.push({
            ...n,
            page: i,
            jumps: n.jumps.filter((jump) => !jump.disabled).map((j) => ({ ...j })),
          })
          searchIndex.push({
            sectionId,
            nodeId: n.id,
            text: n.text,
            keywords: [
              label,
              title,
              ...group.map((page) => pages[page].header.dateE),
              kindLabels[n.kind],
              n.text,
              n.originalText,
              n.override?.reason,
              n.override?.source,
              n.tooltip,
              indexText(n.comment),
              ...(n.asideNotes || []),
              ...n.routeBadges.map((b) => b.label),
            ]
              .filter(Boolean)
              .join(' '),
          })
        }
        section.edges.push(...source.edges.map(({ legacySegments, ...e }) => e))
        for (const b of source.boards) {
          const members = source.nodes.filter((n) => n.boardId === b.boardId)
          const label = members.find((n) => n.kind === 'block' && n.attachedTo)
          section.subgraphs.push({
            ...b,
            label: label?.text,
            anchor: label?.anchors[0],
            members: members.map((n) => n.id),
          })
        }
      }
    }
  }
  add('public', '公共路线', publicDays)
  for (const [route, ids] of Object.entries(characterPages))
    add(
      route,
      pages[ids[0]].header.routeC,
      ids.map((i) => [i]),
    )
  add('events', '特殊事件', eventPages)
  add('after-story', 'AFTER STORY', afterStory)
  for (const s of sections) {
    for (const n of s.nodes)
      for (const j of n.jumps) {
        const p = j.toPage ?? n.page
        const target = j.toAnchor
          ? anchorIndex[j.toAnchor]
          : { sectionId: pageIndex[p], nodeId: pages[p]?.nodes[0]?.id, page: p }
        if (!target?.sectionId || target.page !== p)
          throw Error('Jump target missing after validation: ' + n.id)
        Object.assign(j, { target, internal: target.sectionId === s.sectionId })
        if (!j.internal) s.externalJumps.push({ from: n.id, ...j })
      }
    for (const b of s.subgraphs)
      b.entries = s.nodes
        .filter((n) => n.jumps.some((j) => b.anchor && j.toAnchor === b.anchor))
        .map((n) => n.id)
    for (const p of s.sourcePages)
      for (const c of pages[p].continuations.filter((c) => c.direction === 'out')) {
        const partner = pages[c.targetPage].continuations.find(
          (k) => k.direction === 'in' && k.targetPage === p,
        )
        if (
          !partner ||
          !s.sourcePages.includes(c.targetPage) ||
          !partner.connectedNodeIds.length ||
          !c.connectedNodeIds.length
        )
          throw Error('Unpaired continuation ' + p)
        for (const from of c.connectedNodeIds)
          for (const to of partner.connectedNodeIds)
            s.edges.push({ id: from + '-' + to, from, to, source: 'continuation' })
      }
  }
  anchorIndex.p1_header = {
    sectionId: 'manual',
    nodeId: pages[1].metadataNodes.find((n) => n.kind === 'text')?.id ?? 'manual',
    page: 1,
  }
  const contentsEntries = pages[0].metadataNodes.filter((n) => n.jumps.length)
  const legendText = pages[1].metadataNodes.filter((n) => n.kind === 'text')
  const legendComments = pages[1].metadataNodes.filter((n) => n.comment)
  const credits = pages[0].metadataNodes.at(-1)
  // One search document per element the manual actually renders, so every hit
  // can be scrolled into view (no blank or unreachable results).
  const manualIndex = [
    {
      sectionId: 'manual',
      nodeId: 'manual',
      text: '使用指南与原版目录',
      keywords: '使用指南 原版目录 图例 图例说明 说明 原版攻略 目录',
    },
    ...contentsEntries.map((n) => ({
      sectionId: 'manual',
      nodeId: n.id,
      text: n.labelC || n.text,
      keywords: [
        n.labelC,
        n.labelE,
        n.pageNumber,
        n.text,
        ...n.jumps.flatMap((j) => [j.toAnchor, j.kind === 'gotopage' ? '第' + j.toPage + '页' : '']),
      ]
        .filter(Boolean)
        .join(' '),
    })),
    ...legendText.map((n) => ({
      sectionId: 'manual',
      nodeId: n.id,
      text: n.text,
      keywords: n.text,
    })),
    ...legendComments.map((n) => ({
      sectionId: 'manual',
      nodeId: n.id,
      text: '图例示例注释 ' + n.comment.number,
      keywords: [
        '图例示例注释',
        n.comment.number,
        n.comment.title,
        indexText(n.comment),
        n.text,
      ]
        .filter(Boolean)
        .join(' '),
    })),
    ...(credits
      ? [
          {
            sectionId: 'manual',
            nodeId: credits.id,
            text: '制作人员与版权',
            keywords: '制作人员 版权 初版发行 ' + (credits.credits ?? credits.text),
          },
        ]
      : []),
  ]
  const routeOrder = new Map(routes.map((route, index) => [route.id, index]))
  const sectionById = new Map(sections.map((section) => [section.sectionId, section]))
  const pageEntry = {}
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index]
    pageEntry[index] = (page.metadataNodes[0] ?? page.nodes[0])?.id ?? null
  }
  const legacyDays = {}
  for (const [key, pageList] of Object.entries(legacyDayPages)) {
    const [month, day] = key.split('-').map(Number)
    const label = month + '月' + day + '日'
    const dateValue = month * 100 + day
    const candidates = [...new Set(pageList.map((page) => pageIndex[page]).filter(Boolean))]
    // Keep every route the retired index listed for this day. Order:
    // explicit date hit, then a section whose range covers the date, then
    // public route, catalog order and first page.
    const rank = new Map(
      candidates.map((id) => {
        const section = sectionById.get(id)
        return [
          id,
          {
            explicit: Number(!section.title.includes(label)),
            covers: Number(!coversDay(section.title, dateValue)),
          },
        ]
      }),
    )
    candidates.sort((a, b) => {
      const sa = sectionById.get(a),
        sb = sectionById.get(b)
      return (
        rank.get(a).explicit - rank.get(b).explicit ||
        rank.get(a).covers - rank.get(b).covers ||
        Number(sa.route !== 'public') - Number(sb.route !== 'public') ||
        routeOrder.get(sa.route) - routeOrder.get(sb.route) ||
        sa.sourcePages[0] - sb.sourcePages[0]
      )
    })
    legacyDays[key] = { label, candidates }
  }
  return {
    manifest: {
      routes,
      pageIndex,
      pageEntry,
      anchorIndex,
      searchIndex: [...searchIndex, ...manualIndex],
      legacyDays,
      legendHeader: pages[1].legendHeader,
      contents: pages[0].metadataNodes,
      legend: pages[1].metadataNodes,
    },
    sections,
  }
}
