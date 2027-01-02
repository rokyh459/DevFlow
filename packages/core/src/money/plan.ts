import { encodeTime } from 'ulid'
import type { MoneyEntry, MoneyPlan, MoneyTemplate, PlanLine } from '../model/schemas'
import { lastOfMonth } from '../routine/day'
import { monthOf, totalsOf, worthOf, type Totals } from './sums'

/*
 * A month as it was planned, beside what happened. What is paid, received, spent and left is worked out from the entries
 * each time, so changing or deleting one is all it takes.
 */

export const monthBeside = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7)
export type Lines = Record<string, PlanLine>
/** Made from the month, so two computers that plan the same one write the same record. */
export const monthId = (month: string) => `${encodeTime(Date.parse(`${month}-01T00:00:00Z`), 10)}${'2'.repeat(16)}`
/** The day of a month it is on; the last one in a shorter month. */
export const dueOn = (month: string, day: number) => `${month}-${String(Math.min(day, lastOfMonth(`${month}-01`))).padStart(2, '0')}`

export const usualOf = <T extends Pick<MoneyTemplate, 'id' | 'usual' | 'deletedAt'>>(templates: readonly T[]) =>
  templates.filter(t => t.usual && !t.deletedAt).sort((a, b) => a.id.localeCompare(b.id))[0]
/** What a template says for one month. The lines keep their ids: used again on that month, or on two computers, they are the same ones. */
export const linesFor = (lines: Lines, month: string): Lines =>
  Object.fromEntries(Object.entries(lines).filter(([, l]) => !l.months || l.months.includes(Number(month.slice(5)))).map(([id, l]) => [id, { ...l, months: null }]))

const lastBefore = (month: string, plans: readonly MoneyPlan[]) =>
  plans.reduce<MoneyPlan | undefined>((last, p) => (!p.deletedAt && p.month < month && (!last || p.month > last.month) ? p : last), undefined)

export interface MonthPlan { month: string; lines: Lines; templateId: string | null; /** Not written down yet: it is as the usual template says now. */ ahead: boolean }
/**
 * The plan of a month. One still to start follows the usual template, or the last month there is where nothing has been
 * said to come every month yet; one gone by without a plan has none.
 */
export function planFor(month: string, plans: readonly MoneyPlan[], templates: readonly MoneyTemplate[], now: string): MonthPlan | null {
  const own = plans.find(p => p.month === month && !p.deletedAt)
  if (own) return { month, lines: own.lines, templateId: own.templateId, ahead: false }
  const usual = month >= now ? usualOf(templates) : undefined, last = month >= now && !usual ? lastBefore(month, plans) : undefined
  if (last) return { month, lines: last.lines, templateId: null, ahead: true }
  return usual ? { month, lines: linesFor(usual.lines, month), templateId: usual.id, ahead: true } : null
}

export interface Standing {
  id: string
  line: PlanLine
  /** Paid, received or spent so far. */
  done: number
  /** What is still to pay or to come, or left of a budget: below zero when it is over. */
  left: number
  /** Paid or received; for a budget: spent to the last. */
  closed: boolean
  /** The entries that pay it. None for a budget. */
  entries: MoneyEntry[]
  /** Of a budget: what went to bills of its category. They are among the bills too. */
  billed: number
}
export interface PlanView {
  income: Standing[]
  bills: Standing[]
  budgets: Standing[]
  /** What no line is about: it makes the rest of the month's totals. */
  other: { earned: number; spent: number; earnedBy: Map<string | null, number>; spentBy: Map<string | null, number> }
  /** A bill comes out of the budget of its category, so it is planned once. `left` has no loans or savings yet: plannedLeft. */
  planned: { earned: number; spent: number; left: number }
  actual: Totals
}

const FOR = { income: 'income', bill: 'expense' } as const
const inOrder = (lines: Lines) => Object.entries(lines).sort(([a, x], [b, y]) => (x.day ?? 32) - (y.day ?? 32) || x.order - y.order || a.localeCompare(b))
/** The line an entry pays, when it is there and of its kind. */
export const lineOf = (e: MoneyEntry, lines: Lines) => {
  const l = e.pays ? lines[e.pays.line] : undefined
  return l && l.kind !== 'budget' && FOR[l.kind] === e.money.kind ? l : undefined
}

/** What the plan leaves over, by the same rule as what is left now: loans that came and what was set aside are in both. */
export const plannedLeft = ({ planned }: Pick<PlanView, 'planned'>, flow: { loans: number; saved: number }) => planned.left + flow.loans - flow.saved
/** The category of a bill; one that has none takes it from what paid it. */
const categoryOf = ({ line, entries }: Standing) => line.categoryId ?? entries.flatMap(e => ('parts' in e.money ? e.money.parts : [])).find(p => p.categoryId)?.categoryId

/** `entries`: those of this month (monthOf); others are left out here too. */
export function planView(lines: Lines, entries: readonly MoneyEntry[], month: string, main: string): PlanView {
  const own = entries.filter(e => monthOf(e) === month), paid = new Map<string, MoneyEntry[]>(), rest: MoneyEntry[] = []
  for (const e of own) if (lineOf(e, lines)) paid.set(e.pays!.line, [...(paid.get(e.pays!.line) ?? []), e]); else rest.push(e)
  const free = totalsOf(rest, main), other = { earned: free.earned, spent: free.spent, earnedBy: free.earnedBy, spentBy: free.spentBy }
  const view: PlanView = { income: [], bills: [], budgets: [], other, planned: { earned: 0, spent: 0, left: 0 }, actual: totalsOf(own, main) }
  // What was paid without a category is of its bill's one.
  const billedBy = new Map<string, number>()
  for (const [id, list] of paid) for (const e of list) {
    const w = worthOf(e, main)
    if (w && w !== 'unknown' && w.kind === 'expense') for (const s of w.shares) { const c = s.categoryId ?? lines[id].categoryId; if (c) billedBy.set(c, (billedBy.get(c) ?? 0) + s.amount) }
  }
  for (const [at, line] of inOrder(lines)) {
    if (line.kind === 'budget') {
      // Two for one category can only come from two computers: the first has what was spent.
      const id = line.categoryId ?? '', free = other.spentBy.get(id) ?? 0, billed = billedBy.get(id) ?? 0, done = free + billed
      other.spent -= free
      for (const by of [other.spentBy, billedBy]) by.delete(id)
      view.budgets.push({ id: at, line, done, left: line.amount - done, closed: done >= line.amount, entries: [], billed })
    } else {
      const list = paid.get(at) ?? [], done = list.reduce((n, e) => { const w = worthOf(e, main); return w && w !== 'unknown' ? n + w.amount : n }, 0)
      const closed = list.some(e => !e.pays!.part) || (list.length > 0 && done >= line.amount)
      view[line.kind === 'income' ? 'income' : 'bills'].push({ id: at, line, done, left: closed ? 0 : line.amount - done, closed, entries: list, billed: 0 })
    }
  }
  const sum = (list: Standing[]) => list.reduce((n, s) => n + s.line.amount, 0), inBills = new Map<string, number>()
  for (const s of view.bills) { const c = categoryOf(s); if (c) inBills.set(c, (inBills.get(c) ?? 0) + s.line.amount) }
  view.planned.earned = sum(view.income)
  view.planned.spent = sum(view.bills) + view.budgets.reduce((n, { line }) => n + Math.max(0, line.amount - (inBills.get(line.categoryId ?? '') ?? 0)), 0)
  view.planned.left = view.planned.earned - view.planned.spent
  return view
}

export interface SpentRow { id: string | null; done: number; limit?: { id: string; line: PlanLine } }
/** What was spent on each category, and those with a limit, the most first. Together they are all that was spent: what is in none, or in a deleted one, is last. */
export function spentRows({ spent, spentBy }: Pick<Totals, 'spent' | 'spentBy'>, budgets: readonly Standing[], known: { has(id: string): boolean }): SpentRow[] {
  const rows = new Map<string, SpentRow>()
  for (const [id, done] of spentBy) if (id && done && known.has(id)) rows.set(id, { id, done })
  // A bill that was paid without a category counts for its own, which only the budget knows.
  for (const { id, line, done } of budgets) if (line.categoryId && !rows.get(line.categoryId)?.limit) rows.set(line.categoryId, { id: line.categoryId, done, limit: { id, line } })
  const list = [...rows.values()].sort((a, b) => b.done - a.done), rest = spent - list.reduce((n, r) => n + r.done, 0)
  return rest ? [...list, { id: null, done: rest }] : list
}

const fold = (s: string) => s.normalize('NFKC').trim().toLowerCase()
/** A bill or income still open that an entry looks like: the same name, or the same category and nearly the same amount. Only ever asked about. */
export function guessLine(e: Pick<MoneyEntry, 'title' | 'money' | 'date' | 'pays'>, view: PlanView, main: string): Standing | undefined {
  const w = worthOf(e, main)
  if (e.pays || !w || w === 'unknown' || w.amount <= 0) return undefined
  const open = (w.kind === 'income' ? view.income : view.bills).filter(s => !s.closed)
  return open.find(s => s.line.title && fold(s.line.title) === fold(e.title))
    ?? open.find(s => s.line.categoryId && w.shares.length === 1 && w.shares[0].categoryId === s.line.categoryId && Math.abs(w.amount - s.left) <= s.left * 0.1)
}
