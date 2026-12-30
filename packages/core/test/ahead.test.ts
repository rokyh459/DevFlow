import { describe, expect, it } from 'vitest'
import { ahead } from '@devflow/core/notify/ahead'
import { DEFAULT_PREFS } from '@devflow/core/notify/prefs'
import { dueAhead } from '@devflow/core/notify/sources/due'
import type { NotifyInput } from '@devflow/core/notify/notify'

const t = (s: string) => new Date(s).getTime()
const from = t('2026-03-05T06:00:00'), to = t('2026-03-12T06:00:00')
const say = (key: string): NotifyInput => ({ kind: 'app.habit', title: key, dedupeKey: key })

describe('what is told in the coming days', () => {
  it('finds each notice at the minute it starts, once', () => {
    const times = { a: t('2026-03-05T07:00:00'), b: t('2026-03-05T07:13:00'), c: t('2026-03-09T23:59:00') }
    const list = ahead(now => Object.entries(times).filter(([, at]) => at <= now.getTime() && now.getTime() < at + 30 * 60_000).map(([k]) => say(k)), from, to, 60_000)
    expect(list.map(a => [a.input.dedupeKey, a.at])).toEqual([['a', times.a], ['b', times.b], ['c', times.c]])
    expect(list[0].until).toBe(times.a + 60_000)
  })
  it('leaves out what is up already and what comes after', () => {
    const at = (k: string, s: string) => (now: Date) => (t(s) <= now.getTime() && now.getTime() < t(s) + 3_600_000 ? [say(k)] : [])
    expect(ahead(at('old', '2026-03-05T05:30:00'), from, to, 1)).toEqual([])
    expect(ahead(at('late', '2026-03-12T06:01:00'), from, to, 1)).toEqual([])
    expect(ahead(at('last', '2026-03-12T06:00:00'), from, to, 1)).toHaveLength(1)
  })
  it('has tasks before they are due, also shortly before, and when they are late', () => {
    const task = { id: 'x', projectId: null, title: 'Pay', description: '', status: 'Todo', deletedAt: null, dueDate: '2026-03-06', dueTime: '14:20' } as never
    const list = dueAhead([task], [], { ...DEFAULT_PREFS, dueLead: 5 }, from, to)
    expect(list.map(a => [a.input.kind, a.at])).toEqual([['app.task_due', t('2026-03-06T14:15:00')], ['app.task_overdue', t('2026-03-06T14:20:00')]])
  })
})
