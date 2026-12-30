import { db } from './database/db'
import { isOn, shows } from './modules/flags'
import { taskKey } from './model/plan'
import { AGENT_TYPES, ENTITY_META, type AnyRecord, type EntityType, type Task } from './model/schemas'

export interface SearchHit {
  type: EntityType
  id: string
  title: string
  projectId: string | null
  /** Task key like DF-12, for tasks. */
  key: string | null
  snippet: string
  updatedAt: string
  score: number
}

const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

/** What can be looked through, ready to match: its title, exact names (a key like DF-12) and text. */
export interface Searchable { title: string; keys?: (string | null | undefined)[]; body?: string }
export const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)
/** How well it matches, 0 when a word is missing: a title match beats a text match, and an exact key beats both. */
export function scoreOf(words: string[], { title, keys = [], body = '' }: Searchable): number {
  const t = title.toLowerCase(), names = keys.flatMap(k => k?.toLowerCase() ?? [])
  let b: string | null = null, score = 0
  for (const w of words) {
    const s = names.includes(w) ? 100 : t.startsWith(w) ? 20 : t.includes(w) ? 10 : (b ??= body.toLowerCase()).includes(w) ? 2 : 0
    if (!s) return 0
    score += s
  }
  return score
}
/** The text around the first of the words that is in it. */
export function excerpt(words: string[], body: string, length = 160) {
  const b = body.toLowerCase(), first = words.map(w => b.indexOf(w)).filter(i => i >= 0)
  const at = Math.max(0, (first.length ? Math.min(...first) : 0) - 40)
  return body.slice(at, at + length)
}

export interface SearchRecord extends Required<Searchable> { type: EntityType; id: string; projectId: string | null; key: string | null; updatedAt: string; row: AnyRecord }
/** Every record there is, but what is in Trash or belongs to a module that is off. */
export async function searchRecords(asked: EntityType[] = AGENT_TYPES.filter(t => t !== 'status')): Promise<SearchRecord[]> {
  const types = asked.filter(t => shows('records', t))
  const projects = new Map((await db.projects.toArray()).map(p => [p.id, p]))
  const tables = await Promise.all(types.map(t => db.entityTable(t).toArray()))
  return types.flatMap((type, i) => (tables[i] as AnyRecord[]).filter(r => !r.deletedAt && (type !== 'note' || isOn(r.kind === 'handoff' ? 'handoffs' : 'notes'))).map(r => {
    const projectId: string | null = type === 'project' ? r.id : r.projectId ?? null
    const key = type === 'task' && r.number ? taskKey(r as Task, projects.get(projectId ?? '')) : type === 'project' ? r.key ?? null : null
    const body = plain([r.goal, r.description, r.finishLine, r.body, r.repo, ...(r.acceptance ?? []).map(a => a.text), ...(r.labels ?? r.tags ?? [])].filter(Boolean).join(' '))
    const title = String((r as unknown as Record<string, unknown>)[ENTITY_META[type].titleField] || body.slice(0, 80) || ENTITY_META[type].label)
    return { type, id: r.id, title, projectId, key, keys: [key, ...(r.aliases ?? [])], body, updatedAt: r.updatedAt, row: r }
  }))
}

/** Search everything by words. */
export async function search(text: string, opts: { types?: EntityType[]; projectId?: string; limit?: number } = {}): Promise<SearchHit[]> {
  const words = wordsOf(text)
  if (!words.length) return []
  return (await searchRecords(opts.types?.length ? opts.types : undefined))
    .filter(r => !opts.projectId || r.projectId === opts.projectId)
    .map(r => ({ type: r.type, id: r.id, title: r.title, projectId: r.projectId, key: r.key, snippet: excerpt(words, r.body), updatedAt: r.updatedAt, score: scoreOf(words, r) }))
    .filter(h => h.score > 0)
    .sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt)).slice(0, opts.limit ?? 30)
}

/** A task by id or by key ("DF-12"), including keys it had before it moved. */
export async function findTask(idOrKey: string): Promise<Task | undefined> {
  const byId = await db.tasks.get(idOrKey)
  if (byId) return byId
  const match = /^([A-Z][A-Z0-9]{0,4})-(\d+)$/.exec(idOrKey.trim().toUpperCase())
  if (!match) return undefined
  const project = await db.projects.where('key').equals(match[1]).first()
  const found = project && (await db.tasks.where('[projectId+number]').equals([project.id, Number(match[2])]).first())
  return found ?? db.tasks.filter(t => t.aliases.includes(match[0])).first()
}
