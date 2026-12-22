// 0.3.0 system/message is a section delta (source.sections + contentIndex), not a full prompt.
// These tests pin the fold and the expected-vs-committed comparison without a host runtime.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applySystemMessage,
  emptySystemSections,
  renderedSystemSections,
  systemSectionsDigest,
} from '../src/core/system-sections.js'

const text = value => ({ type: 'text', text: value })
const message = (content, sections, rest = {}) => ({
  type: 'system/message',
  data: { message: { content, source: { kind: 'system-prompt', sections, ...rest } } },
})

test('0.3 section delta: active records replace one source and keep the rest of the committed state', () => {
  let state = emptySystemSections()
  state = applySystemMessage(state, message(
    [text('alpha text'), text('beta text')],
    [
      { name: 'alpha', order: 10, state: 'active', contentIndex: 0 },
      { name: 'beta', order: 20, state: 'active', contentIndex: 1 },
    ],
  ))
  assert.deepEqual(Object.fromEntries([...state.sections].map(([name, section]) => [name, [section.order, section.text]])), {
    alpha: [10, 'alpha text'],
    beta: [20, 'beta text'],
  })

  // A delta names only the source whose text changed; a notice block is not its text.
  state = applySystemMessage(state, message(
    [text('The following replaces the earlier instructions from beta.'), text('beta v2')],
    [{ name: 'beta', order: 20, state: 'active', contentIndex: 1, noticeIndex: [0] }],
  ))
  assert.deepEqual([...state.sections].map(([name, section]) => [name, section.text]), [
    ['alpha', 'alpha text'],
    ['beta', 'beta v2'],
  ])
})

test('0.3 section delta: retired withdraws a source and reset replaces the whole committed state', () => {
  const before = { sections: new Map([['alpha', { name: 'alpha', order: 1, text: 'A' }], ['beta', { name: 'beta', order: 2, text: 'B' }]]), complete: false, needsRebuild: false }
  const retired = applySystemMessage(before, message([text('The earlier instructions from beta no longer apply.')], [
    { name: 'beta', state: 'retired', noticeIndex: [0] },
  ]))
  assert.deepEqual([...retired.sections.keys()], ['alpha'])
  assert.equal(before.sections.has('beta'), true, 'the prior state is not mutated')

  const reset = applySystemMessage(retired, message([text('fresh')], [
    { name: 'gamma', order: 5, state: 'active', contentIndex: 0 },
  ], { reset: true }))
  assert.deepEqual([...reset.sections.keys()], ['gamma'])
  assert.equal(reset.complete, false)

  assert.equal(applySystemMessage(reset, message([], [], {})), reset, 'an empty non-reset delta is a no-op')
})

test('0.3 section delta: a message without source.sections is a legacy whole prompt, not a section update', () => {
  const state = applySystemMessage(emptySystemSections(), { type: 'system/message', data: { message: { content: [text('whole prompt')] } } })
  assert.equal(state.needsRebuild, true)
  assert.equal(state.sections.size, 0)
  assert.equal(applySystemMessage(state, { type: 'compaction/summary' }).needsRebuild, true)
})

test('expected rendered sections digest matches a committed section delta but not a changed one', () => {
  const sections = [
    { name: 'alpha', text: '  alpha text  ', order: 0, interpolate: false },
    { name: 'beta', text: 'B {{model}}', order: 1, interpolate: true },
    { name: 'empty', text: '', order: 2, interpolate: false },
  ]
  const expected = renderedSystemSections(sections, { model: 'm1' })
  assert.deepEqual(expected, [
    { name: 'alpha', order: 0, text: 'alpha text' },
    { name: 'beta', order: 1, text: 'B m1' },
  ])
  const committed = applySystemMessage(emptySystemSections(), message(
    [text('alpha text'), text('B m1')],
    [
      { name: 'alpha', order: 0, state: 'active', contentIndex: 0 },
      { name: 'beta', order: 1, state: 'active', contentIndex: 1 },
    ],
  ))
  assert.equal(systemSectionsDigest(committed.sections.values()), systemSectionsDigest(expected))

  const changed = applySystemMessage(committed, message([text('B m2')], [
    { name: 'beta', order: 1, state: 'active', contentIndex: 0 },
  ]))
  assert.notEqual(systemSectionsDigest(changed.sections.values()), systemSectionsDigest(expected))
})
