import { db, getKV, setKV } from '@devflow/core/database/db'
import { isLive } from '@devflow/core/model/plan'
import type { Habit, Pause, Routine, Schedule } from '@devflow/core/model/schemas'
import { dayAt, plusDays } from '@devflow/core/routine/day'
import { isWeekend, minutesOf, timed, WEEKEND } from '@devflow/core/routine/times'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { covers, hasDay, nextDays, pausedOn } from '@devflow/core/routine/schedule'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { eventPut, eventRemove, eventsMarked, type CalEvent } from '@devflow/core/google/api'
import { canSyncDeadlines, deadlineCalendar } from '@devflow/core/google/deadlines'
import { EVENT_ROUTINE } from '@devflow/core/google/links'
import { shortHash } from '@devflow/core/google/ids'
import { isOn } from '@devflow/core/modules/flags'

/*
 * Routines the person chose, as repeating events in DevFlow's own calendar, so a phone has them too. One way: what is
 * changed in Google stays there until the routine changes here. Each event says which routine it is
 * (devflowRoutine) and what it was made from (devflowMade), so a sync only touches what is different.
 */

const MADE = 'devflowMade'
/** A routine that says no length. */
const USUAL = 30

type Timed = Pick<Routine, 'schedule' | 'time'> & { weekend?: Routine['weekend'] }
/** After midnight but before the day ends: on the next date. */
const isLate = (r: Timed, dayEnds: string) => !!r.time && r.time < dayEnds
/** Why a routine can't be a repeating event; null when it can. */
export function cantRepeat(r: Timed, dayEnds: string): string | null {
  if (!r.time) return 'Give it a time first.'
  if (r.schedule.kind === 'times') return 'It has no fixed days.'
  const s = r.schedule, late = isLate(r, dayEnds)
  if (r.weekend && s.kind !== 'daily' && s.kind !== 'weekdays') return 'Other times at the weekend only work with days of the week.'
  if ((s.kind === 'monthdays' || s.kind === 'monthweek') && late) return 'Days of the month don’t work with a time after midnight.'
  if (s.kind === 'weekdays' && (s.every ?? 1) > 1 && late && s.days.includes(0)) return 'Sundays every few weeks don’t work with a time after midnight.'
  if (s.kind === 'monthdays' && s.days.some(d => d > 28) && 12 % (s.every ?? 1)) return `Google can’t repeat the end of the month every ${s.every} months.`
  return null
}

interface Rule { rule: string; has(date: string): boolean }
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
/** Its days as Google's rules. Mostly one; a day that shorter months don't have needs one for each length of month. */
export function rulesOf({ schedule: s }: Timed, late = false): Rule[] {
  const all = () => true
  switch (s.kind) {
    case 'daily': return [{ rule: 'FREQ=DAILY', has: all }]
    case 'weekdays': return [{ rule: `FREQ=WEEKLY;${(s.every ?? 1) > 1 ? `INTERVAL=${s.every};WKST=MO;` : ''}BYDAY=${s.days.map(d => DAYS[(d + (late ? 1 : 0)) % 7]).join()}`, has: all }]
    case 'interval': return [{ rule: `FREQ=DAILY;INTERVAL=${s.every * (s.unit === 'week' ? 7 : 1)}`, has: all }]
    case 'monthdays': {
      const turn = s.every ?? 1, start = Number((s.from ?? '2000-01-01').slice(5, 7))
      if (s.days.every(d => d <= 28)) return [{ rule: `FREQ=MONTHLY;${turn > 1 ? `INTERVAL=${turn};` : ''}BYMONTHDAY=${s.days.join()}`, has: all }]
      const of = (months: number[], last: number): Rule => ({
        rule: `FREQ=YEARLY;BYMONTH=${months.join()};BYMONTHDAY=${[...new Set(s.days.map(d => (d <= last ? d : last === 28 ? -1 : last)))].join()}`,
        has: date => months.includes(Number(date.slice(5, 7))),
      })
      return ([[[1, 3, 5, 7, 8, 10, 12], 31], [[4, 6, 9, 11], 30], [[2], 28]] as const).map(([months, last]) => [months.filter(m => (m - start + 12) % turn === 0), last] as const).filter(([months]) => months.length).map(([months, last]) => of(months, last))
    }
    case 'monthweek': return [{ rule: `FREQ=MONTHLY;${(s.every ?? 1) > 1 ? `INTERVAL=${s.every};` : ''}BYDAY=${s.nth}${DAYS[s.day]}`, has: all }]
    // Each of its days is an event of its own.
    case 'once': case 'times': return []
  }
}

export interface RoutineEvent { key: string; made: string; body: Partial<CalEvent> }
const stamp = (iso: string) => iso.replace(/[-:]/g, '').slice(0, 15)
/** The events a routine should have now. None while it is paused without an end. */
export function eventsOf(r: Routine, habits: readonly Habit[], today: string, dayEnds: string, timeZone: string, weekend: readonly number[] = WEEKEND): RoutineEvent[] {
  if (cantRepeat(r, dayEnds) || !r.inCalendar || r.deletedAt || r.archivedOn) return []
  // Two events: one repeats on weekdays, one at the weekend, each with its own times and steps.
  if (r.weekend) {
    const s = r.schedule, all = s.kind === 'weekdays' ? s.days : [0, 1, 2, 3, 4, 5, 6]
    return [false, true].flatMap(w => {
      const days = all.filter(d => weekend.includes(d) === w), own = habits.filter(h => !h.schedule || covers(h.schedule, weekend, w)), t = timed(r, w)
      return days.length ? eventsOf({ ...t, minutes: minutesOf(t, own, w) || null, weekend: null, schedule: { ...s, kind: 'weekdays', days, also: s.also?.filter(d => isWeekend(d, weekend) === w) } }, own, today, dayEnds, timeZone).map(e => (w ? { ...e, key: `${e.key}:w` } : e)) : []
    })
  }
  const late = isLate(r, dayEnds), minutes = minutesOf(r, [...habits]) || USUAL
  // Those that are over say nothing any more; one without an end stops the event the day before.
  const pauses = r.pauses.filter(p => !p.to || p.to >= today), s = r.schedule, base = { ...s, skip: undefined, also: undefined }
  const stop = [...pauses.filter(p => !p.to).map(p => p.from), ...(s.ends ? [plusDays(s.ends, 1)] : [])].sort()[0], free = (d: string) => !pausedOn(pauses, d) && !s.skip?.includes(d)
  const at = (date: string, plus = 0) => new Date(Date.parse(`${late ? plusDays(date, 1) : date}T${r.time}:00Z`) + plus * 60_000).toISOString().slice(0, 19)
  const summary = `${r.icon ? `${r.icon} ` : ''}${r.title}`, description = [...habits.map(h => `• ${h.title}`), 'A routine in DevFlow.'].join('\n')
  const said = { summary, description, transparency: 'transparent', reminders: { useDefault: false, overrides: r.remind === null ? [] : [{ method: 'popup', minutes: r.remind }] } }
  const single = [...new Set([...(s.kind === 'once' ? s.dates : []), ...(s.also ?? [])])].sort().filter(d => d >= today && free(d) && (s.kind === 'once' || !hasDay(base, d))).slice(0, 60).map((d): RoutineEvent => ({
    key: `${r.id}:on:${d}`, made: JSON.stringify([summary, description, r.time, minutes, r.remind, d, late]), body: { ...said, start: { dateTime: at(d), timeZone }, end: { dateTime: at(d, minutes), timeZone } } as Partial<CalEvent>,
  }))
  if (stop && stop <= today) return single
  return [...rulesOf(r, late).flatMap(({ rule, has }, i): RoutineEvent[] => {
    const first = nextDays(base, today, 400).find(d => has(d) && free(d))
    if (!first || (stop && first >= stop)) return []
    const until = stop ? `;UNTIL=${stamp(new Date(new Date(at(stop)).getTime() - 60_000).toISOString())}Z` : ''
    const off = skipped(base, s.skip ?? [], pauses, first).filter(has)
    return [{
      key: i ? `${r.id}:${i}` : r.id,
      made: JSON.stringify([summary, description, r.time, minutes, r.remind, rule, s, pauses, late]),
      body: {
        ...said, start: { dateTime: at(first), timeZone }, end: { dateTime: at(first, minutes), timeZone },
        recurrence: [`RRULE:${rule}${until}`, ...(off.length ? [`EXDATE;TZID=${timeZone}:${off.map(d => stamp(at(d))).join()}`] : [])],
      } as Partial<CalEvent>,
    }]
  }), ...single]
}
/** Its days left out and those within pauses that end, from its first event on. */
function skipped(s: Schedule, left: readonly string[], pauses: readonly Pause[], first: string) {
  const out = left.filter(d => d >= first && hasDay(s, d))
  for (const p of pauses) for (let d = p.from > first ? p.from : first; p.to && d <= p.to && out.length < 366; d = plusDays(d, 1)) if (hasDay(s, d) && !out.includes(d)) out.push(d)
  return out
}

export interface KeptEvent { id: string; key: string; made: string }
/** `known`: an event of a routine this computer never heard of is another's, and stays. */
export function planRoutines(wanted: RoutineEvent[], events: KeptEvent[], known: (routineId: string) => boolean) {
  const byKey = new Map<string, KeptEvent>(), remove: string[] = []
  for (const e of [...events].sort((a, b) => a.id.localeCompare(b.id))) if (byKey.has(e.key)) remove.push(e.id); else byKey.set(e.key, e)
  const create = wanted.filter(w => !byKey.has(w.key)), update = wanted.flatMap(w => { const e = byKey.get(w.key); return e && e.made !== w.made ? [{ id: e.id, event: w }] : [] })
  const keep = new Set(wanted.map(w => w.key))
  for (const e of byKey.values()) if (!keep.has(e.key) && known(e.key.split(':')[0])) remove.push(e.id)
  return { create, update, remove }
}

/** How the last sync went, for Settings: how many routines are there, or what stopped it. */
export interface RoutineStatus { at: string; ok: boolean; count: number; error?: string }
export const ROUTINE_STATUS_KEY = 'google:routinesStatus'

/** While this part is off nothing should be there: the events would go on reminding a phone. On again, they are made anew. */
const wants = () => isOn('routine.calendar')

async function read(cal: string) {
  const [routines, habits, { dayEnds, weekend }, there] = await Promise.all([db.routines.toArray(), db.habits.toArray(), getRoutinePrefs(), eventsMarked(cal, EVENT_ROUTINE, null)])
  const today = dayAt(new Date(), dayEnds), zone = Intl.DateTimeFormat().resolvedOptions().timeZone, steps = habits.filter(h => isLive(h) && !h.archivedOn).sort((a, b) => a.order - b.order)
  const wanted = await Promise.all((wants() ? routines : []).flatMap(r => eventsOf(r, steps.filter(h => h.routineId === r.id), today, dayEnds, zone, weekend)).map(async e => ({ ...e, made: await shortHash(e.made) })))
  const kept = there.filter(e => !e.recurringEventId).map(e => ({ id: e.id, key: e.extendedProperties!.private![EVENT_ROUTINE], made: e.extendedProperties!.private![MADE] ?? '' }))
  const ids = new Set(routines.map(r => r.id))
  return { plan: planRoutines(wanted, kept, id => ids.has(id)), count: new Set(wanted.map(w => w.key.split(':')[0])).size }
}

const running = new Map<string, Promise<void>>()
/** Brings the events in line. `before` runs only when something has to change: it takes in other computers' changes first. */
export function syncRoutines(before?: () => Promise<unknown>): Promise<void> {
  const ws = currentWorkspace(), going = running.get(ws)
  if (going) return going
  const work = (async () => {
    if (!isOn('google.calendar')) return
    const last = await getKV<RoutineStatus | null>(ROUTINE_STATUS_KEY, null), count = wants() ? await db.routines.filter(r => isLive(r) && r.inCalendar && !r.archivedOn).count() : 0
    if (!count && !last?.count) return
    const report = (s: Omit<RoutineStatus, 'at'>) => setKV(ROUTINE_STATUS_KEY, { at: new Date().toISOString(), ...s })
    try {
      if (!(await canSyncDeadlines())) throw new Error('Calendar access is missing. Turn the routine’s calendar off and on again.')
      const cal = await deadlineCalendar(count > 0)
      if (!cal) return void await report({ ok: true, count: 0 })
      let now = await read(cal)
      if (before && now.plan.create.length + now.plan.update.length + now.plan.remove.length) { await before(); now = await read(cal) }
      const body = (e: RoutineEvent) => ({ ...e.body, extendedProperties: { private: { [EVENT_ROUTINE]: e.key, [MADE]: e.made } } })
      for (const e of now.plan.create) await eventPut(cal, body(e))
      for (const u of now.plan.update) await eventPut(cal, body(u.event), u.id)
      for (const id of now.plan.remove) await eventRemove(cal, id).catch(e => { if (![404, 410].includes((e as { status?: number }).status ?? 0)) throw e })
      await report({ ok: true, count: now.count })
    } catch (e) {
      // The count stays, so that what is still there is tried again.
      await report({ ok: false, count: Math.max(last?.count ?? 0, count), error: (e as Error).message })
      throw e
    }
  })().finally(() => running.delete(ws))
  running.set(ws, work)
  return work
}
