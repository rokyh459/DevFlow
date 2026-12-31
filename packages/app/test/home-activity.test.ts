import { expect, it } from 'vitest'
import { activityLines, whatOf } from '@devflow/app/pages/home/activity'
import type { Activity } from '@devflow/core/model/schemas'

let n = 0
const entry = (action: string, summary: string, more: Partial<Activity> = {}): Activity => ({ id: `a${++n}`, at: '2026-12-17T10:00:00Z', actor: 'sami', via: 'ui', action, summary, projectId: 'p', targets: [], ...more })
const shown = (list: Activity[], limit = 5) => activityLines(list, limit).map(l => [l.titles.join(', ') || null, whatOf(l)])

it('says what it was about first and joins the same change in a row', () => {
  expect(shown([
    entry('task.create', 'Added task “A”'), entry('task.create', 'Added task “B”'), entry('milestone.create', 'Added milestone “C”'),
    entry('task.create', 'Added task “D”'), entry('task.update', 'Moved “E” to Done'), entry('task.update', 'Moved “F” to Done'),
  ])).toEqual([['A, B', 'Added 2 tasks'], ['C', 'Added milestone'], ['D', 'Added task'], ['E, F', 'Moved to Done · 2 times']])
})

it('keeps people and agents apart, and whole what it can’t split', () => {
  expect(shown([
    entry('task.create', 'Added task “A”'), entry('task.create', 'Added task “B”', { via: 'agent', actor: 'Claude Code' }),
    entry('task.link', 'Linked “A” to event “B”'), entry('trash.empty', 'Deleted 2 items forever'), entry('roadmap.apply', 'Planned “Relay”: added 1 phase, 2 tasks'),
  ])).toEqual([['A', 'Added task'], ['B', 'Added task'], [null, 'Linked “A” to event “B”'], [null, 'Deleted 2 items forever'], ['Relay', 'Added 1 phase, 2 tasks']])
})

it('stops at the limit, but still counts into the last line', () => {
  expect(shown([entry('task.create', 'Added task “A”'), entry('note.create', 'Added note “N”'), entry('note.create', 'Added note “M”'), entry('task.create', 'Added task “B”')], 2)).toEqual([['A', 'Added task'], ['N, M', 'Added 2 notes']])
})
