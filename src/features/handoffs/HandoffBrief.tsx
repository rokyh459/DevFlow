import React, { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, GitBranch, TriangleAlert } from 'lucide-react'
import type { HandoffParts } from '../../core/model/handoff'
import { useUi } from '../../app/state'
import { Markdown } from '../../ui/Markdown'
import './handoffs.css'

export const copyText = (text: string, said: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: said }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))

/**
 * A handoff as a brief: its parts under each other, labels in one column and text in the other, every row in one style like
 * the details of a task; only the next step is a little heavier. In the order the reader
 * needs them: what to do, what can go wrong, then what is there already. `clamp`: long background folds (in a list).
 */
export function HandoffBrief({ parts: { next, done, watchOut, branch }, clamp = false }: { parts: Partial<HandoffParts>; clamp?: boolean }) {
  const text = (source: string) => (clamp ? <Folded><Markdown source={source} /></Folded> : <Markdown source={source} />)
  return (
    <dl className="handoff-brief">
      {next && <div className="handoff-next"><dt><ArrowRight size={14} aria-hidden="true" />Next</dt><dd><Markdown source={next} /></dd></div>}
      {watchOut && <div><dt><TriangleAlert size={14} aria-hidden="true" />Watch out</dt><dd>{text(watchOut)}</dd></div>}
      {done && <div><dt><Check size={14} aria-hidden="true" />Already done</dt><dd>{text(done)}</dd></div>}
      {branch && <div><dt><GitBranch size={14} aria-hidden="true" />Branch</dt><dd><button type="button" className="handoff-branch" title="Copy branch name" onClick={() => copyText(branch, `Copied ${branch}`)}>{branch}</button></dd></div>}
    </dl>
  )
}

/** The first lines of a long text, and a button for the rest. Short text is left alone. */
function Folded({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || open) return
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 2)
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    if (el.firstElementChild) seen.observe(el.firstElementChild)
    return () => seen.disconnect()
  }, [open])
  return <>
    <div ref={box} className="handoff-fold" data-open={open || undefined} data-long={long || undefined}>{children}</div>
    {long && <button type="button" className="handoff-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Show all'}</button>}
  </>
}
