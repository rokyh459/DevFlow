import React, { type ReactNode } from 'react'
import { ChevronRight, Copy } from 'lucide-react'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { Button, Checkbox, Fold, IconButton } from '@devflow/ui'
import { kindsNow, type Kind } from './keep'

/* What every tab of Inspect is made of: a head, then one line of filters, then rows. */

/** What there is, and on the right what to do next. `live`: it is said as it changes. */
export function Head({ title, note, live, recording, children }: { title: ReactNode; note?: ReactNode; live?: boolean; recording?: boolean; children?: ReactNode }) {
  return (
    <div className="ins-head">
      <div role={live ? 'status' : undefined}><h2>{title}</h2>{note && <span data-recording={recording || undefined}>{note}</span>}</div>
      {children && <div className="ins-do">{children}</div>}
    </div>
  )
}

/** The part of a row that opens: a group into what is in it, one request into its window. All of the row can be clicked. */
export function Line({ open, onOpen, title, note }: { open?: boolean; onOpen: () => void; title: ReactNode; note?: ReactNode }) {
  return (
    <button type="button" className="ins-open" aria-expanded={open} onClick={onOpen}>
      {open !== undefined && <ChevronRight size={14} className="ins-turn" aria-hidden="true" />}
      <span className="ins-what"><span className="ins-name">{title}</span>{note && <span className="ins-note">{note}</span>}</span>
    </button>
  )
}

/** One of a list: its name with the facts under it, and what stands out at the right. */
export function Row({ id, name, note, side, ticked, onTick, open, onOpen, children }: {
  id: string; name: string; note?: ReactNode; side?: ReactNode; ticked: boolean; onTick?: (id: string, on: boolean) => void
  open?: boolean; onOpen: () => void; children?: ReactNode
}) {
  return (
    <li className="ins-row" data-ticked={ticked || undefined}>
      <div className="ins-line">
        {onTick && <Checkbox checked={ticked} aria-label={`Select ${name}`} onChange={on => onTick(id, on)} />}
        <Line open={open} onOpen={onOpen} title={name} note={note} />
        {side && <span className="ins-side">{side}</span>}
      </div>
      {open !== undefined && <Fold open={open}>{children}</Fold>}
    </li>
  )
}

/** Makes something of one thing, where it is shown, or copies it. */
export function Make({ kinds = ['task', 'note'], run, copy }: { kinds?: readonly Kind[]; run: (kind: Kind) => void; copy: () => void }) {
  const on = kindsNow(kinds)
  return (
    <div className="ins-do">
      {on.map(k => <Button key={k.id} size="s" icon={k.icon} onClick={() => run(k.id)}>{k.label}</Button>)}
      <Button size="s" icon={<Copy size={14} />} onClick={copy}>Copy</Button>
    </div>
  )
}

/** Text as it is, to read and to copy. */
export function Code({ text, what }: { text: string; /** “the address” */ what: string }) {
  return (
    <div className="ins-code">
      <pre className="ins-body" tabIndex={0}>{text}</pre>
      <IconButton small label={`Copy ${what}`} onClick={() => void copyText(text, 'Copied')}><Copy size={14} /></IconButton>
    </div>
  )
}
