import { HandCoins } from 'lucide-react'
import type { MoneyDebt } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { stillOwed } from '@devflow/core/money/sums'
import { day } from '@devflow/kit/data/format'
import type { MoneyData } from './data'
import { openLoan, openPayment } from './LoanForms'
import { MoneyList, MoneyRow, RowButton } from './Rows'
import { MoneyMark } from './shared'

const isPaid = (d: MoneyDebt, data: MoneyData) => { const s = data.owed.get(d.id); return !!s && s.total > 0 && s.left <= 0 }

export function Loans({ data }: { data: MoneyData }) {
  const list = [...data.debts].sort((a, b) => Number(isPaid(a, data)) - Number(isPaid(b, data)) || a.person.localeCompare(b.person))
  const owed = stillOwed(data.debts, data.owed), say = (n: number) => moneyText(n, owed!.currency)
  const said = owed ? [owed.lent && `${say(owed.lent)} owed to you`, owed.borrowed && `you owe ${say(owed.borrowed)}`].filter(Boolean).join(' · ') : undefined
  return <MoneyList title="Loans" said={said} add="Add a loan" onAdd={() => openLoan({})} none="Money lent or borrowed" list={list} idOf={d => d.id} noun={['loan', 'loans']}
    row={d => <Row key={d.id} d={d} data={data} />} />
}

function Row({ d, data }: { d: MoneyDebt; data: MoneyData }) {
  const { total, back, left } = data.owed.get(d.id) ?? { total: d.opening, back: 0, left: d.opening }, paid = isPaid(d, data), say = (n: number) => moneyText(n, d.currency), lent = d.way === 'lent'
  const open = () => openLoan({ debt: d }), who = paid ? (lent ? 'You lent' : 'You borrowed') : lent ? 'Owes you' : 'You owe'
  return (
    <MoneyRow id="loan-row" open={`Edit the loan of ${d.person}`} onOpen={open} mark={<MoneyMark icon={HandCoins} />} name={d.person} late={!paid && !!d.due && d.due < data.today}
      under={[who, paid && 'Paid back', !paid && d.due && `due ${day(d.due)}`, paid && left < 0 && `${say(-left)} too much came back`].filter(Boolean).join(' · ')}
      done={paid} part={back > 0 && !paid ? { of: back / total, tone: 'saved' } : undefined} amount={total ? say(paid ? total : left) : undefined} of={back > 0 && !paid ? `of ${say(total)}` : undefined}>
      {!total ? <RowButton label={`Set the amount of ${d.person}`} onClick={open}>Set the amount</RowButton> : !paid && <RowButton label={lent ? `${d.person} paid back` : `Pay back ${d.person}`} onClick={() => openPayment({ debt: d })}>{lent ? 'Paid back' : 'Pay back'}</RowButton>}
    </MoneyRow>
  )
}
