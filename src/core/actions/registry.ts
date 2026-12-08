import { z } from 'zod'
import { db, type AgentRun, type Change } from '../../database/db'
import { newId, nowIso } from '../model/ids'
import {
  BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, ROLES, type EntityRecord, type EntityType, type Role, type Via,
} from '../model/schemas'
import { currentLogin, getActiveWorkspaceId, getSetting } from '../session'
import { emitChange } from '../events'

export class ActionError extends Error {
  constructor(message: string, readonly code: 'invalid' | 'forbidden' | 'not_found' | 'unknown_action' | 'conflict' = 'invalid') {
    super(message)
  }
}

export interface ActionContext {
  workspaceId: string
  actor: string | null
  via: Via
  /** Read a live record (including trashed ones). */
  get<T extends EntityType>(type: T, id: string): Promise<z.infer<(typeof ENTITY_SCHEMAS)[T]> | undefined>
  create<T extends EntityType>(type: T, data: Record<string, unknown>): Promise<z.infer<(typeof ENTITY_SCHEMAS)[T]>>
  update<T extends EntityType>(type: T, id: string, patch: Record<string, unknown>): Promise<z.infer<(typeof ENTITY_SCHEMAS)[T]>>
  /** Write a row to any table with change tracking (for non-entity tables like workspaces and members). */
  put(table: string, key: unknown, row: unknown): Promise<void>
  remove(table: string, key: unknown): Promise<void>
}

export interface ActionDef<I = any> {
  name: string
  title: string
  description: string
  input: z.ZodType<I>
  /** Minimum role in the workspace. */
  role: Role
  destructive?: boolean
  /** Global actions (workspace.create) don't need a workspace to exist. */
  global?: boolean
  run(ctx: ActionContext, input: I): Promise<{ result?: unknown; summary: string }>
}

export interface ExecuteOptions {
  via?: Via
  workspaceId?: string
  actor?: string | null
  /** Skip the approval queue (used when a human approves a queued agent action). */
  approved?: boolean
}

export interface ExecuteResult {
  ok: true
  result: unknown
  summary: string
  changes: Change[]
  runId?: string
  pending?: boolean
}

const actions = new Map<string, ActionDef>()

export const defineAction = <I>(def: ActionDef<I>) => {
  actions.set(def.name, def as ActionDef)
  return def
}
export const getAction = (name: string) => actions.get(name)
export const listActions = () => [...actions.values()]

export async function roleOf(workspaceId: string, login: string | null): Promise<Role> {
  const members = await db.members.where('workspaceId').equals(workspaceId).toArray()
  if (!members.length) return 'admin' // solo workspace: you own it
  const me = members.find(m => m.login === login)
  return me?.role ?? 'viewer'
}

const roleRank = (r: Role) => ROLES.indexOf(r)

const formatIssues = (error: z.ZodError) =>
  error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')

export async function execute(name: string, rawInput: unknown, opts: ExecuteOptions = {}): Promise<ExecuteResult> {
  const def = actions.get(name)
  if (!def) throw new ActionError(`Unknown action "${name}". Call help() for the list.`, 'unknown_action')
  const parsed = def.input.safeParse(rawInput ?? {})
  if (!parsed.success) throw new ActionError(`Invalid input for ${name}: ${formatIssues(parsed.error)}`)
  const input = parsed.data

  const via = opts.via ?? 'ui'
  const actor = opts.actor !== undefined ? opts.actor : await currentLogin()
  const workspaceId = def.global ? (opts.workspaceId ?? '') : (opts.workspaceId ?? (await getActiveWorkspaceId()))

  if (!def.global) {
    const role = await roleOf(workspaceId, actor)
    if (roleRank(role) < roleRank(def.role)) {
      throw new ActionError(`${actor ?? 'You'} is a ${role} here; ${name} needs ${def.role}.`, 'forbidden')
    }
  }

  if (via === 'agent' && def.destructive && !opts.approved && (await getSetting('agentApproval', false))) {
    const run: AgentRun = {
      id: newId(), workspaceId, at: nowIso(), actor, action: name, input, status: 'pending', changes: [],
      summary: `Waiting for approval: ${def.title}`,
    }
    await db.agentRuns.put(run)
    emitChange(workspaceId, 'agentRuns')
    return { ok: true, result: null, summary: run.summary, changes: [], runId: run.id, pending: true }
  }

  const changes: Change[] = []
  const track = (table: string, key: unknown, before: unknown, after: unknown) => {
    const id = typeof key === 'string' ? key : JSON.stringify(key)
    const existing = changes.find(c => c.table === table && c.id === id)
    if (existing) existing.after = after
    else changes.push({ table, id, key, before: before ?? null, after })
  }
  const stamp = () => ({ updatedAt: nowIso(), updatedBy: actor, via })

  const ctx: ActionContext = {
    workspaceId,
    actor,
    via,
    get: async (type, id) => (await db.entityTable(type).get(id)) as any,
    async create(type, data) {
      const now = nowIso()
      const result = ENTITY_SCHEMAS[type].safeParse({
        ...data,
        id: newId(),
        workspaceId,
        createdAt: now,
        createdBy: actor,
        deletedAt: null,
        ...stamp(),
      })
      if (!result.success) throw new ActionError(`Invalid ${type}: ${formatIssues(result.error)}`)
      await db.entityTable(type).put(result.data as EntityRecord)
      track(ENTITY_META[type].table, result.data.id, null, result.data)
      return result.data as any
    },
    async update(type, id, patch) {
      const before = await db.entityTable(type).get(id)
      if (!before || before.workspaceId !== workspaceId) throw new ActionError(`${type} ${id} not found`, 'not_found')
      const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && !BASE_KEYS.includes(k as any)))
      const result = ENTITY_SCHEMAS[type].safeParse({ ...before, ...clean, ...stamp() })
      if (!result.success) throw new ActionError(`Invalid ${type}: ${formatIssues(result.error)}`)
      await db.entityTable(type).put(result.data as EntityRecord)
      track(ENTITY_META[type].table, id, before, result.data)
      return result.data as any
    },
    async put(table, key, row) {
      const before = await db.table(table).get(key as any)
      await db.table(table).put(row)
      track(table, key, before, row)
    },
    async remove(table, key) {
      const before = await db.table(table).get(key as any)
      if (!before) return
      await db.table(table).delete(key as any)
      track(table, key, before, null)
    },
  }

  let output: { result?: unknown; summary: string }
  let runId: string | undefined
  try {
    output = await db.transaction('rw', db.tables, async () => {
      const out = await def.run(ctx, input)
      if (changes.length && workspaceId) {
        await db.activity.put({
          id: newId(),
          workspaceId,
          at: nowIso(),
          actor,
          via,
          action: name,
          summary: out.summary,
          targets: changes.filter(c => c.table !== 'members').map(c => ({ type: c.table, id: c.id })),
        })
      }
      if (via === 'agent') {
        runId = newId()
        await db.agentRuns.put({ id: runId, workspaceId, at: nowIso(), actor, action: name, input, status: 'done', changes, summary: out.summary })
      }
      return out
    })
  } catch (error) {
    if (via === 'agent') {
      await db.agentRuns.put({
        id: newId(), workspaceId, at: nowIso(), actor, action: name, input, status: 'failed', changes: [],
        error: (error as Error).message, summary: `Failed: ${def.title}`,
      })
      emitChange(workspaceId, 'agentRuns')
    }
    throw error
  }
  emitChange(workspaceId, changes.map(c => c.table))
  return { ok: true, result: output.result ?? null, summary: output.summary, changes, runId }
}

const deepEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Revert a set of changes. Field-level: a field someone changed again since is left alone.
 * A created record is moved to Trash rather than deleted, so the undo syncs like any edit.
 */
export async function undoChanges(changes: Change[], opts: { via?: Via; workspaceId?: string } = {}) {
  const actor = await currentLogin()
  let touched = 0
  await db.transaction('rw', db.tables, async () => {
    for (const change of [...changes].reverse()) {
      const table = db.table(change.table)
      const key = (change.key ?? change.id) as any
      const current = await table.get(key)
      const before = change.before as Record<string, unknown> | null
      const after = change.after as Record<string, unknown> | null
      const isEntity = Object.values(ENTITY_META).some(m => m.table === change.table)
      if (!before) {
        if (!current) continue
        if (isEntity) await table.put({ ...current, deletedAt: nowIso(), updatedAt: nowIso(), updatedBy: actor, via: opts.via ?? 'ui' })
        else await table.delete(key)
      } else if (!current || !after) {
        await table.put(before)
      } else {
        const next = { ...current }
        for (const field of Object.keys({ ...before, ...after })) {
          if (deepEqual(current[field], after[field])) next[field] = before[field]
        }
        if (isEntity) Object.assign(next, { updatedAt: nowIso(), updatedBy: actor, via: opts.via ?? 'ui' })
        await table.put(next)
      }
      touched++
    }
  })
  emitChange(opts.workspaceId ?? null, changes.map(c => c.table))
  return touched
}

export async function undoRun(runId: string) {
  const run = await db.agentRuns.get(runId)
  if (!run) throw new ActionError(`Run ${runId} not found`, 'not_found')
  if (run.status !== 'done') throw new ActionError(`Run is ${run.status}; only completed runs can be undone`, 'conflict')
  await undoChanges(run.changes, { workspaceId: run.workspaceId })
  await db.agentRuns.update(runId, { status: 'undone' })
  emitChange(run.workspaceId, 'agentRuns')
}

/** Approve or reject a queued (pending) agent action. */
export async function decideRun(runId: string, approve: boolean) {
  const run = await db.agentRuns.get(runId)
  if (!run || run.status !== 'pending') throw new ActionError('No pending run with that id', 'not_found')
  if (!approve) {
    await db.agentRuns.update(runId, { status: 'rejected' })
    emitChange(run.workspaceId, 'agentRuns')
    return null
  }
  await db.agentRuns.delete(runId)
  return execute(run.action, run.input, { via: 'agent', workspaceId: run.workspaceId, actor: run.actor, approved: true })
}
