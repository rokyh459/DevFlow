import { describe, expect, it } from 'vitest'
import { KINDS } from '@devflow/core/notify/catalog'
import { decide, inQuiet } from '@devflow/core/notify/gate'
import { notify } from '@devflow/core/notify/notify'
import { DEFAULT_PREFS, getPrefs, kindSound, prefsFile, readPrefs, takePrefs, type NotifyPrefs } from '@devflow/core/notify/prefs'
import { applyPatch } from '@devflow/core/notify/actions'
import { customSounds, importSounds, isSoundFile } from '@devflow/core/notify/sounds'
import { repoNotices } from '@devflow/core/notify/sources/repoDiff'
import { dueNotices } from '@devflow/core/notify/sources/due'
import { runNotices } from '@devflow/core/notify/sources/runs'
import { githubInboxSource } from '@devflow/core/notify/sources/github'
import type { RepoSnapshot, Pull } from '@devflow/core/github/repo'
import type { Run } from '@devflow/core/database/db'
import { setKV } from '@devflow/core/database/db'
import { shared } from '@devflow/core/database/shared'
import { client, ctx, db, execute, project } from '../../../tests/support/helpers'

const prefs = (over: Partial<NotifyPrefs> = {}): NotifyPrefs => ({ ...DEFAULT_PREFS, ...over })
const at = (s: string) => new Date(s)

describe('The gate', () => {
  const e = { kind: 'github.mention', source: 'github' as const, projectId: 'p1' }
  it('pops up what is on', () => expect(decide(e, prefs(), at('2026-03-04T12:00:00'))).toMatchObject({ store: true, popup: true }))
  it('sends nothing with the master switch off, the source off, the kind off or the project muted', () => {
    const now = at('2026-03-04T12:00:00')
    expect(decide(e, prefs({ enabled: false }), now).store).toBe(false)
    expect(decide(e, prefs({ sources: { app: true, github: false, google: true } }), now).store).toBe(false)
    expect(decide(e, prefs({ kinds: { 'github.mention': { on: false } } }), now).store).toBe(false)
    expect(decide(e, prefs({ mutedProjects: ['p1'] }), now).store).toBe(false)
  })
  it('only lists in quiet hours, with popups off, or a kind set to listed', () => {
    const quiet = prefs({ quiet: { on: true, from: '22:00', to: '08:00', days: [0, 1, 2, 3, 4, 5, 6] } })
    expect(decide(e, quiet, at('2026-03-04T23:30:00'))).toMatchObject({ store: true, popup: false })
    expect(decide(e, quiet, at('2026-03-04T07:59:00'))).toMatchObject({ store: true, popup: false })
    expect(decide(e, quiet, at('2026-03-04T08:00:00')).popup).toBe(true)
    expect(decide(e, prefs({ popups: false }), at('2026-03-04T12:00:00'))).toMatchObject({ store: true, popup: false })
    expect(decide({ ...e, kind: 'repo.pr_opened' }, prefs(), at('2026-03-04T12:00:00'))).toMatchObject({ store: true, popup: false })
  })
  it('keeps the night with the day it began on', () => {
    // Friday night only: Saturday 02:00 is quiet, Friday 02:00 isn't.
    const q = { on: true, from: '22:00', to: '08:00', days: [5] }
    expect(inQuiet(q, at('2026-03-07T02:00:00'))).toBe(true)
    expect(inQuiet(q, at('2026-03-06T02:00:00'))).toBe(false)
    expect(inQuiet(q, at('2026-03-06T22:30:00'))).toBe(true)
  })
  it('knows every kind it is asked about', () => expect(new Set(KINDS.map(k => k.kind)).size).toBe(KINDS.length))
})

describe('notify()', () => {
  it('never sends the same key twice', async () => {
    const one = { kind: 'app.task_due', title: 'Due today: Ship', dedupeKey: 'due:x' }
    expect(await notify(one)).not.toBeNull()
    expect(await notify(one)).toBeNull()
    expect(await shared.notifications.count()).toBe(1)
  })
  it('pops up once for the same thing from two sources', async () => {
    const a = await notify({ kind: 'github.review_requested', title: 'Fix it', dedupeKey: 'gh:1', ref: 'octo/app#4' })
    const b = await notify({ kind: 'repo.pr_opened', title: 'Fix it', dedupeKey: 'repo:octo/app#4:opened', ref: 'octo/app#4' })
    await setKV('notify:prefs', applyPatch(DEFAULT_PREFS, { kinds: { 'repo.pr_opened': { popup: true } } }))
    const c = await notify({ kind: 'repo.pr_opened', title: 'Fix it', dedupeKey: 'repo:octo/app#4:again', ref: 'octo/app#4' })
    expect([a?.popup, b?.popup, c?.popup]).toEqual([true, false, false])
  })
  it('keeps nothing for a kind that is off', async () => {
    expect(await notify({ kind: 'app.agent_change', title: 'x', dedupeKey: 'run:1' })).toBeNull()
  })
})

describe('Settings', () => {
  it('change through an action that can be undone', async () => {
    const r = await execute('notify.prefs.update', { sources: { github: false }, kinds: { 'google.gmail': { popup: false } } })
    expect(r.summary).toContain('GitHub off')
    expect((await getPrefs()).sources.github).toBe(false)
    const p = await project()
    await execute('notify.prefs.update', { muteProject: { id: p.id, muted: true } })
    expect((await getPrefs()).mutedProjects).toEqual([p.id])
    const { undoRun } = await import('@devflow/core/actions/registry')
    await undoRun(r.runId!)
    expect((await getPrefs()).sources.github).toBe(true)
  })
  it('merge one setting at a time with the backup', async () => {
    await setKV('notify:prefs', applyPatch(DEFAULT_PREFS, { sound: false }))
    const base = await prefsFile()
    // Here: popups off. There: GitHub off, and sound left as it was.
    await setKV('notify:prefs', applyPatch(DEFAULT_PREFS, { sound: false, popups: false }))
    const there = JSON.stringify({ ...JSON.parse(base!), sources: { app: true, github: false, google: true } })
    await takePrefs(there, base!)
    const p = await getPrefs()
    expect([p.sound, p.popups, p.sources.github]).toEqual([false, false, false])
  })
})

const pull = (over: Partial<Pull>): Pull => ({
  number: 1, title: 'Add login', body: '', url: 'https://github.com/octo/app/pull/1', state: 'open', draft: false, author: 'ana', head: 'login', headSha: 'a1', base: 'main',
  additions: 1, deletions: 0, files: 1, review: null, mergeable: true, checks: 'passing', reviewers: [], createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z', mergedAt: null, closedAt: null, ...over,
})
const snap = (at: string, pulls: Pull[], issues: any[] = []): RepoSnapshot => ({
  repo: 'octo/app', at, viewer: 'octo', canPush: true, description: null, url: '', private: true, archived: false, stars: 0, language: null, license: null,
  pushedAt: null, defaultBranch: 'main', readme: null, openIssues: 0, openPulls: 0, commits: [], branches: [], issues, pulls,
})

describe('A project repo', () => {
  it('says nothing on its first read', () => expect(repoNotices('p', null, snap('2026-03-02T00:00:00Z', [pull({})]))).toEqual([]))
  it('tells what changed since the last read', () => {
    const before = snap('2026-03-02T00:00:00Z', [pull({}), pull({ number: 2, checks: 'running' }), pull({ number: 3 })])
    const after = snap('2026-03-03T00:00:00Z', [
      pull({ state: 'merged', mergedAt: '2026-03-02T10:00:00Z' }), pull({ number: 2, checks: 'failing', review: 'changes' }), pull({ number: 3 }),
      pull({ number: 4, createdAt: '2026-03-02T12:00:00Z' }), pull({ number: 5, createdAt: '2026-03-02T12:00:00Z', author: 'octo' }),
      pull({ number: 6, createdAt: '2026-02-01T00:00:00Z' }),
    ], [{ number: 9, title: 'Crash', url: '', state: 'open', author: 'ana', createdAt: '2026-03-02T05:00:00Z' }])
    expect(repoNotices('p', before, after).map(n => `${n.kind}#${n.dedupeKey.split('#')[1]}`)).toEqual([
      'repo.pr_merged#1:merged', 'repo.changes_requested#2:changes:2026-03-01t00:00:00z', 'repo.checks_failing#2:failing:a1', 'repo.pr_opened#4:opened', 'repo.issue_opened#9:opened',
    ])
  })
})

describe('Due dates', () => {
  const t = (over: Record<string, unknown>) => ({ id: 't1', projectId: 'p', title: 'Ship', description: '', status: 'Todo', deletedAt: null, dueDate: '2026-03-04', dueTime: null, ...over }) as any
  const kinds = (tasks: any[], now: string) => dueNotices(tasks, [], DEFAULT_PREFS, at(now)).map(n => n.kind)
  it('tells about a day in its morning, and the next morning that it is overdue', () => {
    expect(kinds([t({})], '2026-03-04T08:59:00')).toEqual([])
    expect(kinds([t({})], '2026-03-04T09:01:00')).toEqual(['app.task_due'])
    expect(kinds([t({})], '2026-03-05T09:30:00')).toEqual(['app.task_overdue'])
  })
  it('tells about a time an hour before, and not about what is done or long past', () => {
    expect(kinds([t({ dueTime: '15:00' })], '2026-03-04T14:10:00')).toEqual(['app.task_due'])
    expect(kinds([t({ dueTime: '15:00' })], '2026-03-04T15:00:00')).toEqual(['app.task_overdue'])
    expect(kinds([t({ dueTime: '15:00', status: 'Done' })], '2026-03-04T14:10:00')).toEqual([])
    expect(kinds([t({})], '2026-03-09T09:30:00')).toEqual([])
  })
})

describe('Agents and GitHub in DevFlow', () => {
  const run = (over: Partial<Run>): Run => ({ id: 'r1', at: '', actor: 'Claude', via: 'agent', action: 'task.update', summary: 'Changed “Ship”', status: 'done', projectId: 'p', changes: [], ...over })
  it('tells a handoff and a move, and makes a busy agent one notification', () => {
    expect(runNotices([run({ action: 'task.handoff', summary: 'Handed off “Ship”' }), run({ id: 'r2', via: 'github', actor: 'GitHub', action: 'github.apply', summary: 'Moved “Ship” to Done: PR #4 was merged' })]).map(n => n.kind))
      .toEqual(['app.handoff', 'app.automation_moved'])
    const many = runNotices(Array.from({ length: 8 }, (_, i) => run({ id: `r${i}` })))
    expect(many).toHaveLength(1)
    expect(many[0].title).toBe('Claude made 8 changes')
  })
})

describe('The GitHub inbox', () => {
  const item = (id: string, updated: string, reason = 'review_requested') => ({ id, reason, unread: true, updated_at: updated, repository: { full_name: 'octo/app' }, subject: { title: `PR ${id}`, type: 'PullRequest', url: `https://api.github.com/repos/octo/app/pulls/${id}` } })
  it('only remembers where it stands on the first read, then tells what is new', async () => {
    const p = await project({ repo: 'octo/app' })
    ctx.gh.me.notifications = [item('1', '2026-03-01T00:00:00Z')]
    expect(await githubInboxSource(client(), Date.parse('2026-03-02T00:00:00Z'))).toEqual([])
    ctx.gh.me.notifications = [item('2', '2026-03-02T01:00:00Z', 'mention'), item('1', '2026-03-01T00:00:00Z')]
    const found = await githubInboxSource(client(), Date.parse('2026-03-02T02:00:00Z'))
    expect(found).toMatchObject([{ kind: 'github.mention', projectId: p.id, ref: 'octo/app#2', route: `projects/${p.id}?pr=2` }])
    // Not before GitHub's poll interval has passed.
    expect(await githubInboxSource(client(), Date.parse('2026-03-02T02:00:30Z'))).toEqual([])
  })
})

describe('The popup sound', () => {
  it('is the system’s until another is chosen, and a choice is kept', () => {
    expect(DEFAULT_PREFS.soundName).toBe('system')
    expect(applyPatch(DEFAULT_PREFS, { soundName: 'chime' }).soundName).toBe('chime')
    expect(applyPatch(DEFAULT_PREFS, { soundName: 'chime', sound: false })).toMatchObject({ soundName: 'chime', sound: false })
  })
  it('takes a sound of one’s own by its id', () => {
    expect(applyPatch(DEFAULT_PREFS, { soundName: 'custom:abc123' }).soundName).toBe('custom:abc123')
  })
  it('refuses a sound that doesn’t exist', async () => {
    await expect(execute('notify.prefs.update', { soundName: 'trumpet' })).rejects.toThrow()
  })
})

describe('Many sounds at once', () => {
  const file = (name: string, text: string, type = 'audio/mpeg') => new File([text], name, { type })
  const length = async (f: Blob) => { const t = await f.text(); if (t === 'broken') throw new Error('no'); return t.length }
  it('adds each under its file’s name, and goes on past one that can’t be played', async () => {
    const r = await importSounds([file('Kick.mp3', 'abc'), file('bad.mp3', 'broken'), file('Long.wav', 'a'.repeat(30), 'audio/wav')], { length })
    expect(r.added).toMatchObject([{ name: 'Kick', ext: 'mp3', start: 0, end: 3 }, { name: 'Long', ext: 'wav', end: 8, duration: 30 }])
    expect(r.failed).toEqual([{ name: 'bad.mp3', why: 'Can’t be played' }])
    expect((await customSounds()).map(s => s.name)).toEqual(['Kick', 'Long'])
  })
  it('skips the very same file, not another of the same name', async () => {
    await importSounds([file('Kick.mp3', 'abc')], { length })
    const r = await importSounds([file('Kick.mp3', 'abc'), file('Kick.mp3', 'xyz'), file('Kick.mp3', 'xyz')], { length })
    expect([r.added.length, r.same]).toEqual([1, 2])
  })
  it('keeps what was added when stopped', async () => {
    const stop = new AbortController()
    const r = await importSounds([file('a.mp3', 'a'), file('b.mp3', 'bb')], { length, signal: stop.signal, onStep: i => { if (i === 1) stop.abort() } })
    expect(r.added.map(s => s.name)).toEqual(['a'])
  })
  it('tells the sounds in a folder from the rest', () => {
    const is = (name: string, type = '') => isSoundFile({ name, type })
    expect([is('a.MP3'), is('a', 'audio/x-thing'), is('cover.jpg', 'image/jpeg'), is('._a.mp3', 'audio/mpeg'), is('notes')]).toEqual([true, true, false, false, false])
  })
})

describe('A sound per kind', () => {
  it('plays the main sound until a kind has its own, and none when it is silent', () => {
    let p = applyPatch({ ...DEFAULT_PREFS, soundName: 'chime' }, { kinds: { 'app.approval': { sound: 'bell' }, 'app.handoff': { sound: 'off' } } })
    expect(kindSound(p, 'app.approval')).toBe('bell')
    expect(kindSound(p, 'app.handoff')).toBeNull()
    expect(kindSound(p, 'app.backup_failed')).toBe('chime')
    // Its level changes, its sound stays.
    p = applyPatch(p, { kinds: { 'app.approval': { popup: false } } })
    expect(p.kinds['app.approval']).toEqual({ popup: false, sound: 'bell' })
    // "default" gives it the main sound again.
    p = applyPatch(p, { kinds: { 'app.approval': { sound: 'default' } } })
    expect(kindSound(p, 'app.approval')).toBe('chime')
    expect(p.kinds['app.approval']).toEqual({ popup: false })
  })

  it('are all quiet while Sound is off', () => {
    const p = applyPatch(DEFAULT_PREFS, { sound: false, kinds: { 'app.approval': { sound: 'bell' } } })
    expect(kindSound(p, 'app.approval')).toBeNull()
  })

  it('are kept in the backup, and a bad one read from it is dropped', async () => {
    const p = applyPatch(DEFAULT_PREFS, { kinds: { 'app.approval': { sound: 'custom:my-tone' } } })
    expect(readPrefs(JSON.parse(JSON.stringify(p))).kinds['app.approval'].sound).toBe('custom:my-tone')
    expect(readPrefs({ kinds: { 'app.approval': { sound: 'not a sound' } } })).toEqual(DEFAULT_PREFS)
  })
})

