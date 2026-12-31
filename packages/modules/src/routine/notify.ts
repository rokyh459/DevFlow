import { db, getKV } from '@devflow/core/database/db'
import { execute } from '@devflow/core/actions/registry'
import type { Day, Habit, Routine } from '@devflow/core/model/schemas'
import { dayAt, periodStart, plusDays, weekdayOf } from '@devflow/core/routine/day'
import { isWritten } from '@devflow/core/routine/insights'
import { getRoutinePrefs, type RoutinePrefs } from '@devflow/core/routine/prefs'
import { routineDay } from '@devflow/core/routine/schedule'
import { standingOf } from '@devflow/core/routine/streak'
import { endsAt, getTimer, TIMER_KEY, type Timer } from '@devflow/core/routine/timer'
import { isWeekend, timed } from '@devflow/core/routine/times'
import { dayView, movedTo, type Item } from '@devflow/core/routine/today'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { ahead, type Ahead } from '@devflow/core/notify/ahead'
import { notify, type NotifyInput } from '@devflow/core/notify/notify'

/*
 * What the daily routine tells: a routine or a habit's time, a streak that ends with the day, and a timer that is over.
 * One for a routine, not one for each of its habits. Each is only sent within a while of its moment.
 */

const WITHIN = 60 * 60_000, STREAK_WITHIN = 30 * 60_000
/** From how long a streak is worth a warning. */
const WORTH = 3

/** "Later" on a popup: told again then. */
export interface Later { type: 'routine' | 'habit'; id: string; date: string; at: string }
export const LATER_KEY = 'routine:later'
type Data = { routines: Routine[]; habits: Habit[]; days: ReadonlyMap<string, Pick<Day, 'log'> & Partial<Pick<Day, 'blocks'>>> }

/** When a time of a day is: one before the day ends is after midnight, on the next date. */
export const momentOf = (date: string, time: string, dayEnds: string) => new Date(`${time < dayEnds ? plusDays(date, 1) : date}T${time}:00`).getTime()
const near = (from: number, now: number, within = WITHIN) => from <= now && now < from + within
const listed = (items: Item[]) => { const names = items.map(i => i.habit.title); return names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ') }

export function routineNotices({ routines, habits, days }: Data, prefs: RoutinePrefs, later: Later[], now: Date): NotifyInput[] {
  const out: NotifyInput[] = [], t0 = now.getTime(), today = dayAt(now, prefs.dayEnds)
  // A reminder well ahead of its time can come the day before.
  for (const date of [today, plusDays(today, 1)]) {
    const items = dayView(routines, habits, days, date, prefs).parts.flatMap(p => p.groups.flatMap(g => g.items)).filter(i => i.state === 'left' && !i.spare)
    const tell = (x: { id: string; title: string; time: string | null; remind: number | null; projectId: string | null }, type: Later['type'], input: Pick<NotifyInput, 'kind' | 'body' | 'route' | 'buttons'>) => {
      const key = `${type}:${x.id}:${date}`
      if (x.time && x.remind !== null) {
        const due = momentOf(date, x.time, prefs.dayEnds), minutes = Math.round((due - t0) / 60_000)
        if (near(due - x.remind * 60_000, t0)) out.push({ ...input, projectId: x.projectId, dedupeKey: `${key}T${x.time}`, title: minutes > 0 ? `${x.title} in ${minutes} min` : `Time for ${x.title}` })
      }
      for (const l of later) if (l.type === type && l.id === x.id && l.date === date && near(Date.parse(l.at), t0)) out.push({ ...input, projectId: x.projectId, dedupeKey: `${key}:${l.at}`, title: `Time for ${x.title}` })
    }
    for (const usual of routines) {
      if (usual.deletedAt || routineDay(usual, date) !== 'on') continue
      const r = { ...usual, time: movedTo(days.get(date)?.blocks, usual.id)?.time ?? timed(usual, isWeekend(date, prefs.weekend)).time }
      const own = items.filter(i => i.routine?.id === r.id)
      if (own.length) tell(r, 'routine', { kind: 'app.routine', body: listed(own), route: `routine/run/${r.id}?day=${date}`, buttons: ['Start', 'Later'] })
      else if (!habits.some(h => h.routineId === r.id)) tell(r, 'routine', { kind: 'app.routine', route: `routine?free=${r.id}&day=${date}`, buttons: ['Later'] })
    }
    for (const i of items) {
      if (i.routine) continue
      // Something to write down can't be done from a popup.
      tell({ ...i.habit, time: i.at?.from ?? null }, 'habit', { kind: 'app.habit', route: `routine?habit=${i.habit.id}&day=${date}`, buttons: i.rule.measure === 'number' ? ['Later'] : ['Done', 'Later'] })
    }
  }
  return out
}

export function streakNotice({ routines, habits, days }: Data, prefs: RoutinePrefs, now: Date): NotifyInput | null {
  const today = dayAt(now, prefs.dayEnds)
  if (!near(momentOf(today, prefs.remind.streakAt, prefs.dayEnds), now.getTime(), STREAK_WITHIN)) return null
  const left = dayView(routines, habits, days, today, prefs).parts.flatMap(p => p.groups.flatMap(g => g.items)).filter(i => i.state === 'left' && !i.period)
    .map(item => ({ item, streak: standingOf(item.habit, item.routine, days, today, prefs).streak })).filter(x => x.streak >= WORTH).sort((a, b) => b.streak - a.streak)
  if (!left.length) return null
  const [first] = left
  return {
    kind: 'app.streak', dedupeKey: `streak:${today}`, route: 'routine',
    title: left.length === 1 ? `${first.item.habit.title}: keep your ${first.streak} days` : `${left.length} streaks end with today`,
    body: left.length === 1 ? 'It isn’t done yet today.' : listed(left.map(x => x.item)),
  }
}

/** Time to write about the day or the week, unless that is done. */
export function reviewNotices(written: readonly { date: string; kind: 'day' | 'week' }[], prefs: RoutinePrefs, now: Date): NotifyInput[] {
  const today = dayAt(now, prefs.dayEnds), week = periodStart(today, 'week', prefs.weekStart), { review: r } = prefs, t0 = now.getTime()
  const due = (at: string, kind: 'day' | 'week', date: string) => near(momentOf(today, at, prefs.dayEnds), t0) && !written.some(j => j.kind === kind && j.date === date)
  return [
    ...(r.remindDay && due(r.dayAt, 'day', today) ? [{ kind: 'app.review', dedupeKey: `review:day:${today}`, route: `routine/journal?day=${today}`, title: 'How was your day?', body: '' }] : []),
    ...(r.remindWeek && weekdayOf(today) === r.weekday && due(r.weekAt, 'week', week) ? [{ kind: 'app.review', dedupeKey: `review:week:${week}`, route: `routine/journal?kind=week&day=${today}`, title: 'How was your week?', body: '' }] : []),
  ]
}

export async function routineSource(now = new Date()): Promise<NotifyInput[]> {
  const live = (r: { deletedAt: string | null }) => !r.deletedAt
  const [routines, habits, prefs, later] = await Promise.all([db.routines.filter(live).toArray(), db.habits.filter(live).toArray(), getRoutinePrefs(), getKV<Later[]>(LATER_KEY, [])])
  const { remindDay, remindWeek } = prefs.review
  const reviews = remindDay || remindWeek ? reviewNotices((await db.journals.where('date').aboveOrEqual(plusDays(dayAt(now, prefs.dayEnds), -7)).toArray()).filter(j => live(j) && isWritten(j)), prefs, now) : []
  if (!routines.length && !habits.length) return reviews
  // Every day only when the streaks are looked at; else what a week or a month so far can need.
  const today = dayAt(now, prefs.dayEnds), risk = near(momentOf(today, prefs.remind.streakAt, prefs.dayEnds), now.getTime(), STREAK_WITHIN)
  const rows = risk ? await db.days.toArray() : await db.days.where('date').aboveOrEqual(plusDays(today, -31)).toArray()
  const data = { routines, habits, days: new Map(rows.map(d => [d.date, d])) }
  const streak = streakNotice(data, prefs, now)
  return [...routineNotices(data, prefs, later, now), ...(streak ? [streak] : []), ...reviews]
}

/** All of the above for a while to come, as things are now. */
export async function routineAhead(from: number, to: number): Promise<Ahead[]> {
  const live = (r: { deletedAt: string | null }) => !r.deletedAt
  const [routines, habits, rows, journals, prefs, later] = await Promise.all([db.routines.filter(live).toArray(), db.habits.filter(live).toArray(), db.days.toArray(), db.journals.filter(live).toArray(), getRoutinePrefs(), getKV<Later[]>(LATER_KEY, [])])
  const data = { routines, habits, days: new Map(rows.map(d => [d.date, d])) }, written = journals.filter(isWritten), some = routines.length + habits.length > 0
  return ahead(now => {
    const streak = some ? streakNotice(data, prefs, now) : null
    return [...(some ? routineNotices(data, prefs, later, now) : []), ...(streak ? [streak] : []), ...reviewNotices(written, prefs, now)]
  }, from, to, WITHIN)
}

/** Tell about it again in a while. */
export async function remindLater(type: Later['type'], id: string, date: string, now = Date.now()) {
  const { remind } = await getRoutinePrefs()
  await db.transaction('rw', db.kv, async () => {
    const kept = (await getKV<Later[]>(LATER_KEY, [])).filter(l => Date.parse(l.at) > now - 86_400_000 && !(l.type === type && l.id === id))
    await db.kv.put({ key: LATER_KEY, value: [...kept, { type, id, date, at: new Date(now + remind.later * 60_000).toISOString() }] })
  })
}

/* ── The timer ── */

const ALARM = 'devflow-timer:'
export const isTimerAlarm = (name: string) => name.startsWith(ALARM)
/** Wakes the worker when it is over. The minute's tick looks too, and a page that is open ends it on the second. */
export async function armTimer() {
  if (typeof chrome === 'undefined' || !chrome.alarms) return
  const name = ALARM + currentWorkspace(), t = await getTimer(), end = t && endsAt(t)
  if (end) await chrome.alarms.create(name, { when: end })
  else await chrome.alarms.clear(name)
}

const over = ({ finished: t, next }: { finished: Timer; next: Timer | null }): NotifyInput => {
  const base = { kind: 'app.timer', dedupeKey: `timer:${t.id}`, route: 'routine' }
  if (t.phase === 'break') return { ...base, title: 'The break is over', body: next?.since ? `Back to ${t.title}.` : `Ready for ${t.title}?` }
  return { ...base, title: `Time is up: ${t.title}`, body: next ? `${Math.round(t.seconds / 60)} minutes done. Take a ${next.seconds / 60} minute break.` : `${Math.round(t.seconds / 60)} minutes done.` }
}
/** Ends the timer if it is over, and says so once, whoever notices first. */
export async function finishTimer() {
  const { result } = (await db.kv.get(TIMER_KEY))?.value ? await execute('timer.finish', {}) : { result: null }
  if (!result) return
  await armTimer()
  await notify(over(result as { finished: Timer; next: Timer | null }))
}
