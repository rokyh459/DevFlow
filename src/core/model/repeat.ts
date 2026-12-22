import type { Repeat } from './schemas'

/* A task that comes back: finishing it makes the next one, due one period later. */

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d) }
const lastOf = (year: number, month: number) => new Date(year, month + 1, 0).getDate()

/** `n` periods after a day. A month without that day ends on its last one. */
function plus(day: string, r: Repeat, n: number): string {
  const d = parse(day)
  if (r.unit === 'day' || r.unit === 'week') { d.setDate(d.getDate() + n * r.every * (r.unit === 'week' ? 7 : 1)); return iso(d) }
  const months = d.getMonth() + n * r.every * (r.unit === 'year' ? 12 : 1)
  const year = d.getFullYear() + Math.floor(months / 12), month = ((months % 12) + 12) % 12
  // From the 31st it goes to 28 February and back to 31 March: `day` remembers which day was meant.
  const last = lastOf(year, month), meant = r.day && r.day > d.getDate() && d.getDate() === lastOf(d.getFullYear(), d.getMonth()) ? r.day : d.getDate()
  return iso(new Date(year, month, Math.min(meant, last)))
}

/** The next day it is due: a period after the last one, and never a day that is already over. */
export function nextDue(due: string | null, r: Repeat, today = iso(new Date())): string {
  const from = due ?? today
  let n = 1
  let next = plus(from, r, n)
  while (next <= today && n < 5000) next = plus(from, r, ++n)
  return next
}

/** The rule as the next task carries it. */
export const carry = (r: Repeat, due: string | null): Repeat => {
  if (r.unit !== 'month' && r.unit !== 'year') return { every: r.every, unit: r.unit }
  const day = due ? Number(due.slice(8)) : new Date().getDate()
  return { every: r.every, unit: r.unit, day: Math.max(day, due && parse(due).getDate() === lastOf(parse(due).getFullYear(), parse(due).getMonth()) ? r.day ?? 0 : 0) }
}

/** Days moved by, for a start date that keeps its distance from the due date. */
export const shifted = (day: string, from: string, to: string) => {
  const d = parse(day)
  d.setDate(d.getDate() + Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000))
  return iso(d)
}

const ONE: Record<Repeat['unit'], string> = { day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' }
export const repeatText = (r: Pick<Repeat, 'every' | 'unit'>) => (r.every === 1 ? ONE[r.unit] : `Every ${r.every} ${r.unit}s`)
