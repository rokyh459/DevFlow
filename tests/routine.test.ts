import { describe, expect, it, vi, afterEach } from 'vitest'
import { undoRun } from '../src/core/actions/registry'
import { habitSchema, routineSchema, type Habit, type LogEntry, type Routine, type Schedule, type Task } from '../src/core/model/schemas'
import { unpacked } from '../src/core/agent/compact'
import { agentTools, runTool } from '../src/core/agent/tools'
import { fillHabits } from '../src/core/actions/autoHabits'
import { eventsOf, planRoutines, rulesOf } from '../src/core/google/routines'
import { autoFound, type AutoData } from '../src/core/routine/auto'
import { searchRecords } from '../src/core/query'
import { dayAt, dayId, daysBetween, journalId, periodStart, plusDays } from '../src/core/routine/day'
import { DEFAULT_ROUTINE_PREFS, getRoutinePrefs } from '../src/core/routine/prefs'
import { dayOfTime, habitDay, hasDay, nextDays, ruleOn, scheduleText, targetText } from '../src/core/routine/schedule'
import { standingOf } from '../src/core/routine/streak'
import { dayView, itemOn, partAt } from '../src/core/routine/today'
import { minutesOf } from '../src/core/routine/times'
import { clashesWith, dayFrom, ROUTINE_TEMPLATES, routinesFrom, scheduleOf } from '../src/core/routine/templates'
import { setUpBackup } from '../src/core/sync/backup'
import { syncBackup } from '../src/core/sync/engine'
import { isValid as isUlid } from 'ulid'
import { mergeRecord } from '../src/core/sync/merge'
import { getTimer, isOver, leftOf, nextTimer, type Timer } from '../src/core/routine/timer'
import { momentOf, remindLater, reviewNotices, LATER_KEY, routineNotices, streakNotice, type Later } from '../src/core/notify/sources/routine'
import { getKV } from '../src/database/db'
import { askedIn, bucketsOf, byWeekday, factsOf, focusBy, fullDays, kept, moodAndDone, valuesOf } from '../src/core/routine/insights'
import { budgetOf, clashes, nextGap, placeOf, placeOfMoment, planOf, timeAtPlace, unfinishedOf } from '../src/core/routine/plan'
import { client, ctx, db, execute, newDevice } from './helpers'

const REPO = 'octo/devflow-backup'
const base = { createdAt: '2026-03-01T08:00:00.000Z', updatedAt: '2026-03-01T08:00:00.000Z' }
const habit = (over: Partial<Habit> = {}): Habit => habitSchema.parse({ id: 'h', title: 'Read', startDate: '2026-03-02', ...base, ...over })
const routine = (over: Partial<Routine> = {}): Routine => routineSchema.parse({ id: 'r', title: 'Morning', ...base, ...over })
const add = async (over: Record<string, unknown> = {}): Promise<Habit> => (await execute('habit.create', { title: 'Read', ...over })).result
/** The worker of vitest keeps real time for IndexedDB: only the date is set. */
const on = (day: string, time = '12:00') => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${day}T${time}:00`)) }
afterEach(() => { vi.useRealTimers() })

describe('The day', () => {
  it('ends when the person says, not at midnight', () => {
    expect(dayAt(new Date('2026-03-05T02:59:00'), '03:00')).toBe('2026-03-04')
    expect(dayAt(new Date('2026-03-05T03:00:00'), '03:00')).toBe('2026-03-05')
    expect(dayAt(new Date('2026-03-05T00:00:00'), '00:00')).toBe('2026-03-05')
  })
  it('counts over a change of clocks and a leap day without losing one', () => {
    expect(plusDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(plusDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
  })
  it('has one id a date, the same everywhere, in the form of every other', () => {
    expect(dayId('2026-03-05')).toBe(dayId('2026-03-05'))
    expect(new Set([dayId('2026-03-05'), dayId('2026-03-06'), journalId('2026-03-05', 'week')]).size).toBe(3)
    expect(isUlid(dayId('2026-03-05'))).toBe(true)
    expect(isUlid(journalId('2026-03-05', 'week'))).toBe(true)
  })
  it('starts the week on the day chosen', () => {
    expect(periodStart('2026-03-05', 'week', 1)).toBe('2026-03-02')
    expect(periodStart('2026-03-05', 'week', 0)).toBe('2026-03-01')
    expect(periodStart('2026-03-05', 'month', 1)).toBe('2026-03-01')
  })
})

describe('Schedules', () => {
  it('have their days', () => {
    const days = (s: Schedule) => nextDays(s, '2026-03-02', 3)
    expect(days({ kind: 'daily' })).toEqual(['2026-03-02', '2026-03-03', '2026-03-04'])
    expect(days({ kind: 'weekdays', days: [0, 3] })).toEqual(['2026-03-04', '2026-03-08', '2026-03-11'])
    expect(days({ kind: 'interval', every: 3, unit: 'day', from: '2026-03-01' })).toEqual(['2026-03-04', '2026-03-07', '2026-03-10'])
    expect(days({ kind: 'interval', every: 2, unit: 'week', from: '2026-02-25' })).toEqual(['2026-03-11', '2026-03-25', '2026-04-08'])
    expect(hasDay({ kind: 'interval', every: 1, unit: 'day', from: '2026-03-10' }, '2026-03-09')).toBe(false)
  })
  it('take the last day of a month that is too short, once', () => {
    expect(nextDays({ kind: 'monthdays', days: [30, 31] }, '2026-02-01', 3)).toEqual(['2026-02-28', '2026-03-30', '2026-03-31'])
  })
  it('are said in words', () => {
    expect(scheduleText({ kind: 'weekdays', days: [5, 1, 2, 3, 4] })).toBe('Weekdays')
    expect(scheduleText({ kind: 'weekdays', days: [6, 0] })).toBe('Weekends')
    expect(scheduleText({ kind: 'weekdays', days: [0, 3, 1] })).toBe('Mon, Wed and Sun')
    expect(scheduleText({ kind: 'interval', every: 2, unit: 'day', from: '2026-03-01' })).toBe('Every other day')
    expect(scheduleText({ kind: 'monthdays', days: [22, 1, 11] })).toBe('On the 1st, 11th and 22nd of the month')
    expect(scheduleText({ kind: 'times', times: 2, per: 'week' })).toBe('Twice a week')
    expect(targetText(habit({ measure: 'amount', target: 8, unit: 'glasses' }))).toBe('8 glasses')
    expect(targetText(habit({ measure: 'avoid', target: 0 }))).toBe('Avoid')
  })
  it('follow the routine unless the habit has its own, and stop for a pause, an end and the archive', () => {
    const r = routine({ schedule: { kind: 'weekdays', days: [1] }, pauses: [{ from: '2026-03-09', to: '2026-03-09', reason: '' }] })
    expect(['2026-03-02', '2026-03-03', '2026-03-09', '2026-03-16'].map(d => habitDay(habit(), r, d))).toEqual(['on', 'off', 'paused', 'on'])
    expect(habitDay(habit({ schedule: { kind: 'daily' } }), r, '2026-03-03')).toBe('on')
    expect(habitDay(habit({ endDate: '2026-03-04' }), null, '2026-03-05')).toBe('off')
    expect(habitDay(habit({ archivedOn: '2026-03-04' }), null, '2026-03-04')).toBe('off')
    expect(habitDay(habit(), null, '2026-03-01')).toBe('off')
  })
})

describe('Streaks', () => {
  const days = (log: Record<string, Partial<LogEntry>>) => new Map(Object.entries(log).map(([date, e]) => [date, { log: { h: { at: base.createdAt, ...e } } }]))
  const done = { value: 1 }, prefs = DEFAULT_ROUTINE_PREFS
  it('count what was due, and today only once it is done', () => {
    const log = { '2026-03-02': done, '2026-03-03': done }
    expect(standingOf(habit(), null, days(log), '2026-03-04', prefs)).toMatchObject({ streak: 2, best: 2, done: 2, missed: 0, rate: 1 })
    expect(standingOf(habit(), null, days({ ...log, '2026-03-04': done }), '2026-03-04', prefs).streak).toBe(3)
    expect(standingOf(habit(), null, days(log), '2026-03-05', prefs)).toMatchObject({ streak: 0, best: 2, missed: 1 })
  })
  it('go on over a skip and a pause, and over a miss when that is forgiven', () => {
    const log = days({ '2026-03-02': done, '2026-03-03': { skipped: true }, '2026-03-05': done })
    const h = habit({ pauses: [{ from: '2026-03-04', to: '2026-03-04', reason: '' }] })
    expect(standingOf(h, null, log, '2026-03-05', prefs).streak).toBe(2)
    expect(standingOf(h, null, log, '2026-03-05', { ...prefs, streak: { skipsKeep: false, grace: 0 } }).streak).toBe(1)
    const missed = days({ '2026-03-02': done, '2026-03-04': done })
    expect(standingOf(habit(), null, missed, '2026-03-04', { ...prefs, streak: { skipsKeep: true, grace: 1 } }).streak).toBe(2)
  })
  it('count in weeks for so many times a week', () => {
    const h = habit({ schedule: { kind: 'times', times: 2, per: 'week' } })
    const log = days({ '2026-03-02': done, '2026-03-07': done, '2026-03-10': done, '2026-03-11': done, '2026-03-17': done })
    expect(standingOf(h, null, log, '2026-03-18', prefs)).toMatchObject({ streak: 2, missed: 0, counted: 'week' })
    expect(standingOf(h, null, log, '2026-03-23', prefs)).toMatchObject({ streak: 0, best: 2, missed: 1 })
  })
  it('keep something to avoid when nothing was written down, and break when it was', () => {
    const h = habit({ measure: 'avoid', target: 1 })
    expect(standingOf(h, null, days({ '2026-03-03': { value: 1 } }), '2026-03-05', prefs)).toMatchObject({ streak: 3, missed: 0 })
    expect(standingOf(h, null, days({ '2026-03-05': { value: 2 } }), '2026-03-05', prefs)).toMatchObject({ streak: 0, best: 3, missed: 1 })
  })
  it('lose only a little strength for one miss', () => {
    const all = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [plusDays('2026-03-02', i), done]))
    const full = standingOf(habit(), null, days(all), '2026-04-30', prefs).strength
    const after = standingOf(habit(), null, days(all), '2026-05-02', prefs).strength
    expect(full).toBeGreaterThan(0.9)
    expect(after).toBeGreaterThan(0.85)
    expect(after).toBeLessThan(full)
  })
})

describe('A day', () => {
  const prefs = DEFAULT_ROUTINE_PREFS, at = base.createdAt, date = '2026-03-04'
  const on = (log: Record<string, Partial<LogEntry>>, d = date) => new Map([[d, { log: Object.fromEntries(Object.entries(log).map(([id, e]) => [id, { at, ...e }])) }]])
  it('puts each routine in its part of the day, the earliest first', () => {
    const routines = [routine({ id: 'e', time: '21:00' }), routine({ id: 'm', time: '08:00' }), routine({ id: 'w', time: '06:00' }), routine({ id: 'n', time: '00:30' })]
    const view = dayView(routines, routines.map(r => habit({ id: `h-${r.id}`, routineId: r.id })), new Map(), date, prefs)
    expect(view.parts.map(p => [p.part, p.groups.map(g => g.routine!.id)])).toEqual([['morning', ['w', 'm']], ['evening', ['e', 'n']]])
    expect(['04:59', '05:00', '12:00', '17:00'].map(t => partAt(t, prefs.parts))).toEqual(['evening', 'morning', 'afternoon', 'evening'])
  })
  it('counts what there is to do: not what is skipped, avoided or enough for the week', () => {
    const habits = [habit({ id: 'a' }), habit({ id: 'b' }), habit({ id: 'c' }), habit({ id: 'd', measure: 'avoid', target: 0 }), habit({ id: 'e', schedule: { kind: 'times', times: 1, per: 'week' } })]
    const days = new Map([...on({ a: { value: 1 }, c: { skipped: true } }), ...on({ e: { value: 1 } }, '2026-03-02')])
    expect(dayView([], habits, days, date, prefs)).toMatchObject({ done: 1, total: 2 })
  })
  it('shows time kept free on its days, and names what is paused once', () => {
    const lunch = routine({ id: 'l', title: 'Lunch', schedule: { kind: 'weekdays', days: [3] } })
    expect(dayView([lunch], [], new Map(), date, prefs)).toMatchObject({ total: 0, parts: [{ part: 'any', groups: [{ items: [] }] }] })
    expect(dayView([lunch], [], new Map(), '2026-03-05', prefs).parts).toEqual([])
    const away = routine({ pauses: [{ from: '2026-03-01', to: null, reason: '' }] })
    expect(dayView([away], [habit({ routineId: 'r' })], new Map(), date, prefs)).toMatchObject({ parts: [], paused: [{ title: 'Morning' }] })
  })
  it('knows how each measure stands, by what was asked that day', () => {
    const state = (over: Partial<Habit>, e?: Partial<LogEntry>) => itemOn(habit(over), null, on(e ? { h: e } : {}), date, 1).state
    expect(state({ measure: 'amount', target: 8 }, { value: 4 })).toBe('left')
    expect(state({ measure: 'amount', target: 8, past: [{ until: date, schedule: { kind: 'daily' }, measure: 'amount', target: 4 }] }, { value: 4 })).toBe('done')
    expect(state({ measure: 'number' }, { value: 0 })).toBe('done')
    expect(state({ measure: 'avoid', target: 0 })).toBe('kept')
    expect(state({ measure: 'avoid', target: 0 }, { value: 1 })).toBe('slipped')
  })
})

describe('Changing a habit', () => {
  it('leaves the days gone by as they were', async () => {
    on('2026-03-02')
    const h = await add({ measure: 'amount', target: 10, unit: 'pages' })
    on('2026-03-06')
    await execute('habit.update', { id: h.id, target: 20 })
    await execute('habit.update', { id: h.id, target: 30 })
    const now = (await db.habits.get(h.id))!
    expect(now.past).toHaveLength(1)
    expect(ruleOn(now, null, '2026-03-05').target).toBe(10)
    expect(ruleOn(now, null, '2026-03-06').target).toBe(30)
  })
  it('keeps the days of the routine it leaves', async () => {
    on('2026-03-02')
    const r = (await execute('routine.create', { title: 'Morning', schedule: { kind: 'weekdays', days: [1] } })).result
    const h = await add({ routineId: r.id })
    on('2026-03-10')
    await execute('habit.update', { id: h.id, routineId: null })
    const now = (await db.habits.get(h.id))!
    expect(ruleOn(now, null, '2026-03-05').schedule).toEqual({ kind: 'weekdays', days: [1] })
    expect(ruleOn(now, null, '2026-03-10').schedule).toEqual({ kind: 'daily' })
  })
  it('asks for how much, and for days in order', async () => {
    await expect(add({ measure: 'amount' })).rejects.toThrow('how much')
    await expect(add({ measure: 'timer', target: 0 })).rejects.toThrow('minutes')
    await expect(add({ startDate: '2026-03-05', endDate: '2026-03-04' })).rejects.toThrow('before')
  })
  it('counts the time in the archive as a pause', async () => {
    on('2026-03-02')
    const h = await add()
    on('2026-03-05')
    await execute('routine.archive', { type: 'habit', id: h.id, archived: true })
    on('2026-03-09')
    await execute('routine.archive', { type: 'habit', id: h.id, archived: false })
    const now = (await db.habits.get(h.id))!
    expect(['2026-03-04', '2026-03-05', '2026-03-08', '2026-03-09'].map(d => habitDay(now, null, d))).toEqual(['on', 'paused', 'paused', 'on'])
  })
  it('pauses and resumes', async () => {
    on('2026-03-02')
    const h = await add()
    await execute('routine.pause', { type: 'habit', id: h.id })
    on('2026-03-05')
    await execute('routine.resume', { type: 'habit', id: h.id })
    const now = (await db.habits.get(h.id))!
    expect(['2026-03-02', '2026-03-04', '2026-03-05'].map(d => habitDay(now, null, d))).toEqual(['paused', 'paused', 'on'])
    await expect(execute('routine.pause', { type: 'habit', id: h.id, to: '2026-03-01' })).rejects.toThrow('ends before')
  })
})

describe('A routine', () => {
  it('goes to Trash with its habits and comes back with them', async () => {
    const r = (await execute('routine.create', { title: 'Morning' })).result, h = await add({ routineId: r.id })
    await execute('routine.delete', { id: r.id })
    expect((await db.habits.get(h.id))!.deletedAt).not.toBeNull()
    await execute('routine.restore', { id: r.id })
    expect(await db.habits.get(h.id)).toMatchObject({ deletedAt: null, routineId: r.id })
  })
  it('is deleted for good with its habits, and a habit brought back alone keeps its days', async () => {
    on('2026-03-02')
    const r = (await execute('routine.create', { title: 'Morning', schedule: { kind: 'weekdays', days: [1] } })).result, a = await add({ routineId: r.id }), b = await add({ routineId: r.id })
    on('2026-03-10')
    await execute('routine.delete', { id: r.id })
    await execute('habit.restore', { id: a.id })
    const alone = (await db.habits.get(a.id))!
    expect(alone.routineId).toBeNull()
    expect(ruleOn(alone, null, '2026-03-05').schedule).toEqual({ kind: 'weekdays', days: [1] })
    await execute('trash.empty', { ids: [r.id] })
    expect(await db.habits.get(b.id)).toBeUndefined()
    expect(await db.habits.get(a.id)).toBeDefined()
  })
  it('is made from every template, in one go that one undo takes back', async () => {
    for (const t of ROUTINE_TEMPLATES) {
      const routines = routinesFrom(t.blocks, scheduleOf(t.days, [6, 0])), { runId } = await execute('routine.fromTemplate', { title: t.title, routines })
      expect([await db.routines.count(), await db.habits.count()]).toEqual([t.blocks.length, t.blocks.reduce((n, b) => n + b.habits.length, 0)])
      await undoRun(runId!)
      expect([...await db.routines.toArray(), ...await db.habits.toArray()].filter(h => !h.deletedAt)).toEqual([])
      await Promise.all([db.habits.clear(), db.routines.clear()])
    }
  })
})

describe('Checking off', () => {
  it('writes one record a day, adds up, skips and clears', async () => {
    on('2026-03-02')
    const a = await add({ measure: 'amount', target: 8 }), b = await add()
    await execute('day.log', { habitId: a.id, add: 0.1 })
    await execute('day.log', { habitId: a.id, add: 0.2 })
    await execute('day.log', { habitId: b.id, skipped: true, reason: 'Ill' })
    expect(await db.days.count()).toBe(1)
    const day = (await db.days.get(dayId('2026-03-02')))!
    expect(day.log[a.id].value).toBe(0.3)
    expect(day.log[b.id]).toMatchObject({ skipped: true, reason: 'Ill' })
    await execute('day.log', { habitId: b.id, value: 1 })
    expect((await db.days.get(day.id))!.log[b.id].skipped).toBeUndefined()
    await execute('day.log', { habitId: b.id, clear: true })
    expect(Object.keys((await db.days.get(day.id))!.log)).toEqual([a.id])
    await expect(execute('day.log', { habitId: a.id, date: '2026-03-03', value: 1 })).rejects.toThrow('hasn’t come')
  })
  it('undoes one check-off and leaves the others, also the first of the day', async () => {
    const a = await add(), b = await add()
    const first = await execute('day.log', { habitId: a.id, value: 1 })
    await execute('day.log', { habitId: b.id, value: 1 })
    await undoRun(first.runId!)
    const [day] = await db.days.toArray()
    expect(day.deletedAt).toBeNull()
    expect(Object.keys(day.log)).toEqual([b.id])
  })
  it('stays out of Activity', async () => {
    const h = await add(), before = await db.activity.count()
    const { runId } = await execute('day.log', { habitId: h.id, value: 1 })
    await undoRun(runId!)
    expect(await db.activity.count()).toBe(before)
  })
})

describe('Two computers', () => {
  const e = (value: number, minute: number) => ({ value, at: `2026-03-02T10:0${minute}:00.000Z` })
  it('keep both what was checked off, and of the same habit the later', () => {
    const day = (log: object, at: string) => ({ id: 'd', date: '2026-03-02', log, blocks: {}, focus: {}, updatedAt: at })
    const r = mergeRecord(day({ a: e(1, 0), x: e(1, 0) }, '1') as never, day({ a: e(2, 5), b: e(1, 1), x: e(1, 0) }, '3') as never, day({ a: e(3, 2), c: e(1, 1) }, '2') as never)
    expect(r.conflicts).toEqual([])
    expect(r.merged.log).toEqual({ a: e(2, 5), b: e(1, 1), c: e(1, 1) })
  })
  it('brings routines, days and settings back from the backup', async () => {
    const r = (await execute('routine.create', { title: 'Morning' })).result, h = await add({ routineId: r.id, measure: 'timer', target: 10 })
    await execute('day.log', { habitId: h.id, value: 10 })
    await execute('routine.prefs.update', { dayEnds: '04:30', parts: { evening: '18:00' } })
    await setUpBackup(client()); await syncBackup(client())
    expect(JSON.parse(ctx.gh.files(REPO)['routines.json'])).toMatchObject({ dayEnds: '04:30' })
    const before = [await db.routines.toArray(), await db.habits.toArray(), await db.days.toArray()]
    await newDevice()
    await setUpBackup(client()); const result = await syncBackup(client())
    expect(result).toMatchObject({ pushed: 0, rejected: 0 })
    expect([await db.routines.toArray(), await db.habits.toArray(), await db.days.toArray()]).toEqual(before)
    expect(await getRoutinePrefs()).toMatchObject({ dayEnds: '04:30', parts: { morning: '05:00', evening: '18:00' } })
  })
})

describe('Settings', () => {
  it('refuse a day that ends in the afternoon and parts out of order', async () => {
    await expect(execute('routine.prefs.update', { dayEnds: '13:00' })).rejects.toThrow('noon')
    await expect(execute('routine.prefs.update', { parts: { morning: '13:00' } })).rejects.toThrow('order')
    expect(await getRoutinePrefs()).toEqual(DEFAULT_ROUTINE_PREFS)
  })
  it('change one part of the day and leave the others', async () => {
    await execute('routine.prefs.update', { parts: { morning: '06:00' } })
    expect((await getRoutinePrefs()).parts).toEqual({ ...DEFAULT_ROUTINE_PREFS.parts, morning: '06:00' })
  })
})

describe('Reminders', () => {
  const at = (day: string, time: string) => new Date(`${day}T${time}:00`), prefs = DEFAULT_ROUTINE_PREFS
  const told = (routines: Routine[], habits: Habit[], now: Date, later: Later[] = [], log = {}) =>
    routineNotices({ routines, habits, days: new Map([['2026-03-05', { log }]]) }, prefs, later, now)
  const morning = routine({ time: '07:00', remind: 10 }), own = [habit({ routineId: 'r' }), habit({ id: 'h2', title: 'Stretch', routineId: 'r' })]
  it('come once for a routine, ahead of its time, and not long after it', () => {
    expect(told([morning], own, at('2026-03-05', '06:49'))).toEqual([])
    expect(told([morning], own, at('2026-03-05', '06:50'))).toMatchObject([{ kind: 'app.routine', title: 'Morning in 10 min', body: 'Read, Stretch', buttons: ['Start', 'Later'] }])
    expect(told([morning], own, at('2026-03-05', '07:00'))[0].title).toBe('Time for Morning')
    expect(told([morning], own, at('2026-03-05', '09:00'))).toEqual([])
  })
  it('don’t come for what is done, has no reminder or isn’t on that day', () => {
    const done = { value: 1, at: base.createdAt }, now = at('2026-03-05', '07:00')
    expect(told([morning], own, now, [], { h: done, h2: done })).toEqual([])
    expect(told([routine({ time: '07:00' })], own, now)).toEqual([])
    expect(told([], [habit({ time: '07:00', remind: 0, schedule: { kind: 'weekdays', days: [1] } })], now)).toEqual([])
  })
  it('offer Done only where nothing has to be written down', () => {
    const buttons = (over: Partial<Habit>) => told([], [habit({ time: '07:00', remind: 0, ...over })], at('2026-03-05', '07:00'))[0].buttons
    expect(buttons({})).toEqual(['Done', 'Later'])
    expect(buttons({ measure: 'number' })).toEqual(['Later'])
  })
  it('for a time after midnight belong to the evening before', () => {
    expect(momentOf('2026-03-05', '01:00', '03:00')).toBe(at('2026-03-06', '01:00').getTime())
    expect(told([], [habit({ time: '01:00', remind: 0 })], at('2026-03-06', '01:00'))[0].dedupeKey).toBe('habit:h:2026-03-05T01:00')
  })
  it('come again after Later', async () => {
    const now = at('2026-03-05', '07:00')
    await remindLater('routine', 'r', '2026-03-05', now.getTime())
    const later = await getKV<Later[]>(LATER_KEY, [])
    expect(told([morning], own, at('2026-03-05', '07:09'), later)).toHaveLength(1)
    expect(new Set(told([morning], own, at('2026-03-05', '07:10'), later).map(n => n.dedupeKey)).size).toBe(2)
  })
  it('tell in the evening about a streak that ends with the day', () => {
    const e = { value: 1, at: base.createdAt }, days = new Map(['2026-03-02', '2026-03-03', '2026-03-04'].map(d => [d, { log: { h: e } }]))
    const data = { routines: [], habits: [habit()], days }
    expect(streakNotice(data, prefs, at('2026-03-05', '19:59'))).toBeNull()
    expect(streakNotice(data, prefs, at('2026-03-05', '20:00'))?.title).toBe('Read: keep your 3 days')
    expect(streakNotice({ ...data, days: new Map([...days, ['2026-03-05', { log: { h: e } }]]) }, prefs, at('2026-03-05', '20:00'))).toBeNull()
  })
})

describe('The focus timer', () => {
  const { focus } = DEFAULT_ROUTINE_PREFS, t0 = Date.parse('2026-03-05T10:00:00.000Z')
  const timer = (over: Partial<Timer> = {}): Timer => ({ id: 't', phase: 'focus', title: 'Ship', taskId: null, habitId: null, cycle: true, seconds: 1500, spent: 0, since: new Date(t0).toISOString(), began: new Date(t0).toISOString(), round: 0, ...over })
  it('counts from when it was started, and stands still while it is paused', () => {
    expect(leftOf(timer(), t0 + 60_000)).toBe(1440)
    expect(leftOf(timer({ since: null, spent: 100 }), t0 + 9_000_000)).toBe(1400)
    expect(isOver(timer(), t0 + 1_499_000)).toBe(false)
    expect(isOver(timer(), t0 + 1_500_000)).toBe(true)
  })
  it('goes from work to a break, a long one after enough rounds', () => {
    const end = t0 + 1_500_000
    expect(nextTimer(timer(), focus, 'n', end)).toMatchObject({ phase: 'break', seconds: 300, round: 1, since: new Date(end).toISOString() })
    expect(nextTimer(timer({ round: 3 }), focus, 'n', end)).toMatchObject({ phase: 'break', seconds: 900, round: 4 })
    expect(nextTimer(timer({ phase: 'break', round: 4 }), focus, 'n', end)).toMatchObject({ phase: 'focus', round: 0, since: null })
    expect(nextTimer(timer({ cycle: false }), focus, 'n', end)).toBeNull()
  })
  it('waits when it ended while the computer slept', () => {
    expect(nextTimer(timer(), focus, 'n', t0 + 9_000_000)).toMatchObject({ phase: 'break', since: null })
  })
  it('writes its minutes down for the habit, without the pause', async () => {
    on('2026-03-05', '10:00')
    const h = await add({ measure: 'timer', target: 30 })
    await execute('timer.start', { habitId: h.id, minutes: 30, cycle: false })
    on('2026-03-05', '10:10'); await execute('timer.pause', {})
    on('2026-03-05', '10:40'); await execute('timer.resume', {})
    on('2026-03-05', '10:45'); await execute('timer.stop', {})
    const [day] = await db.days.toArray()
    expect(day.log[h.id].value).toBe(15)
    expect(Object.values(day.focus)).toMatchObject([{ title: 'Read', habitId: h.id, seconds: 900 }])
    expect(await getTimer()).toBeNull()
  })
  it('ends once, however many pages notice', async () => {
    on('2026-03-05', '10:00')
    await execute('timer.start', { title: 'Ship', minutes: 25 })
    on('2026-03-05', '10:25')
    const ends = await Promise.all([execute('timer.finish', {}), execute('timer.finish', {})])
    expect(ends.filter(e => e.result)).toHaveLength(1)
    expect(Object.values((await db.days.toArray())[0].focus)).toHaveLength(1)
    expect(await getTimer()).toMatchObject({ phase: 'break' })
  })
  it('keeps the time of the one it takes the place of, but not of one started by mistake', async () => {
    on('2026-03-05', '10:00'); await execute('timer.start', { title: 'One' })
    on('2026-03-05', '10:05'); await execute('timer.start', { title: 'Two' })
    await execute('timer.stop', {})
    expect(Object.values((await db.days.toArray())[0].focus).map(f => f.title)).toEqual(['One'])
  })
})

describe('The plan of a day', () => {
  const prefs = DEFAULT_ROUTINE_PREFS, span = (key: string, start: number, minutes: number) => ({ key, start, minutes })
  const day = async (date: string) => (await db.days.get(dayId(date)))!
  const tasks = async () => new Map((await db.tasks.toArray()).map(t => [t.id, t]))
  it('begins when the one before it ended', () => {
    expect(placeOf('03:00', '03:00')).toBe(0)
    expect(placeOf('01:00', '03:00')).toBe(1320)
    expect(timeAtPlace(1320, '03:00')).toBe('01:00')
    expect(placeOfMoment(new Date('2026-03-06T01:00:00'), '2026-03-05', '03:00')).toBe(1320)
  })
  it('knows what clashes, what fits and how much is planned', () => {
    expect([...clashes([span('a', 0, 60), span('b', 60, 30), span('c', 75, 30)])].sort()).toEqual(['b', 'c'])
    expect(clashes([span('long', 0, 200), span('b', 10, 10), span('c', 100, 10)]).size).toBe(3)
    expect(nextGap([span('a', 60, 60), span('b', 150, 60)], 60, 50)).toBe(210)
    expect(nextGap([span('a', 60, 60)], 60, 0)).toBe(0)
    expect(nextGap([], 60, 1400)).toBeNull()
    // 08:00 to 22:00 is 14 hours; what is before it doesn't count.
    expect(budgetOf([span('early', 270, 60), span('b', 600, 60)], 30, prefs)).toEqual({ planned: 120, left: 720 })
  })
  it('moves a routine on one day only, and its reminder with it', async () => {
    on('2026-03-05', '06:00')
    const r = (await execute('routine.create', { title: 'Morning', time: '07:00', remind: 0 })).result
    await execute('day.plan', { routineId: r.id, start: '08:30' })
    const d = await day('2026-03-05'), days = new Map([[d.date, d]]), data = { routines: [r], habits: [], days }
    const at = (date: string) => planOf(data, new Map(), date, prefs)[0]
    expect(at('2026-03-05')).toMatchObject({ start: placeOf('08:30', '03:00'), moved: true })
    expect(at('2026-03-06')).toMatchObject({ start: placeOf('07:00', '03:00'), moved: false })
    expect(routineNotices(data, prefs, [], new Date('2026-03-05T07:00:00'))).toEqual([])
    expect(routineNotices(data, prefs, [], new Date('2026-03-05T08:30:00'))).toHaveLength(1)
  })
  it('holds a task for as long as its size says, and is done with it', async () => {
    on('2026-03-05')
    const t = (await execute('task.capture', { title: 'Ship' })).result
    await execute('task.update', { id: t.id, size: 'M' })
    await execute('day.plan', { taskId: t.id, start: '10:00' })
    const plan = async () => planOf({ routines: [], habits: [], days: new Map([['2026-03-05', await day('2026-03-05')]]) }, await tasks(), '2026-03-05', prefs)
    expect(await plan()).toMatchObject([{ title: 'Ship', minutes: 120, done: false }])
    await execute('task.update', { id: t.id, status: 'Done' })
    expect(await plan()).toMatchObject([{ done: true }])
  })
  it('asks once about what was left, and moves or drops it', async () => {
    on('2026-03-04')
    const a = (await execute('day.plan', { title: 'Call', start: '10:00' })).result.id, b = (await execute('day.plan', { title: 'Tidy' })).result.id
    on('2026-03-05')
    const left = async () => unfinishedOf(new Map((await db.days.toArray()).map(d => [d.date, d])), new Map(), '2026-03-05')
    expect((await left()).map(u => u.title).sort()).toEqual(['Call', 'Tidy'])
    await execute('day.carry', { items: [{ date: '2026-03-04', id: a, to: '2026-03-05' }, { date: '2026-03-04', id: b, to: null }] })
    expect(await left()).toEqual([])
    expect((await day('2026-03-05')).blocks).toMatchObject({ [a]: { title: 'Call', start: null, outcome: null } })
    await expect(execute('day.carry', { items: [{ date: '2026-03-05', id: a, to: '2026-03-04' }] })).rejects.toThrow('over')
    // Answered in two windows: the second finds nothing to do.
    await execute('day.plan', { id: a, start: '11:00' })
    await execute('day.carry', { items: [{ date: '2026-03-04', id: a, to: '2026-03-05' }] })
    expect((await day('2026-03-05')).blocks[a].start).toBe('11:00')
  })
  it('undoes one block without the others', async () => {
    on('2026-03-05')
    const first = await execute('day.plan', { title: 'One' })
    await execute('day.plan', { title: 'Two' })
    await undoRun(first.runId!)
    expect(Object.values((await day('2026-03-05')).blocks).map(b => b.title)).toEqual(['Two'])
  })
})

describe('Insights', () => {
  const e = { value: 1, at: base.createdAt }, prefs = DEFAULT_ROUTINE_PREFS, today = '2026-03-08'
  const days = (log: Record<string, Record<string, LogEntry>>) => new Map(Object.entries(log).map(([d, l]) => [d, { log: l }]))
  it('count what is over and was not skipped', () => {
    const asked = askedIn({ routines: [], habits: [habit()], days: days({ '2026-03-02': { h: e }, '2026-03-03': { h: e }, '2026-03-04': { h: { skipped: true, at: base.createdAt } } }) }, '2026-03-02', today, today, prefs)
    // Done on two days, skipped on one, missed on three; today is still open.
    expect(kept(asked)).toEqual({ done: 2, of: 5, rate: 0.4 })
    expect(fullDays(asked)).toEqual({ full: 2, of: 5 })
    expect(byWeekday(asked, 1).map(d => d.rate)).toEqual([1, 1, null, 0, 0, 0, null])
  })
  it('leave today out until nothing is left of it', () => {
    const two = [habit(), habit({ id: 'h2' })], of = (log: Record<string, LogEntry>) => fullDays(askedIn({ routines: [], habits: two, days: days({ [today]: log }) }, today, today, today, prefs))
    expect(of({ h: e })).toEqual({ full: 0, of: 0 })
    expect(of({ h: e, h2: e })).toEqual({ full: 1, of: 1 })
  })
  it('leave a habit of so many times a week out of single days', () => {
    const asked = askedIn({ routines: [], habits: [habit({ schedule: { kind: 'times', times: 2, per: 'week' } })], days: days({ '2026-03-03': { h: e }, '2026-03-05': { h: e } }) }, '2026-03-02', today, today, prefs)
    expect(asked).toMatchObject([{ result: 'done', daily: false }])
    expect(fullDays(asked).of).toBe(0)
  })
  it('cut a range in pieces that end with today', () => {
    expect(bucketsOf('4w', today, 1)).toHaveLength(28)
    expect(bucketsOf('4w', today, 1).at(-1)).toEqual({ from: today, to: today })
    expect(bucketsOf('3m', today, 1).at(-1)).toEqual({ from: '2026-03-02', to: '2026-03-08' })
    expect(bucketsOf('1y', today, 1)[0]).toEqual({ from: '2025-04-01', to: '2025-04-30' })
  })
  it('compare moods only when there are enough of them', () => {
    const asked = Array.from({ length: 12 }, (_, i) => ({ habit: habit(), date: plusDays('2026-02-01', i), result: i < 6 ? 'done' as const : 'missed' as const, daily: true }))
    const moods = asked.map((a, i) => ({ date: a.date, mood: i < 6 ? 5 : 2 }))
    expect(moodAndDone(moods, asked)).toEqual({ good: 1, rest: 0 })
    expect(moodAndDone(moods.slice(0, 8), asked)).toBeNull()
  })
  it('say what a week brought, and what slipped', async () => {
    on('2026-03-03', '10:00')
    const t = (await execute('task.capture', { title: 'Ship' })).result
    await execute('task.update', { id: t.id, status: 'Done' })
    await execute('timer.start', { taskId: null, title: 'Mail', minutes: 30, cycle: false })
    on('2026-03-03', '10:20'); await execute('timer.stop', {})
    const all = new Map((await db.days.toArray()).map(d => [d.date, d]))
    expect(factsOf({ routines: [], habits: [habit()], days: all }, await db.tasks.toArray(), '2026-03-02', '2026-03-08', '2026-03-04', '03:00'))
      .toMatchObject({ done: 0, asked: 3, focus: 1200, tasks: [{ title: 'Ship' }], slipped: [{ missed: 2, of: 2 }] })
    expect(focusBy(all, new Map(), '2026-03-02', '2026-03-08')).toEqual([{ key: 'other', seconds: 1200 }])
  })
  it('read a number over time', () => {
    const w = (value: number) => ({ h: { value, at: base.createdAt } })
    expect(valuesOf(habit({ measure: 'number' }), days({ '2026-03-04': w(71), '2026-03-02': w(72.5) }), '2026-03-01', today)).toEqual([{ date: '2026-03-02', value: 72.5 }, { date: '2026-03-04', value: 71 }])
  })
})

describe('The journal', () => {
  it('has one entry a day and a week, and saves only what is given', async () => {
    on('2026-03-05')
    await execute('journal.write', { date: '2026-03-05', body: 'A quiet day' })
    await execute('journal.write', { date: '2026-03-05', mood: 4, answers: [{ question: 'What went well?', answer: 'Lunch' }, { question: 'Else?', answer: ' ' }] })
    await execute('journal.write', { date: '2026-03-05', kind: 'week', mood: 3 })
    const all = (await db.journals.toArray()).sort((a, b) => a.kind.localeCompare(b.kind))
    expect(all).toMatchObject([{ date: '2026-03-05', body: 'A quiet day', mood: 4, answers: [{ answer: 'Lunch' }] }, { kind: 'week', date: '2026-03-02', mood: 3 }])
    await expect(execute('journal.write', { date: '2026-03-06', body: 'x' })).rejects.toThrow('come yet')
  })
  it('makes nothing of an empty entry, and leaves no line of what was written', async () => {
    on('2026-03-05')
    await execute('journal.write', { date: '2026-03-05', body: ' ' })
    expect(await db.journals.count()).toBe(0)
    const { summary } = await execute('journal.write', { date: '2026-03-05', body: 'Secret' })
    expect(summary).not.toContain('Secret')
    expect(await db.activity.count()).toBe(0)
    expect(JSON.stringify(await searchRecords())).not.toContain('Secret')
  })
  it('reminds once it is asked to, unless something is written', () => {
    const at = (t: string) => new Date(`2026-03-08T${t}:00`), prefs = { ...DEFAULT_ROUTINE_PREFS, review: { ...DEFAULT_ROUTINE_PREFS.review, remindDay: true, remindWeek: true } }
    expect(reviewNotices([], DEFAULT_ROUTINE_PREFS, at('21:00'))).toEqual([])
    expect(reviewNotices([], prefs, at('21:00')).map(n => n.title)).toEqual(['How was your day?'])
    expect(reviewNotices([], prefs, at('18:00')).map(n => n.title)).toEqual(['How was your week?'])
    expect(reviewNotices([{ date: '2026-03-08', kind: 'day' }], prefs, at('21:00'))).toEqual([])
  })
})

describe('Habits that check themselves', () => {
  const at = (d: string, t = '10:00') => new Date(`${d}T${t}:00`).toISOString()
  const done = (id: string, completedAt: string, projectId: string | null = null) => ({ id, status: 'Done', completedAt, projectId, deletedAt: null }) as unknown as Task
  const data = (over: Partial<AutoData>): AutoData => ({ routines: [], habits: [], tasks: [], days: new Map(), github: null, ...over })
  it('count finished tasks on the day they belong to, of their project if they have one', () => {
    const h = habit({ measure: 'amount', target: 3, checkedBy: 'tasks', checkedFrom: '2026-03-02' }), tasks = [done('a', at('2026-03-05'), 'p'), done('b', at('2026-03-05')), done('c', at('2026-03-05', '01:00'))]
    expect(autoFound(data({ habits: [h], tasks }), '2026-03-05', '03:00')).toEqual([{ date: '2026-03-04', habitId: 'h', value: 1 }, { date: '2026-03-05', habitId: 'h', value: 2 }])
    expect(autoFound(data({ habits: [{ ...h, projectId: 'p' }], tasks }), '2026-03-05', '03:00')).toEqual([{ date: '2026-03-05', habitId: 'h', value: 1 }])
  })
  it('leave what the person set and days from before', () => {
    const h = habit({ checkedBy: 'github', checkedFrom: '2026-03-04' }), github = new Map([['2026-03-03', 2], ['2026-03-04', 5], ['2026-03-05', 1]])
    const days = new Map([['2026-03-05', { log: { h: { value: 0, at: base.createdAt } } }]])
    expect(autoFound(data({ habits: [h], github, days }), '2026-03-05', '03:00')).toEqual([{ date: '2026-03-04', habitId: 'h', value: 1 }])
  })
  it('go down only on the day it is', () => {
    const h = habit({ checkedBy: 'tasks', checkedFrom: '2026-03-02' }), e = { value: 1, auto: true, at: base.createdAt }
    expect(autoFound(data({ habits: [h], days: new Map([['2026-03-04', { log: { h: e } }], ['2026-03-05', { log: { h: e } }]]) }), '2026-03-05', '03:00')).toEqual([{ date: '2026-03-05', habitId: 'h', value: 0 }])
  })
  it('are filled in, given up to the person, and taken back', async () => {
    on('2026-03-05')
    const h = await add({ checkedBy: 'tasks' }), t = (await execute('task.capture', { title: 'Ship' })).result
    const entry = async () => (await db.days.get(dayId('2026-03-05')))?.log[h.id]
    await execute('task.update', { id: t.id, status: 'Done' }); await fillHabits()
    expect(await entry()).toMatchObject({ value: 1, auto: true })
    await execute('day.log', { habitId: h.id, value: 0 }); await fillHabits()
    expect(await entry()).toMatchObject({ value: 0 })
    expect((await entry())!.auto).toBeUndefined()
    await execute('day.log', { habitId: h.id, clear: true }); await fillHabits()
    expect(await entry()).toMatchObject({ value: 1, auto: true })
    const runs = await db.runs.count(); await fillHabits()
    expect(await db.runs.count()).toBe(runs)
  })
  it('stand behind what was set by hand on another computer', () => {
    const day = (h: object) => ({ id: 'd', log: { h }, updatedAt: '2026-03-05T12:00:00.000Z' }), hand = { value: 0, at: '2026-03-05T10:00:00.000Z' }, auto = { value: 1, auto: true, at: '2026-03-05T11:00:00.000Z' }
    expect(mergeRecord({ id: 'd', log: {} }, day(auto), day(hand)).merged.log).toEqual({ h: hand })
    expect(mergeRecord({ id: 'd', log: {} }, day(hand), day(auto)).merged.log).toEqual({ h: hand })
  })
  it('aren’t for something to avoid', async () => {
    await expect(add({ measure: 'avoid', checkedBy: 'github' })).rejects.toThrow('can’t check')
  })
})

describe('Routines in Google Calendar', () => {
  const r = (over: Partial<Routine> = {}) => routine({ time: '07:00', minutes: 20, inCalendar: true, ...over }), made = (x: Routine) => eventsOf(x, [], '2026-03-02', '03:00', 'UTC')
  it('repeat on their days', () => {
    expect(made(r())[0].body).toMatchObject({ summary: 'Morning', start: { dateTime: '2026-03-02T07:00:00' }, end: { dateTime: '2026-03-02T07:20:00' }, recurrence: ['RRULE:FREQ=DAILY'] })
    expect(made(r({ schedule: { kind: 'weekdays', days: [3, 0] } }))[0].body).toMatchObject({ start: { dateTime: '2026-03-04T07:00:00' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=WE,SU'] })
  })
  it('after midnight are on the next date', () => {
    expect(made(r({ time: '00:30', schedule: { kind: 'weekdays', days: [6] } }))[0].body).toMatchObject({ start: { dateTime: '2026-03-08T00:30:00' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=SU'] })
  })
  it('fall on the last day of a shorter month', () => {
    expect(rulesOf({ time: '07:00', schedule: { kind: 'monthdays', days: [1, 31] } }).map(x => x.rule)).toEqual(['FREQ=YEARLY;BYMONTH=1,3,5,7,8,10,12;BYMONTHDAY=1,31', 'FREQ=YEARLY;BYMONTH=4,6,9,11;BYMONTHDAY=1,30', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=1,-1'])
    expect(made(r({ schedule: { kind: 'monthdays', days: [31] } })).map(e => e.body.start!.dateTime!.slice(0, 10))).toEqual(['2026-03-31', '2026-04-30', '2027-02-28'])
  })
  it('leave out a pause, and stop for one without an end', () => {
    expect((made(r({ pauses: [{ from: '2026-03-04', to: '2026-03-05', reason: '' }] }))[0].body as any).recurrence[1]).toBe('EXDATE;TZID=UTC:20260304T070000,20260305T070000')
    expect(made(r({ pauses: [{ from: '2026-03-01', to: null, reason: '' }] }))).toEqual([])
    expect((made(r({ pauses: [{ from: '2026-03-10', to: null, reason: '' }] }))[0].body as any).recurrence[0]).toContain('UNTIL=')
  })
  it('can’t be there without a time or fixed days', () => {
    expect(made(r({ time: null }))).toEqual([])
    expect(made(r({ schedule: { kind: 'times', times: 3, per: 'week' } }))).toEqual([])
  })
  it('change only what differs, and leave another computer’s', () => {
    const event = (key: string, was = 'x') => ({ id: `e-${key}`, key, made: was }), want = (key: string) => ({ key, made: 'x', body: {} })
    expect(planRoutines([want('a'), want('b'), want('c')], [event('a'), event('b', 'old'), event('gone'), event('theirs')], id => id !== 'theirs')).toMatchObject({ create: [{ key: 'c' }], update: [{ id: 'e-b' }], remove: ['e-gone'] })
  })
})

describe('Agents and the routine', () => {
  const tools = agentTools({ openPage: () => {} })
  const call = async (name: string, input: unknown = {}) => { const r = await runTool(tools, name, input, { name: 'Claude', session: 's' }), text = r.content[0].text; if ('isError' in r) throw new Error(text); return JSON.parse(text) }
  it('lets an agent see, add and change any routine: its repeats, one date, order, a template, and back from Trash', async () => {
    on('2026-12-22')
    const write = (action: string, input: object) => call('routine_write', { changes: [{ action, input }] }), all = async () => unpacked(await call('routine_get', { what: 'all' })).routines as any[]
    const { results: [{ id }] } = await write('routine.make', { routine: { title: 'Gym', time: '18:00', color: '#2f9e6b', schedule: { kind: 'weekdays', days: [1, 3], every: 2, from: '2026-12-21' } }, habits: [{ title: 'Warm up' }, { title: 'Lift' }] })
    expect((await all())[0]).toMatchObject({ id, color: '#2f9e6b', schedule: { kind: 'weekdays', days: [1, 3], every: 2, from: '2026-12-21' } })
    await write('routine.update', { id, schedule: { kind: 'monthdays', days: [13] } })
    await write('habit.create', { title: 'Doctor', routineId: id, schedule: { kind: 'once', dates: ['2027-01-14'] } })
    const { dates } = unpacked(await call('routine_get', { what: 'dates', date: '2027-01-12', days: 3 }))
    expect(dates.map((d: any) => [d.routines?.[0]?.title, d.habits])).toEqual([[undefined, undefined], ['Gym', undefined], ['Gym', ['Doctor']]])
    const lift = (await all())[0].habits.find((h: any) => h.title === 'Lift')
    await write('habit.update', { id: lift.id, order: -1 })
    expect((await all())[0].habits[0].title).toBe('Lift')
    await write('routine.delete', { id })
    expect(unpacked(await call('routine_get', { what: 'all' }))).toMatchObject({ routines: [], inTrash: expect.arrayContaining([{ type: 'routine', id, title: 'Gym' }]) })
    await write('routine.restore', { id })
    expect((await all())[0].habits).toHaveLength(3)
    const full = (await call('routine_get', { what: 'templates' })).templates.find((t: any) => t.title === 'Full workday')
    // Sent back as it was read, packed lists and all.
    await write('routine.fromTemplate', full)
    expect((await all()).map(r => r.title)).toEqual(expect.arrayContaining(['Gym', 'Morning', 'Lunch', 'Evening']))
  })

  it('read a day, record what was done and plan it', async () => {
    on('2026-03-05')
    const made = await call('routine_write', { changes: [{ action: 'routine.make', input: { routine: { title: 'Morning', time: '07:00' }, habits: [{ title: 'Read' }] } }] })
    const [h] = await db.habits.toArray()
    expect(made.results[0].id).toBe(h.routineId)
    await call('routine_write', { changes: [{ action: 'day.log', input: { habitId: h.id, value: 1 } }, { action: 'day.plan', input: { title: 'Deep work', start: '09:00', minutes: 60 } }] })
    expect(await call('routine_get')).toMatchObject({ date: '2026-03-05', done: 1, of: 1, plan: [{ title: 'Deep work', start: '09:00' }] })
    expect(await call('routine_get', { what: 'history', days: 7 })).toMatchObject({ habits: expect.anything() })
  })
  it('are told what each change takes when they ask', async () => {
    const r = await runTool(tools, 'routine_get', { what: 'actions' }, { name: 'Claude', session: 's' })
    expect(r.content[0].text).toMatch(/day\.log\(habitId.*day\.plan\(/s)
    expect(r.content[0].text).not.toMatch(/inCalendar|journal/)
  })
  it('say what was saved when a later change fails', async () => {
    const h = await add()
    const r = await call('routine_write', { changes: [{ action: 'day.log', input: { habitId: h.id, value: 1 } }, { action: 'day.log', input: { habitId: 'none', value: 1 } }] })
    expect(r).toMatchObject({ ok: false, results: [{ summary: expect.stringContaining('Recorded') }] })
  })
  it('can’t put a routine in Google, or read the journal', async () => {
    on('2026-03-05')
    await expect(call('routine_write', { changes: [{ action: 'routine.make', input: { routine: { title: 'X', inCalendar: true }, habits: [] } }] })).rejects.toThrow('inCalendar')
    await execute('journal.write', { date: '2026-03-05', body: 'Secret', mood: 2 }); await add()
    for (const what of ['day', 'all', 'history']) expect(JSON.stringify(await call('routine_get', { what }))).not.toMatch(/Secret|mood/)
    await expect(call('routine_write', { changes: [{ action: 'journal.write', input: { date: '2026-03-05' } }] })).rejects.toThrow('no action')
    expect(JSON.stringify(await searchRecords())).not.toContain('Secret')
  })
})

describe('from when until when', () => {
  const prefs = DEFAULT_ROUTINE_PREFS, wed = '2026-03-04', sat = '2026-03-07'
  const water = habit({ id: 'water', routineId: 'r', minutes: 5, order: 1 }), stretch = habit({ id: 'stretch', routineId: 'r', measure: 'timer', target: 10, order: 2 })
  const plan = habit({ id: 'plan', routineId: 'r', minutes: 5, order: 3, schedule: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } })
  const at = (r: Routine, hs: Habit[], date: string, days = new Map()) => dayView([r], hs, days, date, prefs).parts.flatMap(p => p.groups.flatMap(g => g.items)).map(i => [i.habit.id, i.at?.from, i.at?.to])
  it('has each step follow the one before', () => {
    expect(at(routine({ time: '07:00' }), [water, stretch, plan], wed)).toEqual([['water', '07:00', '07:05'], ['stretch', '07:05', '07:15'], ['plan', '07:15', '07:20']])
  })
  it('has other times and other habits at the weekend', () => {
    const r = routine({ time: '07:00', weekend: { time: '09:30', minutes: null } })
    expect(at(r, [water, stretch, plan], sat)).toEqual([['water', '09:30', '09:35'], ['stretch', '09:35', '09:45']])
    expect(planOf({ routines: [r], habits: [water, stretch, plan], days: new Map() }, new Map(), sat, prefs)[0]).toMatchObject({ start: 390, minutes: 15 })
    // Whose weekend is Friday and Saturday.
    expect(dayView([r], [water], new Map(), '2026-03-06', { ...prefs, weekend: [5, 6] }).parts[0].groups[0].items[0].at?.from).toBe('09:30')
  })
  it('keeps a step to its own time, except where the routine is at another', () => {
    const late = habit({ ...stretch, time: '08:00' }), r = routine({ time: '07:00', weekend: { time: '09:30', minutes: null } })
    expect(at(r, [water, late, plan], wed)).toEqual([['water', '07:00', '07:05'], ['stretch', '08:00', '08:10'], ['plan', '08:10', '08:15']])
    expect(at(r, [water, late], sat)).toEqual([['water', '09:30', '09:35'], ['stretch', '09:35', '09:45']])
    expect(minutesOf(r, [water, late, plan])).toBe(75)
    const moved = new Map([[wed, { log: {}, blocks: { r: { routineId: 'r', start: '12:00', minutes: 30, order: 0, outcome: null, at: '' } } }]])
    expect(at(r, [water, late], wed, moved)).toEqual([['water', '12:00', '12:05'], ['stretch', '12:05', '12:15']])
  })
  it('is two events in Google Calendar', () => {
    const r = routine({ time: '07:00', inCalendar: true, weekend: { time: '09:30', minutes: null } })
    const made = eventsOf(r, [water, stretch, plan], '2026-03-02', '03:00', 'UTC')
    expect(made.map(e => [e.key, (e.body as { recurrence?: string[] }).recurrence?.[0], e.body.start?.dateTime, e.body.end?.dateTime])).toEqual([
      ['r', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-03-02T07:00:00', '2026-03-02T07:20:00'],
      ['r:w', 'RRULE:FREQ=WEEKLY;BYDAY=SU,SA', '2026-03-07T09:30:00', '2026-03-07T09:45:00'],
    ])
  })
  it('counts only the hours that are left today', () => {
    expect(budgetOf([{ key: 'a', start: 600, minutes: 60 }], 0, prefs, 18 * 60)).toEqual({ planned: 60, left: 60 })
    expect(budgetOf([], 0, prefs, 20 * 60).left).toBe(0)
  })
})

describe('repeating in other ways', () => {
  const s = (x: Schedule) => x, has = (x: Schedule, ...dates: string[]) => dates.map(d => hasDay(x, d))
  it('is every few weeks on several days, over a new year', () => {
    const x = s({ kind: 'weekdays', days: [1, 5], every: 2, from: '2026-12-23' }) // a Wednesday: its week counts
    expect(nextDays(x, '2026-12-21', 5)).toEqual(['2026-12-21', '2026-12-25', '2027-01-04', '2027-01-08', '2027-01-18'])
    expect(scheduleText(x)).toBe('Mon and Fri, every other week')
  })
  it('is a weekday of the month, the last one too', () => {
    expect(nextDays({ kind: 'monthweek', nth: 1, day: 1 }, '2026-12-08', 2)).toEqual(['2027-01-04', '2027-02-01'])
    expect(nextDays({ kind: 'monthweek', nth: -1, day: 5, every: 3, from: '2026-11-10' }, '2026-11-01', 3)).toEqual(['2026-11-27', '2027-02-26', '2027-05-28'])
    expect(scheduleText({ kind: 'monthweek', nth: -1, day: 5 })).toBe('Last Friday of the month')
  })
  it('is every few months', () => expect(nextDays({ kind: 'monthdays', days: [31], every: 2, from: '2026-12-01' }, '2026-12-01', 3)).toEqual(['2026-12-31', '2027-02-28', '2027-04-30']))
  it('starts, ends, leaves days out and takes others in', () => {
    const x = s({ kind: 'daily', starts: '2026-03-03', ends: '2026-03-06', skip: ['2026-03-04'], also: ['2026-03-10'] })
    expect(has(x, '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-06', '2026-03-07', '2026-03-10')).toEqual([false, true, false, true, false, true])
    expect(nextDays(x, '2026-03-01', 9)).toEqual(['2026-03-03', '2026-03-05', '2026-03-06', '2026-03-10'])
    expect(dayOfTime({ kind: 'weekdays', days: [1] }, '2026-03-03', 3)).toBe('2026-03-23')
  })
  it('stops habits with days of their own along with their routine', () => {
    const r = routine({ schedule: { kind: 'daily', ends: '2026-03-06', skip: ['2026-03-04'] } }), h = habit({ routineId: 'r', schedule: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } })
    expect(['2026-03-03', '2026-03-04', '2026-03-06', '2026-03-09'].map(d => habitDay(h, r, d))).toEqual(['on', 'off', 'on', 'off'])
    const one = routine({ schedule: { kind: 'once', dates: ['2026-03-05'] } })
    expect(['2026-03-05', '2026-03-06'].map(d => habitDay(h, one, d))).toEqual(['on', 'off'])
  })
  it('knows the weekend of the person', () => {
    expect(scheduleText({ kind: 'weekdays', days: [5, 6] }, 0, [5, 6])).toBe('Weekends')
    expect(scheduleText({ kind: 'weekdays', days: [0, 1, 2, 3, 4] }, 0, [5, 6])).toBe('Weekdays')
  })
  it('keeps nothing of the past for a change to days to come', async () => {
    on('2026-03-02')
    const r = (await execute('routine.create', { title: 'Morning' })).result
    on('2026-03-05')
    await execute('routine.update', { id: r.id, schedule: { kind: 'daily', ends: '2026-04-01', skip: ['2026-03-09'] } })
    expect((await db.routines.get(r.id))!.past).toEqual([])
    await execute('routine.update', { id: r.id, schedule: { kind: 'daily', skip: ['2026-03-03'] } })
    expect((await db.routines.get(r.id))!.past).toHaveLength(1)
    await expect(execute('routine.update', { id: r.id, schedule: { kind: 'daily', starts: '2026-04-02', ends: '2026-04-01' } })).rejects.toThrow('before it starts')
  })
  it('changes one day only, with what was done of it, and takes that back in one go', async () => {
    on('2026-03-06')
    const r = (await execute('routine.make', { routine: { title: 'Morning', time: '07:00', weekend: { time: '09:00', minutes: null } }, habits: [{ title: 'Water', minutes: 5 }, { title: 'Plan', schedule: { kind: 'weekdays', days: [1] } }] })).result
    on('2026-03-07') // Saturday
    const water = (await db.habits.toArray()).find(h => h.title === 'Water')!
    await execute('day.log', { habitId: water.id, value: 1 })
    const run = await execute('routine.onDay', { id: r.id, date: '2026-03-07', what: 'copy' })
    const read = async () => dayView((await db.routines.toArray()).filter(x => !x.deletedAt), (await db.habits.toArray()).filter(x => !x.deletedAt), new Map((await db.days.toArray()).map(d => [d.date, d])), '2026-03-07', DEFAULT_ROUTINE_PREFS)
    const view = await read(), [group] = view.parts[0].groups
    expect(view.parts.flatMap(p => p.groups)).toHaveLength(1)
    expect([group.routine!.id, group.routine!.time, group.items.map(i => [i.habit.title, i.state])]).toEqual([run.result.id, '09:00', [['Water', 'done']]])
    expect(view.skipped).toEqual([{ id: r.id, title: 'Morning' }])
    await undoRun(run.runId!)
    const back = await read()
    expect([back.parts[0].groups[0].routine!.id, back.skipped, back.done]).toEqual([r.id, [], 1])
    await expect(execute('routine.onDay', { id: r.id, date: '2026-03-06', what: 'skip' })).rejects.toThrow('over')
  })
  it('brings a routine along on the one date of a habit in it, also when the routine isn’t on that day', async () => {
    on('2026-12-22')
    const r = (await execute('routine.make', { routine: { title: 'Morning', time: '07:00', schedule: { kind: 'weekdays', days: [1, 2] } }, habits: [{ title: 'Water' }, { title: 'Passport', schedule: { kind: 'once', dates: ['2027-01-13'] } }] })).result
    const items = async (date: string) => dayView(await db.routines.toArray(), await db.habits.toArray(), new Map(), date, DEFAULT_ROUTINE_PREFS).parts.flatMap(p => p.groups).flatMap(g => g.items.map(i => [g.routine?.id === r.id, i.habit.title]))
    expect([await items('2027-01-12'), await items('2027-01-13'), await items('2027-01-14')]).toEqual([[[true, 'Water']], [[true, 'Passport']], []])
  })
  it('without habits isn’t on days from before it was made', () => {
    const lunch = routine({ title: 'Lunch', createdAt: '2026-03-10T12:00:00.000Z' }), on = (date: string, r = lunch) => dayView([r], [], new Map(), date, DEFAULT_ROUTINE_PREFS).parts.length
    expect([on('2026-03-09'), on('2026-03-10'), on('2026-03-09', routine({ ...lunch, schedule: { kind: 'daily', starts: '2026-03-02' } }))]).toEqual([0, 1, 1])
  })
  it('moves with the weekend when asked, and keeps the days gone by', async () => {
    on('2026-03-02')
    const [a, b] = [(await execute('routine.create', { title: 'Work', schedule: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } })).result, (await execute('routine.create', { title: 'Swim', schedule: { kind: 'weekdays', days: [2] } })).result]
    on('2026-03-09')
    await execute('routine.prefs.update', { weekend: [5, 6], moveDays: true })
    const now = await db.routines.get(a.id)
    expect([(now!.schedule as { days: number[] }).days.sort(), now!.past.length, (await db.routines.get(b.id))!.schedule]).toEqual([[0, 1, 2, 3, 4], 1, { kind: 'weekdays', days: [2] }])
  })
  it('goes to Google in the same way', () => {
    const made = (schedule: Schedule, over: Partial<Routine> = {}) => eventsOf(routine({ time: '07:00', minutes: 20, inCalendar: true, schedule, ...over }), [], '2026-03-02', '03:00', 'UTC').map(e => [e.key, (e.body as { recurrence?: string[] }).recurrence, e.body.start?.dateTime])
    expect(made({ kind: 'weekdays', days: [1, 3], every: 2, from: '2026-03-02' })).toEqual([['r', ['RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=MO;BYDAY=MO,WE'], '2026-03-02T07:00:00']])
    expect(made({ kind: 'monthweek', nth: -1, day: 5 })).toEqual([['r', ['RRULE:FREQ=MONTHLY;BYDAY=-1FR'], '2026-03-27T07:00:00']])
    expect(made({ kind: 'daily', ends: '2026-03-10', skip: ['2026-03-02', '2026-03-05'], also: ['2026-03-20'] })).toEqual([
      ['r', [expect.stringMatching(/^RRULE:FREQ=DAILY;UNTIL=2026031\dT\d{6}Z$/), 'EXDATE;TZID=UTC:20260305T070000'], '2026-03-03T07:00:00'], ['r:on:2026-03-20', undefined, '2026-03-20T07:00:00'],
    ])
    expect(made({ kind: 'once', dates: ['2026-03-01', '2026-03-09'] })).toEqual([['r:on:2026-03-09', undefined, '2026-03-09T07:00:00']])
    expect(made({ kind: 'monthdays', days: [31], every: 6, from: '2026-02-01' }).map(e => e[1])).toEqual([['RRULE:FREQ=YEARLY;BYMONTH=8;BYMONTHDAY=31'], ['RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1']])
  })
})

describe('Templates of your own', () => {
  const weekend = [6, 0], template = (id: string) => ROUTINE_TEMPLATES.find(t => t.id === id)!
  it('keeps a routine that is there only on its other days, with the times and habits of those', async () => {
    on('2026-03-02')
    const old = (await execute('routine.make', { routine: { title: 'Morning', time: '07:00', weekend: { time: '09:00', minutes: null } }, habits: [{ title: 'Water', minutes: 5 }, { title: 'Plan', schedule: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } }] })).result
    on('2026-03-09')
    const t = template('week-morning'), schedule = scheduleOf(t.days, weekend), found = clashesWith(t.blocks, schedule, await db.routines.toArray(), await db.habits.toArray(), weekend, '2026-03-09')
    expect(found.map(c => [c.routine.title, c.keep])).toEqual([['Morning', { kind: 'weekdays', days: [0, 6] }]])
    const { runId } = await execute('routine.fromTemplate', { title: t.title, routines: routinesFrom(t.blocks, schedule), keep: [{ id: old.id, schedule: found[0].keep }] })
    const now = async (date: string) => dayView((await db.routines.toArray()).filter(x => !x.deletedAt), (await db.habits.toArray()).filter(x => !x.deletedAt), new Map(), date, DEFAULT_ROUTINE_PREFS).parts.flatMap(p => p.groups).map(g => [g.routine!.id === old.id, g.routine!.time, g.items.length])
    expect(await now('2026-03-10')).toEqual([[false, '07:00', 6]])
    expect(await now('2026-03-14')).toEqual([[true, '09:00', 1]])
    await undoRun(runId!)
    expect(await now('2026-03-10')).toEqual([[true, '07:00', 2]])
  })
  it('doesn’t mind a routine at another time or on other days', () => {
    const t = template('week-morning'), at = (r: Partial<Routine>) => clashesWith(t.blocks, scheduleOf('weekdays', weekend), [routine({ title: 'Other', ...r })], [], weekend, '2026-03-02').length
    expect([at({ time: '07:30' }), at({ time: '12:00' }), at({ time: '07:30', schedule: { kind: 'weekdays', days: [6] } }), at({})]).toEqual([1, 0, 0, 0])
  })
  it('makes a full day of the routines there are, saves it and restores it from the backup', async () => {
    await setUpBackup(client())
    await execute('routine.make', { routine: { title: 'Evening', time: '21:00', weekend: { time: '22:00', minutes: null } }, habits: [{ title: 'Read', minutes: 20 }, { title: 'Pack', schedule: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } }] })
    await execute('routine.make', { routine: { title: 'Morning', time: '08:00' }, habits: [] })
    const [routines, habits] = [await db.routines.toArray(), await db.habits.toArray()], today = new Date().toISOString().slice(0, 10)
    const blocks = dayFrom(routines, habits, weekend, true, today)
    expect(blocks.map(b => [b.title, b.time, b.habits.map(h => h.title)])).toEqual([['Morning', '08:00', []], ['Evening', '22:00', ['Read']]])
    await execute('template.create', { title: 'My Saturday', days: 'weekend', block: 'day', blocks })
    await syncBackup(client())
    await newDevice()
    await setUpBackup(client())
    await syncBackup(client())
    expect((await db.routineTemplates.toArray()).map(t => [t.title, t.blocks])).toEqual([['My Saturday', blocks]])
  })
})
