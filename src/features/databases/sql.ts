import type { DbServer, TableRef } from '../../core/databases/client'

/** Small things the SQL pages share. */
export const isPg = (s: DbServer) => s.engine === 'postgres'
export const tableName = (t: { schema: string | null; name: string }) => (t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)
/** A name as this engine quotes it. */
export const quoteName = (s: DbServer) => (n: string) => (isPg(s) || s.engine === 'sqlite' ? `"${n.replace(/"/g, '""')}"` : `\`${n.replace(/`/g, '``')}\``)
export const quote = (s: DbServer, t: TableRef) => { const q = quoteName(s); return `${isPg(s) && t.schema && t.schema !== 'public' ? `${q(t.schema)}.` : ''}${q(t.table)}` }

export const sqlKey = (server: DbServer, database: string | null) => `devflow-sql:${server.id}:${database ?? ''}`
export interface Ran { sql: string; at: string; ms: number; ok: boolean }
export interface Kept { name: string; sql: string }
const read = <T,>(key: string): T[] => { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const historyKey = (s: DbServer, d: string) => `devflow-sql-history:${s.id}:${d}`, keptKey = (s: DbServer) => `devflow-sql-kept:${s.id}`
export const history = (s: DbServer, d: string) => read<Ran>(historyKey(s, d))
/** A statement that sets a password: not written down. */
export const holdsSecret = (sql: string) => /\bidentified\s+(by|with)\b|\bpassword\s*[=(]?\s*['"]|\bset\s+password\b/i.test(sql)
/** The last 100 statements run in a database, the same one again moved to the top. */
export const remember = (s: DbServer, d: string, ran: Ran) => holdsSecret(ran.sql) ? undefined : localStorage.setItem(historyKey(s, d), JSON.stringify([{ ...ran, sql: ran.sql.slice(0, 20_000) }, ...history(s, d).filter(h => h.sql !== ran.sql)].slice(0, 100)))
export const keptQueries = (s: DbServer) => read<Kept>(keptKey(s))
export const keepQuery = (s: DbServer, q: Kept) => localStorage.setItem(keptKey(s), JSON.stringify([...keptQueries(s).filter(k => k.name !== q.name), q].sort((a, b) => a.name.localeCompare(b.name))))
export const dropQuery = (s: DbServer, name: string) => localStorage.setItem(keptKey(s), JSON.stringify(keptQueries(s).filter(k => k.name !== name)))
