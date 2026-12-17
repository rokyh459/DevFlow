import { db } from '../database/db'
import { taskKey } from './model/plan'
import { ENTITY_META, ENTITY_TYPES, type EntityType, type Task } from './model/schemas'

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

/** Search everything by words: a title match beats a text match, and an exact task key beats both. */
export async function search(text: string, opts: { types?: EntityType[]; projectId?: string; limit?: number } = {}): Promise<SearchHit[]> {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const projects = new Map((await db.projects.toArray()).map(p => [p.id, p]))
  const hits: SearchHit[] = []
  for (const type of opts.types?.length ? opts.types : ENTITY_TYPES.filter(t => t !== 'status')) {
    for (const row of await db.entityTable(type).toArray()) {
      const r = row as Record<string, any>
      if (r.deletedAt) continue
      const projectId: string | null = type === 'project' ? r.id : r.projectId ?? null
      if (opts.projectId && projectId !== opts.projectId) continue
      const key = type === 'task' && r.number ? taskKey(r as Task, projects.get(projectId ?? '')) : type === 'project' ? r.key : null
      const body = plain([r.goal, r.description, r.finishLine, r.body, ...(r.labels ?? r.tags ?? [])].filter(Boolean).join(' '))
      const title = String(r[ENTITY_META[type].titleField] || body.slice(0, 80) || ENTITY_META[type].label)
      const keys = [key, ...(r.aliases ?? [])].filter(Boolean).map((k: string) => k.toLowerCase())
      const t = title.toLowerCase(), b = body.toLowerCase()
      let score = 0
      if (!words.every(w => {
        const s = keys.includes(w) ? 100 : t.startsWith(w) ? 20 : t.includes(w) ? 10 : b.includes(w) ? 2 : 0
        score += s
        return s > 0
      })) continue
      const at = Math.max(0, b.indexOf(words[0]) - 40)
      hits.push({ type, id: r.id, title, projectId, key, snippet: body.slice(at, at + 160), updatedAt: r.updatedAt, score })
    }
  }
  return hits.sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt)).slice(0, opts.limit ?? 30)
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
