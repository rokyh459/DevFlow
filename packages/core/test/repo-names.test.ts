import { expect, test } from 'vitest'
import { sameRepo } from '@devflow/core/github/names'

test('a renamed repo is still the same one', async () => {
  const ask = async (name: string) => { if (name === 'a/gone') throw new Error('Not Found'); return { fullName: name === 'a/old' ? 'a/New' : name } }
  expect(await sameRepo('a/old', 'a/new', ask)).toBe(true)
  expect(await sameRepo('A/new', 'a/NEW', ask)).toBe(true)
  expect(await sameRepo('a/other', 'a/new', ask)).toBe(false)
  expect(await sameRepo('a/gone', 'a/new', ask)).toBe(false)
})
