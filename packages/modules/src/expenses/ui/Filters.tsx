import { useMemo, useState } from 'react'
import { ArrowLeftRight, HandCoins, PiggyBank, type LucideIcon } from 'lucide-react'
import { monthOf } from '@devflow/core/money/sums'
import { setParams, useRoute } from '@devflow/kit/routing/router'
import { Dropdown, SearchField, Segmented, type DropdownOption } from '@devflow/ui'
import { NO_CATEGORY, type Asked, type AskedKind } from './asked'
import type { MoneyData } from './data'
import { MONTH, MoneyMark, monthText, NONE } from './shared'

export const NOTHING: Asked = { text: '', kind: null, category: null, month: null }
/** What is chosen is in the address, so it can be opened again; what is typed is not. */
export function useAsked(): [Asked, (a: Partial<Asked>) => void] {
  const { params } = useRoute(), [text, setText] = useState('')
  const kind = params.get('kind'), category = params.get('category'), month = params.get('month')
  const asked = useMemo((): Asked => ({ text, kind: kind === 'expense' || kind === 'income' ? kind : null, category, month: month && MONTH.test(month) ? month : null }), [text, kind, category, month])
  return [asked, ({ text: typed, ...chosen }) => { if (typed !== undefined) setText(typed); if (Object.keys(chosen).length) setParams(chosen) }]
}

const OTHERS: [kind: string, label: string, icon: LucideIcon][] = [['debt', 'Loans', HandCoins], ['save', 'Savings', PiggyBank], ['transfer', 'Transfers', ArrowLeftRight]]
/** Only what some transaction has, so that none of them finds nothing. */
function categoriesOf(data: MoneyData, kind: AskedKind | null): DropdownOption[] {
  const used = new Set<string>()
  for (const { money: m } of data.entries) {
    if (!('parts' in m)) used.add(m.kind)
    else if (!kind || m.kind === kind) for (const p of m.parts) used.add(p.categoryId && data.category.has(p.categoryId) ? p.categoryId : NO_CATEGORY)
  }
  return [
    ...data.categories.filter(c => used.has(c.id)).map(c => ({ value: c.id, label: c.name, icon: <MoneyMark emoji={c.icon} color={c.color} /> })),
    ...(used.has(NO_CATEGORY) ? [{ value: NO_CATEGORY, label: NONE, icon: <MoneyMark /> }] : []),
    ...(kind ? [] : OTHERS.filter(([k]) => used.has(k)).map(([value, label, icon]) => ({ value, label, icon: <MoneyMark icon={icon} /> }))),
  ]
}

export function Filters({ data, asked, ask }: { data: MoneyData; asked: Asked; ask: (a: Partial<Asked>) => void }) {
  const categories = useMemo(() => categoriesOf(data, asked.kind), [data, asked.kind])
  const months = useMemo(() => [...new Set([...data.entries.map(monthOf), ...(asked.month ? [asked.month] : [])])].sort().reverse(), [data.entries, asked.month])
  return (
    <div className="money-filters" role="search" aria-label="Transactions">
      <SearchField aria-label="Search transactions" placeholder="Search" value={asked.text} onChange={text => ask({ text })} />
      <Segmented label="Show" value={asked.kind ?? 'all'} onChange={k => ask({ kind: k === 'all' ? null : k, category: null })}
        options={[{ value: 'all', label: 'All' }, { value: 'expense', label: 'Spent' }, { value: 'income', label: 'Earned' }]} />
      <Dropdown label="Category" value={asked.category} options={categories} placeholder="All categories" allowEmpty="All categories" onChange={category => ask({ category })} />
      <Dropdown label="Month" value={asked.month} options={months.map(m => ({ value: m, label: monthText(m) }))} placeholder="All months" allowEmpty="All months"
        onChange={month => ask({ month })} />
    </div>
  )
}
