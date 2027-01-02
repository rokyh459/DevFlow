import { db } from '@devflow/core/database/db'
import type { Secret } from '@devflow/core/model/schemas'
import { isOn } from '@devflow/core/modules/flags'
import { ahead, type Ahead } from '@devflow/core/notify/ahead'
import type { NotifyInput } from '@devflow/core/notify/notify'
import { dayAt, daysBetween, plusDays } from '@devflow/core/routine/day'

/*
 * Says that something ends soon. All it can read is the day and the project, so that is all it says: what it is shows
 * once Passwords is open.
 */
const STEPS = [1, 7, 14], FROM = 9
export interface DueRows { due: Pick<Secret, 'projectId' | 'due'>[]; projects: ReadonlyMap<string, string> }

export function dueNotices({ due, projects }: DueRows, now: Date): NotifyInput[] {
  if (now.getHours() < FROM) return []
  const today = dayAt(now, '00:00'), groups = new Map<string, { projectId: string | null; day: string; step: number; count: number }>()
  for (const { projectId, due: day } of due) {
    const left = day ? daysBetween(today, day) : -1, step = STEPS.find(s => left <= s)
    if (!day || left < 0 || !step || (projectId && !projects.has(projectId))) continue
    const key = `secret:${projectId ?? ''}:${day}:${step}`, group = groups.get(key) ?? { projectId, day, step, count: 0 }
    group.count++
    groups.set(key, group)
  }
  return [...groups].map(([dedupeKey, { projectId, day, count }]) => {
    const left = daysBetween(today, day), when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`, where = projectId ? projects.get(projectId)! : 'Passwords'
    return { kind: 'app.secret_due', dedupeKey, title: `${count > 1 ? `${count} things` : 'Something'} in ${where} end${count > 1 ? '' : 's'} or need${count > 1 ? '' : 's'} replacing ${when}`,
      route: projectId ? `projects/${projectId}/deployments` : 'passwords', ...(projectId ? { projectId } : {}) }
  })
}

async function read(from: Date, to = from): Promise<DueRows> {
  const first = dayAt(from, '00:00'), last = plusDays(dayAt(to, '00:00'), STEPS.at(-1)!), ofProjects = isOn('passwords.projects')
  const due = await db.secrets.where('due').between(first, last, true, true).filter(s => !s.deletedAt && (!s.projectId || ofProjects)).toArray()
  const projects = await db.projects.bulkGet([...new Set(due.flatMap(s => s.projectId ?? []))])
  return { due, projects: new Map(projects.flatMap(p => (p && !p.deletedAt ? [[p.id, p.name] as const] : []))) }
}
export const dueSource = async (now = new Date()) => dueNotices(await read(now), now)
export async function dueAhead(from: number, to: number): Promise<Ahead[]> {
  const rows = await read(new Date(from), new Date(to))
  return ahead(now => dueNotices(rows, now), from, to, 12 * 60 * 60_000)
}
