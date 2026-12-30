import { describe, expect, it } from 'vitest'
import { countTicks, openByStatus, openStats, taskFlow, unitsSince, wholeRange } from '@devflow/core/model/stats'
import { taskSchema, type Task } from '@devflow/core/model/schemas'

const now = new Date(2026, 11, 17, 10)
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString()
let n = 0
const task = (t: Partial<Task>): Task => taskSchema.parse({ id: `t${++n}`, title: 'x', createdAt: at(1), updatedAt: at(1), ...t })

describe('taskFlow', () => {
  it('counts by the person’s own day and ends today', () => {
    const flow = taskFlow([task({ createdAt: at(17, 0) }), task({ createdAt: at(1), status: 'Done', completedAt: at(16, 23) })], 14, 'day', now)
    expect(flow).toHaveLength(14)
    expect(flow[13]).toEqual({ from: '2026-12-17', to: '2026-12-17', added: 1, finished: 0 })
    expect(flow[12].finished).toBe(1)
    expect(flow.reduce((s, b) => s + b.added, 0)).toBe(1)
  })
  it('groups into weeks without gaps and leaves out cancelled tasks', () => {
    const flow = taskFlow([task({ createdAt: at(11) }), task({ createdAt: at(10) }), task({ createdAt: at(10), status: 'Cancelled' })], 12, 'week', now)
    expect(flow.slice(-2)).toEqual([{ from: '2026-12-04', to: '2026-12-10', added: 1, finished: 0 }, { from: '2026-12-11', to: '2026-12-17', added: 1, finished: 0 }])
  })
})

it('open work: doing, waiting, late and due', () => {
  const a = task({ status: 'In Progress', dueDate: '2026-12-16' }), b = task({ blockedBy: [a.id], dueDate: '2026-12-23' }), c = task({ dueDate: '2026-12-24' }), d = task({ status: 'Done', dueDate: '2026-12-01' })
  const all = [a, b, c, d]
  expect(openStats(all, new Map(all.map(t => [t.id, t])), now)).toEqual({ open: 3, doing: 1, review: 0, waiting: 1, late: 1, dueSoon: 1 })
  expect(openByStatus(all).map(s => s.count)).toEqual([0, 2, 1, 0])
})

it('axis marks are whole, round numbers that reach the highest value', () => {
  expect(countTicks(0)).toEqual([0, 1, 2])
  expect(countTicks(3)).toEqual([0, 1, 2, 3])
  expect(countTicks(7)).toEqual([0, 2, 4, 6, 8])
  expect(countTicks(43)).toEqual([0, 20, 40, 60])
})

it('months and years follow the calendar', () => {
  const list = [task({ createdAt: at(1) }), task({ createdAt: new Date(2026, 10, 30, 12).toISOString() }), task({ createdAt: new Date(2025, 5, 1, 12).toISOString() })]
  expect(taskFlow(list, 2, 'month', now)).toEqual([{ from: '2026-11-01', to: '2026-11-30', added: 1, finished: 0 }, { from: '2026-12-01', to: '2026-12-31', added: 1, finished: 0 }])
  expect(taskFlow(list, 2, 'year', now).map(b => [b.from, b.added])).toEqual([['2025-01-01', 1], ['2026-01-01', 2]])
})

it('“All” reaches back to the first task, in steps that fit', () => {
  const since = (y: number, m: number, d: number) => wholeRange([task({ createdAt: new Date(y, m, d, 12).toISOString() })], now)
  expect(since(2026, 11, 10)).toEqual({ count: 14, unit: 'day' })
  expect(since(2026, 9, 1)).toEqual({ count: 12, unit: 'week' })
  expect(since(2025, 11, 20)).toEqual({ count: 13, unit: 'month' })
  expect(since(2021, 0, 1)).toEqual({ count: 6, unit: 'year' })
})

it('counts how far back the first task is, in each step', () => {
  const list = [task({ createdAt: new Date(2025, 10, 30, 12).toISOString() }), task({ createdAt: new Date(2020, 0, 1).toISOString(), status: 'Cancelled' })]
  expect((['day', 'week', 'month', 'year'] as const).map(u => unitsSince(list, u, now))).toEqual([383, 55, 14, 2])
})
