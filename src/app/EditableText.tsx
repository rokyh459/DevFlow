import React, { useEffect, useRef, useState } from 'react'

/** Text that edits in place and saves on blur (or Enter for single-line). */
export function EditableText({ value, onSave, multiline, className, label, placeholder, fit }: {
  value: string; onSave: (v: string) => void; multiline?: boolean; className?: string; label: string; placeholder?: string
  /** As wide as its text (a title in a header line), instead of filling the row. */
  fit?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setDraft(value), [value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const size = () => {
      if (fit) { el.style.width = '0'; el.style.width = `${el.scrollWidth + 2}px` }
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight + 2}px`
    }
    size()
    // The web font can arrive after the first measure and is wider than the fallback.
    let live = true
    document.fonts?.ready.then(() => { if (live) size() })
    // A narrower window can need another line.
    window.addEventListener('resize', size)
    return () => { live = false; window.removeEventListener('resize', size) }
  }, [draft, fit])
  const commit = () => { if (draft.trim() !== value.trim()) onSave(multiline ? draft : draft.trim()) }
  return (
    <textarea ref={ref} className={`editable ${className ?? ''}`} aria-label={label} value={draft} placeholder={placeholder} rows={1}
      onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => {
        if (!multiline && e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() }
        if (e.key === 'Escape') { setDraft(value); e.stopPropagation(); (e.target as HTMLTextAreaElement).blur() }
      }} />
  )
}
