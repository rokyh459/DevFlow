import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { taskSchema, type Task } from '@devflow/core/model/schemas'
import { dueLabel, todayIso } from '../src/data/format'
import { daysOf, doneGroups, joined, numbered } from '../src/tasks/days'
import { hintsFor, parseQuickAdd } from '../src/tasks/quickAdd'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 28, 9, 0)) })
afterEach(() => { vi.useRealTimers() })
const at = new Date(2026, 11, 1).toISOString()
const task = (title: string, over: Partial<Task>): Task => taskSchema.parse({ id: title, title, createdAt: at, updatedAt: at, ...over })
const names = (groups: { label: string; tasks: Task[] }[]) => groups.map(g => [g.label, g.tasks.map(t => t.title)])

const TASKS = [
  task('two days late', { dueDate: '2026-12-26', dueBlock: 'morning' }), task('late but done', { dueDate: '2026-12-26', status: 'Done' }),
  task('open', { dueDate: '2026-12-28', dueBlock: 'morning' }), task('done', { dueDate: '2026-12-28', dueBlock: 'morning', status: 'Done' }),
  task('dropped', { dueDate: '2026-12-28', status: 'Cancelled' }), task('at three', { dueDate: '2026-12-28', dueTime: '15:00' }),
  task('tomorrow', { dueDate: '2026-12-29', dueBlock: 'evening' }), task('later', { dueDate: '2026-12-30' }), task('no date', {}),
]

it('shows today by block with what is late first, and tomorrow', () => {
  const { today, tomorrow } = daysOf(TASKS, todayIso())
  expect(names(today)).toEqual([['Late', ['two days late']], ['Morning', ['open', 'done']], ['Afternoon', ['at three']]])
  expect(names(tomorrow)).toEqual([['Evening', ['tomorrow']]])
})

it('makes tomorrow’s tasks today’s when the day comes, and what was left late', () => {
  vi.setSystemTime(new Date(2026, 11, 29, 0, 1))
  const { today, tomorrow } = daysOf(TASKS, todayIso())
  expect(names(today)).toEqual([['Late', ['two days late', 'open', 'at three']], ['Evening', ['tomorrow']]])
  expect(names(tomorrow)).toEqual([['Any time', ['later']]])
})

it('puts what was done under the block it was done in', () => {
  const done = (title: string, h: number) => task(title, { status: 'Done', dueDate: '2026-12-28', dueBlock: 'night', completedAt: new Date(2026, 11, 28, h, 5).toISOString() })
  vi.setSystemTime(new Date(2026, 11, 28, 20, 0))
  expect(names(doneGroups([done('later', 15), done('second', 10), done('first', 9)]))).toEqual([['Morning', ['first', 'second']], ['Afternoon', ['later']]])
})

it('writes the chosen blocks as text, each under its name', () => {
  const parts = [{ label: 'Morning', text: numbered([{ title: 'A' }, { title: 'B' }]) }, { label: 'Evening', text: ' ' }, { label: 'Night', text: '1. C' }]
  expect(joined(parts, true)).toBe('Morning\n1. A\n2. B\n\nNight\n1. C')
  expect(joined(parts.slice(0, 1), false)).toBe('1. A\n2. B')
})

it('says the block with the day, unless there is a time', () => {
  expect(dueLabel('2026-12-29', false, null, 'morning')!.text).toBe('Tomorrow, morning')
  expect(dueLabel('2026-12-29', false, '09:00', 'morning')!.text).not.toContain('morning')
})

it('reads in:morning when adding a task', () => {
  expect(parseQuickAdd('Call Ann due:tomorrow in:morning')).toEqual({ title: 'Call Ann', fields: { dueDate: '2026-12-29', dueBlock: 'morning' } })
  expect(parseQuickAdd('Call Ann in:night').fields).toEqual({ dueDate: '2026-12-28', dueBlock: 'night' })
  expect(parseQuickAdd('Put it in:box')).toEqual({ title: 'Put it in:box', fields: {} })
  expect(hintsFor('in:m', [], []).map(h => h.insert)).toEqual(['in:morning', 'in:midday'])
})
