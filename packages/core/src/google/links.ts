import { db, getKV, setKV } from '../database/db'
import { isLive, taskKey } from '../model/plan'
import { statusName } from '../model/status'
import type { Milestone, Phase, Project, Status, Task, GoogleRef } from '../model/schemas'
import { cleanName, googleSpace } from './space'
import { calendars, eventGet, eventsMarked, labelCreate, labelRename, mailLabels, threadSummary, type CalEvent, type MailLabel, type MailThread } from './api'
import { serviceOn } from './auth'

/*
 * Which projects, tasks and notes an event or a conversation belongs to is kept in DevFlow (`google` on each record:
 * id and title), so read-only calendars work and one item can be in several projects. Google keeps only courtesies and
 * DevFlow's own marks: a Gmail label per project, devflowTask on time planned for a task, appProperties on files.
 */

export const EVENT_TASK = 'devflowTask'
/** On an event made from a routine, which one (modules/routine/calendar.ts). */
export const EVENT_ROUTINE = 'devflowRoutine'

/* ── Gmail: one label per project, "DevFlow/<name>" ── */

/** A project's label, in the workspace's own place (`space.ts`). */
export const labelName = (projectName: string, root = 'DevFlow') => `${root}/${cleanName(projectName)}`
export const projectLabelName = async (projectName: string) => labelName(projectName, (await googleSpace()).labelRoot)
const LABEL_KEY = (projectId: string) => `google:label:${projectId}`

/** The project's label: the one it had, one with its name, or (with `make`) a new one. */
export async function projectLabel(project: Pick<Project, 'id' | 'name'>, make: boolean): Promise<MailLabel | null> {
  const all = await mailLabels()
  const known = await getKV<string | null>(LABEL_KEY(project.id), null)
  const { labelRoot } = await googleSpace()
  const found = all.find(l => l.id === known) ?? all.find(l => l.name.toLowerCase() === labelName(project.name, labelRoot).toLowerCase())
  if (found) { if (found.id !== known) await setKV(LABEL_KEY(project.id), found.id); return found }
  if (!make) return null
  // "DevFlow" (and the workspace's level) first, so Gmail shows the projects inside it.
  const levels = labelRoot.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))
  for (const level of levels) if (!all.some(l => l.name === level)) await labelCreate(level).catch(() => {})
  const made = await labelCreate(labelName(project.name, labelRoot))
  await setKV(LABEL_KEY(project.id), made.id)
  return made
}
/** Renamed projects' labels follow their new names. */
export async function followProjectNames() {
  const known = await labelProjects()
  if (!known.size) return
  const labels = new Map((await mailLabels()).map(l => [l.id, l]))
  const { labelRoot } = await googleSpace()
  for (const [labelId, projectId] of known) {
    const p = await db.projects.get(projectId)
    const l = labels.get(labelId)
    if (p && isLive(p) && l && l.name !== labelName(p.name, labelRoot)) await labelRename(labelId, labelName(p.name, labelRoot)).catch(() => {})
  }
}
/** Which project a DevFlow label belongs to. */
export async function labelProjects(): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const p of (await db.projects.toArray()).filter(isLive)) {
    const id = await getKV<string | null>(LABEL_KEY(p.id), null)
    if (id) out.set(id, p.id)
  }
  return out
}

/* ── Calendar: meetings of a project, time planned for a task ── */

/** The events put in a project, as Google has them now, that overlap from–to. Ones Google no longer has are left out. */
export async function projectMeetings(projectId: string, from: Date, to: Date): Promise<(CalEvent & { calendarId: string; color?: string })[]> {
  const project = await db.projects.get(projectId)
  const refs = (project?.google ?? []).filter(r => r.kind === 'event')
  if (!refs.length) return []
  const colors = new Map((await calendars().catch(() => [])).map(c => [c.id, c.backgroundColor]))
  const found = await Promise.all(refs.map(r => eventGet(r.calendarId ?? 'primary', r.id).then(e => ({ ...e, calendarId: r.calendarId ?? 'primary', color: colors.get(r.calendarId ?? '') }), () => null)))
  const end = (e: CalEvent) => Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00`)
  return found.filter((e): e is NonNullable<typeof e> => !!e && e.status !== 'cancelled' && end(e) > from.getTime() && startOf(e) < to.getTime()).sort((a, b) => startOf(a) - startOf(b))
}
/** The conversations put in a project, newest first. */
export async function projectMail(projectId: string, limit = 50): Promise<MailThread[]> {
  const project = await db.projects.get(projectId)
  const ids = (project?.google ?? []).filter(r => r.kind === 'mail').map(r => r.id)
  const found = await Promise.all(ids.map(id => threadSummary(id).catch(() => null)))
  return found.filter((t): t is MailThread => !!t).sort((a, b) => b.date - a.date).slice(0, limit)
}
/** Time planned for a task, from now on. They are made in the main calendar. */
export const taskBlocks = (taskId: string) => eventsMarked('primary', EVENT_TASK, taskId, { from: new Date(Date.now() - 86_400_000).toISOString(), limit: 20 })
export const startOf = (e: Pick<CalEvent, 'start'>) => Date.parse(e.start.dateTime ?? `${e.start.date}T00:00:00`)

export { BLOCK_MINUTES } from '../model/plan'

/* ── Sheets: a project's plan as rows ── */

export function exportRows(project: Pick<Project, 'key'>, tasks: Task[], milestones: Milestone[], phases: Phase[], statuses: Status[]) {
  const ms = new Map(milestones.map(m => [m.id, m]))
  const ph = new Map(phases.map(p => [p.id, p]))
  const order = (t: Task) => {
    const m = t.milestoneId ? ms.get(t.milestoneId) : undefined
    const p = m?.phaseId ? ph.get(m.phaseId) : undefined
    return [p?.order ?? 1e9, m?.order ?? 1e9, t.number ?? 1e9]
  }
  const live = tasks.filter(isLive).sort((a, b) => { const x = order(a), y = order(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] })
  const day = (iso: string | null) => iso?.slice(0, 10) ?? ''
  return {
    tasks: [
      ['Key', 'Title', 'Status', 'Priority', 'Size', 'Milestone', 'Phase', 'Start', 'Due', 'Done'],
      ...live.map(t => {
        const m = t.milestoneId ? ms.get(t.milestoneId) : undefined
        return [taskKey(t, project) ?? '', t.title, statusName(t, statuses), t.priority === 'None' ? '' : t.priority, t.size ?? '', m?.title ?? '', (m?.phaseId && ph.get(m.phaseId)?.title) || '', t.startDate ?? '', t.dueDate ?? '', day(t.completedAt)]
      }),
    ],
    milestones: [
      ['Milestone', 'Phase', 'Finished when', 'Start', 'Target', 'Done', 'Tasks', 'Tasks done'],
      ...milestones.filter(isLive).sort((a, b) => ((a.phaseId && ph.get(a.phaseId)?.order) || 0) - ((b.phaseId && ph.get(b.phaseId)?.order) || 0) || a.order - b.order).map(m => {
        const mine = live.filter(t => t.milestoneId === m.id)
        return [m.title, (m.phaseId && ph.get(m.phaseId)?.title) || '', m.finishLine, m.startDate ?? '', m.targetDate ?? '', day(m.completedAt), mine.length, mine.filter(t => t.status === 'Done').length]
      }),
    ],
  }
}

/** Whether something tied to a task, note or project can be shown: the part of Google it is from is on. */
export const refShown = (r: Pick<GoogleRef, 'kind'>) => serviceOn(r.kind === 'mail' ? 'gmail' : r.kind === 'event' ? 'calendar' : 'drive')
