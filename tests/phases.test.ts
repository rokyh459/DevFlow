import { expect, it } from 'vitest'
import { milestoneFor, milestonesByPhase, phaseOptions } from '../src/features/tasks/phases'

const milestone = (id: string, phaseId: string | null, order: number, completedAt: string | null = null) => ({ id, title: id, phaseId, order, completedAt })
const list = [milestone('shipped', 'p1', 1, '2026-01-01'), milestone('later', 'p1', 3), milestone('next', 'p1', 2), milestone('old', 'p2', 1, '2026-01-01'), milestone('loose', null, 1)] as never[]
const phases = [{ id: 'p2', title: 'Two', order: 2 }, { id: 'p1', title: 'One', order: 1 }, { id: 'p3', title: 'Three', order: 3 }] as never[]

it('goes to the first milestone of a phase that isn’t completed, and stays in one that is there already', () => {
  expect(milestoneFor('p1', list)).toBe('next')
  expect(milestoneFor('p1', list, 'later')).toBe('later')
  expect(milestoneFor('p1', list, 'loose')).toBe('next')
  expect(milestoneFor('p2', list)).toBe('old')
  expect(milestoneFor('p3', list)).toBeNull()
  expect(milestoneFor(null, list, 'next')).toBeNull()
})

it('lists phases and milestones in roadmap order, and a phase without a milestone can’t be chosen', () => {
  expect(phaseOptions(phases, list).map(o => [o.label, !!o.disabled])).toEqual([['One', false], ['Two', false], ['Three', true]])
  expect(milestonesByPhase(list, phases).map(o => [o.group, o.label])).toEqual([['One', 'shipped'], ['One', 'next'], ['One', 'later'], ['Two', 'old'], ['No phase', 'loose']])
  expect(milestonesByPhase(list.slice(-1), [])[0].group).toBeUndefined()
})
