import { useState } from 'react'
import { Archive, CalendarClock, ArchiveRestore, ArrowDown, ArrowUp, CirclePause, CirclePlay, Copy, LayoutTemplate, MoreHorizontal, Pencil, Plus, Repeat, Trash2 } from 'lucide-react'
import { dropOrder } from '@devflow/core/model/order'
import type { Habit, Routine, Schedule } from '@devflow/core/model/schemas'
import { covers, lastDay, pausedOn, scheduleText, targetText } from '@devflow/core/routine/schedule'
import { blockFrom } from '@devflow/core/routine/templates'
import { isWeekend, laterBy, spanOf, stepsOf, timed } from '@devflow/core/routine/times'
import { partAt } from '@devflow/core/routine/today'
import { Page } from '@devflow/kit/layout/Page'
import { onPhone } from '@devflow/kit/routing/surface'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { act, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { useReorder } from '@devflow/kit/data/useReorder'
import { Button, EmptyState, Fold, FoldToggle, Ghost, IconButton, Menu, Pill, Segmented, useFolded } from '@devflow/ui'
import { openHabit, openRoutine } from './forms'
import { openTemplate, openTemplates } from './Templates'
import { isOn } from '@devflow/core/modules/flags'
import { WeekendButton, workdays } from './ScheduleFields'
import { dayText, lengthText, Mark, MEASURES, minutesOf, PARTS, rangeText, todayOf, useRoutinePrefs, whenText } from './shared'

type Type = 'routine' | 'habit'
type Step = { up?: () => unknown; down?: () => unknown } | undefined

/** Puts one before or after another of its list. */
const placeIn = (type: Type) => async (_all: readonly unknown[], list: readonly { id: string; order: number }[], id: string, target: string, after: boolean) => {
  const place = dropOrder(list, id, target, after)
  if (!place) return
  await ('ids' in place ? act(`${type}.reorder`, place, { quiet: true }) : act(`${type}.update`, { id, ...place }, { quiet: true }))
}
const placeRoutine = placeIn('routine'), placeHabit = placeIn('habit')
const byOrder = (a: { order: number; createdAt: string }, b: { order: number; createdAt: string }) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)

const pause = (type: Type, row: Routine | Habit) => openForm({
  title: `Pause ${row.title}`, icon: <CirclePause size={16} />, description: isOn('routine.streaks') ? 'Your streak is kept.' : undefined, submitLabel: 'Pause',
  fields: [{ key: 'to', label: 'Last day of the pause', type: 'date', hint: 'Optional' }, { key: 'reason', label: 'Reason', placeholder: 'Travelling' }],
  onSubmit: async v => { await act('routine.pause', { type, id: row.id, to: v.to || null, reason: v.reason }, { throws: true }) },
})

function RowMenu({ type, row, paused, step, onTemplate }: { type: Type; row: Routine | Habit; paused: boolean; step: Step; onTemplate?: () => void }) {
  const pick = (v: string) => {
    const at = { type, id: row.id }
    switch (v) {
      case 'edit': return type === 'routine' ? openRoutine(row as Routine) : openHabit(row as Habit)
      case 'up': return step?.up?.()
      case 'down': return step?.down?.()
      case 'pause': return pause(type, row)
      case 'template': return onTemplate?.()
      case 'resume': return act('routine.resume', at)
      case 'archive': return act('routine.archive', { ...at, archived: !row.archivedOn })
      default: return act(`${type}.delete`, { id: row.id })
    }
  }
  return (
    <Menu label={`Actions for ${row.title}`} placement="bottom-end" onPick={pick}
      items={[
        { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
        ...(row.archivedOn ? [] : [paused ? { value: 'resume', label: 'Resume', icon: <CirclePlay size={14} /> } : { value: 'pause', label: 'Pause…', icon: <CirclePause size={14} /> }]),
        ...(step ? [{ value: 'up', label: 'Move up', icon: <ArrowUp size={14} />, disabled: !step.up }, { value: 'down', label: 'Move down', icon: <ArrowDown size={14} />, disabled: !step.down }] : []),
        ...(onTemplate ? [{ value: 'template', label: 'Save as template', icon: <Copy size={14} /> }] : []),
        'divider',
        { value: 'archive', label: row.archivedOn ? 'Bring back' : 'Archive', icon: row.archivedOn ? <ArchiveRestore size={14} /> : <Archive size={14} /> },
        { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
      ]}
      trigger={p => <IconButton small label={`Actions for ${row.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
  )
}

/** Before there is anything: how to begin. */
export const RoutineEmpty = () => (
  <EmptyState art="routine" title={onPhone() ? 'No routine yet' : 'Build your day'} actions={!onPhone() && <>{isOn('routine.templates') && <Button variant="primary" icon={<LayoutTemplate size={14} />} onClick={() => openTemplates()}>Start from a template</Button>}<Button variant={isOn('routine.templates') ? undefined : 'primary'} icon={<Plus size={14} />} onClick={() => openRoutine()}>New routine</Button><Button variant="ghost" onClick={() => openHabit()}>Add a single habit</Button></>}>
    {onPhone() ? 'Routines sync from your computer.' : 'Habits you do together, like your morning.'}
  </EmptyState>
)

export function Routines() {
  const routines = useRecords('routine'), habits = useRecords('habit')
  const none = routines?.length === 0 && habits?.length === 0
  // Opens on the kind of day it is.
  const prefs = useRoutinePrefs(), [picked, setPicked] = useState<Kind | null>(null), kind = picked ?? (isWeekend(todayOf(prefs), prefs.weekend) ? 'weekend' : 'week')
  return (
    <Page title="Routines" icon={Repeat} count={routines?.filter(r => !r.archivedOn).length}
      views={!none && <Segmented size="s" label="Show" value={kind} onChange={setPicked} options={[{ value: 'week', label: 'Weekdays' }, { value: 'weekend', label: 'Weekend' }]} />}
      actions={!none && <><WeekendButton />{isOn('routine.templates') && <Button icon={<LayoutTemplate size={14} />} onClick={() => openTemplates(kind === 'weekend' ? 'weekend' : 'weekdays')}>Templates</Button>}<Button variant="primary" icon={<Plus size={14} />} onClick={() => openRoutine({ schedule: { kind: 'weekdays', days: kind === 'weekend' ? prefs.weekend : workdays(prefs.weekend) } })}>New routine</Button></>}>
      <Ghost on={!routines || !habits}>{none ? <RoutineEmpty /> : <RoutineList kind={kind} />}</Ghost>
    </Page>
  )
}

type Kind = 'week' | 'weekend'
/** The routines as they are on weekdays or at the weekend. */
function RoutineList({ kind = 'week' }: { kind?: Kind }) {
  const routines = useRecords('routine'), habits = useRecords('habit')
  const projects = useProjects() ?? []
  const prefs = useRoutinePrefs(), today = todayOf(prefs)
  const [showOld, toggleOld] = useFolded('routine:archived', false)

  const weekend = kind === 'weekend', due = (s: Schedule | null | undefined) => !s || covers(s, prefs.weekend, weekend)
  const over = (x: Routine | Habit) => !!x.schedule && (lastDay(x.schedule) ?? '9') < today, all = (habits ?? []).filter(h => !h.archivedOn && !over(h)).sort(byOrder), kept = (routines ?? []).filter(r => !r.archivedOn), single = kept.filter(r => r.schedule.kind === 'once' && !over(r)).sort((a, b) => lastDay(a.schedule)!.localeCompare(lastDay(b.schedule)!)), live0 = kept.filter(r => r.schedule.kind !== 'once' && !over(r)).sort(byOrder), byId = new Map(routines?.map(r => [r.id, r]))
  const inPlay = new Set(live0.map(r => r.id)), active = all.filter(h => (!h.routineId || !byId.has(h.routineId) || inPlay.has(h.routineId)) && due(h.schedule ?? byId.get(h.routineId ?? '')?.schedule))
  const shown = live0.filter(r => due(r.schedule) || active.some(h => h.routineId === r.id)), away = live0.filter(r => !shown.includes(r))
  /** What is added here is for these days, unless its routine has no others. */
  const days = { kind: 'weekdays' as const, days: weekend ? prefs.weekend : workdays(prefs.weekend) }
  const scheduleIn = (r: Routine) => (covers(r.schedule, prefs.weekend, !weekend) ? days : null)
  const saveAs = (r: Routine) => { const b = blockFrom(r, all, prefs.weekend, weekend), both = covers(r.schedule, prefs.weekend, true) && covers(r.schedule, prefs.weekend, false); openTemplate({ title: r.title, icon: r.icon, days: both ? 'any' : weekend ? 'weekend' : 'weekdays', block: b.time ? partAt(b.time, prefs.parts) : b.part, blocks: [b] }) }
  const live = new Set(routines?.map(r => r.id))
  // One whose routine is in Trash is on its own until that comes back.
  const homeOf = (h: Habit) => (h.routineId && live.has(h.routineId) ? h.routineId : null)
  const listOf = (h: Habit) => active.filter(x => homeOf(x) === homeOf(h))
  const loose = active.filter(h => !homeOf(h))
  const old = [
    ...(routines ?? []).filter(r => r.archivedOn || over(r)).map(row => ({ type: 'routine' as const, row })),
    ...(habits ?? []).filter(h => h.archivedOn || over(h)).map(row => ({ type: 'habit' as const, row })),
  ].map(x => ({ ...x, since: x.row.archivedOn ?? lastDay(x.row.schedule!)! })).sort((a, b) => b.since.localeCompare(a.since))

  const routineOrder = useReorder<Routine>(true, shown, () => shown, placeRoutine)
  const habitOrder = useReorder<Habit>(true, active, listOf, placeHabit)

  const pauseOf = (row: Routine | Habit) => {
    const p = pausedOn(row.pauses, today)
    return p && <Pill tone="amber" title={p.reason || undefined}>{p.to ? `Paused until ${dayText(p.to)}` : 'Paused'}</Pill>
  }
  const rows = (list: Habit[], when: (h: Habit) => { from: string | null; to: string | null }) => list.map(h => {
    const { from, to } = when(h), range = rangeText(from, to)
    const meta = [!(range && h.measure === 'timer') && targetText(h), h.schedule && !(h.schedule.kind === 'daily' && !h.routineId) && scheduleText(h.schedule, prefs.weekStart, prefs.weekend), !h.routineId && !h.time && whenText(h), !range && h.minutes && lengthText(h.minutes), projects.find(p => p.id === h.projectId)?.name].filter(Boolean)
    return (
      <div key={h.id} className="row routine-habit" {...habitOrder.drag(h)}>
        <button type="button" className="row-open" aria-label={`Edit ${h.title}`} onClick={() => openHabit(h)} />
        <Mark small emoji={h.icon} icon={MEASURES[h.measure].icon} />
        <div className="routine-text"><span className="routine-habit-title">{h.title}</span>{meta.length > 0 && <span className="routine-meta">{meta.join(' · ')}</span>}</div>
        {pauseOf(h)}
        {range && <span className="routine-span">{range}</span>}
        <RowMenu type="habit" row={h} paused={!!pausedOn(h.pauses, today)} step={habitOrder.step(h)} />
      </div>
    )
  })

  return (
    <div className="routines">
      <div className="routine-grid">
        {shown.map(r => {
          const own = active.filter(h => h.routineId === r.id), t = timed(r, weekend), minutes = minutesOf(t, own, weekend), { steps } = stepsOf(t, own, weekend)
          return (
            <section key={r.id} className="card pad-m routine-card" aria-label={r.title} {...routineOrder.drag(r)}>
              <header>
                <Mark emoji={r.icon} icon={PARTS[r.part].icon} color={r.color} />
                <div className="routine-text"><h2>{r.title}</h2><p className="routine-meta">{[t.time ? rangeText(t.time, minutes ? laterBy(t.time, minutes) : null) : whenText(r), scheduleText(r.schedule, prefs.weekStart, prefs.weekend), minutes > 0 && lengthText(minutes), projects.find(p => p.id === r.projectId)?.name].filter(Boolean).join(' · ')}</p></div>
                {pauseOf(r)}
                <RowMenu type="routine" row={r} paused={!!pausedOn(r.pauses, today)} step={routineOrder.step(r)} onTemplate={isOn('routine.templates') ? () => saveAs(r) : undefined} />
              </header>
              {own.length > 0 && <div className="rows">{rows(own, h => steps.get(h.id)!)}</div>}
              {!own.length && <p className="routine-none">{all.some(h => h.routineId === r.id) ? `None of its habits are ${weekend ? 'at the weekend' : 'on weekdays'}.` : 'No habits: time you keep free.'}</p>}
              <div className="routine-add">
                <Button small variant="ghost" icon={<Plus size={14} />} aria-label={`Add a habit to ${r.title}`} onClick={() => openHabit({ routineId: r.id, schedule: scheduleIn(r) })}>Add habit</Button>
                {weekend && r.time && !r.weekend && r.schedule.kind === 'daily' && <Button small variant="ghost" icon={<CalendarClock size={14} />} aria-label={`Weekend times for ${r.title}`} onClick={() => openRoutine({ ...r, weekend: { time: r.time!, minutes: r.minutes } })}>Set weekend times</Button>}
              </div>
            </section>
          )
        })}
        <section className="card pad-m routine-card" aria-label="Habits on their own">
          <header><Mark emoji="" icon={PARTS.any.icon} /><div className="routine-text"><h2>On their own</h2><p className="routine-meta">Habits that aren’t part of a routine</p></div></header>
          {loose.length > 0 && <div className="rows">{rows(loose, h => spanOf(h, weekend))}</div>}
          <div className="routine-add"><Button small variant="ghost" icon={<Plus size={14} />} aria-label="Add a habit on its own" onClick={() => openHabit()}>Add habit</Button></div>
        </section>
      </div>
      {away.length > 0 && <p className="day-paused">Only {weekend ? 'on weekdays' : 'at the weekend'}: {away.map(r => r.title).join(', ')}.</p>}
      {single.length > 0 && <section className="routine-single" aria-label="On single days"><h2>On single days</h2><div className="rows">{single.map(r => (
        <div key={r.id} className="row routine-habit">
          <button type="button" className="row-open" aria-label={`Edit ${r.title}`} onClick={() => openRoutine(r)} />
          <Mark small emoji={r.icon} icon={PARTS[r.part].icon} color={r.color} />
          <div className="routine-text"><span className="routine-habit-title">{r.title}</span><span className="routine-meta">{scheduleText(r.schedule)}</span></div>
          {r.time && <span className="routine-span">{rangeText(r.time, laterBy(r.time, minutesOf(r, all.filter(h => h.routineId === r.id))))}</span>}
          <RowMenu type="routine" row={r} paused={false} step={undefined} />
        </div>))}</div></section>}
      {old.length > 0 && <section className="routine-old">
        <FoldToggle open={showOld} onToggle={toggleOld} label={showOld ? 'Hide archived and over' : 'Show archived and over'} controls="routine-archived"><span>Archived and over <span className="count">{old.length}</span></span></FoldToggle>
        <Fold open={showOld} id="routine-archived">{old.map(({ type, row, since }) => (
          <div key={row.id} className="row routine-habit">
            <Mark small emoji={row.icon} icon={type === 'routine' ? Repeat : MEASURES[(row as Habit).measure].icon} />
            <div className="routine-text"><span className="routine-habit-title">{row.title}</span><span className="routine-meta">{type === 'routine' ? 'Routine' : 'Habit'} · {row.archivedOn ? 'archived' : 'ended'} {dayText(since)}</span></div>
            {row.archivedOn && <Button small icon={<ArchiveRestore size={13} />} onClick={() => act('routine.archive', { type, id: row.id, archived: false })}>Bring back</Button>}
            <RowMenu type={type} row={row} paused={false} step={undefined} />
          </div>
        ))}</Fold>
      </section>}
    </div>
  )
}
