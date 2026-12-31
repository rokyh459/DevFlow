import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'
import { DevFlowDB, db, useDatabase } from '@devflow/core/database/db'
import { followRows, rowsNow } from '@devflow/kit/data/rows'

const until = (ok: () => boolean) => vi.waitFor(() => { if (!ok()) throw new Error('not yet') })
const kv = (n: number) => ({ key: `k${n}`, value: n })
let reads = 0
beforeEach(async () => {
  useDatabase(new DevFlowDB(`rows-${Math.random()}`))
  await db.kv.put(kv(1))
  reads = 0
  const table = db.table('kv'), real = table.toArray.bind(table)
  vi.spyOn(db, 'table').mockImplementation(((name: string) => (name === 'kv' ? { toArray: () => { reads++; return real() } } : table)) as never)
})

it('reads a table once for all its lists, and once more after a change', async () => {
  const told = [vi.fn(), vi.fn(), vi.fn()], stops = told.map(f => followRows('kv', f))
  expect(rowsNow('kv')).toEqual({ live: false })
  await until(() => rowsNow('kv').live)
  expect(reads).toBe(1)
  expect(told.map(f => f.mock.calls.length)).toEqual([1, 1, 1])
  await db.kv.put(kv(2))
  await until(() => rowsNow('kv').rows?.length === 2)
  expect(reads).toBe(2)
  stops.forEach(stop => stop())
})

it('keeps following from one page to the next, and stops when nothing lists it any more', async () => {
  const stop = followRows('kv', () => {})
  await until(() => rowsNow('kv').live)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    stop()
    const again = followRows('kv', () => {})
    expect(rowsNow('kv').live).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(rowsNow('kv').live).toBe(true)
    again()
    vi.advanceTimersByTime(60_000)
    // What was there last is still shown while it is read anew.
    expect(rowsNow('kv')).toEqual({ rows: [kv(1)], live: false })
    expect(reads).toBe(1)
  } finally { vi.useRealTimers() }
})
