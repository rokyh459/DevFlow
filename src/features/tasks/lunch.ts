import { isClosed } from '../../core/model/plan'
import type { Project, Task } from '../../core/model/schemas'
import { isDoneToday } from '../../app/format'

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

/** What can be put in the list, by project: what is being worked on, what was done today, then what is still open. */
export function toPick(tasks: readonly Task[], projects: readonly Project[]) {
  const rank = (t: Task) => (isDoneToday(t) ? 1 : t.status === 'In Progress' || t.status === 'In Review' ? 0 : 2)
  const live = tasks.filter(t => !t.deletedAt && (!isClosed(t) || isDoneToday(t))).sort((a, b) => rank(a) - rank(b) || a.order - b.order)
  const known = new Set(projects.map(p => p.id))
  return [
    ...projects.map(p => ({ project: p as Project | null, tasks: live.filter(t => t.projectId === p.id) })),
    { project: null, tasks: live.filter(t => !t.projectId || !known.has(t.projectId)) },
  ].filter(g => g.tasks.length)
}
