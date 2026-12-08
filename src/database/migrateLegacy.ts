import Dexie from 'dexie'
import { db, getKV, setKV } from './db'
import { keyFromName, newId } from '../core/model/ids'
import { ENTITY_SCHEMAS, PRIORITY, PROJECT_CATEGORY, PROJECT_STATUS, TASK_STATUS, type EntityType } from '../core/model/schemas'

const LEGACY_NAME = 'DevFlow'
const DONE_KEY = 'migratedFromLegacy'

type Row = Record<string, any>

const pick = <T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] =>
  allowed.includes(value as string) ? (value as T[number]) : fallback

const timeOf = (row: Row) => {
  const t = Date.parse(row.createdAt || row.startAt || '')
  return Number.isFinite(t) ? t : Date.now()
}

/**
 * Copy data from the v0.1 database ("DevFlow", auto-increment ids) into the v2 database (ULIDs).
 * Runs once; the legacy database is left in place untouched as a safety net.
 */
export async function migrateLegacy(legacyName = LEGACY_NAME): Promise<{ migrated: boolean; counts: Record<string, number> }> {
  const counts: Record<string, number> = {}
  if (await getKV(DONE_KEY, false)) return { migrated: false, counts }
  if (!(await Dexie.exists(legacyName))) {
    await setKV(DONE_KEY, true)
    return { migrated: false, counts }
  }

  const legacy = new Dexie(legacyName)
  await legacy.open() // dynamic mode: opens whatever version exists
  const read = async (name: string): Promise<Row[]> =>
    legacy.tables.some(t => t.name === name) ? legacy.table(name).toArray() : []

  const tables: Record<string, Row[]> = {}
  for (const name of LEGACY_TABLES) tables[name] = await read(name)
  legacy.close()
  const { wsRows, records: out } = convertLegacy(tables)


  await db.transaction('rw', db.tables, async () => {
    await db.workspaces.bulkPut(wsRows)
    for (const [type, rows] of Object.entries(out) as [EntityType, Row[]][]) {
      const parsed = rows.flatMap(r => {
        const result = ENTITY_SCHEMAS[type].safeParse(r)
        return result.success ? [result.data] : []
      })
      counts[type] = parsed.length
      await db.entityTable(type).bulkPut(parsed as any)
    }
    await setKV(DONE_KEY, true)
  })
  return { migrated: true, counts }
}

const LEGACY_TABLES = ['workspaces', 'projects', 'tasks', 'subtasks', 'milestones', 'bugs', 'notes', 'repositories', 'timeEntries'] as const

/** True for a v0.1 backup file (or database dump): tables of rows with numeric ids. */
export const isLegacyDump = (data: unknown): data is Record<string, Row[]> =>
  !!data && typeof data === 'object' && LEGACY_TABLES.some(t => Array.isArray((data as Row)[t]) && (data as Row)[t].some((r: Row) => typeof r?.id === 'number'))

/** Convert v0.1 rows (auto-increment ids) to v2 records with ULIDs, remapping every reference. */
export function convertLegacy(tables: Record<string, Row[]>) {
  const [workspaces, projects, tasks, subtasks, milestones, bugs, notes, repositories, timeEntries] =
    LEGACY_TABLES.map(t => (Array.isArray(tables[t]) ? [...tables[t]] : []))
  const maps: Record<string, Map<number, string>> = {}
  const idFor = (table: string, row: Row) => {
    maps[table] ??= new Map()
    const id = newId(timeOf(row))
    maps[table].set(row.id, id)
    return id
  }
  const lookup = (table: string, old: unknown) =>
    old == null || old === '' ? null : maps[table]?.get(Number(old)) ?? null

  const now = new Date().toISOString()
  if (!workspaces.length) workspaces.push({ id: -1, name: 'Personal', createdAt: now })
  const wsRows = workspaces.map(w => ({
    id: idFor('workspaces', w),
    name: w.name || 'Personal',
    key: keyFromName(w.name || 'Personal'),
    description: w.description || '',
    createdAt: w.createdAt || now,
    updatedAt: w.updatedAt || now,
  }))
  const fallbackWs = wsRows[0].id
  const ws = (row: Row) => lookup('workspaces', row.workspaceId) ?? fallbackWs

  // Assign ids first so cross-references resolve regardless of order.
  for (const [table, rows] of Object.entries({ projects, tasks, subtasks, milestones, bugs, notes, repositories, timeEntries })) {
    rows.forEach(r => idFor(table, r))
  }
  const base = (table: string, row: Row) => ({
    id: maps[table].get(row.id)!,
    workspaceId: ws(row),
    createdAt: row.createdAt || row.startAt || now,
    updatedAt: row.updatedAt || row.createdAt || now,
    createdBy: null,
    updatedBy: null,
    via: 'system' as const,
    deletedAt: null,
  })

  const records: Partial<Record<EntityType, Row[]>> = {
    project: projects.map(p => ({
      ...base('projects', p),
      name: p.name || 'Untitled project',
      description: p.description || '',
      status: pick(p.status, PROJECT_STATUS, 'Active'),
      category: pick(p.category, PROJECT_CATEGORY, 'Personal'),
      priority: pick(p.priority, PRIORITY, 'Medium'),
    })),
    task: [
      ...tasks.map(t => ({
        ...base('tasks', t),
        title: t.title || 'Untitled task',
        description: t.description || '',
        status: pick(t.status, TASK_STATUS, 'Todo'),
        priority: pick(t.priority, PRIORITY, 'Medium'),
        projectId: lookup('projects', t.projectId),
        parentId: lookup('tasks', t.parentId),
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate || '') ? t.dueDate : null,
      })),
      ...subtasks.map(s => ({
        ...base('subtasks', s),
        workspaceId: (() => {
          const parent = tasks.find(t => t.id === s.parentId)
          return parent ? ws(parent) : fallbackWs
        })(),
        title: s.title || 'Untitled subtask',
        status: pick(s.status, TASK_STATUS, 'Todo'),
        parentId: lookup('tasks', s.parentId),
      })),
    ],
    milestone: milestones.map(m => ({ ...base('milestones', m), title: m.title || 'Milestone', projectId: lookup('projects', m.projectId), dueDate: m.dueDate || null })),
    bug: bugs.map(b => ({ ...base('bugs', b), title: b.title || 'Bug', description: b.description || '', projectId: lookup('projects', b.projectId) })),
    note: notes.map(n => ({ ...base('notes', n), title: n.title || 'Untitled note', content: n.content || '', projectId: lookup('projects', n.projectId) })),
    repository: repositories
      .filter(r => /[\w.-]+\/[\w.-]+/.test(r.url || r.name || ''))
      .map(r => ({
        ...base('repositories', r),
        fullName: (r.url || r.name).replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').split('/').slice(0, 2).join('/'),
        projectId: lookup('projects', r.projectId),
      })),
    timeEntry: timeEntries.map(e => ({
      ...base('timeEntries', e),
      taskId: lookup('tasks', e.taskId),
      projectId: lookup('projects', e.projectId),
      startAt: e.startAt || now,
      endAt: e.endAt || null,
      kind: 'manual',
    })),
  }

  return { wsRows, records }
}

