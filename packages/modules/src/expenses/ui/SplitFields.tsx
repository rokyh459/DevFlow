import { Plus, Split, X } from 'lucide-react'
import type { MoneyAccount } from '@devflow/core/model/schemas'
import { moneyText, plainAmount } from '@devflow/core/money/currency'
import { Button, IconButton, Input } from '@devflow/ui'
import type { MoneyData } from './data'
import { leftOf, type Draft, type DraftPart } from '../draft'
import { CategoryField } from './CategoryField'

/** One payment over several categories. */
export function SplitFields({ v, set, data, account, error }: { v: Draft; set: (p: Partial<Draft>) => void; data: MoneyData; account: MoneyAccount; error?: string }) {
  const { split } = v, left = leftOf(v, account), kind = v.kind === 'income' ? 'income' : 'expense'
  const rest = (n: number) => (n > 0 ? plainAmount(n, account.currency) : '')
  const start = () => set({ split: [{ categoryId: v.categoryId, amount: '' }, { categoryId: null, amount: '' }] })
  if (!split) return <Button size="s" className="money-split-start" icon={<Split size={14} />} onClick={start}>Split over categories</Button>
  const put = (i: number, p: Partial<DraftPart>) => set({ split: split.map((x, n) => (n === i ? { ...x, ...p } : x)) })
  const drop = (i: number) => { const next = split.filter((_, n) => n !== i); set(next.length > 1 ? { split: next } : { split: null, categoryId: next[0].categoryId }) }
  return (
    <div className="money-split" role="group" aria-label="Split over categories">
      {split.map((p, i) => <div key={i}>
        <CategoryField data={data} kind={kind} label={`Category ${i + 1}`} allowEmpty="No category" value={p.categoryId} onChange={categoryId => put(i, { categoryId })} />
        <Input aria-label={`Amount ${i + 1}`} className="money-type" inputMode="decimal" autoComplete="off" value={p.amount} placeholder={rest(left) || '0'}
          onFocus={() => { if (!p.amount && left > 0 && i === split.length - 1) put(i, { amount: rest(left) }) }}
          onChange={e => put(i, { amount: e.target.value })} />
        <IconButton small label={`Remove part ${i + 1}`} onClick={() => drop(i)}><X size={14} /></IconButton>
      </div>)}
      <footer><Button size="s" variant="ghost" icon={<Plus size={14} />} onClick={() => set({ split: [...split, { categoryId: null, amount: rest(left) }] })}>Add a part</Button>
        {left !== 0 && <span role="status" data-wrong={!!error || left < 0 || undefined}>
          {left > 0 ? `${moneyText(left, account.currency)} left` : `${moneyText(-left, account.currency)} too much`}</span>}</footer>
    </div>
  )
}
