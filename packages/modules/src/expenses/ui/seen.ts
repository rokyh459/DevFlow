import { currentWorkspace } from '@devflow/core/workspace/scope'
import type { Money, PlanLine } from '@devflow/core/model/schemas'
import type { DebtStanding } from '@devflow/core/money/sums'
import { readSeen, writeSeen } from '@devflow/ui'
import type { MoneyData, MoneyParts } from './data'

/**
 * What the skeletons of Expenses are drawn from: how many of everything there was last time, how long its words were and
 * about how big its amounts. Never the words or the amounts themselves, as this stays in the browser when the data goes.
 */
interface Shape { parts: MoneyParts; owed: [string, DebtStanding][]; balances: [string, number][]; saved?: [string, number][] }
const MOST = 200

/** About as wide as each letter, so a name takes as many lines. */
const letter = (c: string) => (/[ijlI]/.test(c) ? 'l' : /[frt]/.test(c) ? 't' : /[mwMW]/.test(c) ? 'm' : /\p{Lu}/u.test(c) ? 'N' : /\p{Ll}/u.test(c) ? 'n' : '0')
/** Other words as long as these. Names that differ stay different, by what has no width, or a list of names would be shorter. */
const wordsFor = () => {
  const taken = new Map<string, string>()
  return (text: string) => {
    if (!text) return text
    const made = taken.get(text) ?? text.replace(/[\p{L}\p{N}]/gu, letter) + '\u2060'.repeat(taken.size % 50)
    taken.set(text, made)
    return made
  }
}
/** One digit and as many noughts; with cents where it had some, as those are written too. */
const about = (n: number) => {
  if (!n) return 0
  const unit = 10 ** Math.floor(Math.log10(Math.abs(n))), round = Math.floor(Math.abs(n) / unit) * unit
  return Math.sign(n) * (round + (n % 100 && round >= 100 ? 50 : 0))
}
const moneyAbout = (m: Money): Money => {
  const amount = about(m.amount)
  if (m.kind === 'transfer') return { ...m, amount, toAmount: about(m.toAmount) }
  return m.kind === 'debt' || m.kind === 'save' ? { ...m, amount } : { ...m, amount, parts: m.parts.map(p => ({ ...p, amount: about(p.amount) })) }
}
const linesAbout = (lines: Record<string, PlanLine>, words: (text: string) => string) =>
  Object.fromEntries(Object.entries(lines).map(([id, l]) => [id, { ...l, title: words(l.title), amount: about(l.amount) }]))

const key = () => `money:${currentWorkspace() ?? ''}`
export const readShape = () => readSeen<Shape | undefined>(key(), undefined)
/** Null: there is no money any more. */
export function keepShape(data: MoneyData | null) {
  if (!data) return writeSeen(key(), null)
  const { prefs, accounts, categories, entries, plans, templates, debts, goals, owed, balances, saved } = data, words = wordsFor()
  const shape: Shape = {
    parts: {
      prefs: { ...prefs, rates: Object.fromEntries(Object.keys(prefs.rates).map(c => [c, '1'])) },
      accounts: accounts.map(a => ({ ...a, name: words(a.name), opening: about(a.opening) })), categories: categories.map(c => ({ ...c, name: words(c.name) })),
      entries: entries.slice(0, MOST).map(e => ({ ...e, title: words(e.title), note: '', receipts: [], money: moneyAbout(e.money) })),
      plans: plans.map(p => ({ ...p, lines: linesAbout(p.lines, words) })), templates: templates.map(t => ({ ...t, name: words(t.name), lines: linesAbout(t.lines, words) })),
      debts: debts.map(d => ({ ...d, person: words(d.person), opening: about(d.opening), note: '' })),
      goals: goals.map(g => ({ ...g, name: words(g.name), target: g.target && about(g.target),
        log: Object.fromEntries(Object.entries(g.log).map(([id, l]) => [id, { ...l, amount: about(l.amount) }])) })),
    },
    owed: [...owed].map(([id, d]) => [id, { entries: d.entries, total: about(d.total), back: about(d.back), left: about(d.left) }]),
    balances: [...balances].map(([id, n]) => [id, about(n)]), saved: [...saved].map(([id, n]) => [id, about(n)]),
  }
  writeSeen(key(), shape)
}
