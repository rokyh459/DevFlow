import type { MoneyEntry } from '@devflow/core/model/schemas'
import { moneyText, plainAmount } from '@devflow/core/money/currency'
import { guessLine, monthBeside, planFor, planView, type PlanView, type Standing } from '@devflow/core/money/plan'
import { monthOf } from '@devflow/core/money/sums'
import { isOn } from '@devflow/core/modules/flags'
import { act } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import type { MoneyData } from './data'
import { openEntry } from './EntryForm'
import { monthText } from './shared'

export const planOf = (data: MoneyData, month: string) => (isOn('expenses.plan') ? planFor(month, data.plans, data.templates, data.today.slice(0, 7)) : null)
export function viewOf(data: MoneyData, month: string): PlanView | null {
  const plan = planOf(data, month)
  return plan && planView(plan.lines, data.entries, month, data.main)
}

/** What can still be paid or come in, of the month of a day and the ones beside it: rent for January is often paid in December. */
export function openLines(data: MoneyData, kind: 'expense' | 'income', date: string, now: MoneyEntry['pays']) {
  const month = date.slice(0, 7), months = [...new Set([month, monthBeside(month, -1), monthBeside(month, 1), ...(now ? [now.month] : [])])]
  return months.flatMap(m => {
    const view = viewOf(data, m)
    return ((kind === 'income' ? view?.income : view?.bills) ?? []).filter(s => !s.closed || (now?.month === m && now.line === s.id))
      .map(s => ({ month: m, ...s, label: `${s.line.title} · ${monthText(m)}`, description: moneyText(s.closed ? s.line.amount : s.left, data.main) }))
  })
}

/** Opens the form filled in: saving it is what makes the bill paid. */
export function pay({ id, line, left }: Standing, month: string, data: MoneyData) {
  const account = line.accountId ? data.account.get(line.accountId) : undefined
  openEntry({
    kind: line.kind === 'income' ? 'income' : 'expense', title: line.title, categoryId: line.categoryId, pays: { month, line: id, part: false }, ...(account ? { accountId: account.id } : {}),
    ...(!account || account.currency === data.main ? { amount: plainAmount(left, data.main) } : {}),
  })
}

/** An entry that looks like a bill still to pay: asked, never decided. */
export function askAbout(entry: MoneyEntry, data: MoneyData) {
  const month = monthOf(entry), view = viewOf(data, month), found = view && guessLine(entry, view, data.main)
  if (!found) return
  const { title, kind } = found.line
  useUi.getState().toast({
    text: kind === 'income' ? `Is this “${title}” of this month?` : `Is this the “${title}” bill?`,
    action: { label: kind === 'income' ? 'Yes, received' : 'Yes, paid', run: () => void act('moneyEntry.update', { id: entry.id, pays: { month, line: found.id } }, { quiet: true }) },
  })
}
