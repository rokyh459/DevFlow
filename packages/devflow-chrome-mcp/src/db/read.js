import { using, homeDb, dialectOf, isPg, rowsOf, num, tableRef, q } from './pool.js'
import { structure as sqliteStructure } from './sqlite.js'
import { whereSql } from './where.js'

const MAX_ROWS = 1000
const MAX_CELL = 20_000
const EXPORT_ROWS = 100_000

/** What only reads: servers, databases, tables, rows and a person's own SQL. */
export const reading = {
  async test({ server }) {
    return using(server, homeDb(server), async conn => ({ version: conn.version }))
  },

  async documents(message) {
    return using(message.server, null, conn => conn.documents(message))
  },

  async databases({ server }) {
    if (server.engine === 'mongodb') return using(server, null, conn => conn.databases())
    if (server.engine === 'sqlite') {
      await using(server, null, () => {})
      return { databases: [{ name: 'main', size: null, tables: null, encoding: null, system: false }] }
    }
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rows = await rowsOf(server, homeDb(server), `SELECT datname, CASE WHEN has_database_privilege(datname, 'CONNECT') THEN pg_database_size(datname) END, pg_encoding_to_char(encoding)
        FROM pg_database WHERE datallowconn ORDER BY datname`)
      return { databases: rows.map(([name, size, encoding]) => ({ name, size: num(size), tables: null, encoding, system: d.system.includes(name) })) }
    }
    const rows = await rowsOf(server, null, `SELECT s.SCHEMA_NAME, COUNT(t.TABLE_NAME), SUM(t.DATA_LENGTH + t.INDEX_LENGTH), s.DEFAULT_CHARACTER_SET_NAME
      FROM information_schema.SCHEMATA s LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = s.SCHEMA_NAME GROUP BY s.SCHEMA_NAME, s.DEFAULT_CHARACTER_SET_NAME ORDER BY s.SCHEMA_NAME`)
    return { databases: rows.map(([name, tables, size, encoding]) => ({ name, size: num(size), tables: num(tables), encoding, system: d.system.includes(name.toLowerCase()) })) }
  },

  async tables({ server, database }) {
    if (server.engine === 'mongodb') return using(server, null, conn => conn.tables(database))
    if (server.engine === 'sqlite') {
      const rows = await rowsOf(server, database, "SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*' ORDER BY name")
      return { tables: rows.map(([name, kind]) => ({ name, kind, schema: null, rows: null, size: null, comment: '' })) }
    }
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rows = await rowsOf(server, database, `SELECT n.nspname, c.relname, c.relkind, c.reltuples::bigint, pg_total_relation_size(c.oid), obj_description(c.oid, 'pg_class')
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r','v','m','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
        ORDER BY n.nspname <> 'public', n.nspname, c.relname`)
      const KIND = { r: 'table', p: 'table', f: 'table', v: 'view', m: 'view' }
      return { tables: rows.map(([schema, name, kind, rows, size, comment]) => ({ schema, name, kind: KIND[kind], rows: num(rows) < 0 ? null : num(rows), size: num(size), comment: comment ?? '' })) }
    }
    const rows = await rowsOf(server, null, `SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH, ENGINE, TABLE_COMMENT
      FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${d.value(database)} ORDER BY TABLE_NAME`)
    return { tables: rows.map(([name, type, rows, size, engine, comment]) => ({ schema: null, name, kind: /VIEW/.test(type) ? 'view' : 'table', rows: num(rows), size: num(size), engine, comment: comment ?? '' })) }
  },

  async structure({ server, database, schema, table }) {
    if (server.engine === 'sqlite') return sqliteStructure(sql => rowsOf(server, database, sql), table)
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rel = d.value(tableRef(server, database, schema, table))
      const columns = await rowsOf(server, database, `SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, pg_get_expr(ad.adbin, ad.adrelid),
          EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY(i.indkey)), col_description(a.attrelid, a.attnum), a.attidentity <> ''
        FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
        WHERE a.attrelid = ${rel}::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`)
      const indexes = await rowsOf(server, database, `SELECT c.relname, i.indisunique, i.indisprimary, pg_get_indexdef(i.indexrelid)
        FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = ${rel}::regclass ORDER BY i.indisprimary DESC, c.relname`)
      const constraint = new Set((await rowsOf(server, database, `SELECT conname FROM pg_constraint WHERE conrelid = ${rel}::regclass AND contype IN ('u','x')`)).map(r => r[0]))
      return {
        columns: columns.map(([name, type, nullable, def, primary, comment, identity]) => ({ name, type, nullable: nullable === 't', default: def, primary: primary === 't', auto: identity === 't' || /^nextval\(/.test(def ?? ''), comment: comment ?? '' })),
        indexes: indexes.map(([name, unique, primary, definition]) => ({ name, unique: unique === 't', primary: primary === 't', constraint: constraint.has(name), definition })),
      }
    }
    const where = `TABLE_SCHEMA = ${d.value(database)} AND TABLE_NAME = ${d.value(table)}`
    const columns = await rowsOf(server, null, `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA, COLUMN_COMMENT FROM information_schema.COLUMNS WHERE ${where} ORDER BY ORDINAL_POSITION`)
    const indexes = await rowsOf(server, null, `SELECT INDEX_NAME, MIN(NON_UNIQUE), GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ', ') FROM information_schema.STATISTICS WHERE ${where} GROUP BY INDEX_NAME ORDER BY INDEX_NAME <> 'PRIMARY', INDEX_NAME`)
    // MySQL gives a default as its bare value and MariaDB as SQL; the page shows SQL, and changes a column with it.
    const maria = /mariadb/i.test(await using(server, null, conn => conn.version))
    const asSql = (def, extra) => (def === null || (maria && def === 'NULL') ? null : maria || /DEFAULT_GENERATED/i.test(extra) || /^(CURRENT_TIMESTAMP|NOW\(|-?\d+(\.\d+)?$|b')/i.test(def) ? def : d.value(def))
    return {
      columns: columns.map(([name, type, nullable, def, key, extra, comment]) => ({ name, type, nullable: nullable === 'YES', default: asSql(def, extra ?? ''), primary: key === 'PRI', auto: /auto_increment/i.test(extra ?? ''), comment: comment ?? '' })),
      indexes: indexes.map(([name, nonUnique, cols]) => ({ name, unique: nonUnique === '0', primary: name === 'PRIMARY', definition: cols })),
    }
  },

  /** A page of a table's rows, its column types, and how many rows there are (counted, or the server's estimate on big tables). */
  async rows({ server, database, schema, table, limit = 200, offset = 0, sort, estimate, filters = [], whole }) {
    const d = dialectOf(server.engine)
    const ref = tableRef(server, database, schema, table)
    const order = sort?.column ? ` ORDER BY ${d.name(sort.column)} ${sort.direction === 'desc' ? 'DESC' : 'ASC'}` : ''
    const where = whereSql(server.engine, d, filters)
    const size = Math.max(1, Math.min(whole ? EXPORT_ROWS : MAX_ROWS, Number(limit) || 200))
    const [result] = await q(server, homeDb(server, database), `SELECT * FROM ${ref}${where}${order} LIMIT ${size} OFFSET ${Math.max(0, Number(offset) || 0)}`, size)
    let total = null, approximate = false
    if (where || estimate === null || estimate === undefined || estimate < 500_000) {
      total = num((await rowsOf(server, homeDb(server, database), `SELECT COUNT(*) FROM ${ref}${where}`))[0]?.[0])
    } else { total = estimate; approximate = true }
    const cut = []
    const rows = result.rows.map((row, r) => row.map((v, c) => {
      if (!whole && v !== null && v.length > MAX_CELL) { cut.push([r, c]); return `${v.slice(0, MAX_CELL)}…` }
      return v
    }))
    return { columns: result.columns, rows, total, approximate, cut }
  },

  /** What a person types in the SQL tab: every statement's result, in order. */
  async query({ server, database, sql, maxRows = MAX_ROWS }) {
    const started = Date.now()
    try {
      const results = await q(server, homeDb(server, database), String(sql), Math.min(EXPORT_ROWS, maxRows))
      return { results, ms: Date.now() - started }
    } catch (error) {
      return { results: error.results ?? [], ms: Date.now() - started, error: { message: error.message, code: error.code ?? null, position: error.position ?? null } }
    }
  },
}
