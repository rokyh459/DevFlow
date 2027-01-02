import { useMemo, useState } from 'react'
import { Plus, ReceiptText } from 'lucide-react'
import type { MoneyEntry } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { groupBy } from '@devflow/core/money/sums'
import { plural, useTodayIso } from '@devflow/kit/data/format'
import { Page } from '@devflow/kit/layout/Page'
import { Button, Card, EmptyState, Ghost, Pager } from '@devflow/ui'
import { foundIn, partIn, sumsOf, type Asked } from './asked'
import { useMoney, type MoneyData } from './data'
import { openEntry } from './EntryForm'
import { EntryRow } from './EntryRow'
import { Filters, NOTHING, useAsked } from './Filters'
import { More } from './More'
import { Sum } from './Sum'

const SIZES = [25, 50, 100]
const dayText = (d: string, today: string) => (d === today ? 'Today'
  : new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }))

/** #/expenses/transactions: all of them, or those that are asked for. */
export function Transactions({ data }: { data: MoneyData | undefined }) {
  const [asked, ask] = useAsked(), list = useMemo(() => data && foundIn(data, asked), [data, asked])
  const add = <Button size="s" variant="primary" icon={<Plus size={14} />} onClick={() => openEntry()}>Add</Button>
  return (
    <Page title="Transactions" icon={ReceiptText} actions={<>{add}<More data={data} entries={list} /></>}>
      {data && !data.entries.length ? <EmptyState art="timeline" title="No transactions yet" actions={add} />
        : <Ghost on={!data}><Found asked={asked} ask={ask} /></Ghost>}
    </Page>
  )
}

function Found({ asked, ask }: { asked: Asked; ask: (a: Partial<Asked>) => void }) {
  const data = useMoney(), list = useMemo(() => (data ? foundIn(data, asked) : []), [data, asked])
  if (!data) return null
  return (
    <div className="money-month">
      <Filters data={data} asked={asked} ask={ask} />
      <Card className="money-days" aria-label="Transactions">
        {list.length ? <Days key={JSON.stringify(asked)} data={data} list={list} category={asked.category} />
          : <EmptyState art="search" compact title={asked.text.trim() ? `Nothing found for “${asked.text.trim()}”` : 'Nothing found'}
              actions={<Button size="s" onClick={() => ask(NOTHING)}>Show all</Button>} />}
      </Card>
    </div>
  )
}

/** Newest day first, a page at a time, under what all of them come to. */
function Days({ data, list, category }: { data: MoneyData; list: MoneyEntry[]; category: string | null }) {
  const [page, setPage] = useState(1), [size, setSize] = useState(SIZES[0]), today = useTodayIso()
  const pages = Math.ceil(list.length / size), at = Math.min(page, pages)
  const all = useMemo(() => groupBy(list, e => e.date), [list]), days = groupBy(list.slice((at - 1) * size, at * size), e => e.date)
  return (
    <>
      <header className="money-found-head"><h2>{plural(list.length, 'transaction')}</h2>
        <Sum flow={sumsOf(data, list, category)} main={data.main} entries={list} total /></header>
      {[...days].map(([date, own]) => {
        // Of all that day has here, also when some of it is on another page.
        const { left } = sumsOf(data, all.get(date)!, category)
        return (
          <section key={date} aria-label={dayText(date, today)}>
            <h3><span>{dayText(date, today)}{date > today && ' · Upcoming'}</span><b>{left > 0 && '+'}{left < 0 && '−'}{moneyText(Math.abs(left), data.main)}</b></h3>
            <div className="rows">{own.map(e => <EntryRow key={e.id} entry={e} data={data} part={partIn(e, category, data)} />)}</div>
          </section>
        )
      })}
      {list.length > SIZES[0] && <Pager page={at} pageCount={pages} pageSize={size} pageSizes={SIZES} total={list.length} noun={['transaction', 'transactions']} detached
        onPage={setPage} onPageSize={n => { setSize(n); setPage(1) }} />}
    </>
  )
}
