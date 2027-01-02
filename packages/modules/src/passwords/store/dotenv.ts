import { entryOf, type Entry } from '@devflow/core/secrets/entry'
import type { EnvLine } from '@devflow/core/secrets/dotenv'
import { isPublicName, serviceOfName, type Known } from '@devflow/core/secrets/services'
import { addEntries, saveEntry, type Item } from './entries'

export interface Found extends EnvLine { /** The key that has this name already. */ key?: Item; state: 'new' | 'changed' | 'same' }
/** What the lines of a .env would do to a project's keys in one environment. */
export function compare(lines: readonly EnvLine[], keys: readonly Item[], env: string): Found[] {
  const byName = new Map(keys.map(k => [k.entry.title, k]))
  return lines.map(line => {
    const key = byName.get(line.name)
    return { ...line, key, state: !key ? 'new' : key.entry.envs[env]?.value === line.value ? 'same' : 'changed' }
  })
}

const sameName = (known: Known) => (i: Item) => i.entry.title.toLowerCase() === known.name.toLowerCase()
/** Known services that new keys belong to and the project doesn't have yet. */
export function newServices(found: readonly Found[], services: readonly Item[]): Known[] {
  const known = found.filter(f => !f.key).map(f => serviceOfName(f.name)).filter(s => s !== undefined)
  return [...new Set(known)].filter(s => !services.some(sameName(s)))
}

/** New keys, new values for those that are there, and the services in `add`. */
export async function takeLines(projectId: string, env: string, found: readonly Found[], services: readonly Item[], add: readonly Known[]): Promise<void> {
  const made = await addEntries(add.map(s => ({ projectId, entry: entryOf({ kind: 'service', title: s.name, sites: [s.site], fields: { ...s.fields } }) })))
  const serviceOf = (name: string) => {
    const known = serviceOfName(name), at = known ? add.indexOf(known) : -1
    return known ? services.find(sameName(known))?.id ?? made[at] ?? null : null
  }
  const put = (e: Entry, value: string): Entry => ({ ...e, envs: { ...e.envs, [env]: { ...(e.envs[env] ?? { before: '', until: null }), value } } })
  await addEntries(found.filter(f => !f.key).map(f => ({ projectId, entry: put(entryOf({
    kind: 'key', title: f.name, service: serviceOf(f.name), fields: isPublicName(f.name) ? { open: 'Public' } : {},
  }), f.value) })))
  for (const f of found) if (f.key && f.state === 'changed') await saveEntry(f.key.id, projectId, now => put(now!, f.value))
}
