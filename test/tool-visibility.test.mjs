// 0.3.0 tool visibility: the captured step declarations decide what the model can call directly.
// This is the branch used by the real agent loop; ctx.tools.getAll is only the diagnostic fallback.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assemblyFacts, capabilityFacts, toolVisible, visibleToolDefinitions } from '../src/adapter/host.js'

test('0.3.0 tool visibility reads context.toolStep.declarations before any registry lookup', () => {
  let lookups = 0
  const ctx = { tools: { getAll: () => { lookups++; return [{ name: 'pwsh' }] } } }
  const agent = { id: 'agent-declared' }
  assert.equal(toolVisible(ctx, { toolStep: { declarations: [{ name: 'pwsh' }] } }, agent, 'pwsh'), true)
  assert.equal(toolVisible(ctx, { toolStep: { declarations: [{ name: 'run_code' }] } }, agent, 'pwsh'), false)
  assert.equal(lookups, 0, 'a captured step declaration is authoritative, not the root listing')
})

test('0.3.0 tool visibility falls back to ctx.tools.getAll(scope) without a captured step', () => {
  const ctx = { tools: { getAll: (scope) => { assert.equal(scope.id, 'agent-fallback'); return [{ name: 'pwsh' }] } } }
  assert.equal(toolVisible(ctx, {}, { id: 'agent-fallback' }, 'pwsh'), true)
})

test('0.3.0 tool visibility reads an unavailable root as no visible tool', () => {
  const ctx = { tools: { getAll: () => { const error = new Error('unavailable'); error.code = 'TOOL_REGISTRY_UNAVAILABLE'; throw error } } }
  assert.equal(toolVisible(ctx, {}, { id: 'agent-unavailable' }, 'pwsh'), false)
})

test('0.3.0 step declarations only count for the same Agent; a foreign step falls back to the root list', () => {
  let lookups = 0
  const agent = { id: 'agent-owner' }
  const ctx = { tools: { getAll: () => { lookups++; return [{ name: 'pwsh' }] } } }
  assert.equal(toolVisible(ctx, { agent, toolStep: { agent: { id: 'other' }, declarations: [{ name: 'different' }] } }, agent, 'pwsh'), true)
  assert.equal(lookups, 1)
  assert.equal(toolVisible(ctx, { agent, toolStep: { agent, declarations: [{ name: 'different' }] } }, agent, 'pwsh'), false)
  assert.equal(lookups, 1, 'a matching captured step is authoritative')
})

test('0.3.0 delegation capability comes from the guidance section, not the configurable tool name', () => {
  const definition = { name: 'delegate_anything', guidance: { section: 'tool:subagent', order: 'TOOL_SUBAGENT', text: 'x' } }
  const ctx = { tools: { getAll: () => [definition] } }
  assert.deepEqual(capabilityFacts(ctx, {}, undefined), { powershell: false, delegation: true })
  assert.deepEqual(capabilityFacts(ctx, { toolStep: { declarations: [definition] } }, undefined), { powershell: false, delegation: true })
  assert.deepEqual(capabilityFacts(ctx, { toolStep: { declarations: [{ name: 'subagent' }] } }, undefined), { powershell: false, delegation: false })
  const missing = { tools: { getAll: () => { const error = new Error('no root'); error.name = 'ToolRegistryUnavailableError'; throw error } } }
  assert.deepEqual(capabilityFacts(missing, {}, undefined), { powershell: false, delegation: undefined })
  assert.equal(visibleToolDefinitions(missing, {}, undefined), undefined)
})

test('role is delegated only by origin subagent or depth > 0, never by parentSession alone', () => {
  const ctx = { agentPresets: { composedPreset: () => undefined }, tools: { getAll: () => [] } }
  const roleOf = (header) => assemblyFacts(ctx, { agent: { id: 'a', session: header === undefined ? undefined : { header: { id: 'a', ...header } }, options: {}, ctx: {} } }, {}).role
  assert.equal(roleOf({ origin: 'side', parentSession: 'parent' }), 'main')
  assert.equal(roleOf({ origin: 'rewind', parentSession: 'parent' }), 'main')
  assert.equal(roleOf({ origin: 'subagent' }), 'delegated')
  assert.equal(roleOf({ delegationDepth: 2 }), 'delegated')
  assert.equal(roleOf({}), 'main')
  assert.equal(roleOf(undefined), undefined)
})
