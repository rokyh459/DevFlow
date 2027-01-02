import { useMemo } from 'react'
import { monthOf } from '@devflow/core/money/sums'
import { href } from '@devflow/kit/routing/router'
import { ButtonLink, Card, CardHeader } from '@devflow/ui'
import type { MoneyData } from './data'
import { EntryRow } from './EntryRow'

const MOST = 5
/** The month's newest; the page of all of them is a click away. */
export function Recent({ data, month }: { data: MoneyData; month: string }) {
  const list = useMemo(() => data.entries.filter(e => monthOf(e) === month), [data, month])
  return (
    <Card className="money-paged money-recent" aria-label="Transactions">
      <CardHeader title="Transactions" actions={data.entries.length > 0 && <ButtonLink size="s" variant="quiet" href={href('expenses/transactions', { month: list.length ? month : null })}>
        {list.length > MOST ? `See all ${list.length}` : 'See all'}</ButtonLink>} />
      {list.length ? <div className="rows money-rows">{list.slice(0, MOST).map(e => <EntryRow key={e.id} entry={e} data={data} dated />)}</div>
        : <div className="money-none"><p>Nothing spent or earned{month === data.today.slice(0, 7) ? ' yet' : ''}</p></div>}
    </Card>
  )
}
