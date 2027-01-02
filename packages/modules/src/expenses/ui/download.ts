import type { MoneyEntry } from '@devflow/core/model/schemas'
import { toSheet } from '@devflow/core/export/csv'
import { plainAmount } from '@devflow/core/money/currency'
import { cameIn } from '@devflow/core/money/sums'
import { download } from '@devflow/kit/data/format'
import type { MoneyData } from './data'
import { wordsOf } from './shared'

/** Every transaction, or some of them, with the names the import looks for. */
export function csvOf(data: MoneyData, entries: readonly MoneyEntry[] = data.entries): string {
  const rows = entries.map(e => {
    const { title, category, account } = wordsOf(e, data), { amount, currency } = e.money
    return [e.date, title, Number(plainAmount(cameIn(e) ? amount : -amount, currency)), currency, category, account, e.note]
  })
  return toSheet([['Date', 'Description', 'Amount', 'Currency', 'Category', 'Account', 'Note'], ...rows])
}
export const saveCsv = (data: MoneyData, entries?: readonly MoneyEntry[]) => download(`expenses-${data.today}.csv`, csvOf(data, entries), 'text/csv')
