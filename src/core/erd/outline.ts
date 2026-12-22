import type { Doc } from '../model/schemas'
import { openPath } from '../model/links'
import { writeName, writeRelation, writeTable } from './edit'
import { parseErd, type Erd, type ErdTable } from './parse'

/** What says whether a diagram was changed since it was read. */
export function erdRev(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** Characters a diagram may have to be given whole when nobody asked for less. */
export const ERD_BIG = 6000

export type ErdDetail = 'names' | 'keys' | 'all'
/** The columns that tie tables together: keys, and whatever a relation names. */
export function keyColumns(erd: Erd, t: ErdTable) {
  const tied = new Set(erd.relations.flatMap(r => [r.left, r.right]).filter(e => e.table === t.name).map(e => e.column))
  return t.columns.filter(c => c.pk || c.fk || tied.has(c.name))
}

/** A diagram for an agent, as much of it as was asked for. `only`: these tables, and the relations of theirs. */
export function erdOutline(text: string, detail: ErdDetail, only?: string[]): string {
  if (detail === 'all' && !only) return text.trim()
  const erd = parseErd(text), some = only && new Set(only), tables = erd.tables.filter(t => !some || some.has(t.name))
  const relations = erd.relations.filter(r => !some || some.has(r.left.table) || some.has(r.right.table))
  const say = (r: (typeof relations)[number]) => (detail === 'names' ? `${writeName(r.left.table)} ${r.kind} ${writeName(r.right.table)}` : writeRelation(r.left, r.kind, r.right))
  const list = detail === 'names' ? [tables.map(t => `${writeName(t.name)}(${t.columns.length})`).join(', ')]
    : tables.map(t => (detail === 'all' && !t.implied ? text.slice(t.at.from, t.at.to) : writeTable(t.name, detail === 'all' ? t.columns : keyColumns(erd, t), t.color)))
  return [...list, [...new Set(relations.map(say))].join('\n')].filter(Boolean).join('\n')
}

/** A task that makes one of the diagram's tables. */
export function tableTask(erd: Erd, t: ErdTable, doc: Pick<Doc, 'id' | 'title'>) {
  const code = (s: string) => `\`${s.replace(/`/g, "'")}\``
  const words = (c: ErdTable['columns'][number]) => [c.type && code(c.type), c.pk && 'key', c.unique && 'unique', c.nullable && 'may be empty'].filter(Boolean).join(', ')
  const relations = erd.relations.filter(r => r.left.table === t.name || r.right.table === t.name).map(r => `- ${code(writeRelation(r.left, r.kind, r.right))}`)
  return {
    title: `Create the ${t.name} table`,
    description: [
      `From the diagram [${doc.title.replace(/[[\]]/g, '')}](${openPath('doc', doc.id)}).`,
      t.columns.length ? `**Columns**\n\n${t.columns.map(c => { const w = words(c); return `- ${code(c.name)}${w ? `: ${w}` : ''}` }).join('\n')}` : '',
      relations.length ? `**Relations**\n\n${relations.join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  }
}

/** What a new diagram starts with: small, and it shows every part of the syntax. */
export const ERD_STARTER = `// A table: its name, then its columns. pk is the key, null may be empty.
users [color: blue] {
  id uuid pk
  email string unique
  name string null
  created_at timestamp
}

projects [color: violet] {
  id uuid pk
  owner_id uuid fk
  title string
}

// Relations:  >  many to one   <  one to many   -  one to one   <>  many to many
projects.owner_id > users.id
`
