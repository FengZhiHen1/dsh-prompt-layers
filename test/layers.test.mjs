import { test } from 'node:test'
import assert from 'node:assert/strict'
import { composeLayers, validateDocuments } from '../src/core/layers.js'

const doc = (path, scope, sections = [], extra = {}) => ({ path, data: { scope, sections, ...extra } })
const native = (...names) => names.map((name, index) => ({ name, text: `native ${name}`, interpolate: index === 0, order: (index + 1) * 1000 }))
const facts = { provider: 'proxy-a', model: 'model-x', preset: 'standard', role: 'main', powershell: true }
const run = (documents, nativeSections = native('A', 'B'), requestFacts = facts) => composeLayers(documents, nativeSections, requestFacts)
const names = result => result.sections.map(section => section.name)
const texts = result => result.sections.map(section => section.text)
const custom = (id, content, extra = {}) => ({ id: `custom:${id}`, content, ...extra })

// M01
 test('M01: global additions follow native sections in declaration order', () => {
  const result = run([doc('global.yaml', 'global', [custom('g1', 'G1'), custom('g2', 'G2')])])
  assert.deepEqual(names(result), ['A', 'B', 'custom:g1', 'custom:g2'])
  assert.deepEqual(texts(result), ['native A', 'native B', 'G1', 'G2'])
})

// M02
 test('M02: route layers append in global, provider, model first-definition order', () => {
  const result = run([
    doc('model.yaml', 'model', [custom('m1', 'M1'), custom('m2', 'M2')], { provider: 'proxy-a', model: 'model-x' }),
    doc('provider.yaml', 'provider', [custom('p1', 'P1')], { provider: 'proxy-a' }),
    doc('global.yaml', 'global', [custom('g1', 'G1'), custom('g2', 'G2')]),
  ])
  assert.deepEqual(names(result), ['A', 'B', 'custom:g1', 'custom:g2', 'custom:p1', 'custom:m1', 'custom:m2'])
})

// M03
 test('M03: a model body replaces inherited text without changing its default slot', () => {
  const result = run([
    doc('global.yaml', 'global', [custom('shared', 'global text'), custom('tail', 'tail')]),
    doc('model.yaml', 'model', [{ id: 'custom:shared', content: 'model text' }], { provider: 'proxy-a', model: 'model-x' }),
  ])
  assert.deepEqual(names(result).slice(-2), ['custom:shared', 'custom:tail'])
  assert.equal(result.sections.find(section => section.name === 'custom:shared').text, 'model text')
})

// M04
 test('M04: position default restores the first definition slot', () => {
  const result = run([
    doc('global.yaml', 'global', [custom('early', 'E'), custom('reset', 'R', { position: { after: 'A' } }), custom('late', 'L')]),
    doc('model.yaml', 'model', [{ id: 'custom:reset', position: 'default' }], { provider: 'proxy-a', model: 'model-x' }),
  ])
  assert.deepEqual(names(result), ['A', 'B', 'custom:early', 'custom:reset', 'custom:late'])
})

// M05
 test('M05: a specific layer can re-enable a disabled inherited definition', () => {
  const result = run([
    doc('global.yaml', 'global', [custom('recover', 'kept', { enabled: false })]),
    doc('model.yaml', 'model', [{ id: 'custom:recover', enabled: true }], { provider: 'proxy-a', model: 'model-x' }),
  ])
  assert.ok(names(result).includes('custom:recover'))
  assert.equal(result.sections.find(section => section.name === 'custom:recover').text, 'kept')
})

// M06
 test('M06: a positioned model section moves next to its anchor only', () => {
  const result = run([
    doc('global.yaml', 'global', [custom('g', 'G')]),
    doc('model.yaml', 'model', [custom('m', 'M', { position: { after: 'A' } })], { provider: 'proxy-a', model: 'model-x' }),
  ])
  assert.deepEqual(names(result), ['A', 'custom:m', 'B', 'custom:g'])
})

// M07
 test('M07: G/P/M siblings on one anchor stay ordered by first definition layer', () => {
  const result = run([
    doc('model.yaml', 'model', [custom('m', 'M', { position: { after: 'A' } })], { provider: 'proxy-a', model: 'model-x' }),
    doc('provider.yaml', 'provider', [custom('p', 'P', { position: { after: 'A' } })], { provider: 'proxy-a' }),
    doc('global.yaml', 'global', [custom('g', 'G', { position: { after: 'A' } })]),
  ])
  assert.deepEqual(names(result), ['A', 'custom:g', 'custom:p', 'custom:m', 'B'])
})

// M08
 test('M08: missing, disabled, self, and cyclic anchors are rejected with file and ID context', () => {
  const cases = [
    [doc('global.yaml', 'global', [custom('x', 'X', { position: { after: 'absent' } })]), /global\.yaml.*custom:x.*anchor absent/],
    [doc('global.yaml', 'global', [custom('x', 'X', { position: { after: 'custom:y' } }), custom('y', 'Y', { enabled: false })]), /global\.yaml.*custom:x.*disabled/],
    [doc('global.yaml', 'global', [custom('x', 'X', { position: { before: 'custom:x' } })]), /custom:x.*itself/],
    [doc('global.yaml', 'global', [custom('x', 'X', { position: { after: 'custom:y' } }), custom('y', 'Y', { position: { after: 'custom:x' } })]), /cycle/],
  ]
  for (const [document, expected] of cases) assert.throws(() => run([document]), expected)
})

// M09
 test('M09: a conditional section cannot serve as a strict anchor', () => {
  const document = doc('global.yaml', 'global', [
    custom('conditional', 'C', { when: { agent: { role: 'main' } } }),
    custom('placed', 'P', { position: { after: 'custom:conditional' } }),
  ])
  assert.throws(() => run([document]), /global\.yaml.*custom:placed.*conditional/)
})

// M10
 test('M10: enabled and position-only overrides retain inherited body', () => {
  const result = run([
    doc('global.yaml', 'global', [custom('retain', 'original')]),
    doc('model.yaml', 'model', [{ id: 'custom:retain', position: { after: 'A' }, interpolate: true }], { provider: 'proxy-a', model: 'model-x' }),
  ])
  const section = result.sections.find(item => item.name === 'custom:retain')
  assert.equal(section.text, 'original')
  assert.equal(section.interpolate, true)
})

// M11
 test('M11: model names are scoped by exact provider identity', () => {
  const result = run([
    doc('model-a.yaml', 'model', [custom('private', 'A only')], { provider: 'proxy-a', model: 'shared-name' }),
    doc('model-b.yaml', 'model', [custom('private', 'B only')], { provider: 'proxy-b', model: 'shared-name' }),
  ], native('A'), { provider: 'proxy-b', model: 'shared-name' })
  assert.equal(result.sections.find(section => section.name === 'custom:private').text, 'B only')
})

// M12
 test('M12: custom definitions cannot take over a native section name', () => {
  assert.throws(() => run([doc('global.yaml', 'global', [custom('identity', 'custom')])], native('custom:identity')), /global\.yaml.*custom:identity.*conflicts/)
})

// M13
 test('M13: existing map key order does not reorder native sections', () => {
  const result = run([doc('global.yaml', 'global', [], { existing: { B: { content: 'changed B' }, A: { content: 'changed A' } } })], native('A', 'B'))
  assert.deepEqual(names(result), ['A', 'B'])
  assert.deepEqual(texts(result), ['changed A', 'changed B'])
})

// M14
 test('M14: existing overrides only declared attributes and retains native interpolation', () => {
  const result = run([doc('global.yaml', 'global', [], { existing: { A: { content: 'replaced' } } })], [
    { name: 'A', text: 'native A', interpolate: true, order: 10 },
    { name: 'B', text: 'native B', interpolate: false, order: 20 },
  ])
  assert.deepEqual(result.sections, [
    { name: 'A', text: 'replaced', interpolate: true, order: 10 },
    { name: 'B', text: 'native B', interpolate: false, order: 20 },
  ])
})

test('validation catches route duplicates, duplicate IDs, missing disabled first bodies, and namespace collisions', () => {
  assert.throws(() => validateDocuments([doc('one', 'provider', [], { provider: 'p' }), doc('two', 'provider', [], { provider: 'p' })]), /two.*duplicate provider scope tuple.*one/)
  assert.throws(() => validateDocuments([doc('one', 'global', [custom('x', '1'), custom('x', '2')])]), /one.*duplicate section id custom:x/)
  assert.throws(() => validateDocuments([doc('one', 'global', [{ id: 'custom:x', enabled: false }])]), /one.*custom:x.*first definition requires content/)
  assert.throws(() => validateDocuments([doc('one', 'global', [], { existing: { 'custom:x': {} } })]), /one.*custom:x.*custom namespace/)
})

test('managed native sections require explicit allowManagedOverride for changes', () => {
  assert.throws(() => run([doc('global.yaml', 'global', [], { existing: { A: { enabled: false } } })], [{ name: 'A', text: 'managed', managed: true, order: 0 }]), /global\.yaml.*A.*allowManagedOverride/)
  const result = run([doc('global.yaml', 'global', [], { existing: { A: { content: 'replacement', allowManagedOverride: true } } })], [{ name: 'A', text: 'managed', managed: true, order: 0 }])
  assert.deepEqual(texts(result), ['replacement'])
})

test('disabled and unmatched custom sections do not validate or participate in anchor ordering', () => {
  const document = doc('global.yaml', 'global', [
    custom('disabled-bad-anchor', 'D', { enabled: false, position: { after: 'missing' } }),
    custom('unmatched-bad-anchor', 'U', { when: { agent: { role: 'delegated' } }, position: { before: 'missing' } }),
    custom('visible', 'V'),
  ])
  const result = run([document], native('A'), { role: 'main' })
  assert.deepEqual(names(result), ['A', 'custom:visible'])
})

test('existing conditions are inherited and evaluated after all layer overrides merge', () => {
  const nativeSections = [{ name: 'A', text: 'native A', interpolate: true, order: 0 }]
  const inherited = [
    doc('global.yaml', 'global', [], { existing: { A: { content: 'global x', when: { agent: { role: 'main' } } } } }),
    doc('model.yaml', 'model', [], { provider: 'proxy-a', model: 'model-x', existing: { A: { content: 'model y' } } }),
  ]
  assert.deepEqual(texts(run(inherited, nativeSections, { provider: 'proxy-a', model: 'model-x', role: 'delegated' })), ['native A'])
  assert.deepEqual(texts(run(inherited, nativeSections, { provider: 'proxy-a', model: 'model-x', role: 'main' })), ['model y'])

  const replacedCondition = [
    doc('global.yaml', 'global', [], { existing: { A: { content: 'global x', when: { agent: { role: 'main' } } } } }),
    doc('model.yaml', 'model', [], { provider: 'proxy-a', model: 'model-x', existing: { A: { enabled: true, when: { agent: { role: 'delegated' } } } } }),
  ]
  assert.deepEqual(texts(run(replacedCondition, nativeSections, { provider: 'proxy-a', model: 'model-x', role: 'delegated' })), ['global x'])
  assert.deepEqual(texts(run(replacedCondition, nativeSections, { provider: 'proxy-a', model: 'model-x', role: 'main' })), ['native A'])
})

test('resolved content takes precedence while contentFile provenance remains valid', () => {
  const result = run([doc('global.yaml', 'global', [{
    id: 'custom:resolved',
    contentFile: 'content/guide.md',
    content: 'resolved markdown body',
  }])])
  assert.equal(result.sections.find(section => section.name === 'custom:resolved').text, 'resolved markdown body')
  assert.equal(JSON.stringify(result.index).includes('resolved markdown body'), false)
  assert.equal(JSON.stringify(result.index).includes('content/guide.md'), false)
})

test('inherited when conditions replace the whole condition and unknown facts never match', () => {
  const documents = [
    doc('global.yaml', 'global', [custom('conditional', 'base', { when: { agent: { presets: ['standard'] }, tools: { powershell: true } } })]),
    doc('model.yaml', 'model', [{ id: 'custom:conditional', content: 'override', when: { agent: { role: 'delegated' } } }], { provider: 'proxy-a', model: 'model-x' }),
  ]
  assert.deepEqual(names(run(documents, native('A'), { provider: 'proxy-a', model: 'model-x', preset: 'standard', role: 'main', powershell: true })), ['A'])
  assert.deepEqual(names(run(documents, native('A'), { provider: 'proxy-a', model: 'model-x', role: 'delegated' })), ['A', 'custom:conditional'])
})

test('identity selectors match preset and main/delegated role exactly', () => {
  const sections = [custom('main-standard', 'S', { when: { agent: { presets: ['standard'], role: 'main' } } }), custom('delegated', 'D', { when: { agent: { role: 'delegated' } } })]
  assert.deepEqual(names(run([doc('global.yaml', 'global', sections)], native('A'), { preset: 'standard', role: 'main' })), ['A', 'custom:main-standard'])
  assert.deepEqual(names(run([doc('global.yaml', 'global', sections)], native('A'), { preset: 'standard', role: 'delegated' })), ['A', 'custom:delegated'])
  assert.deepEqual(names(run([doc('global.yaml', 'global', sections)], native('A'), {})), ['A'])
})

test('PowerShell condition is exact and unknown tool availability does not match', () => {
  const document = doc('global.yaml', 'global', [custom('pwsh', 'PS', { when: { tools: { powershell: true } } })])
  assert.deepEqual(names(run([document], native('A'), { powershell: true })), ['A', 'custom:pwsh'])
  assert.deepEqual(names(run([document], native('A'), { powershell: false })), ['A'])
  assert.deepEqual(names(run([document], native('A'), {})), ['A'])
})

test('0.3 native order is preserved, custom gets a value in the gap, and complete/replacement/retire pass through', () => {
  const nativeSections = [
    { name: 'A', text: 'A', interpolate: true, order: -1000, complete: true, replacement: 'again' },
    { name: 'B', text: 'B', order: 100, retire: true },
  ]
  const result = composeLayers([doc('global.yaml', 'global', [custom('c', 'C', { position: { after: 'A' } })])], nativeSections, {})
  assert.deepEqual(result.sections.map(section => section.name), ['A', 'custom:c', 'B'])
  assert.equal(result.sections[0].order, -1000)
  assert.equal(result.sections[2].order, 100)
  assert.ok(result.sections[1].order > -1000 && result.sections[1].order < 100)
  assert.equal(result.sections[0].complete, true)
  assert.equal(result.sections[0].replacement, 'again')
  assert.equal(result.sections[2].retire, true)
  assert.deepEqual(result.sections.map(section => section.name), [...result.sections].sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map(section => section.name))
})

test('#13: native metadata and order stay verbatim with no custom sections; equal orders tie by code-unit name', () => {
  const nativeSections = [
    { name: 'z', text: 'Z', order: 50, complete: true, replacement: 'again' },
    { name: 'a', text: 'A', order: 50, retire: true, interpolate: false },
    { name: 'm', text: 'M', order: 10 },
  ]
  const result = composeLayers([], nativeSections, {})
  assert.deepEqual(result.sections.map(section => section.name), ['m', 'a', 'z'])
  assert.deepEqual(result.sections.map(section => section.order), [10, 50, 50])
  assert.equal(result.sections[1].retire, true)
  assert.equal(result.sections[1].interpolate, false)
  assert.equal(result.sections[2].complete, true)
  assert.equal(result.sections[2].replacement, 'again')
  assert.deepEqual(result.sections.map(section => section.name), composeLayers([], [...nativeSections].reverse(), {}).sections.map(section => section.name))
  const sortedInput = [...nativeSections].sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  assert.deepEqual(composeLayers([], sortedInput, {}).sections, sortedInput)
})

test('#13: the nine global sections keep #1 order around the persona boundary, with agent-collaboration after workload-discipline', () => {
  const order = [
    'task-control', 'state-protection', 'credential-aware-automation', 'evidence-and-research',
    'anti-unwarranted-defense', 'workload-discipline', 'agent-collaboration', 'engineering-quality',
    'engineering-execution', 'technical-communication',
  ]
  const sections = order.map(slug => custom(slug, slug.toUpperCase(), slug === 'agent-collaboration'
    ? { when: { agent: { role: 'main' }, capabilities: { delegation: true } } }
    : {}))
  const nativeSections = [
    { name: 'harness:identity', text: 'IDENTITY', order: -1000 },
    { name: 'deployment:persona-prefix', text: 'PERSONA', order: 0 },
    { name: 'plan:policy', text: 'PLAN', order: 500 },
    { name: 'tool:read', text: 'READ', order: 1100 },
    { name: 'deployment:persona-suffix', text: '', order: 10200 },
  ]
  const result = composeLayers([doc('global.yaml', 'global', sections)], nativeSections, { preset: 'standard', role: 'main', delegation: true })
  const names = result.sections.map(section => section.name)
  assert.deepEqual(names, [
    'harness:identity', 'deployment:persona-prefix',
    ...order.map(slug => `custom:${slug}`),
    'plan:policy', 'tool:read', 'deployment:persona-suffix',
  ])
  assert.ok(names.indexOf('custom:workload-discipline') < names.indexOf('custom:agent-collaboration'))
  assert.ok(names.indexOf('custom:agent-collaboration') < names.indexOf('custom:engineering-quality'))
  // Without delegation capability the conditional section is absent but the other nine keep their relative order.
  const without = composeLayers([doc('global.yaml', 'global', sections)], nativeSections, { preset: 'standard', role: 'main', delegation: false })
  assert.equal(without.sections.some(section => section.name === 'custom:agent-collaboration'), false)
  assert.deepEqual(without.sections.map(section => section.name).filter(name => name.startsWith('custom:')), order.filter(slug => slug !== 'agent-collaboration').map(slug => `custom:${slug}`))
})

test('#13: an explicit anchor lands in the numeric gap and a default custom section uses the post-persona band', () => {
  const nativeSections = [
    { name: 'deployment:persona-prefix', text: 'P', order: 0 },
    { name: 'plan:policy', text: 'PLAN', order: 500 },
    { name: 'tool:pwsh', text: 'PWSH', order: 1010 },
    { name: 'tool:read', text: 'READ', order: 1100 },
  ]
  const result = composeLayers([doc('global.yaml', 'global', [
    custom('default', 'D'),
    custom('before-plan', 'B', { position: { before: 'plan:policy' } }),
    custom('after-pwsh', 'A', { position: { after: 'tool:pwsh' } }),
  ])], nativeSections, {})
  assert.deepEqual(result.sections.map(section => section.name), [
    'deployment:persona-prefix', 'custom:default', 'custom:before-plan', 'plan:policy',
    'tool:pwsh', 'custom:after-pwsh', 'tool:read',
  ])
  const byName = new Map(result.sections.map(section => [section.name, section.order]))
  assert.ok(byName.get('custom:default') > 0 && byName.get('custom:default') < 500)
  assert.ok(byName.get('custom:before-plan') < 500 && byName.get('custom:before-plan') > 0)
  assert.ok(byName.get('custom:after-pwsh') > 1010 && byName.get('custom:after-pwsh') < 1100)
  assert.equal(byName.get('deployment:persona-prefix'), 0)
  assert.equal(byName.get('tool:read'), 1100)
  assert.deepEqual(result.index.map(entry => entry.finalIndex), result.sections.map((_, index) => index))
})

test('#13: repeated compose is deterministic and same input yields the same numeric order', () => {
  const documents = [doc('global.yaml', 'global', [
    custom('first', '1'),
    custom('second', '2', { position: { after: 'A' } }),
  ])]
  const first = composeLayers(documents, native('A', 'B'), facts)
  const second = composeLayers(documents, native('A', 'B'), facts)
  assert.deepEqual(first, second)
})

test('#15: when.capabilities.delegation is an exact conjunction and unknown facts never match', () => {
  const document = doc('global.yaml', 'global', [
    custom('delegable', 'D', { when: { agent: { role: 'main' }, capabilities: { delegation: true } } }),
  ])
  assert.deepEqual(names(run([document], native('A'), { role: 'main', delegation: true })), ['A', 'custom:delegable'])
  assert.deepEqual(names(run([document], native('A'), { role: 'main', delegation: false })), ['A'])
  assert.deepEqual(names(run([document], native('A'), { role: 'main' })), ['A'])
  assert.deepEqual(names(run([document], native('A'), { role: 'delegated', delegation: true })), ['A'])
  assert.throws(() => run([doc('global.yaml', 'global', [custom('bad', 'B', { when: { capabilities: { delegation: 'yes' } } })])]), /capabilities\.delegation must be boolean/)
  assert.throws(() => composeLayers([], native('A'), { delegation: 'yes' }), /facts\.delegation/)
})

test('#15: an optional anchor falls back to the default slot on every unavailable case while strict anchors still fail', () => {
  const natives = [
    { name: 'deployment:persona-prefix', text: 'PERSONA', order: 0 },
    { name: 'plan:policy', text: 'PLAN', order: 500 },
  ]
  const missing = composeLayers([doc('global.yaml', 'global', [
    custom('fallback', 'F', { position: { after: 'absent', optional: true } }),
  ])], natives, {})
  assert.deepEqual(missing.sections.map(section => section.name), ['deployment:persona-prefix', 'custom:fallback', 'plan:policy'])
  assert.throws(() => composeLayers([doc('global.yaml', 'global', [
    custom('strict', 'S', { position: { after: 'absent' } }),
  ])], natives, {}), /anchor absent/)

  const conditional = composeLayers([doc('global.yaml', 'global', [
    custom('anchor', 'A', { when: { agent: { role: 'delegated' } } }),
    custom('optional', 'O', { position: { after: 'custom:anchor', optional: true } }),
  ])], natives, { role: 'main' })
  assert.deepEqual(conditional.sections.map(section => section.name), ['deployment:persona-prefix', 'custom:optional', 'plan:policy'])
  const matched = composeLayers([doc('global.yaml', 'global', [
    custom('anchor', 'A', { when: { agent: { role: 'delegated' } } }),
    custom('optional', 'O', { position: { after: 'custom:anchor', optional: true } }),
  ])], natives, { role: 'delegated' })
  assert.deepEqual(matched.sections.map(section => section.name), ['deployment:persona-prefix', 'custom:anchor', 'custom:optional', 'plan:policy'])
})

test('#14: an admitted custom section that is no longer active is emitted as a retire row', () => {
  const document = doc('global.yaml', 'global', [custom('new', 'NEW')])
  const result = composeLayers([document], native('A'), facts, {
    admitted: [{ name: 'custom:old', order: 7 }, { name: 'custom:new', order: 8 }, { name: 'native:x', order: 9 }],
  })
  const old = result.sections.find(section => section.name === 'custom:old')
  assert.deepEqual(old, {
    name: 'custom:old', order: 7, text: 'The earlier instructions from custom:old no longer apply.', interpolate: false, retire: true,
  })
  assert.equal(result.sections.filter(section => section.name === 'custom:new').length, 1)
  assert.equal(result.sections.some(section => section.name === 'native:x'), false)
})

test('#13: with no native section the logical sequence is 0..N-1 and with no boundary falls back after all natives', () => {
  const noNative = composeLayers([doc('global.yaml', 'global', [custom('one', '1'), custom('two', '2')])], [], {})
  assert.deepEqual(noNative.sections.map(section => section.name), ['custom:one', 'custom:two'])
  assert.deepEqual(noNative.sections.map(section => section.order), [0, 1])

  const allPositive = composeLayers([doc('global.yaml', 'global', [custom('d', 'D')])], [
    { name: 'plan:policy', text: 'PLAN', order: 500 },
    { name: 'tool:read', text: 'READ', order: 1100 },
  ], {})
  assert.deepEqual(allPositive.sections.map(section => section.name), ['plan:policy', 'tool:read', 'custom:d'])
})

test('#13: an existing position re-anchors a native section and only its order is recomputed', () => {
  const nativeSections = [
    { name: 'A', text: 'A', order: 100 },
    { name: 'B', text: 'B', order: 200 },
    { name: 'C', text: 'C', order: 300 },
  ]
  const before = composeLayers([doc('global.yaml', 'global', [], { existing: { C: { position: { before: 'A' } } } })], nativeSections, {})
  assert.deepEqual(before.sections.map(section => section.name), ['C', 'A', 'B'])
  const orders = new Map(before.sections.map(section => [section.name, section.order]))
  assert.ok(orders.get('C') < orders.get('A'))
  assert.equal(orders.get('A'), 100)
  assert.equal(orders.get('B'), 200)

  const after = composeLayers([doc('global.yaml', 'global', [], { existing: { A: { position: { after: 'C' } } } })], nativeSections, {})
  assert.deepEqual(after.sections.map(section => section.name), ['B', 'C', 'A'])
})

test('#13: equal-order group boundary anchors work; an anchor inside the group reports a readable limitation', () => {
  const nativeSections = [
    { name: 'A', text: 'A', order: 10 },
    { name: 'B', text: 'B', order: 10 },
    { name: 'C', text: 'C', order: 20 },
  ]
  const before = composeLayers([doc('global.yaml', 'global', [custom('first', 'F', { position: { before: 'A' } })])], nativeSections, {})
  assert.deepEqual(before.sections.map(section => section.name), ['custom:first', 'A', 'B', 'C'])
  const after = composeLayers([doc('global.yaml', 'global', [custom('last', 'L', { position: { after: 'B' } })])], nativeSections, {})
  assert.deepEqual(after.sections.map(section => section.name), ['A', 'B', 'custom:last', 'C'])
  assert.throws(
    () => composeLayers([doc('global.yaml', 'global', [custom('middle', 'M', { position: { after: 'A' } })])], nativeSections, {}),
    /equal-order native group/,
  )
})
