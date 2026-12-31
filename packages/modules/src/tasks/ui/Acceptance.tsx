import React, { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Task } from '@devflow/core/model/schemas'
import { Checkbox, IconButton } from '@devflow/ui'

type Check = { key: number; text: string; done: boolean }
let checkKey = 0

/**
 * What must be true for the task to be done: a checklist. Each line is written in place; Enter starts the next one,
 * Backspace on an empty one takes it away, the arrows go up and down, and lines pasted at once become one each. A tick
 * saves at once, text a moment after typing stops.
 */
export function Acceptance({ task, update }: { task: Task; update: (p: Partial<Task>) => void }) {
  const list = task.acceptance
  const toRows = (l: Task['acceptance']): Check[] => l.map(a => ({ key: ++checkKey, ...a }))
  const [rows, setRows] = useState(() => toRows(list))
  const box = useRef<HTMLUListElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(rows); latest.current = rows
  const mine = useRef(JSON.stringify(list))
  // Changed somewhere else (an agent, another window): shown, unless a line is being written here.
  useEffect(() => {
    const now = JSON.stringify(list)
    if (now === mine.current) return
    mine.current = now
    if (!box.current?.contains(document.activeElement)) setRows(toRows(list))
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = (next: Check[] = latest.current) => {
    clearTimeout(timer.current)
    const out = next.map(r => ({ text: r.text.trim(), done: r.done })).filter(r => r.text)
    const json = JSON.stringify(out)
    if (json !== mine.current) { mine.current = json; update({ acceptance: out }) }
  }
  useEffect(() => () => save(), []) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (next: Check[], now = true) => {
    setRows(next); latest.current = next
    if (now) save(next); else { clearTimeout(timer.current); timer.current = setTimeout(save, 500) }
  }
  const focus = (i: number, at: 'start' | 'end' = 'end') => requestAnimationFrame(() => {
    const el = box.current?.querySelectorAll<HTMLTextAreaElement>('textarea')[i]
    if (!el) return
    el.focus(); const n = at === 'end' ? el.value.length : 0; el.setSelectionRange(n, n)
  })
  const insert = (i: number, texts: string[]) => {
    set([...rows.slice(0, i), ...texts.map(text => ({ key: ++checkKey, text, done: false })), ...rows.slice(i)], texts.some(t => t.trim()) )
    focus(i + texts.length - 1)
  }
  const onKey = (i: number) => (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget, r = rows[i]
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (i === rows.length) { if (el.value.trim()) { insert(rows.length, [el.value.trim()]); el.value = ''; focus(rows.length + 1) } return }
      // The rest of the line after the caret goes on the new one.
      const head = r.text.slice(0, el.selectionStart), tail = r.text.slice(el.selectionEnd)
      const next = [...rows]; next[i] = { ...r, text: head }
      next.splice(i + 1, 0, { key: ++checkKey, text: tail, done: false })
      set(next, !!tail.trim()); focus(i + 1, 'start')
    } else if (e.key === 'Backspace' && atStart && i < rows.length && i > 0) {
      e.preventDefault()
      const prev = rows[i - 1], next = rows.filter((_, n) => n !== i)
      next[i - 1] = { ...prev, text: prev.text + r.text }
      set(next)
      requestAnimationFrame(() => { const t = box.current?.querySelectorAll<HTMLTextAreaElement>('textarea')[i - 1]; if (t) { t.focus(); t.setSelectionRange(prev.text.length, prev.text.length) } })
    } else if (e.key === 'Backspace' && atStart && i === 0 && i < rows.length && !r.text) {
      e.preventDefault(); set(rows.slice(1)); focus(0, 'start')
    } else if ((e.key === 'ArrowUp' && atStart) || (e.key === 'ArrowDown' && el.selectionStart === el.value.length)) {
      const to = i + (e.key === 'ArrowUp' ? -1 : 1)
      if (to >= 0 && to <= rows.length) { e.preventDefault(); focus(to, e.key === 'ArrowUp' ? 'end' : 'start') }
    }
  }
  // Several lines pasted: one thing each, without the list marks they were copied with.
  const onPaste = (i: number) => (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const lines = e.clipboardData.getData('text/plain').split(/\r?\n/).map(l => l.replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/, '').trim()).filter(Boolean)
    if (lines.length < 2) return
    e.preventDefault()
    if (i === rows.length) insert(rows.length, lines)
    else { const next = [...rows]; next[i] = { ...rows[i], text: rows[i].text + lines[0] }; set([...next.slice(0, i + 1), ...lines.slice(1).map(text => ({ key: ++checkKey, text, done: false })), ...next.slice(i + 1)]); focus(i + lines.length - 1) }
  }
  const done = list.filter(a => a.done).length
  return (
    <section className="section">
      <div className="section-head"><h2>Done when {list.length > 0 && <span className="count">{done}/{list.length}</span>}</h2></div>
      <ul ref={box} className="checklist" aria-label="Done when" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { const kept = latest.current.filter(r => r.text.trim()); if (kept.length !== latest.current.length) setRows(kept); save(kept) } }}>
        {rows.map((r, i) => (
          <li key={r.key} className="checklist-row" data-done={r.done || undefined}>
            <Checkbox checked={r.done} aria-label={r.text || 'Empty line'} onChange={d => set(rows.map(x => (x.key === r.key ? { ...x, done: d } : x)))} />
            <textarea rows={1} className="checklist-text" value={r.text} aria-label="Something that must be true" placeholder="Something that must be true"
              onChange={e => set(rows.map(x => (x.key === r.key ? { ...x, text: e.target.value.replace(/\n/g, ' ') } : x)), false)} onKeyDown={onKey(i)} onPaste={onPaste(i)} />
            <IconButton small className="checklist-x" label={`Remove “${r.text}”`} onClick={() => { set(rows.filter(x => x.key !== r.key)); focus(Math.max(0, i - 1)) }}><X size={13} /></IconButton>
          </li>
        ))}
        <li className="checklist-row checklist-add">
          <span className="checklist-plus" aria-hidden><Plus size={14} /></span>
          <textarea rows={1} className="checklist-text" aria-label="Add something that must be true" placeholder={rows.length ? 'Add another' : 'Add a criterion'}
            onKeyDown={onKey(rows.length)} onPaste={onPaste(rows.length)}
            onBlur={e => { const t = e.currentTarget.value.trim(); if (t) { e.currentTarget.value = ''; set([...latest.current, { key: ++checkKey, text: t, done: false }]) } }} />
        </li>
      </ul>
    </section>
  )
}
