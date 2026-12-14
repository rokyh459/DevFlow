import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Change } from '../database/db'
import { execute, ActionError } from '../core/actions/registry'
import type { Bug, EntityRecord, EntityType, Member, Milestone, Note, Project, Repository, Snippet, Task, TimeEntry, Comment } from '../core/model/schemas'
import { ENTITY_META } from '../core/model/schemas'
import { displayKey } from '../core/model/ids'
import { useUi } from './state'

type TypeMap = {
  project: Project; task: Task; milestone: Milestone; bug: Bug; note: Note; snippet: Snippet
  repository: Repository; timeEntry: TimeEntry; comment: Comment
}

/** Live list of a record type in the active workspace (trash excluded). Re-renders on any change, from any tab or the sync worker. */
export function useRecords<T extends EntityType>(type: T, filter?: (r: TypeMap[T]) => boolean, deps: unknown[] = []): TypeMap[T][] | undefined {
  const ws = useUi(s => s.workspaceId)
  return useLiveQuery(async () => {
    if (!ws) return []
    const rows = await db.table(ENTITY_META[type].table).where('workspaceId').equals(ws).toArray() as TypeMap[T][]
    return rows.filter(r => !(r as EntityRecord).deletedAt && (!filter || filter(r)))
  }, [ws, type, ...deps])
}

export function useRecord<T extends EntityType>(type: T, id: string | null | undefined): TypeMap[T] | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.table(ENTITY_META[type].table).get(id)) as TypeMap[T]) ?? null : null), [type, id])
}

export function useWorkspace() {
  const ws = useUi(s => s.workspaceId)
  return useLiveQuery(() => (ws ? db.workspaces.get(ws) : undefined), [ws])
}

export function useMembers(): Member[] {
  const ws = useUi(s => s.workspaceId)
  return useLiveQuery(() => (ws ? db.members.where('workspaceId').equals(ws).toArray() : []), [ws]) ?? []
}

export function useKey() {
  const ws = useWorkspace()
  return (id: string) => displayKey(ws?.key, id)
}

/**
 * Run an action from the UI. Shows the summary with Undo, or the error, as a toast.
 * Returns the action's result (or null when it failed).
 */
export async function act<R = any>(name: string, input: unknown, opts: { quiet?: boolean; undo?: boolean } = {}): Promise<R | null> {
  const { toast } = useUi.getState()
  try {
    const res = await execute(name, input, { via: 'ui', workspaceId: useUi.getState().workspaceId ?? undefined })
    if (!opts.quiet) toast({ text: res.summary, undo: opts.undo === false ? undefined : res.changes })
    return res.result as R
  } catch (error) {
    toast({ text: error instanceof ActionError ? error.message : `Something went wrong: ${(error as Error).message}`, tone: 'error' })
    return null
  }
}

/**
 * Run one action over many records (a table's bulk action): one at a time, then a single toast whose Undo
 * reverts all of them. Stops at the first failure, which gets its own error toast.
 */
export async function actMany(name: string, inputs: unknown[], summary: string): Promise<number> {
  const { toast } = useUi.getState()
  const undo: Change[] = []
  let done = 0
  for (const input of inputs) {
    try {
      const res = await execute(name, input, { via: 'ui', workspaceId: useUi.getState().workspaceId ?? undefined })
      undo.push(...res.changes)
      done++
    } catch (error) {
      toast({ text: error instanceof ActionError ? error.message : `Something went wrong: ${(error as Error).message}`, tone: 'error' })
      break
    }
  }
  if (done) toast({ text: summary.replace('{n}', String(done)), undo: undo.length ? undo : undefined })
  return done
}
