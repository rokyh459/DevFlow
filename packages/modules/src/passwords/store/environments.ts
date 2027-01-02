import { execute } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { ENVS } from '@devflow/core/model/environments'
import { envIdsOf, envsEntry } from '@devflow/core/secrets/envs'
import { openRecords, type Item } from './entries'
import { join, keysNow } from './lock'

/** A project's environments were kept sealed here. They are the project's own now: its list is written down once, with the same ids, so that every value stays where it was. */
export async function carryEnvironments(items: readonly Item[]): Promise<void> {
  const sealed = items.filter(i => i.entry.type === 'environments')
  for (const id of new Set(sealed.flatMap(i => i.projectId ?? []))) {
    const names = envsEntry(sealed.filter(i => i.projectId === id))?.entry.names, project = await db.projects.get(id)
    if (!names || !project || project.deletedAt || project.environments || JSON.stringify(names) === JSON.stringify(ENVS)) continue
    await execute('project.environments', { id, environments: names }, { via: 'system' })
  }
}

/** The environments something of a project is in. While Passwords is locked nobody can say, nor while some has another device's master password. */
export async function usedEnvironments(projectId: string): Promise<string[] | 'unknown'> {
  const records = await db.secrets.where('projectId').equals(projectId).filter(s => !s.deletedAt).toArray()
  if (!records.length) return []
  await join()
  const keys = keysNow()
  if (!keys) return 'unknown'
  const { items, closed } = await openRecords(keys, records)
  // What is damaged never says it, and would keep every environment for good.
  if (closed.some(c => c.why === 'other')) return 'unknown'
  return items.flatMap(i => envIdsOf(i.entry))
}

let settling: Promise<string[]> | null = null
/** What was removed while nobody could say what was in it: now it goes for good, or it is back. Gives the names of those that are. */
export const settleEnvironments = () => (settling ??= settle().finally(() => { settling = null }))
async function settle(): Promise<string[]> {
  const back: string[] = []
  for (const { id, environments } of await db.projects.filter(p => !p.deletedAt && !!p.environments?.some(e => e.removed)).toArray()) {
    const used = await usedEnvironments(id)
    if (used === 'unknown') continue
    const next = environments!.flatMap(({ removed, ...e }) => (!removed ? [e] : used.includes(e.id) ? (back.push(e.name), [e]) : []))
    await execute('project.environments', { id, environments: next }, { via: 'system' })
  }
  return back
}
