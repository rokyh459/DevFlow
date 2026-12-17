import React, { useState } from 'react'
import { CalendarClock, CalendarPlus, FileText, Mail, X } from 'lucide-react'
import type { CalEvent } from '../../core/google/api'
import { BLOCK_MINUTES, startOf, taskBlocks } from '../../core/google/links'
import { isClosed } from '../../core/model/plan'
import type { GoogleRef, Task } from '../../core/model/schemas'
import { todayIso } from '../../app/format'
import { googleAct, useGoogle, useGoogleData } from '../../app/google'
import { act } from '../../app/hooks'
import { href, setParams } from '../../app/router'
import { Button, DateField, Field, Input, Modal, ModalPresence } from '../../ui'
import { time } from './calendar-time'

const ICON = { mail: Mail, event: CalendarClock, file: FileText }
const refHref = (r: GoogleRef) => (r.kind === 'mail' ? href(`google/gmail/all/${r.id}`) : r.kind === 'file' ? href(`google/drive/file/${r.id}`) : null)

/** What of Google a task is tied to, and the time planned for it. Shown only with Google connected or something linked. */
export function TaskGoogle({ task }: { task: Task }) {
  const google = useGoogle()
  const calendar = !!google?.services.includes('calendar')
  const blocks = useGoogleData<CalEvent[]>('calendar', calendar ? `blocks:${task.id}` : null, () => taskBlocks(task.id))
  const [planning, setPlanning] = useState(false)
  const refs = task.google ?? []
  if (!refs.length && !google) return null
  const upcoming = (blocks.data ?? []).filter(e => e.status !== 'cancelled' && Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00`) > Date.now()).sort((a, b) => startOf(a) - startOf(b))
  return <>
    <dt><CalendarClock size={14} />Google</dt>
    <dd className="links">
      {refs.map(r => {
        const Icon = ICON[r.kind], to = refHref(r)
        const inner = <><Icon size={13} /><span>{r.title}</span></>
        return (
          <span key={`${r.kind}${r.id}`} className="link-pill">
            {to ? <a href={to} title={r.title}>{inner}</a> : <button type="button" className="link-pill-open" title={r.title} onClick={() => setParams({ event: r.id, cal: r.calendarId ?? 'primary' })}>{inner}</button>}
            <button type="button" aria-label={`Unlink ${r.title}`} onClick={() => act('task.google.unlink', { id: task.id, ref: { kind: r.kind, id: r.id } })}><X size={11} /></button>
          </span>
        )
      })}
      {upcoming.map(e => (
        <span key={e.id} className="link-pill">
          <button type="button" className="link-pill-open" onClick={() => setParams({ event: e.id, cal: 'primary' })} title="Time planned for this task"><CalendarClock size={13} /><span>{blockWhen(e)}</span></button>
        </span>
      ))}
      {calendar && !isClosed(task) && <Button size="s" variant="ghost" icon={<CalendarPlus size={13} />} onClick={() => setPlanning(true)}>Plan time</Button>}
      {!refs.length && !calendar && <span className="faint">Nothing linked</span>}
    </dd>
    <ModalPresence>{planning && <PlanTime task={task} onClose={() => setPlanning(false)} onDone={blocks.reload} />}</ModalPresence>
  </>
}

const blockWhen = (e: CalEvent) => {
  const s = new Date(startOf(e))
  const day = s.toDateString() === new Date().toDateString() ? 'Today' : s.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return `${day}, ${time(s)}`
}

/** The next whole hour from now, in working hours if it can. */
function nextSlot() {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  if (d.getHours() < 9) d.setHours(9)
  if (d.getHours() > 17) { d.setDate(d.getDate() + 1); d.setHours(9) }
  return d
}
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function PlanTime({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone: () => void }) {
  const first = nextSlot()
  const [v, setV] = useState({ day: localDay(first), at: hhmm(first), minutes: String(BLOCK_MINUTES[task.size ?? ''] ?? 60) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const start = new Date(`${v.day}T${v.at}:00`)
    const minutes = Number(v.minutes)
    if (Number.isNaN(start.getTime())) return setError('Pick a day and a time.')
    if (!(minutes >= 15 && minutes <= 600)) return setError('Between 15 minutes and 10 hours.')
    setBusy(true)
    const r = await googleAct('calendar.block', { taskId: task.id, start: start.toISOString(), end: new Date(start.getTime() + minutes * 60_000).toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    setBusy(false)
    if (r) { onDone(); onClose() }
  }
  return (
    <Modal open onClose={onClose} title="Plan time" description="Held in your main calendar, with a link to this task." onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Plan time</Button></>}>
      <div className="form-grid">
        <Field label="Day" className="half"><DateField label="Day" value={v.day} min={todayIso()} onChange={day => day && setV({ ...v, day })} /></Field>
        <Field label="From" className="half"><Input type="time" value={v.at} onChange={e => setV({ ...v, at: e.target.value })} /></Field>
        <Field label="Minutes" hint={task.size ? `A size ${task.size} task: ${BLOCK_MINUTES[task.size]} minutes is a start.` : undefined}><Input type="number" min={15} max={600} step={15} value={v.minutes} onChange={e => setV({ ...v, minutes: e.target.value })} /></Field>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
