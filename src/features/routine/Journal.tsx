import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Angry, ArrowRight, CalendarCheck, Check, CircleCheck, Timer, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, ChevronLeft, ChevronRight, Frown, Laugh, Lock, Meh, NotebookPen, Smile, Zap, type LucideIcon, Download } from 'lucide-react'
import { downloadJournal } from '../../app/downloads'
import { journalFormats } from '../../app/formats'
import type { Journal } from '../../core/model/schemas'
import { daysBetween, lastOfMonth, periodStart, plusDays } from '../../core/routine/day'
import { WEEKDAYS } from '../../core/routine/schedule'
import { factsOf, isWritten } from '../../core/routine/insights'
import { dayView } from '../../core/routine/today'
import { openOn } from '../../core/routine/plan'
import { plural } from '../../app/format'
import { act, useRecords, useTasks } from '../../app/hooks'
import { href, routeNow, setParams, useRoute } from '../../app/router'
import { keysNow, useCommands } from '../../app/shortcuts'
import { Page } from '../../app/Shell'
import { Button, ButtonLink, Card, CardHeader, DateField, Ghost, IconButton, Input, Segmented, TextArea, openWindow, useWindow, WindowPanel, TickRow, useTicks } from '../../ui'
import { NoteText } from '../notes/NoteText'
import { Carry } from './Carry'
import { useRoutineData, type RoutineData } from './data'
import { openHistory } from './forms'
import { dayText, lengthText, Ring } from './shared'

type Kind = Journal['kind']
const MOODS: { label: string; icon: LucideIcon }[] = [{ label: 'Bad', icon: Angry }, { label: 'Low', icon: Frown }, { label: 'OK', icon: Meh }, { label: 'Good', icon: Smile }, { label: 'Great', icon: Laugh }]
const ENERGY: { label: string; icon: LucideIcon }[] = [{ label: 'Drained', icon: BatteryWarning }, { label: 'Tired', icon: BatteryLow }, { label: 'OK', icon: BatteryMedium }, { label: 'Fresh', icon: BatteryFull }, { label: 'Full of it', icon: Zap }]
const TONES = ['var(--red)', 'var(--amber)', 'var(--text-muted)', 'var(--green)', 'var(--green)']
const nameOf = (kind: Kind, date: string) => (kind === 'week' ? `${dayText(date)} – ${dayText(plusDays(date, 6))}` : dayText(date))
const monthOf = (date: string) => new Date(`${date}T00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
const longDay = (date: string) => new Date(`${date}T00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(date.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) })
const plain = (markdown: string) => markdown.replace(/[#>*_`~[\]]|\(https?:[^)]*\)/g, '').replace(/\s+/g, ' ').trim()
const textOf = (j: Journal) => [plain(j.body), ...j.answers.map(a => a.answer)].filter(Boolean).join(' · ')

/** A page for each day and week: what happened, then what the person writes about it. Nothing of it goes to agents. */
export default function JournalPage() {
  const { params } = useRoute(), data = useRoutineData(), journals = useRecords('journal')
  const kind: Kind = params.get('kind') === 'week' ? 'week' : 'day', asked = params.get('day'), today = data?.today ?? ''
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(`${asked}T00:00:00Z`)) && asked < today ? asked : today
  const date = data && kind === 'week' ? periodStart(day, 'week', data.prefs.weekStart) : day
  const go = (d: string, k = kind) => setParams({ day: d >= today ? null : d, kind: k === 'week' ? 'week' : null })
  const step = kind === 'week' ? 7 : 1, last = plusDays(date || '2026-01-01', step) > today
  useCommands({ 'journal.today': () => go(today), 'journal.day': () => go(day, 'day'), 'journal.week': () => go(day, 'week'), 'journal.prev': () => go(plusDays(date, -step)), 'journal.next': !last && (() => go(plusDays(date, step))) }, !!data)
  return (
    <Page title="Journal" icon={NotebookPen} views={data && <span className="day-nav">
      <Segmented size="s" label="Look back on" value={kind} onChange={k => go(day, k)} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />
      <IconButton small label={`The ${kind} before`} shortcut={keysNow('journal.prev')} onClick={() => go(plusDays(date, -step))}><ChevronLeft size={15} /></IconButton>
      <DateField size="s" variant="ghost" label="Day" required value={date} max={today} format={d => (kind === 'week' ? nameOf('week', d) : d === today ? 'Today' : dayText(d))} onChange={d => d && go(d)} />
      <IconButton small label={`The ${kind} after`} shortcut={keysNow('journal.next')} disabled={last} onClick={() => go(plusDays(date, step))}><ChevronRight size={15} /></IconButton>
    </span>}>
      {!data || !journals ? <Ghost><p>Reading the journal of this day</p></Ghost> : (
        <div className="day-wrap"><div className="journal">
          <div className="journal-entry">
            <Entry key={`${kind}:${date}`} data={data} journals={journals} kind={kind} date={date} />
            {kind === 'day' && date === today && <StillOpen data={data} />}
          </div>
          <div className="journal-side">
            <Card className="journal-calendar"><Month journals={journals} kind={kind} date={date} today={today} weekStart={data.prefs.weekStart} onPick={d => go(d, 'day')} /></Card>
            <Happened key={`${kind}:${date}`} data={data} kind={kind} date={date} />
          </div>
          <Earlier journals={journals} kind={kind} date={date} onOpen={j => go(j.date, j.kind)} />
        </div></div>
      )}
    </Page>
  )
}

/** Today's page in a window, over whatever is open. On that very page it only goes to where one writes: two of it would write over each other. */
export function openJournal() {
  const { path, params } = routeNow(), field = path[0] === 'routine' && path[1] === 'journal' && !params.get('day') && !params.get('kind') ? document.querySelector<HTMLElement>('.page .journal-ask :is(textarea, [contenteditable="true"])') : null
  if (field) { field.scrollIntoView({ block: 'center' }); field.focus(); return }
  openWindow(<JournalToday />, { id: 'journal:today', icon: <NotebookPen size={16} /> })
}
function JournalToday() {
  const data = useRoutineData(), journals = useRecords('journal'), { path, params } = useRoute(), { close } = useWindow()
  const there = path[0] === 'routine' && path[1] === 'journal' && !params.get('day') && !params.get('kind')
  useEffect(() => { if (there) close() }, [there])
  return <WindowPanel label="Today’s journal" width={620} className="journal-win">{!data || !journals ? <Ghost><p>Reading today’s page</p></Ghost> : !there && <Entry key={data.today} data={data} journals={journals} kind="day" date={data.today} />}</WindowPanel>
}

type Draft = Pick<Journal, 'mood' | 'energy' | 'answers' | 'body'>
function Entry({ data, journals, kind, date }: { data: RoutineData; journals: Journal[]; kind: Kind; date: string }) {
  const { prefs, today } = data, { review } = prefs
  const kept = journals.find(j => j.kind === kind && j.date === date)
  const [v, setV] = useState<Draft>(() => ({ mood: kept?.mood ?? null, energy: kept?.energy ?? null, answers: kept?.answers ?? [], body: kept?.body ?? '' }))
  // Saved while writing, a moment after the last key; and at once when this goes away.
  const waiting = useRef<Partial<Draft>>({}), timer = useRef<ReturnType<typeof setTimeout>>(undefined), [saved, setSaved] = useState<'' | 'saving' | 'saved' | 'failed'>('')
  const flush = async () => {
    clearTimeout(timer.current)
    const what = waiting.current
    if (!Object.keys(what).length) return
    waiting.current = {}
    const ok = await act('journal.write', { date, kind, ...what }, { quiet: true, undo: false })
    // Kept for the next try, under what was written since.
    if (!ok) waiting.current = { ...what, ...waiting.current }
    setSaved(!ok ? 'failed' : Object.keys(waiting.current).length ? 'saving' : 'saved')
  }
  const set = (patch: Partial<Draft>, now = false) => {
    setV(x => ({ ...x, ...patch }))
    waiting.current = { ...waiting.current, ...patch }
    setSaved('saving')
    clearTimeout(timer.current)
    if (now) void flush()
    else timer.current = setTimeout(() => void flush(), 700)
  }
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void flush() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); void flush() }
  }, [])

  const questions = review[kind], answerOf = (q: string) => v.answers.find(a => a.question === q)?.answer ?? ''
  // One that was answered and isn't asked any more keeps its place under the others.
  const all = [...questions, ...v.answers.filter(a => !questions.includes(a.question)).map(a => a.question)]
  const answer = (question: string, text: string) => set({ answers: all.flatMap(q => { const a = q === question ? text : answerOf(q); return a ? [{ question: q, answer: a }] : [] }) })
  // What the last page ended with: a week's change to make, or what a day was to be about.
  const before = journals.find(j => j.kind === kind && j.date === plusDays(date, kind === 'week' ? -7 : -1)), change = kind === 'week' ? before?.answers.at(-1) : before?.answers.find(a => a.question === review.day.at(-1))
  return (
    <Card className="journal-write" aria-label={kind === 'week' ? 'Your week' : 'Your day'}>
      <header className="journal-head">
        <div><h2>{kind === 'week' ? nameOf(kind, date) : longDay(date)}</h2><p>{kind === 'week' ? 'Your week' : date === today ? 'Today' : 'Your day'}</p></div>
        {/* Only what goes wrong is worth interrupting for. */}
        <span className="journal-saved" data-state={saved || undefined}>{saved === 'failed' ? <span role="alert">Not saved. <button type="button" className="link-btn" onClick={() => void flush()}>Try again</button></span>
          : saved === 'saving' ? 'Saving…' : saved === 'saved' ? <><Check size={13} aria-hidden="true" />Saved</> : <><Lock size={13} aria-hidden="true" />Private</>}</span>
      </header>
      {change && <blockquote className="journal-before"><span>{kind === 'week' ? 'The week before' : 'The day before'} · {change.question}</span>{change.answer}</blockquote>}
      {(review.mood || review.energy || v.mood !== null || v.energy !== null) && <div className="journal-scales">
        {(review.mood || v.mood !== null) && <Scale label={kind === 'week' ? 'How was the week?' : date === today ? 'How is your day?' : 'How was the day?'} of={MOODS} value={v.mood} onChange={mood => set({ mood }, true)} />}
        {(review.energy || v.energy !== null) && <Scale label="Your energy" of={ENERGY} value={v.energy} onChange={energy => set({ energy }, true)} />}
      </div>}
      <div className="journal-sheet">
        {all.map(q => <label key={q} className="journal-ask"><span>{q}</span><TextArea className="bare" autosize maxRows={40} rows={1} placeholder="Write an answer" value={answerOf(q)} onChange={e => answer(q, e.target.value)} /></label>)}
        <div className="journal-ask"><span>Anything else</span><NoteText noFiles className="journal-body" label="Anything else" value={v.body} onChange={body => set({ body })} placeholder="Write freely, or type “/” for headings and lists" /></div>
      </div>
      <p className="journal-foot">Saved as you write, and never given to agents. <a href={href('settings/routine')}>Change the questions</a></p>
    </Card>
  )
}

function Scale({ label, of, value, onChange }: { label: string; of: typeof MOODS; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="journal-scale" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div>{of.map(({ label: name, icon: Icon }, i) => <button key={name} type="button" aria-pressed={value === i + 1} style={{ '--tone': TONES[i] } as React.CSSProperties} onClick={() => onChange(value === i + 1 ? null : i + 1)}><Icon size={20} aria-hidden="true" />{name}</button>)}</div>
    </div>
  )
}

/** What is left of today's plan. */
function StillOpen({ data }: { data: RoutineData }) {
  const tasks = useTasks(), open = tasks ? openOn(data.days, tasks.byId, data.today) : []
  return open.length ? <Carry left={open} today={data.today} first={plusDays(data.today, 1)} title={`${plural(open.length, 'thing')} still open`} hint="Move them now, or leave them and be asked tomorrow." /> : null
}

const ROWS = 4, PILLS = 6
/** What DevFlow knows about it, to write from. What wasn't done comes first; the rest is one click away. */
function Happened({ data, kind, date }: { data: RoutineData; kind: Kind; date: string }) {
  const tasks = useTasks(), { today, prefs } = data, to = kind === 'week' ? plusDays(date, 6) : date
  const facts = useMemo(() => tasks && factsOf(data, tasks.list, date, to, today, prefs.dayEnds), [data, tasks, date, to, today, prefs.dayEnds])
  const [allTasks, setAllTasks] = useState(false), [allHabits, setAllHabits] = useState(false)
  if (!facts || !tasks) return null
  const minutes = Math.round(facts.focus / 60), isToday = kind === 'day' && date === today
  const numbers: [LucideIcon, string, string, number][] = [
    [CircleCheck, 'Tasks finished', String(facts.tasks.length), facts.tasks.length], [CalendarCheck, 'Planned blocks done', String(facts.blocks), facts.blocks], [Timer, 'Focus time', lengthText(minutes), minutes],
  ]
  const on = (d: string) => dayView(data.routines, data.habits, data.days, d, prefs), isDone = (state: string) => state === 'done' || state === 'kept'
  const habits = kind === 'day' ? on(date).parts.flatMap(p => p.groups.flatMap(g => g.items)).filter(i => i.rule.measure !== 'number' && !i.spare).sort((a, b) => Number(isDone(a.state)) - Number(isDone(b.state))) : []
  const week = kind === 'week' ? Array.from({ length: 7 }, (_, i) => { const d = plusDays(date, i); return { d, view: d > today ? null : on(d) } }) : []
  const say = !facts.asked ? 'No habits due' : facts.done === facts.asked ? 'Every habit done' : !facts.done ? (isToday ? 'Nothing checked off yet' : 'No habit done') : `${facts.done} of ${plural(facts.asked, 'habit')} done`
  const finished = allTasks ? facts.tasks : facts.tasks.slice(0, ROWS), pills = allHabits ? habits : habits.slice(0, PILLS)
  return (
    <Card className="journal-facts" aria-label="What happened">
      <CardHeader title="What happened" actions={kind === 'day' && <ButtonLink size="s" variant="quiet" href={href('routine', isToday ? {} : { day: date })}>{isToday ? 'Check off' : 'Open day'}<ArrowRight size={13} /></ButtonLink>} />
      <div className="journal-stand">
        <Ring share={facts.asked ? facts.done / facts.asked : 0}>{facts.asked > 0 && facts.done === facts.asked ? <Check size={20} strokeWidth={2.5} aria-hidden="true" /> : <b>{facts.asked ? `${Math.round((facts.done / facts.asked) * 100)}%` : '–'}</b>}</Ring>
        <p><b>{say}</b>{facts.done < facts.asked && <span>{facts.asked - facts.done} {isToday ? 'still to go' : kind === 'week' && to >= today ? 'not done so far' : 'missed'}</span>}</p>
      </div>
      {week.length > 0 && <div className="day-week journal-week">{week.map(({ d, view }) => <button key={d} type="button" disabled={d > today} aria-label={`${dayText(d)}${view?.total ? `, ${view.done} of ${view.total} done` : ''}`} onClick={() => setParams({ kind: null, day: d === today ? null : d })}><span>{new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}</span><Ring share={view?.total ? view.done / view.total : null}>{Number(d.slice(8))}</Ring></button>)}</div>}
      {pills.length > 0 && <ul className="journal-habits" aria-label="Habits">{pills.map(({ habit: h, state }) => <li key={h.id} data-state={state}><button type="button" onClick={() => openHistory(h.id)}>{isDone(state) ? <Check size={13} strokeWidth={3} aria-label="Done:" /> : h.icon && <span aria-hidden="true">{h.icon}</span>}<span>{h.title}</span></button></li>)}
        {habits.length > PILLS && <li><button type="button" className="journal-more" aria-expanded={allHabits} onClick={() => setAllHabits(!allHabits)}>{allHabits ? 'Fewer' : `${habits.length - PILLS} more`}</button></li>}</ul>}
      <dl className="journal-numbers">{numbers.map(([Icon, what, n, some]) => <div key={what} data-none={!some || undefined}><Icon size={15} aria-hidden="true" /><dt>{what}</dt><dd>{n}</dd></div>)}</dl>
      {finished.length > 0 && <><h3>Finished</h3><ul>{finished.map(t => <li key={t.id}><CircleCheck size={15} className="journal-tick" aria-hidden="true" /><button type="button" className="plan-name" title={t.title} onClick={() => setParams({ task: t.id })}>{t.title}</button></li>)}</ul></>}
      {facts.tasks.length > ROWS && <Button small variant="ghost" aria-expanded={allTasks} onClick={() => setAllTasks(!allTasks)}>{allTasks ? 'Fewer' : `${facts.tasks.length - ROWS} more`}</Button>}
      {kind === 'week' && facts.slipped.length > 0 && <><h3>What slipped</h3><ul>{facts.slipped.slice(0, 5).map(s => <li key={s.habit.id}><button type="button" className="plan-name" onClick={() => openHistory(s.habit.id)}>{s.habit.title}</button><span className="routine-meta">Missed {s.missed} of {s.of}</span></li>)}</ul></>}
    </Card>
  )
}

const FEW = 8
/** A month of days in the colour of their mood, to go to one of them. */
function Month({ journals, kind, date, today, weekStart, onPick }: { journals: Journal[]; kind: Kind; date: string; today: string; weekStart: number; onPick: (date: string) => void }) {
  const [month, setMonth] = useState(date.slice(0, 7)), first = `${month}-01`, length = lastOfMonth(first), lead = daysBetween(periodStart(first, 'week', weekStart), first)
  useEffect(() => setMonth(date.slice(0, 7)), [date])
  const by = new Map(journals.filter(j => j.kind === 'day' && isWritten(j)).map(j => [j.date, j]))
  const written = [...by.values()].filter(j => j.date.startsWith(month)), moods = written.flatMap(j => (j.mood ? [j.mood] : []))
  const usual = moods.length > 2 ? MOODS[Math.round(moods.reduce((n, m) => n + m, 0) / moods.length) - 1].label : null
  const inWeek = (d: string) => kind === 'week' && d >= date && d <= plusDays(date, 6)
  return (
    <section className="journal-month" aria-label="Month">
      <header><h2>{monthOf(first)}</h2>
        <IconButton small label="The month before" onClick={() => setMonth(plusDays(first, -1).slice(0, 7))}><ChevronLeft size={15} /></IconButton>
        <IconButton small label="The month after" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(plusDays(first, length).slice(0, 7))}><ChevronRight size={15} /></IconButton></header>
      <div>
        {Array.from({ length: 7 }, (_, i) => <span key={i} aria-hidden="true">{WEEKDAYS[(i + weekStart) % 7].slice(0, 2)}</span>)}
        {Array.from({ length }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`, j = by.get(d), mood = j?.mood ? MOODS[j.mood - 1].label : null
          return <button key={d} type="button" disabled={d > today} data-written={!!j || undefined} data-today={d === today || undefined} data-week={inWeek(d) || undefined} aria-current={kind === 'day' && d === date ? 'date' : undefined} aria-label={`${dayText(d)}${j ? `, ${mood ?? 'written'}` : ''}`} title={mood ?? undefined}
            style={{ ...(i ? {} : { gridColumnStart: lead + 1 }), ...(j?.mood ? { '--tone': TONES[j.mood - 1] } : {}) } as React.CSSProperties} onClick={() => onPick(d)}>{i + 1}</button>
        })}
      </div>
      <p>{written.length ? <><b>{plural(written.length, 'day')}</b> written{usual && <>, {usual} on average</>}</> : by.size ? 'Nothing written this month' : 'Days you write about get the colour of their mood'}</p>
    </section>
  )
}

function Earlier({ journals, kind, date, onOpen }: { journals: Journal[]; kind: Kind; date: string; onOpen: (j: Journal) => void }) {
  const [q, setQ] = useState(''), [many, setMany] = useState(FEW)
  const written = useMemo(() => journals.filter(isWritten).sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind)), [journals])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), found = written.filter(j => { const t = `${textOf(j)} ${nameOf(j.kind, j.date)}`.toLowerCase(); return words.every(w => t.includes(w)) })
  const ticks = useTicks<Journal>({ items: found, idOf: j => j.id, noun: ['entry', 'entries'], actions: rows => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: journalFormats(rows.length), run: async (some, clear, as) => { if (await downloadJournal(some, as)) clear() } }] })
  // The one being written is above already.
  if (!written.some(j => j.kind !== kind || j.date !== date)) return null
  return (
    <Card className="journal-list" aria-label="Entries">
      <CardHeader title={<>Entries<span className="home-count">{written.length}</span></>} actions={<>{ticks.all}<Input size="s" type="search" aria-label="Search the journal" placeholder="Search the journal" value={q} onChange={e => { setQ(e.target.value); setMany(FEW) }} /></>} />
      {found.length ? <ul>{found.slice(0, many).map((j, i, list) => {
        const Icon = j.mood ? MOODS[j.mood - 1].icon : NotebookPen, month = monthOf(j.date), body = plain(j.body), text = [body, ...j.answers.map(a => a.answer)].filter(Boolean)
        return <li key={j.id}>{(!i || monthOf(list[i - 1].date) !== month) && <h3>{month}</h3>}<TickRow box={ticks.box(j)}><button type="button" aria-current={(j.kind === kind && j.date === date) || undefined} onClick={() => { onOpen(j); document.querySelector('.journal')?.scrollIntoView({ block: 'start' }) }}>
          <span className="home-sign" style={j.mood ? { '--sign': TONES[j.mood - 1] } as React.CSSProperties : undefined}><Icon size={16} aria-hidden="true" /></span>
          <span className="routine-text"><b>{j.kind === 'week' ? `Week of ${dayText(j.date)}` : dayText(j.date)}{j.mood && <small>{MOODS[j.mood - 1].label}</small>}</b><span className="journal-excerpt">{text.join(' ').slice(0, 260) || 'Only how it was'}</span></span>
        </button></TickRow></li>
      })}</ul> : <p className="muted">No entry has all of these words.</p>}
      {found.length > many && <Button small variant="ghost" onClick={() => setMany(many + 20)}>Show {Math.min(20, found.length - many)} more</Button>}
      {ticks.dock}
    </Card>
  )
}
