import { plainAmount } from '@devflow/core/money/currency'
import { Checkbox, Dropdown, Field } from '@devflow/ui'
import type { MoneyData } from './data'
import type { Draft } from '../draft'
import { openLines } from './pays'

/** Which bill of the plan this pays, or which income it is. Not there while nothing is open. */
export function PaysField({ v, set, data }: { v: Draft; set: (p: Partial<Draft>) => void; data: MoneyData }) {
  const income = v.kind === 'income', lines = openLines(data, income ? 'income' : 'expense', v.date, v.pays), key = v.pays ? `${v.pays.month}|${v.pays.line}` : null
  if (!lines.length) return null
  const pick = (value: string | null) => {
    const found = lines.find(l => `${l.month}|${l.id}` === value)
    if (!found) return set({ pays: null })
    const { line } = found, account = v.accountId ? data.account.get(v.accountId) : undefined
    set({
      pays: { month: found.month, line: found.id, part: false }, title: v.title || line.title, categoryId: v.categoryId ?? line.categoryId,
      ...(!v.amount && account?.currency === data.main ? { amount: plainAmount(found.closed ? line.amount : found.left, data.main) } : {}),
    })
  }
  return <>
    <Field label={income ? 'Expected income' : 'Bill'} optional><Dropdown label={income ? 'Expected income' : 'Bill'} allowEmpty="None" value={key} onChange={pick}
      options={lines.map(l => ({ value: `${l.month}|${l.id}`, label: l.label, description: l.description }))} /></Field>
    {v.pays && <Checkbox checked={v.pays.part} onChange={part => set({ pays: { ...v.pays!, part } })} label="Part payment" description="The rest stays open" />}
  </>
}
