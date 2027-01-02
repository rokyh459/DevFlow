import type { MoneyEntry } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { cameIn, worthOf } from '@devflow/core/money/sums'
import { day } from '@devflow/kit/data/format'
import type { MoneyData } from './data'
import { openEntry } from './EntryForm'
import { amountText, MoneyMark, NONE, wordsOf } from './shared'

/** One transaction. A click opens it. `part`: only so much of it is for the category that is asked for. */
export function EntryRow({ entry: e, data, dated, part }: { entry: MoneyEntry; data: MoneyData; dated?: boolean; part?: number | null }) {
  const { title, category, account, mark } = wordsOf(e, data), worth = e.money.currency === data.main ? null : worthOf(e, data.main)
  const under = [dated && (e.date === data.today ? 'Today' : day(e.date)), title !== category && category !== NONE && category, data.prefs.accounts && account, e.note].filter(Boolean).join(' · ')
  return (
    <div className="row money-row" data-testid="money-row">
      <button type="button" className="row-open" aria-label={`${title}, ${amountText(e)}`} onClick={() => openEntry(e)} />
      <MoneyMark {...mark} />
      <div className="routine-text"><span className="routine-habit-title">{title}</span>{under && <span className="routine-meta money-under">{under}</span>}</div>
      <span className="money-amount" data-in={cameIn(e) || undefined}>{amountText(e, part)}{part != null && <small>of {moneyText(e.money.amount, e.money.currency)}</small>}
        {part == null && worth && worth !== 'unknown' && <small>{moneyText(Math.abs(worth.amount), data.main)}</small>}</span>
    </div>
  )
}
