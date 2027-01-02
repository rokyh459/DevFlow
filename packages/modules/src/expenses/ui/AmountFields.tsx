import { Field, Input } from '@devflow/ui'
import type { MoneyData } from './data'
import type { Draft, Trouble } from '../draft'

/** How much, and what that is in the account's currency and the main one where they differ. */
export function AmountFields({ v, set, data, trouble }: { v: Draft; set: (p: Partial<Draft>) => void; data: MoneyData; trouble: Trouble }) {
  const from = v.accountId ? data.account.get(v.accountId) : undefined, to = v.toAccountId ? data.account.get(v.toAccountId) : undefined
  const own = from?.currency ?? data.main, asked = v.currency ?? own, transfer = v.kind === 'transfer'
  const type = { inputMode: 'decimal', autoComplete: 'off', className: 'money-type' } as const
  return <>
    <Field label={asked === data.main ? 'Amount' : `Amount in ${asked}`} required error={trouble.amount}>
      <Input {...type} autoFocus value={v.amount} onChange={e => set({ amount: e.target.value })} /></Field>
    {!transfer && asked !== own && <Field label={data.prefs.accounts ? `Taken from ${from?.name}, in ${own}` : `What that was in ${own}`} required error={trouble.taken}>
      <Input {...type} value={v.taken} onChange={e => set({ taken: e.target.value })} /></Field>}
    {!transfer && own !== data.main && <Field label={`1 ${own} in ${data.main}`} required error={trouble.rate}>
      <Input {...type} value={v.rate} placeholder={data.prefs.rates[own]} onChange={e => set({ rate: e.target.value })} /></Field>}
    {transfer && from && to && from.currency !== to.currency && <Field label={`Arrived in ${to.name}, in ${to.currency}`} required error={trouble.toAmount}>
      <Input {...type} value={v.toAmount} onChange={e => set({ toAmount: e.target.value })} /></Field>}
  </>
}
