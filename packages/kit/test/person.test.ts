import { expect, test } from 'vitest'
import { personOf } from '@devflow/kit/data/format'

test('you are "You", whether you were signed in when you changed it or not; others go by name', () => {
  expect(['Octo', 'octo', null, undefined, 'Claude', 'hubot'].map(n => personOf(n, 'octo'))).toEqual(['You', 'You', 'You', 'You', 'Claude', 'hubot'])
  expect(personOf('octo', undefined)).toBe('octo')
})
