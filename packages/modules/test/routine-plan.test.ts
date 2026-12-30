import { describe, expect, it, vi, afterEach } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { Habit, Routine } from '@devflow/core/model/schemas'
import { dayId } from '@devflow/core/routine/day'
import { DEFAULT_ROUTINE_PREFS } from '@devflow/core/routine/prefs'
import { getTimer, isOver, leftOf, nextTimer, type Timer } from '@devflow/core/routine/timer'
import { momentOf, remindLater, LATER_KEY, routineNotices, streakNotice, type Later } from '@devflow/modules/routine/notify'
import { getKV } from '@devflow/core/database/db'
import { budgetOf, clashes, nextGap, placeOf, placeOfMoment, planOf, timeAtPlace, unfinishedOf } from '@devflow/core/routine/plan'
import { db, execute } from '../../../tests/support/helpers'
import { base, habit, routine, add, on } from './support/routine'

afterEach(() => { vi.useRealTimers() })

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
