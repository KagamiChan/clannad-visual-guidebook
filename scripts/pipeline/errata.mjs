import assert from 'node:assert/strict'

// Confirmed manuscript errata applied to the modern logical layer only. The
// original guidebook files stay untouched; every replacement is recorded under
// page.errata with its B identifier, source line and original/corrected text.
// B02 lights 64HIT/Spell/FakeGF directly and keeps Basketball/Graduation lit
// through the only Nagisa-route entry chain; Master/Impression/Baseball remain
// off because only ordinary dialogue changes, not event role or gate.
// B04/B10/B11 carry the arbitrated event-bit corrections.

const rules = [
  { id: 'B01', page: 1, find: 'Lenged', replace: 'Legend', count: 1, evidence: 'page1.js:5' },
  {
    id: 'B02',
    page: 2,
    node: 'p2_box_17_0',
    events: [
      {
        path: 'comment.events',
        from: [false, true, true, false, false, false, false, true],
        to: [true, true, true, true, true, false, false, true],
      },
      {
        path: 'comment.optionGroups[0].events',
        from: [false, true, true, false, false, false, false, true],
        to: [true, true, true, true, true, false, false, true],
      },
    ],
    evidence: 'page2.js:156–157; seen0415.ss:2015; seen7400.ss:670; seen2511.ss:983–1016',
  },
  {
    id: 'B02',
    page: 2,
    node: 'p2_box_17_0',
    find: '渚参与64HIT、有纪宁的咒语，有条件参与体育仓库事件、伪女友事件；秋生参与体育仓库事件',
    replace:
      '4月15日的相遇影响64HIT连击（该段由智代出招，并非渚攻击）与渚的伪女友候选资格；该相遇也是进入渚线的前置，因此3对3篮球、风子大师与AFTER STORY毕业典礼为路线前置关联（不表示渚本人在篮球中出场或决定毕业典礼出席）。渚参与有纪宁的咒语；有条件参与体育仓库事件、伪女友事件；秋生参与体育仓库事件',
    count: 2,
    evidence: 'page2.js:156–157; seen0415.ss:2015; seen7400.ss:670; seen2511.ss:983–1016',
  },
  {
    id: 'B03',
    page: 2,
    node: 'p2_box_11_0',
    find: '我也对此颇感兴趣',
    replace: '我对此也颇感兴趣',
    count: 1,
    evidence: 'page2.js:101,103,125',
  },
  {
    id: 'B05',
    page: 5,
    find: '春园',
    replace: '春原',
    count: 2,
    evidence: 'page5.js:12,24,36,49,55',
  },
  {
    id: 'B06',
    page: 6,
    node: 'p6_box_14_1',
    choices: [
      { text: '在校内闲逛', style: '+' },
      { text: '睡一觉', style: '+' },
      { text: '向她搭话', style: '-' },
    ],
    evidence: 'page6.js:136,138,147,159,171',
  },
  { id: 'B07', page: 6, node: 'p6_box_14_1', find: '进入进入', replace: '进入', count: 1, evidence: 'page6.js:136' },
  {
    id: 'B04',
    page: 3,
    node: 'p3_box_19_0',
    events: [
      { path: 'comment.events', from: [false, false, false, false, false, false, true, false], to: [false, false, false, false, false, true, false, false] },
      { path: 'comment.optionGroups[0].events', from: [false, false, false, false, false, false, true, false], to: [false, false, false, false, false, true, false, false] },
    ],
    evidence: 'page3.js:137-138; page2.js:54-55',
  },
  {
    id: 'B10',
    page: 13,
    node: 'p13_box_3_0',
    events: [
      { path: 'comment.events', from: [false, false, true, false, false, false, false, false], to: [false, false, false, true, false, false, false, false] },
      { path: 'comment.optionGroups[0].events', from: [false, false, true, false, false, false, false, false], to: [false, false, false, true, false, false, false, false] },
    ],
    evidence: 'page13.js:34-35; page39.js:68,78-104',
  },
  {
    id: 'B11',
    page: 18,
    node: 'p18_box_14_0',
    events: [
      { path: 'comment.optionGroups[0].events', from: [false, false, false, true, false, false, false, false], to: [false, true, false, true, false, false, false, false] },
    ],
    evidence: 'page18.js:107; page33.js:163-186; page39.js:40-66',
  },
  {
    id: 'B08',
    page: 7,
    node: 'p7_box_1_0',
    find: '14日，春原挑战智代（四回目）',
    replace: '17日，春原挑战智代（四回目）',
    count: 1,
    evidence: 'page7.js:12; page5.js:2,50,55; page39.js:122',
  },
  {
    id: 'B09',
    page: 11,
    node: 'p11_box_4_0',
    find: '如果您要进入有纪宁线',
    replace: '，如果您要进入有纪宁线',
    count: 1,
    evidence: 'page11.js:37',
  },
  { id: 'B12', page: 18, find: 'April 23th', replace: 'April 23rd', count: 1, evidence: 'page18.js:2' },
  { id: 'B13', page: 19, node: 'p19_box_15_0', find: '在看一会儿', replace: '再看一会儿', count: 1, evidence: 'page19.js:129' },
  { id: 'B14', page: 19, find: 'April 23th', replace: 'April 23rd', count: 1, evidence: 'page19.js:2' },
  { id: 'B15', page: 20, node: 'p20_box_5_1', find: '在继续谈话', replace: '再继续谈话', count: 1, evidence: 'page20.js:49' },
  { id: 'B16', page: 20, find: 'April 23th', replace: 'April 23rd', count: 1, evidence: 'page20.js:2' },
  { id: 'B17', page: 23, node: 'p23_box_4_0', find: '在看一会儿', replace: '再看一会儿', count: 1, evidence: 'page23.js:30' },
  { id: 'B19', page: 27, find: 'April 25st', replace: 'April 25th', count: 1, evidence: 'page27.js:2' },
  {
    id: 'B20',
    page: 29,
    node: 'p29_box_3_0',
    find: '6日，希望和智代的快乐能持续下去',
    replace: '5日，希望和智代的快乐能持续下去',
    count: 1,
    evidence: 'page29.js:30; page28.js:91,95',
  },
  { id: 'B21', page: 37, find: '野芳', replace: '芳野', count: 1, evidence: 'page37.js:66' },
  { id: 'B22', page: 38, find: '野芳', replace: '芳野', count: 2, evidence: 'page38.js:34,46' },
  {
    id: 'B23',
    page: 39,
    node: 'p39_box_13_1',
    find: '17日，春原挑战智代（四回目',
    replace: '17日，春原挑战智代（四回目）',
    count: 1,
    evidence: 'page39.js:125',
  },
  { id: 'B24', page: 41, find: 'ENDDING', replace: 'ENDING', count: 3, evidence: 'page41.js:76,99,132' },
  { id: 'B25', page: 42, find: 'ENDDING', replace: 'ENDING', count: 3, evidence: 'page42.js:60,153,160' },
  { id: 'B26', page: 43, find: 'ENDDING', replace: 'ENDING', count: 1, evidence: 'page43.js:61' },
  { id: 'B27', page: 44, node: 'p44_box_6_0', find: '4月27日', replace: '4月29日', count: 1, evidence: 'page44.js:48 vs :53' },
  {
    id: 'B28',
    page: 49,
    find: '23日，风子陷入幻想（四）',
    replace: '24日，风子陷入幻想（四）',
    count: 2,
    evidence: 'page49.js:31,85,136; page21.js:2,207; page50.js:18',
  },
  {
    id: 'B29',
    page: 50,
    find: '风子大师（二）',
    replace: '风子大师（三）',
    count: 1,
    evidence: 'page49.js:2; page50.js:2,16,95,176',
  },
  { id: 'B29', page: 50, find: 'Fuuko Master~Part 2', replace: 'Fuuko Master~Part 3', count: 1, evidence: 'page49.js:2; page50.js:2' },
  { id: 'B30', page: 53, find: '5月1日～5月10日', replace: '4月29日～4月30日', count: 1, evidence: 'page53.js:2; page54.js:2' },
  { id: 'B30', page: 53, find: 'May 1st~May 10th', replace: 'April 29th~April 30th', count: 1, evidence: 'page53.js:2' },
  {
    id: 'B31',
    page: 53,
    node: 'p53_box_20_0',
    find: '在29日的分支',
    replace: '在28日的分支',
    count: 1,
    evidence: 'page53.js:174; page52.js:2,62',
  },
  { id: 'B32', page: 57, find: '3对3篮球赛(三)', replace: '3对3篮球赛(二)', count: 1, evidence: 'page57.js:2; page58.js:2' },
  { id: 'B32', page: 57, find: 'Part3', replace: 'Part2', count: 1, evidence: 'page57.js:2' },
  { id: 'B33', page: 61, find: '春园', replace: '春原', count: 1, evidence: 'page61.js:36,86' },
  { id: 'B34', page: 66, find: '反映', replace: '反应', count: 1, evidence: 'page66.js:8; page65.js:22' },
]

function replaceStrings(value, find, replacement, path, hits) {
  if (typeof value === 'string') {
    const count = value.split(find).length - 1
    if (!count) return value
    hits.push({ path, original: find, corrected: replacement, count })
    return value.split(find).join(replacement)
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      value[index] = replaceStrings(item, find, replacement, `${path}[${index}]`, hits)
    })
    return value
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      value[key] = replaceStrings(value[key], find, replacement, path ? `${path}.${key}` : key, hits)
    }
  }
  return value
}

function pathKeys(path) {
  return path.split('.').flatMap((segment) => segment.split(/[\[\]]/).filter(Boolean))
}

function resolvePath(object, path) {
  return pathKeys(path).reduce((value, key) => value?.[key], object)
}

function assignPath(object, path, value) {
  const keys = pathKeys(path)
  const target = keys.slice(0, -1).reduce((current, key) => current[key], object)
  target[keys.at(-1)] = value
}

export function applyErrata(page) {
  page.errata = []
  for (const rule of rules.filter((item) => item.page === page.page)) {
    if (rule.events) {
      const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === rule.node)
      assert.ok(node, 'Errata event node missing: ' + rule.id)
      for (const patch of rule.events) {
        const current = resolvePath(node, patch.path)
        assert.deepEqual(current, patch.from, 'Errata event bits changed: ' + rule.id)
        assignPath(node, patch.path, patch.to.slice())
        page.errata.push({
          id: rule.id,
          page: page.page,
          nodeId: node.id,
          path: patch.path,
          original: patch.from.map((bit) => (bit ? 1 : 0)).join(''),
          corrected: patch.to.map((bit) => (bit ? 1 : 0)).join(''),
          evidence: rule.evidence,
        })
      }
      continue
    }
    if (rule.choices) {
      const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === rule.node)
      assert.ok(node?.comment?.optionGroups?.[0], 'Errata target missing: ' + rule.id)
      const choices = node.comment.optionGroups[0].choices
      assert.deepEqual(
        choices.map((choice) => [choice.text, choice.style]),
        [
          ['在校内闲逛', '+'],
          ['向她搭话', '+'],
          ['睡一觉', '-'],
        ],
        'Errata choice row changed: ' + rule.id,
      )
      const corrected = rule.choices.map((choice, index) => ({
        ...choices[index],
        text: choice.text,
        style: choice.style,
      }))
      node.comment.optionGroups[0].choices = corrected
      page.errata.push({
        id: rule.id,
        page: page.page,
        nodeId: node.id,
        path: 'comment.optionGroups[0].choices',
        original: choices
          .map((choice) => (choice.style || '') + choice.text)
          .join(' | '),
        corrected: corrected.map((choice) => choice.style + choice.text).join(' | '),
        evidence: rule.evidence,
      })
      continue
    }
    const hits = []
    if (rule.node) {
      const node = [...page.metadataNodes, ...page.nodes].find((item) => item.id === rule.node)
      assert.ok(node, 'Errata node missing: ' + rule.id)
      replaceStrings(node, rule.find, rule.replace, '', hits)
    } else {
      replaceStrings(page, rule.find, rule.replace, '', hits)
    }
    const total = hits.reduce((sum, hit) => sum + hit.count, 0)
    assert.equal(total, rule.count, 'Errata occurrence count changed: ' + rule.id + ' ' + rule.find)
    for (const hit of hits)
      page.errata.push({
        id: rule.id,
        page: page.page,
        nodeId: rule.node,
        path: hit.path,
        original: hit.original,
        corrected: hit.corrected,
        count: hit.count,
        evidence: rule.evidence,
      })
  }
  return page.errata
}

