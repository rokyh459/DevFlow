import { useState } from 'react'
import { Copy, ListOrdered } from 'lucide-react'
import type { Project, Task } from '../../core/model/schemas'
import { Button, Field, openWindow, TextArea, WindowForm } from '../../ui'
import { doneToday } from '../../app/format'
import { ListCard } from '../home/cards'
import { copyText } from '../handoffs/HandoffBrief'
import { numbered } from './lunch'
import { LunchButtons } from './LunchList'
import { TaskRow } from './TaskRow'

/** The titles as text, to change before it is copied. The tasks stay as they are. */
function TitlesForm({ title, text }: { title: string; text: string }) {
  const [value, setValue] = useState(text)
  return (
    <WindowForm size="l" title={title} onSubmit={e => { e.preventDefault(); void copyText(value, 'List copied') }}
      footer={<Button type="submit" variant="primary" icon={<Copy size={14} />} disabled={!value.trim()}>Copy</Button>}>
      <Field label="Tasks">
        <TextArea autoFocus autosize rows={6} maxRows={20} value={value} onChange={e => setValue(e.target.value)} />
      </Field>
    </WindowForm>
  )
}

/** What was finished today, for as long as there is something. With `lunch` it is always there, to make the lists of before and after lunch. */
export function DoneToday({ tasks, byId, projectOf, lunch }: { tasks: readonly Task[]; byId: Map<string, Task>; projectOf: (t: Task) => Project | undefined; lunch?: boolean }) {
  const done = doneToday(tasks)
  if (!done.length && !lunch) return null
  const open = () => openWindow(() => <TitlesForm title="Done today" text={numbered(done)} />, { icon: <ListOrdered size={16} /> })
  return (
    <ListCard title="Done today" count={done.length || undefined} noun={['task', 'tasks']} actions={<>{lunch && <LunchButtons />}{done.length > 0 && <Button size="s" variant="quiet" icon={<ListOrdered size={14} />} onClick={open}>As text</Button>}</>}>
      {done.length ? done.map(t => <TaskRow key={t.id} task={t} project={projectOf(t)} byId={byId} showStatus={false} />) : <p className="lunch-none">Nothing done yet today.</p>}
    </ListCard>
  )
}
