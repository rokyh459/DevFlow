import { diffArrays, structuredPatch } from 'diff'
import { diff3Merge } from 'node-diff3'

/* Two changed versions of one text, put together line by line against the version both came from, as git does. */

/** Lines the two agree on, or that only one of them changed; or a place both changed, each in its own way. */
export type Piece = { lines: string[] } | { base: string[]; mine: string[]; theirs: string[] }

export function mergePieces(base: string, mine: string, theirs: string): Piece[] {
  const [b, m, t] = [base, mine, theirs].map(s => s.split('\n'))
  return diff3Merge(m, b, t, { excludeFalseConflicts: true })
    .map(p => (p.conflict ? { base: p.conflict.o, mine: p.conflict.a, theirs: p.conflict.b } : { lines: p.ok ?? [] }))
}

/** Two texts nobody knows the origin of: every place where they differ is one to choose at. */
export function comparePieces(mine: string, theirs: string): Piece[] {
  const out: Piece[] = []
  let open: { base: string[]; mine: string[]; theirs: string[] } | null = null
  for (const part of diffArrays(mine.split('\n'), theirs.split('\n'))) {
    if (!part.added && !part.removed) { open = null; out.push({ lines: part.value }); continue }
    if (!open) out.push(open = { base: [], mine: [], theirs: [] })
    open[part.removed ? 'mine' : 'theirs'].push(...part.value)
  }
  return out
}

/** Both changes in one text. Null when they changed the same lines: a person has to choose. */
export function mergeText(base: string, mine: string, theirs: string): string | null {
  const lines: string[] = []
  for (const p of mergePieces(base, mine, theirs)) {
    if (!('lines' in p)) return null
    lines.push(...p.lines)
  }
  return lines.join('\n')
}

/** What changed from one text to the other, as the unified diff the diff view reads, with how many lines came and went. */
export function patchOf(before: string, after: string) {
  const { hunks } = structuredPatch('', '', before, after, '', '', { context: 3 })
  const lines = hunks.flatMap(h => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines])
  const count = (sign: string) => hunks.reduce((n, h) => n + h.lines.filter(l => l[0] === sign).length, 0)
  return { patch: lines.join('\n'), additions: count('+'), deletions: count('-') }
}
