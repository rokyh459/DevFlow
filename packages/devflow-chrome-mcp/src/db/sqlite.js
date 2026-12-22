import { statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

const name = s => '"' + String(s).replaceAll('"', '""') + '"'
const value = s => {
  if (s === null) return 'NULL'
  if (String(s).includes('\0')) throw new Error('Use a SQL expression for values containing a zero byte.')
  return "'" + String(s).replaceAll("'", "''") + "'"
}
const cell = v => v === null ? null : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : String(v)

async function connect({ host, readOnly }) {
  const { DatabaseSync } = await import('node:sqlite').catch(() => { throw new Error('SQLite needs Node.js 22.13 or newer. Update Node and reinstall the helper.') })
  if (!isAbsolute(host) || !statSync(host).isFile()) throw new Error('Enter the full path to an existing SQLite file.')
  const db = new DatabaseSync(host, { readOnly: !!readOnly })
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF')
    db.prepare('SELECT count(*) FROM sqlite_schema').get()
    return {
      version: db.prepare('SELECT sqlite_version() AS version').get().version,
      close: () => db.close(),
      async query(sql, { maxRows = 1000 }) {
        const stmt = db.prepare(sql)
        if (sql.slice(stmt.sourceSQL.length).trim()) throw new Error('Run one SQLite statement at a time.')
        stmt.setReadBigInts(true)
        const command = sql.trim().split(/\s+/)[0].toUpperCase()
        const columns = stmt.columns().map(c => ({ name: c.name, type: /INT|REAL|NUM|FLOAT|DOUBLE/i.test(c.type) ? 'number' : /BLOB/i.test(c.type) ? 'binary' : 'text' }))
        if (!columns.length) {
          const result = stmt.run()
          return [{ command, columns, rows: null, affected: Number(result.changes) }]
        }
        const rows = []
        stmt.setReturnArrays?.(true)
        for (const row of stmt.iterate()) {
          if (rows.length === maxRows) return [{ command, columns, rows, truncated: true }]
          rows.push((Array.isArray(row) ? row : columns.map(c => row[c.name])).map(cell))
        }
        return [{ command, columns, rows, total: rows.length }]
      },
    }
  } catch (error) { db.close(); throw error }
}

export const sqlite = { connect, name, value }

export async function structure(rows, table) {
  const info = await rows('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(' + value(table) + ')')
  const single = info.filter(c => c[4] !== '0').length === 1
  const indexes = await rows('SELECT i.name, i."unique", i.origin, s.sql FROM pragma_index_list(' + value(table) + ') i LEFT JOIN sqlite_schema s ON s.name=i.name')
  return {
    columns: info.map(([name, type, required, def, pk]) => ({
      name, type, nullable: required === '0', default: def, primary: pk !== '0',
      auto: single && pk !== '0' && /^integer$/i.test(type), comment: '',
    })),
    indexes: indexes.map(([name, unique, origin, sql]) => ({ name, unique: unique === '1', primary: origin === 'pk', definition: sql ?? name })),
  }
}
