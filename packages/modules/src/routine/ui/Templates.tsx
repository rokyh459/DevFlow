import React, { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, LayoutTemplate, MoreHorizontal, Pencil, Plus, Repeat, Trash2, TriangleAlert } from 'lucide-react'
import type { DayPart, Measure, Template, TemplateBlock } from '@devflow/core/model/schemas'
import { scheduleText, targetText } from '@devflow/core/routine/schedule'
import { clashesWith, dayFrom, endOfBlock, lengthOfBlock, ROUTINE_TEMPLATES, routinesFrom, scheduleOf, type TemplateLike } from '@devflow/core/routine/templates'
import { act, useRecords } from '@devflow/kit/data/hooks'
import { STATUS_COLORS } from '@devflow/kit/layout/status'
import { Button, Checkbox, EmptyState, Field, IconButton, Input, Menu, NumberField, Segmented, Select, WindowForm, windowKind } from '@devflow/ui'
import { RangeFields } from './ScheduleFields'
import { lengthText, MEASURES, PARTS, rangeText, todayOf, useRoutinePrefs } from './shared'

type Days = Template['days']
type Block = Template['block']
const DAYS: { value: Days; label: string }[] = [{ value: 'any', label: 'Every day' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'weekend', label: 'Weekend' }]
const BLOCKS: Record<Block, string> = { any: 'Any time', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', day: 'Full day' }

const listWindow = windowKind('routine-template', (days: Days | null) => ({ content: close => <Templates start={days} onClose={close} />, icon: <LayoutTemplate size={16} />, id: 'routine-template' }))
/** `days`: whose templates are shown first. */
export const openTemplates = (days: Days | null = null) => listWindow(days)
const editWindow = windowKind('routine-template-edit', (t: Partial<TemplateLike>) => ({ content: close => <TemplateEditor template={t} onClose={close} />, icon: <LayoutTemplate size={16} />, ...(t.id ? { id: `routine-template:${t.id}` } : {}) }))
/** With an id it is changed, without one it is new. */
export const openTemplate = (t: Partial<TemplateLike> = {}) => editWindow(t)

const list = new Intl.ListFormat(undefined, { type: 'conjunction' })
const timeOf = (b: TemplateBlock) => rangeText(b.time, endOfBlock(b)) || (b.part === 'any' ? '' : PARTS[b.part].label)
/** “7:00 – 7:43 AM”, or how many routines. */
const about = (t: TemplateLike) => (t.blocks.length > 1 ? `${t.blocks.length} routines` : timeOf(t.blocks[0]))

function Templates({ start, onClose }: { start: Days | null; onClose: () => void }) {
  const own = useRecords('template'), routines = useRecords('routine') ?? [], habits = useRecords('habit') ?? [], prefs = useRoutinePrefs(), today = todayOf(prefs)
  const [days, setDays] = useState<Days | 'all'>(start && start !== 'any' ? start : 'all'), [block, setBlock] = useState<Block | 'all'>('all')
  const [picked, setPicked] = useState<string | null>(null), [left, setLeft] = useState<ReadonlySet<string>>(new Set()), [as, setAs] = useState<Days | null>(null), [moved, setMoved] = useState<ReadonlySet<string>>(new Set()), [busy, setBusy] = useState(false)
  // One for every day fits both kinds of days.
  const fits = (t: TemplateLike) => (days === 'all' || t.days === days || t.days === 'any') && (block === 'all' || t.block === block)
  const mine = (own ?? []).filter(fits).sort((a, b) => a.title.localeCompare(b.title)), given = ROUTINE_TEMPLATES.filter(fits), all: TemplateLike[] = [...mine, ...given], t = all.find(x => x.id === picked) ?? all[0]
  const pick = (id: string) => { setPicked(id); setAs(null); setMoved(new Set()) }
  const flip = (set: ReadonlySet<string>, key: string, on: boolean) => { const n = new Set(set); if (on) n.add(key); else n.delete(key); return n }
  const key = (b: number, h?: number) => `${t?.id}:${b}${h === undefined ? '' : `:${h}`}`
  const kept = t ? t.blocks.flatMap((b, i) => { const list = b.habits.filter((_, n) => !left.has(key(i, n))); return left.has(key(i)) || (b.habits.length && !list.length) ? [] : [{ ...b, habits: list }] }) : []
  const on = as ?? t?.days ?? 'any', schedule = scheduleOf(on, prefs.weekend), clashes = t ? clashesWith(kept, schedule, routines, habits, prefs.weekend, today) : []
  const both = clashes.filter(c => !c.keep)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!t) return
    setBusy(true)
    const done = await act('routine.fromTemplate', { title: t.title, routines: routinesFrom(kept, schedule), keep: clashes.filter(c => c.keep && moved.has(c.routine.id)).map(c => ({ id: c.routine.id, schedule: c.keep })) })
    setBusy(false)
    if (done) onClose()
  }
  const isMine = !!t && mine.some(m => m.id === t.id)
  const copy = () => { const { id: _, title, icon, description, days, block, blocks } = t!; openTemplate({ title: `${title} copy`, icon, description, days, block, blocks }) }
  const create = (what: 'empty' | 'weekdays' | 'weekend') => {
    if (what === 'empty') return openTemplate({ days: days === 'all' ? 'any' : days, block: block === 'all' ? 'any' : block })
    openTemplate({ title: what === 'weekend' ? 'My weekend' : 'My weekdays', days: what, block: 'day', blocks: dayFrom(routines, habits, prefs.weekend, what === 'weekend', today) })
  }
  const has = (weekend: boolean) => dayFrom(routines, habits, prefs.weekend, weekend, today).length > 0
  const groups = [{ label: 'Yours', of: mine }, ...(['weekdays', 'weekend', 'any'] as const).map(d => ({ label: DAYS.find(x => x.value === d)!.label, of: given.filter(x => x.days === d) }))].filter(g => g.of.length)
  return (
    <WindowForm size="xl" title="Templates" onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!kept.length}>{!t ? 'Add' : kept.length > 1 ? `Add ${kept.length} routines` : `Add ${t.title}`}</Button></>}>
      <div className="tpl-bar">
        <Segmented size="s" label="Days" value={days} onChange={setDays} options={[{ value: 'all', label: 'All days' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'weekend', label: 'Weekend' }]} />
        <Select size="s" label="Part of the day" value={block} options={[{ value: 'all' as const, label: 'Any block' }, ...(['morning', 'afternoon', 'evening', 'day'] as const).map(value => ({ value, label: BLOCKS[value] }))]} onChange={b => b && setBlock(b)} />
        <span className="tpl-new"><Menu label="New template" placement="bottom-end" onPick={create}
          items={[{ value: 'empty' as const, label: 'Empty template', icon: <Plus size={14} /> }, { value: 'weekdays' as const, label: 'From my weekdays', icon: <Copy size={14} />, disabled: !has(false) }, { value: 'weekend' as const, label: 'From my weekend', icon: <Copy size={14} />, disabled: !has(true) }]}
          trigger={p => <Button small icon={<Plus size={14} />} {...p}>New template</Button>} /></span>
      </div>
      {!t ? <EmptyState compact art="search" title="No template for this" actions={<Button small onClick={() => create('empty')}>New template</Button>}>Try other days, or make your own.</EmptyState> : (
        <div className="tpl">
          <div className="tpl-list">{groups.map(g => <fieldset key={g.label}><legend>{g.label}</legend>{g.of.map(x => (
            <label key={x.id} className="tpl-item"><input type="radio" name="tpl" className="visually-hidden" autoFocus={x.id === t.id} checked={x.id === t.id} onChange={() => pick(x.id)} />
              <span aria-hidden="true">{x.icon || <Repeat size={15} />}</span><span>{x.title}</span><span>{about(x)}</span></label>))}</fieldset>)}</div>
          <section className="tpl-show" aria-label={t.title}>
            <header><h3>{t.title}</h3><Segmented size="s" label="Add it to" value={on} onChange={setAs} options={DAYS} />
              <Menu label={`Actions for ${t.title}`} placement="bottom-end" onPick={(v: 'edit' | 'copy' | 'trash') => (v === 'edit' ? openTemplate(t) : v === 'copy' ? copy() : void act('template.delete', { id: t.id }))}
                items={[...(isMine ? [{ value: 'edit' as const, label: 'Edit', icon: <Pencil size={14} /> }] : []), { value: 'copy' as const, label: isMine ? 'Duplicate' : 'Duplicate and edit', icon: <Copy size={14} /> }, ...(isMine ? ['divider' as const, { value: 'trash' as const, label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }] : [])]}
                trigger={p => <IconButton small label={`Actions for ${t.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} /></header>
            {clashes.length > 0 && <div className="tpl-clash"><TriangleAlert size={15} aria-hidden="true" /><div>
              {both.length > 0 && <p>You already have {list.format(both.map(c => c.routine.title))} at this time.</p>}
              {clashes.filter(c => c.keep).map(({ routine: r, keep }) => <Checkbox key={r.id} checked={moved.has(r.id)} onChange={yes => setMoved(m => flip(m, r.id, yes))} label={<>Keep my {r.title} only on: {scheduleText(keep!, prefs.weekStart, prefs.weekend).toLowerCase()}</>} />)}
            </div></div>}
            {t.blocks.map((b, i) => { const off = left.has(key(i)), n = lengthOfBlock(b); return (
              <div key={i} className="tpl-block" data-off={off || undefined}>
                {t.blocks.length > 1 ? <header><Checkbox checked={!off} label={<><b>{b.icon} {b.title}</b></>} onChange={yes => setLeft(l => flip(l, key(i), !yes))} /><span>{timeOf(b)}</span></header> : timeOf(b) && <p className="routine-meta">{timeOf(b)}{n > 0 && b.time && ` · ${lengthText(n)}`}</p>}
                {!off && b.habits.length > 0 && <div className="tpl-habits">{b.habits.map((h, n) => { const long = h.measure !== 'timer' && h.minutes ? lengthText(h.minutes) : '', says = [targetText(h), h.schedule && scheduleText(h.schedule, prefs.weekStart, prefs.weekend)].filter(Boolean).join(' · ') || long; return (
                  <div key={n}><Checkbox checked={!left.has(key(i, n))} onChange={yes => setLeft(l => flip(l, key(i, n), !yes))} label={<>{h.icon} {h.title}</>} /><span>{says}</span></div>) })}</div>}
              </div>) })}
          </section>
        </div>)}
    </WindowForm>
  )
}

/* ── Making one ── */

type HabitDraft = TemplateBlock['habits'][number]
const START: Record<DayPart, string> = { any: '09:00', morning: '07:00', afternoon: '13:00', evening: '20:00' }
const newHabit = (): HabitDraft => ({ title: '', icon: '', measure: 'check', target: null, unit: '', minutes: 5, time: null, schedule: null })
const newBlock = (part: DayPart, after?: TemplateBlock): TemplateBlock => ({ title: '', icon: '', color: STATUS_COLORS[0], part, time: (after && endOfBlock(after)) ?? (part === 'any' && !after ? null : START[part]), minutes: null, habits: [newHabit()] })
const TARGET: Record<Measure, number | null> = { check: null, amount: 1, timer: 15, avoid: 0, number: null }
const move = <T,>(list: T[], i: number, by: number) => { const n = [...list], [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n }
const swap = <T,>(list: T[], i: number, x: T) => list.map((y, n) => (n === i ? x : y))

function RowActions({ name, i, of, onMove, onRemove }: { name: string; i: number; of: number; onMove: (by: number) => void; onRemove?: () => void }) {
  return <Menu label={`Actions for ${name}`} placement="bottom-end" onPick={(v: 'up' | 'down' | 'remove') => (v === 'up' ? onMove(-1) : v === 'down' ? onMove(1) : onRemove?.())}
    items={[{ value: 'up', label: 'Move up', icon: <ArrowUp size={14} />, disabled: !i }, { value: 'down', label: 'Move down', icon: <ArrowDown size={14} />, disabled: i === of - 1 }, 'divider', { value: 'remove', label: 'Remove', icon: <Trash2 size={14} />, danger: true, disabled: !onRemove }]}
    trigger={p => <IconButton small label={`Actions for ${name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
}

function TemplateEditor({ template, onClose }: { template: Partial<TemplateLike>; onClose: () => void }) {
  const first = (b: Block): DayPart => (b === 'day' ? 'morning' : b)
  const [v, setV] = useState(() => ({ title: template.title ?? '', icon: template.icon ?? '', description: template.description ?? '', days: template.days ?? 'any' as Days, block: template.block ?? 'any' as Block, blocks: template.blocks?.length ? template.blocks : [newBlock(first(template.block ?? 'any'))] }))
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p })), many = v.blocks.length > 1
  const setBlock = (i: number, p: Partial<TemplateBlock>) => setV(x => ({ ...x, blocks: swap(x.blocks, i, { ...x.blocks[i], ...p }) }))
  const pick = (block: Block) => { const only = v.blocks[0], part = first(block), fresh = !template.id && !only.title && !many; set({ block, ...(fresh ? { blocks: [{ ...only, part, time: part === 'any' ? null : START[part] }] } : {}) }) }
  // A lone block needs no name: it has the template's.
  const blocks = v.blocks.map(b => ({ ...b, title: b.title.trim() || (many ? '' : v.title.trim()), icon: b.icon || (many ? '' : v.icon), habits: b.habits.filter(h => h.title.trim()) }))
  const missing = blocks.some(b => b.habits.some(h => (h.measure === 'amount' || h.measure === 'timer') && !(h.target! > 0)))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (await act(template.id ? 'template.update' : 'template.create', { ...(template.id ? { id: template.id } : {}), ...v, block: many ? 'day' : v.block, blocks }, { quiet: true })) onClose()
  }
  return (
    <WindowForm size="l" name={v.title} title={template.id ? 'Edit template' : 'New template'} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.title.trim() || missing || blocks.some(b => !b.title)}>{template.id ? 'Save' : 'Create template'}</Button></>}>
      <div className="routine-form">
        <div className="routine-name">
          <Field label="Name" required><Input autoFocus maxLength={120} placeholder="Gym morning" value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
          <Field label="Emoji" optional className="routine-emoji"><Input value={v.icon} maxLength={16} placeholder="🌱" onChange={e => set({ icon: e.target.value.trim() })} /></Field>
        </div>
        <Field label="Description" optional><Input maxLength={300} value={v.description} onChange={e => set({ description: e.target.value })} /></Field>
        <div><span className="field-label">For</span><Segmented label="For" value={v.days} onChange={days => set({ days })} options={DAYS} /></div>
        {!many && <div><span className="field-label">Part of the day</span><Segmented label="Part of the day" value={v.block} onChange={pick} options={(['any', 'morning', 'afternoon', 'evening', 'day'] as const).map(value => ({ value, label: BLOCKS[value] }))} /></div>}
        {v.blocks.map((b, i) => (
          <section key={i} className="tpl-edit" aria-label={b.title || `Block ${i + 1}`}>
            {(many || v.block === 'day') && <div className="tpl-line">
              <Input className="tpl-emoji" aria-label={`Emoji of block ${i + 1}`} maxLength={16} placeholder="🌱" value={b.icon} onChange={e => setBlock(i, { icon: e.target.value.trim() })} />
              <Input aria-label={`Name of block ${i + 1}`} maxLength={120} placeholder={`Block ${i + 1}, like Morning`} value={b.title} onChange={e => setBlock(i, { title: e.target.value })} />
              <RowActions name={b.title || `block ${i + 1}`} i={i} of={v.blocks.length} onMove={by => set({ blocks: move(v.blocks, i, by) })} onRemove={many ? () => set({ blocks: v.blocks.filter((_, n) => n !== i) }) : undefined} />
            </div>}
            {b.time ? <RangeFields value={{ time: b.time, minutes: b.minutes }} open={lengthOfBlock(b) ? lengthText(lengthOfBlock(b)) : undefined} onChange={r => setBlock(i, r)} />
              : <Button small variant="ghost" className="tpl-add" icon={<Plus size={14} />} onClick={() => setBlock(i, { time: START[b.part] })}>Set a time</Button>}
            <div className="tpl-rows">
              {b.habits.map((h, n) => { const put = (p: Partial<HabitDraft>) => setBlock(i, { habits: swap(b.habits, n, { ...h, ...p }) }), name = h.title || `habit ${n + 1}`, counts = h.measure === 'amount' || h.measure === 'avoid'; return (
                <div key={n} className="tpl-line tpl-habit">
                  <Input className="tpl-emoji" aria-label={`Emoji of ${name}`} maxLength={16} placeholder="🌱" value={h.icon} onChange={e => put({ icon: e.target.value.trim() })} />
                  <Input aria-label={`Habit ${n + 1}`} maxLength={120} placeholder="Habit" value={h.title} onChange={e => put({ title: e.target.value })} />
                  <Select label={`How ${name} is measured`} value={h.measure} options={(Object.keys(MEASURES) as Measure[]).map(value => { const { label, icon: Icon } = MEASURES[value]; return { value, label, icon: <Icon size={15} /> } })} onChange={m => m && put({ measure: m, target: TARGET[m], ...(m === 'timer' ? { minutes: null } : {}) })} />
                  {counts && <NumberField aria-label={`How much of ${name}`} min={0} max={1_000_000} value={h.target} onChange={target => put({ target })} />}
                  {(counts || h.measure === 'number') && <Input aria-label={`Unit of ${name}`} maxLength={24} placeholder="unit" value={h.unit} onChange={e => put({ unit: e.target.value })} />}
                  {(h.measure === 'timer' || h.measure === 'check') && <NumberField aria-label={`Minutes of ${name}`} min={1} max={1440} step={5} unit="min" value={h.measure === 'timer' ? h.target : h.minutes} onChange={x => put(h.measure === 'timer' ? { target: x } : { minutes: x })} />}
                  <RowActions name={name} i={n} of={b.habits.length} onMove={by => setBlock(i, { habits: move(b.habits, n, by) })} onRemove={() => setBlock(i, { habits: b.habits.filter((_, x) => x !== n) })} />
                </div>) })}
            </div>
            <Button small variant="ghost" className="tpl-add" icon={<Plus size={14} />} onClick={() => setBlock(i, { habits: [...b.habits, newHabit()] })}>Add habit</Button>
          </section>
        ))}
        {(many || v.block === 'day') && v.blocks.length < 20 && <Button className="tpl-add" icon={<Plus size={14} />} onClick={() => set({ blocks: [...v.blocks, newBlock('any', v.blocks.at(-1))] })}>Add block</Button>}
      </div>
    </WindowForm>
  )
}
