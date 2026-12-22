/*
 * ER diagrams as text, in the syntax of Eraser's entity relationship diagrams (https://github.com/eraserlabs/eraser-io,
 * MIT), so a diagram can be pasted from there and back. Beside its `pk`, columns take `fk`, `unique` and `null`, which SQL
 * needs: a column always has a value unless it says `null`.
 *
 *   users [color: blue] {
 *     id uuid pk
 *     team_id uuid null
 *   }
 *   users.team_id > teams.id      // <  one to many, >  many to one, -  one to one, <>  many to many
 *
 * Everything read keeps where it stands in the text, so a change (edit.ts) touches only that. Nothing here needs a page:
 * the service worker reads diagrams for agents with it.
 */

export interface Span { from: number; to: number }
export type RelationKind = '<' | '>' | '-' | '<>'
export interface ErdColumn {
  name: string; type: string; pk: boolean; fk: boolean; unique: boolean; nullable: boolean
  /** Words after the type that say nothing to DevFlow. They stay in the text. */
  extra: string[]
  /** From its name to its last word; empty for one only a relation names. */
  at: Span; nameAt: Span
  /** Only named by a relation, not written in its table. */
  implied?: boolean
}
export interface ErdTable {
  name: string; color: string | null; columns: ErdColumn[]
  /** All of it, its name, the inside of its braces, and its [properties] with their brackets. */
  at: Span; nameAt: Span; bodyAt: Span | null; propsAt: Span | null
  implied?: boolean
}
export interface ErdEnd { table: string; column: string | null; tableAt: Span; columnAt: Span | null }
export interface ErdRelation { left: ErdEnd; right: ErdEnd; kind: RelationKind; at: Span; kindAt: Span }
export interface ErdProblem extends Span { line: number; message: string; /** A hint is drawn all the same. */ level: 'error' | 'hint' }
export interface Erd { tables: ErdTable[]; relations: ErdRelation[]; problems: ErdProblem[]; byName: Map<string, ErdTable> }

/** Diagram-wide settings of Eraser's. They stay in the text; the look is DevFlow's own. */
const SETTINGS = new Set(['title', 'colorMode', 'styleMode', 'typeface', 'notation', 'direction'])
export const FLAGS = ['pk', 'fk', 'unique', 'null'] as const
const FLAG: Record<string, 'pk' | 'fk' | 'unique' | 'nullable' | 'none'> = { pk: 'pk', primary: 'pk', key: 'none', fk: 'fk', unique: 'unique', null: 'nullable', nullable: 'nullable' }
export const isFlag = (word: string) => Object.hasOwn(FLAG, word.toLowerCase()) || word.toLowerCase() === 'not'
const NOWHERE: Span = { from: 0, to: 0 }

interface Word extends Span { text: string; quoted: boolean }

export function parseErd(source: string): Erd {
  const tables: ErdTable[] = [], relations: ErdRelation[] = [], problems: ErdProblem[] = [], byName = new Map<string, ErdTable>()
  const starts = [0]
  for (let n = source.indexOf('\n'); n >= 0; n = source.indexOf('\n', n + 1)) starts.push(n + 1)
  const lineOf = (at: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= at) lo = m; else hi = m - 1 } return lo + 1 }
  const problem = (span: Span, message: string, level: ErdProblem['level'] = 'error') => problems.push({ ...span, line: lineOf(span.from), message, level })

  let i = 0
  const end = source.length
  const comment = () => source.startsWith('//', i)
  const blank = () => { while (i < end && (source[i] === ' ' || source[i] === '\t' || source[i] === '\r')) i++ }
  const toLineEnd = () => { while (i < end && source[i] !== '\n') i++ }
  /** Blanks, new lines and comments. */
  const space = () => { for (;;) { blank(); if (source[i] === '\n') i++; else if (comment()) toLineEnd(); else return } }
  const lineOver = () => i >= end || source[i] === '\n' || comment()

  const quoted = (): Word => {
    const from = i++
    while (i < end && source[i] !== '"' && source[i] !== '\n') i++
    const text = source.slice(from + 1, i)
    if (source[i] === '"') i++; else problem({ from, to: i }, 'This name has no closing quote.')
    return { from, to: i, text, quoted: true }
  }
  /** A name: quoted, or up to something that can't be in one. */
  const name = (stops: string): Word | null => {
    if (source[i] === '"') return quoted()
    const from = i
    while (i < end && !/\s/.test(source[i]) && !stops.includes(source[i]) && !comment()) i++
    return i > from ? { from, to: i, text: source.slice(from, i), quoted: false } : null
  }
  /** A type or a word after it. What is in round brackets belongs to it, blanks included, and so does [] for a list. */
  const part = (): Word | null => {
    if (source[i] === '"') return quoted()
    const from = i
    let depth = 0
    while (i < end && source[i] !== '\n') {
      const c = source[i]
      if (depth === 0 && (/\s/.test(c) || c === '}' || comment())) break
      if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1)
      i++
    }
    if (depth) { i = from + source.slice(from, i).trimEnd().length; problem({ from, to: i }, 'This has no closing bracket “)”.') }
    return i > from ? { from, to: i, text: source.slice(from, i), quoted: false } : null
  }
  /** [icon: user, color: blue] */
  const props = (): { at: Span; color: string | null } | null => {
    if (source[i] !== '[') return null
    const from = i, close = source.indexOf(']', i), stop = source.indexOf('\n', i) < 0 ? end : source.indexOf('\n', i)
    if (close < 0 || close > stop) { i = stop; problem({ from, to: stop }, 'These properties have no closing bracket “]”.'); return null }
    i = close + 1
    const color = /(?:^|,)\s*color\s*:\s*("?)([#\w-]+)\1/.exec(source.slice(from + 1, close))?.[2] ?? null
    return { at: { from, to: i }, color }
  }

  const column = (table: ErdTable) => {
    const first = name('{}[]<>')
    if (!first) { const from = i; toLineEnd(); problem({ from, to: i }, 'A column is a name, then its type.'); return }
    const c: ErdColumn = { name: first.text, type: '', pk: false, fk: false, unique: false, nullable: false, extra: [], nameAt: { from: first.from, to: first.to }, at: { from: first.from, to: first.to } }
    let not = false
    for (let n = 0; ; n++) {
      blank()
      if (lineOver() || source[i] === '}') break
      const w = part()
      if (!w) break
      c.at.to = w.to
      const low = w.text.toLowerCase(), flag = w.quoted ? undefined : Object.hasOwn(FLAG, low) ? FLAG[low] : undefined
      if (n === 0 && !flag) { c.type = w.text; continue }
      if (!w.quoted && low === 'not') { not = true; c.extra.push(w.text); continue }
      if (flag && flag !== 'none' && !(not && flag === 'nullable')) c[flag] = true
      else c.extra.push(w.text)
      not = false
    }
    if (table.columns.some(x => x.name === c.name)) problem(c.nameAt, `“${table.name}” already has a column “${c.name}”.`)
    else table.columns.push(c)
  }

  const table = (word: Word, words: Word[]) => {
    const t: ErdTable = { name: words.map(w => w.text).join('.'), color: null, columns: [], nameAt: { from: word.from, to: words.at(-1)!.to }, at: { from: word.from, to: i }, bodyAt: null, propsAt: null }
    const p = props()
    if (p) { t.propsAt = p.at; t.color = p.color; t.at.to = i }
    blank()
    if (source[i] === '{') {
      const open = ++i
      for (;;) {
        space()
        if (i >= end) { problem({ from: open - 1, to: open }, `“${t.name}” has no closing brace “}”.`); break }
        if (source[i] === '}') break
        const before = i
        column(t)
        blank()
        if (!lineOver() && source[i] !== '}') { const from = i; toLineEnd(); problem({ from, to: i }, 'DevFlow can’t read this.') }
        if (i === before) i++
      }
      t.bodyAt = { from: open, to: i }
      if (source[i] === '}') i++
      t.at.to = i
    }
    if (byName.has(t.name)) return problem(t.nameAt, `There is already a table “${t.name}”.`)
    tables.push(t)
    byName.set(t.name, t)
  }

  /** users.teamId: a name, and names after dots. */
  const path = (): Word[] => {
    const words: Word[] = []
    for (;;) {
      const w = name('{}[]<>.,:')
      if (!w) break
      words.push(w)
      if (source[i] !== '.') break
      i++
    }
    return words
  }

  const pending: { left: Word[]; right: Word[]; kind: RelationKind; at: Span; kindAt: Span }[] = []
  while (true) {
    space()
    if (i >= end) break
    const from = i, words = path()
    blank()
    if (words.length && (source[i] === '{' || source[i] === '[')) { table(words[0], words); continue }
    if (words.length === 1 && !words[0].quoted && SETTINGS.has(words[0].text)) { toLineEnd(); continue }
    const kind = (/^(<>|<|>|-(?=[\s"]))/.exec(source.slice(i, i + 2))?.[0] ?? null) as RelationKind | null
    if (words.length && kind) {
      const kindAt = { from: i, to: i + kind.length }
      i += kind.length
      blank()
      const right = path()
      if (right.length) {
        const to = i
        blank()
        const p = props()
        const at = { from, to: p ? p.at.to : to }
        blank()
        if (source[i] === ':') { toLineEnd(); at.to = from + source.slice(from, i).trimEnd().length } // a label
        pending.push({ left: words, right, kind, at, kindAt })
        blank()
        if (!lineOver()) { const f = i; toLineEnd(); problem({ from: f, to: i }, 'One relation to a line.') }
        continue
      }
      toLineEnd()
      problem({ from, to: Math.max(kindAt.to, from + source.slice(from, i).trimEnd().length) }, `What does “${words.map(w => w.text).join('.')}” point to? For example: users.team_id > teams.id`)
      continue
    }
    if (words.length === 1 && lineOver()) { problem({ from, to: words[0].to }, `Write the columns of “${words[0].text}” in braces: ${words[0].text} { id uuid pk }`); continue }
    toLineEnd()
    if (i === from) i++
    problem({ from, to: Math.max(from + 1, from + source.slice(from, i).trimEnd().length) }, 'This is neither a table nor a relation.')
  }

  // Relations last: they may stand above the tables they name.
  const named = (words: Word[]): ErdEnd => {
    const all = words.map(w => w.text).join('.'), last = words.at(-1)!
    if (words.length === 1 || byName.has(all)) return { table: all, column: null, tableAt: { from: words[0].from, to: last.to }, columnAt: null }
    return { table: words.slice(0, -1).map(w => w.text).join('.'), column: last.text, tableAt: { from: words[0].from, to: words.at(-2)!.to }, columnAt: { from: last.from, to: last.to } }
  }
  for (const p of pending) {
    const left = named(p.left), right = named(p.right)
    for (const e of [left, right]) {
      let t = byName.get(e.table)
      if (!t) {
        t = { name: e.table, color: null, columns: [], at: NOWHERE, nameAt: NOWHERE, bodyAt: null, propsAt: null, implied: true }
        tables.push(t)
        byName.set(t.name, t)
        problem(e.tableAt, `There is no table “${e.table}” yet. It is drawn from this line.`, 'hint')
      }
      if (e.column !== null && !t.columns.some(c => c.name === e.column)) {
        t.columns.push({ name: e.column, type: '', pk: false, fk: false, unique: false, nullable: false, extra: [], at: NOWHERE, nameAt: NOWHERE, implied: true })
        if (!t.implied) problem(e.columnAt!, `“${e.table}” has no column “${e.column}” yet. It is drawn from this line.`, 'hint')
      }
    }
    relations.push({ left, right, kind: p.kind, at: p.at, kindAt: p.kindAt })
  }
  problems.sort((a, b) => a.from - b.from)
  return { tables, relations, problems, byName }
}

const column = (erd: Erd, e: ErdEnd) => erd.byName.get(e.table)?.columns.find(c => c.name === e.column)
/** Which end holds the key that points at the other. For one to one: the end that isn't its table's own key. */
export function ownerOf(erd: Erd, r: ErdRelation): { owner: ErdEnd; target: ErdEnd } {
  const leftOwns = { owner: r.left, target: r.right }, rightOwns = { owner: r.right, target: r.left }
  if (r.kind === '<') return rightOwns
  if (r.kind !== '-') return leftOwns
  const l = column(erd, r.left), right = column(erd, r.right)
  return l?.pk && !right?.pk ? rightOwns : l && right && right.fk && !l.fk ? rightOwns : leftOwns
}
