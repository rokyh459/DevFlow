import { PiggyBank, Vault } from 'lucide-react'
import { moneyText } from '@devflow/core/money/currency'
import { VAULT_ID } from '@devflow/core/money/start'
import { day } from '@devflow/kit/data/format'
import type { MoneyData } from './data'
import { openGoal, openSaved } from './GoalForms'
import { Done, MoneyList, MoneyRow, RowButton } from './Rows'
import { MoneyMark } from './shared'

export function Savings({ data }: { data: MoneyData }) {
  const say = (n: number) => moneyText(n, data.main), all = [...data.saved.values()].reduce((a, b) => a + b, 0)
  return <MoneyList title="Savings" said={all ? `${say(all)} saved` : undefined} add="Add a goal" onAdd={() => openGoal({})}
    none="Nothing to save for yet" list={data.goals} idOf={g => g.id} noun={['goal', 'goals']}
    row={g => {
      const saved = data.saved.get(g.id) ?? 0, vault = g.id === VAULT_ID
      return <MoneyRow key={g.id} id="goal-row" open={vault ? 'Open the Vault' : `Edit ${g.name}`} onOpen={() => openGoal({ goalId: g.id })} name={g.name}
        mark={<MoneyMark emoji={g.icon} icon={vault ? Vault : PiggyBank} />} under={g.date ? `By ${day(g.date)}` : undefined}
        part={g.target ? { of: saved / g.target, tone: 'saved' } : undefined} amount={say(saved)} of={g.target ? `of ${say(g.target)}` : undefined}>
        {g.target && saved >= g.target ? <Done>Reached</Done> : <RowButton plain label={`Add to ${g.name}`} onClick={() => openSaved({ goalId: g.id })}>Add</RowButton>}</MoneyRow>
    }} />
}
