import type { DbColumn } from '@devflow/core/databases/client'

/** What the pages read and write as text: files of rows, MongoDB's JSON, Redis commands. */

/* ── Rows as files ── */

/** A result as CSV, for the download button. */
export function csvOf(columns: DbColumn[], rows: (string | null)[][]) {
  const cell = (v: string | null) => (v === null ? '' : /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [columns.map(c => cell(c.name)).join(','), ...rows.map(r => r.map(cell).join(','))].join('\r\n')
}

/** Rows as JSON: numbers and true/false as themselves, a JSON column as what it holds. */
export function jsonOf(columns: DbColumn[], rows: (string | null)[][]) {
  const read = (v: string | null, type: DbColumn['type']) => {
    if (v === null) return null
    if (type === 'number') return Number.isSafeInteger(Number(v)) || (/\./.test(v) && v.length < 16) ? Number(v) : v
    if (type === 'bool') return v === 't' || v === '1' || v === 'true'
    if (type === 'json') { try { return JSON.parse(v) } catch { return v } }
    return v
  }
  return JSON.stringify(rows.map(r => Object.fromEntries(columns.map((c, i) => [c.name, read(r[i], c.type)]))), null, 2)
}
/** Rows as INSERT statements, a few hundred to each. */
export function insertsOf(into: string, columns: DbColumn[], rows: (string | null)[][], name: (n: string) => string, backslash: boolean) {
  const value = (v: string | null) => (v === null ? 'NULL' : `'${(backslash ? v.replace(/\\/g, '\\\\') : v).replace(/'/g, "''")}'`)
  const out: string[] = []
  for (let i = 0; i < rows.length; i += 200) out.push(`INSERT INTO ${into} (${columns.map(c => name(c.name)).join(', ')}) VALUES\n${rows.slice(i, i + 200).map(r => `  (${r.map(value).join(', ')})`).join(',\n')};`)
  return `${out.join('\n\n')}\n`
}

/** A CSV or TSV file's rows. Quoted values may hold the separator, quotes and line breaks; which separator is read from the first line. */
export function parseCsv(text: string): string[][] {
  const first = text.replace(/^\uFEFF/, '')
  const line = first.slice(0, first.search(/\r?\n|$/)), by = ([',', ';', '\t'] as const).reduce((a, b) => (line.split(b).length > line.split(a).length ? b : a))
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < first.length; i++) {
    const c = first[i]
    if (quoted) { if (c !== '"') cell += c; else if (first[i + 1] === '"') { cell += '"'; i++ } else quoted = false } 
    else if (c === '"' && !cell) quoted = true
    else if (c === by) { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.length > 1 || r[0])
}

/* ── Documents ── */

/**
 * Extended JSON with what plain JSON already says written plainly: {"$numberInt": "5"} is 5 again when it is read back,
 * so nothing is lost by it. Numbers that would change type stay as they are.
 */
export function plainJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plainJson)
  if (!v || typeof v !== 'object') return v
  const o = v as Record<string, unknown>, keys = Object.keys(o)
  if (keys.length === 1) {
    if (keys[0] === '$numberInt') return Number(o.$numberInt)
    if (keys[0] === '$numberDouble' && Number.isFinite(Number(o.$numberDouble)) && !Number.isInteger(Number(o.$numberDouble))) return Number(o.$numberDouble)
    if (keys[0] === '$date' && typeof o.$date === 'object') {
      const at = Number((o.$date as { $numberLong?: string }).$numberLong)
      if (at >= 0 && at < 253_402_300_800_000) return { $date: new Date(at).toISOString() }
    }
  }
  return Object.fromEntries(keys.map(k => [k, plainJson(o[k])]))
}
/** To read, not to edit: ids, dates and numbers as they are. */
export function short(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(short)
  if (!v || typeof v !== 'object') return v
  const o = v as Record<string, unknown>, keys = Object.keys(o)
  if (keys.length === 1) {
    if (keys[0] === '$oid' || keys[0] === '$uuid') return o[keys[0]]
    if (keys[0] === '$numberInt' || keys[0] === '$numberDouble') return Number.isFinite(Number(o[keys[0]])) ? Number(o[keys[0]]) : o[keys[0]]
    if (keys[0] === '$numberLong' || keys[0] === '$numberDecimal') return Number.isSafeInteger(Number(o[keys[0]])) ? Number(o[keys[0]]) : o[keys[0]]
    if (keys[0] === '$date') return (plainJson(v) as { $date: unknown }).$date
  }
  return Object.fromEntries(keys.map(k => [k, short(o[k])]))
}

/* ── Redis ── */

/** What a search means to SCAN: words anywhere in the name, unless a pattern is written. */
export const patternOf = (find: string) => (!find.trim() ? undefined : /[*?[\]]/.test(find) ? find.trim() : `*${find.trim()}*`)
/** The command that puts one item in a key of each type; `a` is a hash's field or a sorted set's score. */
export const addCommand = (type: string, key: string, a: string, value: string): (string | number)[] =>
  type === 'hash' ? ['HSET', key, a, value] : type === 'list' ? ['RPUSH', key, value] : type === 'set' ? ['SADD', key, value] : type === 'zset' ? ['ZADD', key, a || '0', value] : type === 'stream' ? ['XADD', key, '*', a, value] : ['SET', key, value]

/** A line as redis-cli reads it: words, with quotes around ones that have spaces. */
export function words(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/"((?:\\.|[^"\\])*)"|'((?:\\'|[^'])*)'|(\S+)/g)) out.push(m[1] !== undefined ? m[1].replace(/\\(n|r|t|.)/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' }[c as string] ?? c)) : m[2] !== undefined ? m[2].replace(/\\'/g, "'") : m[3])
  return out
}
