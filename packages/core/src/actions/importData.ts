import { z } from 'zod'
import { db } from '../database/db'
import { uniqueKey } from '../model/ids'
import { isLive } from '../model/plan'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type AnyRecord, type EntityType, type Project, type Task } from '../model/schemas'
import { addRings, readRings, type Rings } from '../secrets/rings'
import { getRings, RINGS_KEY } from '../secrets/store'
import { ActionError, defineAction } from './registry'

/*
 * The other half of Settings → Your data → Export: puts back what an export has and this workspace doesn't. What is
 * here already is never changed, so importing an old file can't undo newer work, and importing twice adds nothing.
 */

export interface ExportFile { records: Partial<Record<EntityType, AnyRecord[]>>; files: { id: string; data: string }[]; /** The keys of its passwords,
  encrypted. */ rings?: Rings; /** Entries that can't be read. */ broken: number }

/** Reads an exported file; throws with what is wrong when it isn't one. */
export function readExport(text: string): ExportFile {
  let raw: { format?: string; version?: number; files?: { id?: unknown; data?: unknown }[] } & Record<string, unknown>
  try { raw = JSON.parse(text) } catch { throw new ActionError('That file isn’t a DevFlow export: it can’t be read as JSON.') }
  if (raw?.format !== 'devflow-export') throw new ActionError('That file isn’t a DevFlow export.')
  if (typeof raw.version === 'number' && raw.version > 3) throw new ActionError('That file comes from a newer DevFlow. Update this one first.')
  const out: ExportFile = { records: {}, files: [], broken: 0 }
  for (const type of ENTITY_TYPES) {
    const rows = raw[ENTITY_META[type].table]
    if (!Array.isArray(rows)) continue
    out.records[type] = rows.flatMap(r => {
      const parsed = ENTITY_SCHEMAS[type].safeParse(r)
      if (!parsed.success) out.broken++
      return parsed.success ? [parsed.data as AnyRecord] : []
    })
  }
  if (raw.passwordKeys) out.rings = readRings(raw.passwordKeys)
  if (Array.isArray(raw.files)) out.files = raw.files.filter(f => typeof f?.id === 'string' && typeof f?.data === 'string').map(f => ({ id: f.id as string, data: f.data as string }))
  return out
}

/** What of it isn't here yet. */
export async function missingFrom(file: ExportFile) {
  const records: ExportFile['records'] = {}
  let count = 0, here = 0
  for (const type of ENTITY_TYPES) {
    const rows = file.records[type] ?? []
    const known = new Set(await db.entityTable(type).toCollection().primaryKeys() as string[])
    records[type] = rows.filter(r => !known.has(r.id))
    count += records[type]!.length
    here += rows.length - records[type]!.length
  }
  return { records, count, here }
}

const row = z.object({ id: z.string() }).passthrough()
defineAction({
  name: 'data.import',
  title: 'Import an export',
  description: 'Add what an exported file has and this workspace doesn’t.',
  internal: true,
  input: z.object({ records: z.record(z.string(), z.array(row)), files: z.array(z.object({ id: z.string(), data: z.string() })), rings: z.record(z.string(), z.unknown()).optional() }).strict(),
  async run(ctx, { records, files, rings }) {
    const { records: missing, count } = await missingFrom({ records: records as ExportFile['records'], files, broken: 0 })
    if (!count) return { result: { added: 0 }, summary: 'Everything in that file is here already' }
    const projects = new Map((await db.projects.toArray()).map(p => [p.id, p]))
    const keys = [...projects.values()].map(p => p.key)
    const repos = new Set([...projects.values()].filter(p => isLive(p) && p.repo).map(p => p.repo!.toLowerCase()))
    for (const p of (missing.project ?? []) as Project[]) {
      // Two projects can't share a key or a repo: the one that is here keeps it.
      if (keys.includes(p.key)) p.key = uniqueKey(p.key, keys)
      keys.push(p.key)
      if (p.repo && isLive(p)) { if (repos.has(p.repo.toLowerCase())) { p.repo = null; p.repoSince = null } else repos.add(p.repo.toLowerCase()) }
      projects.set(p.id, p)
    }
    const numbers = new Set((await db.tasks.toArray()).filter(t => t.number).map(t => `${t.projectId}/${t.number}`))
    const tops = new Map<string, number>()
    for (const n of numbers) { const [p, v] = n.split('/'); tops.set(p, Math.max(tops.get(p) ?? 0, Number(v))) }
    for (const t of (missing.task ?? []) as Task[]) if (t.number && t.projectId) tops.set(t.projectId, Math.max(tops.get(t.projectId) ?? 0, t.number))
    const added = new Set<string>()
    for (const type of ENTITY_TYPES) {
      for (const r of missing[type] ?? []) {
        const project = r.projectId ? projects.get(r.projectId) : undefined
        if ((type === 'routine' || type === 'habit') && (!project || project.deletedAt)) r.projectId = null // its project was only a label
        else if (r.projectId && !project) continue // its project is in neither place
        // Its project was put in Trash since: it goes there with it, and comes back with it.
        if (r.projectId && project?.deletedAt) r.deletedAt = project.deletedAt
        // A task made since may have its number: the next free one then, and its old key still finds it.
        if (type === 'task' && r.number && r.projectId) {
          const at = (n: number) => `${r.projectId}/${n}`
          if (numbers.has(at(r.number))) {
            const next = (tops.get(r.projectId) ?? 0) + 1
            tops.set(r.projectId, next)
            r.aliases = [...r.aliases ?? [], `${project!.key}-${r.number}`]
            r.number = next
          }
          numbers.add(at(r.number))
        }
        if (type === 'task') r.claim = null
        await ctx.put(ENTITY_META[type].table, r.id, r)
        added.add(r.id)
      }
    }
    if (rings && missing.secret?.length) await ctx.put('kv', RINGS_KEY, { key: RINGS_KEY, value: addRings(await getRings(), readRings(rings)) })
    for (const f of files) if (added.has(f.id)) await ctx.put('files', f.id, f)
    return { result: { added: added.size }, summary: `Imported ${added.size} item${added.size === 1 ? '' : 's'}` }
  },
})
