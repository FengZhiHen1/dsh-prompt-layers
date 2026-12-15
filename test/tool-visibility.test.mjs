// 0.3.0 tool visibility: the captured step declarations decide what the model can call directly.
// This is the branch used by the real agent loop; ctx.tools.getAll is only the diagnostic fallback.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toolVisible } from '../src/adapter/host.js'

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
