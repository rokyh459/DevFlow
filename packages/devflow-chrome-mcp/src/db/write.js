import { dialectOf, tableRef, isPg, q, homeDb, using, closeDatabase } from './pool.js'
import { sqlite } from './sqlite.js'
import { matchKey } from './where.js'

/** What changes rows, tables and databases. */
export const writing = {
  async insert({ server, database, schema, table, values }) {
    const d = dialectOf(server.engine)
    const names = Object.keys(values ?? {})
    const sql = names.length
      ? `INSERT INTO ${tableRef(server, database, schema, table)} (${names.map(d.name).join(', ')}) VALUES (${names.map(n => d.value(values[n])).join(', ')})`
      : (isPg(server.engine) || d === sqlite) ? `INSERT INTO ${tableRef(server, database, schema, table)} DEFAULT VALUES` : `INSERT INTO ${tableRef(server, database, schema, table)} () VALUES ()`
    const [r] = await q(server, homeDb(server, database), sql)
    return { affected: r?.affected ?? 1, sql }
  },

  async update({ server, database, schema, table, key, values }) {
    const d = dialectOf(server.engine)
    const set = Object.keys(values ?? {})
    if (!set.length) return { affected: 0 }
    const where = matchKey(d, key)
    const sql = `UPDATE ${tableRef(server, database, schema, table)} SET ${set.map(n => `${d.name(n)} = ${d.value(values[n])}`).join(', ')} WHERE ${where}${isPg(server.engine) || d === sqlite ? '' : ' LIMIT 1'}`
    const [r] = await q(server, homeDb(server, database), sql)
    if (!r?.affected) throw new Error('No row was changed: it may have been changed or deleted meanwhile. Reload and try again.')
    return { affected: r.affected, sql }
  },

  async delete({ server, database, schema, table, keys }) {
    const d = dialectOf(server.engine)
    if (!keys?.length) return { affected: 0 }
    const sql = `DELETE FROM ${tableRef(server, database, schema, table)} WHERE ${keys.map(k => `(${matchKey(d, k)})`).join(' OR ')}`
    const [r] = await q(server, homeDb(server, database), sql)
    return { affected: r?.affected ?? 0, sql }
  },

  async createDatabase({ server, name }) {
    const d = dialectOf(server.engine)
    const sql = isPg(server.engine) ? `CREATE DATABASE ${d.name(name)}` : `CREATE DATABASE ${d.name(name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    await q(server, homeDb(server), sql)
    return { name, sql }
  },

  async dropDatabase({ server, name }) {
    if (server.engine === 'mongodb') { await using(server, null, conn => conn.manage({ database: name, action: 'dropDatabase' })); return { name } }
    const d = dialectOf(server.engine)
    closeDatabase(server, name)
    // PostgreSQL can't drop the database a connection is in: work from another.
    const from = isPg(server.engine) ? (homeDb(server) === name ? (name === 'postgres' ? 'template1' : 'postgres') : homeDb(server)) : null
    await q(server, from, `DROP DATABASE ${d.name(name)}`)
    return { name }
  },

  async dropTable({ server, database, schema, table, view }) {
    await q(server, homeDb(server, database), `DROP ${view ? 'VIEW' : 'TABLE'} ${tableRef(server, database, schema, table)}`)
    return { table }
  },

  async emptyTable({ server, database, schema, table }) {
    await q(server, homeDb(server, database), `${server.engine === 'sqlite' ? 'DELETE FROM' : 'TRUNCATE TABLE'} ${tableRef(server, database, schema, table)}`)
    return { table }
  },

  /** Many rows at once, from a file: all of them, or none when one is refused. */
  async insertMany({ server, database, schema, table, columns, rows }) {
    const d = dialectOf(server.engine)
    const into = `INSERT INTO ${tableRef(server, database, schema, table)} (${columns.map(d.name).join(', ')}) VALUES `
    return using(server, homeDb(server, database), async conn => {
      await conn.query('BEGIN', {})
      let at = 0
      try {
        for (; at < rows.length; at += 200) await conn.query(into + rows.slice(at, at + 200).map(r => `(${r.map(d.value).join(', ')})`).join(', '), {})
        await conn.query('COMMIT', {})
      } catch (error) { await conn.query('ROLLBACK', {}).catch(() => {}); throw new Error(`Nothing was imported. Around row ${(at + 1).toLocaleString('en')}: ${error.message}`) }
      return { affected: rows.length }
    })
  },
}
