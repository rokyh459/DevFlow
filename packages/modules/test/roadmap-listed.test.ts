import { expect, it } from 'vitest'
import type { Task } from '@devflow/core/model/schemas'
import { listed } from '@devflow/modules/roadmap/listed'

const task = (id: string, status = 'Todo', completedAt: string | null = null, parentId: string | null = null) => ({ id, status, completedAt, parentId }) as Task
const ids = (tasks: Task[]) => listed(tasks).shown.map(t => t.id)

it('keeps done tasks under the open ones, the last one done first', () => {
  expect(ids([task('old', 'Done', '2026-12-01'), task('a'), task('no', 'Cancelled'), task('new', 'Done', '2026-12-28'), task('doing', 'In Progress'), task('sub', 'Todo', null, 'a')]))
    .toEqual(['doing', 'a', 'new', 'old', 'no'])
})

it('shows one that was just done also when many are open, and counts the rest', () => {
  const many = Array.from({ length: 9 }, (_, i) => task(`t${i}`)), done = Array.from({ length: 8 }, (_, i) => task(`d${i}`, 'Done', `2026-12-0${i + 1}`))
  const { shown, more } = listed([...many, ...done])
  expect(shown.map(t => t.id)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2'])
  expect(more).toBe(5)
})
