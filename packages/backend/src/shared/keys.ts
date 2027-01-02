import { nextNumber } from '@devflow/core/actions/entities/shared'
import { nowIso, uniqueKey } from '@devflow/core/model/ids'
import { db } from '@devflow/core/database/db'
import { type Gone, settlePlaces } from './places'

/**
 * Two computers can give the same number or key to different things while offline. The older one keeps it;
 * the other gets the next free one and remembers its old key. Says what it changed.
 */
export async function settleKeys(): Promise<{ table: 'projects' | 'tasks'; id: string }[]> {
  const changed: { table: 'projects' | 'tasks'; id: string }[] = []
  const projects = (await db.projects.toArray()).sort((a, b) => a.id.localeCompare(b.id))
  const keys = new Set<string>()
  for (const p of projects) {
    if (keys.has(p.key)) {
      const key = uniqueKey(p.key, projects.map(x => x.key))
      for (const t of await db.tasks.where('projectId').equals(p.id).toArray()) {
        if (!t.number) continue
        await db.tasks.update(t.id, { aliases: [...new Set([...t.aliases, `${p.key}-${t.number}`])], updatedAt: nowIso() })
        changed.push({ table: 'tasks', id: t.id })
      }
      p.key = key
      await db.projects.update(p.id, { key, updatedAt: nowIso() })
      changed.push({ table: 'projects', id: p.id })
    }
    keys.add(p.key)
    const seen = new Set<number>()
    const tasks = (await db.tasks.where('projectId').equals(p.id).toArray()).sort((a, b) => a.id.localeCompare(b.id))
    for (const t of tasks) {
      if (t.number && !seen.has(t.number)) { seen.add(t.number); continue }
      const number = await nextNumber(p)
      seen.add(number)
      await db.tasks.update(t.id, { number, aliases: t.number ? [...t.aliases, `${p.key}-${t.number}`] : t.aliases, updatedAt: nowIso() })
      changed.push({ table: 'tasks', id: t.id })
    }
  }
  return changed
}

/** Only looked at first, as a transaction over everything makes the rest wait. */
export async function settlePlacesIfNeeded(gone?: Gone) {
  if ((await settlePlaces(gone, true)).length) await db.transaction('rw', db.tables, async () => { await settlePlaces(gone) })
}

/** Settle them, and what lost its place, if there is anything to settle. */
export async function settleIfNeeded(gone?: Gone) {
  const twice = (list: unknown[]) => new Set(list).size !== list.length
  await settlePlacesIfNeeded(gone)
  const [projects, tasks] = await Promise.all([db.projects.toArray(), db.tasks.toArray()])
  if (twice(projects.map(p => p.key)) || twice(tasks.filter(t => t.number && t.projectId).map(t => `${t.projectId}/${t.number}`))) await db.transaction('rw', db.tables, settleKeys)
}
