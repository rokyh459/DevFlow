import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionError, setJournal } from '@devflow/core/actions/registry'
import { bytesToBase64 } from '@devflow/core/b64'
import type { DevFlowDB } from '@devflow/core/database/db'
import { ENTITY_TYPES } from '@devflow/core/model/schemas'
import { getShortcuts, SHORTCUTS_KEY } from '@devflow/core/shortcuts/prefs'
import { resolveConflict } from '@devflow/backend/shared/conflicts'
import { db, execute } from '../../../tests/support/helpers'
import { everything, lost, on, viaGitHub, viaServer } from '../../../tests/support/devices'

/*
 * Three devices do whatever comes, sync whenever, and have to end the same with nothing lost. Each seed is one run that
 * is always the same: SEEDS=17 runs only that one, SEEDS=1-200 more of them. What was done is in the failure.
 */
vi.setConfig({ testTimeout: 60_000 })
const [from, to = from] = (process.env.SEEDS ?? '1-8').split('-').map(Number)
const SEEDS = Array.from({ length: to - from + 1 }, (_, i) => from + i)
const STEPS = 60
const data = (text: string) => bytesToBase64(new TextEncoder().encode(text))

/** mulberry32 */
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

type Row = { id: string; projectId: string | null; parentId: string | null; deletedAt: string | null; file?: unknown }
const rowsOf = async (table: string, keep: (r: Row) => boolean) =>
  (await db.table<Row>(table).toArray()).filter(keep).sort((a, b) => (a.id < b.id ? -1 : 1))
const TRASHED = {
  project: 'projects', task: 'tasks', note: 'notes', doc: 'docs', folder: 'folders', milestone: 'milestones', phase: 'phases', routine: 'routines', status: 'statuses',
}

/** All that can happen on a device. */
function stepsWith(roll: () => number, sync: () => Promise<unknown>): Record<string, () => Promise<unknown>> {
  let n = 0
  const word = () => `w${++n}`
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(roll() * list.length)]
  const any = async (table: string) => pick(await rowsOf(table, r => !r.deletedAt))
  const some = async () => (await any('projects'))?.id ?? null
  const inside = async (table: string, projectId: string | null) => pick(await rowsOf(table, r => !r.deletedAt && r.projectId === projectId))?.id ?? null
  const change = async (type: string, table: string, patch: () => object) => {
    const r = await any(table)
    if (r) await execute(`${type}.update`, { id: r.id, ...patch() })
  }
  const within = async (make: (projectId: string) => Promise<unknown>) => { const id = await some(); if (id) await make(id) }
  const kinds = Object.entries(TRASHED)
  return {
    project: () => execute('project.create', { name: `Dev ${word()}` }),
    renameProject: () => change('project', 'projects', () => ({ name: word(), pinned: roll() < 0.5 })),
    phase: () => within(projectId => execute('phase.create', { projectId, title: word() })),
    milestone: () => within(async projectId => execute('milestone.create', { projectId, title: word(), phaseId: await inside('phases', projectId) })),
    task: async () => {
      const projectId = await some()
      await execute('task.create', { projectId, title: word(), ...(projectId ? { milestoneId: await inside('milestones', projectId) } : {}) })
    },
    subtask: async () => { const t = await any('tasks'); if (t) await execute('task.create', { projectId: t.projectId, parentId: t.id, title: word() }) },
    editTask: () => change('task', 'tasks', () => pick([
      { title: word() }, { labels: [word()] }, { description: `a\n${word()}\nb` }, { priority: 'High' }, { dueDate: '2099-02-03', repeat: { every: 1, unit: 'day' } },
    ])!),
    finish: () => change('task', 'tasks', () => ({ status: pick(['Done', 'Todo', 'In Progress']) })),
    moveTask: async () => {
      const t = await any('tasks')
      if (t && !t.parentId) await execute('task.update', { id: t.id, projectId: await some(), milestoneId: null })
    },
    folder: () => within(async projectId => execute('folder.create', { projectId, name: word(), parentId: await inside('folders', projectId) })),
    note: async () => {
      const projectId = await some(), folder = projectId ? { folderId: await inside('folders', projectId) } : {}
      await execute('note.create', { projectId, title: word(), body: `one\n${word()}\nthree`, ...folder })
    },
    editNote: () => change('note', 'notes', () => ({ body: pick([`one\n${word()}\nthree`, `${word()}\nsame\nthree`, '']) })),
    attach: async () => execute('doc.attach', { projectId: await some(), name: `${word()}.txt`, mime: 'text/plain', data: data(word()) }),
    replace: async () => { const d = pick(await rowsOf('docs', r => !r.deletedAt && !!r.file)); if (d) await execute('doc.replaceFile', { id: d.id, data: data(word()) }) },
    keys: async () => {
      const prefs = await getShortcuts(), id = pick(['nav.home', 'nav.tasks'])!, keys = { ...prefs.keys }
      if (keys[id]) delete keys[id]; else keys[id] = [`G ${n++ % 10}`]
      await db.kv.put({ key: SHORTCUTS_KEY, value: { ...prefs, keys } })
    },
    journal: () => execute('journal.write', { date: `2026-01-0${1 + Math.floor(roll() * 3)}`, body: word(), mood: 1 + Math.floor(roll() * 5) }),
    routine: () => execute('routine.create', { title: word() }),
    habit: async () => execute('habit.create', { title: word(), routineId: (await any('routines'))?.id ?? null }),
    status: () => execute('status.create', { title: word(), base: 'In Progress' }),
    useStatus: async () => { const s = await any('statuses'); if (s) await change('task', 'tasks', () => ({ customStatus: s.id })) },
    answer: async () => {
      const c = pick((await db.conflicts.toArray()).sort((a, b) => (a.id < b.id ? -1 : 1)))
      if (c) await resolveConflict(c.id, pick(['local', 'remote'] as const)!)
    },
    trash: async () => { const [type, table] = pick(kinds)!, r = await any(table); if (r) await execute(`${type}.delete`, { id: r.id }) },
    restore: async () => { const [type, table] = pick(kinds)!, r = pick(await rowsOf(table, x => !!x.deletedAt)); if (r) await execute(`${type}.restore`, { id: r.id }) },
    empty: () => execute('trash.empty', {}),
    sync, syncAgain: sync, syncOften: sync,
  }
}

/** What points to something that isn't there. */
async function dangling() {
  const ids = new Set<string>(), out: string[] = []
  for (const t of ENTITY_TYPES) for (const id of await db.entityTable(t).filter(r => !r.deletedAt).primaryKeys()) ids.add(id)
  for (const t of ENTITY_TYPES) for (const r of await db.entityTable(t).toArray() as unknown as Record<string, string | null>[]) {
    if (r.deletedAt) continue
    for (const f of ['projectId', 'parentId', 'folderId', 'milestoneId', 'phaseId', 'routineId', 'customStatus']) if (r[f] && !ids.has(r[f])) out.push(`${t}/${r.id}.${f}`)
  }
  return out
}

beforeEach(() => () => setJournal(null))
describe.each([['the GitHub backup', viaGitHub], ['a server', viaServer]] as const)('kept in %s', (_, open) => {
  it.each(SEEDS)('three devices, seed %i', async seed => {
    const kept = open(), roll = dice(seed), steps = stepsWith(roll, kept.sync), names = Object.keys(steps), said: string[] = []
    const devices: DevFlowDB[] = [await kept.device(), await kept.device(), await kept.device()]
    const meet = async (...all: DevFlowDB[]) => { for (const d of all) await on(d, kept.sync) }
    for (let i = 0; i < STEPS; i++) {
      const who = Math.floor(roll() * 3), what = names[Math.floor(roll() * names.length)]
      said.push(`${'ABC'[who]} ${what}`)
      // What can't be done just now, isn't. What this test asks for wrongly is a mistake in it.
      await on(devices[who], steps[what]).catch(e => {
        if (!(e instanceof ActionError) || /Invalid|Unrecognized/.test(e.message)) throw e
        said.push(`  no: ${e.message}`)
      })
    }
    await meet(...devices, ...devices, ...devices)
    const story = said.join('\n'), a = await everything(devices[0])
    for (const d of devices.slice(1)) expect(await everything(d), story).toEqual(a)
    for (const d of devices) {
      expect(await lost(d), story).toEqual([])
      expect(await on(d, () => db.rejected.toArray()), story).toEqual([])
      expect(await on(d, dangling), story).toEqual([])
    }
    const before = kept.stored()
    await meet(...devices)
    expect(kept.stored(), 'they go on syncing for ever').toBe(before)
  })
})
