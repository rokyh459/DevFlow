import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useGhosted } from '@devflow/ui'
import type { MoneyAccount, MoneyCategory, MoneyDebt, MoneyEntry, MoneyGoal, MoneyPlan, MoneyTemplate } from '@devflow/core/model/schemas'
import { getMoneyPrefs, type MoneyPrefs } from '@devflow/core/money/prefs'
import { balancesOf, debtsOf, savedOf, type DebtStanding } from '@devflow/core/money/sums'
import { withVault } from '@devflow/core/money/vault'
import { useRecords } from '@devflow/kit/data/hooks'
import { useTodayIso } from '@devflow/kit/data/format'
import { readShape } from './seen'

export interface MoneyData {
  prefs: MoneyPrefs
  /** The main currency, which totals are in. */
  main: string
  accounts: MoneyAccount[]
  categories: MoneyCategory[]
  /** Newest first. */
  entries: MoneyEntry[]
  /** Empty while the month plan is off. */
  plans: MoneyPlan[]
  templates: MoneyTemplate[]
  debts: MoneyDebt[]
  /** The Vault first. */
  goals: MoneyGoal[]
  debt: ReadonlyMap<string, MoneyDebt>
  /** What is left of each loan. */
  owed: ReadonlyMap<string, DebtStanding>
  goal: ReadonlyMap<string, MoneyGoal>
  /** What is set aside for each goal. */
  saved: ReadonlyMap<string, number>
  account: ReadonlyMap<string, MoneyAccount>
  category: ReadonlyMap<string, MoneyCategory>
  /** What is in each account today: what is written down for a later day isn't in it yet. */
  balances: ReadonlyMap<string, number>
  today: string
}

/** What is read, before anything is worked out from it. */
export type MoneyParts = Pick<MoneyData, 'prefs' | 'accounts' | 'categories' | 'entries' | 'plans' | 'templates' | 'debts' | 'goals'>

const GHOST: MoneyPrefs = { currency: 'USD', rates: {}, accounts: false, vaultNotNow: null }
const byOrder = <T extends { order: number; id: string }>(list: T[]) => [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))

const madeOf = ({ prefs, accounts, categories, entries, plans, templates, debts, goals: kept }: MoneyParts, main: string, today: string): MoneyData => {
  const goals = withVault([...kept].sort((a, b) => a.name.localeCompare(b.name)))
  return {
    debts, goals, debt: new Map(debts.map(d => [d.id, d])), owed: debtsOf(debts, entries),
    goal: new Map(goals.map(g => [g.id, g])), saved: savedOf(goals, entries),
    prefs, main, today, plans, templates: [...templates].sort((a, b) => a.name.localeCompare(b.name)), accounts: byOrder(accounts), categories: byOrder(categories),
    entries: [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    account: new Map(accounts.map(a => [a.id, a])), category: new Map(categories.map(c => [c.id, c])),
    balances: balancesOf(accounts, entries.filter(e => e.date <= today)),
  }
}

/** What the page looked like last time, for its skeleton; undefined the first time. */
export const seenMoney = (today: string): MoneyData | undefined => {
  const seen = readShape()
  return seen?.parts.prefs.currency ? { ...madeOf(seen.parts, seen.parts.prefs.currency, today), owed: new Map(seen.owed), saved: new Map(seen.saved ?? []), balances: new Map(seen.balances) }
    : undefined
}

/** Undefined while it is read; null until a main currency is chosen. */
export function useMoney(): MoneyData | null | undefined {
  const ghosted = useGhosted(), today = useTodayIso()
  const read = useLiveQuery(getMoneyPrefs, []), prefs = ghosted ? GHOST : read
  const accounts = useRecords('moneyAccount'), categories = useRecords('moneyCategory'), entries = useRecords('moneyEntry')
  const plans = useRecords('moneyPlan'), templates = useRecords('moneyTemplate'), debts = useRecords('moneyDebt'), goals = useRecords('moneyGoal')
  return useMemo(() => {
    if (prefs && !prefs.currency) return null
    const seen = ghosted ? seenMoney(today) : undefined
    if (seen) return seen
    if (!prefs?.currency || !accounts || !categories || !entries || !plans || !templates || !debts || !goals) return undefined
    return madeOf({ prefs, accounts, categories, entries, plans, templates, debts, goals }, prefs.currency, today)
  }, [ghosted, prefs, accounts, categories, entries, plans, templates, debts, goals, today])
}
