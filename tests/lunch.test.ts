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

it('offers open or completed tasks, the latest on top and its project first', () => {
  const task = (id: string, status: string, projectId: string | null, createdAt: string, completedAt: string | null = null, deletedAt: string | null = null) => ({ id, status, projectId, createdAt, updatedAt: createdAt, completedAt, deletedAt })
  const tasks = [
    task('old', 'Todo', 'a', '2026-01-01'), task('new', 'Todo', 'a', '2026-01-05'), task('newest', 'In Progress', 'b', '2026-01-09'), task('loose', 'Todo', null, '2026-01-02'),
    task('done first', 'Done', 'b', '2026-01-08', '2026-01-09'), task('done last', 'Done', 'a', '2025-01-01', '2026-01-10'),
    task('dropped', 'Cancelled', 'a', '2026-01-11'), task('trash', 'Todo', 'a', '2026-01-11', null, '2026-01-12'),
  ] as never
  const ids = (show: 'open' | 'done' | 'all') => toPick(tasks, [{ id: 'a' }, { id: 'b' }, { id: 'empty' }] as never, show).map(g => [g.project?.id ?? null, g.tasks.map(t => t.id)])
  expect(ids('open')).toEqual([['b', ['newest']], ['a', ['new', 'old']], [null, ['loose']]])
  expect(ids('done')).toEqual([['a', ['done last']], ['b', ['done first']]])
  expect(ids('all')).toEqual([['a', ['done last', 'new', 'old']], ['b', ['newest', 'done first']], [null, ['loose']]])
})
