import { useMemo, useRef, useState } from 'react'
import { Copy, ListChecks, RotateCcw } from 'lucide-react'
import { taskKey } from '../../core/model/plan'
import type { Task } from '../../core/model/schemas'
import { useProjects, useTasks } from '../../app/hooks'
import { isDoneToday } from '../../app/format'
import { useUi } from '../../app/state'
import { Button, Checkbox, Dropdown, Field, IconButton, openWindow, ScrollArea, SearchField, TextArea, WindowForm } from '../../ui'
import { copyText } from '../handoffs/HandoffBrief'
import { addPoint, dropPoint, toPick } from './lunch'
import './detail.css'

const NONE = 'none'
const stateOf = (t: Task) => (isDoneToday(t) ? 'Done today' : t.status === 'In Progress' || t.status === 'In Review' ? t.status : null)

/** Tick tasks of any project; they become a numbered list, to change and copy. The tasks stay as they are. */
function LunchForm({ title }: { title: string }) {
  const tasks = useTasks(), projects = useProjects()
  const [text, setText] = useState(''), [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [find, setFind] = useState(''), [only, setOnly] = useState<string | null>(null)
  const groups = useMemo(() => tasks && projects && toPick(tasks.list, projects), [tasks, projects])
  const words = find.trim().toLowerCase()
  const shown = groups?.filter(g => !only || (g.project?.id ?? NONE) === only)
    .map(g => ({ ...g, tasks: g.tasks.filter(t => `${taskKey(t, g.project)} ${t.title}`.toLowerCase().includes(words)) })).filter(g => g.tasks.length)
  const pick = (t: Task, on: boolean) => {
    setPicked(s => { const n = new Set(s); if (on) n.add(t.id); else n.delete(t.id); return n })
    setText(v => (on ? addPoint(v, t.title) : dropPoint(v, t.title)))
  }
  const box = useRef<HTMLTextAreaElement>(null)
  /** Starts over: the list and every tick, also of a project that isn't shown now. */
  const reset = () => {
    setText(''); setPicked(new Set())
    box.current?.focus()
    useUi.getState().toast({ text: 'List cleared', action: { label: 'Undo', run: () => { setText(text); setPicked(picked) } } })
  }
  return (
    <WindowForm size="l" title={title} onSubmit={e => { e.preventDefault(); if (text.trim()) void copyText(text, 'List copied') }}
      footer={<Button type="submit" variant="primary" icon={<Copy size={14} />} disabled={!text.trim()}>Copy</Button>}>
      <div className="lunch-pick">
        <div className="lunch-find">
          <SearchField aria-label="Find a task" placeholder="Find a task…" value={find} onChange={setFind} onKeyDown={e => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) e.preventDefault() }} />
          <Dropdown label="Project" allowEmpty="All projects" value={only} onChange={setOnly} options={(groups ?? []).map(g => ({ value: g.project?.id ?? NONE, label: g.project?.name ?? 'No project' }))} />
        </div>
        <ScrollArea className="lunch-list" focusable={false}>
          {shown?.map(g => (
            <section key={g.project?.id ?? NONE} aria-label={g.project?.name ?? 'No project'}>
              <h3>{g.project?.name ?? 'No project'}</h3>
              {g.tasks.map(t => <Checkbox key={t.id} checked={picked.has(t.id)} onChange={on => pick(t, on)} label={t.title} description={[t.number && taskKey(t, g.project), stateOf(t)].filter(Boolean).join(' · ') || undefined} />)}
            </section>
          ))}
          {shown && !shown.length && <p className="lunch-none">{words ? `No tasks match “${find.trim()}”.` : 'No open tasks.'}</p>}
        </ScrollArea>
      </div>
      <div className="lunch-text"><Field label="List">
        <TextArea ref={box} autosize rows={4} maxRows={12} placeholder="Tick tasks above" value={text} onChange={e => setText(e.target.value)} />
      </Field>
        {(!!text || picked.size > 0) && <IconButton small label="Reset the list" tooltipSide="left" className="lunch-reset" onClick={reset}><RotateCcw size={14} /></IconButton>}
      </div>
    </WindowForm>
  )
}

const open = (id: string, title: string) => openWindow(() => <LunchForm title={title} />, { id: `lunch-${id}`, icon: <ListChecks size={16} /> })
/** The two halves of the day, each a list of its own. */
export const LunchButtons = () => (
  <>
    <Button size="s" variant="quiet" className="lunch-button" onClick={() => open('before', 'Before lunch')}>Before lunch</Button>
    <Button size="s" variant="quiet" className="lunch-button" onClick={() => open('after', 'After lunch')}>After lunch</Button>
  </>
)
