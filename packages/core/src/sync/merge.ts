import { KEYED } from '../model/schemas'
import { mergeText } from './lines'

type Obj = Record<string, unknown>

const META = new Set(['updatedAt', 'updatedBy', 'via'])
/** Lists of separate things: additions and removals on both sides are combined. Of a password both changed, both versions stay (secrets/sealed.ts). */
const SETS = new Set(['labels', 'tags', 'links', 'blockedBy', 'aliases', 'applied', 'versions'])
/** Not worth asking about: the newer side wins. */
const NEWER_WINS = new Set(['order', 'claim', 'completedAt', 'number', 'pinned', 'deletedAt', 'repoSince', 'logo', 'repeat', 'doneFrom', 'startedAt'])
/** A field whose two values a person has to choose between. */
export const asksAbout = (field: string) => !META.has(field) && !KEYED.has(field) && !SETS.has(field) && !NEWER_WINS.has(field)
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

/** Entries by key: one changed on one side takes that side's version, one changed on both the later. Nothing to ask about. */
const later = <T extends { at?: string; auto?: boolean }>(l: T | undefined, r: T | undefined) => {
  if (!l || !r) return l ?? r
  // What the person set stands over what was filled in, whichever came last.
  return !!l.auto !== !!r.auto ? (l.auto ? r : l) : String(r.at) > String(l.at) ? r : l
}
function mergeKeyed(base: unknown, local: unknown, remote: unknown) {
  const of = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, { at?: string; auto?: boolean } | undefined>
  const b = of(base), l = of(local), r = of(remote)
  const out: Obj = {}
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    // Taken away on one side and changed on the other: the change stays.
    const v = same(l[k], r[k]) || same(r[k], b[k]) ? l[k] : same(l[k], b[k]) ? r[k] : later(l[k], r[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

/** What says how an attached file is. Its contents travel by themselves, and there the other side's are used (backend/shared/keepBoth.ts). */
const CONTENTS = new Set(['size', 'mime'])
/** Both changed it: a text as long as they changed other lines, a file when only its contents are others. Undefined when a person has to choose. */
function mergeBoth(field: string, base: unknown, local: unknown, remote: unknown) {
  if (field === 'body' && [base, local, remote].every(v => typeof v === 'string')) return mergeText(base as string, local as string, remote as string) ?? undefined
  if (field !== 'file' || !local || !remote) return undefined
  const rest = (v: unknown) => Object.fromEntries(Object.entries(v as Obj).filter(([k]) => !CONTENTS.has(k)))
  return same(rest(local), rest(remote)) ? remote : undefined
}

/**
 * Three-way merge of one record, field by field.
 * - Changed on one side only: that side's value.
 * - Changed on both sides: lists are combined, a text line by line, bookkeeping fields take the newer value, and for
 *   the rest the local value stays while the other is returned as a conflict for the person to choose.
 * - Without a common base the newer record wins per field.
 */
export function mergeRecord(base: Obj | null, local: Obj, remote: Obj): { merged: Obj; conflicts: FieldConflict[] } {
  const merged: Obj = {}
  const conflicts: FieldConflict[] = []
  const remoteNewer = String(remote.updatedAt ?? '') > String(local.updatedAt ?? '')
  // Of a password: its day to remind of is worked out again once it is unlocked. Nobody could say which is right before.
  const newerWins = (field: string) => NEWER_WINS.has(field) || (field === 'due' && 'versions' in local)

  for (const field of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (META.has(field)) continue
    const l = local[field], r = remote[field]
    if (same(l, r)) merged[field] = l
    else if (KEYED.has(field)) merged[field] = mergeKeyed(base?.[field], l, r)
    else if (SETS.has(field)) merged[field] = mergeSet(base?.[field], l, r)
    else if (!base || newerWins(field)) merged[field] = !base || (!same(l, base[field]) && !same(r, base[field])) ? (remoteNewer ? r : l) : same(l, base[field]) ? r : l
    else if (same(l, base[field])) merged[field] = r
    else if (same(r, base[field])) merged[field] = l
    else {
      const both = mergeBoth(field, base[field], l, r)
      merged[field] = both ?? l
      if (both === undefined) conflicts.push({ field, local: l, remote: r })
    }
    if (merged[field] === undefined) delete merged[field]
  }
  const newer = remoteNewer ? remote : local
  for (const field of META) if (field in newer || field in local) merged[field] = newer[field] ?? local[field]
  return { merged, conflicts }
}
