import { isPg } from './pool.js'

/** The rows a person asked for: each filter is a column, how to compare it, and a value. */
export function whereSql(engine, d, filters) {
  const parts = (filters ?? []).map(({ column, op, value }) => {
    const c = d.name(column), v = String(value ?? '')
    const text = isPg(engine) ? `${c}::text` : c
    const like = pattern => (isPg(engine) ? `${text} ILIKE ${d.value(pattern)}` : `${text} LIKE ${d.value(pattern)}`) + (engine === 'sqlite' ? " ESCAPE '\\'" : '')
    const literal = v.replace(/[\\%_]/g, x => `\\${x}`)
    switch (op) {
      case 'eq': return `${c} = ${d.value(v)}`
      case 'ne': return `(${c} <> ${d.value(v)} OR ${c} IS NULL)`
      case 'gt': case 'gte': case 'lt': case 'lte': return `${c} ${{ gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} ${numeric(engine, v) ?? d.value(v)}`
      case 'has': return like(`%${literal}%`)
      case 'starts': return like(`${literal}%`)
      case 'in': return `${c} IN (${v.split(',').map(x => d.value(x.trim())).join(', ')})`
      case 'null': return `${c} IS NULL`
      case 'set': return `${c} IS NOT NULL`
      default: throw new Error(`Unknown filter “${op}”.`)
    }
  })
  return parts.length ? ` WHERE ${parts.join(' AND ')}` : ''
}
/** SQLite sorts every text after every number, so a number has to be written as one. */
export const numeric = (engine, v) => (engine === 'sqlite' && /^-?\d+(\.\d+)?$/.test(v) ? v : null)

/** A row picked by its primary key (or, without one, by every value it showed). */
export function matchKey(d, key) {
  const names = Object.keys(key ?? {})
  if (!names.length) throw new Error('This row can’t be picked out: the table has no primary key.')
  return names.map(n => (key[n] === null ? `${d.name(n)} IS NULL` : `${d.name(n)} = ${d.value(key[n])}`)).join(' AND ')
}
