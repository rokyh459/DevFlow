import { isOn } from '@devflow/core/modules/flags'
import { liveOf } from '@devflow/core/records'
import { useLiveQuery } from 'dexie-react-hooks'
import { isClosed, taskKey } from '@devflow/core/model/plan'
import type { Project } from '@devflow/core/model/schemas'
import { calendars, type Cal } from '@devflow/core/google/api'
import { useGoogleData } from '@devflow/kit/google/google'
import { setParams } from '@devflow/kit/routing/router'
import { isoDay, plusDays, type Entry } from '@devflow/kit/calendar/time'

export type View = 'month' | 'week' | 'list'
export const HIDDEN_KEY = 'devflow-google-calendars'
export const VIEW_KEY = 'devflow-calendar-view'
const VIEWS: View[] = ['month', 'week', 'list']
export const asView = (v: string | null) => VIEWS.find(x => x === v)
export const readHidden = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') } catch { return {} } }
export const nameOf = (c: Cal) => c.summaryOverride ?? c.summary
export const canWrite = (c: Cal) => c.accessRole === 'owner' || c.accessRole === 'writer'
export const useCalendars = () => useGoogleData<Cal[]>('calendar', 'calendars', async () => (await calendars()).sort((a, b) => Number(!!b.primary) - Number(!!a.primary) || Number(canWrite(b)) - Number(canWrite(a)) || nameOf(a).localeCompare(nameOf(b))))
/** Due dates and target dates from DevFlow itself: a layer of their own, kept apart from Google's calendars. */
export const DEVFLOW = 'devflow'
export const DEVFLOW_COLOR = 'oklch(0.53 calc(0.17 * var(--accent-c)) var(--accent-hue))'
export const open = (e: Entry) => (e.calendarId === 'devflow:task' ? setParams({ task: e.id, event: null, cal: null }) : e.calendarId === 'devflow:milestone' ? setParams({ milestone: e.id, event: null, cal: null }) : setParams({ event: e.id, cal: e.calendarId }))
export function useDeadlines(from: string, to: string, shown: boolean): Entry[] {
  return useLiveQuery(async () => {
    if (!shown) return []
    const projects = new Map((await liveOf('project')).map(p => [p.id, p]))
    const at = (day: string) => new Date(`${day}T00:00:00`)
    const today = isoDay(new Date())
    const entry = (id: string, kind: 'task' | 'milestone', title: string, day: string, project?: Project, key?: string): Entry => ({ key: `${kind}|${id}`, id, calendarId: `devflow:${kind}`, color: DEVFLOW_COLOR, title, allDay: true, start: at(day), end: at(plusDays(day, 1)), from: day, to: day, declined: false,
      devflow: { kind, key, project: project?.name, late: day < today } })
    const tasks = (await liveOf('task')).filter(t => !isClosed(t) && t.dueDate && t.dueDate >= from && t.dueDate < to && (!t.projectId || !isOn('projects') || projects.has(t.projectId)))
    const milestones = (await liveOf('milestone')).filter(m => !m.completedAt && m.targetDate && m.targetDate >= from && m.targetDate < to && projects.has(m.projectId))
    return [
      ...tasks.map(t => { const p = t.projectId ? projects.get(t.projectId) : undefined; return entry(t.id, 'task', t.title, t.dueDate!, p, p ? taskKey(t, p) : undefined) }),
      ...milestones.map(m => entry(m.id, 'milestone', m.title, m.targetDate!, projects.get(m.projectId))),
    ]
  }, [from, to, shown]) ?? []
}
export type Draft = { day: string; hour?: number }
