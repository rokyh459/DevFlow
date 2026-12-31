import React, { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { plusDays } from '@devflow/core/routine/day'
import type { Unfinished } from '@devflow/core/routine/plan'
import { act } from '@devflow/kit/data/hooks'
import { Button, Card, CardHeader, Select } from '@devflow/ui'
import { dayText } from './shared'

const key = (u: Unfinished) => `${u.date}:${u.id}`
/** Asks where each unfinished block goes: a day, or off the plan. `first`: the day that is proposed. */
export function Carry({ left, today, first, title, hint }: { left: Unfinished[]; today: string; first: string; title: string; hint?: string }) {
  const [to, setTo] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const name = (d: string) => (d === today ? 'Today' : d === plusDays(today, 1) ? 'Tomorrow' : dayText(d))
  const options = [...Array.from({ length: 8 }, (_, n) => plusDays(today, n)).filter(d => d >= first).map(d => ({ value: d, label: name(d) })), { value: 'drop', label: 'Drop it' }]
  const save = async () => {
    setBusy(true)
    await act('day.carry', { items: left.map(u => { const v = to[key(u)] ?? first; return { date: u.date, id: u.id, to: v === 'drop' ? null : v } }) })
    setBusy(false)
  }
  return (
    <Card className="day-unfinished" aria-label={title}>
      <CardHeader title={title} description={hint} actions={<Button small loading={busy} onClick={() => void save()}>{left.length === 1 ? 'Move it' : 'Move them'}</Button>} />
      <ul>{left.map(u => (
        <li key={key(u)}>
          <span className="key-icon home-sign" data-tone="amber" aria-hidden="true"><CalendarClock size={16} /></span>
          <span className="routine-text"><span className="routine-habit-title">{u.title}</span>{u.date !== today && <span className="routine-meta">Planned for {dayText(u.date)}</span>}</span>
          <Select size="s" label={`Where ${u.title} goes`} value={to[key(u)] ?? first} options={options} onChange={v => v && setTo(x => ({ ...x, [key(u)]: v }))} />
        </li>))}</ul>
    </Card>
  )
}
