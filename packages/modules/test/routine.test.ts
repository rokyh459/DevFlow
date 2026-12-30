import { describe, expect, it, vi, afterEach } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { Habit, LogEntry, Schedule } from '@devflow/core/model/schemas'
import { dayAt, dayId, daysBetween, journalId, periodStart, plusDays } from '@devflow/core/routine/day'
import { DEFAULT_ROUTINE_PREFS, getRoutinePrefs } from '@devflow/core/routine/prefs'
import { habitDay, hasDay, nextDays, ruleOn, scheduleText, targetText } from '@devflow/core/routine/schedule'
import { standingOf } from '@devflow/core/routine/streak'
import { dayView, itemOn, partAt } from '@devflow/core/routine/today'
import { ROUTINE_TEMPLATES, routinesFrom, scheduleOf } from '@devflow/core/routine/templates'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { isValid as isUlid } from 'ulid'
import { mergeRecord } from '@devflow/core/sync/merge'
import { client, ctx, db, execute, newDevice } from '../../../tests/support/helpers'
import { base, habit, routine, add, on } from './support/routine'

const REPO = 'octo/devflow-backup'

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
