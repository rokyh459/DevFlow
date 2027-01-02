import { z } from 'zod'
import { db, type Change, type Run } from '../database/db'
import { newId, nowIso } from '../model/ids'
import { BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, KEYED, type Activity, type AnyRecord, type EntityRecord, type EntityType, type Task, type TypeMap, type Via } from '../model/schemas'
import { currentLogin } from '../session'
import { emitChange } from '../events'
import { changedIn } from '../log/changed'
import { logEvent } from '../log/log'
import { forUndo } from '../secrets/store'
import type { ResultOf } from './results'

/**
 * Every change to DevFlow's own data goes through execute(): the UI, the popup, agents and GitHub automation.
 * It validates the input, runs in one database transaction, logs the change and makes it undoable.
 * Changes to a project's real repo are different: see repoActions.ts.
 */

export class ActionError extends Error {
  constructor(message: string, readonly code: 'invalid' | 'not_found' | 'unknown_action' | 'conflict' = 'invalid') {
    super(message)
  }
}

export interface ActionContext {
  actor: string | null
  via: Via
  session: string | null
  now: string
  /** A record that isn't in Trash; throws when there is none. */
  need<T extends EntityType>(type: T, id: string): Promise<TypeMap[T]>
  get<T extends EntityType>(type: T, id: string): Promise<TypeMap[T] | undefined>
  /** `id` only for a record whose id says what it is of (a day). */
  create<T extends EntityType>(type: T, data: Record<string, unknown>, id?: string): Promise<TypeMap[T]>
  update<T extends EntityType>(type: T, id: string, patch: Record<string, unknown>): Promise<TypeMap[T]>
  trash(type: EntityType, id: string, at: string | null): Promise<void>
  /** Write or remove a row of a table that isn't a record type (doc files). */
  put(table: string, id: string, row: unknown): Promise<void>
  remove(table: string, id: string): Promise<void>
}

export interface ActionDef<I = unknown> {
  name: string
  title: string
  description: string
  input: z.ZodType<I>
  destructive?: boolean
  /** Only for DevFlow itself and the person using it; agents don't get a tool for it. */
  internal?: boolean
  /** Done many times a day (a habit checked off): can be undone, but isn't in Activity and doesn't push out other changes. */
  quiet?: boolean
  run(ctx: ActionContext, input: I): Promise<{ result?: unknown; summary: string }>
}

const BEGUN: ReadonlySet<string> = new Set(['In Progress', 'In Review'])

export interface ExecuteOptions {
  via?: Via
  actor?: string | null
  /** The agent session making the change. */
  session?: string | null
}

export interface ExecuteResult<R = unknown> {
  result: R
  summary: string
  changes: Change[]
  /** For undo; null when nothing changed. */
  runId: string | null
}

/**
 * Told of every write inside its transaction, so what is kept of it is there exactly when the write is. For a backend
 * that sends changes one by one (backend/api); bootstrap sets it, and without one nothing is done.
 */
export type Journal = (written: { table: string; id: string }[]) => Promise<void>
let journal: Journal | null = null
export const setJournal = (to: Journal | null) => { journal = to }

/** Say in Activity what was done outside DevFlow's own data (on GitHub, in Google). */
export const logActivity = (entry: Activity) => db.transaction('rw', db.activity, db.outbox, async () => {
  await db.activity.put(entry)
  await journal?.([{ table: 'activity', id: entry.id }])
})

/** What follows from a change to a record, whoever made it and through whichever action. Returns the record when it changed again. */
type Follow = (ctx: ActionContext, type: EntityType, before: EntityRecord, after: EntityRecord) => Promise<EntityRecord | void>
const follows: Follow[] = []
export const onUpdate = (fn: Follow) => { follows.push(fn) }

const actions = new Map<string, ActionDef>()
export const defineAction = <I>(def: ActionDef<I>) => { actions.set(def.name, def as ActionDef); return def }
export const listActions = () => [...actions.values()]
export const getAction = (name: string) => actions.get(name)

/** Where the actions are when they aren't loaded with the page. All at once: what follows from a change is among them. */
let load: (() => Promise<unknown>) | null = null
let loaded: Promise<unknown> | null = null
export const loadActionsWith = (from: () => Promise<unknown>) => { load = from }
/** A failed load (the app was updated under an open page) is tried again the next time. */
export const loadActions = () => (loaded ??= load?.().catch(e => { loaded = null; throw e }) ?? null)

export const formatIssues = (error: z.ZodError) =>
  error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')

/** What only this device keeps for itself, which no action touches: a save doesn't wait for the backup or GitHub to write there. */
const APART = new Set(['repoCache', 'syncBase', 'backup', 'linkBase', 'approvals', 'notifications', 'conflicts', 'rejected'])
const written = () => db.tables.filter(t => !APART.has(t.name))

const KEEP_RUNS = 500, KEEP_QUIET = 100
const tableType = Object.fromEntries(Object.entries(ENTITY_META).map(([type, m]) => [m.table, type as EntityType]))

/** The project a set of changes belongs to, when it is one project. */
function projectOf(changes: Change[]): string | null {
  const ids = new Set<string>()
  for (const c of changes) {
    const row = (c.after ?? c.before) as { projectId?: string | null } | null
    const id = c.table === 'projects' ? c.id : row?.projectId
    if (id) ids.add(id)
  }
  return ids.size === 1 ? [...ids][0] : null
}

export async function execute<N extends string>(name: N, rawInput: unknown, opts: ExecuteOptions = {}): Promise<ExecuteResult<ResultOf<N>>> {
  if (load) await loadActions()
  const def = actions.get(name)
  if (!def) throw new ActionError(`There is no action called "${name}".`, 'unknown_action')
  const parsed = def.input.safeParse(rawInput ?? {})
  if (!parsed.success) throw new ActionError(formatIssues(parsed.error))

  const via = opts.via ?? 'ui'
  const actor = opts.actor !== undefined ? opts.actor : await currentLogin()
  const now = nowIso()
  const changes: Change[] = []
  const track = (table: string, id: string, before: unknown, after: unknown) => {
    const existing = changes.find(c => c.table === table && c.id === id)
    if (existing) existing.after = after
    else changes.push({ table, id, before: before ?? null, after })
  }
  const stamp = { updatedAt: now, updatedBy: actor, via }
  const label = (type: EntityType) => ENTITY_META[type].label

  const save = async <T extends EntityType>(type: T, before: unknown, data: Record<string, unknown>): Promise<TypeMap[T]> => {
    const result = ENTITY_SCHEMAS[type].safeParse(data)
    if (!result.success) throw new ActionError(`${label(type)}: ${formatIssues(result.error)}`)
    await db.entityTable(type).put(result.data as EntityRecord)
    track(ENTITY_META[type].table, result.data.id, before, result.data)
    return result.data as TypeMap[T]
  }

  const ctx: ActionContext = {
    actor, via, now, session: opts.session ?? null,
    get: async <T extends EntityType>(type: T, id: string) => (await db.entityTable(type).get(id)) as TypeMap[T] | undefined,
    async need(type, id) {
      const row = await ctx.get(type, id)
      if (!row) throw new ActionError(`There is no ${label(type).toLowerCase()} with id ${id}.`, 'not_found')
      if (row.deletedAt) throw new ActionError(`That ${label(type).toLowerCase()} is in Trash. Restore it first.`, 'conflict')
      return row
    },
    create: (type, data, id) => save(type, null, { ...data, ...(type === 'task' && BEGUN.has(data.status as string) ? { startedAt: now } : {}), id: id ?? newId(), createdAt: now, createdBy: actor, deletedAt: null, ...stamp }),
    async update(type, id, patch) {
      const before = await ctx.need(type, id)
      const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && !(BASE_KEYS as string[]).includes(k)))
      // Moved on to another status, by anyone or anything: the person's own one no longer describes it.
      if ((type === 'task' || type === 'project') && clean.status !== undefined && clean.status !== (before as AnyRecord).status && clean.customStatus === undefined) clean.customStatus = null
      // What it was before it was finished, so that reopening it brings that back.
      if (type === 'task' && clean.status !== undefined && clean.status !== (before as AnyRecord).status) {
        const was = before as Task
        if (clean.status === 'Done') clean.doneFrom = { status: was.status, customStatus: was.customStatus ?? null }
        else if (was.doneFrom) clean.doneFrom = null
        // Only from before it began: one that was in progress before this was kept began at a time nobody wrote down here.
        if (!was.startedAt && BEGUN.has(clean.status as string) && (was.status === 'Backlog' || was.status === 'Todo')) clean.startedAt = now
      }
      let after = await save(type, before, { ...before, ...clean, ...stamp })
      for (const follow of follows) after = ((await follow(ctx, type, before, after)) as typeof after | undefined) ?? after
      return after
    },
    async trash(type, id, at) {
      const before = await db.entityTable(type).get(id)
      if (!before) throw new ActionError(`There is no ${label(type).toLowerCase()} with id ${id}.`, 'not_found')
      await save(type, before, { ...before, ...stamp, deletedAt: at })
    },
    async put(table, id, row) {
      const before = await db.table(table).get(id)
      await db.table(table).put(row)
      track(table, id, before, row)
    },
    async remove(table, id) {
      const before = await db.table(table).get(id)
      if (!before) return
      await db.table(table).delete(id)
      track(table, id, before, null)
    },
  }

  /** Null too when there is nothing in it to undo. */
  let runId: string | null = null, entry = ''
  const output = await db.transaction('rw', written(), async () => {
    const out = await def.run(ctx, parsed.data)
    if (changes.length) {
      const projectId = projectOf(changes), changed = def.quiet ? [] : changedIn(changes)
      const kept = forUndo(changes)
      entry = newId()
      if (kept.length) runId = entry
      if (!def.quiet) await db.activity.put({
        id: entry, at: now, actor, via, action: name, summary: out.summary, projectId,
        targets: changes.filter(c => tableType[c.table]).slice(0, 50).map(c => ({ type: tableType[c.table], id: c.id })), ...(changed.length ? { changed } : {}),
      })
      if (kept.length) await db.runs.put({ id: entry, at: now, actor, via, action: name, summary: out.summary, status: 'done', projectId, changes: kept, ...(def.quiet ? { quiet: 1 as const } : {}) })
      const quiet = await db.runs.where('quiet').equals(1).count()
      const extra = def.quiet ? quiet - KEEP_QUIET : (await db.runs.count()) - quiet - KEEP_RUNS
      if (extra > 0) await (def.quiet ? db.runs.where('quiet').equals(1) : db.runs.orderBy('at').filter(r => !r.quiet)).limit(extra).delete()
      await journal?.([...changes, ...(def.quiet ? [] : [{ table: 'activity', id: entry }])])
    }
    return out
  })
  if (changes.length) emitChange([...new Set(changes.map(c => c.table)), ...(def.quiet ? [] : ['activity'])])
  if (runId && def.quiet) void logEvent({ kind: 'change', text: output.summary, via, actor, action: name })
  return { result: (output.result ?? null) as ResultOf<N>, summary: output.summary, changes, runId }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A field that is a list by key (a day's log): only the entries this run changed go back, and only where they are still as it left them. */
type Row = Record<string, unknown>
function undoKeyed(current: Row = {}, before: Row = {}, after: Row = {}) {
  const next = { ...current }
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[k], after[k]) || !same(current[k], after[k])) continue
    if (before[k] === undefined) delete next[k]
    else next[k] = before[k]
  }
  return next
}

/**
 * Undo one run, field by field: a field someone changed again since is left alone. A created record goes to
 * Trash. GitHub events stay marked as applied, so an undone automatic move doesn't happen again.
 */
/** Says of an undo that it was about Passwords, so that agents aren't told (agent/tools/safety.ts). */
const secretsOf = (changes: Change[]) => (changes.every(c => c.table === 'secrets') ? changes.map(c => ({ type: 'secret' as const, id: c.id })) : [])

export async function undoRun(runId: string, opts: { actor?: string | null; via?: Via } = {}): Promise<Run> {
  const run = await db.runs.get(runId)
  if (!run) throw new ActionError('That change is too old to undo, or the id is wrong.', 'not_found')
  if (run.status !== 'done') throw new ActionError('That change was already undone.', 'conflict')
  const actor = opts.actor !== undefined ? opts.actor : await currentLogin()
  const via = opts.via ?? 'ui'
  const now = nowIso()
  await db.transaction('rw', written(), async () => {
    for (const { table: name, id, before: was, after } of [...run.changes].reverse() as (Change & { before: Row | null; after: Row | null })[]) {
      const table = db.table(name)
      const current: Row | undefined = await table.get(id)
      // A day is there from its first check-off on. Undoing that one leaves the day, with what was done since.
      const before = was ?? (name === 'days' && after ? { ...after, log: {}, blocks: {}, focus: {} } : null)
      const isRecord = !!tableType[name]
      const stamp = isRecord ? { updatedAt: now, updatedBy: actor, via } : {}
      if (!before) {
        if (!current) continue
        if (isRecord) await table.put({ ...current, ...stamp, deletedAt: now })
        else await table.delete(id)
      } else if (!current || !after) {
        await table.put({ ...before, ...stamp })
      } else {
        const next = { ...current }
        for (const field of Object.keys({ ...before, ...after })) {
          if (KEYED.has(field)) next[field] = undoKeyed(current[field] as Row, before[field] as Row, after[field] as Row)
          else if (field !== 'applied' && same(current[field], after[field])) next[field] = before[field]
        }
        await table.put({ ...next, ...stamp })
      }
    }
    await db.runs.update(runId, { status: 'undone' })
    const entry = newId()
    if (!run.quiet) await db.activity.put({ id: entry, at: now, actor, via, action: 'undo', summary: `Undid: ${run.summary}`, projectId: run.projectId, targets: secretsOf(run.changes) })
    await journal?.([...run.changes, ...(run.quiet ? [] : [{ table: 'activity', id: entry }])])
  })
  emitChange([...new Set(run.changes.map(c => c.table)), ...(run.quiet ? [] : ['activity'])])
  if (run.quiet) void logEvent({ kind: 'change', text: `Undid: ${run.summary}`, via, actor, action: run.action })
  return run
}
