import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveChoiceRefText } from '../web/src/choice-ref.ts'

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
