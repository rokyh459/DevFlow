import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ListPlus, ListTodo, Plus, RotateCcw, X } from 'lucide-react'
import { blockOf, nudge, place, tasksOf, type NoteTask } from '@devflow/core/notes/tasks'
import type { Note } from '@devflow/core/model/schemas'
import { act, useProjects, useRecord } from '../data/hooks'
import { projectOptions } from '../forms/options'
import { Button, Field, IconButton, Select, TaskCheck, WindowForm, windowKind } from '@devflow/ui'
import { edgeSpeed, GripDots, offsetIn, translateY } from '@devflow/ui/drag'
import { TaskOptions, type TaskFields } from '../tasks/TaskOptions'
import './note-tasks.css'

/** The tasks of a note, in a window, to put right before they are made: their names, order, dates, and what is under what. */
export const makeNoteTasks = windowKind('note-tasks', ({ id }: { id: string }) => ({ content: close => <FromNote id={id} onClose={close} />, id: `note-tasks:${id}`, icon: <ListTodo size={16} /> }))

interface Row extends Pick<TaskFields, 'priority' | 'size' | 'dueDate' | 'dueTime' | 'dueBlock'> { key: string; depth: number; title: string; description: string; done: boolean }
let made = 0
const row = (t: Partial<Row>): Row => ({ key: `r${++made}`, depth: 0, title: '', description: '', done: false, ...t })
const rowsOf = (tasks: NoteTask[], depth = 0): Row[] => tasks.flatMap(({ subtasks, ...t }) => [row({ ...t, depth }), ...rowsOf(subtasks, depth + 1)])
/** How far sideways a row is dragged to become a subtask, or a task again. */
const SIDE = 24

function FromNote({ id, onClose }: { id: string; onClose: () => void }) {
  const note = useRecord('note', id)
  if (note === undefined) return null
  if (!note || note.deletedAt) return <WindowForm title="Make tasks" footer={<Button onClick={onClose}>Close</Button>}><p className="muted">The note isn’t here any more.</p></WindowForm>
  return <Tasks note={note} onClose={onClose} />
}

function Tasks({ note, onClose }: { note: Note; onClose: () => void }) {
  const projects = useProjects()?.filter(p => p.status !== 'Done' || p.id === note.projectId)
  const [projectId, setProjectId] = useState(note.projectId)
  const [rows, setRows] = useState(() => rowsOf(tasksOf(note)))
  /** The list before something was taken out, to put it back. */
  const [before, setBefore] = useState<{ rows: Row[]; what: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // A change that isn't typing counts as one too: the window asks before it closes.
  const change = (next: Row[]) => { if (next === rows) return; setRows(next); setBefore(null); box.current?.dispatchEvent(new Event('input', { bubbles: true })) }
  const patch = (key: string, p: Partial<Row>) => change(rows.map(r => (r.key === key ? { ...r, ...p } : r)))
  const focus = (key: string, what = 'input') => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-row="${key}"] ${what}`)?.focus())
  const addAfter = (key?: string) => {
    const i = key ? rows.findIndex(r => r.key === key) : rows.length - 1
    // Under a task that has subtasks, the next line is its first subtask.
    const added = row({ depth: key ? Math.max(rows[i].depth, rows[i + 1]?.depth ?? 0) : 0 })
    change([...rows.slice(0, i + 1), added, ...rows.slice(i + 1)])
    focus(added.key)
  }
  /** A new subtask, last under its task. */
  const addSub = (key: string) => {
    const block = blockOf(rows, key), i = rows.indexOf(block[block.length - 1])
    const added = row({ depth: 1 })
    change([...rows.slice(0, i + 1), added, ...rows.slice(i + 1)])
    focus(added.key)
  }
  const remove = (key: string) => {
    const gone = blockOf(rows, key), i = rows.indexOf(gone[0]), kids = gone.length - 1
    change(rows.filter(r => !gone.includes(r)))
    if (gone[0].title.trim() || kids) setBefore({ rows, what: `“${gone[0].title.trim() || 'Untitled'}”${kids ? ` and its ${kids} subtask${kids === 1 ? '' : 's'}` : ''}` })
    const near = rows[i - 1] ?? rows[i + gone.length]
    if (near) focus(near.key)
  }

  const { held, shown, grab } = useRowDrag(box, rows, change)
  // A task without a name isn't made. One that has named subtasks needs one.
  const named = rows.filter(r => r.title.trim())
  const unnamed = new Set(rows.filter(r => !r.title.trim() && blockOf(rows, r.key).some(k => k.title.trim())).map(r => r.key))
  const [tried, setTried] = useState(false)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (!named.length || unnamed.size || busy) return
    const fields = (r: Row) => ({ title: r.title.trim(), description: r.description, done: r.done, size: r.size ?? null,
      dueDate: r.dueDate ?? null, dueTime: r.dueTime ?? null, ...(r.dueBlock ? { dueBlock: r.dueBlock } : {}), ...(r.priority ? { priority: r.priority } : {}) })
    type Made = ReturnType<typeof fields> & { subtasks: Made[] }
    const under = (r: Row): Made[] => blockOf(rows, r.key).filter(k => k.depth === r.depth + 1 && k.title.trim()).map(k => ({ ...fields(k), subtasks: under(k) }))
    const tasks = named.filter(r => !r.depth).map(r => ({ ...fields(r), subtasks: under(r) }))
    setBusy(true)
    const ok = await act('task.createMany', { projectId, tasks })
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <WindowForm size="xl" title="Make tasks" name={`Tasks: ${note.title || 'a note'}`} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!named.length}>{named.length ? `Make ${named.length} task${named.length === 1 ? '' : 's'}` : 'Make tasks'}</Button></>}>
      {!!projects?.length && <Field label="Project"><Select value={projectId} allowEmpty="Unsorted" placeholder="Unsorted" label="Project" options={projectOptions(projects)} onChange={setProjectId} /></Field>}
      <div>
        <div ref={box} className="nt-list" role="list" aria-label="Tasks to make" data-dragging={held ? '' : undefined}>
          {shown.map(r => {
            const kids = held === r.key ? blockOf(rows, r.key).length - 1 : 0
            const name = r.title.trim() || 'Untitled'
            const missing = tried && unnamed.has(r.key)
            return (
              <div key={r.key} role="listitem" className="nt-row" data-row={r.key} data-depth={r.depth} style={{ '--depth': r.depth } as React.CSSProperties} data-lifted={held === r.key || undefined}>
                <button type="button" className="nt-grip" aria-label={`Move “${name}”. Arrow keys: up, down, right for a subtask, left for a task`} title="Drag to move. Sideways makes it a subtask or a task."
                  onPointerDown={grab(r)}
                  onKeyDown={e => {
                    const to = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'in', ArrowLeft: 'out' } as const)[e.key as 'ArrowUp']
                    if (!to) return
                    e.preventDefault()
                    change(nudge(rows, r.key, to))
                    focus(r.key, '.nt-grip')
                  }}><GripDots /></button>
                <TaskCheck status={r.done ? 'Done' : 'Todo'} title={name} onToggle={() => patch(r.key, { done: !r.done })} />
                <input className="nt-title" value={r.title} placeholder={missing ? 'Name this task: it has subtasks' : r.depth ? 'Subtask' : 'Task'} aria-label={r.depth ? 'Subtask' : 'Task'} aria-invalid={missing || undefined} data-done={r.done || undefined}
                  onChange={e => patch(r.key, { title: e.target.value })}
                  onKeyDown={e => {
                    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey) return
                    if (e.key === 'Enter') { e.preventDefault(); addAfter(r.key) }
                    // Tab makes it a subtask of the task above, Shift+Tab a task again.
                    if (e.key === 'Tab' && !e.altKey) {
                      const next = nudge(rows, r.key, e.shiftKey ? 'out' : 'in')
                      if (next.find(x => x.key === r.key)?.depth !== r.depth) { e.preventDefault(); change(next); focus(r.key) }
                    }
                    if (e.key === 'Backspace' && !r.title && blockOf(rows, r.key).length === 1) { e.preventDefault(); remove(r.key) }
                  }} />
                {kids > 0 && <span className="nt-kids">{kids} subtask{kids === 1 ? '' : 's'}</span>}
                <TaskOptions variant="ghost" of={` of “${name}”`} value={r} onPick={({ projectId: _, ...p }) => patch(r.key, p)} />
                {!r.depth && <IconButton small className="nt-add-sub" label={`Add a subtask to “${name}”`} onClick={() => addSub(r.key)}><ListPlus size={14} /></IconButton>}
                {r.depth > 0 && <span className="nt-add-sub" aria-hidden="true" />}
                <IconButton small className="nt-remove" label={`Leave out “${name}”`} onClick={() => remove(r.key)}><X size={14} /></IconButton>
              </div>
            )
          })}
          {!rows.length && <p className="nt-empty">Nothing left to make.</p>}
        </div>
        <div className="nt-foot">
          <Button small variant="ghost" icon={<Plus size={14} />} onClick={() => addAfter()}>Add a task</Button>
          <span role="status">{before && <>Left out {before.what}. <button type="button" className="link-btn" onClick={() => { setRows(before.rows); setBefore(null) }}><RotateCcw size={12} />Put back</button></>}</span>
        </div>
      </div>
    </WindowForm>
  )
}

/**
 * Dragging a row by its handle, as in the sidebar: it follows the pointer, the others slide aside live, and letting go
 * keeps it (Escape doesn't). A task's subtasks fold into it on the way. Sideways makes it a subtask or a task.
 */
function useRowDrag(box: React.RefObject<HTMLDivElement | null>, rows: Row[], done: (rows: Row[]) => void) {
  const [to, setTo] = useState<{ key: string; index: number; depth: number } | null>(null)
  const drag = useRef<{ key: string; grab: number; y: number } | null>(null)
  const end = useRef<(keep: boolean) => void>(() => {})
  const last = useRef(new Map<string, number>())
  const moved = to ? place(rows, to.key, to.index, to.depth) : rows
  const inside = to ? new Set(blockOf(rows, to.key).slice(1).map(r => r.key)) : null
  const shown = inside ? moved.filter(r => !inside.has(r.key)) : rows
  const latest = useRef({ rows, done }); latest.current = { rows, done }
  const elOf = (key: string) => box.current?.querySelector<HTMLElement>(`[data-row="${key}"]`) ?? null

  const follow = () => {
    const d = drag.current, el = d && elOf(d.key)
    if (el && to) el.style.transform = `translateY(${d.y - d.grab - offsetIn(el, box.current!)}px)`
  }
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const next = new Map<string, number>()
    root.querySelectorAll<HTMLElement>('[data-row]').forEach(el => {
      const key = el.dataset.row!, top = offsetIn(el, root), was = last.current.get(key)
      next.set(key, top)
      if (key === drag.current?.key || was === undefined) return
      const from = was + translateY(el) - top
      if (Math.abs(from) < 0.5 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      el.getAnimations().forEach(a => a.cancel())
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }], { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
    })
    last.current = next
    follow()
  })
  useEffect(() => () => end.current(false), [])

  const grab = (r: Row) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const root = box.current
    if (e.button !== 0 || !root) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    const startX = e.clientX, startY = e.clientY, el = elOf(r.key)!, hold = startY - el.getBoundingClientRect().top
    const scroller = root.closest<HTMLElement>('.scroll-area-inner')
    let at = { x: startX, y: startY }, raf = 0, now: { key: string; index: number; depth: number } | null = null
    const aim = () => {
      const d = drag.current!
      d.y = at.y - root.getBoundingClientRect().top
      const { rows } = latest.current, block = new Set(blockOf(rows, r.key)), rest = rows.filter(x => !block.has(x))
      const i = rest.findIndex(x => { const o = elOf(x.key); return !!o && d.y < offsetIn(o, root) + o.offsetHeight / 2 })
      const side = at.x - startX, depth = Math.max(0, r.depth + Math.trunc(side / SIDE))
      const next = { key: r.key, index: i < 0 ? rest.length : i, depth }
      if (!now || now.index !== next.index || now.depth !== next.depth) setTo(now = next)
      else { const e = elOf(r.key); if (e) e.style.transform = `translateY(${d.y - d.grab - offsetIn(e, root)}px)` }
    }
    const scroll = () => {
      raf = requestAnimationFrame(scroll)
      const by = scroller ? edgeSpeed(scroller, at.y) : 0
      if (by) { scroller!.scrollBy({ top: by }); aim() }
    }
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      if (!drag.current) {
        if (Math.hypot(at.x - startX, at.y - startY) < 4) return
        drag.current = { key: r.key, grab: hold, y: 0 }
        document.documentElement.classList.add('nav-dragging')
        raf = requestAnimationFrame(scroll)
      }
      aim()
    }
    const stop = (keep: boolean) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', off); window.removeEventListener('keydown', key, true)
      cancelAnimationFrame(raf)
      end.current = () => {}
      if (!drag.current) return
      const el = elOf(r.key)
      // Where it is let go, so it glides from there into its place.
      if (el) { last.current.set(r.key, offsetIn(el, root) + translateY(el)); el.style.transform = '' }
      drag.current = null
      document.documentElement.classList.remove('nav-dragging')
      setTo(null)
      if (keep && now) { const { rows, done } = latest.current; const next = place(rows, now.key, now.index, now.depth); if (next.some((x, i) => x.key !== rows[i].key || x.depth !== rows[i].depth)) done(next) }
    }
    const up = () => stop(true), off = () => stop(false)
    // Before the window hears it: Escape gives up the drag, not the window.
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(false) } }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', off); window.addEventListener('keydown', key, true)
    end.current = stop
  }
  return { held: to?.key ?? null, shown, grab }
}
