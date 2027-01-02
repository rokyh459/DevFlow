import { ChevronLeft, ChevronRight, Wallet } from 'lucide-react'
import { monthBeside } from '@devflow/core/money/plan'
import { isOn } from '@devflow/core/modules/flags'
import { useTodayIso } from '@devflow/kit/data/format'
import { Page } from '@devflow/kit/layout/Page'
import { setParams, useRoute } from '@devflow/kit/routing/router'
import { Button, Ghost, IconButton } from '@devflow/ui'
import { Categories } from './Categories'
import { useMoney, type MoneyData } from './data'
import { Loans } from './Loans'
import { Monthly } from './Monthly'
import { More } from './More'
import { Recent } from './Recent'
import { Savings } from './Savings'
import { MONTH, monthText } from './shared'
import { Top } from './Top'

/** All of Expenses: a month, what comes every month, categories, savings, loans, and what was paid last. `?month=` says which. */
export function Money({ data }: { data: MoneyData | undefined }) {
  const { params } = useRoute(), now = useTodayIso().slice(0, 7), asked = params.get('month'), month = asked && MONTH.test(asked) ? asked : now
  const to = (m: string) => setParams({ month: m === now ? null : m })
  return (
    <Page title="Expenses" icon={Wallet} views={<span className="day-nav money-nav">
      {month !== now && <Button small variant="ghost" onClick={() => to(now)}>This month</Button>}
      <IconButton small label="The month before" onClick={() => to(monthBeside(month, -1))}><ChevronLeft size={15} /></IconButton>
      <b aria-live="polite">{monthText(month)}</b>
      <IconButton small label="The month after" onClick={() => to(monthBeside(month, 1))}><ChevronRight size={15} /></IconButton>
    </span>} actions={<More data={data} />}>
      <Ghost on={!data}><Month month={month} /></Ghost>
    </Page>
  )
}

function Month({ month }: { month: string }) {
  const data = useMoney()
  if (!data) return null
  return (
    <div className="money-month">
      <Top key={month} data={data} month={month} />
      <div className="money-cols">
        <Recent data={data} month={month} />{isOn('expenses.plan') && <Monthly data={data} month={month} />}<Categories data={data} month={month} />
        {isOn('expenses.goals') && <Savings data={data} />}{isOn('expenses.loans') && <Loans data={data} />}
      </div>
    </div>
  )
}
