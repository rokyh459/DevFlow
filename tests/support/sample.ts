import { ENTITY_SCHEMAS, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'

const NOW = '2026-01-02T03:04:05.000Z'
/** The least a record of a kind can be: what its schema asks for and has no default. Fails when it asks for something new. */
export function sampleOf(type: EntityType, id: string): EntityRecord {
  const made: any = { id, schemaVersion: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null }
  const guesses: unknown[] = ['x', 'DF', id, NOW, '2026-01-02', '09:00', 1, true, null, [], [{}], {}]
  for (let round = 0; round < 60; round++) {
    const read = ENTITY_SCHEMAS[type].safeParse(made)
    if (read.success) return read.data as EntityRecord
    const issue = read.error.issues[0], last = issue.path.at(-1) as string
    let at = made
    for (const k of issue.path.slice(0, -1)) at = at[k]
    const options = [...((issue as { values?: unknown[] }).values ?? []), ...guesses]
    const fits = options.find(v => {
      at[last] = v
      return !ENTITY_SCHEMAS[type].safeParse(made).error?.issues.some(i => i.path.join('.') === issue.path.join('.'))
    })
    if (fits === undefined) throw new Error(`No sample for ${type}: ${issue.path.join('.')} ${issue.message}`)
    at[last] = fits
  }
  throw new Error(`No sample for ${type}`)
}
