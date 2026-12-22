/**
 * What a SQL server is managed with, beside its rows: the whole schema (for the diagram and the editor's suggestions),
 * changes to tables written as SQL, users, and what is running. The functions that
 * read take `ask`, which runs one statement and gives its rows as text.
 */

const pg = engine => engine === 'postgres'
const lite = engine => engine === 'sqlite'
const list = v => (v ? String(v).split('\u0001') : [])
const RULES = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT' }

/* ── The whole schema ── */

/** Every table with its columns, keys and foreign keys, in a few queries however many tables there are. */
export async function schema(engine, ask, d, database) {
  const tables = new Map()
  const key = (s, t) => (s ? `${s}.${t}` : t)
  const add = (s, name, comment = '') => tables.set(key(s, name), { schema: s, name, comment: comment ?? '', columns: [], foreignKeys: [], uniques: [] })
  if (lite(engine)) {
    for (const [name] of await ask("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name")) add(null, name)
    for (const [t, name, type, notnull, pk] of await ask(`SELECT m.name, c.name, c.type, c."notnull", c.pk FROM sqlite_schema m, pragma_table_info(m.name) c WHERE m.type='table' AND m.name NOT GLOB 'sqlite_*' ORDER BY m.name, c.cid`)) {
      tables.get(t)?.columns.push({ name, type: type || 'any', nullable: notnull === '0' && pk === '0', primary: pk !== '0' })
    }
    for (const [t, id, target, from, to, onUpdate, onDelete] of await ask(`SELECT m.name, f.id, f."table", f."from", f."to", f.on_update, f.on_delete FROM sqlite_schema m, pragma_foreign_key_list(m.name) f WHERE m.type='table' ORDER BY m.name, f.id, f.seq`)) {
      const all = tables.get(t)?.foreignKeys
      if (!all) continue
      let fk = all.find(f => f.name === `fk_${id}`)
      if (!fk) all.push(fk = { name: `fk_${id}`, columns: [], schema: null, table: target, targets: [], onUpdate, onDelete })
      fk.columns.push(from)
      fk.targets.push(to ?? tables.get(target)?.columns.find(c => c.primary)?.name ?? 'rowid')
    }
    for (const [t, , cols] of await ask(`SELECT m.name, i.name, (SELECT group_concat(x.name, char(1)) FROM pragma_index_info(i.name) x) FROM sqlite_schema m, pragma_index_list(m.name) i WHERE m.type='table' AND i."unique"=1`)) tables.get(t)?.uniques.push(list(cols))
    return { tables: [...tables.values()] }
  }
  if (pg(engine)) {
    const user = `n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND NOT c.relispartition`
    const [rows, columns, constraints] = [
      await ask(`SELECT n.nspname, c.relname, obj_description(c.oid,'pg_class') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND ${user} ORDER BY n.nspname <> 'public', 1, 2`),
      await ask(`SELECT n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relkind IN ('r','p') AND ${user} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.oid, a.attnum`),
      await ask(`SELECT n.nspname, c.relname, k.conname, k.contype, tn.nspname, t.relname, k.confupdtype, k.confdeltype,
        (SELECT string_agg(a.attname, chr(1) ORDER BY x.i) FROM unnest(k.conkey) WITH ORDINALITY x(num, i) JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.num),
        (SELECT string_agg(a.attname, chr(1) ORDER BY x.i) FROM unnest(k.confkey) WITH ORDINALITY x(num, i) JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.num)
        FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_class t ON t.oid=k.confrelid LEFT JOIN pg_namespace tn ON tn.oid=t.relnamespace
        WHERE k.contype IN ('p','u','f') AND ${user}`),
    ]
    for (const [s, name, comment] of rows) add(s, name, comment)
    for (const [s, t, name, type, required] of columns) tables.get(key(s, t))?.columns.push({ name, type, nullable: required !== 't', primary: false })
    for (const [s, t, name, kind, ts, target, up, del, cols, targets] of constraints) {
      const table = tables.get(key(s, t))
      if (!table) continue
      if (kind === 'p') for (const c of table.columns) { if (list(cols).includes(c.name)) c.primary = true }
      if (kind === 'p' || kind === 'u') table.uniques.push(list(cols))
      else table.foreignKeys.push({ name, columns: list(cols), schema: ts, table: target, targets: list(targets), onUpdate: RULES[up], onDelete: RULES[del] })
    }
    return { tables: [...tables.values()] }
  }
  const here = `TABLE_SCHEMA = ${d.value(database)}`
  for (const [name, comment] of await ask(`SELECT TABLE_NAME, TABLE_COMMENT FROM information_schema.TABLES WHERE ${here} AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME`)) add(null, name, comment)
  for (const [t, name, type, nullable, k] of await ask(`SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY FROM information_schema.COLUMNS WHERE ${here} ORDER BY TABLE_NAME, ORDINAL_POSITION`)) tables.get(t)?.columns.push({ name, type, nullable: nullable === 'YES', primary: k === 'PRI' })
  const unique = new Map()
  for (const [t, index, column] of await ask(`SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME FROM information_schema.STATISTICS WHERE ${here} AND NON_UNIQUE=0 ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`)) { const id = `${t}\u0001${index}`; unique.set(id, [...(unique.get(id) ?? []), column]) }
  for (const [id, cols] of unique) tables.get(id.split('\u0001')[0])?.uniques.push(cols)
  for (const [t, name, column, target, to, up, del] of await ask(`SELECT k.TABLE_NAME, k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, r.UPDATE_RULE, r.DELETE_RULE
    FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME
    WHERE k.${here} AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`)) {
    const all = tables.get(t)?.foreignKeys
    if (!all) continue
    let fk = all.find(f => f.name === name)
    if (!fk) all.push(fk = { name, columns: [], schema: null, table: target, targets: [], onUpdate: up, onDelete: del })
    fk.columns.push(column); fk.targets.push(to)
  }
  return { tables: [...tables.values()] }
}

/** What else a database holds: views come with the tables; these are its code and types. */
export async function objects(engine, ask, d, database) {
  const of = (kind, rows) => rows.map(([schema, name, about, definition]) => ({ kind, schema: schema || null, name, about: about ?? '', definition: definition ?? '' }))
  if (lite(engine)) return { objects: of('trigger', await ask("SELECT NULL, name, 'on ' || tbl_name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name")) }
  if (pg(engine)) {
    const own = `n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_t%'`
    const mine = (oid, kind) => `NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.objid=${oid} AND x.classid='${kind}'::regclass AND x.deptype='e')`
    return { objects: [
      ...of('function', await ask(`SELECT n.nspname, p.proname, '(' || pg_get_function_identity_arguments(p.oid) || ')', pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE ${own} AND p.prokind IN ('f','p') AND ${mine('p.oid', 'pg_proc')} ORDER BY 1,2`)),
      ...of('trigger', await ask(`SELECT n.nspname, t.tgname, 'on ' || c.relname, pg_get_triggerdef(t.oid, true) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND ${own} ORDER BY 1,2`)),
      ...of('type', await ask(`SELECT n.nspname, t.typname, 'enum', (SELECT string_agg(e.enumlabel, E'\\n' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE t.typtype='e' AND ${own} ORDER BY 1,2`)),
      ...of('sequence', await ask(`SELECT schemaname, sequencename, 'at ' || coalesce(last_value, start_value), 'increment ' || increment_by || ', from ' || min_value || ' to ' || max_value FROM pg_sequences WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1,2`)),
      ...of('extension', await ask(`SELECT n.nspname, e.extname, e.extversion, obj_description(e.oid,'pg_extension') FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY 2`)),
    ] }
  }
  const at = d.value(database)
  return { objects: [
    ...of('function', await ask(`SELECT NULL, ROUTINE_NAME, LOWER(ROUTINE_TYPE), ROUTINE_DEFINITION FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=${at} ORDER BY ROUTINE_NAME`)),
    ...of('trigger', await ask(`SELECT NULL, TRIGGER_NAME, CONCAT('on ', EVENT_OBJECT_TABLE), CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION, '\\n', ACTION_STATEMENT) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=${at} ORDER BY TRIGGER_NAME`)),
    ...of('event', await ask(`SELECT NULL, EVENT_NAME, STATUS, EVENT_DEFINITION FROM information_schema.EVENTS WHERE EVENT_SCHEMA=${at} ORDER BY EVENT_NAME`)),
  ] }
}

/* ── Changes to tables, as SQL ── */

const need = (v, what) => { if (!String(v ?? '').trim()) throw new Error(`${what} is missing.`); return v }
const rule = v => (['CASCADE', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'NO ACTION'].includes(v) ? v : 'NO ACTION')

/** A column's definition. Its type and default are SQL a person typed; its name is quoted. */
function columnSql(engine, d, c, inline = false) {
  const type = need(c.type, `The type of “${c.name}”`)
  const identity = c.auto && pg(engine) && !/serial/i.test(type)
  return [
    d.name(need(c.name, 'The column’s name')), type, identity && 'GENERATED BY DEFAULT AS IDENTITY',
    lite(engine) && inline && c.primary && 'PRIMARY KEY', !c.nullable && !(lite(engine) && c.primary) && 'NOT NULL',
    !c.auto && String(c.default ?? '').trim() && `DEFAULT ${c.default}`, c.auto && !pg(engine) && !lite(engine) && 'AUTO_INCREMENT',
    c.comment && !pg(engine) && !lite(engine) && `COMMENT ${d.value(c.comment)}`,
  ].filter(Boolean).join(' ')
}
/** SQLite takes the bare name of a table here: a foreign key never leaves its file. */
const foreignSql = (engine, d, ref, fk) => `${fk.name ? `CONSTRAINT ${d.name(fk.name)} ` : ''}FOREIGN KEY (${need(fk.columns?.length, 'The column') && fk.columns.map(d.name).join(', ')}) REFERENCES ${lite(engine) ? d.name(need(fk.table, 'The table it points to')) : ref(fk.schema, need(fk.table, 'The table it points to'))} (${fk.targets.map(d.name).join(', ')}) ON UPDATE ${rule(fk.onUpdate)} ON DELETE ${rule(fk.onDelete)}`

/** The statements for one change; `ref(schema, table)` names a table in full. */
export function changeSql(engine, d, ref, { action, schema: s, table, ...m }) {
  const t = table ? ref(s, table) : null
  const unsupported = what => { throw new Error(`SQLite can't ${what} in place. Make a new table with the shape you want and copy the rows over.`) }
  switch (action) {
    case 'createTable': {
      if (!m.columns?.length) throw new Error('A table needs at least one column.')
      const keys = m.columns.filter(c => c.primary)
      const inline = lite(engine) && keys.length === 1
      const lines = [...m.columns.map(c => columnSql(engine, d, c, inline)), ...(keys.length && !inline ? [`PRIMARY KEY (${keys.map(c => d.name(c.name)).join(', ')})`] : []), ...(m.foreignKeys ?? []).map(f => foreignSql(engine, d, ref, f))]
      return [`CREATE TABLE ${ref(s, need(table, 'The table’s name'))} (\n  ${lines.join(',\n  ')}\n)`]
    }
    case 'renameTable': return [`ALTER TABLE ${t} RENAME TO ${pg(engine) || lite(engine) ? d.name(need(m.to, 'The new name')) : ref(s, need(m.to, 'The new name'))}`]
    case 'duplicateTable': {
      const to = ref(s, need(m.to, 'The new name'))
      const make = lite(engine) ? `CREATE TABLE ${to} AS SELECT * FROM ${t}${m.data ? '' : ' WHERE 0'}` : pg(engine) ? `CREATE TABLE ${to} (LIKE ${t} INCLUDING ALL)` : `CREATE TABLE ${to} LIKE ${t}`
      return [make, ...(m.data && !lite(engine) ? [`INSERT INTO ${to} ${pg(engine) ? 'OVERRIDING SYSTEM VALUE ' : ''}SELECT * FROM ${t}`] : [])]
    }
    case 'addColumn': return [`ALTER TABLE ${t} ADD COLUMN ${columnSql(engine, d, m.column)}`]
    case 'dropColumn': return [`ALTER TABLE ${t} DROP COLUMN ${d.name(m.name)}`]
    case 'changeColumn': {
      const { column: c, was } = m
      if (lite(engine)) {
        if (c.type !== was.type || !!c.nullable !== !!was.nullable || (c.default ?? '') !== (was.default ?? '')) unsupported('change a column’s type, default or NOT NULL')
        return c.name === was.name ? [] : [`ALTER TABLE ${t} RENAME COLUMN ${d.name(was.name)} TO ${d.name(need(c.name, 'The column’s name'))}`]
      }
      if (!pg(engine)) return [`ALTER TABLE ${t} CHANGE COLUMN ${d.name(was.name)} ${columnSql(engine, d, c)}`]
      const at = `ALTER COLUMN ${d.name(was.name)}`, parts = []
      const typed = c.type !== was.type, defaults = (c.default ?? '') !== (was.default ?? '')
      // The old default may not fit the new type, so it goes first and comes back after.
      if (typed && was.default && !was.auto) parts.push(`${at} DROP DEFAULT`)
      if (typed) parts.push(`${at} TYPE ${need(c.type, 'The type')} USING ${d.name(was.name)}::${c.type}`)
      if (!was.auto && (defaults || typed) && String(c.default ?? '').trim()) parts.push(`${at} SET DEFAULT ${c.default}`)
      else if (!was.auto && defaults && !typed) parts.push(`${at} DROP DEFAULT`)
      if (!!c.nullable !== !!was.nullable) parts.push(`${at} ${c.nullable ? 'DROP' : 'SET'} NOT NULL`)
      return [...(parts.length ? [`ALTER TABLE ${t} ${parts.join(', ')}`] : []), ...((c.comment ?? '') !== (was.comment ?? '') ? [`COMMENT ON COLUMN ${t}.${d.name(was.name)} IS ${c.comment ? d.value(c.comment) : 'NULL'}`] : []),
        ...(c.name !== was.name ? [`ALTER TABLE ${t} RENAME COLUMN ${d.name(was.name)} TO ${d.name(need(c.name, 'The column’s name'))}`] : [])]
    }
    case 'addIndex': return [`CREATE ${m.unique ? 'UNIQUE ' : ''}INDEX ${d.name(need(m.name, 'The index’s name'))} ON ${lite(engine) ? d.name(table) : t} (${need(m.columns?.length, 'The column') && m.columns.map(d.name).join(', ')})`]
    case 'dropIndex': {
      if (pg(engine) && m.constraint) return [`ALTER TABLE ${t} DROP CONSTRAINT ${d.name(m.name)}`]
      return [pg(engine) ? `DROP INDEX ${ref(s, m.name)}` : lite(engine) ? `DROP INDEX ${d.name(m.name)}` : `DROP INDEX ${d.name(m.name)} ON ${t}`]
    }
    case 'addForeignKey': if (lite(engine)) unsupported('add a foreign key'); return [`ALTER TABLE ${t} ADD ${foreignSql(engine, d, ref, { ...m, ...m.foreign })}`]
    case 'dropForeignKey': if (lite(engine)) unsupported('drop a foreign key'); return [`ALTER TABLE ${t} DROP ${pg(engine) ? 'CONSTRAINT' : 'FOREIGN KEY'} ${d.name(m.name)}`]
    case 'createView': return [`CREATE VIEW ${ref(s, need(table, 'The view’s name'))} AS\n${need(m.sql, 'The query').trim().replace(/;\s*$/, '')}`]
    case 'createSchema': return [`CREATE SCHEMA ${d.name(need(m.name, 'The schema’s name'))}`]
    case 'maintain': return lite(engine) ? [m.kind === 'analyze' ? `ANALYZE ${d.name(table)}` : 'VACUUM'] : pg(engine) ? [m.kind === 'analyze' ? `ANALYZE ${t}` : m.kind === 'reindex' ? `REINDEX TABLE ${t}` : `VACUUM (ANALYZE) ${t}`] : [`${m.kind === 'analyze' ? 'ANALYZE' : 'OPTIMIZE'} TABLE ${t}`]
    case 'dropObject': {
      const name = pg(engine) ? ref(s, m.name) : d.name(m.name)
      if (m.kind === 'trigger') return [pg(engine) ? `DROP TRIGGER ${d.name(m.name)} ON ${ref(s, m.about.replace(/^on /, ''))}` : `DROP TRIGGER ${name}`]
      if (m.kind === 'function') return [pg(engine) ? `DROP ROUTINE ${name}${m.about}` : `DROP ${m.about === 'procedure' ? 'PROCEDURE' : 'FUNCTION'} ${name}`]
      if (m.kind === 'extension') return [`DROP EXTENSION ${d.name(m.name)}`]
      if (['type', 'sequence', 'event'].includes(m.kind)) return [`DROP ${m.kind.toUpperCase()} ${name}`]
      throw new Error('That can’t be dropped here.')
    }
    default: return userSql(engine, d, action, m)
  }
}

function userSql(engine, d, action, { name, host = '%', password, database, level }) {
  if (lite(engine)) throw new Error('SQLite has no users.')
  need(name, 'The user’s name')
  const who = pg(engine) ? d.name(name) : `${d.value(name)}@${d.value(host || '%')}`
  if (action === 'createUser') return [pg(engine) ? `CREATE ROLE ${who} LOGIN PASSWORD ${d.value(need(password, 'The password'))}` : `CREATE USER ${who} IDENTIFIED BY ${d.value(need(password, 'The password'))}`]
  if (action === 'setPassword') return [`ALTER ${pg(engine) ? 'ROLE' : 'USER'} ${who} ${pg(engine) ? 'PASSWORD' : 'IDENTIFIED BY'} ${d.value(need(password, 'The password'))}`]
  if (action === 'dropUser') return [`DROP ${pg(engine) ? 'ROLE' : 'USER'} ${who}`]
  if (action === 'grant') {
    need(database, 'The database')
    if (!pg(engine)) return [`GRANT ${level === 'read' ? 'SELECT, SHOW VIEW' : level === 'write' ? 'SELECT, INSERT, UPDATE, DELETE, SHOW VIEW' : 'ALL PRIVILEGES'} ON ${d.name(database)}.* TO ${who}`]
    const rights = level === 'read' ? 'SELECT' : level === 'write' ? 'SELECT, INSERT, UPDATE, DELETE' : 'ALL PRIVILEGES'
    return [`GRANT ${level === 'all' ? 'ALL PRIVILEGES' : 'CONNECT'} ON DATABASE ${d.name(database)} TO ${who}`, `GRANT ${level === 'all' ? 'ALL' : 'USAGE'} ON SCHEMA public TO ${who}`,
      `GRANT ${rights} ON ALL TABLES IN SCHEMA public TO ${who}`, ...(level === 'read' ? [] : [`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${who}`]),
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ${rights} ON TABLES TO ${who}`]
  }
  throw new Error(`Unknown change “${action}”. Update the helper.`)
}

/* ── The server itself ── */

export async function users(engine, ask) {
  if (pg(engine)) return { users: (await ask(`SELECT rolname, rolsuper, rolcanlogin, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ORDER BY rolname`)).map(([name, su, login, db, role]) => ({ name, host: null, can: [su === 't' && 'Superuser', login === 't' && 'Sign in', db === 't' && 'Create databases', role === 't' && 'Create users'].filter(Boolean) })) }
  return { users: (await ask('SELECT User, Host, Super_priv, Create_priv, Create_user_priv FROM mysql.user ORDER BY User, Host')).map(([name, host, su, db, role]) => ({ name, host, can: [su === 'Y' && 'Superuser', db === 'Y' && 'Create databases', role === 'Y' && 'Create users'].filter(Boolean) })) }
}

export async function status(engine, ask) {
  if (pg(engine)) {
    const [facts] = await ask(`SELECT version(), extract(epoch FROM now() - pg_postmaster_start_time())::bigint, (SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend'), current_setting('max_connections'), (SELECT sum(pg_database_size(oid)) FROM pg_database WHERE datallowconn AND has_database_privilege(oid,'CONNECT')),
      (SELECT round(100.0*sum(blks_hit)/nullif(sum(blks_hit+blks_read),0),1) FROM pg_stat_database)`)
    const running = await ask(`SELECT pid, usename, datname, state, coalesce(extract(epoch FROM now() - query_start), 0)::bigint, left(query, 2000), wait_event_type FROM pg_stat_activity WHERE backend_type='client backend' AND pid <> pg_backend_pid() ORDER BY state <> 'active', query_start`)
    const settings = await ask(`SELECT name, setting || coalesce(' ' || nullif(unit, ''), ''), short_desc FROM pg_settings ORDER BY name`)
    return answer(facts, running, settings)
  }
  const get = async (what, name) => (await ask(`SHOW GLOBAL ${what} LIKE '${name}'`))[0]?.[1] ?? null
  const reads = Number(await get('STATUS', 'Innodb_buffer_pool_reads')), asked = Number(await get('STATUS', 'Innodb_buffer_pool_read_requests'))
  const [[version, size]] = await ask('SELECT VERSION(), (SELECT SUM(DATA_LENGTH+INDEX_LENGTH) FROM information_schema.TABLES)')
  const facts = [version, await get('STATUS', 'Uptime'), await get('STATUS', 'Threads_connected'), await get('VARIABLES', 'max_connections'), size, asked ? (100 * (1 - reads / asked)).toFixed(1) : null]
  const running = await ask(`SELECT ID, USER, DB, COMMAND, TIME, LEFT(INFO, 2000), STATE FROM information_schema.PROCESSLIST WHERE ID <> CONNECTION_ID() ORDER BY COMMAND='Sleep', TIME DESC`)
  return answer(facts, running, (await ask('SHOW GLOBAL VARIABLES')).map(([k, v]) => [k, v, '']))
}
const n = v => (v === null || v === undefined || v === '' ? null : Number(v))
const answer = ([version, uptime, connections, max, size, hits], running, settings) => ({
  version, uptime: n(uptime), connections: n(connections), maxConnections: n(max), size: n(size), cacheHits: n(hits),
  running: running.map(([id, user, database, state, seconds, query, wait]) => ({ id: Number(id), user, database, state: state ?? '', seconds: n(seconds) ?? 0, query: query ?? '', wait: wait ?? '' })),
  settings: settings.map(([name, value, about]) => ({ name, value, about: about ?? '' })),
})
export const killSql = (engine, id, hard) => (pg(engine) ? `SELECT pg_${hard ? 'terminate' : 'cancel'}_backend(${Number(id)})` : `KILL ${hard ? '' : 'QUERY '}${Number(id)}`)
