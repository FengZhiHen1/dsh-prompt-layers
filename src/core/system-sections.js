// system-sections — structural digests for the Host's committed system-section state.
// Boundary: comparison only; callers hash the structure and never keep prompt bodies in observations.
import { createHash } from 'node:crypto'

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
