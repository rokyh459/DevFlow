import { useState } from 'react'
import { Copy, ListOrdered } from 'lucide-react'
import { Button, Checkbox, Field, Fold, openWindow, TextArea, WindowForm } from '@devflow/ui'
import { copyText } from '../notes/HandoffBrief'
import { joined, numbered, type DayGroup } from './days'

/** The titles as text, to change before it is copied, with the blocks to take. The tasks stay as they are. */
function DayText({ title, groups }: { title: string; groups: DayGroup[] }) {
  const [texts, setTexts] = useState(() => groups.map(g => numbered(g.tasks)))
  // Left out, a block keeps what was typed in it.
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const text = joined(groups.flatMap((g, i) => (out.has(g.key) ? [] : [{ label: g.label, text: texts[i] }])), groups.length > 1)
  const choose = (key: string, on: boolean) => setOut(was => { const next = new Set(was); if (on) next.delete(key); else next.add(key); return next })
  const area = (g: DayGroup, i: number) => (
    <TextArea autoFocus={!i} autosize rows={groups.length > 1 ? 1 : 6} maxRows={20} value={texts[i]} aria-label={groups.length > 1 ? `Tasks of ${g.label}` : undefined}
      onChange={e => setTexts(was => was.map((t, n) => (n === i ? e.target.value : t)))} />
  )
  return (
    <WindowForm size="l" title={title} onSubmit={e => { e.preventDefault(); void copyText(text, 'List copied') }}
      footer={<Button type="submit" variant="primary" icon={<Copy size={14} />} disabled={!text}>Copy</Button>}>
      {groups.length === 1 ? <Field label="Tasks">{area(groups[0], 0)}</Field> : groups.map((g, i) => (
        <div key={g.key} className="day-text">
          <Checkbox checked={!out.has(g.key)} onChange={on => choose(g.key, on)} label={g.label} />
          <Fold open={!out.has(g.key)}>{area(g, i)}</Fold>
        </div>
      ))}
    </WindowForm>
  )
}

export const openDayText = (title: string, groups: DayGroup[]) => openWindow(() => <DayText title={title} groups={groups} />, { icon: <ListOrdered size={16} /> })
