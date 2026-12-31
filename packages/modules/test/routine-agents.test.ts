import { describe, expect, it, vi, afterEach } from 'vitest'
import type { Routine } from '@devflow/core/model/schemas'
import { unpacked } from '@devflow/core/agent/compact'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { eventsOf, planRoutines, rulesOf } from '@devflow/modules/routine/calendar'
import { searchRecords } from '@devflow/core/query'
import { db, execute } from '../../../tests/support/helpers'
import { routine, add, on } from './support/routine'

afterEach(() => { vi.useRealTimers() })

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
    const write = (action: string, input: object) => call('routine_write', { changes: [{ action, input }] })
    const all = async () => (unpacked(await call('routine_get', { what: 'all' })) as any).routines as any[]
    const { results: [{ id }] } = await write('routine.make', { routine: { title: 'Gym', time: '18:00', color: '#2f9e6b', schedule: { kind: 'weekdays', days: [1, 3], every: 2, from: '2026-12-21' } }, habits: [{ title: 'Warm up' }, { title: 'Lift' }] })
    expect((await all())[0]).toMatchObject({ id, color: '#2f9e6b', schedule: { kind: 'weekdays', days: [1, 3], every: 2, from: '2026-12-21' } })
    await write('routine.update', { id, schedule: { kind: 'monthdays', days: [13] } })
    await write('habit.create', { title: 'Doctor', routineId: id, schedule: { kind: 'once', dates: ['2027-01-14'] } })
    const { dates } = unpacked(await call('routine_get', { what: 'dates', date: '2027-01-12', days: 3 })) as any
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
