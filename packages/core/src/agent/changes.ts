import { z } from 'zod'
import { ActionError } from '../actions/registry'
import { unpacked } from './compact'
import type { ToolKit } from './kit'
import type { Agent } from './tools'
import type { Sent } from './tools/types'

/* One tool that runs several of a module's actions: every agent carries its name, not all it can do. */

export interface LocalDef {
  name: string
  description: string
  input: z.ZodType
  /** What is run for it, when that isn't the action of its own name. */
  into?: (input: never) => Promise<{ action: string; input: object }>
}

/** One of them by name, or an error that says which there are. */
export function defOf(defs: LocalDef[], name: string) {
  const def = defs.find(d => d.name === name)
  if (!def) throw new ActionError(`There is no action “${name}” here. Use: ${defs.map(d => d.name).join(', ')}.`)
  return def
}

export const CHANGES_SCHEMA = {
  type: 'object', required: ['changes'],
  properties: { changes: { type: 'array', items: { type: 'object', required: ['action', 'input'], properties: { action: { type: 'string' }, input: { type: 'object' } } } } },
}
const given = z.object({ changes: z.array(z.object({ action: z.string(), input: z.unknown() }).strict()).min(1).max(20) }).strict()

/** All of them are looked at before the first is run. `ids`: more of the input where keys such as DF-12 become ids. */
export async function runChanges(kit: Pick<ToolKit, 'perform' | 'resolveIds' | 'signature'>, defs: LocalDef[], raw: unknown, agent: Agent, ids?: (input: Sent) => Promise<void>) {
  const parsed = given.safeParse(raw)
  if (!parsed.success) throw new ActionError('Pass changes: [{ action, input }].')
  const ready: { def: LocalDef; input: unknown }[] = []
  for (const { action, input: sent } of parsed.data.changes) {
    const def = defOf(defs, action), input = await kit.resolveIds(unpacked(sent) as Sent | undefined, false)
    if (input) await ids?.(input)
    const checked = def.input.safeParse(input ?? {})
    if (!checked.success) throw new ActionError(`${action}: ${checked.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}. It takes ${kit.signature(def)}.`)
    ready.push({ def, input: def.into ? checked.data : input })
  }
  const results: object[] = []
  for (const { def, input } of ready) {
    try {
      // Only now: it may need what the one before it made.
      const run = def.into ? await def.into(input as never) : { action: def.name, input }
      const r = await kit.perform(run.action, run.input, agent), id = (r.result as { id?: string } | null)?.id
      results.push({ summary: r.summary, ...(r.runId ? { runId: r.runId } : {}), ...(id && /make|create|plan|add/.test(def.name) ? { id } : {}) })
    } catch (e) {
      // What went before it is saved: say so, or it would be sent twice.
      if (!results.length) throw e
      return { ok: false, results, error: `${def.name}: ${(e as Error).message}`, note: `The first ${results.length} are saved; this one and what follows aren’t.` }
    }
  }
  return { ok: true, results }
}
