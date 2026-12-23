import { CHECKED_BY, type Day, type Habit, type LogEntry, type Measure, type Routine, type Task } from '../model/schemas'
import { dayAt, plusDays } from './day'
import { habitDay, ruleOn } from './schedule'

/*
 * Habits that check themselves: by finished tasks, focus time or GitHub. What is found is written in the day like any
 * other entry, marked `auto`, so the history stays when a task is deleted or GitHub is disconnected. An entry
 * the person set is never touched.
 */

export type Source = (typeof CHECKED_BY)[number]
/** What can check a habit that is measured in a way: things are counted, focus is minutes. */
export const sourcesFor = (measure: Measure): Source[] =>
  measure === 'check' ? ['me', 'tasks', 'focus', 'github'] : measure === 'amount' ? ['me', 'tasks', 'github'] : measure === 'timer' ? ['me', 'focus'] : ['me']

/** Whether an entry is one to fill in: none, only a note, or filled in before. */
export const isAuto = (e: LogEntry | undefined) => !e || !!e.auto || (e.value === undefined && !e.skipped)

/** Work arrives late (a commit pushed days after, another computer's focus time), so this many days are looked at again. */
const BACK = 7
export interface AutoData {
  routines: readonly Routine[]; habits: readonly Habit[]; tasks: readonly Task[]
  days: ReadonlyMap<string, Pick<Day, 'log'> & Partial<Pick<Day, 'focus'>>>
  /** Contributions by GitHub's own dates; null: not known here. */
  github: ReadonlyMap<string, number> | null
}
export interface Found { date: string; habitId: string; value: number }

/** What the sources say that isn't written down yet. Today follows them up and down; a day that is over only gains. */
export function autoFound({ routines, habits, tasks, days, github }: AutoData, today: string, dayEnds: string): Found[] {
  const own = habits.filter(h => h.checkedBy !== 'me' && !h.deletedAt)
  if (!own.length) return []
  const byId = new Map(routines.map(r => [r.id, r])), taskOf = new Map(tasks.map(t => [t.id, t])), finished = new Map<string, Task[]>(), first = plusDays(today, -BACK), out: Found[] = []
  if (own.some(h => h.checkedBy === 'tasks')) for (const t of tasks) {
    if (t.deletedAt || t.status !== 'Done' || !t.completedAt) continue
    const d = dayAt(new Date(t.completedAt), dayEnds)
    if (d >= first) finished.set(d, [...(finished.get(d) ?? []), t])
  }
  for (const h of own) {
    const count = (d: string) => {
      if (h.checkedBy === 'github') return github?.get(d) ?? null
      if (h.checkedBy === 'tasks') return (finished.get(d) ?? []).filter(t => !h.projectId || t.projectId === h.projectId).length
      const seconds = Object.values(days.get(d)?.focus ?? {}).filter(f => !h.projectId || f.habitId === h.id || (f.taskId && taskOf.get(f.taskId)?.projectId === h.projectId)).reduce((n, f) => n + f.seconds, 0)
      return Math.round(seconds / 60)
    }
    // Days from before it checked itself keep what the person wrote, or didn't.
    for (let d = h.checkedFrom && h.checkedFrom > first ? h.checkedFrom : first; d <= today; d = plusDays(d, 1)) {
      const routine = byId.get(h.routineId ?? ''), { measure } = ruleOn(h, routine, d), entry = days.get(d)?.log[h.id]
      if (habitDay(h, routine, d) !== 'on' || !isAuto(entry) || !sourcesFor(measure).includes(h.checkedBy)) continue
      const n = count(d), was = entry?.value ?? 0
      if (n === null) continue
      const value = measure === 'check' ? Math.min(1, n) : n
      if (value > was || (d === today && value < was)) out.push({ date: d, habitId: h.id, value })
    }
  }
  return out
}
