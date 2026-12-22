type Obj = Record<string, unknown>

const META = new Set(['updatedAt', 'updatedBy', 'via'])
/** Lists of separate things: additions and removals on both sides are combined. */
const SETS = new Set(['labels', 'tags', 'links', 'blockedBy', 'aliases', 'applied'])
/** Not worth asking about: the newer side wins. */
const NEWER_WINS = new Set(['order', 'claim', 'completedAt', 'number', 'pinned', 'deletedAt', 'repoSince', 'repeat', 'doneFrom'])
/** A field whose two values a person has to choose between. */
export const asksAbout = (field: string) => !META.has(field) && !SETS.has(field) && !NEWER_WINS.has(field)
const str = (a: unknown) => JSON.stringify(a ?? null)
const same = (a: unknown, b: unknown) => str(a) === str(b)

export interface FieldConflict { field: string; local: unknown; remote: unknown }

function mergeSet(base: unknown, local: unknown, remote: unknown) {
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  const keys = (v: unknown) => new Set(list(v).map(str))
  const b = keys(base), l = keys(local), r = keys(remote)
  const out = new Map<string, unknown>()
  for (const item of [...list(local), ...list(remote)]) {
    const k = str(item)
    // Kept when both have it, or when one side added it. Gone when one side removed it.
    if ((l.has(k) && r.has(k)) || !b.has(k)) out.set(k, item)
  }
  return [...out.values()]
}

/**
 * Three-way merge of one record, field by field.
 * - Changed on one side only: that side's value.
 * - Changed on both sides: lists are combined, bookkeeping fields take the newer value, and for the rest the
 *   local value stays while the other is returned as a conflict for the person to choose.
 * - Without a common base the newer record wins per field.
 */
export function mergeRecord(base: Obj | null, local: Obj, remote: Obj): { merged: Obj; conflicts: FieldConflict[] } {
  const merged: Obj = {}
  const conflicts: FieldConflict[] = []
  const remoteNewer = String(remote.updatedAt ?? '') > String(local.updatedAt ?? '')

  for (const field of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (META.has(field)) continue
    const l = local[field], r = remote[field]
    if (same(l, r)) merged[field] = l
    else if (SETS.has(field)) merged[field] = mergeSet(base?.[field], l, r)
    else if (!base || NEWER_WINS.has(field)) merged[field] = !base || (!same(l, base[field]) && !same(r, base[field])) ? (remoteNewer ? r : l) : same(l, base[field]) ? r : l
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
