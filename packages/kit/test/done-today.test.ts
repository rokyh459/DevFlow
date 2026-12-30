import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { doneToday } from '../src/data/format'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 28, 9, 0)) })
afterEach(() => { vi.useRealTimers() })
const task = (name: string, status: string, at: Date | null) => ({ name, status, completedAt: at?.toISOString() ?? null })

it('takes what was done since midnight here, the latest first, and nothing that was cancelled', () => {
  const tasks = [
    task('just after midnight', 'Done', new Date(2026, 11, 28, 0, 1)), task('last night', 'Done', new Date(2026, 11, 27, 23, 59)),
    task('this morning', 'Done', new Date(2026, 11, 28, 8, 30)), task('dropped', 'Cancelled', new Date(2026, 11, 28, 8, 40)),
    task('open', 'Todo', null), task('done before that was kept', 'Done', null),
  ]
  expect(doneToday(tasks).map(t => t.name)).toEqual(['this morning', 'just after midnight'])
})
