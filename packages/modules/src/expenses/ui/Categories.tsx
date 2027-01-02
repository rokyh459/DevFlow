import { useMemo } from 'react'
import { moneyText } from '@devflow/core/money/currency'
import { spentRows } from '@devflow/core/money/plan'
import { periodOf } from '@devflow/core/money/report'
import { isOn } from '@devflow/core/modules/flags'
import type { MoneyData } from './data'
import { flowIn } from './flow'
import { openCategory } from './forms'
import { openLine } from './LineForm'
import { viewOf } from './pays'
import { MoneyList, MoneyRow } from './Rows'
import { categoryName, MoneyMark } from './shared'

/** Amber once little of it is left. */
const partOf = (done: number, most: number) => ({ of: done / most, tone: done > most ? 'over' as const : done >= most * 0.85 ? 'near' as const : undefined })

export function Categories({ data, month }: { data: MoneyData; month: string }) {
  const list = useMemo(() => {
    const flow = flowIn(data, periodOf('month', `${month}-01`))
    return spentRows(flow, viewOf(data, month)?.budgets ?? [], data.category)
  }, [data, month])
  const limits = isOn('expenses.plan'), say = (n: number) => moneyText(n, data.main)
  return <MoneyList title="Categories" add={limits ? 'Set a limit' : 'Add a category'} onAdd={() => (limits ? openLine({ month, kind: 'budget' }) : openCategory())} none="What you spend on each"
    list={list} idOf={r => r.id ?? ''} noun={['category', 'categories']} row={({ id, done, limit }) => {
      const c = id ? data.category.get(id) : undefined, name = categoryName(data, id), left = limit ? limit.line.amount - done : 0
      return <MoneyRow key={id ?? ''} id="category-row" open={limit ? `Change the limit of ${name}` : limits ? `Set a limit for ${name}` : `Edit ${name}`}
        onOpen={c && (() => (limits ? openLine({ month, kind: 'budget', categoryId: c.id, ...limit }) : openCategory(c)))} mark={<MoneyMark emoji={c?.icon} color={c?.color} />} name={name}
        under={limit && (left < 0 ? `${say(-left)} over` : `${say(left)} left`)} late={left < 0} part={limit && partOf(done, limit.line.amount)}
        amount={say(done)} of={limit && `of ${say(limit.line.amount)}`} />
    }} />
}
