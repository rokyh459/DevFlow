import { z } from 'zod'
import { ActionError } from '@devflow/core/actions/registry'
import type { ToolKit } from '@devflow/core/agent/kit'
import type { Agent } from '@devflow/core/agent/tools'
import { entryOf, type Entry, type Kind } from '@devflow/core/secrets/entry'
import { OF_PROJECT } from '@devflow/core/secrets/kinds'
import { isPublicName } from '@devflow/core/secrets/services'
import { saveEntry, type By, type Item } from '../store/entries'
import { filled } from './fill'
import { need, shared, type Shared } from './shared'

const text = z.string().max(20_000), name = z.string().trim().min(1).max(200)
const change = z.object({
  do: z.enum(['add', 'change', 'delete']),
  name: name.describe('Of the credential'),
  kind: z.enum(OF_PROJECT as [Kind, ...Kind[]]).optional().describe('For add. Default: key'),
  rename: name.optional(),
  value: text.optional().describe('Of a key'),
  environment: z.string().max(40).optional().describe('Where value goes. Default: the first'),
  fields: z.record(z.string(), text).optional().describe('By label, such as Host, Password. Environments: names with commas'),
  ownFields: z.record(z.string().trim().min(1).max(100), text).optional().describe('Others, by any label'),
  service: z.string().max(200).nullable().optional().describe('Name of the service it belongs to'),
  sites: z.array(z.string().max(2000)).max(30).optional(),
  notes: text.optional(),
}).strict()
export const writeInput = z.object({ projectId: z.string(), changes: z.array(change).min(1).max(20) }).strict()
type Change = z.infer<typeof change>

const named = (items: readonly Item[], title: string) => items.filter(i => i.entry.title.trim().toLowerCase() === title.trim().toLowerCase())
function one(items: readonly Item[], title: string): Item {
  const [found, other] = named(items, title)
  if (!found) throw new ActionError(`There is no credential “${title}”. Call credentials for what there is.`, 'not_found')
  if (other) throw new ActionError(`More than one is called “${title}”. Ask the person to give them different names.`, 'conflict')
  return found
}
function free(items: readonly Item[], title: string, own?: string) {
  if (named(items, title).some(i => i.id !== own)) throw new ActionError(`There is already a credential “${title}”.`, 'conflict')
}

function next(entry: Entry, c: Change, { items, envs }: Shared): Entry {
  const e = filled(entry, c, envs)
  if (c.rename) e.title = c.rename
  if (c.service !== undefined) e.service = c.service ? one(items.filter(i => i.entry.kind === 'service'), c.service).id : null
  if (e.service && e.kind === 'service') throw new ActionError('A service doesn’t belong to another one.')
  return e
}

async function run(c: Change, at: Shared, kit: ToolKit, agent: Agent) {
  const by: By = { keys: at.keys, via: 'agent', actor: agent.name, session: agent.session }, projectId = at.project.id
  if (c.do === 'add') {
    if (c.rename) throw new ActionError('rename is for change.')
    free(at.items, c.name)
    const kind = c.kind ?? 'key', start = entryOf({ kind, title: c.name, fields: kind === 'key' && isPublicName(c.name) ? { open: 'Public' } : {} })
    await saveEntry(null, projectId, () => next(start, c, at), by)
    return
  }
  const item = one(at.items, c.name)
  if (c.do === 'delete') { await kit.perform('secret.delete', { id: item.id }, agent); return }
  if (item.entry.login) throw new ActionError(`“${c.name}” is kept in Passwords, which agents can’t change.`)
  if (c.kind && c.kind !== item.entry.kind) throw new ActionError('Its kind can’t be changed. Add another one.')
  if (c.rename) free(at.items, c.rename, item.id)
  await saveEntry(item.id, projectId, now => next(now!, c, at), by)
}

/** One after the other: each sees what the one before it made, and what is allowed is asked again. */
export async function write({ projectId, changes }: z.infer<typeof writeInput>, kit: ToolKit, agent: Agent) {
  const { may } = await shared(projectId), done: string[] = []
  for (const c of changes) need(may, c.do)
  for (const c of changes) {
    try {
      const at = await shared(projectId)
      need(at.may, c.do)
      await run(c, at, kit, agent)
      done.push(`${c.do} ${c.name}`)
    } catch (e) {
      // What went before it is saved: say so, or it would be sent twice.
      if (!done.length) throw e
      return { ok: false, done, error: `${c.do} ${c.name}: ${(e as Error).message}`, note: 'Those in done are saved; this one and what follows aren’t.' }
    }
  }
  return { ok: true, done }
}
