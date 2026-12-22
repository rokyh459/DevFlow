import { isFlag, parseErd, type Erd, type ErdColumn, type ErdRelation, type ErdTable, type RelationKind, type Span } from './parse'

/*
 * Changes to a diagram, each as the few characters of its text that change: comments, blank lines and the order things
 * were written in stay. The editor gives them to CodeMirror, so one undo history covers the text and the canvas; agents'
 * changes are applied with `applyEdits`.
 */
export interface Edit extends Span { insert: string }

export function applyEdits(text: string, edits: Edit[]) {
  let out = '', at = 0
  for (const e of tidy(edits)) { out += text.slice(at, e.from) + e.insert; at = e.to }
  return out + text.slice(at)
}
/** In order, without those inside one before it. */
export function tidy(edits: Edit[]): Edit[] {
  const out: Edit[] = []
  for (const e of [...edits].sort((a, b) => a.from - b.from || b.to - a.to)) if (!out.length || e.from >= out.at(-1)!.to) out.push(e)
  return out
}

/** A name as the text writes it: in quotes when it has something a name can't have. */
export const writeName = (name: string) => (/^[\p{L}\p{N}_$][\p{L}\p{N}_$-]*$/u.test(name) ? name : `"${name.replace(/["\n]/g, '')}"`)
export function writeType(type: string) {
  const t = type.trim().replace(/["\n]/g, "'")
  return !t || (/^[^\s'"()[\]{}]+(\([^()\n]*\))?(\[\])*$/.test(t) && !isFlag(t) && !t.includes('//')) ? t : `"${t}"`
}
export type NewColumn = Pick<ErdColumn, 'name'> & Partial<Pick<ErdColumn, 'type' | 'pk' | 'fk' | 'unique' | 'nullable' | 'extra'>>
export const writeColumn = (c: NewColumn) => [writeName(c.name), writeType(c.type ?? ''), c.pk && 'pk', c.fk && 'fk', c.unique && 'unique', c.nullable && 'null', ...(c.extra ?? []).map(x => (/\s/.test(x) ? `"${x}"` : x))].filter(Boolean).join(' ')
export const writeTable = (name: string, columns: NewColumn[], color?: string | null) => `${writeName(name)}${color ? ` [color: ${color}]` : ''} {\n${columns.map(c => `  ${writeColumn(c)}\n`).join('')}}`
export interface EndName { table: string; column: string | null }
const writeEnd = (e: EndName) => writeName(e.table) + (e.column === null ? '' : `.${writeName(e.column)}`)
export const writeRelation = (left: EndName, kind: RelationKind, right: EndName) => `${writeEnd(left)} ${kind} ${writeEnd(right)}`

const touches = (r: ErdRelation, table: string, column?: string) => [r.left, r.right].some(e => e.table === table && (column === undefined || e.column === column))
/** What to cut so that no empty line is left behind. */
function lines(text: string, { from, to }: Span): Edit {
  let a = from, b = to
  while (a > 0 && (text[a - 1] === ' ' || text[a - 1] === '\t')) a--
  while (b < text.length && (text[b] === ' ' || text[b] === '\t' || text[b] === '\r')) b++
  const own = (a === 0 || text[a - 1] === '\n') && (b === text.length || text[b] === '\n')
  return own ? { from: b === text.length && a > 0 ? a - 1 : a, to: Math.min(text.length, b + 1), insert: '' } : { from, to, insert: '' }
}
const append = (text: string, what: string, gap: string): Edit => {
  const kept = text.trimEnd().length
  return { from: kept, to: text.length, insert: `${kept ? gap : ''}${what}\n` }
}
/** A name no table has yet: users, users_2 … */
export function freeName(taken: { has(name: string): boolean }, base: string) { let name = base; for (let n = 2; taken.has(name); n++) name = `${base}_${n}`; return name }

export function addTable(text: string, erd: Erd, name: string, columns: NewColumn[], color?: string | null): Edit[] {
  const last = erd.tables.filter(t => !t.implied).reduce<ErdTable | null>((a, t) => (!a || t.at.to > a.at.to ? t : a), null)
  const made = writeTable(name, columns, color)
  // After the last table, so the relations stay together below.
  return [last ? { from: last.at.to, to: last.at.to, insert: `\n\n${made}` } : text.trim() ? { from: 0, to: 0, insert: `${made}\n\n` } : { from: 0, to: text.length, insert: `${made}\n` }]
}
export function renameTable(erd: Erd, name: string, to: string): Edit[] {
  const t = erd.byName.get(name), insert = writeName(to)
  return [...(t && !t.implied ? [{ ...t.nameAt, insert }] : []), ...erd.relations.flatMap(r => [r.left, r.right].filter(e => e.table === name).map(e => ({ ...e.tableAt, insert })))]
}
export function removeTable(text: string, erd: Erd, name: string): Edit[] {
  const t = erd.byName.get(name)
  return [...(t && !t.implied ? [lines(text, t.at)] : []), ...erd.relations.filter(r => touches(r, name)).map(r => lines(text, r.at))]
}
export function setColor(text: string, t: ErdTable, color: string | null): Edit[] {
  if (t.implied) return []
  if (!t.propsAt) return color ? [{ from: t.nameAt.to, to: t.nameAt.to, insert: ` [color: ${color}]` }] : []
  const inside = text.slice(t.propsAt.from + 1, t.propsAt.to - 1).split(',').map(s => s.trim()).filter(s => s && !/^color\s*:/.test(s))
  if (color) inside.push(`color: ${color}`)
  const from = !inside.length && text[t.propsAt.from - 1] === ' ' ? t.propsAt.from - 1 : t.propsAt.from
  return [{ from, to: t.propsAt.to, insert: inside.length ? `[${inside.join(', ')}]` : '' }]
}

export function addColumns(text: string, t: ErdTable, columns: NewColumn[]): Edit[] {
  if (!columns.length) return []
  if (t.implied) return [append(text, writeTable(t.name, [...t.columns, ...columns]), '\n\n')]
  if (!t.bodyAt) return [{ from: t.at.to, to: t.at.to, insert: ` {\n${columns.map(c => `  ${writeColumn(c)}\n`).join('')}}` }]
  const written = t.columns.filter(c => !c.implied), last = written.at(-1)
  if (last) {
    const start = text.lastIndexOf('\n', last.at.from - 1) + 1, indent = /^[ \t]*/.exec(text.slice(start, last.at.from))![0]
    // On its own line, after a comment that follows it; or in a table written on one line, before its brace.
    const next = text.indexOf('\n', last.at.to), oneLine = next < 0 || next > t.bodyAt.to
    const pad = start > t.bodyAt.from || indent ? indent || '  ' : '  '
    return oneLine ? [{ from: last.at.to, to: t.bodyAt.to, insert: `${columns.map(c => `\n${pad}${writeColumn(c)}`).join('')}\n` }]
      : [{ from: next, to: next, insert: columns.map(c => `\n${pad}${writeColumn(c)}`).join('') }]
  }
  const inside = text.slice(t.bodyAt.from, t.bodyAt.to).trimEnd()
  return [{ from: t.bodyAt.from, to: t.bodyAt.to, insert: `${inside}\n${columns.map(c => `  ${writeColumn(c)}\n`).join('')}` }]
}
export function changeColumn(text: string, erd: Erd, table: string, name: string, patch: Partial<NewColumn>): Edit[] {
  const t = erd.byName.get(table), c = t?.columns.find(x => x.name === name)
  if (!t || !c) return []
  const next = { ...c, ...patch, ...(patch.nullable && c.extra.some(x => x.toLowerCase() === 'not') ? { extra: c.extra.filter(x => !/^(not|null|nullable)$/i.test(x)) } : {}) }
  const own = c.implied ? addColumns(text, t, [next]) : [{ ...c.at, insert: writeColumn(next) }]
  const renamed = patch.name !== undefined && patch.name !== name
  return [...own, ...(renamed ? erd.relations.flatMap(r => [r.left, r.right].filter(e => e.table === table && e.column === name).map(e => ({ ...e.columnAt!, insert: writeName(patch.name!) }))) : [])]
}
export function removeColumn(text: string, erd: Erd, table: string, name: string): Edit[] {
  const c = erd.byName.get(table)?.columns.find(x => x.name === name)
  return [...(c && !c.implied ? [lines(text, c.at)] : []), ...erd.relations.filter(r => touches(r, table, name)).map(r => lines(text, r.at))]
}

const same = (a: EndName, b: EndName) => a.table === b.table && a.column === b.column
const FLIP: Record<RelationKind, RelationKind> = { '<': '>', '>': '<', '-': '-', '<>': '<>' }
/** The relation between two ends, whichever way round it was written. */
export const findRelation = (erd: Erd, left: EndName, right: EndName) => erd.relations.find(r => (same(r.left, left) && same(r.right, right)) || (same(r.left, right) && same(r.right, left)))
export function relate(text: string, erd: Erd, left: EndName, kind: RelationKind, right: EndName): Edit[] {
  const there = findRelation(erd, left, right)
  if (there) { const wanted = same(there.left, left) ? kind : FLIP[kind]; return there.kind === wanted ? [] : [{ ...there.kindAt, insert: wanted }] }
  const last = erd.relations.reduce((n, r) => Math.max(n, r.at.to), 0)
  const what = writeRelation(left, kind, right)
  if (!last) return [append(text, what, '\n\n')]
  const line = text.indexOf('\n', last), to = line < 0 ? text.length : line
  return [{ from: to, to, insert: `\n${what}` }]
}
export const unrelate = (text: string, r: ErdRelation): Edit[] => [lines(text, r.at)]

/** One of what a table holds: users → user, categories → category. */
export const singular = (n: string) => n.split('.').at(-1)!.replace(/ies$/i, 'y').replace(/(ss|us)$/i, '$1§').replace(/s$/i, '').replace('§', '')
/** The type of a column that points at one of this type: a counter's is a plain number. */
export const plainType = (t: string) => t.replace(/^serial$|^autoincrement$/i, 'int').replace(/^bigserial$/i, 'bigint')
/** A line pulled from a column to another table: to one of its columns, or to the table, where the fitting column is found or made. */
export function connect(text: string, erd: Erd, from: { table: string; column: string }, to: EndName): Edit[] {
  const source = erd.byName.get(from.table)?.columns.find(c => c.name === from.column), table = erd.byName.get(to.table)
  if (!source || !table) return []
  if (to.column !== null) {
    const target = table.columns.find(c => c.name === to.column)
    return relate(text, erd, from, source.pk && !target?.pk ? '<' : '>', to)
  }
  if (source.pk) {
    const name = `${singular(from.table)}_${from.column}`, there = table.columns.some(c => c.name === name)
    return [...(there ? [] : addColumns(text, table, [{ name, type: plainType(source.type), fk: true }])), ...relate(text, erd, from, '<', { table: to.table, column: name })]
  }
  const keys = table.columns.filter(c => c.pk), key = keys.length === 1 ? keys[0] : table.columns.find(c => c.name.toLowerCase() === 'id')
  return relate(text, erd, from, '>', { table: to.table, column: key?.name ?? null })
}

/**
 * Puts a piece of diagram text into a diagram: a table it has takes the place of the one of that name (whose properties
 * stay when it gives none), others are added, and so are its relations.
 */
export function mergeErd(text: string, piece: string): string {
  const add = parseErd(piece), now = parseErd(text), edits: Edit[] = [], fresh: string[] = []
  for (const t of add.tables) {
    if (t.implied) continue
    const old = now.byName.get(t.name), made = piece.slice(t.at.from, t.at.to)
    if (!old || old.implied) fresh.push(made)
    else edits.push({ ...old.at, insert: !t.propsAt && old.propsAt ? `${piece.slice(t.nameAt.from, t.nameAt.to)} ${text.slice(old.propsAt.from, old.propsAt.to)}${piece.slice(t.nameAt.to, t.at.to)}` : made })
  }
  // The last table may be replaced and be followed by new ones: two steps, as they meet at the same place.
  let out = applyEdits(text, edits)
  if (fresh.length) out = applyEdits(out, addTable(out, parseErd(out), 'x', []).map(e => ({ ...e, insert: e.insert.replace('x {\n}', () => fresh.join('\n\n')) })))
  const then = parseErd(out), turned: Edit[] = [], lines = new Set<string>()
  for (const r of add.relations) {
    if (findRelation(then, r.left, r.right)) turned.push(...relate(out, then, r.left, r.kind, r.right))
    else lines.add(writeRelation(r.left, r.kind, r.right))
  }
  if (lines.size) turned.push(...relate(out, then, { table: 'x', column: null }, '-', { table: '\u0000', column: null }).map(e => ({ ...e, insert: e.insert.replace(/x - .*/, () => [...lines].join('\n')) })))
  return applyEdits(out, turned)
}
