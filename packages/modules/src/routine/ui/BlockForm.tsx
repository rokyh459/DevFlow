import { isOn } from '@devflow/core/modules/flags'
import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowUpRight, CalendarClock, Check, Play, RotateCcw, Timer, Trash2 } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { BLOCK_MINUTES } from '@devflow/core/model/plan'
import { plusDays } from '@devflow/core/routine/day'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { act } from '@devflow/kit/data/hooks'
import { navigate, setParam } from '@devflow/kit/routing/router'
import { Button, DateField, Field, Input, NumberField, TimeField, WindowForm, windowKind } from '@devflow/ui'
import { timerAct } from './Focus'
import { dayText, todayOf, useRoutinePrefs } from './shared'

/** A block to add or change; for a routine, its time on that day only. */
export interface BlockDraft { date?: string; id?: string; taskId?: string; routineId?: string; title?: string; start?: string | null; minutes?: number; done?: boolean; /** A routine that isn't at its usual time. */ moved?: boolean }
const blockWindow = windowKind('plan-block', (draft: BlockDraft) =>
  ({ content: close => <BlockForm draft={draft} onClose={close} />, icon: <CalendarClock size={16} />, ...(draft.id || draft.routineId ? { id: `plan:${draft.date}:${draft.id ?? draft.routineId}` } : {}) }))
export const openBlock = (draft: BlockDraft = {}) => blockWindow(draft)

function BlockForm({ draft, onClose }: { draft: BlockDraft; onClose: () => void }) {
  const prefs = useRoutinePrefs(), today = todayOf(prefs), first = draft.date ?? today
  const size = useLiveQuery(async () => (draft.taskId ? (await db.tasks.get(draft.taskId))?.size ?? null : null), [draft.taskId])
  const [v, setV] = useState<{ title: string; date: string | null; start: string | null; minutes: number | null }>({ title: draft.title ?? '', date: null, start: draft.start ?? null, minutes: draft.minutes ?? null })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const date = v.date ?? first, there = !!draft.id, routine = !!draft.routineId, named = !!draft.taskId || routine
  const minutes = v.minutes ?? BLOCK_MINUTES[size ?? ''] ?? prefs.plan.minutes
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    // To another day first; it keeps its id there.
    if (there && date !== first && !await act('day.carry', { items: [{ date: first, id: draft.id, to: date }] }, { quiet: true })) return
    const ok = await act('day.plan', {
      date, start: v.start, minutes, ...(draft.id ? { id: draft.id } : draft.taskId ? { taskId: draft.taskId } : {}), ...(routine ? { routineId: draft.routineId } : {}), ...(named ? {} : { title: v.title }),
    }, { quiet: there || routine || date === today })
    if (ok) onClose()
  }
  const then = async (done: Promise<unknown>) => { if (await done) onClose() }
  const change = (what: object) => then(act('day.plan', { date: first, ...(routine ? { id: draft.routineId } : { id: draft.id }), ...what }, { quiet: !('remove' in what) }))
  const focus = async () => {
    const { focus: f } = await getRoutinePrefs()
    await then(timerAct('start', { title: v.title, taskId: draft.taskId ?? null, minutes, cycle: minutes > f.work ? false : undefined }))
  }
  return (
    <WindowForm name={v.title} title={there || routine ? (named ? v.title : 'Edit block') : named ? `Plan ${v.title}` : 'Plan time'} onSubmit={save}
      description={routine ? `Only on ${dayText(first)}.` : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={(!named && !v.title.trim()) || (routine && !v.start)}>{there || routine ? 'Save' : 'Plan it'}</Button></>}>
      <div className="form-grid">
        {!named && <Field label="What for" required><Input autoFocus maxLength={200} placeholder="Answer mail" value={v.title} onChange={e => set({ title: e.target.value })} /></Field>}
        {!routine && !draft.done && <Field label="Day"><DateField label="Day" required value={date} min={first < today ? undefined : today} onChange={d => d && set({ date: d })} /></Field>}
        <Field label="Starts at" optional={!routine} className="half"><TimeField size="m" label="Starts at" required={routine} value={v.start} onChange={start => set({ start })} /></Field>
        <Field label="Length" className="half"><NumberField min={5} max={1440} step={15} unit="min" value={minutes} onChange={m => set({ minutes: m })} /></Field>
        {(there || routine) && <div className="block-actions">
          {there && <Button small icon={draft.done ? <RotateCcw size={14} /> : <Check size={14} />} onClick={() => void change({ outcome: draft.done ? null : 'done' })}>{draft.done ? 'Not done' : 'Done with it'}</Button>}
          {routine && first === today && <Button small icon={<Play size={14} />} onClick={() => { navigate(`routine/run/${draft.routineId}`); onClose() }}>Start</Button>}
          {there && first === today && !draft.done && <Button small icon={<Timer size={14} />} onClick={() => void focus()}>Focus</Button>}
          {draft.taskId && isOn('tasks') && <Button small icon={<ArrowUpRight size={14} />} onClick={() => { setParam('task', draft.taskId!); onClose() }}>Open the task</Button>}
          {there && !draft.done && first >= today && <Button small onClick={() => void then(act('day.carry', { items: [{ date: first, id: draft.id, to: plusDays(first, 1) }] }))}>{first === today ? 'Tomorrow' : 'The day after'}</Button>}
          {there && <Button small variant="quiet" icon={<Trash2 size={14} />} onClick={() => void change({ remove: true })}>Take off the plan</Button>}
          {routine && draft.moved && <Button small variant="quiet" icon={<RotateCcw size={14} />} onClick={() => void change({ remove: true })}>Back to its usual time</Button>}
        </div>}
      </div>
    </WindowForm>
  )
}
