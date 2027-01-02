import { z } from 'zod'
import { ActionError, logActivity } from '@devflow/core/actions/registry'
import type { Agent } from '@devflow/core/agent/tools'
import { newId, nowIso } from '@devflow/core/model/ids'
import type { Entry } from '@devflow/core/secrets/entry'
import type { Env } from '@devflow/core/model/environments'
import { envIdsOf } from '@devflow/core/secrets/envs'
import { isHidden, KIND } from '@devflow/core/secrets/kinds'
import type { Item } from '../store/entries'
import { envNamed, need, shared } from './shared'

export const readInput = z.object({
  projectId: z.string(),
  names: z.array(z.string().min(1).max(200)).min(1).max(20).optional().describe('Gives their values. Without it: what there is'),
  environment: z.string().max(40).optional().describe('Of keys. Default: the first'),
}).strict()

interface Part { label: string; value: string; hidden: boolean }
/** All it has written in it, but a key's values. */
function partsOf(e: Entry, envs: readonly Env[]): Part[] {
  const ids = envIdsOf(e), named = (type: string, value: string) => (type === 'environment' ? envs.filter(x => ids.includes(x.id)).map(x => x.name).join(', ') : value)
  return [
    ...KIND[e.kind].fields.map(f => ({ label: f.label, value: named(f.type, e.fields[f.id] ?? ''), hidden: isHidden(f.type) })),
    ...Object.values(e.own).sort((a, b) => a.order - b.order).map(o => ({ label: o.label, value: o.value, hidden: o.type === 'hidden' })),
    { label: 'Sites', value: e.sites.join(' '), hidden: false },
    // People write secrets in notes.
    { label: 'Notes', value: e.notes, hidden: true },
  ].filter(p => p.value)
}
const asRecord = (parts: Part[]) => (parts.length ? { fields: Object.fromEntries(parts.map(p => [p.label, p.value])) } : {})

const LINKED = { note: 'The person keeps this one in Passwords, which agents can’t read.' }
/** `values`: also what isn't secret. Without it only which parts have something. */
function described({ entry: e }: Item, envs: readonly Env[], items: Item[], values: boolean) {
  const service = items.find(i => i.id === e.service)?.entry.title, head = { name: e.title, kind: KIND[e.kind].label, ...(service ? { service } : {}) }
  if (e.login) return { ...head, ...LINKED }
  const parts = partsOf(e, envs), open = values ? parts.filter(p => !p.hidden) : [], hidden = parts.filter(p => !open.includes(p)).map(p => p.label)
  const has = envs.filter(x => e.envs[x.id]?.value).map(x => x.name)
  return { ...head, ...asRecord(open), ...(hidden.length ? { hidden } : {}), ...(has.length ? { valueIn: has } : {}) }
}
function opened({ entry: e }: Item, envs: readonly Env[], env: Env) {
  const head = { name: e.title, kind: KIND[e.kind].label }
  if (e.login) return { ...head, ...LINKED }
  return { ...head, ...(KIND[e.kind].envs ? { environment: env.name, value: e.envs[env.id]?.value || null } : {}), ...asRecord(partsOf(e, envs)) }
}

export async function read({ projectId, names, environment }: z.infer<typeof readInput>, agent: Agent) {
  const { project, items, envs, may } = await shared(projectId), env = envNamed(envs, environment)
  if (!names) return { youMay: may, environments: envs.map(e => e.name), credentials: items.map(i => described(i, envs, items, may.includes('read'))) }
  need(may, 'read')
  const wanted = new Set(names.map(n => n.trim().toLowerCase())), found = items.filter(i => wanted.has(i.entry.title.toLowerCase()))
  const missing = [...wanted].filter(n => !found.some(i => i.entry.title.toLowerCase() === n))
  if (missing.length) throw new ActionError(`Not among its credentials: ${missing.join(', ')}. Call this without names for what there is.`, 'not_found')
  // Before they are given. What was read stays out of it: the names are only readable while Passwords is open.
  await logActivity({ id: newId(), at: nowIso(), actor: agent.name, via: 'agent', action: 'passwords.read', projectId: project.id, targets: [{ type: 'project', id: project.id }],
    summary: `Read ${found.length} credential${found.length === 1 ? '' : 's'} of ${project.name}` })
  return { credentials: found.map(i => opened(i, envs, env)) }
}
