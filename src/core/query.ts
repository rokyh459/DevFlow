import { z } from 'zod'
import { db } from '../database/db'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord, type EntityType } from './model/schemas'
import { getActiveWorkspaceId } from './session'

export const queryInput = z.object({
  type: z.enum(ENTITY_TYPES as [EntityType, ...EntityType[]]),
  where: z.record(z.string(), z.unknown()).optional()
    .describe('Exact-match filters, e.g. {"status":"Todo","projectId":"01J…"}. An array value matches any of its items.'),
  search: z.string().optional().describe('Case-insensitive text search over title/name, description and content'),
  includeDeleted: z.boolean().optional().describe('Include records in Trash'),
  sort: z.string().optional().describe('Field to sort by; prefix with - for descending, e.g. "-updatedAt"'),
  limit: z.number().int().positive().max(1000).optional(),
  workspaceId: z.string().optional(),
})
export type QueryInput = z.infer<typeof queryInput>

const matches = (value: unknown, expected: unknown): boolean => {
  if (Array.isArray(expected)) return expected.some(e => matches(value, e))
  if (Array.isArray(value)) return value.includes(expected)
  return value === expected
}

export async function query(raw: QueryInput): Promise<EntityRecord[]> {
  const q = queryInput.parse(raw)
  const workspaceId = q.workspaceId ?? (await getActiveWorkspaceId())
  const term = q.search?.toLowerCase()
  let rows = await db.table<EntityRecord>(ENTITY_META[q.type].table).where('workspaceId').equals(workspaceId).toArray()
  rows = rows.filter(row => {
    const r = row as Record<string, any>
    if (!q.includeDeleted && r.deletedAt) return false
    for (const [k, v] of Object.entries(q.where ?? {})) if (!matches(r[k], v)) return false
    if (term) {
      const hay = [r.title, r.name, r.fullName, r.description, r.content, r.body, r.note].filter(Boolean).join(' ').toLowerCase()
      if (!hay.includes(term)) return false
    }
    return true
  })
  const sort = q.sort ?? '-updatedAt'
  const desc = sort.startsWith('-')
  const field = sort.replace(/^-/, '')
  rows.sort((a, b) => {
    const av = (a as any)[field] ?? ''
    const bv = (b as any)[field] ?? ''
    return (av < bv ? -1 : av > bv ? 1 : 0) * (desc ? -1 : 1)
  })
  return q.limit ? rows.slice(0, q.limit) : rows
}
