import type { Milestone, Phase, Project, Task } from './schemas'

/** Pure rules of the plan: what is finished, blocked, ready, and how far along things are. */

export const isClosed = (t: Pick<Task, 'status'>) => t.status === 'Done' || t.status === 'Cancelled'
export const isLive = (r: { deletedAt: string | null }) => !r.deletedAt

const WEIGHT = { XS: 1, S: 2, M: 3, L: 5, XL: 8 } as const
/** Unsized tasks count as medium. */
export const weightOf = (t: Pick<Task, 'size'>) => WEIGHT[t.size ?? 'M']

export interface Progress { done: number; total: number; percent: number }

/**
 * Share of the work finished, weighted by size. Cancelled tasks don't count. A task with subtasks is as far
 * along as its subtasks, so it isn't counted on top of them. Still open when they are all finished, it has one more
 * piece to go, so reopening it takes progress back.
 */
export function progressOf(tasks: Task[]): Progress {
  const live = tasks.filter(t => isLive(t) && t.status !== 'Cancelled')
  const ids = new Set(live.map(t => t.id))
  const children = new Map<string, Task[]>()
  for (const t of live) if (t.parentId && ids.has(t.parentId)) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t])
  const top = live.filter(t => !t.parentId || !ids.has(t.parentId))

  const share = (t: Task, seen: Set<string>): number => {
    if (t.status === 'Done') return 1
    const kids = (children.get(t.id) ?? []).filter(k => !seen.has(k.id))
    if (!kids.length) return 0
    const next = new Set(seen).add(t.id)
    const total = kids.reduce((n, k) => n + weightOf(k), 0)
    const part = kids.reduce((n, k) => n + weightOf(k) * share(k, next), 0) / total
    // The piece is as big as the smallest subtask, so finishing the last one never takes progress back.
    return kids.every(k => k.status === 'Done') ? total / (total + Math.min(...kids.map(weightOf))) : part
  }
  const total = top.reduce((n, t) => n + weightOf(t), 0)
  const finished = top.reduce((n, t) => n + weightOf(t) * share(t, new Set()), 0)
  const done = top.filter(t => t.status === 'Done').length
  // 100% only when everything really is finished.
  const percent = !total ? 0 : done === top.length ? 100 : Math.min(99, Math.round((finished / total) * 100))
  return { done, total: top.length, percent }
}

/** Unfinished tasks this one waits for. Deleted blockers no longer block. */
export const openBlockers = (task: Task, byId: Map<string, Task>) =>
  task.blockedBy.map(id => byId.get(id)).filter((t): t is Task => !!t && isLive(t) && !isClosed(t))

export const isReady = (task: Task, byId: Map<string, Task>) =>
  isLive(task) && (task.status === 'Todo' || task.status === 'Backlog') && !openBlockers(task, byId).length

/** Would `task` waiting for `blockedBy` make it (through others) wait for itself? Returns the loop, or null. */
export function findCycle(taskId: string, blockedBy: string[], byId: Map<string, Pick<Task, 'blockedBy'>>): string[] | null {
  const walk = (id: string, path: string[]): string[] | null => {
    if (id === taskId) return [...path, id]
    if (path.includes(id)) return null
    for (const next of byId.get(id)?.blockedBy ?? []) {
      const found = walk(next, [...path, id])
      if (found) return found
    }
    return null
  }
  for (const id of blockedBy) {
    const found = walk(id, [taskId])
    if (found) return found
  }
  return null
}

export type MilestoneState = 'done' | 'late' | 'active' | 'upcoming'
export function milestoneState(m: Milestone, tasks: Task[], today: string): MilestoneState {
  if (m.completedAt) return 'done'
  if (m.targetDate && m.targetDate < today) return 'late'
  return tasks.some(t => isLive(t) && (t.status === 'In Progress' || t.status === 'In Review' || t.status === 'Done')) ? 'active' : 'upcoming'
}

const byOrder = <T extends { order: number; createdAt: string; id: string }>(a: T, b: T) => a.order - b.order || a.id.localeCompare(b.id)

export interface PlanMilestone { milestone: Milestone; tasks: Task[]; progress: Progress; state: MilestoneState }
export interface PlanPhase { phase: Phase | null; milestones: PlanMilestone[]; progress: Progress }

/** A project's roadmap in order. Milestones without a phase come last, under `phase: null`. */
export function buildPlan(phases: Phase[], milestones: Milestone[], tasks: Task[], today: string): PlanPhase[] {
  const livePhases = phases.filter(isLive).sort(byOrder)
  const known = new Set(livePhases.map(p => p.id))
  const entry = (m: Milestone): PlanMilestone => {
    const own = tasks.filter(t => isLive(t) && t.milestoneId === m.id).sort(byOrder)
    return { milestone: m, tasks: own, progress: progressOf(own), state: milestoneState(m, own, today) }
  }
  const group = (phase: Phase | null, list: Milestone[]): PlanPhase => {
    const entries = list.sort(byOrder).map(entry)
    return { phase, milestones: entries, progress: progressOf(entries.flatMap(e => e.tasks)) }
  }
  const live = milestones.filter(isLive)
  const out = livePhases.map(p => group(p, live.filter(m => m.phaseId === p.id)))
  const loose = live.filter(m => !m.phaseId || !known.has(m.phaseId))
  return loose.length ? [...out, group(null, loose)] : out
}

const PRIORITY_RANK: Record<Task['priority'], number> = { Urgent: 0, High: 1, Medium: 2, Low: 3, None: 4 }

/** Best next task first: urgent, then due soonest, then in roadmap order. */
export function rankReady(tasks: Task[], milestones: Milestone[], phases: Phase[]): Task[] {
  const phaseOrder = new Map([...phases].sort(byOrder).map((p, i) => [p.id, i]))
  const place = new Map(milestones.map(m => [m.id, (phaseOrder.get(m.phaseId ?? '') ?? 500) * 1000 + m.order]))
  const rank = (t: Task) => (t.milestoneId ? place.get(t.milestoneId) ?? 1e6 : 1e6)
  return [...tasks].sort((a, b) =>
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
    || rank(a) - rank(b)
    || (a.status === 'Todo' ? 0 : 1) - (b.status === 'Todo' ? 0 : 1)
    || byOrder(a, b))
}

/** How long to plan for a task of a size, in minutes. */
export const BLOCK_MINUTES: Record<string, number> = { XS: 30, S: 60, M: 120, L: 180, XL: 240 }

export const CLAIM_MS = 2 * 3_600_000
export const activeClaim = (t: Pick<Task, 'claim'>, now = Date.now()) => (t.claim && now - Date.parse(t.claim.at) < CLAIM_MS ? t.claim : null)

export const taskKey = (t: Pick<Task, 'number'>, project: Pick<Project, 'key'> | null | undefined) =>
  t.number && project ? `${project.key}-${t.number}` : 'Unsorted'
