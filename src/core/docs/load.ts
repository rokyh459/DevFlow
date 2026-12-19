import { db } from '../../database/db'
import { buildPlan } from '../model/plan'
import type { Doc } from '../model/schemas'
import { highlightHtml } from './highlight'
import { readerHtml, renderDocMarkdown } from './markdown'
import { readerHead } from './readerAssets'
import { standalone, type LiveData } from './render'

export async function liveData(projectId: string | null): Promise<LiveData | null> {
  const project = projectId ? await db.projects.get(projectId) : null
  if (projectId && !project) return null
  // A doc outside a project has no roadmap to show, but can still show the files next to it.
  const own = <T>(table: string) => (projectId ? db.table<T>(table).where('projectId').equals(projectId).toArray() : Promise.resolve([] as T[]))
  const [phases, milestones, tasks, docs] = await Promise.all([own<any>('phases'), own<any>('milestones'), own<any>('tasks'), projectId ? own<Doc>('docs') : db.docs.filter(d => !d.projectId).toArray()])
  const files: LiveData['files'] = new Map()
  for (const doc of docs) {
    if (doc.format !== 'file' || doc.deletedAt) continue
    const row = await db.files.get(doc.id)
    if (row) files.set(doc.id, { doc, data: row.data })
  }
  return { project: project ?? null, plan: buildPlan(phases, milestones, tasks, new Date().toISOString().slice(0, 10)), tasks, files, statuses: await db.statuses.toArray() }
}

/** A Markdown doc as one HTML file in the reader's look, with its live blocks as they are now. */
export async function exportMarkdownDoc(doc: Pick<Doc, 'projectId' | 'title' | 'description' | 'body'>): Promise<string> {
  const { html, toc } = renderDocMarkdown(doc.body, await liveData(doc.projectId), { inline: true })
  return standalone(doc.title, readerHtml({ title: doc.title, description: doc.description, body: await highlightHtml(html), toc }), readerHead())
}
