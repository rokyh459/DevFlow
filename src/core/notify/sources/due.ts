import { db } from '../../../database/db'
import { isLive } from '../../model/plan'
import type { Milestone, Task } from '../../model/schemas'
import type { Ahead } from '../ahead'
import type { NotifyInput } from '../notify'
import type { NotifyPrefs } from '../prefs'

/*
 * Tasks and milestones coming due. A task with a time is told about `dueLead` minutes before it; one with only a day,
 * in the morning of that day. Overdue once, when the time has passed (the next morning for a day). Each is sent only
 * within a while of its moment, so a computer that was off doesn't bring up the whole past at once.
 */

const WITHIN = 12 * 3_600_000
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`)
const nextDay = (day: string) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10) }

export const taskRoute = (t: Pick<Task, 'id' | 'projectId'>) => (t.projectId ? `projects/${t.projectId}?task=${t.id}` : `inbox?task=${t.id}`)
const when = (t: Task) => (t.dueTime ? `at ${t.dueTime}` : 'today')

export function dueNotices(tasks: Task[], milestones: Milestone[], prefs: NotifyPrefs, now: Date): NotifyInput[] {
  const out: NotifyInput[] = []
  const t0 = now.getTime()
  const inWindow = (from: Date, until = from.getTime() + WITHIN) => from.getTime() <= t0 && t0 < Math.min(until, from.getTime() + WITHIN)
  for (const t of tasks) {
    if (!isLive(t) || !t.dueDate || t.status === 'Done' || t.status === 'Cancelled') continue
    const due = t.dueTime ? at(t.dueDate, t.dueTime) : at(nextDay(t.dueDate), prefs.dueMorning)
    const soon = t.dueTime ? new Date(due.getTime() - prefs.dueLead * 60_000) : at(t.dueDate, prefs.dueMorning)
    const stamp = `${t.id}:${t.dueDate}${t.dueTime ? `T${t.dueTime}` : ''}`
    const base = { projectId: t.projectId, route: taskRoute(t) }
    if (inWindow(soon, due.getTime())) out.push({ ...base, kind: 'app.task_due', dedupeKey: `due:${stamp}`, title: `Due ${when(t)}: ${t.title}`, body: t.description.split('\n')[0] })
    if (inWindow(due)) out.push({ ...base, kind: 'app.task_overdue', dedupeKey: `overdue:${stamp}`, title: `Overdue: ${t.title}`, body: `It was due ${t.dueTime ? `${t.dueDate} at ${t.dueTime}` : t.dueDate}.` })
  }
  for (const m of milestones) {
    if (!isLive(m) || !m.targetDate || m.completedAt) continue
    if (inWindow(at(m.targetDate, prefs.dueMorning))) out.push({
      kind: 'app.milestone_due', dedupeKey: `milestone:${m.id}:${m.targetDate}`, projectId: m.projectId, route: `projects/${m.projectId}?milestone=${m.id}`,
      title: `Milestone due today: ${m.title}`, body: m.finishLine,
    })
  }
  return out
}

/** The same for a while to come. */
export function dueAhead(tasks: Task[], milestones: Milestone[], prefs: NotifyPrefs, from: number, to: number): Ahead[] {
  const out = new Map<string, Ahead>()
  const look = (moments: number[], notices: (now: Date) => NotifyInput[]) => {
    for (const m of moments) if (m >= from && m <= to) for (const input of notices(new Date(m))) if (!out.has(input.dedupeKey)) out.set(input.dedupeKey, { at: m, until: m + WITHIN, input })
  }
  for (const t of tasks) {
    if (!t.dueDate) continue
    const due = (t.dueTime ? at(t.dueDate, t.dueTime) : at(nextDay(t.dueDate), prefs.dueMorning)).getTime()
    look([t.dueTime ? due - prefs.dueLead * 60_000 : at(t.dueDate, prefs.dueMorning).getTime(), due], now => dueNotices([t], [], prefs, now))
  }
  for (const m of milestones) if (m.targetDate) look([at(m.targetDate, prefs.dueMorning).getTime()], now => dueNotices([], [m], prefs, now))
  return [...out.values()].sort((a, b) => a.at - b.at)
}

export async function dueSource(prefs: NotifyPrefs, now = new Date()) {
  return dueNotices(await db.tasks.filter(t => !!t.dueDate).toArray(), await db.milestones.filter(m => !!m.targetDate).toArray(), prefs, now)
}
