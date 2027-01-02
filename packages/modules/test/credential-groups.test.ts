import { expect, it } from 'vitest'
import { entryOf, type EntryInput } from '@devflow/core/secrets/entry'
import { columnsOf, groupsOf } from '../src/passwords/ui/project/grouping'

const item = (id: string, entry: EntryInput) => ({ id, projectId: 'p', updatedAt: '', entry: entryOf({ title: id, ...entry }) })

it('what is of a service is under it, its keys first; the rest goes by kind, and services without anything are last', () => {
  const all = [item('stripe', { kind: 'service' }), item('admin', { kind: 'login', service: 'stripe' }), item('KEY', { kind: 'key', service: 'stripe' }), item('mail', { kind: 'service' }),
    item('LOOSE', { kind: 'key', service: 'gone' }), item('box', { kind: 'server' }), item('aws', { kind: 'service' }), item('AWS_KEY', { kind: 'key', service: 'aws' })]
  const groups = groupsOf(all.filter(i => i.id !== 'aws'), new Map(all.map(i => [i.id, i])))
  // Its service is only in another environment: still under that one.
  expect(groups.map(g => [g.title, g.of.map(i => i.id)])).toEqual([['aws', ['AWS_KEY']], ['stripe', ['KEY', 'admin']], ['Keys', ['LOOSE']], ['Servers', ['box']], ['Services', ['mail']]])
})

it('the columns get about as much each', () => {
  const group = (id: string, n: number) => ({ id, title: id, of: Array.from({ length: n }, (_, i) => item(`${id}${i}`, {})) })
  expect(columnsOf([group('a', 9), group('b', 2), group('c', 3), group('d', 1)]).map(c => c.map(g => g.id))).toEqual([['a'], ['b', 'c', 'd']])
  expect(columnsOf([group('a', 1)])).toHaveLength(1)
})
