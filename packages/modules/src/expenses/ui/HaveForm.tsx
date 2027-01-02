import React, { useState } from 'react'
import { Wallet } from 'lucide-react'
import { plainAmount, readAmount } from '@devflow/core/money/currency'
import { haveOf } from '@devflow/core/money/sums'
import { act } from '@devflow/kit/data/hooks'
import { Button, Field, Input, WindowForm, windowKind } from '@devflow/ui'
import { useMoney, type MoneyData } from './data'

export const openHave = windowKind('money-have', (_: object) => ({ content: close => <HaveWindow onClose={close} />, icon: <Wallet size={16} />, id: 'money-have' }))
function HaveWindow({ onClose }: { onClose: () => void }) {
  const data = useMoney()
  return data ? <HaveForm data={data} onClose={onClose} /> : null
}
function HaveForm({ data, onClose }: { data: MoneyData; onClose: () => void }) {
  const { total } = haveOf(data.accounts, data.balances, data.main, data.prefs.rates), [text, setText] = useState(plainAmount(total, data.main)), [wrong, setWrong] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const typed = readAmount(text, data.main)
    if (typed === null) return setWrong(true)
    // What is in other currencies stays as it is.
    const foreign = total - haveOf(data.accounts.filter(a => a.currency === data.main), data.balances, data.main, {}).total
    if (await act('expenses.have', { amount: typed - foreign, today: data.today })) onClose()
  }
  return (
    <WindowForm name="You have" title="How much do you have now?" onSubmit={save} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}>
      <div className="form-grid"><Field label={`Amount in ${data.main}`} required error={wrong ? 'Not an amount' : undefined} hint="Not earned or spent">
        <Input autoFocus className="money-type" inputMode="decimal" autoComplete="off" value={text} onChange={e => { setText(e.target.value); setWrong(false) }} /></Field></div>
    </WindowForm>
  )
}
