import { execute } from '@devflow/core/actions/registry'
import { newId, nowIso } from '@devflow/core/model/ids'
import type { EntityType } from '@devflow/core/model/schemas'
import type { NotifyInput } from '@devflow/core/notify/notify'
import type { FieldConflict } from '@devflow/core/sync/merge'
import { db } from '@devflow/core/database/db'

/** A field changed here and elsewhere: this device's value is in use until the person chooses. One question a field. */
export async function noteConflicts(type: EntityType, recordId: string, path: string, conflicts: FieldConflict[]) {
  for (const c of conflicts) {
    await db.conflicts.where('[type+recordId]').equals([type, recordId]).filter(x => x.field === c.field).delete()
    await db.conflicts.put({ id: newId(), type, recordId, path, field: c.field, local: c.local, remote: c.remote, at: nowIso() })
  }
}

/** Settle a conflict by keeping this device's value or taking the other one. */
export async function resolveConflict(id: string, use: 'local' | 'remote') {
  const c = await db.conflicts.get(id)
  if (!c) return
  if (use === 'remote') await execute(`${c.type}.update`, { id: c.recordId, [c.field]: c.remote })
  await db.conflicts.delete(id)
}

/** New ones, told once each. */
export async function conflictNotice(): Promise<NotifyInput[]> {
  const out: NotifyInput[] = []
  const conflicts = await db.conflicts.toArray()
  if (conflicts.length) {
    const newest = conflicts.reduce((a, b) => (a.at >= b.at ? a : b))
    out.push({ kind: 'app.conflict', dedupeKey: `conflict:${newest.id}`, route: 'settings/backup', title: conflicts.length === 1 ? 'Something changed in two places' : `${conflicts.length} things changed in two places`, body: 'Pick the version to keep.' })
  }
  return out
}
