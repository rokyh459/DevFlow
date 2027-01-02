import { Plus } from 'lucide-react'
import { moneyText } from '@devflow/core/money/currency'
import { periodOf } from '@devflow/core/money/report'
import { ListCard } from '@devflow/kit/layout/lists'
import { href } from '@devflow/kit/routing/router'
import { Button } from '@devflow/ui'
import { useMoney } from './data'
import { openEntry } from './EntryForm'
import { flowIn } from './flow'

/** Home: what was spent today and this month. */
export function MoneyCard() {
  const data = useMoney()
  if (!data?.entries.length) return null
  const say = (n: number) => moneyText(n, data.main)
  const month = flowIn(data, periodOf('month', data.today))
  const saved = [...data.saved.values()].reduce((a, b) => a + b, 0)
  const day = flowIn(data, { span: 'dates', from: data.today, to: data.today })
  return (
    <ListCard title="Your money" actions={<Button size="s" icon={<Plus size={13} />} aria-label="Add an expense" onClick={() => openEntry()}>Add</Button>}>
      <a className="money-home" href={href('expenses')}><span>Spent today</span><b>{say(day.spent)}</b></a>
      <a className="money-home" href={href('expenses')}><span>Spent this month</span><b>{say(month.spent)}</b></a>
      <a className="money-home" href={href('expenses')}><span>Left this month</span><b>{say(month.left)}</b></a>
      {saved > 0 && <a className="money-home" href={href('expenses')}><span>Savings</span><b>{say(saved)}</b></a>}
    </ListCard>
  )
}
