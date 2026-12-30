import React, { forwardRef, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import type { Project } from '@devflow/core/model/schemas'
import { cx, useMergedRefs, useStableId } from '@devflow/ui/core'
import { hintsFor } from './quickAdd'

const NONE: Project[] = []
/**
 * The text field of an add-a-task line. While a word starts like something it understands (“!”, “~”, “#”, “@”, “due:”),
 * what it could become is listed under it: ↑ ↓ choose, Enter or Tab puts it in, Escape puts the list away.
 */
export const QuickInput = forwardRef<HTMLInputElement, { value: string; onChange: (v: string) => void; placeholder: string; label: string; autoFocus?: boolean; projects?: Project[] }>(
  function QuickInput({ value, onChange, placeholder, label, autoFocus, projects = NONE }, ref) {
    const inner = useRef<HTMLInputElement>(null), merged = useMergedRefs(ref, inner)
    const id = useStableId()
    const [caret, setCaret] = useState(0)
    const [focused, setFocused] = useState(false)
    const [at, setAt] = useState(0)
    const [away, setAway] = useState<string | null>(null)  // the word whose list was put away
    // The word the caret is at the end of.
    const word = /\S*$/.exec(value.slice(0, caret))![0]
    const ends = caret >= value.length || /\s/.test(value[caret])
    const wantsLabels = focused && word.startsWith('#')
    const labels = useLiveQuery(async () => (wantsLabels ? [...new Set((await db.tasks.toArray()).filter(t => !t.deletedAt).flatMap(t => t.labels))].sort() : []), [wantsLabels]) ?? []
    const hints = useMemo(() => (focused && ends && word && word !== away ? hintsFor(word, projects, labels) : []), [focused, ends, word, away, projects, labels])
    const open = hints.length > 0, index = Math.min(at, hints.length - 1)
    const put = (insert: string) => {
      const start = caret - word.length, after = value.slice(caret)
      const next = `${value.slice(0, start)}${insert}${after.startsWith(' ') ? '' : ' '}${after}`, to = start + insert.length + 1
      // Drawn at once: moved a frame later, the caret would jump back over what was typed meanwhile.
      flushSync(() => { onChange(next); setCaret(to); setAt(0) })
      inner.current?.focus(); inner.current?.setSelectionRange(to, to)
    }
    const sync = (e: React.SyntheticEvent<HTMLInputElement>) => setCaret(e.currentTarget.selectionStart ?? 0)
    return (
      <span className="quick-input">
        <input ref={merged} className="input bare" value={value} placeholder={placeholder} autoFocus={autoFocus} aria-label={label} autoComplete="off"
          aria-autocomplete="list" aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${index}` : undefined}
          onChange={e => { onChange(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setAt(0); setAway(null) }}
          onSelect={sync} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onKeyDown={e => {
            if (!open || e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((index + (e.key === 'ArrowDown' ? 1 : hints.length - 1)) % hints.length) }
            else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey || e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); put(hints[index].insert) }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAway(word) }
          }} />
        {open && (
          <ul className="quick-hints" id={id} role="listbox" aria-label="Suggestions">
            {hints.map((h, i) => (
              <li key={h.insert} id={`${id}-${i}`} role="option" aria-selected={i === index} className={cx(i === index && 'on')}
                onPointerMove={() => setAt(i)} onPointerDown={e => { e.preventDefault(); put(h.insert) }}><span>{h.label}</span><code>{h.insert}</code></li>
            ))}
          </ul>
        )}
      </span>
    )
  })
