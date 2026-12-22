import React from 'react'
import { ArrowRight, Check, GitBranch, TriangleAlert } from 'lucide-react'
import type { HandoffParts } from '../../core/model/handoff'
import { useUi } from '../../app/state'
import { Markdown } from '../../ui/Markdown'
import './handoffs.css'

export const copyText = (text: string, said: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: said }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))

/**
 * A handoff as a brief: its parts under each other, labels in one column and text in the other, every row in one style like
 * the details of a task; only the next step is a little heavier. In the order the reader
 * needs them: what to do, what can go wrong, then what is there already.
 * On a card in the list (handoffs.css) the labels go above and each part shows its first lines.
 */
export function HandoffBrief({ parts: { next, done, watchOut, branch } }: { parts: Partial<HandoffParts> }) {
  return (
    <dl className="handoff-brief">
      {next && <div className="handoff-next"><dt><ArrowRight size={14} aria-hidden="true" />Next</dt><dd><Markdown source={next} /></dd></div>}
      {watchOut && <div className="handoff-watch"><dt><TriangleAlert size={14} aria-hidden="true" />Watch out</dt><dd><Markdown source={watchOut} /></dd></div>}
      {done && <div><dt><Check size={14} aria-hidden="true" />Already done</dt><dd><Markdown source={done} /></dd></div>}
      {branch && <div><dt><GitBranch size={14} aria-hidden="true" />Branch</dt><dd><button type="button" className="handoff-branch" title="Copy branch name" onClick={() => copyText(branch, `Copied ${branch}`)}>{branch}</button></dd></div>}
    </dl>
  )
}
