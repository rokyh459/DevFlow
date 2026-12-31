import React, { useEffect, useRef, useState } from 'react'
import { NoteText } from '@devflow/kit/notes/NoteText'

/**
 * Written in place, as a note is: headings, lists, checklists, tables, links. Saved a moment after typing stops and on
 * leaving. What it was given is shown again only when it changes somewhere else.
 */
export function RichField({ value, onSave, label, placeholder, count, place, id }: { value: string; onSave: (v: string) => void; label: string; placeholder: string; count?: React.ReactNode
  /** Where files put in it are attached, and what it belongs to. */ place?: { projectId: string | null; folderId: string | null }; id?: string }) {
  const [draft, setDraft] = useState(value)
  const ours = useRef(value)
  useEffect(() => { if (value !== ours.current) { ours.current = value; setDraft(value) } }, [value])
  const pending = useRef<string | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const save = useRef(onSave); save.current = onSave
  const flush = () => { clearTimeout(timer.current); if (pending.current !== null) { const v = pending.current; pending.current = null; save.current(v) } }
  useEffect(() => flush, [])
  const change = (v: string) => {
    setDraft(v); ours.current = v; pending.current = v
    clearTimeout(timer.current); timer.current = setTimeout(flush, 600)
  }
  return (
    <section className="section">
      <div className="section-head"><h2>{label}{count}</h2></div>
      <div className="rich-field" onBlur={flush}><NoteText label={label} value={draft} onChange={change} placeholder={placeholder} place={place} noteId={id} /></div>
    </section>
  )
}
