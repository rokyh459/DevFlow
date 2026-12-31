import { describe, expect, it, vi, afterEach } from 'vitest'
import type { LogEntry, Task } from '@devflow/core/model/schemas'
import { fillHabits } from '@devflow/modules/routine/actions/autoHabits'
import { autoFound, type AutoData } from '@devflow/core/routine/auto'
import { searchRecords } from '@devflow/core/query'
import { dayId, plusDays } from '@devflow/core/routine/day'
import { DEFAULT_ROUTINE_PREFS } from '@devflow/core/routine/prefs'
import { mergeRecord } from '@devflow/core/sync/merge'
import { reviewNotices } from '@devflow/modules/routine/notify'
import { askedIn, bucketsOf, byWeekday, factsOf, focusBy, fullDays, kept, moodAndDone, valuesOf } from '@devflow/core/routine/insights'
import { db, execute } from '../../../tests/support/helpers'
import { base, habit, add, on } from './support/routine'

afterEach(() => { vi.useRealTimers() })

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
