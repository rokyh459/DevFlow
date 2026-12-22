import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Ban, CircleCheck, Github, Hand, Hash, LineChart, ListChecks, Moon, Repeat, Sun, Sunrise, Timer, type LucideIcon } from 'lucide-react'
import type { DayPart, Habit, Measure, Routine } from '../../core/model/schemas'
import type { Source } from '../../core/routine/auto'
import { dayAt } from '../../core/routine/day'
import { getKV } from '../../database/db'
import { DEFAULT_ROUTINE_PREFS, getRoutinePrefs, type RoutinePrefs } from '../../core/routine/prefs'
import { timeText } from '../../ui'

export const useRoutinePrefs = (): RoutinePrefs => useLiveQuery(getRoutinePrefs, []) ?? DEFAULT_ROUTINE_PREFS
/** Where the guided run is; habitId is null at its end. On this computer only. */
export interface RunAt { routineId: string; date: string; habitId: string | null }
export const RUN_KEY = 'routine:run'
export const useRunAt = (): RunAt | null | undefined => useLiveQuery(() => getKV<RunAt | null>(RUN_KEY, null), [])
export const todayOf = (prefs: Pick<RoutinePrefs, 'dayEnds'>) => dayAt(new Date(), prefs.dayEnds)

export const PARTS: Record<DayPart, { label: string; icon: LucideIcon }> = {
  any: { label: 'Any time', icon: Repeat }, morning: { label: 'Morning', icon: Sunrise }, afternoon: { label: 'Afternoon', icon: Sun }, evening: { label: 'Evening', icon: Moon },
}
export const MEASURES: Record<Measure, { label: string; description: string; icon: LucideIcon }> = {
  check: { label: 'Check off', description: 'Done or not done', icon: CircleCheck },
  amount: { label: 'Amount', description: 'So much a day, like 8 glasses or 20 pages', icon: Hash },
  timer: { label: 'Time', description: 'So many minutes a day', icon: Timer },
  avoid: { label: 'Avoid', description: 'Something not to do, or only so often', icon: Ban },
  number: { label: 'Number', description: 'Write down a value, like your weight', icon: LineChart },
}

export const SOURCES: Record<Source, { label: string; by: string; icon: LucideIcon; hint(project?: string): string }> = {
  me: { label: 'Me', by: 'you', icon: Hand, hint: () => '' },
  tasks: { label: 'Finished tasks', by: 'finished tasks', icon: ListChecks, hint: p => (p ? `Every task you finish in ${p}.` : 'Every task you finish, or only those of a project you choose under More options.') },
  focus: { label: 'Focus time', by: 'focus time', icon: Timer, hint: p => (p ? `Time on the focus timer for tasks of ${p}, or on this habit.` : 'All time on the focus timer, or only that of a project you choose under More options.') },
  github: { label: 'GitHub', by: 'GitHub', icon: Github, hint: () => 'Contributions in all your repos, as your GitHub profile counts them. GitHub decides which day each belongs to.' },
}

/** Its emoji, or an icon that says what kind it is, on the routine's colour. */
export function Mark({ emoji, icon: Icon, color, small }: { emoji: string; icon: LucideIcon; color?: string | null; small?: boolean }) {
  return <span className="routine-mark" data-small={small || undefined} style={color ? { '--tone': color } as React.CSSProperties : undefined} aria-hidden="true">{emoji || <Icon size={small ? 14 : 16} />}</span>
}

/** How much of it is done, as a ring around what is in it. `share` null: nothing was asked, so there is no ring. */
export const Ring = ({ share, children }: { share: number | null; children: React.ReactNode }) => (
  <span className="ring" data-full={share === 1 || undefined}>
    {share !== null && <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" />{share > 0 && <circle cx="18" cy="18" r="16" pathLength={100} strokeDasharray={`${share * 100} 100`} />}</svg>}
    {children}
  </span>
)

export const lengthText = (minutes: number) => [minutes >= 60 && `${Math.floor(minutes / 60)} h`, (minutes % 60 || minutes < 60) && `${minutes % 60} min`].filter(Boolean).join(' ')
/** When in the day; empty for any time. */
export const whenText = (x: Pick<Routine | Habit, 'time' | 'part'>) => (x.time ? timeText(x.time) : x.part === 'any' ? '' : PARTS[x.part].label)
export { minutesOf } from '../../core/routine/times'
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
/** “7:00 – 7:43 AM”; only the start when no end is known, and nothing without one. */
export function rangeText(from: string | null | undefined, to: string | null | undefined) {
  if (!from) return ''
  if (!to || to === from) return timeText(from)
  // Past midnight a range would come with its dates.
  return to < from ? `${timeText(from)} – ${timeText(to)}` : clock.formatRange(new Date(`2000-01-01T${from}:00`), new Date(`2000-01-01T${to}:00`))
}
export const dayText = (date: string) => new Date(`${date}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
