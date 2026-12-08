import { z } from 'zod'
import { db } from '../../database/db'
import { convertLegacy, isLegacyDump } from '../../database/migrateLegacy'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type EntityType } from '../model/schemas'
import { ActionError, defineAction } from './registry'

type Row = Record<string, any>

/** Records per type from a v2 export (`devflow-export`) or a v0.1 backup file. */
export function recordsFromBackup(data: unknown): Partial<Record<EntityType, Row[]>> {
  if (!data || typeof data !== 'object') throw new ActionError('This is not a DevFlow backup: expected a JSON object.')
  const d = data as Row
  if (d.format === 'devflow-export') {
    return Object.fromEntries(ENTITY_TYPES.map(t => [t, Array.isArray(d[ENTITY_META[t].table]) ? d[ENTITY_META[t].table] : []]))
  }
  if (isLegacyDump(d)) return convertLegacy(d).records
  throw new ActionError('This is not a DevFlow backup. Use a file from “Export JSON” or a v0.1 backup.')
}

defineAction({
  name: 'workspace.import',
  title: 'Import backup',
  description:
    'Import records from a DevFlow JSON export (or a v0.1 backup) into the active workspace. New records are added; '
    + 'a record that already exists is replaced only if the imported copy is newer. Nothing is deleted. Undoable.',
  input: z.object({ data: z.unknown().describe('The parsed JSON of the backup file') }),
  role: 'member',
  async run(ctx, { data }) {
    const counts = { added: 0, updated: 0, unchanged: 0, invalid: 0 }
    for (const [type, rows] of Object.entries(recordsFromBackup(data)) as [EntityType, Row[]][]) {
      for (const row of rows) {
        const parsed = ENTITY_SCHEMAS[type].safeParse({ ...row, workspaceId: ctx.workspaceId })
        if (!parsed.success) { counts.invalid++; continue }
        const record = parsed.data
        const existing = await db.entityTable(type).get(record.id)
        if (existing && existing.workspaceId !== ctx.workspaceId) { counts.invalid++; continue } // id belongs to another workspace
        if (existing && existing.updatedAt >= record.updatedAt) { counts.unchanged++; continue }
        await ctx.put(ENTITY_META[type].table, record.id, record)
        counts[existing ? 'updated' : 'added']++
      }
    }
    const parts = [`${counts.added} added`, `${counts.updated} updated`]
    if (counts.unchanged) parts.push(`${counts.unchanged} already up to date`)
    if (counts.invalid) parts.push(`${counts.invalid} skipped as invalid`)
    return { result: counts, summary: `Imported backup: ${parts.join(', ')}` }
  },
})
