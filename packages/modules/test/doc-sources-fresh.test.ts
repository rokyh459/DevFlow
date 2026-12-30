import { expect, it } from 'vitest'
import type { SourceChange } from '@devflow/modules/docs/sources/check'
import { freshIn } from '@devflow/modules/docs/ui/sources/fresh'
import type { Looked } from '@devflow/modules/docs/ui/sources/store'

const change = (path: string, disk: string | null, side: SourceChange['side'] = 'in', app = 'x') => ({ path, name: path, side, doc: null, disk, app, plain: true }) as SourceChange
const looked = (...changes: SourceChange[]) => new Map([['l', { link: { link: 'l' }, found: { record: { projectId: 'p' }, changes }, error: null } as unknown as Looked]])

it('tells about each change on the computer once, and never about what was written in DevFlow', () => {
  const told = new Map<string, Set<string>>(), paths = (at?: ReadonlyMap<string, Looked>) => freshIn(at, told).map(f => f.change.path)
  expect(paths(looked(change('a.md', '1'), change('b.md', null), change('mine.md', '1', 'out')))).toEqual(['a.md', 'b.md'])
  expect(paths(looked(change('a.md', '1', 'both', 'y'), change('b.md', null)))).toEqual([])
  expect(paths(looked(change('a.md', '2'), change('b.md', null)))).toEqual(['a.md'])
  // The helper or the file is away for a moment.
  expect(paths(undefined)).toEqual([])
  expect(paths(new Map([['l', { ...looked().get('l')!, found: null, error: 'gone' }]]))).toEqual([])
  expect(paths(looked(change('a.md', '2')))).toEqual([])
  // Applied, and later the same again.
  expect(paths(looked())).toEqual([])
  expect(paths(looked(change('a.md', '2')))).toEqual(['a.md'])
})
