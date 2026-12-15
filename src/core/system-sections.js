// system-sections — read DSH 0.3 section-delta system messages into effective prompt state.
// Boundary: comparison only; callers hash the structure and never keep prompt bodies in observations.
import { createHash } from 'node:crypto'

/** Initial committed state for a Session (the Host's SectionAdmissions initial value). */
export function emptySystemSections() {
  return { sections: new Map(), complete: false, needsRebuild: false }
}

/** Text block at a source-record index; an absent or non-text block reads as empty. */
function textAt(message, index) {
  const block = message?.content?.[index]
  return block?.type === 'text' ? block.text : ''
}

/**
 * Apply one Session event to the committed system-section state.
 * A 0.3 system/message carries only its section changes: active records replace
 * one source text (contentIndex), retired records withdraw a source, and reset
 * replaces the whole state. A message without source.sections is a legacy
 * whole-prompt message, which the Host treats as requiring a rebuild.
 * @param {{sections: Map, complete: boolean, needsRebuild: boolean}} state - prior state; not mutated.
 * @param {object} event - Session event of any type.
 * @returns the next state with a new Map.
 */
export function applySystemMessage(state, event) {
  if (event?.type === 'compaction/summary') return state.needsRebuild ? state : { ...state, needsRebuild: true }
  if (event?.type !== 'system/message') return state
  const message = event.data?.message
  const source = message?.source
  if (source?.sections === undefined) return { sections: new Map(), complete: false, needsRebuild: true }
  if (source.reset !== true && source.sections.length === 0) return state
  const sections = new Map(source.reset === true ? [] : state.sections)
  for (const record of source.sections) {
    if (record.state === 'retired') {
      sections.delete(record.name)
      continue
    }
    sections.set(record.name, { name: record.name, order: record.order, text: textAt(message, record.contentIndex) })
  }
  return {
    sections,
    complete: source.complete === true,
    needsRebuild: source.reset === true ? false : state.needsRebuild,
  }
}

/** Stable structural digest for comparing a committed state with the expected assembly. */
export function systemSectionsDigest(sections) {
  const rows = [...sections]
    .filter(section => typeof section?.text === 'string' && section.text.trim().length > 0)
    .map(section => [section.name, section.order, section.text.trim()])
    .sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}

/** Substitute the simple `{{name}}` prompt variables the Host renders in section text. */
function interpolate(text, variables) {
  return text.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (match, name) => variables[name] ?? match)
}

/**
 * The sections an assembly commits: interpolate unless literal, trim, drop empty.
 * Mirrors the Host's renderedSections for an assembly with no retired notices.
 * @param {Array<{name: string, text: string, order: number, interpolate?: boolean, retire?: boolean}>} sections - post-waterfall assembly sections.
 * @param {Record<string, string | undefined>} variables - the assembly's prompt variables.
 * @returns the expected active section list in the committed state.
 */
export function renderedSystemSections(sections, variables) {
  const result = []
  for (const section of sections) {
    if (section.retire === true) continue
    const raw = section.interpolate === false ? section.text : interpolate(section.text, variables ?? {})
    const text = raw.trim()
    if (text.length === 0) continue
    result.push({ name: section.name, order: section.order, text })
  }
  return result
}
