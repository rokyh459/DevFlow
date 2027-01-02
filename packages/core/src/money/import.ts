import { csvBy, readCsv } from '../csv'
import type { MoneyAccount, MoneyCategory, MoneyEntry } from '../model/schemas'
import { readAmount } from './currency'
import { cameIn } from './sums'

/* A bank's CSV file as transactions. Nothing is saved here: the person sees the rows first. */

export type Field = 'date' | 'title' | 'amount' | 'out' | 'in' | 'category'
/** Which column each is in; -1 for none. Either one `amount` with its sign, or `out` and `in` apart. */
export type Columns = Record<Field, number>
export type DateOrder = 'dmy' | 'mdy'
export interface Sheet { names: string[]; rows: string[][] }
export interface Row { line: number; date: string; title: string; /** Below zero went out. In the account's currency. */ amount: number; categoryId: string | null; /** One like it is there already. */ there: boolean }

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()
export function readSheet(text: string): Sheet {
  const [names, ...rows] = readCsv(text, csvBy(text))
  if (!names || !rows.length) throw new Error('The file has no rows. Its first line has to be the names of the columns.')
  return { names: names.map(n => n.trim()), rows }
}

// The first that fits, so “Date” wins over “Value date”.
const NAMES: Record<Field, RegExp[]> = {
  date: [/^date$/, /date|datum|fecha|day/], title: [/^what for$|^description$|^details$|^payee$/, /desc|detail|payee|narrat|merchant|memo|particular|name|reference|text/],
  amount: [/^amount$/, /amount|value|betrag|importe|sum\b/], out: [/debit|withdraw|money out|paid out|spent/], in: [/credit|deposit|money in|paid in|received/], category: [/categor/],
}
export function guessColumns(names: string[]): Columns {
  const folded = names.map(fold), taken = new Set<number>(), out = {} as Columns
  for (const field of ['date', 'out', 'in', 'amount', 'category', 'title'] as const) {
    out[field] = NAMES[field].reduce((at, re) => (at >= 0 ? at : folded.findIndex((n, i) => !taken.has(i) && re.test(n))), -1)
    if (out[field] >= 0) taken.add(out[field])
  }
  // “Debit” and “Credit” belong together: one alone is a kind of row, not an amount.
  if (out.out < 0 || out.in < 0) out.out = out.in = -1
  if (out.out >= 0) out.amount = -1
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')
function made(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y, text = `${year}-${pad(m)}-${pad(d)}`, t = Date.parse(`${text}T00:00:00Z`)
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== text ? null : text
}
export function readDate(text: string, order: DateOrder): string | null {
  const t = text.trim(), iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D|$)/.exec(t)
  if (iso) return made(+iso[1], +iso[2], +iso[3])
  const n = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?:\D|$)/.exec(t)
  if (n) return order === 'dmy' ? made(+n[3], +n[2], +n[1]) : made(+n[3], +n[1], +n[2])
  // 30 Dec 2026, Dec 30, 2026
  if (!/[a-z]{3}/i.test(t) || !/\d{4}/.test(t)) return null
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : made(d.getFullYear(), d.getMonth() + 1, d.getDate())
}
/** Day or month first: told by a number above 12. Null when the file doesn't say, and the person has to. */
export function guessOrder(dates: string[]): DateOrder | null {
  for (const d of dates) {
    const m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/.exec(d.trim())
    if (m && +m[1] > 12) return 'dmy'
    if (m && +m[2] > 12) return 'mdy'
  }
  return dates.some(d => /^\d{1,2}[-/. ]\d{1,2}[-/. ]\d{2,4}/.test(d.trim())) ? null : 'dmy'
}

/** As banks write it: $1,250.00, (12.50), 12.50-, −12.50, 12.50 DR. */
export function readBankAmount(text: string, currency: string): number | null {
  const t = text.replace(/[−–]/g, '-').trim(), minus = /^\(.*\)$/.test(t) || /-\s*$/.test(t) || /\bdr\.?$/i.test(t) || /^[^\d(]*-/.test(t)
  // The point of “Tk. 40” is not a decimal one.
  const n = readAmount(t.replace(/[a-z]+\.?/gi, '').replace(/[^\d.,'’\s]/g, '').replace(/^[.,]+(?=\d{1,3}[.,])|[.,]+$/g, ''), currency)
  return n === null ? null : minus && n ? -n : n
}

const keyOf = (date: string, amount: number) => `${date}|${amount}`
const signedOf = (e: MoneyEntry) => (cameIn(e) ? e.money.amount : -e.money.amount)

export interface ImportAs { columns: Columns; order: DateOrder; account: Pick<MoneyAccount, 'id' | 'currency'>; /** The file has what was spent without a minus. */ flip: boolean }
/** The rows as they would be added. `bad`: the lines without a date or an amount, counted from 1 with the names as the first. */
export function rowsOf(sheet: Sheet, { columns: c, order, account, flip }: ImportAs, entries: readonly MoneyEntry[], categories: readonly MoneyCategory[]): { rows: Row[]; bad: number[] } {
  // Two alike on a day in the file need two alike there: a second coffee isn't the first one.
  const there = new Map<string, number>(), before = new Map<string, string>()
  for (const e of entries) {
    const m = e.money
    if (m.accountId === account.id) { const key = keyOf(e.date, signedOf(e)); there.set(key, (there.get(key) ?? 0) + 1) }
    if (m.kind === 'transfer' && m.toAccountId === account.id) { const key = keyOf(e.date, m.toAmount); there.set(key, (there.get(key) ?? 0) + 1) }
    // Newest first: what the same payee was the last time.
    if ('parts' in m && m.parts.length === 1 && m.parts[0].categoryId && e.title) { const key = `${m.kind}|${fold(e.title)}`; if (!before.has(key)) before.set(key, m.parts[0].categoryId) }
  }
  const named = new Map(categories.map(x => [`${x.kind}|${fold(x.name)}`, x.id])), live = new Set(categories.map(x => x.id)), rows: Row[] = [], bad: number[] = []
  sheet.rows.forEach((cells, i) => {
    const at = (n: number) => (n >= 0 ? cells[n]?.trim() ?? '' : ''), one = (n: number) => readBankAmount(at(n), account.currency), date = readDate(at(c.date), order)
    const gone = Math.abs(one(c.out) ?? 0), came = Math.abs(one(c.in) ?? 0), typed = c.out >= 0 ? came - gone : one(c.amount), amount = typed && flip ? -typed : typed
    if (!date || !amount) return void bad.push(i + 2)
    const title = at(c.title).replace(/\s+/g, ' ').slice(0, 200), kind = amount > 0 ? 'income' : 'expense', guess = before.get(`${kind}|${fold(title)}`), key = keyOf(date, amount),
      left = there.get(key) ?? 0
    if (left) there.set(key, left - 1)
    rows.push({ line: i + 2, date, title, amount, categoryId: named.get(`${kind}|${fold(at(c.category))}`) ?? (guess && live.has(guess) ? guess : null), there: left > 0 })
  })
  return { rows, bad }
}
