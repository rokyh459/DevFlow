import { db } from '@devflow/core/database/db'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'
import { deserializeRecord, parsePath, pathFor, serializeRecord } from '@devflow/core/sync/files'

/** Something changed here that the backup doesn't have yet. */
export interface Pending { type: EntityType; id: string; title: string; what: 'new' | 'changed' | 'trashed' | 'deleted'; projectId: string | null; at: string }

const titleOf = (type: EntityType, r: Record<string,
  unknown>) => String(r[ENTITY_META[type].titleField] || `${ENTITY_META[type].titleField ? 'Untitled' : 'A'} ${ENTITY_META[type].label.toLowerCase()}`)

/** Records that differ from what this computer and the backup last agreed on, the latest change first. */
export async function pendingChanges(): Promise<Pending[]> {
  const bases = new Map((await db.syncBase.toArray()).map(b => [b.path, b]))
  const out: Pending[] = []
  const here = new Set<string>()
  for (const type of ENTITY_TYPES) {
    for (const row of await db.entityTable(type).toArray() as EntityRecord[]) {
      const path = pathFor(type, row), base = bases.get(path)
      here.add(`${type}:${row.id}`)
      if (base && base.content === serializeRecord(type, row)) continue
      const projectId = type === 'project' ? row.id : (row as { projectId?: string | null }).projectId ?? null
      out.push({ type, id: row.id, title: titleOf(type, row as never), what: row.deletedAt ? 'trashed' : base ? 'changed' : 'new', projectId, at: row.updatedAt })
    }
  }
  for (const b of bases.values()) {
    const p = b.ignored ? null : parsePath(b.path)
    if (!p?.canonical || here.has(`${p.type}:${p.stem}`)) continue
    let title = `A ${ENTITY_META[p.type].label.toLowerCase()}`
    try { title = titleOf(p.type, deserializeRecord(b.content, p.ext)) } catch { /* its name isn't known any more */ }
    out.push({ type: p.type, id: p.stem, title, what: 'deleted', projectId: null, at: '' })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}
