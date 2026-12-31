import { beforeEach, describe, expect, it, vi } from 'vitest'
import { changedIn } from '@devflow/core/log/changed'
import { cleanText, forgetLog, logBackup, logBackupFailed, LogDB, logEvent, logSignIn, logVersion, problemText, readLog, useLogDatabase, watchProblems } from '@devflow/core/log/log'
import { deleteWorkspace, createWorkspace } from '@devflow/core/workspace/registry'
import { setAuth } from '@devflow/core/session'
import { undoRun } from '@devflow/core/actions/registry'
import { db, execute, getTask, project, task, TOKEN } from '../../../tests/support/helpers'

const texts = async () => (await readLog(100)).map(e => e.text)
const settled = () => new Promise(r => setTimeout(r, 30))
const lastChange = async () => (await db.activity.orderBy('at').reverse().toArray()).sort((a, b) => b.id.localeCompare(a.id))[0]

// The sign-in every test starts with is told too.
beforeEach(async () => { await settled(); useLogDatabase(new LogDB(`log-${Math.random()}`)) })

describe('what a change says of itself', () => {
  it('has picked values from and to, in Activity', async () => {
    const t = await task(null, 'Secret plan')
    await execute('task.update', { id: t.id, status: 'In Progress', dueDate: '2027-01-05', priority: 'High' })
    expect((await lastChange()).changed).toEqual(expect.arrayContaining([{ field: 'status', from: t.status, to: 'In Progress' }, { field: 'dueDate', from: null, to: '2027-01-05' }]))
  })
  it('never has what a person wrote, nor a link to another record', async () => {
    const p = await project(), t = await task(p.id, 'Before')
    await execute('task.update', { id: t.id, title: 'My private words', acceptance: [{ text: 'Private too', done: false }] })
    const a = await lastChange()
    expect(a.changed).toBeUndefined()
    expect(changedIn([{ table: 'tasks', before: t, after: { ...t, projectId: 'x', title: '2026-01-01x' } }])).toEqual([])
  })
  it('says nothing for a new one or for several', async () => {
    const t = await task(null, 'A')
    expect((await lastChange()).changed).toBeUndefined()
    const now = await getTask(t.id), change = { table: 'tasks', before: now, after: { ...now, priority: 'High' } }
    expect(changedIn([change])).toHaveLength(1)
    expect(changedIn([change, change])).toEqual([])
  })
})

describe('the log', () => {
  it('has the small changes that Activity leaves out, and their undo', async () => {
    const { result: made } = await execute('habit.create', { title: 'Read' }), before = await db.activity.count()
    const { runId } = await execute('day.log', { habitId: (made as { id: string }).id, value: 1 })
    await undoRun(runId!)
    await settled()
    expect(await db.activity.count()).toBe(before)
    expect(await texts()).toEqual([expect.stringContaining('Undid'), expect.stringContaining('Read')])
  })
  it('counts the same thing in a row as one, and small changes each on their own', async () => {
    for (let i = 0; i < 3; i++) { await logBackupFailed(new Error('GitHub did not answer')); await logEvent({ kind: 'change', text: 'Checked off Read' }) }
    expect((await readLog(100)).filter(e => e.kind === 'problem')).toMatchObject([{ text: 'Backup: GitHub did not answer', times: 3 }])
    expect(await readLog(100)).toHaveLength(4)
  })
  it('tells of backups that did something', async () => {
    await logBackup({ pulled: 0, pushed: 0 }); await logBackup({ pulled: 2, pushed: 1 })
    expect(await texts()).toEqual(['Sent 1 change, Took in 2 changes'])
  })
  it('tells who signed in and out, and not that a token was renewed', async () => {
    await setAuth({ ...TOKEN, token: 'renewed' }); await setAuth(null); await settled()
    expect(await texts()).toEqual(['Signed out of GitHub'])
    await logSignIn('Google', null, 'a@b.c')
    expect((await texts())[0]).toBe('Signed in to Google as a@b.c')
  })
  it('tells of another version, not of the first', async () => {
    let kept: string | null = null
    const store = { get: async () => kept, set: async (v: string) => { kept = v } }
    for (const v of ['1.0', '1.0', '1.1']) await logVersion(v, store)
    expect(await texts()).toEqual(['Updated from 1.0 to 1.1'])
  })
  it('is each workspace’s own, and goes with it', async () => {
    const ws = await createWorkspace({ name: 'Other' })
    await logEvent({ kind: 'app', text: 'There', workspace: ws.id }); await logEvent({ kind: 'app', text: 'Here' })
    expect(await texts()).not.toContain('There')
    await deleteWorkspace(ws.id)
    expect(await readLog(10, ws.id)).toEqual([])
    await forgetLog('none')
  })
  it('never stops what it tells of', async () => {
    const broken = new LogDB(`broken-${Math.random()}`)
    broken.close({ disableAutoOpen: true }); useLogDatabase(broken)
    await expect(logEvent({ kind: 'app', text: 'x' })).resolves.toBeUndefined()
  })
})

describe('a problem', () => {
  it.each([
    ['Bad token ghp_abcDEF123456 for you', 'Bad token … for you'], ['Authorization: Bearer abc.def.ghi1', 'Authorization: Bearer …'],
    ['GET https://x.io/a?key=12&b=c#t=9 failed', 'GET https://x.io/a?key=…&b=… failed'],
    ['postgres://me:hunter2@db/x', 'postgres://…@db/x'], ['password=hunter2', 'password …'],
    ['No task called “My private words”.', 'No task called “…”.'], ['Unexpected "diary text" here', 'Unexpected “…” here'],
  ])('is told without secrets or what a person wrote: %s', (from, to) => expect(cleanText(from)).toBe(to))

  it('is one of DevFlow’s own warnings, except those the backup tells itself', () => {
    expect(problemText(['[DevFlow] calendar:', 'It didn’t answer'])).toBe('Calendar: It didn’t answer')
    expect(problemText(['DevFlow: a page broke', new Error('x is undefined'), 'at Component'])).toBe('A page broke: x is undefined')
    expect([problemText(['[DevFlow] backup:', 'no']), problemText(['Download the React DevTools']), problemText([{}])]).toEqual([null, null, null])
  })
  it('is in the log and still in the console', async () => {
    const seen = vi.spyOn(console, 'warn').mockImplementation(() => {}), listen = vi.fn()
    vi.stubGlobal('addEventListener', listen)
    watchProblems()
    console.warn('[DevFlow] notify:', 'No answer')
    await settled()
    expect(seen).toHaveBeenCalledWith('[DevFlow] notify:', 'No answer')
    expect(await texts()).toContain('Notify: No answer')
    listen.mock.calls.find(c => c[0] === 'unhandledrejection')![1]({ reason: new Error('Lost') })
    await settled()
    expect(await texts()).toContain('Lost')
    vi.unstubAllGlobals(); vi.restoreAllMocks()
  })
})
