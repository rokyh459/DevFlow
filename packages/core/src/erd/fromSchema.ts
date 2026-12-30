import type { SchemaTable } from '../databases/client'
import { writeRelation, writeTable } from './edit'

/** A database's own words for a type, as short as people write them. */
export function shortType(type: string) {
  return type.trim()
    .replace(/^character varying/i, 'varchar').replace(/^character(?=\(|$)/i, 'char').replace(/^bpchar/i, 'char')
    .replace(/^timestamp(\(\d\))? with time zone$/i, 'timestamptz$1').replace(/^timestamp(\(\d\))? without time zone$/i, 'timestamp$1')
    .replace(/^time(\(\d\))? with time zone$/i, 'timetz$1').replace(/^time(\(\d\))? without time zone$/i, 'time$1')
    .replace(/^double precision$/i, 'double').replace(/^(tiny|small|medium|big)?int\(\d+\)/i, '$1int')
}
export const erdName = (t: { schema: string | null; name: string }) => (t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)

/** A database's tables as diagram text. `only`: the names of those wanted; relations to others are left out. */
export function erdFromSchema(tables: SchemaTable[], only?: ReadonlySet<string>): string {
  const list = tables.filter(t => !only || only.has(erdName(t))), have = new Set(list.map(erdName)), relations: string[] = []
  const written = list.map(t => {
    const primary = t.columns.filter(c => c.primary), foreign = new Set(t.foreignKeys.flatMap(f => f.columns))
    const alone = new Set(t.uniques.filter(u => u.length === 1).map(u => u[0]))
    for (const f of t.foreignKeys) {
      const to = erdName({ schema: f.schema, name: f.table })
      if (!have.has(to)) continue
      f.columns.forEach((column, i) => {
        const one = f.columns.length === 1 && (alone.has(column) || (primary.length === 1 && primary[0].name === column))
        relations.push(writeRelation({ table: erdName(t), column }, one ? '-' : '>', { table: to, column: f.targets[i] }))
      })
    }
    return writeTable(erdName(t), t.columns.map(c => ({ name: c.name, type: shortType(c.type), pk: c.primary, fk: foreign.has(c.name), unique: alone.has(c.name) && !c.primary, nullable: c.nullable && !c.primary })))
  })
  return [written.join('\n\n'), [...new Set(relations)].join('\n')].filter(Boolean).join('\n\n') + '\n'
}
