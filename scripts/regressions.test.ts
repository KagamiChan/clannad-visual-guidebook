import { crossing } from './geometry.ts'
import { hasRemainingCommentBody } from '../web/src/option-events.ts'
import { displayKinds, presentChapter } from '../web/src/presentation.ts'
import { renderChapterMarkdown } from '../web/src/chapter-markdown.ts'
import { getEndingMeta, isSpoilerMaskedTitle, maskNodeTitle } from '../web/src/ending-meta.ts'
import { languageFromPrefix } from '../web/src/language.ts'
import type { ChapterContent } from '../web/src/chapter-types.ts'
import { computeLayout, defaultCardContent, measureCardHeight, isDrawnEdge } from '../web/src/layout.ts'
import { liveChoiceNodes, localizeMenus, localizeSection, menuHasVisibleDetails } from '../web/src/localize-guide.ts'
import { visitedCount } from '../web/src/progress.ts'
import { boundMenus, type MenuTable } from '../web/src/menu-table.ts'
import type { NeutralSection, Section } from '../web/src/types.ts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  resolveChoiceLabel,
  resolveChoiceRefText,
  resolveCommentTitle,
  resolveNodeLabel,
} from '../web/src/choice-ref.ts'
import { parseSelectTemplate, selectSegmentText } from '../web/src/comment-template.ts'
import { createSearcher } from '../web/src/search-match.ts'
import { searchLocales, type SearchDoc, type SearchIndex } from '../web/src/search-types.ts'
import { generateSearchIndexes, serializeSearchIndex, validateSearchAliases } from './generate-search.ts'
import {
  checkManualRequiredFields,
  checkRouteRequiredFields,
  type Check,
  type ManualFields,
  type RouteFields,
} from './validate-fields.ts'

test('shared physical menu outcomes do not replace occurrence-specific navigation', () => {
  const shared: MenuTable = {
    menus: {
      '1004:275': {
        scene: '1004',
        menuLine: 275,
        choices: [
          { serial: '00000010', index: 0, outcome: { kind: 'retry', textId: 'retry' } },
          { serial: '00000020', index: 1 },
        ],
      },
    },
    bindings: [
      { scriptMenuId: '1004:275', parentId: 'first', role: 'live-choice', choiceNodes: ['a', 'b'] },
      { scriptMenuId: '1004:275', parentId: 'second', role: 'live-choice', choiceNodes: ['c', 'd'] },
    ],
    nodes: {},
  }
  const [first, second] = boundMenus(shared)
  assert.deepEqual(first.choices.map((choice) => choice.nodeId), ['a', 'b'])
  assert.deepEqual(second.choices.map((choice) => choice.nodeId), ['c', 'd'])
  assert.deepEqual(first.choices[0].outcome, { kind: 'retry', textId: 'retry' })
  assert.deepEqual(second.choices[0].outcome, first.choices[0].outcome)
  shared.bindings[1].choiceNodes[0] = null
  const [unchanged, changed] = boundMenus(shared)
  assert.equal(unchanged.choices[0].nodeId, 'a')
  assert.equal(changed.choices[0].nodeId, null)
  assert.deepEqual(changed.choices[0].outcome, unchanged.choices[0].outcome)
})

test('visited count deduplicates guide cards and ignores stale and non-card progress', () => {
  const progress = ['p1_box_0_0', '光玉 1', 'Master', 'unknown_0010', 'apr14_10',
    'apr14_0010', 'apr14_0010', 'after_story_0010', 'apr14_0015']
  const index = new Map([['apr14_0010', true], ['after_story_0010', true]])
  assert.equal(visitedCount(progress, index), 2)
  assert.equal(visitedCount(progress, new Map()), 3)
})

function collect(run: (check: Check) => void): string[] {
  const failures: string[] = []
  run((condition, message) => {
    if (!condition) failures.push(message)
  })
  return failures
}

function validManual(): ManualFields {
  return {
    header: { dateId: 'manual.header.date' },
    contents: [{ id: 'manual_0010', labelId: 'manual.contents.label', jumps: [] }],
    legendText: [{ id: 'legend', textId: 'manual.legend.text' }],
    legendComments: [
      { id: 'comment', textId: 'manual.comment.text', comment: { number: '0' } },
    ],
    credits: { textId: 'manual.credits.text' },
  }
}

function validRoutes(): RouteFields[] {
  return [
    {
      id: 'public',
      labelId: 'route.public.label',
      sections: [{ sectionId: 'public/apr-14' }],
    },
  ]
}

function manualEntries(manual: ManualFields, field: 'contents' | 'legendText' | 'legendComments') {
  return manual[field] as Array<Record<string, unknown>>
}

test('required manual and route fields accept complete synthetic data', () => {
  const failures = collect((check) => {
    checkManualRequiredFields(validManual(), check)
    checkRouteRequiredFields(validRoutes(), check)
  })
  assert.deepEqual(failures, [])
})

const manualCases: Array<[string, (manual: ManualFields) => void]> = [
  ['manual.contents missing', (manual) => delete manual.contents],
  ['manual content labelId missing', (manual) => delete manualEntries(manual, 'contents')[0]!.labelId],
  ['manual content jumps missing', (manual) => delete manualEntries(manual, 'contents')[0]!.jumps],
  ['manual legend textId missing', (manual) => delete manualEntries(manual, 'legendText')[0]!.textId],
  [
    'manual legend comment missing',
    (manual) => delete manualEntries(manual, 'legendComments')[0]!.comment,
  ],
  [
    'manual legend comment textId missing',
    (manual) => delete manualEntries(manual, 'legendComments')[0]!.textId,
  ],
  ['manual credits textId missing', (manual) => void (manual.credits = {})],
]

for (const [name, mutate] of manualCases)
  test(`required manual fields reject ${name}`, () => {
    const manual = validManual()
    mutate(manual)
    assert.notDeepEqual(collect((check) => checkManualRequiredFields(manual, check)), [])
  })

const routeCases: Array<[string, (routes: RouteFields[]) => void]> = [
  [
    'section titleId still present',
    (routes) => {
      ;(routes[0]!.sections as Array<Record<string, unknown>>)[0]!.titleId =
        'section.public/apr-14.title'
    },
  ],
]

for (const [name, mutate] of routeCases)
  test(`required route fields reject ${name}`, () => {
    const routes = validRoutes()
    mutate(routes)
    assert.notDeepEqual(collect((check) => checkRouteRequiredFields(routes, check)), [])
  })

const index = new Map([
  ['apr24_0800', { text: '抱住她' }],
  // The branch's own node-index entry deliberately lags behind.
  ['apr26_0030', { text: '紧紧抱住她' }],
])

test('linked card resolves the canonical target, not its own stale entry', () => {
  assert.equal(
    resolveChoiceRefText(index, {
      choiceRef: { sectionId: 'public/apr-24', nodeId: 'apr24_0800' },
    }),
    '抱住她',
  )
})

test('missing choiceRef target never falls back to a stale branch copy', () => {
  assert.equal(
    resolveChoiceRefText(index, {
      choiceRef: { sectionId: 'public/apr-24', nodeId: 'missing' },
    }),
    undefined,
  )
})

test('ordinary nodes keep their section-local text', () => {
  assert.equal(resolveChoiceRefText(index, {}), undefined)
})

test('linked choice-path chips and select refs resolve the canonical node label', () => {
  assert.equal(
    resolveNodeLabel(index, { sectionId: 'public/apr-24', nodeId: 'apr24_0800' }),
    '抱住她',
  )
  assert.equal(resolveNodeLabel(index, { sectionId: 'public/apr-24', nodeId: 'missing' }), undefined)
  assert.equal(resolveNodeLabel(index, undefined), undefined)
})

test('comment templates resolve placeholders, emphasis tags and route refs', () => {
  const refs = [
    { kind: 'node' as const, sectionId: 'public/apr-24', nodeId: 'apr24_0800', color: 'red' as const },
    { kind: 'route' as const, routeId: 'nagisa', effect: 'enter' as const, color: 'blue' as const },
  ]
  const segments = parseSelectTemplate(
    'Choose {0}; <blue>or</blue> {1}.',
    refs,
    (ref) => (ref.kind === 'node' ? resolveNodeLabel(index, ref)! : '渚线进入'),
  )
  assert.deepEqual(segments, [
    { kind: 'text', text: 'Choose ' },
    {
      kind: 'ref',
      color: 'red',
      text: '抱住她',
      ref: { kind: 'node', sectionId: 'public/apr-24', nodeId: 'apr24_0800' },
    },
    { kind: 'text', text: '; ' },
    { kind: 'emphasis', color: 'blue', text: 'or' },
    { kind: 'text', text: ' ' },
    {
      kind: 'ref',
      color: 'blue',
      text: '渚线进入',
      ref: { kind: 'route', routeId: 'nagisa' },
    },
    { kind: 'text', text: '.' },
  ])
  assert.equal(selectSegmentText(segments), 'Choose 抱住她; or 渚线进入.')
})

type NodeIndexEntry = { sectionId: string; text: string }

const numberedEndingPattern = /(?:bad ending|game over|バッドエンド)\s+\d+$/i

function readLocale<T>(lang: string, file: string): T {
  return JSON.parse(
    fs.readFileSync(new URL(`../data/locales/${lang}/${file}`, import.meta.url), 'utf8'),
  ) as T
}

type CommentSelectRef =
  | { kind: 'node'; sectionId: string; nodeId: string }
  | { kind: 'route'; routeId: string }

type TemplateSection = {
  sectionId: string
  nodes: {
    id: string
    comment?: { selectId?: string; selectRefs?: CommentSelectRef[] }
  }[]
}

const searchIndexes = generateSearchIndexes()
const searchers = {
  zh: createSearcher(searchIndexes.zh),
  en: createSearcher(searchIndexes.en),
  ja: createSearcher(searchIndexes.ja),
}

function searchableCopy(doc: SearchDoc): string {
  return [doc.text, ...(doc.fields ?? []).map(field => field.text)].join('\n')
}

test('Steam exits and final-shot lineups keep distinct destinations and indexed hints', () => {
  const table: MenuTable = JSON.parse(fs.readFileSync(new URL('../data/menus.json', import.meta.url), 'utf8'))
  const section: TemplateSection = JSON.parse(fs.readFileSync(new URL('../data/sections/nagisa.json', import.meta.url), 'utf8'))
  const hint = section.nodes.find(node => node.id === 'nagisa_1600')!.comment!
  for (const lang of searchLocales) {
    const index = readLocale<Record<string, NodeIndexEntry>>(lang, 'node-index.json')
    const values = readLocale<{ values: Record<string, string> }>(lang, 'menus.json').values
    const { menus } = localizeMenus(table, values, new Map(Object.entries(index)))
    const exits = menus.flatMap(menu => menu.choices.filter(c => c.outcome?.kind === 'exit').map(c => c.nodeId))
    assert.deepEqual(exits, ['fuuko_0220', 'fuuko_0540'])
    const variants = menus.find(menu => menu.parentId === 'nagisa_1630')!.variants!
    assert.equal(variants.length, 5)
    for (const variant of variants) {
      assert.deepEqual(variant.choices.map(choice => choice.nodeId), variant.active
        ? ['nagisa_1640', 'nagisa_1650'] : ['nagisa_1660', 'nagisa_1720'])
    }
    const copy = readLocale<{ values: Record<string, string> }>(lang, 'sections/nagisa.json').values
    const text = copy[hint.selectId!].replace(/\{(\d+)\}/g, (_, i) => {
      const ref = hint.selectRefs![Number(i)]
      assert.equal(ref.kind, 'node')
      return index[ref.nodeId].text
    })
    const first = text.indexOf(index.nagisa_1640.text)
    assert.ok(first >= 0 && text.indexOf(index.nagisa_1650.text) > first)
    assert.doesNotMatch(text, /\?\./)
  }
})

test('all bound menus show choices and shared conditions are searchable in each locale', () => {
  const table: MenuTable = JSON.parse(fs.readFileSync(new URL('../data/menus.json', import.meta.url), 'utf8'))
  for (const lang of searchLocales) {
    const index = readLocale<Record<string, NodeIndexEntry>>(lang, 'node-index.json')
    const values = readLocale<{ values: Record<string, string> }>(lang, 'menus.json').values
    const { menus } = localizeMenus(table, values, new Map(Object.entries(index)))
    const visible = menus.filter(menuHasVisibleDetails)
    const live = visible.filter(menu => menu.role === 'live-choice')
    assert.equal(new Set(live.map(menu => menu.parentId)).size, 296)
    assert.equal(visible.length - live.length, 95)
    const docs = new Map(searchIndexes[lang].docs.map(doc => [doc.nodeId, doc]))
    for (const menu of live) {
      const key = table.menus[menu.scriptMenuId].promptId
      if (!key) continue
      assert.ok(menu.prompt && menu.prompt === values[key])
      assert.doesNotMatch(menu.prompt, /[\r\n�]/)
    }
    for (const id of ['apr23_0570', 'apr24_0490']) {
      const copy = searchableCopy(docs.get(id)!)
      assert.ok(copy.includes(index.apr22_0440.text))
      assert.doesNotMatch(copy, /\{\d+\}|<\/?(?:blue|red)>/)
      if (lang === 'ja') assert.match(copy, /どちらのルートにも入っていない/)
    }
  }
})

test('search indexes comment templates expanded through node and route refs', () => {
  const safeFile = (file: string): string => file.replaceAll('\\', '/')
  const sectionFiles = fs
    .readdirSync(new URL('../data/sections', import.meta.url), {
      recursive: true,
      encoding: 'utf8',
    })
    .filter((file) => file.endsWith('.json'))
  for (const lang of searchLocales) {
    const nodeIndex = readLocale<Record<string, NodeIndexEntry>>(lang, 'node-index.json')
    const core = readLocale<{ values: Record<string, string> }>(lang, 'core.json').values
    const docs = searchIndexes[lang].docs
    const byNode = new Map(docs.map((doc) => [doc.sectionId + '/' + doc.nodeId, doc]))
    const routeText = (routeId: string): string =>
      (core.ui_route_enter ?? '{route}').replace(
        '{route}',
        core['route.' + routeId + '.title'] ?? core['route.' + routeId + '.label'] ?? routeId,
      )
    for (const file of sectionFiles) {
      const section = JSON.parse(
        fs.readFileSync(new URL('../data/sections/' + safeFile(file), import.meta.url), 'utf8'),
      ) as TemplateSection
      for (const node of section.nodes) {
        const comment = node.comment
        if (!comment || (!comment.selectId && !comment.selectRefs?.length)) continue
        const doc = byNode.get(section.sectionId + '/' + node.id)
        assert.ok(doc, `${lang} search doc missing ${section.sectionId}/${node.id}`)
        assert.doesNotMatch(
          searchableCopy(doc),
          /\{\d+\}|<\/?(?:blue|red)>/,
          `${lang} search doc ${section.sectionId}/${node.id} keeps template markup`,
        )
        for (const ref of comment.selectRefs ?? []) {
          const expected =
            ref.kind === 'node' ? nodeIndex[ref.nodeId]?.text : routeText(ref.routeId)
          assert.ok(
            expected,
            `${lang} ${section.sectionId}/${node.id} cannot resolve ${ref.kind} ref`,
          )
          assert.ok(
            searchableCopy(doc).includes(expected),
            `${lang} search doc ${section.sectionId}/${node.id} misses resolved text ${expected}`,
          )
        }
      }
    }
  }
})

test('search keeps the caution copy and resolved reference text', () => {
  const expectations = [
    { lang: 'zh', query: '纪录仍然保存' },
    { lang: 'en', query: 'record carries over' },
    { lang: 'ja', query: '記録は初めから' },
  ] as const
  for (const { lang, query } of expectations) {
    const hit = searchers[lang](query).find(
      (doc) => doc.sectionId === 'public/apr-18' && doc.nodeId === 'apr18_0080',
    )
    assert.ok(hit, `${lang} "${query}" should find public/apr-18/apr18_0080`)
  }
})

test('April 25 Fuko Master search results retain the caller section', () => {
  for (const lang of searchLocales) {
    const { docs } = searchIndexes[lang]
    for (const [id, section] of [['apr25_0180', 'public/apr-25'], ['kappei_0090', 'kappei']]) {
      assert.deepEqual(docs.filter((doc) => doc.nodeId === id).map((doc) => doc.sectionId), [section])
    }
  }
})

test('search restores successor labels and keeps the index envelope', () => {
  const index = searchIndexes.en
  assert.equal(index.schemaVersion, 3)
  assert.equal(index.lang, 'en')
  const branch = index.docs.find((doc) => doc.nodeId === 'after_story_0040')
  assert.ok(branch, 'after-story/after_story_0040 search doc exists')
  for (const text of ['calm down', '让自己平静下来', '不被发现就没问题']) {
    assert.ok(searchableCopy(branch).toLowerCase().includes(text), `after_story_0040 keeps ${text}`)
  }
  for (const legacy of ['自己冷静下来', '不暴露就没关系']) {
    assert.ok(!searchableCopy(branch).includes(legacy), 'successor labels follow the current public choices')
  }
  const p7 = index.docs.find((doc) => doc.nodeId === 'apr18_0080')
  assert.ok(p7)
  for (const text of ['Dodge', '躲开']) {
    assert.ok(p7.fields?.some(field => field.kind === 'successor' && field.text === text &&
      field.source === 'public/apr-18/apr18_0100'), `April 18 keeps the successor ${text} and its provenance`)
  }
})

test('search resolves current option labels without resurrecting corrected copies', () => {
  const docs = searchIndexes.zh.docs
  const parent = docs.find((doc) => doc.nodeId === 'after_story_0670')
  assert.ok(parent, 'after-story/after_story_0670 search doc exists')
  assert.ok(searchableCopy(parent).includes('据实回答'), 'current option label is searchable')
  assert.ok(!searchableCopy(parent).includes('老实回答'), 'corrected old option wording stays out')
  assert.ok(
    !searchers.zh('老实回答').some((doc) => doc.nodeId === 'after_story_0670'),
    'corrected old option wording is not reintroduced as a search term',
  )
})

test('menu labels resolve canonical nodes except for a retained occurrence override', () => {
  const index = new Map([
    ['apr22_0860', { text: '帮忙' }],
    ['apr24_0030', { text: '看窗外' }],
  ])
  assert.equal(
    resolveChoiceLabel({}, index, { nodeId: 'apr22_0860', textId: 'menu.override' }),
    '帮忙',
  )
  assert.equal(
    resolveChoiceLabel(
      { 'menu.override': '帮他' },
      index,
      { nodeId: 'apr22_0860', textId: 'menu.override' },
    ),
    '帮他',
  )
  assert.equal(resolveChoiceLabel({ 'menu.shared': '去' }, index, { textId: 'menu.shared' }), '去')
  assert.equal(resolveChoiceLabel({}, index, { nodeId: 'missing' }), undefined)
})

test('comment titles fall back to the node label only when omitted', () => {
  assert.equal(resolveCommentTitle({}, {}, '帮忙'), '帮忙')
  assert.equal(resolveCommentTitle({ 'node.x.comment.title': '帮他' }, { titleId: 'node.x.comment.title' }, '帮忙'), '帮他')
})

test('numbered ending full names resolve through the search index', () => {
  for (const lang of searchLocales) {
    const nodeIndex = readLocale<Record<string, NodeIndexEntry>>(lang, 'node-index.json')
    const numbered = Object.entries(nodeIndex).filter(([, entry]) =>
      numberedEndingPattern.test(entry.text),
    )
    assert.ok(numbered.length > 0, `${lang} has numbered ending records`)
    for (const [nodeId, entry] of numbered) {
      const results = searchers[lang](entry.text)
      assert.ok(
        results.some((doc) => doc.sectionId === entry.sectionId && doc.nodeId === nodeId),
        `${lang} ${entry.text} should find ${entry.sectionId}/${nodeId}`,
      )
    }
  }
})

test('route-qualified ending names find the intended card', () => {
  const cases = [
    { query: 'Kyou common bad ending', sectionId: 'fujibayashi', nodeId: 'fujibayashi_0670' },
    { query: 'Kyou common bad ending 2', sectionId: 'fujibayashi', nodeId: 'fujibayashi_0140' },
    { query: 'Kyou common bad ending 3', sectionId: 'fujibayashi', nodeId: 'fujibayashi_0060' },
    { query: 'Yukine common bad ending 2', sectionId: 'yukine', nodeId: 'yukine_0610' },
    { query: 'Kappei common bad ending 2', sectionId: 'kappei', nodeId: 'kappei_0260' },
  ]
  for (const entry of cases) {
    const results = searchers.en(entry.query)
    assert.ok(
      results.some((doc) => doc.sectionId === entry.sectionId && doc.nodeId === entry.nodeId),
      `${entry.query} should find ${entry.sectionId}/${entry.nodeId}`,
    )
  }
})

test('neutral search finds both Fuko truth choices and favors the affirmative choice', () => {
  const hits = searchers.en('truth')
  const affirmative = hits.findIndex(doc => doc.sectionId === 'fuuko' && doc.nodeId === 'fuuko_0240')
  const negative = hits.findIndex(doc => doc.sectionId === 'fuuko' && doc.nodeId === 'fuuko_0250')
  assert.ok(affirmative >= 0, 'truth should find Tell her the truth')
  assert.ok(negative > affirmative, "truth should find Don't tell her the truth below the affirmative choice")

  const explicitNegation = searchers.en("Don't tell her the truth")
  assert.equal(explicitNegation[0]?.nodeId, 'fuuko_0250')
  assert.ok(!explicitNegation.some(doc => doc.nodeId === 'fuuko_0240'))
})

test('generated search preserves public card labels and is byte-for-byte deterministic', () => {
  const generatedAgain = generateSearchIndexes()
  for (const lang of searchLocales) {
    const prior = readLocale<Record<string, NodeIndexEntry>>(lang, 'node-index.json')
    const actual = Object.fromEntries(searchIndexes[lang].docs.map(({ sectionId, nodeId, text }) =>
      [nodeId, { sectionId, text }],
    ))
    assert.deepEqual(actual, prior, lang)
    assert.equal(serializeSearchIndex(generatedAgain[lang]), serializeSearchIndex(searchIndexes[lang]), lang)
  }
})

test('search alias validation rejects stale or malformed targets', () => {
  const routes = new Set(['fuuko'])
  const cards = new Map([['fuuko_0800', 'fuuko']])
  const validate = (value: unknown) => validateSearchAliases(value, routes, cards)
  assert.throws(() => validate({ routes: { misspelled: ['ふうこ'] }, readings: {}, cards: [] }), /alias route/)
  assert.throws(() => validate({ routes: {}, readings: { '鼻': 'nose' }, cards: [] }), /invalid reading/)
  assert.throws(() => validate({ routes: {}, readings: {}, cards: [
    { sectionId: 'kappei', nodeId: 'fuuko_0800', aliases: ['はなをもむ'] },
  ] }), /alias target/)
})

type SearchBenchmarkCase = {
  category: string
  lang: (typeof searchLocales)[number]
  query: string
  expected: [sectionId: string, nodeId: string][]
  top?: 1 | 3
  reject?: string[]
}

test('labeled multilingual search benchmark', (t) => {
  const cases = JSON.parse(fs.readFileSync(new URL('./fixtures/search-benchmark.json', import.meta.url), 'utf8')) as SearchBenchmarkCase[]
  const releasedSearchers = Object.fromEntries(searchLocales.map(lang => [
    lang, createSearcher(JSON.parse(serializeSearchIndex(searchIndexes[lang])) as SearchIndex),
  ]))
  const totals = new Map<string, { count: number; top1: number; top3: number }>()
  for (const { category, lang, query, expected, top, reject } of cases) {
    const hits = releasedSearchers[lang](query)
    const rank = expected.length
      ? hits.findIndex(hit => expected.some(([section, node]) => hit.sectionId === section && hit.nodeId === node))
      : hits.length ? -1 : 0
    const row = totals.get(category) ?? { count: 0, top1: 0, top3: 0 }
    row.count++
    if (rank === 0) row.top1++
    if (rank >= 0 && rank < 3) row.top3++
    totals.set(category, row)
    const summary = `${category} ${lang} "${query}" returned ${hits.slice(0, 3).map(hit => hit.nodeId).join(', ')}`
    assert.ok(rank >= 0 && rank < (top ?? 1), summary)
    assert.ok(!hits.some(hit => reject?.includes(hit.nodeId)), summary + ' with a rejected near-neighbor')
  }
  for (const [category, { count, top1, top3 }] of totals) {
    t.diagnostic(`${category}: top-1 ${top1}/${count}, top-3 ${top3}/${count}`)
  }
})

const menuTable: MenuTable = JSON.parse(fs.readFileSync(new URL('../data/menus.json', import.meta.url), 'utf8'))
const liveChoices = new Set(boundMenus(menuTable).filter(menu => menu.role === 'live-choice').map(menu => menu.parentId))

function assertExplicitDecisions(section: NeutralSection) {
  const decisions = new Set(section.nodes.filter(node => node.kind === 'condition').map(node => node.id))
  const seen = new Set<string>()
  for (const edge of section.edges) {
    if (!isDrawnEdge(edge) || decisions.has(edge.from) || liveChoices.has(edge.from)) continue
    assert.ok(!seen.has(edge.from), `${edge.from} needs a condition or live choice before splitting`)
    seen.add(edge.from)
  }
}

test('only conditions and live choices can split the drawn flow', () => {
  const root = new URL('../data/sections/', import.meta.url)
  for (const file of fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.json'))) {
    const section: NeutralSection = JSON.parse(fs.readFileSync(new URL(file, root), 'utf8'))
    assertExplicitDecisions(section)
  }
})

test('a restored second wire from a date card is rejected', () => {
  const section: NeutralSection = JSON.parse(fs.readFileSync(new URL('../data/sections/public/apr-23.json', import.meta.url), 'utf8'))
  section.edges.push({ id: 'apr23_0010--apr23_0080', from: 'apr23_0010', to: 'apr23_0080', source: 'restored' })
  assert.throws(() => assertExplicitDecisions(section), /apr23_0010 needs a condition/)
})

test('crossed ports are rejected even for wires sharing a source or target', () => {
  const h = { edge: 'a', from: 'start', to: 'end', orient: 'h' as const, fixed: 5, lo: 0, hi: 10 }
  const v = { ...h, edge: 'b', from: 'other', to: 'next', orient: 'v' as const }
  assert.equal(crossing(h, v), 'crossing')
  assert.equal(crossing(h, { ...v, from: h.from }), 'port-crossing')
  assert.equal(crossing(h, { ...v, to: h.to }), 'port-crossing')
  assert.equal(crossing(h, { ...v, fixed: h.lo }), 'crossing')
  assert.equal(crossing(h, { ...v, fixed: h.lo, lo: h.fixed }), undefined)
})

test('condition results retain branch styling unless they award a Light Orb', () => {
  const file = 'sections/public/apr-14.json'
  const neutral = JSON.parse(fs.readFileSync(new URL('../data/' + file, import.meta.url), 'utf8'))
  const { values } = readLocale<{ values: Record<string, string> }>('zh', file)
  const section = localizeSection(neutral, values, { choices: liveChoiceNodes(menuTable) })
  const kinds = displayKinds(section)
  for (const id of ['apr14_0060', 'apr14_0070']) assert.equal(kinds.get(id), 'condition_branch')
  section.nodes.find(node => node.id === 'apr14_0060')!.optionStyle = 'orb'
  assert.equal(displayKinds(section).get('apr14_0060'), 'orb')
})

test('Tomoyo combo events fit one line at 14px with space for the actual title icon', () => {
  const section: NeutralSection = JSON.parse(fs.readFileSync(new URL('../data/sections/tomoyo.json', import.meta.url), 'utf8'))
  const choices = liveChoiceNodes(menuTable)
  const { values } = readLocale<{ values: Record<string, string> }>('zh', 'sections/tomoyo.json')
  const localized = localizeSection(section, values, { choices })
  const { nodes } = localized
  const kinds = displayKinds(localized)
  for (const id of ['tomoyo_0760', 'tomoyo_0720']) {
    const node = nodes.find(node => node.id === id)!
    assert.equal(kinds.get(id), 'event')
    const content = defaultCardContent(node)
    assert.equal(content.hasIcon, true)
    assert.equal(measureCardHeight(content), 43)
  }
  const card = { meta: '', title: '字'.repeat(13), badges: [], actions: [], asides: [] }
  assert.equal(measureCardHeight(card), 43)
  assert.ok(measureCardHeight({ ...card, hasIcon: true }) > 43)
  assert.equal(kinds.get('tomoyo_0940'), 'orb')
  assert.equal(kinds.get('tomoyo_0880'), 'option')
})

test('orb spending is an automatic event and never an award or a player choice', () => {
  const section: NeutralSection = JSON.parse(fs.readFileSync(new URL('../data/sections/nagisa.json', import.meta.url), 'utf8'))
  const { values } = readLocale<{ values: Record<string, string> }>('zh', 'sections/nagisa.json')
  const { nodes } = localizeSection(section, values, { choices: liveChoiceNodes(menuTable) })
  for (const id of ['nagisa_1330', 'nagisa_1360']) {
    assert.equal(nodes.find(node => node.id === id)?.optionStyle, 'event')
  }
})

test('chapter notes follow the visual order without repeats or gaps', () => {
  const root = new URL('../data/sections/', import.meta.url)
  for (const file of fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.json'))) {
    const neutral = JSON.parse(fs.readFileSync(new URL(file, root), 'utf8'))
    const { values } = readLocale<{ values: Record<string, string> }>('zh', 'sections/' + file)
    const { section, reading, attribution } = presentChapter(localizeSection(neutral, values))
    const { nodes } = computeLayout(section)
    const notes = section.nodes.filter(n =>
      nodes[n.id] && hasRemainingCommentBody(n, attribution.pathGroupsByParent.get(n.id) ?? []),
    ).sort((a, b) =>
      nodes[a.id].y - nodes[b.id].y || nodes[a.id].x - nodes[b.id].x)
    assert.deepEqual(notes.map(n => n.comment!.number), notes.map((_, i) => String(i + 1)), file)
    assert.deepEqual(reading.filter(n => n.comment?.number).map(n => n.id), notes.map(n => n.id), file)
  }
})

test('single-choice events move to children without leaving paths or empty footnotes', () => {
  for (const [day, parent, child] of [['19', 'apr19_0120', 'apr19_0150'], ['24', 'apr24_0780', 'apr24_0790']]) {
    const file = 'sections/public/apr-' + day + '.json'
    const neutral = JSON.parse(fs.readFileSync(new URL('../data/' + file, import.meta.url), 'utf8'))
    const { values } = readLocale<{ values: Record<string, string> }>('zh', file)
    const { reading, attribution } = presentChapter(localizeSection(neutral, values))
    assert.equal(attribution.pathGroupsByParent.has(parent), false)
    assert.ok(attribution.eventMarksByNode.get(child)?.length)
    assert.equal(attribution.attributedGroupsByNode.get(child)?.[0].eventNote, values['node.' + parent + '.comment.optionNote.0'])
    assert.equal(Boolean(reading.find(n => n.id === parent)?.comment?.number), day === '24')
  }
})

test('layout contracts a hidden chain and preserves visible branches', () => {
  const ids = ['start', 'hidden1', 'hidden2', 'left', 'right']
  const section: Section = {
    sectionId: 'test', route: 'test', title: '', subtitle: '', subgraphs: [],
    nodes: ids.map((id) => ({
      id, kind: 'option', text: id, jumps: [], routeBadges: [],
      visibility: id.startsWith('hidden') ? 'hidden' : undefined,
    })),
    edges: [['start', 'hidden1'], ['hidden1', 'hidden2'], ['hidden2', 'left'],
      ['hidden1', 'right'], ['start', 'right']].map(([from, to]) => ({
      id: from + '--' + to, from, to, source: 'direct',
    })),
  }
  const layout = computeLayout(section)
  assert.deepEqual(Object.keys(layout.nodes).sort(), ['left', 'right', 'start'])
  assert.deepEqual(layout.edges.map((edge) => edge.id).sort(), ['start--left', 'start--right'])
})

test('chapter Markdown keeps variants nested and retries attached to their choice', () => {
  const source = 'https://clannad.moe/en/guide/example'
  const chapter: ChapterContent = {
    lang: 'en',
    title: 'Example [April 20]',
    route: 'Common Route',
    sectionId: 'example',
    source,
    markdown: '/en/guide-markdown/example',
    nodes: [{
      id: 'example_0010',
      title: 'Decide',
      kind: 'Choice',
      notes: [[{ text: 'Returns only when the condition is met.' }]],
      groups: [
        {
          label: 'Game choices',
          ordered: true,
          items: [
            { parts: [{ text: 'Take a chance' }, { text: ' — Conditional retry', href: source + '#example_0010' }] },
            { parts: [{ text: 'Leave' }] },
          ],
        },
        {
          label: 'Other teammate variants',
          items: [{
            parts: [{ text: 'Teammate A' }],
            groups: [{ label: '', ordered: true, items: [{ parts: [{ text: 'Pass to A & B' }] }] }],
          }],
        },
      ],
    }],
  }
  const markdown = renderChapterMarkdown(chapter)
  assert.equal(markdown, renderChapterMarkdown(structuredClone(chapter)))
  assert.ok(markdown.startsWith('# Example \\[April 20\\]\n'))
  assert.ok(markdown.includes('1. Take a chance[ — Conditional retry](' + source + '#example_0010)\n2. Leave\n'))
  assert.ok(markdown.includes('- Teammate A\n  1. Pass to A &amp; B\n'))
})

test('all 48 endings use uniform casing and script across zh, en, and ja', () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL('../data/manifest.json', import.meta.url), 'utf8'),
  ) as { routes: { sections: { sectionId: string }[] }[] }
  const quitIds: string[] = []
  for (const route of manifest.routes) {
    for (const { sectionId } of route.sections) {
      const section = JSON.parse(
        fs.readFileSync(new URL(`../data/sections/${sectionId}.json`, import.meta.url), 'utf8'),
      ) as { nodes: { id: string; kind: string }[] }
      for (const node of section.nodes) {
        if (node.kind === 'quit') quitIds.push(node.id)
      }
    }
  }
  assert.equal(quitIds.length, 48)
  const indexes = {
    zh: readLocale<Record<string, NodeIndexEntry>>('zh', 'node-index.json'),
    en: readLocale<Record<string, NodeIndexEntry>>('en', 'node-index.json'),
    ja: readLocale<Record<string, NodeIndexEntry>>('ja', 'node-index.json'),
  }
  for (const id of quitIds) {
    if (id === 'apr23_0560') continue
    const zhText = indexes.zh[id].text
    const enText = indexes.en[id].text
    const jaText = indexes.ja[id].text
    assert.doesNotMatch(zhText, /\b(?:GOOD|BAD|TRUE)?\s*ENDING\b/, `zh ${id}: ${zhText}`)
    assert.match(zhText, /(?:Good|Bad|True) Ending|汐 Ending/, `zh ${id}: ${zhText}`)
    assert.doesNotMatch(enText, /\b(?:GOOD|BAD|TRUE)?\s*ENDING\b|\b(?:Nagisa|Fuko|Akio|Kappei|Tomoyo|Yukine|Kotomi|Misae|Kyou|Ryou|Koumura) (?:Good|Bad|True) Ending|Common Route Bad Ending|Sandlot Baseball|amateur baseball/, `en ${id}: ${enText}`)
    assert.match(enText, /(?:Good|Bad|True) Ending|Ushio Ending/, `en ${id}: ${enText}`)
    assert.doesNotMatch(jaText, /ending|共通ルート/i, `ja ${id}: ${jaText}`)
    assert.match(jaText, /(?:グッド|バッド|トゥルー)エンド|汐エンド/, `ja ${id}: ${jaText}`)
  }
})

const forbiddenCopy = {
  zh: /正在走|(?:普通|公共|渚|风子|胜平|智代|美佐枝|有纪宁|琴美|春原|幸村|杏|椋)分支|线路|光玉获得|光之玉|光的玉|“光”|「光」|春园|学院篇|草野球|后日谈|(?:BAD|GOOD|TRUE) ENDING/,
  en: /\b(?:Kyo|(?:Nagisa|Fuko|Kappei|Tomoyo|Yukine|Kotomi|Misae|Kyou|Ryou|Sunohara|Koumura|[Cc]ommon)(?:’s|'s)? branch|(?:Good|Bad|True) End|orbs? of light|Light orbs?|light orbs?|Kotomi's Affection)\b/,
  ja: /琴美|「光」|光玉|(?:渚|共通|通常)の分岐|\bEnding\b|アフターストーリー/,
}

function checkGlossary(lang: keyof typeof forbiddenCopy, text: string, source: string, condition = false) {
  assert.doesNotMatch(text, forbiddenCopy[lang], source)
  if (lang === 'en') assert.doesNotMatch(text, /\b(?:sandlot baseball|Fuuko|Yukimura)\b|'s route\b/i, source)
  const editorial = text.replaceAll('TBS official site (After Story)', '').replaceAll('CLANNAD ~After Story~', '')
  assert.doesNotMatch(editorial, /\bAfter Story\b/, source)
  // Compact status badges use single uppercase words. Prose spells out the ending class.
  if (!source.endsWith(' ui_companion_badge_true') && !source.endsWith(' ui_companion_badge_good')) assert.doesNotMatch(text, /\b(?:TRUE|GOOD)\b/, source)
  if (!condition) return
  if (lang === 'zh') assert.doesNotMatch(text, /是否|线(?:完全)?进入$/, source)
  if (lang === 'en') {
    assert.doesNotMatch(text, /'/, source)
    if (/^(?:April 28: )?What sort of girl do you like\?$/.test(text)) return
  }
  assert.doesNotMatch(text, /[?？]\s*$/, source)
}

test('guide copy follows the trilingual glossary, including condition and masked titles', () => {
  const content = new URL('../web/src/content/', import.meta.url)
  const data = new URL('../data/', import.meta.url)
  for (const lang of searchLocales) {
    const locale = languageFromPrefix(lang)!
    const checkValues = (file: string, values: Record<string, string>, conditions = new Set<string>()) => {
      for (const [key, text] of Object.entries(values)) {
        checkGlossary(lang, typeof text === 'string' ? text : JSON.stringify(text), file + ' ' + key, conditions.has(key))
      }
    }
    const messages = new URL(`../web/messages/${locale}.json`, import.meta.url)
    checkValues(messages.pathname, JSON.parse(fs.readFileSync(messages, 'utf8')))
    for (const file of fs.readdirSync(content)) {
      if (file.endsWith(`.${locale}.mdx`)) checkGlossary(lang, fs.readFileSync(new URL(file, content), 'utf8'), file)
    }
    const root = new URL(`../data/locales/${lang}/`, import.meta.url)
    for (const file of fs.readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.json') || file === 'menus.json' || file === 'node-index.json') continue
      const { values } = readLocale<{ values: Record<string, string> }>(lang, file)
      const conditions = new Set<string>()
      if (file.startsWith('sections/')) {
        const section: NeutralSection = JSON.parse(fs.readFileSync(new URL(file, data), 'utf8'))
        for (const node of section.nodes) {
          const condition = node.kind === 'condition'
          if (condition) conditions.add(node.textId)
          const meta = getEndingMeta(node.id, locale)
          if (meta) checkValues(node.id, { ...meta })
          checkGlossary(lang, maskNodeTitle(node.id, '', locale, true), node.id, condition)
        }
      }
      checkValues(lang + '/' + file, values, conditions)
    }
  }
})

test('glossary rejects editorial variants and preserves the quoted menu prompt', () => {
  const invalid = {
    zh: ['正在走渚分支', '普通分支', '公共分支', '胜平分支', '线路', '光玉获得', '光之玉', '光的玉', 'BAD ENDING', 'GOOD ENDING', 'TRUE ENDING', '是否进入', '已进入？', '渚线完全进入'],
    en: ['After Story', 'Kyo', 'Fuuko', 'Yukimura', 'On Nagisa’s branch?', 'Kappei branch', "Fuko's branch", 'Common branch', 'Good End', 'Bad End', 'True End', "On Fuko's route", 'On Fuko’s route?'],
    ja: ['琴美', '「光」', '光玉', '渚の分岐', '共通の分岐', '通常の分岐', 'Ending', '秋生の光の玉は未取得？', '条件?'],
  }
  for (const lang of searchLocales) {
    for (const text of invalid[lang]) assert.throws(() => checkGlossary(lang, text, 'fixture', true), assert.AssertionError, text)
  }
  checkGlossary('en', 'April 28: What sort of girl do you like?', 'menu', true)
})

test('legacy ending and Light Orb queries remain searchable after terminology normalization', () => {
  assert.ok(searchers.en("Nagisa's True Ending").some(d => d.nodeId === 'after_story_1740'))
  assert.ok(searchers.en('orb of light').some(d => d.nodeId === 'tomoyo_0940'))
  assert.ok(searchers.ja('BAD ENDING').some(d => d.nodeId === 'tomoyo_0470'))
  assert.ok(searchers.ja('共通 BAD ENDING').some(d => d.nodeId === 'misae_0150'))
  assert.ok(searchers.zh('光').some(d => d.nodeId === 'tomoyo_0940'))
  assert.ok(searchers.ja('「光」').some(d => d.nodeId === 'tomoyo_0940'))
})

test('walkthrough labels distinguish help and progress without obsolete arc labels', () => {
  for (const [locale, importBadge] of [
    ['zh-CN', '支持从存档读取'],
    ['en', 'Can import from save'],
    ['ja', 'セーブ読込対応'],
  ]) {
    const raw = fs.readFileSync(new URL(`../web/messages/${locale}.json`, import.meta.url), 'utf8')
    assert.doesNotMatch(raw, /角標|春园|卡片卡片|G\[0\]|Epilogue|后日谈|後日談|page payload|マイ攻略|マイ進捗/)
    const messages = JSON.parse(raw)
    assert.equal(messages.ui_route_era_after, undefined)
    assert.equal(messages.ui_part_two, undefined)
    assert.equal(messages.ui_companion_save_synced_badge, importBadge)
    assert.ok(messages.ui_plan_event_need.includes(messages.ui_companion_tab_progress))
    if (locale === 'en') {
      assert.equal(messages.ui_site_guide, 'Guide')
      assert.equal(messages.ui_brand_subtitle, 'Guide')
      assert.equal(messages.ui_guide_overlay_btn, 'Help')
    }
    if (locale === 'ja') assert.equal(messages.ui_site_guide, '攻略ガイド')
  }
})

test('the Living Together bad ending quotes the exact live and historical menu choice', () => {
  for (const lang of searchLocales) {
    const { values } = readLocale<{ values: Record<string, string> }>(lang, 'sections/after-story.json')
    const choice = values['node.after_story_1150.text']
    assert.equal(choice, values['node.after_story_0830.text'])
    const locale = languageFromPrefix(lang)
    assert.ok(locale)
    const note = getEndingMeta('after_story_1180', locale)?.spoilerNote
    const quoted = lang === 'en' ? `“${choice}”` : `「${choice}」`
    assert.ok(note?.includes(quoted), `${lang} ending note must quote ${quoted}`)
  }
})

test('localized route notes retain the correct choices, actors and historical dates', () => {
  for (const [lang, cafeteria, spell, nagisa, tomoyo, date, confess, decline] of [
    ['zh', '抓紧去食堂', '「做」', '渚', '智代', '4月29日', '向她告白', '还是算了'],
    ['en', 'Hurry to the cafeteria', 'Try the spell', 'Nagisa', 'Tomoyo', 'April 29', 'Confess', "Don't do it"],
    ['ja', '急いで学食へ', '「やる」', '渚', '智代', '4月29日', '告白する', 'やめておく'],
  ]) {
    const values = (file: string) => readLocale<{ values: Record<string, string> }>(lang, file + '.json').values
    const april = values('sections/public/apr-23')
    for (const field of ['eventNote', 'optionNote.0']) {
      const note = april['node.apr23_0630.comment.' + field]
      for (const word of [cafeteria, spell, nagisa, tomoyo]) assert.ok(note.includes(word), note)
    }
    const menus = values('menus')
    for (const id of ['kotomi_0630', 'kotomi_0650']) {
      const note = menus['node.' + id + '.scriptNote']
      for (const word of [confess, decline, '1', '6', '5']) assert.ok(note.includes(word), note)
    }
    assert.ok(values('sections/nagisa')['node.nagisa_1660.comment.rule.2'].includes(date))
    const hits = values('sections/tomoyo')['node.tomoyo_0760.text']
    assert.ok(hits.indexOf(nagisa) >= 0 && hits.indexOf(tomoyo) > hits.indexOf(nagisa) && hits.includes('8'))
  }
  const menus = readLocale<{ values: Record<string, string> }>('zh', 'menus.json').values
  assert.match(menus['node.apr23_0240.scriptNote'], /若逃跑，或遇到杏/)
})

test('released indexes rank route spellings and the Master achievement in every locale', () => {
  for (const lang of searchLocales) {
    const find = createSearcher(JSON.parse(serializeSearchIndex(searchIndexes[lang])))
    for (const [query, section] of [['AFTERSTORY', 'after-story'], ['Fūko', 'fuuko'], ['Ryo', 'fujibayashi']]) {
      assert.equal(find(query)[0]?.sectionId, section, lang + ': ' + query)
    }
    assert.equal(find('Master')[0]?.nodeId, 'fuuko_0850')
    const orb = find({ zh: '光玉', ja: '光の玉', en: 'light orb' }[lang])
    assert.equal(orb.slice(0, 60).find(hit => hit.nodeId === 'after_story_1812')?.sourceNodeId, 'after_story_1830')
    assert.equal(find('光玉').find(hit => hit.nodeId === 'after_story_1812')?.sourceNodeId, 'after_story_1830')
    const badge = find(lang === 'en' ? 'Ushio' : '汐').find(hit => hit.nodeId === 'after_story_0800')
    assert.equal(badge?.sourceBadgeKey, 'ushio')
    assert.ok(find('AFTERSTORY').some(hit => hit.parent && hit.parentNodeId))
    assert.ok(find('4/20').some(hit => hit.date && hit.dateNodeId))
  }
})

test('the global spoiler shield masks and restores late titles in every locale', () => {
  for (const [lang, original, masked] of [
    ['zh-CN', '诞生篇', '终盘篇章'],
    ['en', 'Birth arc', 'Late Arc'],
    ['ja', '誕生編', '終盤エピソード'],
  ] as const) {
    for (const shield of [true, false, true]) {
      assert.equal(isSpoilerMaskedTitle('after_story_1610', shield), shield)
      assert.equal(maskNodeTitle('after_story_1610', original, lang, shield), shield ? masked : original)
      assert.equal(maskNodeTitle('apr15_0010', 'April 15', lang, shield), 'April 15')
    }
  }
})

test('Fuko branch tags identify the April 24 choice without revealing the ending or relationship', () => {
  for (const [locale, first, second] of [
    ['zh-CN', '4/24 · 保持这样', '4/24 · 抱住她'],
    ['en', 'Apr 24 · Stay like this', 'Apr 24 · Embrace her'],
    ['ja', '4/24・そのままでいる', '4/24・抱きしめる'],
  ] as const) {
    assert.equal(getEndingMeta('fuuko_1860', locale)?.safeTag, first)
    assert.equal(getEndingMeta('fuuko_1870', locale)?.safeTag, second)
  }
})
