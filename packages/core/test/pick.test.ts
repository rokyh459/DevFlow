import { expect, test } from 'vitest'
import { choose, coveredBy, isIn, type Pick } from '@devflow/core/local/pick'

const file = (path: string): Pick => ({ path, name: path.split('/').pop()!, folder: false }), folder = (path: string): Pick => ({ ...file(path), folder: true })
const paths = (picks: Pick[]) => picks.map(p => p.path)

test('things are chosen once, in the order they were, and let go of', () => {
  const two = choose(choose([], [file('/a/x.md')], true), [file('/b/y.md'), file('/a/x.md')], true)
  expect(paths(two)).toEqual(['/a/x.md', '/b/y.md'])
  expect(paths(choose(two, [file('/a/x.md'), file('/never.md')], false))).toEqual(['/b/y.md'])
})

test('a folder takes the place of what was chosen in it, and covers what is in it', () => {
  const picks = choose([file('/a/x.md'), folder('/a/deep'), file('/ab.md')], [folder('/a')], true)
  expect(paths(picks)).toEqual(['/ab.md', '/a'])
  expect(coveredBy('/a/deep/z.md', picks)?.path).toBe('/a')
  expect(paths(choose(picks, [file('/a/x.md')], true))).toEqual(['/ab.md', '/a'])
})

test('in a folder means below it, not a name that starts the same', () => {
  expect([isIn('/a/b', '/a'), isIn('/ab', '/a'), isIn('/a', '/a'), isIn('/a', '/')]).toEqual([true, false, false, true])
  expect([isIn('C:\\a\\b', 'C:\\a'), isIn('C:\\a', 'C:\\')]).toEqual([true, true])
})
