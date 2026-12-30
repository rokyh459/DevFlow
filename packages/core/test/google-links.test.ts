import { beforeEach, describe, expect, it } from 'vitest'
import { planDeadlines, type DeadlineEvent, type DeadlineItem } from '@devflow/core/google/deadlines'
import { exportRows, labelName } from '@devflow/core/google/links'
import { listGoogleActions } from '@devflow/core/google/actions'
import { DEADLINE_SCOPE, SERVICES } from '@devflow/core/google/config'
import { needsMoreAccess, type GoogleAccount } from '@devflow/core/google/auth'
import { agentTools } from '../../../tests/support/agentTools'
import { db, execute, getTask, project, task } from '../../../tests/support/helpers'

const item = (over: Partial<DeadlineItem> = {}): DeadlineItem => ({ key: 'task:1', title: '✓ DF-1 Ship it', date: '2026-12-20', description: '', changedAt: '2026-12-10T10:00:00Z', ...over })
const event = (over: Partial<DeadlineEvent> = {}): DeadlineEvent => ({ id: 'e1', key: 'task:1', title: '✓ DF-1 Ship it', date: '2026-12-20', synced: '2026-12-20', updated: '2026-12-10T10:00:00Z', ...over })

describe('Due dates in the DevFlow calendar', () => {
  it('makes an event for a new date and leaves one that is in step alone', () => {
    expect(planDeadlines([item()], [])).toEqual({ create: [item()], update: [], remove: [], pull: [] })
    expect(planDeadlines([item()], [event()])).toEqual({ create: [], update: [], remove: [], pull: [] })
  })

  it('moves the event when the date changed in DevFlow, and renames it with the task', () => {
    const p = planDeadlines([item({ date: '2026-12-22' })], [event()])
    expect(p.update).toEqual([{ eventId: 'e1', item: item({ date: '2026-12-22' }) }])
    expect(p.pull).toEqual([])
    expect(planDeadlines([item({ title: '✓ DF-1 Ship it all' })], [event()]).update).toHaveLength(1)
  })

  it('takes a date moved in Google back into DevFlow, and remembers it as agreed', () => {
    const p = planDeadlines([item()], [event({ date: '2026-12-24' })])
    expect(p.pull).toEqual([{ key: 'task:1', date: '2026-12-24' }])
    expect(p.update).toEqual([{ eventId: 'e1', item: item({ date: '2026-12-24' }) }])
  })

  it('when both moved, the newer change wins', () => {
    const googleNewer = planDeadlines([item({ date: '2026-12-22', changedAt: '2026-12-11T00:00:00Z' })], [event({ date: '2026-12-24', updated: '2026-12-12T00:00:00Z' })])
    expect(googleNewer.pull).toEqual([{ key: 'task:1', date: '2026-12-24' }])
    const devflowNewer = planDeadlines([item({ date: '2026-12-22', changedAt: '2026-12-13T00:00:00Z' })], [event({ date: '2026-12-24', updated: '2026-12-12T00:00:00Z' })])
    expect(devflowNewer.pull).toEqual([])
    expect(devflowNewer.update[0].item.date).toBe('2026-12-22')
  })

  it('puts a milestone with a start in as a stretch of days, and follows a stretch moved whole in Google', () => {
    const stretch = item({ key: 'milestone:m', title: '◆ Beta', date: '2026-12-20', from: '2026-12-10' })
    expect(planDeadlines([stretch], [event({ key: 'milestone:m', title: '◆ Beta' })]).update).toEqual([{ eventId: 'e1', item: stretch }])
    const moved = planDeadlines([stretch], [event({ key: 'milestone:m', title: '◆ Beta', date: '2026-12-27', from: '2026-12-17', synced: '2026-12-20', updated: '2026-12-12T00:00:00Z' })])
    expect(moved.pull).toEqual([{ key: 'milestone:m', date: '2026-12-27', from: '2026-12-17' }])
    expect(planDeadlines([stretch], [event({ key: 'milestone:m', title: '◆ Beta', from: '2026-12-10' })]).update).toEqual([])
  })

  it('removes events for dates that are gone, and the second of two made at once', () => {
    expect(planDeadlines([], [event()]).remove).toEqual(['e1'])
    const twice = planDeadlines([item()], [event(), event({ id: 'e2' })])
    expect(twice.remove).toEqual(['e2'])
    expect(twice.create).toEqual([])
  })

  it('treats an event it never marked with a date as DevFlow’s word', () => {
    const p = planDeadlines([item()], [event({ synced: null, date: '2026-12-21' })])
    expect(p.pull).toEqual([])
    expect(p.update[0].item.date).toBe('2026-12-20')
  })

  it('asks for its own calendar only when the person turns it on, so Calendar keeps working for everyone else', () => {
    expect(SERVICES.calendar.scopes).not.toContain(DEADLINE_SCOPE)
    const a: GoogleAccount = { email: 'a', name: null, picture: null, services: ['calendar'], agents: {}, scopes: [...SERVICES.calendar.scopes] } as GoogleAccount
    expect(needsMoreAccess(a, 'calendar')).toBe(false)
  })
})

describe('Tasks linked to Google', () => {
  beforeEach(async () => { await db.tasks.clear(); await db.projects.clear() })

  it('links a conversation, an event and a file by id and title, once each, and unlinks them', async () => {
    const p = await project()
    const t = await task(p.id, 'Answer Bo')
    await execute('task.google.link', { id: t.id, ref: { kind: 'mail', id: 'th1', title: 'Contract' } })
    await execute('task.google.link', { id: t.id, ref: { kind: 'event', id: 'ev1', calendarId: 'primary', title: 'Kick-off' } })
    expect((await execute('task.google.link', { id: t.id, ref: { kind: 'mail', id: 'th1', title: 'Contract' } })).summary).toBe('Already linked')
    expect((await getTask(t.id)).google.map(r => r.id)).toEqual(['th1', 'ev1'])
    await execute('task.google.unlink', { id: t.id, ref: { kind: 'mail', id: 'th1' } })
    expect((await getTask(t.id)).google.map(r => r.id)).toEqual(['ev1'])
  })

  it('needs the calendar of an event', async () => {
    const t = await task(null, 'Prepare')
    await expect(execute('task.google.link', { id: t.id, ref: { kind: 'event', id: 'ev1', title: 'Call' } })).rejects.toThrow()
  })

  it('makes a task from an email with the link already on it', async () => {
    const t = (await execute('task.create', { projectId: null, title: 'Send the quote', google: [{ kind: 'mail', id: 'th9', title: 'Quote?' }] })).result
    expect((await getTask(t.id)).google).toEqual([{ kind: 'mail', id: 'th9', title: 'Quote?' }])
  })
})

describe('Events and mail in projects', () => {
  it('puts one event in several projects, also from a calendar nobody can change, and takes it out of one', async () => {
    const a = await project({ name: 'Alpha' }), b = await project({ name: 'Beta' })
    const ref = { kind: 'event' as const, id: 'holiday1', calendarId: 'en.bd#holiday@group.v.calendar.google.com', title: 'Victory Day' }
    await execute('project.google.link', { id: a.id, ref })
    await execute('project.google.link', { id: b.id, ref })
    expect((await execute('project.google.link', { id: a.id, ref })).summary).toBe('Already linked')
    expect((await db.projects.get(a.id))!.google).toEqual([ref])
    await execute('project.google.unlink', { id: a.id, ref: { kind: 'event', id: 'holiday1' } })
    expect((await db.projects.get(a.id))!.google).toEqual([])
    expect((await db.projects.get(b.id))!.google).toEqual([ref])
  })

  it('keeps notes taken on a conversation linked to it', async () => {
    const n = (await execute('note.create', { projectId: null, title: 'Call with Bo', body: '', google: [{ kind: 'mail', id: 'th3', title: 'Contract' }] })).result
    expect((await db.notes.get(n.id))!.google).toEqual([{ kind: 'mail', id: 'th3', title: 'Contract' }])
  })
})

describe('Drive files among a project’s docs', () => {
  it('keeps only the name and the id, once per project, and never moves it into the backup', async () => {
    const p = await project({ name: 'Linked' })
    const d = (await execute('doc.link', { projectId: p.id, fileId: 'f1', name: 'Budget', mime: 'application/vnd.google-apps.spreadsheet' })).result
    expect(d.format).toBe('file')
    expect(d.file).toMatchObject({ store: 'drive', driveId: 'f1', linked: true, size: 0 })
    expect(await db.files.get(d.id)).toBeUndefined()
    expect((await execute('doc.link', { projectId: p.id, fileId: 'f1', name: 'Budget', mime: 'x' })).result.id).toBe(d.id)
    await expect(execute('doc.store', { id: d.id, store: 'github' })).rejects.toThrow()
  })

  it('moves a doc written here to Drive as a file, and back with the text it has there', async () => {
    const p = await project({ name: 'Moved' })
    const d = (await execute('doc.create', { projectId: p.id, title: 'Why', template: 'blank', body: 'One.' })).result
    await expect(execute('doc.store', { id: d.id, store: 'drive', driveId: 'f2', body: 'Older text' })).rejects.toThrow(/changed/)
    await execute('doc.store', { id: d.id, store: 'drive', driveId: 'f2', body: 'One.' })
    expect(await db.docs.get(d.id)).toMatchObject({ format: 'file', body: '', file: { name: 'Why.md', store: 'drive', driveId: 'f2', written: 'md' } })
    await expect(execute('doc.update', { id: d.id, body: 'Two.' })).rejects.toThrow(/Google Drive/)
    await execute('doc.store', { id: d.id, store: 'github', body: 'Two.' })
    expect(await db.docs.get(d.id)).toMatchObject({ format: 'md', body: 'Two.', file: null })
    expect(await db.files.get(d.id)).toBeUndefined()
  })
})

describe('Photos kept in Google Photos', () => {
  it('moves a photo out of the backup, keeping only which one it is, and back', async () => {
    const d = (await execute('doc.attach', { projectId: null, name: 'a.png', mime: 'image/png', data: 'AAAA' })).result
    await expect(execute('doc.store', { id: d.id, store: 'photos' })).rejects.toThrow(/photosId/)
    await execute('doc.store', { id: d.id, store: 'photos', photosId: 'ph1' })
    expect(await db.docs.get(d.id)).toMatchObject({ from: 'photos', file: { store: 'photos', photosId: 'ph1' } })
    await execute('doc.store', { id: d.id, store: 'github' })
    expect((await db.docs.get(d.id))!.file).toEqual({ name: 'a.png', mime: 'image/png', size: 3 })
  })
})

describe('Exports and labels', () => {
  it('names a project’s Gmail label so a slash in the name doesn’t make a level of its own', () => {
    expect(labelName('Web / App')).toBe('DevFlow/Web ∕ App')
  })

  it('writes the plan in roadmap order with a header row, and counts each milestone’s tasks', () => {
    const now = '2026-12-01T00:00:00Z'
    const base = { createdAt: now, updatedAt: now, deletedAt: null }
    const phases = [{ ...base, id: 'ph', projectId: 'p', title: 'Build', order: 0 }] as any
    const milestones = [{ ...base, id: 'm', projectId: 'p', phaseId: 'ph', title: 'Beta', order: 0, finishLine: 'People use it', startDate: null, targetDate: '2026-12-31', completedAt: null }] as any
    const tasks = [
      { ...base, id: 't2', projectId: 'p', number: 2, title: 'Second', status: 'Done', priority: 'None', size: 'S', milestoneId: 'm', startDate: null, dueDate: null, completedAt: '2026-12-02T09:00:00Z' },
      { ...base, id: 't1', projectId: 'p', number: 1, title: 'First', status: 'Todo', priority: 'High', size: null, milestoneId: 'm', startDate: null, dueDate: '2026-12-20', completedAt: null },
      { ...base, id: 't3', projectId: 'p', number: 3, title: 'Gone', status: 'Todo', priority: 'None', size: null, milestoneId: null, startDate: null, dueDate: null, completedAt: null, deletedAt: now },
    ] as any
    const rows = exportRows({ key: 'DF' } as any, tasks, milestones, phases, [])
    expect(rows.tasks[0]).toEqual(['Key', 'Title', 'Status', 'Priority', 'Size', 'Milestone', 'Phase', 'Start', 'Due', 'Done'])
    expect(rows.tasks.slice(1).map(r => r[0])).toEqual(['DF-1', 'DF-2'])
    expect(rows.tasks[1]).toEqual(['DF-1', 'First', 'Todo', 'High', '', 'Beta', 'Build', '', '2026-12-20', ''])
    expect(rows.tasks[2][9]).toBe('2026-12-02')
    expect(rows.milestones[1]).toEqual(['Beta', 'Build', 'People use it', '', '2026-12-31', '', 2, 1])
  })
})

describe('What agents can do with it', () => {
  it('has a Google action for each new tie, and asks every time only for time with guests', () => {
    const defs = Object.fromEntries(listGoogleActions().map(d => [d.name, d]))
    for (const name of ['calendar.block', 'gmail.project', 'docs.fromDevflow', 'sheets.export']) expect(defs[name]).toBeTruthy()
    expect(defs['calendar.event.link']).toBeUndefined()
    expect(defs['calendar.block'].always?.({ taskId: 't', start: 'x' }) ?? false).toBe(false)
    expect(defs['gmail.project'].always?.({ threadIds: ['a'], projectId: 'p' }) ?? false).toBe(false)
  })

  it('offers tools for linking and for a project’s side of Google', () => {
    const names = agentTools({ openPage: () => {} }).map(t => t.name)
    for (const name of ['doc_link', 'task_google_link', 'task_google_unlink', 'note_google_link', 'project_google_link', 'project_google_unlink', 'project_google']) expect(names).toContain(name)
  })
})
