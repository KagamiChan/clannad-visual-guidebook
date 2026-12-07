import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveChoiceRefText } from '../web/src/choice-ref.ts'
import {
  checkManualRequiredFields,
  checkRouteRequiredFields,
  type Check,
  type ManualFields,
  type RouteFields,
} from './validate-fields.ts'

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
    contents: [{ id: 'p0_box_0_0', labelId: 'manual.contents.label', jumps: [] }],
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
      sections: [{ sectionId: 'public/1', titleId: 'section.public/1.title' }],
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
    'section titleId missing',
    (routes) =>
      delete (routes[0]!.sections as Array<Record<string, unknown>>)[0]!.titleId,
  ],
  [
    'section titleId mismatched',
    (routes) => {
      ;(routes[0]!.sections as Array<Record<string, unknown>>)[0]!.titleId =
        'section.public/2.title'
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
  ['p21_box_18_1', { text: '抱住她' }],
  // The branch's own node-index entry deliberately lags behind.
  ['p23_box_12_0', { text: '紧紧抱住她' }],
])

test('linked card resolves the canonical target, not its own stale entry', () => {
  assert.equal(
    resolveChoiceRefText(index, {
      choiceRef: { sectionId: 'public/21', nodeId: 'p21_box_18_1' },
    }),
    '抱住她',
  )
})

test('missing choiceRef target never falls back to a stale branch copy', () => {
  assert.equal(
    resolveChoiceRefText(index, {
      choiceRef: { sectionId: 'public/21', nodeId: 'missing' },
    }),
    undefined,
  )
})

test('ordinary nodes keep their section-local text', () => {
  assert.equal(resolveChoiceRefText(index, {}), undefined)
})
