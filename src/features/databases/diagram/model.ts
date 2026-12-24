/*
 * The diagram's model: tables, what ties them together, and how much of each is shown. The relationships, the three
 * amounts of detail and the notation follow Liam ERD (https://github.com/liam-hq/liam, © ROUTE06, Inc., Apache-2.0);
 * the drawing (board.ts) is DevFlow's own, on a canvas, so a schema of thousands of tables still moves smoothly.
 */
import type { SchemaTable } from '../../../core/databases/client'
import { tableName } from '../sql'

export type Mode = 'all' | 'keys' | 'names'
export interface Field { name: string; type: string; nullable: boolean; primary: boolean; foreign: boolean }
export interface Card { id: string; title: string; schema: string | null; name: string; comment: string; fields: Field[]; shown: Field[]; w: number; h: number; /** Eraser's name for a colour, or #rrggbb: for its bar. */ /** It can be opened and closed at the arrow before its name. */ fold?: 'open' | 'shut'; color?: string | null; /** A word at the end of its bar: how many files a folder has. */ note?: string }
/** `from` is the table pointed at, `to` the one with the foreign key: indexes into `cards`. */
export interface Tie { id: string; from: number; to: number; target: string; column: string; many: boolean; /** Many to many. */ manyFrom?: boolean; /** Instead of a foreign key's ends: an arrow at `from`, and a stronger line the more it stands for. */ arrow?: number }
export interface Model { cards: Card[]; ties: Tie[]; index: Map<string, number>; near: number[][] }
export type Places = Record<string, [number, number]>

export const WIDTH = 264, HEAD = 40, ROW = 26, FOOT = 6
/** How wide the place of a card's arrow is, from its left side. */
export const FOLD = 34
const idOf = (t: { schema: string | null; name: string }) => `${t.schema ?? ''}.${t.name}`
export const heightOf = (rows: number) => HEAD + (rows ? rows * ROW + FOOT : 0)
export const shownIn = (fields: Field[], mode: Mode) => (mode === 'names' ? [] : mode === 'keys' ? fields.filter(f => f.primary || f.foreign) : fields)

export function modelOf(tables: SchemaTable[], mode: Mode): Model {
  const index = new Map(tables.map((t, i) => [idOf(t), i]))
  const cards = tables.map((t): Card => {
    const foreign = new Set(t.foreignKeys.flatMap(f => f.columns))
    const fields = t.columns.map(c => ({ ...c, foreign: foreign.has(c.name) })), shown = shownIn(fields, mode)
    return { id: idOf(t), title: tableName(t), schema: t.schema, name: t.name, comment: t.comment, fields, shown, w: WIDTH, h: heightOf(shown.length) }
  })
  const ties: Tie[] = [], near: number[][] = tables.map(() => [])
  tables.forEach((t, to) => {
    const same = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
    const primary = t.columns.filter(c => c.primary).map(c => c.name)
    for (const f of t.foreignKeys) {
      const from = index.get(idOf({ schema: f.schema, name: f.table }))
      if (from === undefined) continue
      ties.push({ id: `${idOf(t)}.${f.name}.${f.columns.join()}`, from, to, target: f.targets[0], column: f.columns[0], many: ![primary, ...t.uniques].some(u => same(u, f.columns)) })
      if (from !== to) { near[from].push(to); near[to].push(from) }
    }
  })
  return { cards, ties, index, near }
}

/** Changes when the schema or what is shown of it does, so places kept for another shape aren't used. */
export function shapeOf(model: Model, mode: Mode) {
  let h = 5381
  const add = (s: string) => { for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0 }
  for (const c of model.cards) add(`${c.id}:${c.h};`)
  for (const t of model.ties) add(t.id)
  return `${mode}:${model.cards.length}:${h.toString(36)}`
}
