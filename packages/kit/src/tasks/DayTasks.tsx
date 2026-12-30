import { ListOrdered, Plus } from 'lucide-react'
import type { Project, Task } from '@devflow/core/model/schemas'
import { Button, Card, CardHeader, EmptyState, Paged, Segmented } from '@devflow/ui'
import { plusDays } from '../calendar/time'
import { doneToday, useTodayIso } from '../data/format'
import { moduleCommands } from '../registry/registry'
import { setParams, useRoute } from '../routing/router'
import { daysOf, doneGroups, type DayGroup, type DayTab } from './days'
import { openDayText } from './DayText'
import { TaskRow } from './TaskRow'
import './day-tasks.css'

const NAME: Record<DayTab, string> = { today: 'Today', tomorrow: 'Tomorrow', done: 'Done' }
const NOTHING: Record<DayTab, string> = { today: 'Nothing due today', tomorrow: 'Nothing due tomorrow', done: 'Nothing done yet today' }
const TABS: DayTab[] = ['today', 'tomorrow', 'done']
const countOf = (groups: DayGroup[]) => groups.reduce((n, g) => n + g.tasks.length, 0)

const progress = (g: DayGroup) => (g.key === 'late' ? g.tasks.length : `${g.tasks.filter(t => t.status === 'Done').length}/${g.tasks.length}`)

/** Today and tomorrow by block, and what was done today. Not there when all three are empty. */
export function DayTasks({ tasks, finished = tasks, byId, projectOf }: {
  tasks: readonly Task[]
  /** Where what was done today is looked for, when that is more than what is planned. */
  finished?: readonly Task[]
  byId: Map<string, Task>; projectOf: (t: Task) => Project | undefined
}) {
  const asked = useRoute().params.get('day'), tab = TABS.find(t => t === asked) ?? 'today'
  const today = useTodayIso(), days = daysOf(tasks, today), done = doneToday(finished)
  const counts: Record<DayTab, number> = { today: countOf(days.today), tomorrow: countOf(days.tomorrow), done: done.length }
  if (!counts.today && !counts.tomorrow && !counts.done) return null
  // What was done is one list, the latest first.
  const groups: DayGroup[] = tab === 'done' ? [{ key: 'done', label: '', tasks: done }] : days[tab]
  const rows = groups.flatMap(group => group.tasks.map(task => ({ task, group })))
  const text = () => openDayText(tab === 'done' ? 'Done today' : NAME[tab], tab === 'done' ? doneGroups(finished) : days[tab])
  return (
    <Card className="home-list day-tasks">
      <CardHeader title="Tasks" actions={<>
        <Segmented<DayTab> size="s" label="Day" value={tab} onChange={v => setParams({ day: v === 'today' ? null : v }, true)}
          options={TABS.map(value => ({ value, label: <>{NAME[value]}<span className="tab-count">{counts[value]}</span></> }))} />
        <Button size="s" variant="quiet" icon={<ListOrdered size={14} />} disabled={!rows.length} onClick={text}>As text</Button>
      </>} />
      {rows.length ? <Paged key={tab} items={rows} size={10} noun={['task', 'tasks']} label={`Pages of ${NAME[tab]}`}>{page => (
        <div className="rows">{groups.filter(g => page.some(r => r.group === g)).map(g => (
          <section key={g.key} className="day-block" aria-label={g.label || undefined}>
            {g.label && <h3 data-late={g.key === 'late' || undefined}>{g.label}<span>{progress(g)}</span></h3>}
            <div className="rows">{page.filter(r => r.group === g).map(({ task: t }) => (
              <TaskRow key={t.id} task={t} project={projectOf(t)} byId={byId} showStatus={tab !== 'done'} onDay={g.key !== 'late' && tab !== 'done'} />))}</div>
          </section>))}</div>)}</Paged>
        : <EmptyState key={tab} compact art={tab} title={NOTHING[tab]} actions={tab !== 'done' && (
          <Button size="s" icon={<Plus size={14} />} onClick={() => void moduleCommands['new.task'](tab === 'today' ? today : plusDays(today, 1))}>Add a task</Button>)} />}
    </Card>
  )
}
