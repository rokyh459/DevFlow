import { z } from 'zod'
import type { Task, Project, Doc, Folder, Milestone, Note, Phase } from '../../model/schemas'
import { taskKey, openBlockers, activeClaim } from '../../model/plan'
import { blockOf } from '../../model/dayBlock'
import { db, type Approval } from '../../database/db'
import type { RepoSnapshot } from '../../github/repo'
import { erdForAgent } from '../../erd/block'
import { forAgent, drawingText } from '../../drawing/agents'
import type { JsonSchema } from './jsonSchema'

export const HIDE = new Set(['createdAt', 'createdBy', 'updatedBy', 'via', 'deletedAt', 'applied', 'order', 'repoSince', 'logo', 'doneFrom'])
export const tidy = <T extends object>(row: T) => Object.fromEntries(Object.entries(row).filter(([k, v]) =>
  !HIDE.has(k) && v !== null && v !== '' && !(Array.isArray(v) && !v.length))) as Partial<T>
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const SELF = new Set(['updatedAt', 'claim', 'number', 'completedAt'])
/**
 * What a change made that the agent doesn't know yet: the id of something new, and fields that aren't as it sent them or
 * as the schema says they start. Not what it just sent, and not what was there before.
 */
export const news = (record: object, before: unknown, sent: unknown[], defaults: Record<string, JsonSchema> = {}): Record<string, unknown> => {
  const told: unknown[] = sent.flatMap(x => Object.values(x ?? {}))
  return Object.fromEntries(Object.entries(tidy(record)).filter(([k, v]) => !SELF.has(k) && !told.some(x => same(x, v))
    && (before ? !same((before as Record<string, unknown>)[k], v) : k === 'id' || !(defaults[k] && 'default' in defaults[k] && same(defaults[k].default, v)))))
}
export const PAGE = 30_000
export const offset = z.number().int().min(0).default(0).describe('Start at this character, to go on with a long text')
/** A long text comes in parts, each saying how to get the next. */
export const pageOf = (text: string, from: number) => {
  if (from && from >= text.length) return `(Nothing more: the text has ${text.length} characters.)`
  const part = text.slice(from, from + PAGE), end = from + part.length
  return end < text.length ? `${part}\n… (characters ${from} to ${end} of ${text.length}; offset: ${end} gives the next part)` : part
}
/** A task by its key, which goes wherever an id does; one without a number (in Unsorted) by its id. */
export const ref = (t: Task, p: Project | null | undefined) => (t.number && p ? { key: taskKey(t, p) } : { id: t.id })
export const keyOr = (t: Task, p: Project | null | undefined) => (t.number && p ? taskKey(t, p) : t.id)
export const brief = (t: Task, p: Project | undefined, byId: Map<string, Task>) => ({
  ...ref(t, p), title: t.title, status: t.status, ...('customStatusName' in t ? { customStatus: t.customStatusName } : {}),
  ...(t.priority !== 'None' ? { priority: t.priority } : {}), ...(t.size ? { size: t.size } : {}), ...(t.dueDate ? { dueDate: t.dueDate } : {}), ...(t.dueDate && t.dueTime ? { dueTime: t.dueTime } : {}),
  ...(t.dueDate && blockOf(t) ? { dueBlock: blockOf(t) } : {}),
  ...(openBlockers(t, byId).length ? { waitsFor: openBlockers(t, byId).map(b => taskKey(b, p)) } : {}),
  ...(activeClaim(t) ? { claimedBy: activeClaim(t)!.agent } : {}),
})
interface InProject { phases: Phase; milestones: Milestone; tasks: Task; folders: Folder; notes: Note; docs: Doc }
export const own = <K extends keyof InProject>(table: K, id: string) => db.table<InProject[K]>(table).where('projectId').equals(id).toArray()

export const repoBrief = (s: RepoSnapshot) => ({
  repo: s.repo, readAt: s.at, defaultBranch: s.defaultBranch, description: s.description, openIssues: s.openIssues, openPulls: s.openPulls, ...(s.error ? { problem: s.error } : {}),
})

export function answer(a: Approval) {
  const what = a.items.map(i => i.title)
  switch (a.status) {
    case 'done': return { status: 'done', ...(a.result as object) }
    case 'denied': return { status: 'denied', what, note: 'The person said no. Don’t ask again or do it another way; ask them what they want instead.' }
    case 'expired': return { status: 'expired', what, note: 'Nobody answered within 30 minutes and nothing was changed. Ask the person before sending it again.' }
    case 'failed': return { status: 'failed', what, error: a.error, ...(a.result as object) }
    default: return { status: 'waiting', approvalId: a.id, what, expiresAt: a.expiresAt, note: 'The person has to allow this in DevFlow. Tell them, then call approval_wait with this approvalId.' }
  }
}

/** A doc's text with its drawings as diagrams, and for a drawing itself, what is in it. */
export const readable = async (d: Doc) => {
  if (d.format === 'md' && d.body) return { body: erdForAgent(await forAgent(d.body)) }
  const diagram = await drawingText(d.id)
  return diagram ? { diagram, note: 'A drawing. To change it, edit its ```mermaid block in the doc that shows it.' } : {}
}
