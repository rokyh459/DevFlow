import { isClosed } from '../../core/model/plan'
import type { Project, Task } from '../../core/model/schemas'

/** "1. Fix the login", a line for each, to paste in a message or a report. */
export const numbered = (tasks: readonly Pick<Task, 'title'>[]) => tasks.map((t, i) => `${i + 1}. ${t.title}`).join('\n')

const NUMBERED = /^\d+\. /
const renumber = (lines: string[]) => { let n = 0; return lines.map(l => (NUMBERED.test(l) ? l.replace(NUMBERED, () => `${++n}. `) : l)).join('\n') }

/** The list with this title as its next point. What was typed in it stays. */
export const addPoint = (text: string, title: string) => renumber([...(text.trim() ? text.trimEnd().split('\n') : []), `0. ${title}`])
/** The list without the point of this title, the rest numbered again. A point that was rewritten stays. */
export function dropPoint(text: string, title: string) {
  const lines = text.split('\n'), at = lines.findIndex(l => NUMBERED.test(l) && l.replace(NUMBERED, '').trim() === title.trim())
  return at < 0 ? text : renumber(lines.filter((_, i) => i !== at))
}

export type Shown = 'open' | 'done' | 'all'
/** When it was finished, or made while it is open. */
const latest = (t: Task) => (t.status === 'Done' ? t.completedAt ?? t.updatedAt : t.createdAt)
const newest = (a: Task, b: Task) => latest(b).localeCompare(latest(a)) || b.id.localeCompare(a.id)

/** What can be put in the list, by project: the latest task on top, and the project with the latest one first. Cancelled ones never. */
export function toPick(tasks: readonly Task[], projects: readonly Project[], show: Shown) {
  const list = tasks.filter(t => !t.deletedAt && (t.status === 'Done' ? show !== 'open' : !isClosed(t) && show !== 'done')).sort(newest)
  const byId = new Map(projects.map(p => [p.id, p])), groups = new Map<Project | null, Task[]>()
  for (const t of list) { const project = byId.get(t.projectId ?? '') ?? null; groups.set(project, [...(groups.get(project) ?? []), t]) }
  return [...groups].map(([project, tasks]) => ({ project, tasks }))
}
