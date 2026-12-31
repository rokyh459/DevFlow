import { beforeEach, describe, expect, it } from 'vitest'
import { forgetSyncState, getSyncMinutes, nextSyncAt, noteChange, setSyncMinutes, syncState, tracked } from '@devflow/backend/github/sync/schedule'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { clockTo } from '@devflow/kit/workspace/syncNow'
import { client, db, project, task } from '../../../tests/support/helpers'

const MIN = 60_000, SEC = 1000
const T = Date.parse('2026-12-19T10:00:00Z')
const at = (s: Partial<Parameters<typeof nextSyncAt>[0]>) => nextSyncAt({ minutes: 15, waiting: null, failedAt: null, pushedAt: T, syncedAt: T, ...s }) - T

describe('when the next backup is', () => {
  it('waits for the period to end when changes come in during it', () =>
    expect(at({ waiting: { first: T + 4 * MIN, last: T + 9 * MIN } })).toBe(15 * MIN))
  it('counts down from a change after the period, and starts again with each one', () => {
    const c = T + 70 * MIN
    expect(at({ waiting: { first: c, last: c } })).toBe(70 * MIN + 10 * SEC)
    expect(at({ waiting: { first: c, last: c + 6 * SEC } })).toBe(70 * MIN + 16 * SEC)
  })
  it('isn’t held back for more than two minutes by changes that don’t stop', () => {
    const c = T + 70 * MIN
    expect(at({ waiting: { first: c, last: c + 115 * SEC } })).toBe(72 * MIN)
  })
  it('doesn’t let a look at the repo delay or rush a change', () => {
    const c = T + 31 * MIN
    expect(at({ syncedAt: T + 30 * MIN, waiting: { first: c, last: c } })).toBe(31 * MIN + 10 * SEC)
    expect(at({ syncedAt: T + 10 * MIN, waiting: { first: c, last: c } })).toBe(31 * MIN + 10 * SEC)
  })
  it('looks once per period when nothing changed, and every 15 minutes when every change is sent', () => {
    expect(at({})).toBe(15 * MIN)
    expect(at({ minutes: 60 })).toBe(60 * MIN)
    expect(at({ minutes: 0 })).toBe(15 * MIN)
    expect(at({ minutes: 0, waiting: { first: T + SEC, last: T + SEC } })).toBe(11 * SEC)
  })
  it('tries again after 5 minutes when it failed', () => {
    const c = T + 70 * MIN
    expect(at({ waiting: { first: c, last: c }, failedAt: c + 10 * SEC })).toBe(75 * MIN + 10 * SEC)
  })
})

describe('what waits', () => {
  beforeEach(forgetSyncState)
  it('is gone once sent, and stays when that failed, also for a worker started anew', async () => {
    await noteChange(T)
    await expect(tracked(async () => { throw new Error('offline') })).rejects.toThrow('offline')
    forgetSyncState()
    const s = await syncState()
    expect(s.waiting).toEqual({ first: T, last: T })
    expect(s.failedAt).not.toBeNull()
    await tracked(async () => 1)
    expect(await syncState()).toEqual({ waiting: null, failedAt: null })
  })
  it('stays when something changed during the backup', async () => {
    await noteChange(T)
    await tracked(() => noteChange(T + 5))
    expect((await syncState()).waiting).toEqual({ first: T + 5, last: T + 5 })
  })
  it('keeps the period, 15 minutes until chosen', async () => {
    expect(await getSyncMinutes()).toBe(15)
    await setSyncMinutes(60)
    expect(await getSyncMinutes()).toBe(60)
  })
})

it('remembers when something was sent, not when it only looked', async () => {
  const p = await project()
  await setUpBackup(client()); await syncBackup(client())
  const first = (await db.backup.get('backup'))!.lastPushedAt
  expect(first).toBeTruthy()
  await new Promise(r => setTimeout(r, 5))
  await syncBackup(client())
  const config = (await db.backup.get('backup'))!
  expect(config.lastPushedAt).toBe(first)
  expect(config.lastSyncAt! > first!).toBe(true)
  await task(p.id, 'New'); await syncBackup(client())
  expect((await db.backup.get('backup'))!.lastPushedAt! > first!).toBe(true)
})

it('shows the time left as a clock', () =>
  expect([724, 9, 0, -5, 3900].map(s => clockTo(T + s * SEC, T))).toEqual(['12:04', '0:09', 'now', 'now', '1h 05m']))
