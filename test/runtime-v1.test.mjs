// runtime-v1 — independent gate against an installed DSH 0.3.0 runtime.
// Contract under test (black box, no private host access):
//   1. PromptLayersRuntime applies provider/model candidates to the Agent route visible at
//      assembly and keeps the previous complete snapshot when a candidate is invalid.
//   2. The real SystemPrompt registry accepts the Host composition: order, interpolate:false,
//      complete suppression, native multi-complete failure, and dispose rollback.
//   3. The Host wiring (injected connection stub, empty or stubbed preset roster) exposes
//      activation status and records committed vs suppressed-or-changed from 0.3.0's
//      section-delta system/message events.
//   4. The installed agent-loop calls systemUpdates inside the retry loop instead of
//      re-rendering: the model layer follows the declared route; a request-level route
//      override remains a documented limitation.
// Everything writable stays under <repo>/tmp/prompt-layers-runtime-v1 and is removed afterwards.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import * as hostPlugin from '../src/adapter/host.js'
import { PromptLayersRuntime } from '../src/adapter/runtime.js'
import { composeLayers } from '../src/core/layers.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..')
const TMP = resolve(REPO, 'tmp', 'prompt-layers-runtime-v1')
/** Verified contract generation; the anchors below were re-read on it. */
const GENERATIONS = ['0.3.0-rc.2']

after(() => {
  rmSync(TMP, { recursive: true, force: true })
})

/** Read one installed package's directory below a runtime root, bounded to the pnpm store. */
function findPackage(root, name) {
  const direct = [join(root, 'node_modules', name), join(root, 'node_modules', '.pnpm', 'node_modules', name)]
  for (const candidate of direct) if (existsSync(join(candidate, 'package.json'))) return candidate
  const store = join(root, 'node_modules', '.pnpm')
  if (!existsSync(store)) return undefined
  let scanned = 0
  for (const entry of readdirSync(store, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (++scanned > 512) break
    const candidate = join(store, entry.name, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  return undefined
}

/** Resolve one package directory's ESM entry from its published exports. */
function entryOf(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  const exported = manifest.exports?.['.']
  const relative = typeof exported === 'string'
    ? exported
    : exported?.default ?? exported?.import ?? exported?.node ?? manifest.main ?? 'lib/index.js'
  return join(directory, relative)
}

/** Load the installed runtime packages, or explain why this gate cannot run. */
const runtime = await (async () => {
  const configured = process.env.DSH_RUNTIME_DIR
  if (!configured) return { ok: false, reason: `set DSH_RUNTIME_DIR to an installed ${GENERATIONS[0]} runtime root` }
  const root = resolve(configured)
  if (!existsSync(root)) return { ok: false, reason: `DSH_RUNTIME_DIR does not exist: ${root}` }
  try {
    const cordis = findPackage(root, '@deepseek-ai/cordis')
    const systemPrompt = findPackage(root, '@deepseek-ai/dsh-system-prompt')
    const sessionData = findPackage(root, '@deepseek-ai/dsh-session-data-persisted')
    const sessionProjection = findPackage(root, '@deepseek-ai/dsh-session-projection')
    const sessionStore = findPackage(root, '@deepseek-ai/dsh-session-store')
    const llm = findPackage(root, '@deepseek-ai/dsh-llm')
    if (!cordis || !systemPrompt || !sessionData || !sessionProjection || !sessionStore || !llm) {
      return { ok: false, reason: 'no @deepseek-ai/cordis, dsh-system-prompt, dsh-session-data-persisted or dsh-session-projection under node_modules/.pnpm' }
    }
    const versions = JSON.parse(readFileSync(join(systemPrompt, 'package.json'), 'utf8')).version
    if (!GENERATIONS.includes(versions)) return { ok: false, reason: `runtime is ${versions}, this gate targets ${GENERATIONS.join(' or ')}` }
    const agentLoop = findPackage(root, '@deepseek-ai/dsh-agent-loop')
    return {
      ok: true,
      root,
      cordis: await import(pathToFileURL(entryOf(cordis)).href),
      systemPrompt: await import(pathToFileURL(entryOf(systemPrompt)).href),
      sessionData: await import(pathToFileURL(entryOf(sessionData)).href),
      sessionProjection: await import(pathToFileURL(entryOf(sessionProjection)).href),
      sessionStore: await import(pathToFileURL(entryOf(sessionStore)).href),
      llm: await import(pathToFileURL(entryOf(llm)).href),
      agentLoopEntry: agentLoop === undefined ? undefined : entryOf(agentLoop),
      version: versions,
    }
  } catch (error) {
    return { ok: false, reason: `runtime load failed: ${error.message}` }
  }
})()

const skip = runtime.ok ? false : runtime.reason

/** Write one scenario directory with template files; never touches production paths. */
function fixture(name, files) {
  const directory = join(TMP, name)
  rmSync(directory, { recursive: true, force: true })
  for (const [relative, text] of Object.entries(files)) {
    const target = join(directory, relative)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
  mkdirSync(directory, { recursive: true })
  return directory
}

/** A plugin row that publishes one stub Service for the Host's inject list. */
const stubService = (name, value) => ({ name: `stub:${name}`, apply: (ctx) => { ctx.provide(name, value) } })

/** Minimal Agent identity the Host reads: id, session header, options, and scoped context. */
function fakeAgent(id, { header = {}, options = {} } = {}) {
  return { id, session: { id, header: { id, ...header } }, ctx: {}, options }
}

/**
 * Boot one real Cordis context with the real SystemPrompt registry, stub Host services,
 * and the plugin under test. The fixture directory is the only writable state.
 */
async function hostHarness(name, files, options = {}) {
  const directory = fixture(name, files)
  const routes = []
  const state = { preset: options.preset, tools: options.tools ?? {} }
  const ctx = new (runtime.cordis.Context)()
  try {
    await ctx.plugin(runtime.sessionData.default)
    await ctx.plugin(runtime.sessionProjection.default)
    await ctx.plugin(runtime.systemPrompt.default, {
      personaPrefix: 'PERSONA-PREFIX',
      personaSuffix: 'PERSONA-SUFFIX',
    })
    ctx.systemPrompt.variable('model', () => 'stub-model')
    await ctx.plugin(stubService('connection', {
      fetch: {
        register: (route) => {
          routes.push(route)
          return () => { routes.splice(routes.indexOf(route), 1) }
        },
      },
    }))
    await ctx.plugin(stubService('agentPresets', {
      list: async () => options.roster ?? [],
      acquireScope: async (id) => ({
        key: { presetScope: id },
        [Symbol.asyncDispose]: async () => {},
      }),
      composedPreset: () => state.preset,
    }))
    await ctx.plugin(stubService('tools', {
      get: (toolName) => state.tools[toolName],
      getAll: () => Object.values(state.tools),
    }))
    if (options.beforeHost) await options.beforeHost(ctx)
    await ctx.plugin(hostPlugin, { directory, pollIntervalMs: 30000 })
    const view = async () => {
      const route = routes.find(candidate => candidate.path === '/api/prompt-layers')
      assert.ok(route, 'the Host registered its configuration route')
      const response = await route.fetch(new Request('http://localhost/api/prompt-layers'))
      return response.json()
    }
    const post = async (body) => {
      const route = routes.find(candidate => candidate.path === '/api/prompt-layers')
      assert.ok(route, 'the Host registered its configuration route')
      const response = await route.fetch(new Request('http://localhost/api/prompt-layers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }))
      return response.json()
    }
    const sessionFor = async (id) => runtime.sessionStore.Session.fromData(await ctx.sessionData.create(id), { mode: 'create' })
    return { ctx, directory, view, post, state, sessionFor }
  } catch (error) {
    await ctx.fiber.dispose()
    throw error
  }
}

const GLOBAL_LAYERS = [
  'apiVersion: prompt-layers/v1',
  'scope: global',
  'sections:',
  '  - id: custom:literal',
  "    content: 'LITERAL {{model}} KEEP'",
  '    position:',
  '      after: harness:identity',
  '    interpolate: false',
  '  - id: custom:interpolated',
  "    content: 'ON {{model}}'",
  '    position:',
  '      after: custom:literal',
  '    interpolate: true',
  '',
].join('\n')

const PROVIDER_LAYER = [
  'apiVersion: prompt-layers/v1',
  'scope: provider',
  'provider: proxy-a',
  'sections:',
  '  - id: custom:provider-only',
  '    content: PROVIDER ONLY',
  '',
].join('\n')

/** Append the assembly's section-delta message through a real Session log and deliver it. */
function appendSystemMessage(harness, session, assembly) {
  const appended = session.append('system/message', { turn: 1, step: 1, message: systemMessageFor(assembly).data.message }, { surfaceOp: 'append' })
  harness.ctx.emit('session/event', session, appended)
}

/** Append the exact section updates the Host would commit for this assembly. */
function commitAssembly(harness, session, assembly, turn = 1, step = 1) {
  const events = []
  for (const { message, intent } of assembly.systemUpdates(false)) {
    const event = session.append('system/message', { turn, step, message }, intent)
    harness.ctx.emit('session/event', session, event)
    events.push(event)
  }
  return events
}

const sectionNames = (assembly) => assembly.sections.map((section) => section.name)

/** A 0.3.0 section-delta system/message that admits the assembly's full current section list. */
function systemMessageFor(assembly) {
  const content = []
  const sections = []
  for (const section of assembly.sections) {
    if (section.retire === true) continue
    const text = (section.interpolate === false
      ? section.text
      : section.text.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (match, key) => assembly.variables[key] ?? match)).trim()
    sections.push({ name: section.name, order: section.order, state: 'active', contentIndex: content.length })
    content.push({ type: 'text', text })
  }
  return {
    type: 'system/message',
    data: {
      message: runtime.llm.createMessage({
        role: 'system',
        content,
        source: {
          kind: 'system-prompt',
          sections,
          ...(assembly.sections.some((section) => section.complete === true) ? { complete: true } : {}),
        },
      }),
    },
  }
}

// ---------------------------------------------------------------- pure runtime

test('runtime applies declared-route providers and models, retaining the last valid snapshot on failure', async () => {
  let candidate = {
    revision: 'rev-provider',
    documents: [{ path: 'providers/proxy-a.yaml', data: { apiVersion: 'prompt-layers/v1', scope: 'provider', provider: 'proxy-a', sections: [{ id: 'custom:p', content: 'P' }] } }],
  }
  const files = { load: async () => candidate, generated: async () => {} }
  const owner = new PromptLayersRuntime(files, { now: () => '2026-10-17T00:00:00.000Z' })
  const native = { sections: [{ name: 'harness:identity', text: 'IDENTITY', order: -1000 }], contexts: [], tools: [], variables: {} }

  await owner.reload()
  assert.equal(owner.status.phase, 'active')
  assert.equal(owner.status.modelLayers, 'declared-route')
  assert.equal(owner.snapshot.revision, 'rev-provider')
  assert.deepEqual(owner.assemble(native, { provider: 'proxy-a' }).sections.map(section => section.name), ['harness:identity', 'custom:p'])
  assert.deepEqual(owner.assemble(native, { provider: 'proxy-b' }).sections.map(section => section.name), ['harness:identity'])

  candidate = {
    revision: 'rev-model',
    documents: [
      { path: 'global.yaml', data: { apiVersion: 'prompt-layers/v1', scope: 'global', sections: [{ id: 'custom:g', content: 'GLOBAL' }] } },
      { path: 'providers/proxy-a/models/model-x.yaml', data: { apiVersion: 'prompt-layers/v1', scope: 'model', provider: 'proxy-a', model: 'model-x', sections: [{ id: 'custom:m', content: 'MODEL' }] } },
    ],
  }
  await owner.reload()
  assert.equal(owner.status.phase, 'active')
  assert.equal(owner.status.activeRevision, 'rev-model')
  assert.deepEqual(owner.assemble(native, { provider: 'proxy-a', model: 'model-x' }).sections.map(section => section.name), ['harness:identity', 'custom:g', 'custom:m'])
  assert.deepEqual(owner.assemble(native, { provider: 'proxy-a', model: 'model-y' }).sections.map(section => section.name), ['harness:identity', 'custom:g'])

  candidate = {
    revision: 'rev-invalid',
    documents: [
      { path: 'global.yaml', data: { apiVersion: 'prompt-layers/v1', scope: 'global', sections: [{ id: 'custom:dup', content: 'ONE' }] } },
      { path: 'duplicate.yaml', data: { apiVersion: 'prompt-layers/v1', scope: 'global', sections: [{ id: 'custom:dup', content: 'TWO' }] } },
    ],
  }
  await owner.reload()
  assert.equal(owner.status.phase, 'last-valid')
  assert.equal(owner.status.activeRevision, 'rev-model')
  assert.match(owner.status.reason, /duplicate/)
  assert.deepEqual(owner.assemble(native, { provider: 'proxy-a', model: 'model-x' }).sections.map(section => section.name), ['harness:identity', 'custom:g', 'custom:m'])

  owner.dispose()
  assert.equal(owner.status.phase, 'disabled')
  assert.equal(owner.assemble(native, {}), native)
})

test('core rejects a managed native override unless allowManagedOverride is declared', () => {
  const documents = [{
    path: 'global.yaml',
    data: { apiVersion: 'prompt-layers/v1', scope: 'global', existing: { 'deployment:persona-prefix': { content: 'OVERRIDDEN' } } },
  }]
  const native = [{ name: 'deployment:persona-prefix', text: 'NATIVE', managed: true, order: 0 }]
  assert.throws(() => composeLayers(documents, native, {}), /managed/)
  const allowed = [{
    path: 'global.yaml',
    data: {
      apiVersion: 'prompt-layers/v1',
      scope: 'global',
      existing: { 'deployment:persona-prefix': { content: 'OVERRIDDEN', allowManagedOverride: true } },
    },
  }]
  assert.equal(composeLayers(allowed, native, {}).sections[0].text, 'OVERRIDDEN')
})

// ------------------------------------------------------- real SystemPrompt registry

test('real assembly accepts Host layers: position, interpolate:false, and variable interpolation', { skip }, async () => {
  const harness = await hostHarness('compose', { 'global.yaml': GLOBAL_LAYERS })
  try {
    const agent = fakeAgent('agent-compose')
    const assembly = await harness.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.deepEqual(sectionNames(assembly), [
      'harness:identity',
      'custom:literal',
      'custom:interpolated',
      'deployment:persona-prefix',
      'deployment:persona-suffix',
    ])
    assert.equal(assembly.sections.find((section) => section.name === 'custom:literal').interpolate, false)
    const rendered = runtime.systemPrompt.renderPrompt(assembly)
    assert.match(rendered, /LITERAL \{\{model\}\} KEEP/)
    assert.match(rendered, /ON stub-model/)

    // The same assembly's section-delta system message is observed as committed.
    appendSystemMessage(harness, await harness.sessionFor(agent.id), assembly)
    const view = await harness.view()
    assert.equal(view.status.phase, 'active')
    assert.equal(view.status.modelLayers, 'declared-route')
    assert.equal(view.capabilities.modelLayers, true)
    assert.ok(view.observations.some((entry) => entry.phase === 'committed'), JSON.stringify(view.observations))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('Agent identity facts select preset and main/delegated sections', { skip }, async () => {
  const harness = await hostHarness('identity', {
    'global.yaml': [
      'apiVersion: prompt-layers/v1',
      'scope: global',
      'sections:',
      '  - id: custom:main-only',
      '    content: MAIN ONLY',
      '    when:',
      '      agent:',
      '        role: main',
      '  - id: custom:delegated',
      '    content: DELEGATED ONLY',
      '    when:',
      '      agent:',
      '        role: delegated',
      '        presets: [stub-preset]',
      '',
    ].join('\n'),
  }, { preset: 'stub-preset' })
  try {
    const main = fakeAgent('agent-main', { options: { subagentDepth: 0 } })
    const mainAssembly = await harness.ctx.systemPrompt.assemble({ agent: main, scope: main })
    assert.ok(sectionNames(mainAssembly).includes('custom:main-only'))
    assert.ok(!sectionNames(mainAssembly).includes('custom:delegated'))

    // A live root Session omits delegationDepth; the Host reads that as depth 0.
    const liveMain = fakeAgent('agent-live-main')
    const liveMainAssembly = await harness.ctx.systemPrompt.assemble({ agent: liveMain, scope: liveMain })
    assert.ok(sectionNames(liveMainAssembly).includes('custom:main-only'))
    assert.ok(!sectionNames(liveMainAssembly).includes('custom:delegated'))

    const delegated = fakeAgent('agent-delegated', { header: { origin: 'subagent', delegationDepth: 1 } })
    const delegatedAssembly = await harness.ctx.systemPrompt.assemble({ agent: delegated, scope: delegated })
    assert.ok(sectionNames(delegatedAssembly).includes('custom:delegated'))
    assert.ok(!sectionNames(delegatedAssembly).includes('custom:main-only'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('a real complete section wins over the composed layers and is observed as suppressed-or-changed', { skip }, async () => {
  const harness = await hostHarness('complete', { 'global.yaml': GLOBAL_LAYERS })
  try {
    harness.ctx.systemPrompt.section({ name: 'test:complete', order: 500, text: 'EXACT ONLY', complete: true })
    const agent = fakeAgent('agent-complete')
    const assembly = await harness.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.deepEqual(sectionNames(assembly), ['test:complete'])

    appendSystemMessage(harness, await harness.sessionFor(agent.id), assembly)
    const view = await harness.view()
    assert.ok(
      view.observations.some((entry) => entry.phase === 'suppressed-or-changed'),
      JSON.stringify(view.observations),
    )
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('two complete sections fail natively and the Host does not mask the failure', { skip }, async () => {
  const harness = await hostHarness('multi-complete', { 'global.yaml': GLOBAL_LAYERS })
  try {
    harness.ctx.systemPrompt.section({ name: 'test:complete-a', order: 500, text: 'A', complete: true })
    harness.ctx.systemPrompt.section({ name: 'test:complete-b', order: 501, text: 'B', complete: true })
    const agent = fakeAgent('agent-multi')
    await assert.rejects(
      harness.ctx.systemPrompt.assemble({ agent, scope: agent }),
      /multiple complete prompt sections are active/,
    )
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('a later prepended listener can replace sections and the commit observation reports it', { skip }, async () => {
  const harness = await hostHarness('outer-listener', { 'global.yaml': GLOBAL_LAYERS })
  try {
    harness.ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
      const result = await next()
      return { ...result, sections: result.sections.filter((section) => section.name !== 'custom:literal') }
    }, { prepend: true })
    const agent = fakeAgent('agent-outer')
    const assembly = await harness.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.ok(!sectionNames(assembly).includes('custom:literal'))
    assert.ok(sectionNames(assembly).includes('custom:interpolated'))

    appendSystemMessage(harness, await harness.sessionFor(agent.id), assembly)
    const view = await harness.view()
    assert.ok(
      view.observations.some((entry) => entry.phase === 'suppressed-or-changed'),
      JSON.stringify(view.observations),
    )
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('dispose removes every Host layer and leaves the native prompt', { skip }, async () => {
  const harness = await hostHarness('dispose', { 'global.yaml': GLOBAL_LAYERS })
  const agent = fakeAgent('agent-dispose')
  const composed = await harness.ctx.systemPrompt.assemble({ agent, scope: agent })
  assert.ok(sectionNames(composed).includes('custom:literal'))
  await harness.ctx.fiber.dispose()
  assert.equal(harness.ctx.systemPrompt, undefined)
})

// ------------------------------------------------------------- Host candidate gate

test('provider and model candidates activate on the declared route only', { skip }, async () => {
  const modelLayer = [
    'apiVersion: prompt-layers/v1',
    'scope: model',
    'provider: proxy-a',
    'model: model-x',
    'sections:',
    '  - id: custom:model-only',
    '    content: MODEL ONLY',
    '',
  ].join('\n')
  const harness = await hostHarness('declared-route', {
    'global.yaml': 'apiVersion: prompt-layers/v1\nscope: global\n',
    'providers/proxy-a.yaml': PROVIDER_LAYER,
    'models/model-x.yaml': modelLayer,
  })
  try {
    const target = fakeAgent('agent-target', { options: { provider: 'proxy-a', model: 'model-x' } })
    const targetAssembly = await harness.ctx.systemPrompt.assemble({ agent: target, scope: target })
    assert.ok(sectionNames(targetAssembly).includes('custom:provider-only'))
    assert.ok(sectionNames(targetAssembly).includes('custom:model-only'))

    const sibling = fakeAgent('agent-sibling', { options: { provider: 'proxy-a', model: 'model-y' } })
    const siblingAssembly = await harness.ctx.systemPrompt.assemble({ agent: sibling, scope: sibling })
    assert.ok(sectionNames(siblingAssembly).includes('custom:provider-only'))
    assert.ok(!sectionNames(siblingAssembly).includes('custom:model-only'))

    const view = await harness.view()
    assert.equal(view.status.phase, 'active')
    assert.equal(view.status.modelLayers, 'declared-route')
    assert.equal(view.capabilities.modelLayers, true)
    assert.ok(view.files.some((file) => file.path === 'providers/proxy-a.yaml'))
    assert.ok(view.files.some((file) => file.path === 'models/model-x.yaml'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('the assembly route wins over the creation-time Agent options', { skip }, async () => {
  const modelFile = (model, id) => [
    'apiVersion: prompt-layers/v1',
    'scope: model',
    'provider: proxy-a',
    `model: ${model}`,
    'sections:',
    `  - id: ${id}`,
    `    content: ${id.toUpperCase()}`,
    '',
  ].join('\n')
  const harness = await hostHarness('assembly-route', {
    'global.yaml': 'apiVersion: prompt-layers/v1\nscope: global\n',
    'providers/proxy-a.yaml': PROVIDER_LAYER,
    'models/model-x.yaml': modelFile('model-x', 'custom:model-x-only'),
    'models/model-y.yaml': modelFile('model-y', 'custom:model-y-only'),
  })
  try {
    // The Host's Session model selection rewrites the assembly route variables after the
    // inner waterfall (dsh-agent installModelSelection), while `agent.options` keeps the
    // default model captured at Agent creation. The composed layer must follow the former.
    harness.ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
      const assembled = await next()
      return { ...assembled, variables: { ...assembled.variables, provider: 'proxy-a', model: 'model-x' } }
    })
    const switched = fakeAgent('agent-switched', { options: { provider: 'proxy-a', model: 'model-y' } })
    const assembly = await harness.ctx.systemPrompt.assemble({ agent: switched, scope: switched })
    assert.ok(sectionNames(assembly).includes('custom:model-x-only'), sectionNames(assembly).join(' '))
    assert.ok(!sectionNames(assembly).includes('custom:model-y-only'), sectionNames(assembly).join(' '))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

test('managed native overrides need allowManagedOverride and are refused without it', { skip }, async () => {
  const refusedLayer = {
    'global.yaml': [
      'apiVersion: prompt-layers/v1',
      'scope: global',
      'existing:',
      '  deployment:persona-prefix:',
      '    content: OVERRIDDEN',
      '',
    ].join('\n'),
  }
  // With no preset roster the Host now validates the global assembly across every
  // role/powershell combination, so the document is refused during activation and the
  // native prompt survives untouched.
  const refused = await hostHarness('managed-refused', refusedLayer)
  try {
    const agent = fakeAgent('agent-managed-refused')
    const assembly = await refused.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.equal(assembly.sections.find((section) => section.name === 'deployment:persona-prefix').text, 'PERSONA-PREFIX')
    const view = await refused.view()
    assert.equal(view.status.phase, 'native-fallback')
    assert.match(view.status.reason, /managed/)
  } finally {
    await refused.ctx.fiber.dispose()
  }

  // With a roster the same document is refused during activation as well.
  const gated = await hostHarness('managed-gated', refusedLayer, { roster: [{ id: 'stub-preset' }] })
  try {
    const agent = fakeAgent('agent-managed-gated')
    const assembly = await gated.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.equal(assembly.sections.find((section) => section.name === 'deployment:persona-prefix').text, 'PERSONA-PREFIX')
    const view = await gated.view()
    assert.match(view.status.reason, /managed/)
  } finally {
    await gated.ctx.fiber.dispose()
  }

  const allowed = await hostHarness('managed-allowed', {
    'global.yaml': [
      'apiVersion: prompt-layers/v1',
      'scope: global',
      'existing:',
      '  deployment:persona-prefix:',
      '    content: OVERRIDDEN',
      '    allowManagedOverride: true',
      '',
    ].join('\n'),
  })
  try {
    const agent = fakeAgent('agent-managed-allowed')
    const assembly = await allowed.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.equal(assembly.sections.find((section) => section.name === 'deployment:persona-prefix').text, 'OVERRIDDEN')
    assert.equal((await allowed.view()).status.phase, 'active')
  } finally {
    await allowed.ctx.fiber.dispose()
  }
})

test('the PowerShell condition follows the Agent-visible pwsh tool', { skip }, async () => {
  const powershellLayer = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:pwsh',
    '    content: PWSH ONLY',
    '    when:',
    '      tools:',
    '        powershell: true',
    '',
  ].join('\n')
  const withTool = await hostHarness('pwsh-present', { 'global.yaml': powershellLayer }, {
    tools: { pwsh: { name: 'pwsh', description: 'Persistent command session.', parameters: {} } },
  })
  try {
    const agent = fakeAgent('agent-pwsh-present')
    const assembly = await withTool.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.ok(sectionNames(assembly).includes('custom:pwsh'))
    assert.equal((await withTool.view()).capabilities.powershell, 'available')
  } finally {
    await withTool.ctx.fiber.dispose()
  }

  const withoutTool = await hostHarness('pwsh-absent', { 'global.yaml': powershellLayer })
  try {
    const agent = fakeAgent('agent-pwsh-absent')
    const assembly = await withoutTool.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.ok(!sectionNames(assembly).includes('custom:pwsh'))
    assert.equal((await withoutTool.view()).capabilities.powershell, 'unavailable')
  } finally {
    await withoutTool.ctx.fiber.dispose()
  }
})

test('a PowerShell template with an optional anchor after tool:pwsh validates presets without the tool', { skip }, async () => {
  const layer = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:pwsh',
    '    content: PWSH ONLY',
    '    position:',
    '      after: tool:pwsh',
    '      optional: true',
    '    when:',
    '      tools:',
    '        powershell: true',
    '',
  ].join('\n')
  const roster = [
    { id: 'pwsh-anchor-with-tool', broken: false },
    { id: 'pwsh-anchor-without-tool', broken: false },
  ]
  const withTool = await hostHarness('pwsh-anchor-with-tool', { 'global.yaml': layer }, {
    roster,
    tools: { pwsh: { name: 'pwsh', description: 'Persistent command session.', parameters: {} } },
    beforeHost: (ctx) => { ctx.systemPrompt.section({ name: 'tool:pwsh', text: 'PWSH TOOL', order: 4 }) },
  })
  try {
    assert.equal((await withTool.view()).status.phase, 'active')
    const agent = fakeAgent('agent-pwsh-anchor-present')
    const assembly = await withTool.ctx.systemPrompt.assemble({ agent, scope: agent })
    const names = sectionNames(assembly)
    assert.ok(names.includes('custom:pwsh'))
    assert.ok(names.indexOf('custom:pwsh') > names.indexOf('tool:pwsh'))
  } finally {
    await withTool.ctx.fiber.dispose()
  }

  const withoutTool = await hostHarness('pwsh-anchor-without-tool', { 'global.yaml': layer }, { roster })
  try {
    assert.equal((await withoutTool.view()).status.phase, 'active')
    const agent = fakeAgent('agent-pwsh-anchor-absent')
    const assembly = await withoutTool.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.ok(!sectionNames(assembly).includes('custom:pwsh'))
  } finally {
    await withoutTool.ctx.fiber.dispose()
  }
})

test('a populated preset roster runs the scoped activation gate against real assemblies', { skip }, async () => {
  const harness = await hostHarness(
    'roster',
    { 'global.yaml': GLOBAL_LAYERS },
    { roster: [{ id: 'stub-preset' }] },
  )
  try {
    const view = await harness.view()
    assert.equal(view.status.phase, 'active')
    const agent = fakeAgent('agent-roster')
    const assembly = await harness.ctx.systemPrompt.assemble({ agent, scope: agent })
    assert.ok(sectionNames(assembly).includes('custom:literal'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

// ------------------------------------------------------------ late-route evidence

test('the installed agent loop captures toolStep before assembly and applies systemUpdates in the request loop (declared-route caveat)', { skip }, async () => {
  assert.ok(runtime.agentLoopEntry, 'the runtime ships @deepseek-ai/dsh-agent-loop')
  const source = readFileSync(runtime.agentLoopEntry, 'utf8')
  const capture = source.indexOf('const toolStep = ToolStep.capture(this.loopCtx.tools, this)')
  const assemble = source.indexOf('this.loopCtx.systemPrompt.assemble(')
  const loop = source.indexOf('while (true) {', assemble)
  const updates = source.indexOf('assembly.systemUpdates(!firstAttempt)', loop)
  const prepare = source.indexOf('await this.prepareRequest(turn, step, decision.selection, signal)', loop)
  const build = source.indexOf('this.buildRequest(', updates)
  assert.ok(capture > 0, 'the step captures its tool declarations')
  assert.ok(assemble > capture, 'toolStep is captured before assembly')
  assert.ok(loop > assemble, 'assembly happens before the retry loop')
  assert.ok(updates > loop, 'systemUpdates runs inside the retry loop')
  assert.ok(prepare > loop, 'request preparation runs inside the loop')
  assert.ok(build > updates, 'the request is built after the section updates are appended')
  assert.equal(source.split('systemPrompt.assemble(').length - 1, 1, 'exactly one assembly point per loop')
  assert.equal(source.split('assembly.systemUpdates(').length - 1, 1, 'exactly one section-update point per step attempt')
})

// -------------------------------------------------- #15 capability conditions

test('#15: when.capabilities.delegation selects only a main Agent with actual delegation capability', { skip }, async () => {
  const subagent = {
    name: 'delegate_anything',
    description: 'Delegate work to a subagent.',
    parameters: {},
    guidance: { section: 'tool:subagent', order: 'TOOL_SUBAGENT', text: 'guidance' },
  }
  const layer = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:collab',
    '    content: COLLAB',
    '    when:',
    '      agent:',
    '        role: main',
    '      capabilities:',
    '        delegation: true',
    '',
  ].join('\n')
  const withDelegation = await hostHarness('delegation-capable', { 'global.yaml': layer }, { tools: { delegate_anything: subagent } })
  try {
    const main = fakeAgent('agent-main-delegable')
    assert.ok(sectionNames(await withDelegation.ctx.systemPrompt.assemble({ agent: main, scope: main })).includes('custom:collab'))
    const stepped = fakeAgent('agent-main-step')
    const stepAssembly = await withDelegation.ctx.systemPrompt.assemble({
      agent: stepped, scope: stepped, toolStep: { agent: stepped, declarations: [subagent] },
    })
    assert.ok(sectionNames(stepAssembly).includes('custom:collab'))
    const delegated = fakeAgent('agent-delegated-capable', { header: { origin: 'subagent', delegationDepth: 1 } })
    assert.ok(!sectionNames(await withDelegation.ctx.systemPrompt.assemble({ agent: delegated, scope: delegated })).includes('custom:collab'))
  } finally {
    await withDelegation.ctx.fiber.dispose()
  }

  const without = await hostHarness('delegation-incapable', { 'global.yaml': layer })
  try {
    const main = fakeAgent('agent-main-incapable')
    assert.ok(!sectionNames(await without.ctx.systemPrompt.assemble({ agent: main, scope: main })).includes('custom:collab'))
  } finally {
    await without.ctx.fiber.dispose()
  }
})

test('#15: an optional tool:pwsh anchor falls back to the default slot when powershell is available but the native section is absent', { skip }, async () => {
  const layer = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:pwsh',
    '    content: PWSH ONLY',
    '    position:',
    '      after: tool:pwsh',
    '      optional: true',
    '    when:',
    '      tools:',
    '        powershell: true',
    '',
  ].join('\n')
  const harness = await hostHarness('optional-anchor-fallback', { 'global.yaml': layer }, {
    tools: { pwsh: { name: 'pwsh', description: 'Persistent command session.', parameters: {} } },
  })
  try {
    assert.equal((await harness.view()).status.phase, 'active')
    const agent = fakeAgent('agent-optional-anchor')
    const names = sectionNames(await harness.ctx.systemPrompt.assemble({ agent, scope: agent }))
    assert.ok(names.includes('custom:pwsh'))
    assert.ok(!names.includes('tool:pwsh'))
    assert.ok(names.indexOf('custom:pwsh') > names.indexOf('deployment:persona-prefix'))
    assert.ok(names.indexOf('custom:pwsh') < names.indexOf('deployment:persona-suffix'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

// ------------------------------------------------ #14 admitted withdrawal

test('#14: a committed custom section is retired when its config stops matching and re-admitted when restored', { skip }, async () => {
  const initial = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:admitted',
    '    content: ADMITTED',
    '',
  ].join('\n')
  const harness = await hostHarness('withdraw', { 'global.yaml': initial })
  try {
    const agent = fakeAgent('agent-withdraw')
    const session = await harness.sessionFor(agent.id)
    const first = await harness.ctx.systemPrompt.assemble({ agent, scope: agent, session })
    assert.ok(sectionNames(first).includes('custom:admitted'))
    commitAssembly(harness, session, first)
    assert.ok(session.readonlyView().getState('systemSections').value.sections.some(section => section.name === 'custom:admitted'))
    assert.ok((await harness.view()).observations.some(entry => entry.phase === 'committed'))

    writeFileSync(join(harness.directory, 'global.yaml'), 'apiVersion: prompt-layers/v1\nscope: global\n')
    await harness.post({ action: 'reload' })
    const second = await harness.ctx.systemPrompt.assemble({ agent, scope: agent, session })
    const retired = second.sections.find(section => section.name === 'custom:admitted')
    assert.ok(retired, 'the admitted custom section is explicitly withdrawn')
    assert.equal(retired.retire, true)
    assert.equal(retired.interpolate, false)
    assert.equal(retired.text, 'The earlier instructions from custom:admitted no longer apply.')
    commitAssembly(harness, session, second)
    assert.equal(session.readonlyView().getState('systemSections').value.sections.some(section => section.name === 'custom:admitted'), false)

    writeFileSync(join(harness.directory, 'global.yaml'), initial)
    await harness.post({ action: 'reload' })
    const third = await harness.ctx.systemPrompt.assemble({ agent, scope: agent, session })
    assert.ok(sectionNames(third).includes('custom:admitted'))
    commitAssembly(harness, session, third)
    assert.ok(session.readonlyView().getState('systemSections').value.sections.some(section => section.name === 'custom:admitted'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})

// ------------------------------------------------ #16/#17 observations

test('#16/#17: observations follow the Host systemSections state and record request/header route evidence', { skip }, async () => {
  const initial = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:one',
    '    content: ONE',
    '  - id: custom:two',
    '    content: TWO',
    '',
  ].join('\n')
  const reordered = [
    'apiVersion: prompt-layers/v1',
    'scope: global',
    'sections:',
    '  - id: custom:two',
    '    content: TWO',
    '  - id: custom:one',
    '    content: ONE',
    '',
  ].join('\n')
  const harness = await hostHarness('observations-route', { 'global.yaml': initial })
  try {
    const agent = fakeAgent('agent-observations', { options: { provider: 'proxy-a', model: 'model-x' } })
    const session = await harness.sessionFor(agent.id)
    const first = await harness.ctx.systemPrompt.assemble({ agent, scope: agent, session })
    commitAssembly(harness, session, first)
    let view = await harness.view()
    const committed = view.observations.filter(entry => entry.phase === 'committed')
    assert.ok(committed.length >= 1)
    assert.ok(committed.at(-1).sectionIds.includes('custom:one'))
    assert.equal(committed.at(-1).expectedHash, committed.at(-1).actualHash)
    assert.ok(view.observations.some(entry => entry.phase === 'assembled-preview' && entry.revision))

    const headerEvent = session.append('request/header', {
      header: { config: { provider: 'proxy-a', model: 'model-x' } }, reason: 'initial',
    })
    harness.ctx.emit('session/event', session, headerEvent)
    view = await harness.view()
    assert.ok(view.observations.some(entry => entry.phase === 'request-route-match'))
    const mismatchEvent = session.append('request/header', {
      header: { config: { provider: 'proxy-b', model: 'model-x' } }, reason: 'change',
    })
    harness.ctx.emit('session/event', session, mismatchEvent)
    view = await harness.view()
    assert.ok(view.observations.some(entry => entry.phase === 'request-route-mismatch'))

    // An order-only change is compared against the Host state, not the single delta text.
    writeFileSync(join(harness.directory, 'global.yaml'), reordered)
    await harness.post({ action: 'reload' })
    const before = (await harness.view()).observations.length
    const second = await harness.ctx.systemPrompt.assemble({ agent, scope: agent, session })
    commitAssembly(harness, session, second)
    view = await harness.view()
    assert.ok(view.observations.slice(before).some(entry => entry.phase === 'committed'))
    const state = session.readonlyView().getState('systemSections').value
    assert.ok(state.sections.find(section => section.name === 'custom:two').order < state.sections.find(section => section.name === 'custom:one').order)

    // needsRebuild is distinguishable from an ordinary committed state.
    const summary = session.append('compaction/summary', {
      compactionId: 'c1', summary: [], shadowedRange: { start: 0, end: 0 }, shadowedSeqs: [],
      shadowedTokenCount: 0, provider: 'proxy-a', model: 'model-x',
    })
    harness.ctx.emit('session/event', session, summary)
    view = await harness.view()
    assert.ok(view.observations.some(entry => entry.phase === 'suppressed-or-changed' && entry.reason === 'needs-rebuild'))
  } finally {
    await harness.ctx.fiber.dispose()
  }
})
