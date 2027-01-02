import { useMemo } from 'react'
import { ChevronRight, Vault, Wallet, type LucideIcon } from 'lucide-react'
import { moneyText } from '@devflow/core/money/currency'
import { dueOn } from '@devflow/core/money/plan'
import { periodOf } from '@devflow/core/money/report'
import { VAULT_ID } from '@devflow/core/money/start'
import { haveOf, monthOf } from '@devflow/core/money/sums'
import { isOn } from '@devflow/core/modules/flags'
import { Card } from '@devflow/ui'
import { AddLine } from './AddLine'
import type { MoneyData } from './data'
import { flowIn } from './flow'
import { openAccount } from './forms'
import { openGoal } from './GoalForms'
import { Leftover } from './Leftover'
import { openHave } from './HaveForm'
import { monthName } from './shared'
import { MonthBar, Sum } from './Sum'

/** What is left of the month and how that comes about, all there is, and the line that adds to it. */
export function Top({ data, month }: { data: MoneyData; month: string }) {
  const now = data.today.slice(0, 7), flow = flowIn(data, periodOf('month', `${month}-01`)), say = (n: number) => moneyText(n, data.main)
  const entries = useMemo(() => data.entries.filter(e => monthOf(e) === month), [data.entries, month])
  const have = haveOf(data.accounts, data.balances, data.main, data.prefs.rates)
  const moved = !!(flow.earned || flow.spent || flow.loans || flow.saved)
  return (
    <Card className="money-top" aria-label="The month">
      <div className="money-big">
        <p><span>{month === now ? 'Left this month' : `Left in ${monthName(month)}`}</span><b data-testid="left" data-below={flow.left < 0 || undefined}>{say(flow.left)}</b></p>
        <Tile icon={Wallet} name="You have" id="have" open="Change how much you have" onOpen={data.prefs.accounts ? undefined : () => openHave({})}>
          {[say(have.total), ...have.others.map(([code, n]) => moneyText(n, code))].join(' + ')}</Tile>
        {isOn('expenses.goals') && <Tile icon={Vault} name="Vault" id="vault" open="See the Vault" onOpen={() => openGoal({ goalId: VAULT_ID })}>{say(data.saved.get(VAULT_ID) ?? 0)}</Tile>}
      </div>
      {moved && <MonthBar flow={flow} />}
      <Sum flow={flow} main={data.main} entries={entries} />
      {month === now && <Leftover data={data} />}
      {data.prefs.accounts && <div className="money-chips">{data.accounts.filter(a => !a.archived).map(a =>
        <button key={a.id} type="button" aria-label={`Edit ${a.name}`} onClick={() => openAccount(data, a)}>{a.name} <b>{moneyText(data.balances.get(a.id) ?? 0, a.currency)}</b></button>)}</div>}
      <AddLine data={data} start={month === now ? data.today : dueOn(month, month < now ? 31 : 1)} dated={month !== now} />
    </Card>
  )
}

interface TileProps { icon: LucideIcon; name: string; id: string; open: string; onOpen?: () => void; children: string }
/** An amount that a click anywhere on it opens. */
const Tile = ({ icon: Icon, name, id, open, onOpen, children }: TileProps) => (
  <div className="money-tile">
    <span><Icon size={14} aria-hidden="true" />{name}{onOpen && <ChevronRight size={14} aria-hidden="true" />}</span>
    <b data-testid={id}>{children}</b>
    {onOpen && <button type="button" className="row-open" aria-label={open} onClick={onOpen} />}
  </div>
)
