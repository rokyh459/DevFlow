import { lazy, Suspense } from 'react'

export interface NoteTextProps {
  /** Markdown. */
  value: string
  onChange: (markdown: string) => void
  placeholder?: string
  autoFocus?: boolean
  className?: string
}
const load = () => import('./NoteEditor')
const Editor = lazy(() => load().then(m => ({ default: m.NoteEditor })))
/** Fetches the editor ahead of a click. */
export const warmNoteText = () => void load()

/**
 * Where a note is written: headings, lists, checklists and the rest show as they will be, made by typing (“- ”, “1. ”,
 * “[] ”, “# ”) or from “/”. What comes out is Markdown. Until the editor is here a plain field takes its place.
 */
export function NoteText({ placeholder = 'Write, or type “/” for headings, lists and more', ...p }: NoteTextProps) {
  return (
    <Suspense fallback={<textarea className={`note-stand-in ${p.className ?? ''}`} autoFocus={p.autoFocus} data-autofocus={p.autoFocus || undefined} value={p.value} onChange={e => p.onChange(e.target.value)} placeholder={placeholder} aria-label="Note" />}>
      <Editor {...p} placeholder={placeholder} />
    </Suspense>
  )
}
