import React, { useState } from 'react'
import { readAmount } from '@devflow/core/money/currency'
import { act } from '@devflow/kit/data/hooks'
import { Button, EmptyState, Field, Input } from '@devflow/ui'
import { CurrencyField } from './shared'

/** Before anything can be added: what it is counted in, and what there is. */
export function Start() {
  const [currency, setCurrency] = useState<string | null>(null), [text, setText] = useState(''), [wrong, setWrong] = useState(false), [busy, setBusy] = useState(false)
  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currency) return
    const have = text.trim() ? readAmount(text, currency) : 0
    if (have === null) return setWrong(true)
    setBusy(true); await act('expenses.start', { currency, have }, { quiet: true, undo: false }); setBusy(false)
  }
  return (
    <EmptyState art="today" title="Start with what you have" actions={<form className="money-start" onSubmit={e => void start(e)}>
      <Field label="Your currency"><CurrencyField label="Main currency" placeholder="Choose a currency" value={currency} onChange={setCurrency} /></Field>
      <Field label="Money you have now" optional error={wrong ? 'Not an amount' : undefined}>
        <Input className="money-type" inputMode="decimal" autoComplete="off" placeholder="0" value={text} onChange={e => { setText(e.target.value); setWrong(false) }} /></Field>
      <Button type="submit" variant="primary" disabled={!currency} loading={busy}>Start</Button>
    </form>} />
  )
}
