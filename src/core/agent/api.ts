import { z } from 'zod'
import { markRead } from '../notifications'
import { overview } from '../github/code'
import { db } from '../../database/db'
import { ActionError, decideRun, execute, undoRun } from '../actions/registry'
import { describeTools, toolSchema } from './describe'
import { displayKey } from '../model/ids'
import { ENTITY_META, ENTITY_TYPES, type EntityType } from '../model/schemas'
import { query, queryInput, type QueryInput } from '../query'
import { getActiveWorkspaceId, setActiveWorkspaceId } from '../session'
import { requestSync } from '../sync/client'
import { emitChange } from '../events'
import { agentTools, runTool } from './tools'

/**
 * The agent API. Any AI agent that can run JavaScript in this page (Chrome DevTools MCP, Playwright MCP,
 * Claude in Chrome, …) can do everything the UI can: `await devflow.help()` to start.
 * Every call is logged under Agent activity and can be undone there.
 */

type Ok = { ok: true; result: unknown; summary?: string; runId?: string; pending?: boolean }
type Err = { ok: false; error: string; code: string }

const wrap = async (fn: () => Promise<Ok>): Promise<Ok | Err> => {
  try {
    return await fn()
  } catch (error) {
    return { ok: false, error: (error as Error).message, code: error instanceof ActionError ? error.code : 'error' }
  }
}

export interface AgentHost {
  navigate(page: string): void
  pages: string[]
  /** Run a sync now. Pages ask the service worker; the worker itself runs it directly. */
  sync?(workspaceId: string): Promise<unknown>
}

type ShortcutTable = 'projects' | 'tasks' | 'milestones' | 'bugs' | 'notes' | 'snippets' | 'repositories' | 'timeEntries' | 'comments'
interface RecordShortcuts {
  list(where?: Record<string, unknown>, opts?: Omit<QueryInput, 'type' | 'where'>): Promise<any[]>
  get(id: string): Promise<any>
  create(input: Record<string, unknown>): Promise<Ok | Err>
  update(id: string, patch: Record<string, unknown>): Promise<Ok | Err>
  delete(id: string): Promise<Ok | Err>
  restore(id: string): Promise<Ok | Err>
}

/** Repos linked to the active workspace: repository records plus repos set on projects. */
async function linkedRepos(): Promise<string[]> {
  const ws = await getActiveWorkspaceId()
  const records = await db.repositories.where('workspaceId').equals(ws).filter(r => !r.deletedAt).toArray()
  const projects = await db.projects.where('workspaceId').equals(ws).filter(p => !p.deletedAt && !!p.repoFullName).toArray()
  const names = new Map<string, string>()
  for (const n of [...records.map(r => r.fullName), ...projects.map(p => p.repoFullName!)]) names.set(n.toLowerCase(), n)
  return [...names.values()]
}

export { describeTools, toolSchema }

export function createAgentApi(host: AgentHost) {
  const call = (name: string, input?: unknown) => wrap(async () => {
    const r = await execute(name, input ?? {}, { via: 'agent' })
    return { ok: true, result: r.result, summary: r.summary, runId: r.runId, pending: r.pending }
  })

  const shortcuts = Object.fromEntries(ENTITY_TYPES.map(type => [`${ENTITY_META[type].table}`, {
    list: (where?: Record<string, unknown>, opts: Omit<QueryInput, 'type' | 'where'> = {}) => query({ type, where, ...opts }),
    get: (id: string) => db.entityTable(type).get(id),
    create: (input: Record<string, unknown>) => call(`${type}.create`, input),
    update: (id: string, patch: Record<string, unknown>) => call(`${type}.update`, { ...patch, id }),
    delete: (id: string) => call(`${type}.delete`, { id }),
    restore: (id: string) => call(`${type}.restore`, { id }),
  }])) as unknown as Record<ShortcutTable, RecordShortcuts>

  return {
    version: 2,
    help: () => ({
      intro: 'DevFlow agent API. Writes go through devflow.call(name, input) (or the shortcuts) and return '
        + '{ok, result, summary, runId}; failures return {ok:false, error}. Reads: devflow.query({type, where, search, sort, limit}). '
        + 'Every write is logged under Agent activity and can be undone with devflow.undo(runId). Records live in the active workspace.',
      recordTypes: ENTITY_TYPES,
      shortcuts: [
        ...ENTITY_TYPES.map(t => `devflow.${ENTITY_META[t].table}.{list,get,create,update,delete,restore}`),
        'devflow.code.{repos(), issues({repo?, kind?}), commits({repo?})}',
        'devflow.notifications.{list({unread}),markRead(ids?)}', 'devflow.rejected()', 'devflow.runs()',
        'devflow.workspace.{current,list,switch}', 'devflow.undo(runId)', 'devflow.sync()', 'devflow.navigate(page)',
      ],
      tools: describeTools(),
      query: toolSchema(queryInput),
      pages: host.pages,
      examples: [
        'await devflow.tasks.create({ title: "Fix login bug", priority: "High" })',
        'await devflow.query({ type: "task", where: { status: ["Todo", "In Progress"] }, sort: "dueDate" })',
        'await devflow.call("timer.start", { taskId })',
        'await devflow.sync()',
        'await devflow.call("workspace.import", { data: parsedBackupJson })',
        'await devflow.notifications.list({ unread: true })',
      ],
    }),
    call,
    query: (q: QueryInput): Promise<any[]> => query(q),
    get: (type: EntityType, id: string) => db.entityTable(type).get(id),
    key: async (id: string) => displayKey((await db.workspaces.get(await getActiveWorkspaceId()))?.key, id),
    ...shortcuts,
    workspace: {
      current: async () => db.workspaces.get(await getActiveWorkspaceId()),
      list: () => db.workspaces.toArray(),
      switch: async (id: string) => {
        if (!(await db.workspaces.get(id))) return { ok: false, error: 'No such workspace', code: 'not_found' }
        await setActiveWorkspaceId(id)
        emitChange(id, 'kv')
        return { ok: true, result: id }
      },
    },
    /** Linked GitHub repos and what's open in them (read-only; link with call('repository.create', {fullName, projectId})). */
    code: {
      repos: () => linkedRepos(),
      issues: async ({ repo, kind = 'all', fresh = false }: { repo?: string; kind?: 'all' | 'issues' | 'prs'; fresh?: boolean } = {}) => {
        const data = await overview(repo ? [repo] : await linkedRepos(), fresh)
        return data.flatMap((d): any[] => (d.error ? [{ repo: d.repo, error: d.error }] : d.issues))
          .filter((i: any) => i.error || kind === 'all' || (kind === 'prs' ? i.isPr : !i.isPr))
      },
      commits: async ({ repo, fresh = false }: { repo?: string; fresh?: boolean } = {}) => {
        const data = await overview(repo ? [repo] : await linkedRepos(), fresh)
        return data.flatMap(d => d.commits).sort((a, b) => b.date.localeCompare(a.date))
      },
    },
    /** The user's notifications (newest first), and marking them read. */
    notifications: {
      list: async ({ unread = false, limit = 50 } = {}) => {
        const ws = await getActiveWorkspaceId()
        const rows = await db.notifications.where('workspaceId').equals(ws).reverse().sortBy('at')
        return rows.filter(n => !unread || !n.readAt).slice(0, limit)
      },
      markRead: async (ids?: string[]) => { await markRead(await getActiveWorkspaceId(), ids); return { ok: true, result: ids ?? 'all' } },
    },
    /** Repo edits sync refused (invalid files, or authors without the role). Accept with call('rejected.accept', {id}). */
    rejected: async () => db.rejected.where('workspaceId').equals(await getActiveWorkspaceId()).toArray(),
    runs: async (limit = 20) => (await db.agentRuns.orderBy('at').reverse().limit(limit).toArray()),
    undo: (runId: string) => wrap(async () => { await undoRun(runId); return { ok: true, result: runId } }),
    approve: (runId: string) => wrap(async () => ({ ok: true, result: await decideRun(runId, true) })),
    reject: (runId: string) => wrap(async () => { await decideRun(runId, false); return { ok: true, result: runId } }),
    sync: async () => (host.sync ?? requestSync)(await getActiveWorkspaceId()),
    navigate: (page: string) => {
      host.navigate(page)
      return { ok: true, result: page }
    },
  }
}

export type DevFlowApi = ReturnType<typeof createAgentApi>

declare global {
  interface Window { devflow?: DevFlowApi }
}

export function installAgentApi(host: AgentHost) {
  const api = createAgentApi(host)
  window.devflow = api
  registerWebMcp(api)
  return api
}

/** Expose DevFlow's tools through WebMCP when the browser supports it (navigator.modelContext). */
function registerWebMcp(api: DevFlowApi) {
  const mc = (navigator as any).modelContext
  if (!mc) return
  const tools = agentTools(api).map(t => ({
    name: t.name,
    description: `${t.title}. ${t.description}`,
    inputSchema: t.inputSchema,
    annotations: t.annotations,
    execute: async (input: unknown) => {
      const { content } = await runTool([t], t.name, input)
      return { content }
    },
  }))
  try {
    if (typeof mc.provideContext === 'function') mc.provideContext({ tools })
    else if (typeof mc.registerTool === 'function') tools.forEach(t => mc.registerTool(t))
  } catch (error) {
    console.warn('[DevFlow] WebMCP registration failed', error)
  }
}
