import { Plus } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { totalsOf } from '@devflow/core/money/sums'
import { Button, Card, EmptyState, Ghost, StatCard } from '@devflow/ui'
import { useMoney } from './data'
import { openEntry } from './EntryForm'
import { EntryRow } from './EntryRow'
import { Start } from './Start'

const MOST = 200

/** The Expenses tab of a project: what it cost and brought in, all of its time. */
export function ProjectCosts({ project }: { project: Project }) {
  const data = useMoney()
  if (data === null) return <Start />
  if (!data) return <Ghost><ProjectCosts project={project} /></Ghost>
  const own = data.entries.filter(e => e.projectId === project.id), { earned, spent, left } = totalsOf(own, data.main), charge = totalsOf(own.filter(e => e.billable), data.main).spent
  const add = <Button size="s" variant="primary" icon={<Plus size={14} />} onClick={() => openEntry({ projectId: project.id })}>Add</Button>
  if (!own.length) return <EmptyState art="timeline" title="No expenses yet" actions={add} />
  return (
    <div className="money-month">
      <div className="money-stats">
        <StatCard label="Earned" value={moneyText(earned, data.main)} /><StatCard label="Spent" value={moneyText(spent, data.main)} hint={charge ? `${moneyText(charge, data.main)} to charge`
          : undefined} />
        <StatCard label="Left" value={moneyText(left, data.main)} />
      </div>
      <Card className="money-list"><header>{add}</header>
        <div className="rows">{own.slice(0, MOST).map(e => <EntryRow key={e.id} entry={e} data={data} dated />)}</div>{own.length > MOST && <p
          className="routine-none">The newest {MOST} of {own.length}</p>}</Card>
    </div>
  )
}
