import React, { useState } from 'react'
import { History, Repeat, Target } from 'lucide-react'
import type { Habit, Measure, Routine, Schedule } from '@devflow/core/model/schemas'
import { sourcesFor, type Source } from '@devflow/core/routine/auto'
import { covers } from '@devflow/core/routine/schedule'
import { stepsOf, timed } from '@devflow/core/routine/times'
import { canSyncDeadlines } from '@devflow/core/google/deadlines'
import { cantRepeat } from '../calendar'
import { connectServices, useGoogle } from '@devflow/kit/google/google'
import { act, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { projectOptions } from '@devflow/kit/forms/options'
import { STATUS_COLORS } from '@devflow/kit/layout/status'
import { Button, Checkbox, ColorField, DateField, Field, Fold, FoldToggle, Input, NumberField, Select, WindowForm, windowKind } from '@devflow/ui'
import { asEdited, canDiffer, EveryFields, everyText, LimitFields, RemindField, remindText, ScheduleFields, TakesField, WhenFields } from './ScheduleFields'
import { isOn } from '@devflow/core/modules/flags'
import { MEASURES, rangeText, SOURCES, useRoutinePrefs } from './shared'

const kindWindow = windowKind('routine', (routine: Partial<Routine>) =>
  ({ content: close => <RoutineForm routine={routine} onClose={close} />, icon: <Repeat size={16} />, ...(routine.id ? { id: `routine:${routine.id}` } : {}) }))
export const openRoutine = (routine: Partial<Routine> = {}) => kindWindow(routine)
const habitWindow = windowKind('habit', (habit: Partial<Habit>) =>
  ({ content: close => <HabitForm habit={habit} onClose={close} />, icon: <Target size={16} />, ...(habit.id ? { id: `habit:${habit.id}` } : {}) }))
export const openHabit = (habit: Partial<Habit> = {}) => habitWindow(habit)
const HabitHistory = React.lazy(() => import('./HabitHistory'))
const historyWindow = windowKind('habit-history', (id: string) => ({ content: () => <React.Suspense fallback={null}><HabitHistory id={id} /></React.Suspense>, icon: <History size={16} />, id: `habit-history:${id}` }))
export const openHistory = (id: string) => historyWindow(id)

const IconField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
  <Field label="Emoji" optional className="routine-emoji"><Input value={value} maxLength={16} placeholder="🌱" onChange={e => onChange(e.target.value.trim())} /></Field>

/** What is set under More options, said while they are closed. */
const More = ({ id, said, children, open: first = false }: { id: string; said: (string | false | null | undefined)[]; children: React.ReactNode; open?: boolean }) => {
  const [open, setOpen] = useState(first), all = said.filter(Boolean).join(' · ')
  return <div className="routine-more">
    <FoldToggle open={open} onToggle={() => setOpen(o => !o)} label={open ? 'Fewer options' : 'More options'} controls={id}><span>More options</span></FoldToggle>{!open && all && <span className="routine-meta">{all}</span>}
    <Fold open={open} id={id}><div className="form-grid">{children}</div></Fold>
  </div>
}
const limitText = (s: Schedule | null) => [!!s?.skip?.length && `${s.skip.length} left out`, !!s?.also?.length && `${s.also.length} extra`]

function RoutineForm({ routine, onClose }: { routine: Partial<Routine>; onClose: () => void }) {
  const projects = useProjects() ?? []
  const [v, setV] = useState({
    title: routine.title ?? '', icon: routine.icon ?? '', color: routine.color ?? STATUS_COLORS[0], schedule: asEdited(routine.schedule ?? { kind: 'daily' }),
    time: routine.time ?? null, part: routine.part ?? 'any', remind: routine.remind ?? null, minutes: routine.minutes ?? null, weekend: routine.weekend ?? null, projectId: routine.projectId ?? null, inCalendar: routine.inCalendar ?? false,
  })
  const google = useGoogle(), [asking, setAsking] = useState(false), prefs = useRoutinePrefs(), differ = canDiffer(v.schedule, routine, prefs.weekend), cant = cantRepeat({ ...v, weekend: differ ? v.weekend : null }, prefs.dayEnds)
  /** Google is asked once to let DevFlow keep a calendar of its own. */
  const inCalendar = async (on: boolean) => {
    setAsking(true)
    try { if (!on || await canSyncDeadlines() || await connectServices(['calendar'], { deadlines: true })) set({ inCalendar: on }) } finally { setAsking(false) }
  }
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const early = !!v.schedule.starts && !!v.schedule.ends && v.schedule.ends < v.schedule.starts
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (await act(routine.id ? 'routine.update' : 'routine.create', { ...(routine.id ? { id: routine.id } : {}), ...v, weekend: v.time && differ ? v.weekend : null, inCalendar: v.inCalendar && !cant }, { quiet: true })) onClose()
  }
  const project = projects.find(p => p.id === v.projectId)?.name
  return (
    <WindowForm name={v.title} title={routine.id ? 'Edit routine' : 'New routine'} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.title.trim() || early}>{routine.id ? 'Save' : 'Add routine'}</Button></>}>
      <div className="routine-form">
        <div className="routine-name">
          <Field label="Name" required><Input autoFocus maxLength={120} placeholder="Morning" value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
          <IconField value={v.icon} onChange={icon => set({ icon })} />
        </div>
        <ScheduleFields value={v.schedule} onChange={schedule => schedule && set({ schedule })} />
        <WhenFields value={v} canDiffer={differ} onChange={set} />
        <More id="routine-more" said={[v.time && v.remind !== null && `Reminder ${remindText(v.remind)}`, everyText(v.schedule), ...limitText(v.schedule), v.inCalendar && !cant && 'Google Calendar', project]}>
          {v.time && <RemindField value={v.remind} onChange={remind => set({ remind })} />}
          {!v.time && <TakesField value={v.minutes} onChange={minutes => set({ minutes })} />}
          <EveryFields value={v.schedule} onChange={schedule => set({ schedule })} />
          <LimitFields value={v.schedule} onChange={schedule => set({ schedule })} />
          {isOn('routine.calendar') && isOn('google.calendar') && (google?.services.includes('calendar') || v.inCalendar) && <Checkbox checked={v.inCalendar && !cant} disabled={asking || !!cant} onChange={on => void inCalendar(on)} label="Show in Google Calendar" description={cant ?? undefined} />}
          {isOn('projects') && <Field label="Project" optional><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>}
          <Field label="Colour"><ColorField value={v.color} swatches={STATUS_COLORS} onChange={color => set({ color })} /></Field>
        </More>
      </div>
    </WindowForm>
  )
}

/** What each way to measure starts with. */
const TARGET: Record<Measure, number | null> = { check: null, amount: null, timer: 15, avoid: 0, number: null }

function HabitForm({ habit, onClose }: { habit: Partial<Habit>; onClose: () => void }) {
  const projects = useProjects() ?? [], routines = useRecords('routine')
  const [v, setV] = useState({
    title: habit.title ?? '', icon: habit.icon ?? '', measure: habit.measure ?? 'check' as Measure, target: habit.target ?? null, unit: habit.unit ?? '', routineId: habit.routineId ?? null,
    checkedBy: habit.checkedBy ?? 'me' as Source, schedule: habit.schedule ? asEdited(habit.schedule) : null, time: habit.time ?? null, part: habit.part ?? 'any', remind: habit.remind ?? null, minutes: habit.minutes ?? null, weekend: habit.weekend ?? null, startDate: habit.startDate ?? null, endDate: habit.endDate ?? null, projectId: habit.projectId ?? null,
  })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const sources = sourcesFor(v.measure).filter(x => x === v.checkedBy || (x === 'github' ? isOn('github.account') : x !== 'tasks' || isOn('tasks')))
  const routine = routines?.find(r => r.id === v.routineId), both = canDiffer(v.schedule ?? routine?.schedule, habit, useRoutinePrefs().weekend)
  // Where it lands among the others, as the form is now.
  const others = useRecords('habit'), prefs = useRoutinePrefs(), falls = (() => {
    if (!routine?.time) return undefined
    const me = { ...habit, ...v, id: habit.id ?? '', time: null, weekend: null, order: habit.routineId === v.routineId && habit.order !== undefined ? habit.order : Infinity } as Habit
    const steps = [...(others ?? []).filter(h => h.routineId === routine.id && h.id !== me.id && !h.archivedOn), me].sort((a, b) => a.order - b.order)
    const at = (weekend: boolean) => {
      const due = (h: Habit) => covers(h.schedule ?? routine.schedule, prefs.weekend, weekend)
      return due(me) ? stepsOf(timed(routine, weekend), steps.filter(due), weekend).steps.get(me.id) : undefined
    }
    return { week: at(false), weekend: at(true) }
  })()
  const [onWeek, onWeekend] = [falls?.week, falls?.weekend].map(s => rangeText(s?.from, s?.to)), follows = onWeek && onWeekend && onWeek !== onWeekend ? `${onWeek}, at the weekend ${onWeekend}` : onWeek || onWeekend || undefined
  const counts = v.measure === 'amount' || v.measure === 'avoid', needs = v.measure === 'amount' || v.measure === 'timer'
  const early = !!v.startDate && !!v.endDate && v.endDate < v.startDate
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const input = {
      ...v, unit: counts || v.measure === 'number' ? v.unit : '', minutes: v.measure === 'timer' ? null : v.minutes,
      weekend: v.time && both ? v.weekend : null,
      // The routine reminds for its steps.
      ...(v.routineId ? { part: 'any', remind: null } : { schedule: v.schedule ?? { kind: 'daily' } }),
    }
    if (await act(habit.id ? 'habit.update' : 'habit.create', { ...(habit.id ? { id: habit.id } : {}), ...input }, { quiet: true })) onClose()
  }
  return (
    <WindowForm name={v.title} title={habit.id ? 'Edit habit' : 'New habit'} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.title.trim() || early || (needs && !(v.target! > 0))}>{habit.id ? 'Save' : 'Add habit'}</Button></>}>
      <div className="routine-form form-grid">
        <div className="routine-name">
          <Field label="Name" required><Input autoFocus maxLength={120} placeholder={v.measure === 'avoid' ? 'Coffee after noon' : 'Read'} value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
          <IconField value={v.icon} onChange={icon => set({ icon })} />
        </div>
        <ScheduleFields value={v.schedule ?? (v.routineId ? null : { kind: 'daily' })} onChange={schedule => set({ schedule })} inherit={v.routineId ? 'As its routine' : undefined} />
        <WhenFields value={v} step={!!v.routineId} takes={v.measure === 'timer' ? v.target : undefined} canDiffer={both} hint={follows} begins={{ week: falls?.week?.from, weekend: falls?.weekend?.from }} onChange={set} />
        <Field label="Measured by"><Select label="Measured by" value={v.measure} onChange={m => m && m !== v.measure && set({ measure: m, target: TARGET[m], checkedBy: sourcesFor(m).includes(v.checkedBy) ? v.checkedBy : 'me' })}
          options={(Object.keys(MEASURES) as Measure[]).map(value => { const { label, description, icon: Icon } = MEASURES[value]; return { value, label, description, icon: <Icon size={15} /> } })} /></Field>
        {counts && <Field label={v.measure === 'avoid' ? 'At most' : 'How much'} className="half" required={v.measure === 'amount'} hint={v.measure === 'avoid' ? '0: not at all.' : undefined}>
          <NumberField min={0} max={1_000_000} step={Number.isInteger(v.target ?? 0) ? 1 : 0.1} value={v.target} placeholder={v.measure === 'amount' ? '8' : undefined} onChange={target => set({ target })} /></Field>}
        {(counts || v.measure === 'number') && <Field label="Unit" optional className={counts ? 'half' : undefined}><Input maxLength={24} placeholder={v.measure === 'amount' ? 'glasses' : v.measure === 'avoid' ? 'cups' : 'kg'} value={v.unit} onChange={e => set({ unit: e.target.value })} /></Field>}
        {v.measure === 'timer' && <Field label="How long" required><NumberField min={1} max={1440} step={5} unit="min" value={v.target} onChange={target => set({ target })} /></Field>}
        <More id="habit-more" said={[routine && `In ${routine.title}`, v.checkedBy !== 'me' && isOn('routine.auto') && `Checked by ${SOURCES[v.checkedBy].label.toLowerCase()}`, !v.routineId && v.time && v.remind !== null && `Reminder ${remindText(v.remind)}`, everyText(v.schedule), ...limitText(v.schedule), projects.find(p => p.id === v.projectId)?.name]}>
          <Field label="Routine"><Select label="Routine" value={v.routineId} allowEmpty="None, on its own" options={(routines ?? []).filter(r => !r.archivedOn || r.id === v.routineId).sort((a, b) => a.order - b.order).map(r => ({ value: r.id, label: r.title }))} onChange={routineId => set({ routineId })} /></Field>
          {isOn('routine.auto') && sources.length > 1 && <Field label="Checked by" hint={v.checkedBy === 'me' ? undefined : `${SOURCES[v.checkedBy].hint(projects.find(p => p.id === v.projectId)?.name)} What you set yourself stays.`}><Select label="Checked by" value={v.checkedBy} onChange={s => s && set({ checkedBy: s })}
          options={sources.map(value => { const { label, icon: Icon } = SOURCES[value]; return { value, label, icon: <Icon size={15} /> } })} /></Field>}
          {!v.routineId && v.time && <RemindField value={v.remind} onChange={remind => set({ remind })} />}
          {!v.routineId && !v.time && v.measure !== 'timer' && <TakesField value={v.minutes} onChange={minutes => set({ minutes })} />}
          {v.schedule && <EveryFields value={v.schedule} onChange={schedule => set({ schedule })} />}
          {v.schedule?.kind !== 'once' && <><Field label="First day" className="half"><DateField label="First day" placeholder="Today" value={v.startDate} onChange={startDate => set({ startDate })} /></Field>
          <Field label="Last day" optional className="half" error={early ? 'It is before the first day.' : undefined}><DateField label="Last day" placeholder="No end" value={v.endDate} onChange={endDate => set({ endDate })} /></Field></>}
          {isOn('projects') && <Field label="Project" optional><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>}
        </More>
      </div>
    </WindowForm>
  )
}
