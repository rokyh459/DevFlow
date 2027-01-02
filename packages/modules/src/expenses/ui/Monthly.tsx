import { moneyText } from '@devflow/core/money/currency'
import { dueOn, type Standing } from '@devflow/core/money/plan'
import { day } from '@devflow/kit/data/format'
import type { MoneyData } from './data'
import { openLine } from './LineForm'
import { pay, viewOf } from './pays'
import { Done, MoneyList, MoneyRow, RowButton } from './Rows'
import { markOf, MoneyMark } from './shared'

/** Bills and income that come back each month: what is still open comes first. */
export function Monthly({ data, month }: { data: MoneyData; month: string }) {
  const view = viewOf(data, month), all = [...(view?.bills ?? []), ...(view?.income ?? [])].sort((a, b) => Number(a.closed) - Number(b.closed)), say = (n: number) => moneyText(n, data.main)
  const open = (view?.bills ?? []).reduce((n, s) => n + s.left, 0)
  return <MoneyList title="Every month" said={open > 0 ? `${say(open)} to pay` : undefined} add="Add a bill or income" onAdd={() => openLine({ month, kind: 'bill' })} none="Rent, internet, salary"
    list={all} idOf={s => s.id} noun={['bill or income', 'bills and income']} row={s => <Row key={s.id} s={s} data={data} month={month} />} />
}

function Row({ s, data, month }: { s: Standing; data: MoneyData; month: string }) {
  const { line, closed } = s, c = line.categoryId ? data.category.get(line.categoryId) : undefined, due = line.day ? dueOn(month, line.day) : null, income = line.kind === 'income'
  const under = [due && day(due), !closed && s.done > 0 && `${moneyText(s.left, data.main)} left`].filter(Boolean).join(' · '), say = (n: number) => moneyText(n, data.main)
  return (
    <MoneyRow id="monthly-row" open={`Edit ${line.title}`} onOpen={() => openLine({ month, kind: line.kind, id: s.id, line })} mark={<MoneyMark {...markOf(line.kind, c)} />}
      name={line.title} under={under} late={!income && !closed && !!due && due < data.today} amount={`${income ? '+' : ''}${say(closed ? s.done : line.amount)}`}>
      {closed ? <Done>{income ? 'Received' : 'Paid'}</Done>
        : <RowButton label={`${income ? 'Received' : 'Pay'} ${line.title}`} onClick={() => pay(s, month, data)}>{income ? 'Received' : 'Pay'}</RowButton>}
    </MoneyRow>
  )
}
