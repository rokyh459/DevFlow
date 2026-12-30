import React, { useEffect, useState } from 'react'
import { Ban, Check, Flame, Hash, History, Minus, MoreHorizontal, Pencil, Plus, RotateCcw, SkipForward, StickyNote, Timer } from 'lucide-react'
import { isAuto } from '@devflow/core/routine/auto'
import type { Item } from '@devflow/core/routine/today'
import type { Standing } from '@devflow/core/routine/streak'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { act } from '@devflow/kit/data/hooks'
import { onPhone } from '@devflow/kit/routing/surface'
import { plural } from '@devflow/kit/data/format'
import { IconButton, Input, Menu, Pill } from '@devflow/ui'
import { timerAct } from './Focus'
import { isOn } from '@devflow/core/modules/flags'
import { openHabit, openHistory } from './forms'
import { lengthText, Mark, MEASURES, SOURCES, rangeText, todayOf, useRoutinePrefs } from './shared'

const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 })
const log = (i: Item, what: object) => act('day.log', { habitId: i.habit.id, date: i.date, ...what }, { quiet: true })
/** Taken back; a note stays. */
export const clear = (i: Item) => log(i, i.habit.checkedBy !== 'me' || i.entry?.note && i.rule.measure !== 'number' ? { value: 0 } : { clear: true })
const stepOf = (i: Item) => (i.rule.measure === 'timer' ? 5 : 1)

const skip = (i: Item) => openForm({
  title: `Skip ${i.habit.title}`, icon: <SkipForward size={16} />, submitLabel: 'Skip', fields: [{ key: 'reason', label: 'Reason', placeholder: 'Travelling' }],
  onSubmit: async v => { await act('day.log', { habitId: i.habit.id, date: i.date, skipped: true, reason: v.reason }, { throws: true }) },
})
const note = (i: Item) => openForm({
  title: `Note on ${i.habit.title}`, icon: <StickyNote size={16} />, submitLabel: 'Save', fields: [{ key: 'note', label: 'Note', type: 'textarea', initial: i.entry?.note ?? '' }],
  onSubmit: async v => { await act('day.log', { habitId: i.habit.id, date: i.date, note: v.note }, { throws: true, quiet: true }) },
})
const exact = (i: Item) => openForm({
  title: i.habit.title, icon: <Hash size={16} />, submitLabel: 'Save',
  fields: [{ key: 'value', label: i.rule.measure === 'timer' ? 'Minutes' : i.habit.unit || 'How much', required: true, initial: i.entry?.value ? String(i.entry.value) : '' }],
  onSubmit: async v => {
    const value = Number(v.value.replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) return 'Type a number, like 12 or 2.5.'
    await act('day.log', { habitId: i.habit.id, date: i.date, value }, { throws: true, quiet: true })
  },
})

/** The circle at the start: done or not, or how far along. For something to avoid or a number it only shows how it is. */
function HabitCheck({ item: i }: { item: Item }) {
  const done = i.state === 'done', { measure, target } = i.rule
  if (measure === 'avoid') return <span className="habit-check" data-state={i.state} aria-hidden="true"><Ban size={13} /></span>
  if (measure === 'number') return <span className="habit-check" data-state={i.state} aria-hidden="true">{done && <Check size={14} strokeWidth={3} />}</span>
  return (
    <button type="button" className="habit-check" role="checkbox" aria-checked={done ? true : i.share > 0 && i.state !== 'skipped' ? 'mixed' : false} data-state={i.state} data-habit-check style={{ '--share': `${i.share * 100}%` } as React.CSSProperties}
      aria-label={i.habit.title} title={done ? 'Mark not done' : 'Mark done'} onClick={() => (done ? clear(i) : log(i, { value: target && measure !== 'check' ? target : 1 }))}>
      {done && <Check size={14} strokeWidth={3} />}
    </button>
  )
}

/** A number is saved when the field is left or with Enter. */
function NumberEntry({ item: i }: { item: Item }) {
  const saved = i.entry?.value === undefined || i.entry.skipped ? '' : String(i.entry.value)
  const [text, setText] = useState(saved)
  useEffect(() => setText(saved), [saved, i.date])
  const save = () => {
    const value = Number(text.trim().replace(',', '.'))
    if (text.trim() === saved) return
    if (!text.trim()) return void clear(i)
    if (!Number.isFinite(value) || value < 0) return setText(saved)
    void log(i, { value })
  }
  return (
    <form className="habit-number" onSubmit={e => { e.preventDefault(); save() }}>
      <Input size="s" inputMode="decimal" aria-label={`${i.habit.title}${i.habit.unit ? ` in ${i.habit.unit}` : ''}`} placeholder="–" value={text} onChange={e => setText(e.target.value)} onBlur={save} trailing={i.habit.unit ? <span className="control-unit">{i.habit.unit}</span> : undefined} />
    </form>
  )
}

export function HabitValue({ item: i }: { item: Item }) {
  const { measure, target } = i.rule, value = i.entry?.value ?? 0
  if (i.state === 'skipped' || measure === 'check') return null
  if (measure === 'number') return <NumberEntry item={i} />
  if (measure === 'avoid') return (
    <span className="habit-steps">
      {value > 0 && <IconButton small label={`Take one back from ${i.habit.title}`} onClick={() => (value > 1 ? log(i, { add: -1 }) : clear(i))}><Minus size={14} /></IconButton>}
      {(value > 0 || !!target) && <b data-over={i.state === 'slipped' || undefined}>{num(value)}{target ? ` / ${num(target)}` : ''}</b>}
      <button type="button" className="habit-slip" onClick={() => log(i, { add: 1 })} aria-label={`${i.habit.title}: ${target ? 'add one' : 'slipped'}`}>{target ? 'Add one' : 'Slipped'}</button>
    </span>
  )
  const step = stepOf(i)
  return (
    <span className="habit-steps" style={{ '--share': `${i.share * 100}%` } as React.CSSProperties}>
      <IconButton small label={`Less ${i.habit.title}`} disabled={!value} onClick={() => (value > step ? log(i, { add: -step }) : clear(i))}><Minus size={14} /></IconButton>
      <button type="button" className="habit-amount" title="Type an amount" aria-label={`${i.habit.title}: ${num(value)} of ${num(target ?? 0)} ${measure === 'timer' ? 'minutes' : i.habit.unit}. Type an amount.`} onClick={() => exact(i)}><b>{num(value)}</b> / {num(target ?? 0)}{measure === 'timer' ? ' min' : i.habit.unit && ` ${i.habit.unit}`}</button>
      <IconButton small label={`More ${i.habit.title}`} onClick={() => log(i, { add: step })}><Plus size={14} /></IconButton>
    </span>
  )
}

/** One habit on one day, with everything to record it. `plain`: without its window behind it, inside that window. */
export function HabitRow({ item: i, standing, plain }: { item: Item; standing?: Standing; plain?: boolean }) {
  const { habit: h, period } = i, streak = isOn('routine.streaks') ? standing?.streak ?? 0 : 0
  const meta = [
    i.at?.from ? rangeText(i.at.from, i.at.to) : h.minutes && lengthText(h.minutes),
    period && (i.spare ? `Enough for this ${period.per}` : `${period.done} of ${period.times} this ${period.per}`), h.checkedBy !== 'me' && isOn('routine.auto') && (isAuto(i.entry) ? `Checked by ${SOURCES[h.checkedBy].by}` : 'Set by you'), i.entry?.note,
  ].filter(Boolean)
  // Its time, or what is missing of it; only today can be worked on.
  const today = todayOf(useRoutinePrefs()), minutes = i.rule.measure === 'timer' ? Math.max(0, Math.ceil((i.rule.target ?? 0) - (i.entry?.value ?? 0))) : i.at?.minutes || h.minutes || 0
  const pick = (v: string) => {
    switch (v) {
      case 'timer': return timerAct('start', { habitId: h.id, title: h.title, minutes, cycle: false })
      case 'skip': return skip(i)
      case 'unskip': return log(i, { skipped: false })
      case 'note': return note(i)
      case 'exact': return exact(i)
      case 'clear': return log(i, { clear: true })
      case 'history': return openHistory(h.id)
      default: return openHabit(h)
    }
  }
  return (
    <div className="row habit-row" data-state={i.state} data-spare={i.spare || undefined}>
      {!plain && <button type="button" className="row-open" aria-label={`History of ${h.title}`} onClick={() => openHistory(h.id)} />}
      <HabitCheck item={i} />
      {/* On the phone only a picture of its own: the sign for its kind says nothing the row doesn’t, beside the circle. */}
      {!plain && (!onPhone() || h.icon) && <HabitMark habit={h} small />}
      <div className="routine-text">
        <span className="routine-habit-title">{h.title}</span>
        {meta.length > 0 && <span className="routine-meta">{meta.join(' · ')}</span>}
      </div>
      <div className="habit-side">
        {i.state === 'skipped' && <Pill title={i.entry?.reason}>{i.entry?.reason ? `Skipped: ${i.entry.reason}` : 'Skipped'}</Pill>}
        <HabitValue item={i} />
        {streak > 1 && !plain && <span className="habit-streak" title={`${plural(streak, standing!.counted)} in a row`}><Flame size={13} aria-hidden="true" />{streak}<span className="visually-hidden"> {standing!.counted}s in a row</span></span>}
        <Menu label={`Actions for ${h.title}`} placement="bottom-end" onPick={pick} items={[
          ...(i.date === today && minutes > 0 && i.state === 'left' && isOn('routine.timer') ? [{ value: 'timer', label: `Start ${minutes} min`, icon: <Timer size={14} /> }] : []),
          i.state === 'skipped' ? { value: 'unskip', label: 'Don’t skip', icon: <RotateCcw size={14} /> } : { value: 'skip', label: 'Skip…', icon: <SkipForward size={14} /> },
          { value: 'note', label: i.entry?.note ? 'Edit note…' : 'Add a note…', icon: <StickyNote size={14} /> },
          ...(i.rule.measure === 'amount' || i.rule.measure === 'timer' ? [{ value: 'exact', label: 'Type an amount…', icon: <Hash size={14} /> }] : []),
          ...(i.entry && (h.checkedBy === 'me' || !isAuto(i.entry)) ? [{ value: 'clear', label: h.checkedBy === 'me' ? 'Clear this day' : `Let ${SOURCES[h.checkedBy].by} check it again`, icon: <RotateCcw size={14} /> }] : []),
          ...(plain && onPhone() ? [] : ['divider' as const]),
          ...(plain ? [] : [{ value: 'history', label: 'History', icon: <History size={14} /> }]),
          ...(onPhone() ? [] : [{ value: 'edit', label: 'Edit habit', icon: <Pencil size={14} /> }]),
        ]} trigger={p => <IconButton small label={`Actions for ${h.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
      </div>
    </div>
  )
}

export const HabitMark = ({ habit, color, small }: { habit: Item['habit']; color?: string | null; small?: boolean }) => <Mark small={small} emoji={habit.icon} icon={MEASURES[habit.measure].icon} color={color} />
