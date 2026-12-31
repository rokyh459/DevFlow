import { describe, expect, it } from 'vitest'
import { wholeChange } from '@devflow/worker/approvals'
import { keysIn, linkKeys, openPath, readLink } from '@devflow/core/model/links'
import { dropOrder } from '@devflow/core/model/order'
import { hintsFor, parseQuickAdd } from '@devflow/kit/tasks/quickAdd'
import { readSaved } from '@devflow/ui/table-model'
import { tasksBehind } from '@devflow/core/model/stats'

const keys = new Set(['REL', 'DF'])
describe('links between texts', () => {
  it('finds the keys of projects there are, and nothing else', () => {
    expect(keysIn('See REL-7, DF-12. Not UTF-8, xREL-1, REL-0 or REL-7a', keys).map(k => k.key)).toEqual(['REL-7', 'DF-12'])
  })
  it('links them in HTML, but not in links, code or attributes', () => {
    expect(linkKeys('<p title="REL-1 > x">REL-7</p><code>REL-8</code><a href="#">REL-9</a> REL-1', keys))
      .toBe('<p title="REL-1 > x"><a class="key-link" href="#/open/key/REL-7">REL-7</a></p><code>REL-8</code><a href="#">REL-9</a> <a class="key-link" href="#/open/key/REL-1">REL-1</a>')
  })
  it('reads only its own links', () => {
    expect(readLink(openPath('task', 'a-1'))).toEqual({ kind: 'task', id: 'a-1' })
    for (const other of ['#/open/project/x', '#/home', 'https://a.b/#/open/task/x', '#/open/task/x/y']) expect(readLink(other)).toBeNull()
  })
})

describe('putting something in an order', () => {
  const list = [1, 2, 3].map(order => ({ id: String(order), order }))
  it('goes between its new neighbours', () => {
    expect(dropOrder(list, '3', '1', true)).toEqual({ order: 1.5 })
    expect(dropOrder(list, '3', '1', false)).toEqual({ order: 0 })
    expect(dropOrder(list, '1', '3', true)).toEqual({ order: 4 })
  })
  it('changes nothing when it stays where it is', () => {
    expect(dropOrder(list, '2', '1', true)).toBeNull()
    expect(dropOrder(list, '2', '3', false)).toBeNull()
    expect(dropOrder(list, '2', '2', true)).toBeNull()
  })
  it('gives all of them anew when there is no room', () => {
    expect(dropOrder([{ id: 'a', order: 1 }, { id: 'b', order: 1 }, { id: 'c', order: 2 }], 'c', 'a', true)).toEqual({ ids: ['a', 'c', 'b'] })
  })
})

describe('what is typed in an add line', () => {
  const projects = [{ id: 'p1', key: 'REL', name: 'Relay' }, { id: 'p2', key: 'WEB', name: 'My site' }]
  it('sets labels, project, time and repeat', () => {
    expect(parseQuickAdd('Pay rent #home #bills @mysite every:month due:2030-01-02 at:3pm', projects)).toEqual({ title: 'Pay rent',
      fields: { labels: ['home', 'bills'], projectId: 'p2', repeat: { every: 1, unit: 'month' }, dueDate: '2030-01-02', dueTime: '15:00' } })
  })
  it('keeps what isn’t one of them as text', () => {
    const text = 'Fix #12 for @nobody at:noon every:0w at:25:00 50% !now'
    expect(parseQuickAdd(text, projects)).toEqual({ title: text, fields: {} })
  })
  it('suggests until the word is one', () => {
    expect(hintsFor('!h', projects, []).map(h => h.insert)).toEqual(['!high'])
    expect(hintsFor('!high', projects, [])).toEqual([])
    expect(hintsFor('@re', projects, []).map(h => h.insert)).toEqual(['@REL'])
    expect(hintsFor('@REL', projects, [])).toEqual([])
    for (const plain of ['due', 'every', 'everyone', 'd', 'the']) if (plain === 'everyone' || plain.length < 3) expect(hintsFor(plain, projects, [])).toEqual([])
  })
})

it('offers Allow in a popup only for one short change shown whole', () => {
  const item = { action: 'issue.close', input: {}, title: 'Close issue #4', details: [{ label: 'Issue', text: 'Crash on start' }] }
  expect(wholeChange({ always: false, items: [item] })).toBe('Close issue #4\nIssue: Crash on start')
  expect(wholeChange({ always: true, items: [item] })).toBeNull()
  expect(wholeChange({ always: false, items: [item, item] })).toBeNull()
  expect(wholeChange({ always: false, items: [{ ...item, details: [{ label: 'Text', text: 'x'.repeat(300) }] }] })).toBeNull()
})

it('reads saved filters and drops what isn’t one', () => {
  expect(readSaved([{ name: 'Urgent', search: 'a', filters: { priority: ['Urgent'], bad: 3 }, sort: { id: 'due', direction: 'asc' } }, { name: '' }, null, 4]))
    .toEqual([{ name: 'Urgent', search: 'a', filters: { priority: ['Urgent'] }, sort: { id: 'due', direction: 'asc' } }])
})

it('lists the tasks behind Home’s numbers', () => {
  const now = new Date(2026, 5, 10, 12), t = (id: string, x: object) => ({ id, status: 'Todo', dueDate: null, completedAt: null, deletedAt: null, ...x }) as never
  const b = tasksBehind([t('late', { dueDate: '2026-06-09' }), t('today', { dueDate: '2026-06-10' }), t('far', { dueDate: '2026-07-01' }), t('done', { status: 'Done', dueDate: '2026-06-01', completedAt: now.toISOString() })], now)
  expect([b.late, b.soon, b.finished].map(l => l.map(x => x.id))).toEqual([['late'], ['today'], ['done']])
})
