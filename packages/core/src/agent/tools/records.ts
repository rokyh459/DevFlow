import type { Builder } from './builder'
import type { ToolHost, Agent } from './types'
import { AGENT_TYPES, type EntityType } from '../../model/schemas'
import { z } from 'zod'
import { db } from '../../database/db'
import { taskId, projectId } from './ids'
import { addErdTools } from '../erd'

/** A tool for each kind of record: create, change, delete, restore and put in order. */
export function addRecords({ add, action, done, write, drawDiagrams }: Builder, host: ToolHost) {
  for (const type of AGENT_TYPES) {
    const name = type === 'status' ? 'status of the person’s own' : type
    const extra = type === 'doc' ? ' Read guide({ topic: "docs" }) first; one that doesn’t match the format is refused with what to fix. No projectId: in no project.'
      : type === 'note' ? ' No projectId: in no project. A handoff of a whole project: kind "handoff", projectId, no taskId, written as guide({ topic: "handoff" }) shows.'
      : type === 'task' ? ' A subtask: parentId, and its parent’s projectId. No projectId: in Unsorted.'
      : type === 'folder' ? ' Folders hold a project’s notes, docs and other folders (parentId). folderId on a note or doc puts it in one.' : ''
    const change = type === 'doc' ? ' body: the whole new text. A ```mermaid block with drawing="…" is a drawing: change its text to change it, and leave its first line as it is.'
      : type === 'folder' ? ' parentId null: to the top.' : ''
    action(`${type}.create`, `${type}_create`, `Create a ${name}.${extra}`, { prepare: type === 'doc' ? drawDiagrams : undefined })
    action(`${type}.update`, `${type}_update`, `Change a ${name}: only the fields you pass.${change}`, { prepare: type === 'doc' ? drawDiagrams : undefined })
  }
  const anyType = z.enum(AGENT_TYPES as [EntityType, ...EntityType[]])
  const byType = (verb: 'delete' | 'restore') => async ({ type, id }: { type: EntityType; id: string }, agent: Agent) => {
    const trashed = async () => (await db.projects.toArray()).filter(p => p.deletedAt && p.key === id.toUpperCase()).sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!))[0]?.id ?? id
    return done(`${type}.${verb}`, { id: type === 'task' ? await taskId(id) : type !== 'project' ? id : verb === 'delete' ? await projectId(id) : await db.projects.get(id) ? id : await trashed() }, agent)
  }
  add('trash', 'Move to Trash', 'Move a record to Trash. A project takes everything in it along, a task its subtasks and notes. restore brings them back.',
    z.object({ type: anyType, id: z.string() }).strict(), { destructiveHint: true }, byType('delete'), AGENT_TYPES.map(t => `${t}.delete`))
  add('restore', 'Restore from Trash', 'Bring a record back from Trash.', z.object({ type: anyType, id: z.string() }).strict(), {}, byType('restore'), AGENT_TYPES.map(t => `${t}.restore`))
  const ordered = ['project', 'phase', 'milestone', 'task', 'folder', 'doc'] as const
  add('reorder', 'Reorder', 'Put the records of one list in a new order.', z.object({ type: z.enum(ordered), ids: z.array(z.string()).min(1) }).strict(), { idempotentHint: true },
    async ({ type, ids }, agent) => done(`${type}.reorder`, { ids: type === 'task' ? await Promise.all(ids.map(taskId)) : type === 'project' ? await Promise.all(ids.map(projectId)) : ids }, agent), ordered.map(t => `${t}.reorder`))
  action('doc.attach', 'doc_attach')
  addErdTools(add, write, host)
  action('doc.link', 'doc_link')
}
