import { diff3Merge } from 'node-diff3'

/* Two changed versions of one text, put together line by line against the version both came from, as git does. */

/** Lines the two agree on, or that only one of them changed; or a place both changed, each in its own way. */
export type Piece = { lines: string[] } | { base: string[]; mine: string[]; theirs: string[] }

export function mergePieces(base: string, mine: string, theirs: string): Piece[] {
  const [b, m, t] = [base, mine, theirs].map(s => s.split('\n'))
  return diff3Merge(m, b, t, { excludeFalseConflicts: true })
    .map(p => (p.conflict ? { base: p.conflict.o, mine: p.conflict.a, theirs: p.conflict.b } : { lines: p.ok ?? [] }))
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
