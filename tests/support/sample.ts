import { ENTITY_SCHEMAS, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'

const NOW = '2026-01-02T03:04:05.000Z'
/** The least a record of a kind can be: what its schema asks for and has no default. Fails when it asks for something new. */
export function sampleOf(type: EntityType, id: string): EntityRecord {
  const made: any = { id, schemaVersion: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null }
  const guesses: unknown[] = ['x', 'DF', id, NOW, '2026-01-02', '2026-01', '09:00', 1, true, null, [], [{}], {}, 'USD', 'expense', [{ amount: 1 }], ['1.x']]
  for (let round = 0; round < 60; round++) {
    const read = ENTITY_SCHEMAS[type].safeParse(made)
    if (read.success) return read.data as EntityRecord
    const issue = read.error.issues[0], last = issue.path.at(-1) as string
    let at = made
    for (const k of issue.path.slice(0, -1)) at = at[k]
    const options = [...((issue as { values?: unknown[] }).values ?? []), ...guesses]
    const path = issue.path.join('.')
    const wrong = (v: unknown, there: (p: string) => boolean) => { at[last] = v; return ENTITY_SCHEMAS[type].safeParse(made).error?.issues.some(i => there(i.path.join('.'))) }
    // One that is right all the way down, or else one whose parts can be filled in next.
    const fits = options.find(v => !wrong(v, p => p === path || p.startsWith(`${path}.`))) ?? options.find(v => !wrong(v, p => p === path))
    if (fits === undefined) throw new Error(`No sample for ${type}: ${issue.path.join('.')} ${issue.message}`)
    at[last] = fits
  }
  throw new Error(`No sample for ${type}`)
}
