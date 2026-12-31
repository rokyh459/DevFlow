import { describe, expect, it, vi, afterEach } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { Habit, Routine, Schedule } from '@devflow/core/model/schemas'
import { eventsOf } from '@devflow/modules/routine/calendar'
import { DEFAULT_ROUTINE_PREFS } from '@devflow/core/routine/prefs'
import { dayOfTime, habitDay, hasDay, nextDays, scheduleText } from '@devflow/core/routine/schedule'
import { dayView } from '@devflow/core/routine/today'
import { minutesOf } from '@devflow/core/routine/times'
import { clashesWith, dayFrom, ROUTINE_TEMPLATES, routinesFrom, scheduleOf } from '@devflow/core/routine/templates'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { budgetOf, planOf } from '@devflow/core/routine/plan'
import { client, db, execute, newDevice } from '../../../tests/support/helpers'
import { habit, routine, on } from './support/routine'

afterEach(() => { vi.useRealTimers() })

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
