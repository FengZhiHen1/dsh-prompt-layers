// Structural digests for the Host-maintained systemSections state.
// The Host folds session events into its projection; the plugin never keeps a
// second fold. These tests pin the structural comparison helpers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderedSystemSections, systemSectionsDigest } from '../src/core/system-sections.js'

test('expected rendered sections interpolate, trim, drop empty text and skip retire notices', () => {
  const sections = [
    { name: 'alpha', text: '  alpha text  ', order: 0, interpolate: false },
    { name: 'beta', text: 'B {{model}}', order: 1, interpolate: true },
    { name: 'empty', text: '', order: 2, interpolate: false },
    { name: 'retired', text: 'The earlier instructions from retired no longer apply.', order: 3, retire: true },
  ]
  assert.deepEqual(renderedSystemSections(sections, { model: 'm1' }), [
    { name: 'alpha', order: 0, text: 'alpha text' },
    { name: 'beta', order: 1, text: 'B m1' },
  ])
})

test('the digest is name-sorted, order-sensitive and excludes empty text', () => {
  const state = [
    { name: 'beta', order: 20, text: ' beta text ' },
    { name: 'alpha', order: 10, text: 'alpha text' },
    { name: 'empty', order: 30, text: '   ' },
  ]
  const same = [
    { name: 'alpha', order: 10, text: 'alpha text' },
    { name: 'beta', order: 20, text: 'beta text' },
  ]
  assert.equal(systemSectionsDigest(state), systemSectionsDigest(same))
  assert.notEqual(systemSectionsDigest(state), systemSectionsDigest([
    { name: 'alpha', order: 11, text: 'alpha text' },
    { name: 'beta', order: 20, text: 'beta text' },
  ]))
  assert.notEqual(systemSectionsDigest(state), systemSectionsDigest([
    { name: 'alpha', order: 10, text: 'alpha text' },
    { name: 'beta', order: 20, text: 'changed' },
  ]))
})

test('the digest compares the host state shape (sections array) with the expected rendered list', () => {
  const expected = renderedSystemSections([
    { name: 'alpha', text: ' alpha ', order: 0, interpolate: false },
    { name: 'beta', text: 'B {{model}}', order: 1, interpolate: true },
  ], { model: 'm1' })
  const hostState = { sections: [
    { name: 'beta', order: 1, text: 'B m1' },
    { name: 'alpha', order: 0, text: 'alpha' },
  ], complete: false, needsRebuild: false }
  assert.equal(systemSectionsDigest(hostState.sections), systemSectionsDigest(expected))
})
