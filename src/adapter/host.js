// host — wires snapshots, scoped assembly, and authenticated configuration UI.
// Boundary: no private registry access or post-route message mutation.
import z from '@deepseek-ai/schemastery'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createConfigurationParser } from '../core/configuration.js'
import { composeLayers } from '../core/layers.js'
import { renderedSystemSections, systemSectionsDigest } from '../core/system-sections.js'
import { ConfigurationFiles } from './files.js'
import { PromptLayersRuntime } from './runtime.js'
import { PromptLayersApplication, loadTemplates } from './application.js'

/** Stable package/plugin identifier. */
export const name = 'dsh-prompt-layers'
/** Services needed for scoped matching and authenticated browser operations. */
export const inject = ['systemPrompt', 'agentPresets', 'tools', 'connection', 'sessionProjections']
/** Lightweight settings; prompt text remains in YAML and Markdown. */
export const Config = z.object({
  directory: z.string().default(''),
  pollIntervalMs: z.number().min(250).max(30000).default(1000),
})

/**
 * The tool definitions that govern a step. In 0.3.0 the step's captured
 * declarations are the entries its model can call directly; the root registry
 * may be a PTC root, where ctx.tools only lists run_code. Without a captured
 * step (diagnostics, validation), read the scope's root entries. Returns
 * undefined when no registry is available (the capability is unknown).
 */
export function visibleToolDefinitions(ctx, context, agent) {
  const step = context?.toolStep
  const declarations = step?.declarations
  const owner = context?.agent ?? context?.scope ?? agent
  // dsh-tools trusts the captured list only when the step belongs to this Agent.
  if (Array.isArray(declarations) && (step.agent === undefined || owner === undefined || step.agent === owner)) return declarations
  try {
    return ctx.tools.getAll(owner)
  } catch (error) {
    if (error?.code === 'TOOL_REGISTRY_UNAVAILABLE' || error?.name === 'ToolRegistryUnavailableError') return undefined
    throw error
  }
}

/** Whether this step declares a named tool (unknown availability never matches). */
export function toolVisible(ctx, context, agent, name) {
  const definitions = visibleToolDefinitions(ctx, context, agent)
  return Array.isArray(definitions) && definitions.some(definition => definition?.name === name)
}

/**
 * Capability facts shared by runtime assembly, validateHost, preview and status.
 * PowerShell is declared by a `pwsh` tool definition; delegation capability is
 * the dsh-tool-subagent guidance section (`guidance.section === 'tool:subagent'`,
 * independent of the configurable tool name). Unknown tool availability leaves
 * delegation undefined so a conditional section does not match.
 */
export function capabilityFacts(ctx, context, agent) {
  const definitions = visibleToolDefinitions(ctx, context, agent)
  if (definitions === undefined) return { powershell: false, delegation: undefined }
  return {
    powershell: definitions.some(definition => definition?.name === 'pwsh'),
    delegation: definitions.some(definition => definition?.guidance?.section === 'tool:subagent'),
  }
}

/**
 * Extract Agent identity, the route this assembly actually runs on, and
 * presentation-independent tool facts.
 *
 * The route comes from the assembly's `provider`/`model` variables, read after
 * `next()`: the Host's Session model selection overwrites them inside this
 * waterfall, so they are what the rendered prompt and the follow-up request use.
 * `agent.options` only keeps the default model captured when the Agent was
 * created, which drifts from the Session route on every model switch, so it is
 * the fallback for assemblies that declare no route.
 */
export function assemblyFacts(ctx, context, assembly) {
  const agent = context.agent
  if (!agent) return {}
  const header = agent.session?.header
  const depths = [header?.delegationDepth, agent.options?.subagentDepth].filter(value => Number.isSafeInteger(value) && value >= 0)
  // The Host treats an omitted delegationDepth as 0 (subagent delegationDepthOf()).
  // `parentSession` alone is not subagent evidence (side/rewind sessions have one).
  const role = header?.origin === 'subagent' || depths.some(value => value > 0)
    ? 'delegated' : header === undefined ? undefined : 'main'
  const capability = capabilityFacts(ctx, context, agent)
  const route = assemblyRoute(assembly, agent)
  return {
    preset: ctx.agentPresets.composedPreset(agent.ctx),
    role,
    powershell: capability.powershell,
    delegation: capability.delegation,
    provider: route.provider,
    model: route.model,
  }
}

/**
 * Read the route this assembly is rendered for: the waterfall variables when the
 * Host resolved a provider/model pair, otherwise the creation-time options.
 * @param assembly - post-waterfall assembly whose variables carry the Session route.
 * @param agent - the Agent being assembled.
 * @returns the provider/model pair, possibly with undefined members.
 */
function assemblyRoute(assembly, agent) {
  const provider = assembly?.variables?.provider
  const model = assembly?.variables?.model
  if (typeof provider === 'string' && provider.length > 0 && typeof model === 'string' && model.length > 0) {
    return { provider, model }
  }
  return { provider: agent.options?.provider, model: agent.options?.model }
}

/**
 * Read the Host-maintained systemSections projection state for one session.
 * The Session data view is the authoritative committed state; the registry
 * accessor is its deprecated fallback. Returns undefined when unknown.
 * Known, unverified limitation: a batch session/event append can have folded
 * the sessionData states to the end of the batch before ordinary listeners
 * run (dsh-session-projection documents this), so a read in a single-event
 * callback may see the batch tail. The normal single-event append path is exact.
 */
function systemSectionsState(ctx, session) {
  try {
    const view = typeof session?.readonlyView === 'function' ? session.readonlyView() : undefined
    const entry = view?.getState?.('systemSections')
    if (entry !== undefined) return entry?.meta?.error === true ? undefined : entry?.value
    return ctx.sessionProjections?.stateOf?.(session, 'systemSections')
  } catch {
    return undefined
  }
}

/** Names and orders only: prompt text never enters observation memory. */
function admittedCustomSections(ctx, session) {
  const state = systemSectionsState(ctx, session)
  if (!state || !Array.isArray(state.sections)) return undefined
  const admitted = []
  for (const section of state.sections) {
    if (typeof section?.name === 'string' && section.name.startsWith('custom:') && Number.isFinite(section.order)) {
      admitted.push({ name: section.name, order: section.order })
    }
  }
  return admitted
}

/** Mount one complete snapshot owner and release every observer on unload. */
export async function apply(ctx, config = {}) {
  const configured = config.directory || (process.env.DSH_HOME ? resolve(process.env.DSH_HOME, 'prompt-layers') : undefined)
  if (!configured) throw new Error('prompt-layers requires DSH_HOME or an explicit directory')
  const schema = JSON.parse(await readFile(new URL('../../prompt-layers.schema.json', import.meta.url), 'utf8'))
  const parse = createConfigurationParser(schema)
  const files = new ConfigurationFiles(resolve(configured), parse)
  let validating = false
  const runtime = new PromptLayersRuntime(files, { async validateHost(documents) {
    validating = true
    try {
      const roster = await ctx.agentPresets.list()
      // Validate every configured target, not only the global/default composition.
      const targets = documents
        .filter(document => document.data.scope !== 'global')
        .map(document => ({ provider: document.data.provider, model: document.data.model }))
      const validationSelection = { provider: 'prompt-layers-validation', model: 'prompt-layers-validation' }
      const check = (native, base, capability) => {
        const sections = native.sections.map(section => ({ ...section, managed: true }))
        for (const target of [{}, ...targets]) for (const role of ['main', 'delegated']) {
          composeLayers(documents, sections, { ...base, ...target, role, ...capability })
        }
      }
      if (roster.length === 0) {
        check(await ctx.systemPrompt.assemble({ modelSelection: validationSelection }), {}, capabilityFacts(ctx, {}, undefined))
      }
      for (const preset of roster.slice(0, 64)) {
        if (preset.broken) continue
        const lease = await ctx.agentPresets.acquireScope(preset.id)
        try {
          const context = { scope: lease.key }
          check(await ctx.systemPrompt.assemble({ ...context, modelSelection: validationSelection }), { preset: preset.id }, capabilityFacts(ctx, context, undefined))
        } finally { await lease[Symbol.asyncDispose]() }
      }
    } finally { validating = false }
  } })
  const application = new PromptLayersApplication(files, runtime, parse, await loadTemplates(), async () => {
    const llm = ctx.get('llm')
    if (!llm) return []
    const routes = []
    for (const provider of llm.listProviders().slice(0, 32)) {
      const models = await llm.listModels(provider.id)
      for (const model of models.slice(0, 256)) routes.push({ provider: provider.id, model: model.id })
    }
    return routes
  }, () => {
    const capability = capabilityFacts(ctx, {}, undefined)
    return {
      modelLayers: true,
      powershell: capability.powershell ? 'available' : 'unavailable',
      delegation: capability.delegation === undefined ? 'unknown' : capability.delegation ? 'available' : 'unavailable',
      reason: 'Model layers follow the provider/model this step is assembled for; 0.3.0-rc.2 agent/request cannot change provider/model (use agent.model.select() before step preparation)',
    }
  })
  const expected = new Map()
  let polling = false
  const logFailure = error => ctx.logger.warn(`prompt-layers: ${error.message}`)
  ctx.effect(() => async () => {
    runtime.dispose()
    expected.clear()
    await files.generated(runtime.status, { observations: [] })
  }, 'prompt-layers.runtime')
  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembly = await next()
    if (validating && !context.agent) return assembly
    const facts = assemblyFacts(ctx, context, assembly)
    const admitted = context.session ? admittedCustomSections(ctx, context.session) : undefined
    const result = runtime.assemble(assembly, facts, admitted)
    // Host steps always pass context.session; the Agent's own Session id is the same identity.
    const sessionId = context.session?.id ?? context.agent?.session?.id
    if (sessionId && result !== assembly) {
      // Keep only a structural digest and IDs; no prompt bodies enter observation memory.
      const expectedSections = renderedSystemSections(result.sections, result.variables)
      if (expected.size >= 64 && !expected.has(sessionId)) expected.delete(expected.keys().next().value)
      expected.set(sessionId, {
        hash: systemSectionsDigest(expectedSections),
        complete: result.sections.some(section => section.complete === true),
        revision: runtime.snapshot?.revision,
        route: { provider: facts.provider ?? null, model: facts.model ?? null },
      })
    }
    return result
  }, { prepend: true })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'request/header') {
      const expectation = expected.get(session.id)
      if (!expectation) return
      const config = event.data?.header?.config
      const provider = typeof config?.provider === 'string' ? config.provider : null
      const model = typeof config?.model === 'string' ? config.model : null
      const matches = provider !== null && model !== null
        && provider === expectation.route?.provider && model === expectation.route?.model
      runtime.record({
        phase: matches ? 'request-route-match' : 'request-route-mismatch',
        revision: expectation.revision,
        route: { provider, model },
      })
      runtime.publish().catch(logFailure)
      return
    }
    if (event.type !== 'system/message' && event.type !== 'compaction/summary') return
    const expectation = expected.get(session.id)
    if (!expectation) return
    // Batch caveat: this projection read may already see the batch tail (see systemSectionsState).
    const state = systemSectionsState(ctx, session)
    if (!state || !Array.isArray(state.sections)) return
    const digest = systemSectionsDigest(state.sections)
    const same = !state.needsRebuild && state.complete === expectation.complete
      && digest === expectation.hash
    const reason = same ? undefined
      : state.needsRebuild ? 'needs-rebuild'
        : state.complete !== expectation.complete ? 'complete-mismatch' : 'digest-mismatch'
    runtime.record({
      phase: same ? 'committed' : 'suppressed-or-changed',
      ...(reason === undefined ? {} : { reason }),
      revision: expectation.revision,
      expectedHash: expectation.hash,
      actualHash: digest,
      complete: state.complete === true,
      sectionIds: state.sections.map(section => section.name),
    })
    runtime.publish().catch(logFailure)
  })
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/prompt-layers', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'GET') return Response.json(await application.view())
        const text = await request.text()
        if (Buffer.byteLength(text) > 2 * 1024 * 1024) return Response.json({ error: 'Request exceeds 2 MiB' }, { status: 413 })
        return Response.json(await application.execute(JSON.parse(text)))
      } catch (error) {
        return Response.json({ error: error.message }, { status: /REVISION_CONFLICT/.test(error.message) ? 409 : 400 })
      }
    },
  }), 'prompt-layers.api')
  await runtime.reload()
  // Polling handles atomic file replacement on Windows and excludes generated writes.
  const timer = setInterval(() => {
    if (polling || runtime.disposed) return
    polling = true
    runtime.reload().catch(logFailure).finally(() => { polling = false })
  }, config.pollIntervalMs ?? 1000)
  timer.unref()
  ctx.effect(() => () => clearInterval(timer), 'prompt-layers.poll')
}
