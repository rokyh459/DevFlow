import { moneyText } from '@devflow/core/money/currency'
import { VAULT_ID } from '@devflow/core/money/start'
import { leftoverOf, monthOver } from '@devflow/core/money/vault'
import { isOn } from '@devflow/core/modules/flags'
import { act } from '@devflow/kit/data/hooks'
import { plural } from '@devflow/kit/data/format'
import { setParams } from '@devflow/kit/routing/router'
import { Button } from '@devflow/ui'
import type { MoneyData } from './data'
import { monthName } from './shared'

/** What the month before this one left, or is missing: one line, until it is moved or put off. */
export function Leftover({ data }: { data: MoneyData }) {
  const now = data.today.slice(0, 7), month = monthOver(now)
  if (!isOn('expenses.goals') || data.prefs.vaultNotNow === month) return null
  const found = leftoverOf({ ...data, rates: data.prefs.rates }, data.saved.get(VAULT_ID) ?? 0, month, now)
  if (!found) return null
  const { bills, left, move } = found, name = monthName(month)
  return (
    <div className="money-left" role="status">
      <p>{bills ? `${plural(bills, 'bill')} of ${name} ${bills === 1 ? 'is' : 'are'} still open`
        : <><b>{moneyText(Math.abs(left), data.main)}</b> {left > 0 ? 'left from' : 'too much spent in'} {name}</>}</p>
      {bills ? <Button size="s" onClick={() => setParams({ month })}>Show</Button>
        : <Button size="s" onClick={() => void act('expenses.vault.move', { month })}>{move > 0 ? 'Move to Vault' : 'Take from Vault'}</Button>}
      <Button size="s" variant="ghost" onClick={() => void act('expenses.prefs.update', { vaultNotNow: month }, { quiet: true, undo: false })}>Not now</Button>
    </div>
  )
}
