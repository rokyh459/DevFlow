import { db } from '../database/db'
import { buildPlan } from '../model/plan'
import type { Doc, Milestone, Phase, Task } from '../model/schemas'
import { bytesToBase64 } from '../b64'
import { bytesOf } from '../google/files'
import type { LiveData } from './render'

/** `only`: read just these files, wherever they are kept, for a page that carries them. Else the project's own that are on this device. */
export async function liveData(projectId: string | null, only?: ReadonlySet<string>): Promise<LiveData | null> {
  const project = projectId ? await db.projects.get(projectId) : null
  if (projectId && !project) return null
  // A doc outside a project has no roadmap to show, but can still show the files next to it.
  const own = <T>(table: string) => (projectId ? db.table<T>(table).where('projectId').equals(projectId).toArray() : Promise.resolve([] as T[]))
  const [phases, milestones, tasks, docs] = await Promise.all([
    own<Phase>('phases'), own<Milestone>('milestones'), own<Task>('tasks'),
    only ? db.docs.bulkGet([...only]).then(l => l.filter(d => !!d)) : projectId ? own<Doc>('docs') : db.docs.filter(d => !d.projectId).toArray(),
  ])
  const files: LiveData['files'] = new Map()
  for (const doc of docs) {
    if (doc.format !== 'file' || doc.deletedAt) continue
    const row = await db.files.get(doc.id)
    if (row) files.set(doc.id, { doc, data: row.data })
    else if (only && !doc.file?.linked) try { files.set(doc.id, { doc, data: bytesToBase64(await bytesOf(doc)) }) } catch { /* it says that it isn't here */ }
  }
  return { project: project ?? null, plan: buildPlan(phases, milestones, tasks, new Date().toISOString().slice(0, 10)), tasks, files, statuses: await db.statuses.toArray() }
}
