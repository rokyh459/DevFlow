import Dexie from 'dexie'
import { db } from './db'

const counts = new Map<string, number>()
// Also what another tab or the worker writes: Dexie tells them all.
Dexie.on('storagemutated', ((parts: Record<string, unknown>) => {
  const tables = new Set(Object.keys(parts).map(p => /^idb:\/\/(.+\/[^/]+)\/[^/]*$/.exec(p)?.[1]).filter(t => t !== undefined))
  for (const t of tables) counts.set(t, (counts.get(t) ?? 0) + 1)
}) as never)

/** Another text after each change to one of these tables, so what was worked out from them can be kept until then. */
export const versionOfTables = (...tables: string[]) => [db.name, ...tables.map(t => counts.get(`${db.name}/${t}`) ?? 0)].join(':')
