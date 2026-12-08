type Obj = Record<string, unknown>

const META = new Set(['updatedAt', 'updatedBy', 'via'])
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export interface FieldConflict {
  field: string
  local: unknown
  remote: unknown
}

/**
 * Three-way merge of one record, field by field.
 * - A field changed on one side only takes that side's value.
 * - A field changed on both sides to different values is a conflict: local is kept for now, and the
 *   remote value is returned so the user can choose.
 * - Without a common base (both sides created the same id independently) the newer record wins per field.
 */
export function mergeRecord(base: Obj | null, local: Obj, remote: Obj): { merged: Obj; conflicts: FieldConflict[] } {
  const merged: Obj = {}
  const conflicts: FieldConflict[] = []
  const remoteNewer = String(remote.updatedAt ?? '') > String(local.updatedAt ?? '')

  for (const field of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (META.has(field)) continue
    const l = local[field]
    const r = remote[field]
    if (same(l, r)) merged[field] = l
    else if (!base) merged[field] = remoteNewer ? r : l
    else if (same(l, base[field])) merged[field] = r
    else if (same(r, base[field])) merged[field] = l
    else {
      merged[field] = l
      conflicts.push({ field, local: l, remote: r })
    }
    if (merged[field] === undefined) delete merged[field]
  }
  const newer = remoteNewer ? remote : local
  for (const field of META) if (field in newer || field in local) merged[field] = newer[field] ?? local[field]
  return { merged, conflicts }
}
