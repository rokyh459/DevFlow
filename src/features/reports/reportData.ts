import type { Bug, Milestone, Project, Task, TimeEntry } from '../../core/model/schemas'

/**
 * Weekly and monthly work reports: which projects were worked on, what got done, where the time went.
 * Pure functions over records so they can be tested without a browser.
 */
export type ReportKind = 'week' | 'month'

export interface Period {
  kind: ReportKind
  /** First day, YYYY-MM-DD (inclusive). */
  from: string
  /** Day after the last day, YYYY-MM-DD (exclusive). */
  to: string
  label: string
  /** Used in the PDF file name, e.g. 2026-W50 or 2026-12. */
  slug: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const local = (day: string) => new Date(`${day}T12:00:00`)
const fmt = (day: string, opts: Intl.DateTimeFormatOptions) => local(day).toLocaleDateString(undefined, opts)
export const addDay = (day: string, n: number) => { const d = local(day); d.setDate(d.getDate() + n); return ymd(d) }
/** A timestamp's local calendar day. */
export const dayOf = (iso: string) => ymd(new Date(iso))

function isoWeek(day: string) {
  const d = local(day)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)) // Thursday of this week decides the year
  const jan4 = new Date(d.getFullYear(), 0, 4, 12)
  return { year: d.getFullYear(), week: 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getDay() + 6) % 7)) / 7) }
}

/** The week (Monday to Sunday) or calendar month `offset` periods back from the one containing `today`. */
export function periodFor(kind: ReportKind, offset = 0, today = ymd(new Date())): Period {
  if (kind === 'week') {
    const t = local(today)
    const from = addDay(today, -((t.getDay() + 6) % 7) - 7 * offset)
    const to = addDay(from, 7)
    const last = addDay(to, -1)
    const { year, week } = isoWeek(from)
    const sameMonth = from.slice(0, 7) === last.slice(0, 7)
    const label = `${fmt(from, { month: 'short', day: 'numeric' })} – ${fmt(last, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}, ${last.slice(0, 4)}`
    return { kind, from, to, label: `Week ${week} · ${label}`, slug: `${year}-W${pad(week)}` }
  }
  const t = local(today)
  const start = new Date(t.getFullYear(), t.getMonth() - offset, 1, 12)
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1, 12)
  const from = ymd(start)
  return { kind, from, to: ymd(end), label: fmt(from, { month: 'long', year: 'numeric' }), slug: from.slice(0, 7) }
}

export interface ReportInput {
  tasks: Task[]
  bugs: Bug[]
  entries: TimeEntry[]
  projects: Project[]
  milestones: Milestone[]
  now?: number
}

export interface ProjectSection {
  id: string | null
  name: string
  status: string | null
  color: string | null
  ms: number
  completed: Task[]
  inProgress: Task[]
  bugsFixed: Bug[]
  bugsReported: Bug[]
}

export interface Report {
  period: Period
  previous: Period
  totals: { completed: number; completedBefore: number; ms: number; msBefore: number; bugsFixed: number; bugsReported: number; projects: number; activeDays: number; created: number }
  projects: ProjectSection[]
  days: { day: string; ms: number; completed: number }[]
  milestones: Milestone[]
  upcoming: Task[]
  overdue: Task[]
}

const OPEN_TASK = (t: Task) => !['Done', 'Cancelled'].includes(t.status)
const FIXED = ['Fixed', 'Verified']
const ACTIVE = ['In Progress', 'In Review', 'Testing', 'Blocked']
const PRIORITY_RANK: Record<string, number> = { Critical: 0, Urgent: 1, High: 2, Medium: 3, Low: 4 }

/** Time of an entry that falls inside [from, to) local days, in ms. Running entries count up to `now`. */
function overlap(e: TimeEntry, from: string, to: string, now: number) {
  const start = Math.max(Date.parse(e.startAt), local(from).setHours(0, 0, 0, 0))
  const end = Math.min(e.endAt ? Date.parse(e.endAt) : now, local(to).setHours(0, 0, 0, 0))
  return end > start ? end - start : 0
}

export function buildReport(period: Period, input: ReportInput): Report {
  const now = input.now ?? Date.now()
  const { tasks, bugs, projects, milestones } = input
  const entries = input.entries.filter(e => !e.deletedAt)
  const previous = periodFor(period.kind, 1, period.from)
  const within = (iso: string | null | undefined, p: Period = period) => !!iso && dayOf(iso) >= p.from && dayOf(iso) < p.to
  const taskById = new Map(tasks.map(t => [t.id, t]))
  const projectOf = (e: TimeEntry) => e.projectId ?? (e.taskId ? taskById.get(e.taskId)?.projectId ?? null : null)

  const completed = tasks.filter(t => t.status === 'Done' && within(t.completedAt))
  const fixed = bugs.filter(b => FIXED.includes(b.status) && within(b.updatedAt))
  const reported = bugs.filter(b => within(b.createdAt))

  // Tasks with time logged in the period or still active count as "in progress" for their project.
  const timeByTask = new Map<string, number>()
  const timeByProject = new Map<string | null, number>()
  let ms = 0
  let msBefore = 0
  for (const e of entries) {
    const v = overlap(e, period.from, period.to, now)
    msBefore += overlap(e, previous.from, previous.to, now)
    if (!v) continue
    ms += v
    if (e.taskId) timeByTask.set(e.taskId, (timeByTask.get(e.taskId) ?? 0) + v)
    const pid = projectOf(e)
    timeByProject.set(pid, (timeByProject.get(pid) ?? 0) + v)
  }
  const inProgress = tasks.filter(t => OPEN_TASK(t) && (timeByTask.has(t.id) || (ACTIVE.includes(t.status) && within(t.updatedAt))))

  const ids = new Set<string | null>([...timeByProject.keys(), ...completed.map(t => t.projectId), ...inProgress.map(t => t.projectId), ...fixed.map(b => b.projectId), ...reported.map(b => b.projectId)])
  const byPriority = (a: Task, b: Task) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || a.title.localeCompare(b.title)
  const sections: ProjectSection[] = [...ids].map(id => {
    const p = id ? projects.find(x => x.id === id) : undefined
    return {
      id, name: p?.name ?? 'Other work (no project)', status: p?.status ?? null, color: p?.color ?? null,
      ms: timeByProject.get(id) ?? 0,
      completed: completed.filter(t => t.projectId === id).sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? '')),
      inProgress: inProgress.filter(t => t.projectId === id).sort(byPriority),
      bugsFixed: fixed.filter(b => b.projectId === id),
      bugsReported: reported.filter(b => b.projectId === id && !FIXED.includes(b.status)),
    }
  }).sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.ms - a.ms || b.completed.length - a.completed.length)

  const days: Report['days'] = []
  for (let d = period.from; d < period.to; d = addDay(d, 1)) {
    const next = addDay(d, 1)
    days.push({ day: d, ms: entries.reduce((s, e) => s + overlap(e, d, next, now), 0), completed: completed.filter(t => dayOf(t.completedAt!) === d).length })
  }

  const lastDay = addDay(period.to, -1)
  const horizon = addDay(period.to, period.kind === 'week' ? 7 : 14)
  return {
    period, previous,
    totals: {
      completed: completed.length,
      completedBefore: tasks.filter(t => t.status === 'Done' && within(t.completedAt, previous)).length,
      ms, msBefore,
      bugsFixed: fixed.length, bugsReported: reported.length,
      projects: sections.filter(s => s.id !== null).length,
      activeDays: days.filter(d => d.ms > 0 || d.completed > 0).length,
      created: tasks.filter(t => within(t.createdAt)).length,
    },
    projects: sections,
    days,
    milestones: milestones.filter(m => (m.status === 'Done' && within(m.updatedAt)) || (m.dueDate && m.dueDate >= period.from && m.dueDate < period.to)),
    upcoming: tasks.filter(t => OPEN_TASK(t) && t.dueDate && t.dueDate >= period.to && t.dueDate < horizon).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)),
    overdue: tasks.filter(t => OPEN_TASK(t) && t.dueDate && t.dueDate <= lastDay && t.dueDate < ymd(new Date(now))).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)),
  }
}
