import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { driveFolder } from '@devflow/core/google/api'
import { planDeadlines, syncDeadlines } from '@devflow/core/google/deadlines'
import { googleIds } from '@devflow/core/google/ids'
import { DEADLINE_SCOPE, SERVICES, WHOLE_DRIVE } from '@devflow/core/google/config'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { setLocal } from '@devflow/core/session'
import { setKV, useDatabase } from '@devflow/core/database/db'
import { client, ctx, db, execute, newDevice, project, task } from '../../../tests/support/helpers'

vi.mock('@devflow/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))

/** Just enough of Drive and Calendar: one account, seen by every computer in a test. */
let files: any[], cals: any[], events: any[], down: number | null, n = 0
const google = async (input: any, init: RequestInit = {}) => {
  const url = new URL(String(input)), p = decodeURIComponent(url.pathname), method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(String(init.body)) : {}
  const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
  const no = (status: number) => new Response(JSON.stringify({ error: { message: 'no' } }), { status })
  if (down) return no(down)
  await new Promise(r => setTimeout(r, 1))
  if (p === '/drive/v3/files' && method === 'POST') { const f = { id: `f${++n}`, trashed: false, ...body, parents: body.parents ?? ['root'] }; files.push(f); return ok(f) }
  if (p === '/drive/v3/files') {
    const q = url.searchParams.get('q')!, mark = /key='([^']+)' and value='([^']+)'/.exec(q), name = /name='([^']+)'/.exec(q)?.[1], parent = /'([^']+)' in parents/.exec(q)?.[1]
    return ok({ files: files.filter(f => !f.trashed && (mark ? f.appProperties?.[mark[1]] === mark[2] : f.name === name && f.parents.includes(parent))) })
  }
  let m = /^\/drive\/v3\/files\/(.+)$/.exec(p)
  if (m) { const f = files.find(x => x.id === m![1]); if (!f) return no(404); if (method === 'PATCH') f.appProperties = { ...f.appProperties, ...body.appProperties }; return ok(f) }
  if (p === '/calendar/v3/users/me/calendarList') return ok({ items: cals })
  if (p === '/calendar/v3/calendars') { const c = { id: `c${++n}`, accessRole: 'owner', ...body }; cals.push(c); return ok(c) }
  m = /^\/calendar\/v3\/calendars\/([^/]+)$/.exec(p)
  if (m) { const c = cals.find(x => x.id === m![1]); return c ? ok(c) : no(404) }
  m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/.exec(p)!
  if (!m[2]) { if (method === 'GET') return ok({ items: events.filter(e => e.cal === m![1]) }); const e = { id: `e${++n}`, cal: m[1], updated: new Date().toISOString(), ...body }; events.push(e); return ok(e) }
  if (method === 'DELETE') { events = events.filter(e => e.id !== m![2]); return new Response(null, { status: 204 }) }
  return ok(Object.assign(events.find(e => e.id === m![2]), body))
}
const connect = (email = 'ana@example.com', more: string[] = []) => setLocal('devflow_google', { email, name: null, picture: null, services: ['drive', 'calendar'], agents: {}, scopes: [...SERVICES.drive.scopes, ...SERVICES.calendar.scopes, DEADLINE_SCOPE, ...more] })
const sync = () => syncBackup(client())
const start = async () => { await setUpBackup(client()); return sync() }
/** A computer of its own: the same GitHub account, and Google connected. */
const another = async (email?: string) => { const d = await newDevice(); await connect(email); return d }
const deadlines = async () => { await sync(); return syncDeadlines() }
const turnOn = () => setLocal('devflow_deadline_calendar', true)

beforeEach(async () => { files = []; cals = []; events = []; down = null; vi.stubGlobal('fetch', google); await connect() })
afterEach(() => vi.unstubAllGlobals())

describe('One Drive folder for every computer', () => {
  it('takes the folder from the backup', async () => {
    const root = await driveFolder(), relay = await driveFolder('Relay')
    await start()
    expect(ctx.gh.files('octo/devflow-backup')['google.json']).toContain(relay)
    expect(ctx.gh.files('octo/devflow-backup')['google.json']).not.toContain('ana@example.com')
    await another(); await start()
    expect((await googleIds()).folders).toEqual({ '': root, Relay: relay })
    expect([await driveFolder(), await driveFolder('Relay')]).toEqual([root, relay])
    expect(files).toHaveLength(2)
  })
  it('finds it in Drive when the backup doesn’t know it, also one from before folders were marked', async () => {
    const relay = await driveFolder('Relay')
    await another()
    expect(await driveFolder('Relay')).toBe(relay)
    for (const f of files) delete f.appProperties
    await another()
    expect(await driveFolder('Relay')).toBe(relay)
    expect(files).toHaveLength(2)
  })
  it('never takes a folder of the person’s own for it', async () => {
    files.push({ id: 'theirs', name: 'DevFlow', parents: ['root'], trashed: false })
    await connect(undefined, [WHOLE_DRIVE])
    expect(await driveFolder()).not.toBe('theirs')
  })
  it('makes one for several files at once, none when Google fails, and a new one when it was deleted', async () => {
    const all = await Promise.all([driveFolder('A'), driveFolder('A'), driveFolder('B')])
    expect(all[0]).toBe(all[1])
    expect(files).toHaveLength(3)
    down = 500
    await expect(driveFolder('A')).rejects.toThrow()
    down = null
    expect(files).toHaveLength(3)
    files.find(f => f.id === all[0]).trashed = true
    expect(await driveFolder('A')).not.toBe(all[0])
  })
  it('keeps ids from before they were backed up, and those of another Google account apart', async () => {
    files.push({ id: 'old', name: 'DevFlow', parents: ['root'], trashed: false })
    await setKV('google:folder:', 'old'); await setKV('google:deadlineCalendar', 'oldcal')
    await start()
    expect(await googleIds()).toEqual({ calendar: 'oldcal', folders: { '': 'old' } })
    expect(await driveFolder()).toBe('old')
    await another('bo@example.com'); await start()
    expect(await googleIds()).toEqual({})
  })
  it('settles on the one backed up first, and passes on a replacement', async () => {
    const one = db
    await start()
    const two = await another(); await start()
    await setKV('google:folder:', 'second')
    useDatabase(one); await setKV('google:folder:', 'first'); await sync()
    useDatabase(two); await sync()
    expect((await googleIds()).folders).toEqual({ '': 'first' })
    const made = await driveFolder() // "first" isn't in Drive any more
    await sync()
    useDatabase(one); await sync()
    expect((await googleIds()).folders).toEqual({ '': made })
    expect((await sync()).pushed).toBe(0)
  })
})

describe('One DevFlow calendar for every computer', () => {
  it('shares the calendar, with every date in it once', async () => {
    const p = await project(), t = await task(p.id, 'Ship', { dueDate: '2026-12-20' })
    await start(); await turnOn(); await deadlines(); await sync()
    const one = db
    const two = await another(); await setUpBackup(client()); await turnOn(); await deadlines()
    expect([cals.length, events.length]).toEqual([1, 1])
    await execute('task.update', { id: t.id, dueDate: '2026-12-22' })
    await task(p.id, 'New there', { dueDate: '2026-12-24' })
    await deadlines()
    useDatabase(one); await deadlines()
    expect(events.map(e => e.start.date).sort()).toEqual(['2026-12-22', '2026-12-24'])
    expect((await db.tasks.get(t.id))!.dueDate).toBe('2026-12-22')
    await execute('task.delete', { id: t.id }); await deadlines()
    useDatabase(two); await deadlines()
    expect(events.map(e => e.start.date)).toEqual(['2026-12-24'])
  })
  it('finds the calendar in Google when the backup doesn’t have it yet', async () => {
    await turnOn(); await syncDeadlines()
    await another(); await turnOn(); await syncDeadlines()
    expect(cals).toHaveLength(1)
  })
  it('backs up first only when dates have to change', async () => {
    const p = await project(); await task(p.id, 'Ship', { dueDate: '2026-12-20' })
    await start(); await turnOn()
    let backups = 0
    const before = async () => { backups++; await sync() }
    await syncDeadlines(before)
    expect([backups, events.length]).toEqual([1, 1])
    await syncDeadlines(before)
    expect(backups).toBe(1)
    await task(p.id, 'More', { dueDate: '2026-12-21' }); await syncDeadlines(before)
    expect([backups, events.length]).toEqual([2, 2])
  })
  it('leaves dates of things it doesn’t know', () => {
    const event = { id: 'e1', key: 'task:1', title: 'x', date: '2026-12-20', synced: '2026-12-20', updated: '2026-12-10T10:00:00Z' }
    expect(planDeadlines([], [event], () => false).remove).toEqual([])
    expect(planDeadlines([], [event], () => true).remove).toEqual(['e1'])
  })
})
