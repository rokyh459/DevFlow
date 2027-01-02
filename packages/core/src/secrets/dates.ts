import { daysBetween, lastOfMonth, plusDays } from '../routine/day'
import type { Entry } from './entry'
import { hiddenFields, KIND } from './kinds'

/* The days on which something in an entry ends, is paid again or should be replaced. */
export type When = 'ends' | 'renews' | 'replace' | 'stops'
export interface Dated { what: When; day: string; /** The environment whose old value stops. */ env?: string }
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isDay = (d: string | null | undefined): d is string => !!d && DAY.test(d) && !Number.isNaN(Date.parse(d))
/** The same for every device, wherever it is: two that disagree would change it back and forth. */
export const todayUtc = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)

/** A card says "04/29": until the end of that month. */
function cardEnd(text = ''): string {
  const [, m, y] = /^\s*(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})\s*$/.exec(text) ?? [], month = Number(m)
  if (!month || month > 12) return ''
  const start = `${y.length === 2 ? `20${y}` : y}-${String(month).padStart(2, '0')}`
  return `${start}-${lastOfMonth(`${start}-01`)}`
}
export const endOf = (e: Entry) => (isDay(e.fields.expires) ? e.fields.expires : e.kind === 'card' ? cardEnd(e.fields.until) : '')

/** The next time it is paid, from the one written down: that one stays there for years. */
export function nextRenewal(e: Entry, today: string): string {
  const first = e.fields.renews
  if (!isDay(first)) return ''
  const step = e.fields.cycle === 'Monthly' ? 1 : e.fields.cycle === 'Yearly' ? 12 : 0
  if (!step || first >= today) return first
  const [y, m, d] = first.split('-').map(Number), [ty, tm] = today.split('-').map(Number)
  for (let n = Math.max(0, Math.floor(((ty - y) * 12 + tm - m) / step)); ; n++) {
    const months = y * 12 + m - 1 + n * step, start = `${Math.floor(months / 12)}-${String(months % 12 + 1).padStart(2, '0')}-`
    const next = `${start}${String(Math.min(d, lastOfMonth(`${start}01`))).padStart(2, '0')}`
    if (next >= today) return next
  }
}

/** When its secret was last replaced: as written down, or else when it last changed here. */
function replaced(e: Entry): string {
  if (isDay(e.fields.rotated)) return e.fields.rotated
  const hidden = hiddenFields(e.kind)
  return Object.entries(e.stamps).filter(([path]) => path.startsWith('envs.') || (path.startsWith('fields.') && hidden.has(path.slice(7)))).map(([, at]) => at.slice(0, 10)).sort().at(-1) ?? ''
}

export function datesOf(e: Entry, today = todayUtc()): Dated[] {
  if (e.type !== 'entry') return []
  const out: Dated[] = [], ends = endOf(e), renews = nextRenewal(e, today), every = Math.round(Number(e.fields.rotateDays)), from = replaced(e)
  if (ends) out.push({ what: 'ends', day: ends })
  if (renews) out.push({ what: 'renews', day: renews })
  if (KIND[e.kind].fields.some(f => f.id === 'rotateDays') && every > 0 && every < 10_000 && from) out.push({ what: 'replace', day: plusDays(from, every) })
  for (const [env, v] of Object.entries(e.envs)) if (v.before && isDay(v.until)) out.push({ what: 'stops', day: v.until, env })
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

/** The next day to tell of. What is paid each month is no news. */
export const dueOf = (e: Entry, today = todayUtc()): string | null =>
  datesOf(e, today).find(d => d.day >= today && !(d.what === 'renews' && e.fields.cycle === 'Monthly'))?.day ?? null

/** What is over or comes soon. */
export const SOON_DAYS = 30
export const soon = (e: Entry, today = todayUtc()) => datesOf(e, today).filter(d => daysBetween(today, d.day) <= SOON_DAYS && !(d.what === 'stops' && d.day < today))

const SAYS: Record<When, [over: string, now: string, later: string]> = {
  ends: ['Ended', 'Ends today', 'Ends'], renews: ['Renewed', 'Renews today', 'Renews'], replace: ['Should be replaced since', 'Replace it today', 'Replace'],
  stops: ['Old value stopped', 'Old value stops today', 'Old value stops'],
}
export function whenText({ what, day }: Dated, dayText: (day: string) => string, today = todayUtc()): string {
  const left = daysBetween(today, day), [over, now, later] = SAYS[what]
  return left < 0 ? `${over} ${dayText(day)}` : left === 0 ? now : `${later} in ${left} day${left === 1 ? '' : 's'}`
}

/** What is paid a month, by currency. What is paid by use, once or not at all isn't in it. */
export function monthly(list: readonly Entry[]): { currency: string; amount: number }[] {
  const out = new Map<string, number>()
  for (const { fields: f } of list) {
    const price = Number((f.price ?? '').replace(',', '.')), months = f.cycle === 'Monthly' ? 1 : f.cycle === 'Yearly' ? 12 : 0
    if (!(price > 0) || !Number.isFinite(price) || !months) continue
    const currency = (f.currency ?? '').trim().toUpperCase()
    out.set(currency, (out.get(currency) ?? 0) + price / months)
  }
  return [...out].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount)
}
/** "$12.50", or the number and what was typed when that is no currency. */
export function amountText(amount: number, currency: string): string {
  if (/^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amount)} ${currency}`.trim()
}
