import { db } from '../../database/db'
import { buildPlan } from '../model/plan'
import type { Doc } from '../model/schemas'
import { setHtmlExporter } from '../actions/repoActions'
import css from './doc.css?inline'
import { renderHtmlDoc, standalone, type LiveData } from './render'

export async function liveData(projectId: string): Promise<LiveData | null> {
  const project = await db.projects.get(projectId)
  if (!project) return null
  const own = <T>(table: string) => db.table<T>(table).where('projectId').equals(projectId).toArray()
  const [phases, milestones, tasks, docs] = await Promise.all([own<any>('phases'), own<any>('milestones'), own<any>('tasks'), own<Doc>('docs')])
  const files: LiveData['files'] = new Map()
  for (const doc of docs) {
    if (doc.format !== 'file' || doc.deletedAt) continue
    const row = await db.files.get(doc.id)
    if (row) files.set(doc.id, { doc, data: row.data })
  }
  return { project, plan: buildPlan(phases, milestones, tasks, new Date().toISOString().slice(0, 10)), tasks, files }
}

/** An HTML doc as one file, with its live blocks as they are now. */
export async function exportHtmlDoc(docId: string): Promise<string> {
  const doc = await db.docs.get(docId)
  if (!doc) throw new Error('That doc is gone.')
  return standalone(doc.title, renderHtmlDoc(doc.body, await liveData(doc.projectId)), css)
}
setHtmlExporter(exportHtmlDoc)
export { css as docCss }
