import React, { useEffect, useRef, useState } from 'react'
import { Clock, ListOrdered, Plus, Sofa, X } from 'lucide-react'
import type { DayPart, Habit, Routine, Schedule } from '../../core/model/schemas'
import { weekdayOf } from '../../core/routine/day'
import { covers, dayOfTime, nextDays, NTH, WEEKDAYS } from '../../core/routine/schedule'
import { between, laterBy } from '../../core/routine/times'
import { act, useRecords } from '../../app/hooks'
import { plural } from '../../app/format'
import { Button, Checkbox, DateField, Field, NumberField, Popover, Segmented, Select, Switch, TimeField, timeText, type DropdownOption } from '../../ui'
import { dayText, lengthText, PARTS, todayOf, useRoutinePrefs } from './shared'

const sameDays = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every(d => b.includes(d))
export const workdays = (weekend: readonly number[]) => [1, 2, 3, 4, 5, 6, 0].filter(d => !weekend.includes(d))
/** The days of the weekend in the order of the week, short: “Sat, Sun”. */
export const weekendText = (weekend: readonly number[], weekStart: number) => [...weekend].sort((a, b) => ((a - weekStart + 7) % 7) - ((b - weekStart + 7) % 7)).map(d => WEEKDAYS[d].slice(0, 3)).join(', ')

/* ── Which days are the weekend: one setting, changed from wherever it matters ── */

export function WeekendButton() {
  const prefs = useRoutinePrefs(), text = weekendText(prefs.weekend, prefs.weekStart)
  return (
    <Popover label="Your weekend" width="min(22rem, calc(100vw - 16px))" trigger={p => <Button small icon={<Sofa size={14} />} aria-label={`Your weekend: ${text}. Change it`} {...p}>{`Weekend: ${text}`}</Button>}>
      {close => <WeekendDays onClose={close} />}
    </Popover>
  )
}
const USUAL = [[6, 0], [5, 6], [5], [0]]
/** Days in the order of the week, three or more in a row as a range: “Mon – Fri”. */
function runText(days: readonly number[], weekStart: number) {
  const at = days.map(d => (d - weekStart + 7) % 7).sort((a, b) => a - b), runs: number[][] = []
  for (const i of at) { const last = runs.at(-1); if (last && last.at(-1) === i - 1) last.push(i); else runs.push([i]) }
  const name = (i: number) => WEEKDAYS[(i + weekStart) % 7].slice(0, 3)
  return runs.map(r => (r.length > 2 ? `${name(r[0])} – ${name(r.at(-1)!)}` : r.map(name).join(', '))).join(', ')
}
function WeekendDays({ onClose }: { onClose: () => void }) {
  const prefs = useRoutinePrefs(), [days, setDays] = useState(prefs.weekend), [move, setMove] = useState(true)
  const routines = useRecords('routine') ?? [], habits = useRecords('habit') ?? []
  const week = [0, 1, 2, 3, 4, 5, 6].map(i => (i + prefs.weekStart) % 7), changed = !sameDays(days, prefs.weekend)
  const old = [prefs.weekend, workdays(prefs.weekend)]
  const on = [...routines, ...habits].filter(x => !x.archivedOn && x.schedule?.kind === 'weekdays' && old.some(o => sameDays(o, (x.schedule as { days: number[] }).days))).length
  const save = async () => { if (!changed || await act('routine.prefs.update', { weekend: days, ...(on && move ? { moveDays: true } : {}) }, { quiet: true })) onClose() }
  const name = (d: number) => WEEKDAYS[d].slice(0, 3), rest = workdays(days), [stuck, setStuck] = useState(false)
  const pick = (next: number[]) => { const ok = next.length > 0 && next.length < 7; setStuck(!ok); if (ok) setDays(next) }
  const usual = USUAL.find(u => sameDays(u, days))
  return (
    <div className="routine-pop">
      <div><h3>Your weekend</h3><p>Weekday and weekend routines follow these days.</p></div>
      <Segmented size="s" label="Usual weekends" value={usual?.join() ?? ''} onChange={v => pick(v.split(',').map(Number))} options={USUAL.map(u => ({ value: u.join(), label: u.length > 1 ? u.map(name).join(', ') : `Only ${name(u[0])}` }))} />
      <div className="weekend-days" role="group" aria-label="Days of the weekend">{week.map(d => { const on = days.includes(d); return <button key={d} type="button" aria-pressed={on} aria-label={WEEKDAYS[d]} onClick={() => pick(on ? days.filter(x => x !== d) : [...days, d])}>{name(d)}</button> })}</div>
      <dl className="weekend-says" aria-live="polite">
        <div data-weekend><dt>Weekend</dt><dd>{runText(days, prefs.weekStart)}</dd></div>
        <div><dt>Weekdays</dt><dd>{runText(rest, prefs.weekStart)}</dd></div>
      </dl>
      {stuck && <p className="weekend-stuck" role="status">Keep at least one weekday and one day of weekend.</p>}
      {changed && on > 0 && <Checkbox checked={move} onChange={setMove} label={`Move ${plural(on, 'routine or habit', 'routines and habits')} too`} description="Those set to weekdays or the weekend. Days gone by stay as they were." />}
      <div className="routine-pop-foot"><Button small variant="ghost" onClick={onClose}>Cancel</Button><Button small variant="primary" disabled={!changed} onClick={() => void save()}>Save</Button></div>
    </div>
  )
}

/* ── On which days ── */

type Kind = 'inherit' | 'daily' | 'work' | 'weekend' | 'once' | 'weekdays' | 'interval' | 'monthdays' | 'monthweek' | 'perWeek' | 'perMonth'
const kindOf = (s: Schedule | null, weekend: readonly number[]): Kind => {
  if (!s) return 'inherit'
  if (s.kind === 'times') return s.per === 'week' ? 'perWeek' : 'perMonth'
  return s.kind === 'weekdays' && (s.every ?? 1) === 1 ? (sameDays(s.days, weekend) ? 'weekend' : sameDays(s.days, workdays(weekend)) ? 'work' : 'weekdays') : s.kind
}
type Limits = Pick<Schedule, 'starts' | 'ends' | 'skip' | 'also'>
const limitsOf = (s: Schedule | null): Limits => (s ? Object.fromEntries((['starts', 'ends', 'skip', 'also'] as const).filter(k => s[k] !== undefined).map(k => [k, s[k]])) : {})
/** The same days said the way this form does: every few weeks is with days of the week. */
export const asEdited = (s: Schedule): Schedule => (s.kind === 'interval' && s.unit === 'week' ? { ...limitsOf(s), kind: 'weekdays', days: [weekdayOf(s.from)], every: s.every, from: s.from, starts: s.starts ?? s.from } : s)

const first = (kind: Exclude<Kind, 'inherit'>, today: string, was: Schedule | null, weekend: readonly number[]): Schedule => {
  switch (kind) {
    case 'daily': return { kind }
    case 'work': return { kind: 'weekdays', days: workdays(weekend) }
    case 'weekend': return { kind: 'weekdays', days: [...weekend] }
    case 'once': return { kind, dates: [today] }
    case 'weekdays': return { kind, days: was?.kind === 'weekdays' ? was.days : [weekdayOf(today)] }
    case 'interval': return { kind, every: 2, unit: 'day', from: today }
    case 'monthdays': return { kind, days: [Number(today.slice(8))] }
    case 'monthweek': return { kind, nth: 1, day: weekdayOf(today) }
    case 'perWeek': case 'perMonth': return { kind: 'times', times: 3, per: kind === 'perWeek' ? 'week' : 'month' }
  }
}

/** On which days. `inherit`: what no schedule of its own means, for a habit in a routine. */
export function ScheduleFields({ value, onChange, inherit }: { value: Schedule | null; onChange: (s: Schedule | null) => void; inherit?: string }) {
  const prefs = useRoutinePrefs(), today = todayOf(prefs), now = kindOf(value, prefs.weekend)
  // Stays on chosen days while they are being chosen, also when they happen to be the weekdays.
  const [picking, setPicking] = useState(false), kind: Kind = picking && value?.kind === 'weekdays' ? 'weekdays' : now
  const week = [0, 1, 2, 3, 4, 5, 6].map(i => (i + prefs.weekStart) % 7)
  const pick = (k: Kind | null) => {
    if (!k || k === kind) return
    setPicking(k === 'weekdays')
    onChange(k === 'inherit' ? null : { ...(k === 'once' ? {} : limitsOf(value)), ...first(k, today, value, prefs.weekend) })
  }
  const options: DropdownOption<Kind>[] = [
    ...(inherit ? [{ value: 'inherit' as const, label: inherit }] : []),
    { value: 'once', label: 'Once, on a date' }, { value: 'daily', label: 'Every day' },
    { value: 'work', label: 'Weekdays', description: runText(workdays(prefs.weekend), prefs.weekStart) }, { value: 'weekend', label: 'Weekend', description: runText(prefs.weekend, prefs.weekStart) },
    { value: 'weekdays', label: 'Chosen days of the week' }, { value: 'interval', label: 'Every few days' },
    { value: 'monthdays', label: 'Every month, on a date', description: 'Like the 13th' }, { value: 'monthweek', label: 'Every month, on a weekday', description: 'Like the first Monday' },
    { value: 'perWeek', label: 'A few times a week', description: 'On any days' }, { value: 'perMonth', label: 'A few times a month', description: 'On any days' },
  ]
  const beside = value && (value.kind === 'once' || value.kind === 'interval' || value.kind === 'times')
  return (
    <div className="form-grid routine-repeat">
      <Field label="Repeats" className={beside ? 'half' : undefined}><Select<Kind> label="Repeats" value={kind} options={options} onChange={pick} /></Field>
      {value?.kind === 'once' && (value.dates.length > 1 ? <DateList label="Dates" value={value.dates} min={today} keepOne onChange={dates => onChange({ ...value, dates })} />
        : <Field label="Date" className="half"><DateField label="Date" required value={value.dates[0]} onChange={d => d && onChange({ ...value, dates: [d] })} /></Field>)}
      {value?.kind === 'weekdays' && kind === 'weekdays' && <Days legend="Days of the week" bare all={week} value={value.days} label={d => WEEKDAYS[d]} show={d => WEEKDAYS[d].slice(0, 3)} onChange={days => onChange({ ...value, days })} />}
      {value?.kind === 'interval' && <Field label="Every" className="half"><NumberField min={1} max={99} value={value.every} unit={value.unit === 'week' ? 'weeks' : 'days'} onChange={n => n && onChange({ ...value, every: Math.round(n) })} /></Field>}
      {value?.kind === 'monthdays' && <Days legend="Days of the month" bare month hint={value.days.some(d => d > 28) ? 'In a shorter month, the last day.' : undefined} all={Array.from({ length: 31 }, (_, i) => i + 1)} value={value.days} label={String} show={String} onChange={days => onChange({ ...value, days })} />}
      {value?.kind === 'monthweek' && <>
        <Field label="Which" className="half"><Select label="Which" value={String(value.nth)} options={[1, 2, 3, 4, -1].map(n => ({ value: String(n), label: NTH[n] }))} onChange={n => n && onChange({ ...value, nth: Number(n) as 1 })} /></Field>
        <Field label="Day" className="half"><Select label="Day" value={String(value.day)} options={week.map(d => ({ value: String(d), label: WEEKDAYS[d] }))} onChange={d => d && onChange({ ...value, day: Number(d) })} /></Field>
      </>}
      {value?.kind === 'times' && <Field label="Times" className="half"><NumberField min={1} max={value.per === 'week' ? 7 : 31} value={value.times} onChange={n => n && onChange({ ...value, times: Math.round(n) })} /></Field>}
    </div>
  )
}

/** What is seldom needed: only every few weeks or months, from when that is counted, and a second date. */
export function EveryFields({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const today = todayOf(useRoutinePrefs())
  if (value.kind === 'once') return value.dates.length > 1 ? null : <div className="routine-dates"><AddDate label="Add another date" min={today} has={value.dates} onAdd={dates => onChange({ ...value, dates })} /></div>
  if (value.kind === 'interval') return <Field label="Counting from"><DateField label="Counting from" value={value.from} required onChange={from => from && onChange({ ...value, from })} /></Field>
  if (value.kind !== 'weekdays' && value.kind !== 'monthdays' && value.kind !== 'monthweek') return null
  const every = value.every ?? 1, unit = value.kind === 'weekdays' ? 'week' : 'month', next = every > 1 ? nextDays(value, today, 3).map(dayText) : []
  const set = (n: number | null) => { if (n) { const { every: _, from, ...rest } = value; onChange((n > 1 ? { ...rest, every: Math.round(n), from: from ?? today } : rest) as Schedule) } }
  return <>
    <Field label="Every" className={every > 1 ? 'half' : undefined} hint={next.length ? `Next: ${next.join(' · ')}` : undefined}><NumberField min={1} max={unit === 'week' ? 52 : 12} value={every} unit={every > 1 ? `${unit}s` : unit} onChange={set} /></Field>
    {every > 1 && <Field label="Counting from" className="half"><DateField label="Counting from" value={value.from ?? today} required onChange={from => from && onChange({ ...value, from })} /></Field>}
  </>
}
export const everyText = (s: Schedule | null) => s && (s.kind === 'weekdays' || s.kind === 'monthdays' || s.kind === 'monthweek') && (s.every ?? 1) > 1 && `Every ${s.every} ${s.kind === 'weekdays' ? 'weeks' : 'months'}`

/** When it begins and ends, and single days that are different. Not for one that has only chosen dates. */
export function LimitFields({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const today = todayOf(useRoutinePrefs()), [mode, setMode] = useState<'never' | 'date' | 'after'>(value.ends ? 'date' : 'never'), [count, setCount] = useState<number | null>(10)
  const put = (p: Limits) => { const s: Schedule = { ...value, ...p }; for (const k of ['starts', 'ends', 'skip', 'also'] as const) if (!s[k]?.length) delete s[k]; onChange(s) }
  const from = value.starts && value.starts > today ? value.starts : today, { ends: _, ...open } = value, days = JSON.stringify(open)
  // “After 10 times” follows the days while they are being chosen; what is kept is the date.
  const latest = useRef(put); latest.current = put
  useEffect(() => { if (mode === 'after' && count) latest.current({ ends: dayOfTime(value, from, count) ?? undefined }) }, [mode, count, days])
  if (value.kind === 'once') return null
  const early = !!value.starts && !!value.ends && value.ends < value.starts
  return <>
    <Field label="Starts" optional className="half"><DateField label="Starts" placeholder="Right away" value={value.starts ?? null} onChange={d => put({ starts: d ?? undefined })} /></Field>
    <Field label="Ends" className="half"><Select label="Ends" value={mode} options={[{ value: 'never', label: 'Never' }, { value: 'date', label: 'On a date' }, ...(value.kind === 'times' ? [] : [{ value: 'after' as const, label: 'After some times' }])]} onChange={m => { if (!m) return; setMode(m); if (m === 'never') put({ ends: undefined }) }} /></Field>
    {mode === 'date' && <Field label="Last day" error={early ? 'It is before the first day.' : undefined}><DateField label="Last day" value={value.ends ?? null} min={value.starts} onChange={d => put({ ends: d ?? undefined })} /></Field>}
    {mode === 'after' && <Field label="How many times" hint={value.ends ? `The last one is ${dayText(value.ends)}.` : undefined}><NumberField min={1} max={999} value={count} unit="times" onChange={setCount} /></Field>}
    <DateList label="Days left out" value={value.skip ?? []} min={today} onChange={skip => put({ skip })} />
    <DateList label="Extra days" value={value.also ?? []} min={today} onChange={also => put({ also })} />
  </>
}

const AddDate = ({ label, says = label, min, has, onAdd }: { label: string; says?: string; min: string; has: string[]; onAdd: (dates: string[]) => void }) =>
  <DateField size="s" variant="ghost" icon={<Plus size={14} />} label={says} placeholder={label} value={null} min={min} onChange={d => d && !has.includes(d) && onAdd([...has, d].sort())} />
/** Dates to add and take away. Those gone by are kept, and only counted. */
function DateList({ label, value, min, keepOne, onChange }: { label: string; value: string[]; min: string; keepOne?: boolean; onChange: (dates: string[]) => void }) {
  const all = [...new Set(value)].sort(), ahead = all.filter(d => d >= min)
  return (
    <fieldset className="choice-group">
      <legend className="field-label">{label}</legend>
      <div className="routine-dates">
        {ahead.map(d => <span key={d}>{dayText(d)}{!(keepOne && all.length === 1) && <button type="button" aria-label={`Take away ${dayText(d)}`} onClick={() => onChange(all.filter(x => x !== d))}><X size={12} aria-hidden="true" /></button>}</span>)}
        <AddDate label="Add a day" says={`Add to ${label.toLowerCase()}`} min={min} has={all} onAdd={onChange} />
      </div>
    </fieldset>
  )
}

/** Days to switch on and off. One always stays: a schedule without days would never come. */
function Days({ legend, hint, all, value, label, show, month, bare, onChange }: { legend: string; hint?: string; all: number[]; value: number[]; label: (d: number) => string; show: (d: number) => string; month?: boolean; bare?: boolean; onChange: (days: number[]) => void }) {
  const flip = (d: number) => { const days = value.includes(d) ? value.filter(x => x !== d) : [...value, d].sort((a, b) => a - b); if (days.length) onChange(days) }
  return (
    <fieldset className="choice-group">
      <legend className={bare ? 'visually-hidden' : 'field-label'}>{legend}</legend>
      <div className="routine-days" data-month={month || undefined}>{all.map(d => <button key={d} type="button" aria-pressed={value.includes(d)} aria-label={label(d)} onClick={() => flip(d)}>{show(d)}</button>)}</div>
      {hint && <p className="field-hint">{hint}</p>}
    </fieldset>
  )
}

/* ── When in the day ── */

const FIRST: Record<DayPart, string> = { any: '09:00', morning: '07:00', afternoon: '13:00', evening: '20:00' }
const REMIND = [{ value: '0', label: 'When it starts' }, ...[5, 10, 15, 30, 60].map(n => ({ value: String(n), label: n === 60 ? '1 hour before' : `${n} minutes before` }))]
export const remindText = (n: number) => (n ? `${REMIND.find(r => r.value === String(n))?.label ?? `${n} minutes before`}` : 'when it starts').toLowerCase()

type Range = { time: string; minutes: number | null }
/** From one time to another, with how long that is; moving the start keeps the length. `takes`: it is as long as this, so only the start is chosen. */
export function RangeFields({ value: { time, minutes }, takes, open, at = '', onChange }: { value: Range; takes?: number | null; /** What no end means, where that needs saying. */ open?: string; /** For screen readers, where there are two of these. */ at?: string; onChange: (v: Range) => void }) {
  const fixed = takes !== undefined
  return (
    <div className="routine-range">
      <Field label="From"><TimeField size="m" required label={`From${at}`} value={time} onChange={t => t && onChange({ time: t, minutes })} /></Field>
      {!fixed && <Field label="To"><TimeField size="m" label={`To${at}`} placeholder="Open" value={minutes ? laterBy(time, minutes) : null} onChange={t => onChange({ time, minutes: t ? between(time, t) : null })} /></Field>}
      <span>{fixed ? (takes ? `until ${timeText(laterBy(time, takes))}, for its ${takes} minutes` : '') : minutes ? lengthText(minutes) : open ?? ''}</span>
    </div>
  )
}

export interface When { time: string | null; part: DayPart; remind: number | null; minutes: number | null; weekend: Range | null }
/** A part of the day, or from when until when, with other times at the weekend. `step`: in a routine, where it can also just follow the one before. */
export function WhenFields({ value: v, step, takes, hint, begins, canDiffer, onChange }: {
  value: When; step?: boolean; /** The minutes of a timer, which are its length. */ takes?: number | null
  hint?: string; /** Where a step falls without a time of its own. */ begins?: { week?: string | null; weekend?: string | null }; /** It is on every day, so its times may differ at the weekend. */ canDiffer: boolean; onChange: (v: Partial<When>) => void
}) {
  const prefs = useRoutinePrefs(), { time, part, remind } = v, fixed = takes !== undefined
  const pick = (w: DayPart | 'time') => onChange(w === 'time' ? { time: time ?? begins?.week ?? begins?.weekend ?? FIRST[part], remind: step ? null : remind ?? 0 } : { time: null, part: w, remind: null, weekend: null })
  return (
    <fieldset className="choice-group routine-when">
      <legend className="field-label">Time</legend>
      <Segmented<DayPart | 'time'> label="Time" value={time ? 'time' : step ? 'any' : part} onChange={pick}
        options={[...(step ? [{ value: 'any' as const, label: 'After the one before', icon: <ListOrdered size={14} /> }] : (['any', 'morning', 'afternoon', 'evening'] as const).map(p => ({ value: p, label: PARTS[p].label }))), { value: 'time', label: 'Set time', icon: <Clock size={14} /> }]} />
      {step && !time && hint && <p className="field-hint">{hint}</p>}
      {step && !time && !fixed && <Field label="Takes" optional><NumberField min={1} max={1440} step={5} unit="min" value={v.minutes} onChange={minutes => onChange({ minutes })} /></Field>}
      {time && <RangeFields value={{ time, minutes: v.minutes }} takes={takes} onChange={onChange} />}
      {time && canDiffer && <div className="routine-differ">
        <Switch label="Other times at the weekend" description={weekendText(prefs.weekend, prefs.weekStart)} checked={!!v.weekend} onChange={on => onChange({ weekend: on ? { time: begins?.weekend ?? (time < '09:00' ? '09:00' : laterBy(time, 60)), minutes: v.minutes } : null })}>Other times at the weekend</Switch>
        {v.weekend && <RangeFields at=" at the weekend" value={v.weekend} takes={takes} onChange={w => onChange({ weekend: w })} />}
      </div>}
    </fieldset>
  )
}
export function RemindField({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const known = value === null || REMIND.some(r => r.value === String(value))
  return <Field label="Reminder"><Select label="Reminder" value={value === null ? null : String(value)} allowEmpty="None" options={known ? REMIND : [...REMIND, { value: String(value), label: `${value} minutes before` }]} onChange={r => onChange(r === null ? null : Number(r))} /></Field>
}
export const TakesField = ({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) => <Field label="Takes" optional><NumberField min={1} max={1440} step={5} unit="min" value={value} onChange={onChange} /></Field>
/** Whether its times may differ at the weekend: on every day, or as it was set before it was on fewer. */
export const canDiffer = (s: Schedule | null | undefined, now: Partial<Pick<Routine | Habit, 'weekend'>>, weekend: readonly number[]) => !s || s.kind === 'daily' || (!!now.weekend && covers(s, weekend, false) && covers(s, weekend, true))
