import { expect, it } from 'vitest'
import { inOrder } from '@devflow/modules/projects/ui/tabOrder'

const ALL = ['', 'roadmap', 'tasks', 'notes', 'docs']

it('keeps the order that was chosen, and gives a new tab the place it has by default', () => {
  expect(inOrder([], ALL)).toEqual(ALL)
  expect(inOrder(['docs', 'tasks', '', 'roadmap', 'notes'], ALL)).toEqual(['docs', 'tasks', '', 'roadmap', 'notes'])
  expect(inOrder(['docs', 'tasks', '', 'roadmap'], ALL)).toEqual(['docs', 'tasks', 'notes', '', 'roadmap'])
  expect(inOrder(['docs', 'roadmap', 'tasks', 'notes'], ALL)).toEqual(['', 'docs', 'roadmap', 'tasks', 'notes'])
})

it('leaves out a tab that is gone, and one that is there twice', () => {
  expect(inOrder(['credentials', 'docs', 'docs', '', 'roadmap', 'tasks', 'notes'], ALL)).toEqual(['docs', '', 'roadmap', 'tasks', 'notes'])
})
