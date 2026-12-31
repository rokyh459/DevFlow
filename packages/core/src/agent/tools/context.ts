import { db } from '../../database/db'
import { customStatusOf } from '../../model/status'
import { isLive, isClosed, isReady, activeClaim, rankReady, taskKey, openBlockers } from '../../model/plan'
import type { Doc, Task, Project } from '../../model/schemas'
import { projectId } from './ids'
import { ActionError } from '../../actions/registry'
import { own, tidy, keyOr, brief } from './tell'
import { linkUrl } from '../../github/repo'
import { branchName } from '../../model/ids'
import { liveOf } from '../../records'
import { listedDocs } from '../../docs/embedded'

/** Every task; one with a status of the person's own also says its name. */
export const allTasks = async () => {
  const mine = await db.statuses.toArray()
  const list = (await db.tasks.toArray()).map(t => { const s = customStatusOf(t, mine); return s ? { ...t, customStatusName: s.title } : t })
  return { list: list.filter(isLive), byId: new Map(list.map(t => [t.id, t as Task])) }
}

/** The statuses the person added, for what an agent may set as customStatus. */
export const ownStatuses = async () => {
  const mine = (await db.statuses.toArray()).filter(isLive).sort((a, b) => a.order - b.order)
  return mine.length ? { customStatuses: mine.map(s => ({ name: s.title, for: s.for, worksLike: s.base })) } : {}
}

export async function getProject(value: string) {
  const p = await db.projects.get(await projectId(value))
  if (!p || p.deletedAt) throw new ActionError('That project is in Trash.', 'not_found')
  return p
}

export async function ready(project: Project) {
  const { list, byId } = await allTasks()
  const mine = list.filter(t => t.projectId === project.id)
  const parents = new Set(mine.filter(t => !isClosed(t)).map(t => t.parentId).filter(Boolean))
  const open = mine.filter(t => isReady(t, byId) && !activeClaim(t) && !parents.has(t.id))
  return rankReady(open, await own('milestones', project.id), await own('phases', project.id))
}

/** Everything needed to start on a task cold. */
export async function taskContext(task: Task) {
  const { byId } = await allTasks()
  const project = task.projectId ? await db.projects.get(task.projectId) : undefined
  const milestone = task.milestoneId ? await db.milestones.get(task.milestoneId) : undefined
  const notes = (await db.notes.where('taskId').equals(task.id).toArray()).filter(isLive).sort((a, b) => a.id.localeCompare(b.id))
  const last = notes.filter(n => n.kind === 'handoff').at(-1)
  const handoff = last?.doneAt ? undefined : last
  const key = taskKey(task, project)
  const pinned = project ? (await own('notes', project.id)).filter(n => isLive(n) && n.pinned && !n.taskId) : []
  const { id, number: _n, aliases: _a, claim: _c, parentId, blockedBy, projectId: _p, ...facts } = tidy(byId.get(task.id) ?? task)
  const parent = parentId && byId.get(parentId), docs = project ? await docsOf(project.id) : []
  // The last handoff has its own place, and of what is long ago the start says whether to read on.
  const said = notes.filter(n => n.id !== handoff?.id).slice(-15), early = said.length - 5
  return {
    key, task: { id, ...facts, links: task.links.map(l => ({ ...l, url: linkUrl(l) })), ...(parent ? { parent: keyOr(parent, project) } : {}), ...(blockedBy ? { blockedBy: task.blockedBy.flatMap(b => { const t = byId.get(b); return t ? [keyOr(t, project)] : [] }) } : {}), ...(activeClaim(task) ? { claimedBy: activeClaim(task)!.agent } : {}) },
    ...(project ? { project: { key: project.key, name: project.name, goal: project.goal, repo: project.repo }, branch: task.links.find(l => l.kind === 'branch')?.ref ?? branchName(key, task.title) } : {}),
    ...(milestone ? { milestone: { title: milestone.title, finishLine: milestone.finishLine, targetDate: milestone.targetDate } } : {}),
    waitsFor: openBlockers(task, byId).map(b => brief(b, project, byId)),
    subtasks: [...byId.values()].filter(t => t.parentId === task.id && isLive(t)).map(t => brief(t, project, byId)),
    ...(handoff ? { lastHandoff: { id: handoff.id, at: handoff.createdAt, by: handoff.createdBy, text: handoff.body } } : {}),
    notes: said.map((n, i) => {
      const text = n.title && n.kind !== 'handoff' ? `${n.title}\n${n.body}` : n.body
      return i < early && text.length > 600 ? { id: n.id, kind: n.kind, at: n.createdAt, by: n.createdBy, text: `${text.slice(0, 400)}… (get this note for the rest)` } : { kind: n.kind, at: n.createdAt, by: n.createdBy, text }
    }),
    ...(pinned.length ? { projectNotes: pinned.map(n => ({ title: n.title, text: n.body })) } : {}),
    docs: docs.slice(0, DOCS).map(d => ({ ...docBrief(d), ...(d.format === 'md' ? {} : { format: d.format }), ...(d.file?.linked ? { driveFileId: d.file.driveId } : {}) })), ...more(docs),
  }
}

/** The docs of a project, or of none, the newest first, as the app lists them: without the files shown inside a doc or a note. */
export const docsOf = async (project: string | null): Promise<Doc[]> => {
  const mine = <T extends { projectId?: string | null; deletedAt?: string | null }>(rows: T[]) => rows.filter(r => isLive(r as never) && (r.projectId ?? null) === project)
  const docs = mine(await liveOf('doc'))
  return listedDocs(docs, [...docs, ...mine(await db.notes.toArray())]).sort(newest)
}
export const DOCS = 40
export const newest = (a: { updatedAt: string }, b: { updatedAt: string }) => b.updatedAt.localeCompare(a.updatedAt)
export const docBrief = (d: Doc) => ({ id: d.id, title: d.title, ...(d.template && d.template !== 'blank' ? { template: d.template } : {}), ...(d.folderId ? { folderId: d.folderId } : {}) })
export const more = (docs: unknown[]) => (docs.length > DOCS ? { moreDocs: `${docs.length - DOCS} older ones: search with types ["doc"] and no text lists them` } : {})
