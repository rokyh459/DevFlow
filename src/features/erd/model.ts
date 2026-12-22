import { ownerOf, type Erd } from '../../core/erd/parse'
import { heightOf, shownIn, WIDTH, type Card, type Mode, type Model, type Tie } from '../databases/diagram/model'

/** Written diagram text as the canvas draws it: the same model a database's tables become. A table's id is its name. */
export function modelOfErd(erd: Erd, mode: Mode): Model {
  const index = new Map(erd.tables.map((t, i) => [t.name, i])), near: number[][] = erd.tables.map(() => []), ties: Tie[] = []
  const foreign = new Set<string>(), id = (table: string, column: string | null) => `${table}\u0000${column ?? ''}`
  for (const r of erd.relations) {
    const { owner, target } = ownerOf(erd, r), from = index.get(target.table)!, to = index.get(owner.table)!
    if (r.kind !== '<>') foreign.add(id(owner.table, owner.column))
    ties.push({ id: `${id(owner.table, owner.column)}${r.kind}${id(target.table, target.column)}`, from, to, target: target.column ?? '', column: owner.column ?? '', many: r.kind !== '-', manyFrom: r.kind === '<>' })
    if (from !== to) { near[from].push(to); near[to].push(from) }
  }
  const cards = erd.tables.map((t): Card => {
    const fields = t.columns.map(c => ({ name: c.name, type: c.type, nullable: c.nullable, primary: c.pk, foreign: c.fk || foreign.has(id(t.name, c.name)) })), shown = shownIn(fields, mode)
    return { id: t.name, title: t.name, schema: null, name: t.name, comment: '', fields, shown, w: WIDTH, h: heightOf(shown.length), color: t.color }
  })
  return { cards, ties, index, near }
}
