import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { isOn, shows } from '@devflow/core/modules/flags'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Approval } from '@devflow/core/database/db'
import { ActionError, execute, undoRun } from '@devflow/core/actions/registry'
import { googleLocationPrompt, locationPrompt, type GoogleLocatable, type Locatable } from '@devflow/core/model/locate'
import { buildPlan } from '@devflow/core/model/plan'
import { ENTITY_META, type EntityType, type Project, type Task, type TypeMap, type AnyRecord } from '@devflow/core/model/schemas'
import { currentLogin } from '@devflow/core/session'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { followRows, rowsNow } from './rows'
import { inPopup } from '../routing/surface'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import { cachedSnapshot } from '@devflow/core/github/cached'
import { todayIso } from './format'
import { useUi } from './state'
import { useGhosted } from '@devflow/ui/Ghost'
import { useHoldSnapshot } from '../routing/snapshot'
import { SNAP, STAND_IN, TASKS, planOf } from './samples'
import type { ResultOf } from '@devflow/core/actions/results'

/**
 * The last answer of each local query, for as long as the page is open. A tab opened before is drawn from it at once,
 * while the live query reads again (a few ms, then it re-renders with what is there now), instead of drawing a skeleton
 * first and the page after: on a page of tasks, each of the two costs 100 ms or more of layout, and that shows.
 */
const kept = new Map<string, unknown>()
function useKeptQuery<T>(key: string | null, query: () => Promise<T> | T, deps: unknown[]): T | undefined {
  const live = useLiveQuery(query, deps)
  useHoldSnapshot(key !== null && live === undefined)
  if (key === null) return live
  if (live !== undefined) { kept.set(key, live); return live }
  return kept.get(key) as T | undefined
}

const noFollow = () => () => {}, noRows = () => null
/** Everything in a table, Trash too, from the one read the page's lists share; null: nothing is asked. `hold`: a reload's picture stays until it is there. */
export function useRows<T>(table: string | null, hold = true): readonly T[] | undefined {
  const now = useSyncExternalStore(useCallback((tell: () => void) => (table ? followRows(table, tell) : noFollow()), [table]), table ? () => rowsNow(table) : noRows)
  if (now?.error) throw now.error
  useHoldSnapshot(hold && !!now && !now.live)
  return now?.rows as readonly T[] | undefined
}

/** Tasks by id, made once for all that look one up. */
const looked = new WeakMap<readonly Task[], { list: Task[]; byId: Map<string, Task> }>()
const lookUp = (all: readonly Task[]) => {
  let made = looked.get(all)
  if (!made) looked.set(all, made = { list: all.filter(t => !t.deletedAt), byId: new Map(all.map(t => [t.id, t])) })
  return made
}

const NONE: never[] = [], NO_TASKS = { list: [] as Task[], byId: new Map<string, Task>() }
/** Live list of a record type, without Trash; empty while its module is off. Re-renders on any change, from any tab, an agent or a backup. */
export function useRecords<T extends EntityType>(type: T, filter?: (r: TypeMap[T]) => boolean, deps: unknown[] = []): TypeMap[T][] | undefined {
  const ghosted = useGhosted(), off = !shows('records', type)
  // What the filters ask for first is nearly always the project: the stand-ins are put in it.
  const stand = useMemo(() => (ghosted ? (STAND_IN[type] as TypeMap[T][]).map(r => (typeof deps[0] === 'string' && 'projectId' in r ? { ...r, projectId: deps[0] } : r)).filter(r => !filter || filter(r)) : undefined), [ghosted, type, ...deps])
  const all = useRows<TypeMap[T]>(ghosted || off ? null : ENTITY_META[type].table)
  const rows = useMemo(() => all?.filter(r => !r.deletedAt && (!filter || filter(r))), [all, ...deps])
  return off ? NONE as TypeMap[T][] : ghosted ? stand : rows
}

/** One record; null when there is none, or its module is off. */
export function useRecord<T extends EntityType>(type: T, given: string | null | undefined): TypeMap[T] | null | undefined {
  const ghosted = useGhosted(), off = !shows('records', type), id = off ? null : given
  const asked = ghosted || !id ? null : id, key = `record:${type}:${asked}`
  const live = useLiveQuery(async () => ({ key, row: asked ? ((await db.table(ENTITY_META[type].table).get(asked)) as TypeMap[T]) ?? null : null }), [key])
  useHoldSnapshot(asked !== null && live === undefined)
  if (ghosted) return id ? STAND_IN[type][0] as TypeMap[T] : null
  if (!asked) return off ? null : live?.row
  if (live?.key === key) { kept.set(key, live.row); return live.row }
  // Just after the id changed, the answer is still the one before it. “None” would be wrong: it isn't known yet.
  return (kept.get(key) as TypeMap[T] | undefined) ?? live?.row ?? undefined
}

export const useProjects = () => {
  const list = useRecords('project')
  return useMemo(() => list && [...list].sort((a, b) => a.order - b.order), [list])
}

/** Every task, with a lookup by id (Trash included, so a blocker that was deleted can be told apart). */
export function useTasks() {
  const ghosted = useGhosted(), off = !isOn('tasks')
  const read = useRows<Task>(ghosted || off ? null : 'tasks'), all = ghosted ? TASKS : read
  return off ? NO_TASKS : all && lookUp(all)
}

/** A project's phases, milestones and tasks, put together as its plan. */
export function usePlan(projectId: string) {
  const ghosted = useGhosted(), on = (['phase', 'milestone', 'task'] as const).filter(t => shows('records', t)).join()
  const read = useKeptQuery(ghosted ? null : `plan:${projectId}`, async () => {
    if (ghosted) return undefined
    const own = async (type: EntityType) => (shows('records', type) ? db.table(ENTITY_META[type].table).where('projectId').equals(projectId).toArray() : [])
    const [phases, milestones, tasks] = await Promise.all([own('phase'), own('milestone'), own('task')])
    return { phases, milestones, tasks: tasks.filter(t => !t.deletedAt) as Task[] }
  }, [projectId, on])
  const data = useMemo(() => (ghosted ? planOf(projectId) : read), [ghosted, read, projectId])
  return useMemo(() => data && { ...data, plan: buildPlan(data.phases, data.milestones, data.tasks, todayIso()) }, [data])
}

/** The milestones of every project, each project's in the order of its roadmap. Empty when not `wanted`. */
export function useAllMilestones(wanted = true) {
  const phases = useRecords('phase', () => wanted, [wanted])
  const milestones = useRecords('milestone', () => wanted, [wanted])
  return useMemo(() => (phases && milestones ? buildPlan(phases, milestones, [], todayIso()).flatMap(p => p.milestones.map(m => m.milestone)) : []), [phases, milestones])
}

/** What is known of a repo; null while Project repos is off. */
export function useSnapshot(of: string | null | undefined): RepoSnapshot | null | undefined {
  const repo = isOn('github.repos') ? of : null
  const ghosted = useGhosted()
  const snap = useKeptQuery(ghosted || !repo ? null : `snapshot:${repo.toLowerCase()}`, async () => (repo && !ghosted ? cachedSnapshot(repo) : null), [repo])
  return ghosted ? (repo ? SNAP : null) : snap
}

export const useApprovals = (): Approval[] => {
  const read = useLiveQuery(() => db.approvals.where('status').equals('waiting').toArray(), [])
  useHoldSnapshot(read === undefined)
  const list = read ?? []
  return list.filter(a => Date.parse(a.expiresAt) > Date.now()).sort((a, b) => a.at.localeCompare(b.at))
}

const explain = (error: unknown) => (error instanceof ActionError ? error.message : `Something went wrong: ${(error as Error).message}`)
const fail = (error: unknown) => useUi.getState().toast({ text: explain(error), tone: 'error' })

/** Run an action from the UI: its summary with Undo, or the error, as a toast. null when it failed. */
/** Who is signed in, read once: a change made as the popup closes can't wait to look it up. */
let login: string | null | undefined
const actorNow = async () => (login !== undefined ? login : (login = await currentLogin()))
if (typeof window !== 'undefined') void actorNow().catch(() => {})

/** Files and binary data can't go in a message to the background: those run here. */
const plain = (v: unknown, depth = 0): boolean => {
  if (v === null || typeof v !== 'object') return typeof v !== 'function'
  if (depth > 8 || v instanceof Blob || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return false
  return Object.values(v as object).every(x => plain(x, depth + 1))
}

/**
 * Runs an action. In the popup it runs in the background worker: the popup closes the moment it loses focus and
 * takes with it a write still under way, the worker finishes it. The page sees the change through its live queries.
 */
async function run(name: string, input: unknown) {
  const actor = await actorNow()
  if (inPopup() && plain(input)) {
    const reply = await chrome.runtime.sendMessage({ type: 'devflow:act', name, input, actor, workspace: currentWorkspace() }).catch(() => null)
    if (reply?.ok) return reply.res as Awaited<ReturnType<typeof execute>>
    if (reply && reply.code !== 'unknown_action') throw new ActionError(reply.error, reply.code)
  }
  return execute(name, input, { via: 'ui', actor })
}

export async function act<N extends string>(name: N, input: unknown, opts: { quiet?: boolean; undo?: boolean; /** For a form, which shows what went wrong itself and stays open. */ throws?: boolean } = {}): Promise<ResultOf<N> | null> {
  try {
    const res = await run(name, input)
    if (opts.undo !== false) remember(name, input, res.runId)
    if (!opts.quiet) useUi.getState().toast({ text: res.summary, undo: opts.undo === false || !res.runId ? undefined : [res.runId] })
    return (res.result ?? {}) as ResultOf<N>
  } catch (error) {
    if (opts.throws) throw new Error(explain(error))
    fail(error)
    return null
  }
}

/** Copies a prompt that tells an agent where this is and how to read it. */
export async function copyLocation(type: Locatable, id: string) {
  try {
    const record = await db.entityTable(type).get(id) as AnyRecord | undefined
    if (!record) throw new ActionError('It isn’t here any more.')
    const { projectId, milestoneId, taskId } = record
    const [project, milestone, task] = await Promise.all([
      projectId ? db.projects.get(projectId) : undefined, milestoneId ? db.milestones.get(milestoneId) : undefined,
      type === 'note' && taskId ? db.tasks.get(taskId) : undefined,
    ])
    // A handoff is called “Handoff” like every other one: say what it is about.
    const about = record.kind === 'handoff' ? `Handoff: ${task?.title ?? 'the whole project'}` : record.title || String(record.body ?? '').trim().split('\n')[0].slice(0, 80)
    await navigator.clipboard.writeText(locationPrompt(type, { ...record, title: about }, { project, milestone }))
    useUi.getState().toast({ text: 'Copied. Paste it into your agent.' })
  } catch (error) { fail(error) }
}

/** The same for something in Google: a Drive file, a calendar event or an email. */
export async function copyGoogleLocation(item: GoogleLocatable) {
  try {
    await navigator.clipboard.writeText(googleLocationPrompt(item))
    useUi.getState().toast({ text: 'Copied. Paste it into your agent.' })
  } catch (error) { fail(error) }
}

/** One action over many records, then a single toast whose Undo reverts them all. Stops at the first failure. */
export async function actMany(name: string, inputs: unknown[], summary: (n: number) => string): Promise<number> {
  const undo: string[] = []
  for (const input of inputs) {
    try {
      const { runId } = await run(name, input)
      if (runId) undo.push(runId)
    } catch (error) { fail(error); break }
  }
  if (undo.length) { changes.push(undo); useUi.getState().toast({ text: summary(undo.length), undo }) }
  return undo.length
}

/** What was changed on this page, newest last, for ⌘Z. */
const changes: string[][] = []
function remember(name: string, input: unknown, runId: string | null) {
  // Text that saves itself while it is written has the editor's own undo.
  const text = (name === 'doc.update' || name === 'note.update') && !!input && typeof input === 'object' && 'body' in input
  if (runId && !text) changes.push([runId])
  if (changes.length > 50) changes.shift()
}

/** Takes back the last change made on this page that wasn't taken back yet, and says which. */
export async function undoLast() {
  const toast = useUi.getState().toast
  for (let ids = changes.pop(); ids; ids = changes.pop()) {
    const runs = (await db.runs.bulkGet(ids)).filter(r => r?.status === 'done')
    if (!runs.length) continue
    await undo(runs.map(r => r!.id))
    return toast({ text: runs.length > 1 ? `Undid ${runs.length} changes` : `Undid: ${runs[0]!.summary}` })
  }
  toast({ text: 'Nothing to undo here. Older changes are in Activity.' })
}

export async function undo(runIds: string[]) {
  try {
    const actor = await currentLogin()
    for (const id of [...runIds].reverse()) await undoRun(id, { actor })
  } catch (error) { fail(error) }
}

/** Change something on GitHub. The click is the permission; merging and deleting are confirmed by the caller. */
export async function repoAct<N extends string>(name: N, input: unknown): Promise<ResultOf<N> | null> {
  try {
    const { runRepoAction } = await import('@devflow/core/actions/repoActions')
    const { result, summary } = await runRepoAction(name, input, await currentLogin())
    useUi.getState().toast({ text: summary })
    return (result ?? {}) as ResultOf<N>
  } catch (error) { fail(error); return null }
}

/** Runs something async on a button: busy while it runs, its error as a toast. */
export function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn() } catch (error) { fail(error) } finally { setBusy(false) }
  }
  return [busy, run] as const
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export const projectHref = (p: Pick<Project, 'id'> | string, tab = '') => `projects/${typeof p === 'string' ? p : p.id}${tab ? `/${tab}` : ''}`
/** What the pages with all tasks, docs and notes show: everything, or only what is in a project, or in none. One choice for all three, kept on this device. */
export type Scope = 'all' | 'project' | 'none'
export const inScope = (scope: Scope, projectId: string | null | undefined) => scope === 'all' || !!projectId === (scope === 'project')

/** Where a project's tasks, notes and docs are; without a project they're on the pages that list everything. */
export const placeHref = (projectId: string | null, tab: 'tasks' | 'notes' | 'docs' | 'handoff', id = '') =>
  [projectId && isOn('projects') ? projectHref(projectId, tab) : tab === 'tasks' ? 'inbox' : `inbox/${tab}`, id].filter(Boolean).join('/')
