import { expect, it } from 'vitest'
import { addPoint, dropPoint, toPick } from '../src/features/tasks/lunch'

it('adds and drops points, numbers them again and keeps what was typed', () => {
  const two = addPoint(addPoint('', 'Fix $1 login'), 'City pages')
  expect(two).toBe('1. Fix $1 login\n2. City pages')
  expect(dropPoint(two, 'Fix $1 login')).toBe('1. City pages')
  expect(dropPoint('Today:\n1. A\n2. B, tested\n3. C', 'A')).toBe('Today:\n1. B, tested\n2. C')
  expect(dropPoint('1. B, tested', 'B')).toBe('1. B, tested')
  expect(dropPoint('1. A', 'A')).toBe('')
})

it('offers open tasks and what was done today, by project', () => {
  const task = (id: string, status: string, projectId: string | null, completedAt: string | null = null, deletedAt: string | null = null) => ({ id, status, projectId, completedAt, deletedAt, order: 0 })
  const groups = toPick([
    task('todo', 'Todo', 'p'), task('today', 'Done', 'p', new Date().toISOString()), task('doing', 'In Progress', 'p'),
    task('old', 'Done', 'p', '2020-01-01T00:00:00.000Z'), task('dropped', 'Cancelled', 'p'), task('trash', 'Todo', 'p', null, '2020-01-01'), task('loose', 'Todo', null),
  ] as never, [{ id: 'p' }, { id: 'empty' }] as never)
  expect(groups.map(g => [g.project?.id ?? null, g.tasks.map(t => t.id)])).toEqual([['p', ['doing', 'today', 'todo']], [null, ['loose']]])
})
