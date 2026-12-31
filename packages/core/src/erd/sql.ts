import { plainType as plain, singular } from './edit'
import { ownerOf, type Erd } from './parse'

export const DIALECTS = ['postgres', 'mysql', 'sqlite'] as const
export type Dialect = (typeof DIALECTS)[number]
export const DIALECT_NAME: Record<Dialect, string> = { postgres: 'PostgreSQL', mysql: 'MySQL', sqlite: 'SQLite' }

/** What people call a type, in each database's words. */
const TYPES: Record<string, [string, string, string]> = {}
const type = (names: string, postgres: string, mysql: string, sqlite: string) => { for (const n of names.split(' ')) TYPES[n] = [postgres, mysql, sqlite] }
type('string str', 'text', 'varchar(255)', 'text'); type('text longtext mediumtext tinytext citext', 'text', 'text', 'text'); type('varchar', 'varchar', 'varchar(255)', 'text'); type('char', 'char(1)', 'char(1)', 'text')
type('int integer int4 mediumint', 'integer', 'int', 'integer'); type('bigint int8 long', 'bigint', 'bigint', 'integer'); type('smallint int2 tinyint', 'smallint', 'smallint', 'integer')
type('serial autoincrement', 'serial', 'int auto_increment', 'integer'); type('bigserial', 'bigserial', 'bigint auto_increment', 'integer')
type('number numeric decimal', 'numeric', 'decimal(18,4)', 'numeric'); type('money', 'numeric(12,2)', 'decimal(12,2)', 'numeric'); type('float double float8', 'double precision', 'double', 'real'); type('real float4', 'real', 'float', 'real')
type('bool boolean', 'boolean', 'boolean', 'boolean'); type('date', 'date', 'date', 'date'); type('time', 'time', 'time', 'time'); type('timetz', 'timetz', 'time', 'time')
type('datetime timestamp', 'timestamp', 'datetime', 'datetime'); type('timestamptz', 'timestamptz', 'datetime', 'datetime')
type('json object', 'jsonb', 'json', 'text'); type('jsonb', 'jsonb', 'json', 'text'); type('uuid guid', 'uuid', 'char(36)', 'text'); type('blob binary bytea bytes longblob', 'bytea', 'blob', 'blob')
/** Types that take what is in their brackets along. */
const SIZED: Record<string, [string, string, string]> = { varchar: ['varchar', 'varchar', 'varchar'], string: ['varchar', 'varchar', 'varchar'], char: ['char', 'char', 'char'], decimal: ['numeric', 'decimal', 'numeric'], numeric: ['numeric', 'decimal', 'numeric'], timestamp: ['timestamp', 'datetime', 'datetime'], timestamptz: ['timestamptz', 'datetime', 'datetime'], datetime: ['timestamp', 'datetime', 'datetime'] }

interface Column { name: string; type: string; nullable: boolean; unique: boolean; /** A list of the only values it takes, where there is no type for that. */ check?: string }
interface Key { columns: string[]; table: string; targets: string[] }
interface Table { name: string; columns: Column[]; primary: string[]; keys: Key[] }

/** The statements that make the diagram's tables, and what DevFlow had to decide because the diagram doesn't say. */
export function erdSql(erd: Erd, dialect: Dialect): { sql: string; notes: string[] } {
  const notes: string[] = [], note = (s: string) => { if (!notes.includes(s)) notes.push(s) }
  const at = DIALECTS.indexOf(dialect)
  const q = (n: string) => (dialect === 'mysql' ? `\`${n.replace(/`/g, '``')}\`` : `"${n.replace(/"/g, '""')}"`)
  const qt = (n: string) => (dialect === 'postgres' && n.includes('.') ? n.split('.').map(q).join('.') : q(n))
  const list = (names: string[]) => names.map(q).join(', ')

  const typeOf = (written: string, where: string, name: string): { type: string; check?: string } => {
    const raw = written.trim(), low = raw.toLowerCase()
    if (!raw) { note(`${where} has no type: text is used.`); return { type: TYPES.string[at] } }
    const array = /(\[\])+$/.exec(low)
    if (array) {
      if (dialect === 'postgres') return { type: typeOf(raw.slice(0, -array[0].length), where, name).type + array[0] }
      note(`${where} is a list (${raw}): kept as JSON.`)
      return { type: TYPES.json[at] }
    }
    const m = /^([\w ]+?)\s*(?:\((.*)\))?$/.exec(low), base = m?.[1] ?? '', inside = m?.[2]
    if (base === 'enum' && inside !== undefined) {
      const values = raw.slice(raw.indexOf('(') + 1, raw.lastIndexOf(')')).split(',').map(v => `'${v.trim().replace(/^'|'$/g, '').replace(/'/g, "''")}'`).join(', ')
      return dialect === 'mysql' ? { type: `enum(${values})` } : { type: 'text', check: `${q(name)} IN (${values})` }
    }
    if (inside !== undefined && Object.hasOwn(SIZED, base) && /^[\d\s,]+$/.test(inside)) return { type: `${SIZED[base][at]}(${inside.replace(/\s/g, '')})` }
    if (Object.hasOwn(TYPES, base)) { if (base === 'number') note(`“number” is written as ${TYPES.number[at]}. Say int or decimal(10,2) to choose.`); return { type: TYPES[base][at] } }
    // A type of the database's own. It goes in as it is, unless it couldn't be a type at all.
    if (!/^[\w .(),']+$/.test(raw)) { note(`${where}: “${raw}” isn’t a type: text is used.`); return { type: TYPES.string[at] } }
    note(`${where}: ${DIALECT_NAME[dialect]} has to know the type “${raw}”.`)
    return { type: raw }
  }

  const tables = erd.tables.map((t): Table => ({
    name: t.name, primary: t.columns.filter(c => c.pk).map(c => c.name), keys: [],
    // Its own type is looked up below: one without a type takes that of what it points at.
    columns: t.columns.map(c => ({ name: c.name, type: '', nullable: c.nullable && !c.pk, unique: c.unique })),
  }))
  const byName = new Map(tables.map(t => [t.name, t]))
  const written = (table: string, column: string) => erd.byName.get(table)?.columns.find(c => c.name === column)?.type ?? ''
  const wanted = new Map<Column, string>()
  for (const t of tables) for (const c of t.columns) wanted.set(c, written(t.name, c.name))

  /** The column others may point at: a table's key. One without a key gets one. */
  const keyOf = (t: Table): string => {
    if (t.primary.length === 1) return t.primary[0]
    if (!t.primary.length) {
      const id = t.columns.find(c => c.name.toLowerCase() === 'id')
      if (id) { note(`“${t.name}” has no pk: ${id.name} is made its key.`) } else { t.columns.unshift({ name: 'id', type: '', nullable: false, unique: false }); wanted.set(t.columns[0], 'int'); note(`“${t.name}” has no pk: a column id is added.`) }
      const key = id ?? t.columns[0]
      key.nullable = false
      t.primary = [key.name]
      return key.name
    }
    return t.primary[0]
  }
  const pointed = (t: Table, column: string) => {
    if (t.primary.length === 1 && t.primary[0] === column) return
    const c = t.columns.find(x => x.name === column)!
    if (!t.primary.length) { t.primary = [column]; c.nullable = false; note(`“${t.name}” has no pk: ${column} is made its key, since others point at it.`) }
    else if (!c.unique) { c.unique = true; note(`${t.name}.${column} is made unique, since others point at it.`) }
  }

  const joins: [Table, Table][] = [], simple = erd.relations.filter(r => r.kind !== '<>')
  for (const r of erd.relations) if (r.kind === '<>') joins.push([byName.get(r.left.table)!, byName.get(r.right.table)!])
  // Several relations between two tables that together make up the other one's key are one key of several columns.
  const groups = new Map<string, { owner: Table; target: Table; pairs: [string | null, string | null][]; one: boolean }>()
  simple.forEach((r, n) => {
    const { owner, target } = ownerOf(erd, r), key = `${owner.table}\u0000${target.table}`, there = groups.get(key)
    const primary = byName.get(target.table)!.primary, pair: [string | null, string | null] = [owner.column, target.column]
    if (there && primary.length > 1 && target.column && primary.includes(target.column) && !there.pairs.some(p => p[1] === target.column)) there.pairs.push(pair)
    else groups.set(there ? `${key}\u0000${n}` : key, { owner: byName.get(owner.table)!, target: byName.get(target.table)!, pairs: [pair], one: r.kind === '-' })
  })
  for (const { owner, target, pairs, one } of groups.values()) {
    if (pairs.length > 1 && pairs.length === target.primary.length && pairs.every(p => p[0])) {
      owner.keys.push({ columns: pairs.map(p => p[0]!), table: target.name, targets: pairs.map(p => p[1]!) })
      continue
    }
    for (const [from, to] of pairs) {
      const goal = to ?? keyOf(target)
      pointed(target, goal)
      let column = from
      if (!column) {
        column = `${singular(target.name)}_${goal}`
        if (!owner.columns.some(c => c.name === column)) { const c = { name: column, type: '', nullable: false, unique: false }; owner.columns.push(c); note(`“${owner.name}” gets a column ${column}, to point at “${target.name}”.`) }
      }
      const c = owner.columns.find(x => x.name === column)!
      if (!wanted.get(c)) wanted.set(c, plain(wanted.get(target.columns.find(x => x.name === goal)!) ?? ''))
      if (one && !(owner.primary.length === 1 && owner.primary[0] === column)) c.unique = true
      if (!owner.keys.some(k => k.columns.length === 1 && k.columns[0] === column && k.table === target.name && k.targets[0] === goal)) owner.keys.push({ columns: [column], table: target.name, targets: [goal] })
    }
  }
  for (const [a, b] of joins) {
    let name = `${a.name}_${b.name.split('.').at(-1)}`
    for (let n = 2; byName.has(name); n++) name = `${a.name}_${b.name.split('.').at(-1)}_${n}`
    const made: Table = { name, columns: [], primary: [], keys: [] }
    for (const t of [a, b]) {
      const goal = keyOf(t)
      if (t.primary.length > 1) pointed(t, goal)
      let column = `${singular(t.name)}_${goal}`
      if (made.columns.some(c => c.name === column)) column = `other_${column}`
      const c = { name: column, type: '', nullable: false, unique: false }
      made.columns.push(c)
      wanted.set(c, plain(wanted.get(t.columns.find(x => x.name === goal)!) ?? ''))
      made.primary.push(column)
      made.keys.push({ columns: [column], table: t.name, targets: [goal] })
    }
    tables.push(made)
    byName.set(name, made)
    note(`“${name}” is added: many to many needs a table between the two.`)
  }

  for (const t of tables) {
    if (!t.columns.length) { t.columns.push({ name: 'id', type: '', nullable: false, unique: false }); wanted.set(t.columns[0], 'int'); t.primary = ['id']; note(`“${t.name}” has no columns: it gets an id.`) }
    for (const c of t.columns) {
      Object.assign(c, typeOf(wanted.get(c) ?? '', `${t.name}.${c.name}`, c.name))
      // MySQL can't use a text of any length as a key.
      const key = c.unique || t.primary.includes(c.name) || t.keys.some(k => k.columns.includes(c.name))
      if (dialect === 'mysql' && key && c.type === 'text') { c.type = 'varchar(255)'; note(`${t.name}.${c.name} is varchar(255): MySQL can’t use a text as a key.`) }
    }
  }
  const comparable = (s: string) => s.replace(/ auto_increment$/, '').replace(/^serial$/, 'integer').replace(/^bigserial$/, 'bigint').replace(/^varchar\(\d+\)$|^text$|^varchar$/, 'text')
  if (dialect !== 'sqlite') for (const t of tables) for (const k of t.keys) k.columns.forEach((name, i) => {
    const a = t.columns.find(c => c.name === name)!.type, b = byName.get(k.table)!.columns.find(c => c.name === k.targets[i])!.type
    if (comparable(a) !== comparable(b)) note(`${t.name}.${name} is ${a}, but points at ${k.table}.${k.targets[i]}, which is ${b}. ${DIALECT_NAME[dialect]} wants them alike.`)
  })

  // What is pointed at comes first. In a circle somebody has to wait: those keys are added at the end.
  const order: Table[] = [], left = new Set(tables)
  while (left.size) {
    const free = [...left].filter(t => t.keys.every(k => k.table === t.name || !left.has(byName.get(k.table)!)))
    for (const t of free.length ? free : [[...left].sort((a, b) => a.keys.length - b.keys.length)[0]]) { order.push(t); left.delete(t) }
  }
  const made = new Set<string>(), later: string[] = [], out: string[] = []
  const reference = (k: Key) => `FOREIGN KEY (${list(k.columns)}) REFERENCES ${qt(k.table)} (${list(k.targets)})`
  if (dialect === 'postgres') for (const s of new Set(tables.filter(t => t.name.includes('.')).map(t => t.name.split('.')[0]))) out.push(`CREATE SCHEMA IF NOT EXISTS ${q(s)};`)
  for (const t of order) {
    made.add(t.name)
    const rows = t.columns.map(c => `${q(c.name)} ${c.type}${c.nullable ? '' : ' NOT NULL'}${c.unique && !(t.primary.length === 1 && t.primary[0] === c.name) ? ' UNIQUE' : ''}${c.check ? ` CHECK (${c.check})` : ''}`)
    if (t.primary.length) rows.push(`PRIMARY KEY (${list(t.primary)})`)
    for (const k of t.keys) if (dialect === 'sqlite' || made.has(k.table)) rows.push(reference(k)); else later.push(`ALTER TABLE ${qt(t.name)} ADD ${reference(k)};`)
    out.push(`CREATE TABLE ${qt(t.name)} (\n${rows.map(r => `  ${r}`).join(',\n')}\n);`)
  }
  return { sql: [...out, ...later].join('\n\n') + (out.length ? '\n' : ''), notes }
}
