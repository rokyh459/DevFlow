import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { IconButton } from './Button'
import { Fold } from './Fold'

/*
 * The one shape every part of Settings has: a section (title, one line about it), then cards of rows. A row is
 * an icon, a name with one muted line under it, and its controls on the right; what belongs to the row but
 * needs more room (a choice for agents, the steps to set something up) goes under it, in the text's column.
 */

/** The setting that was looked for: it comes into view and is marked. `n` is another each time, `more` that it is folded away. */
export const SetJump = createContext<{ id: string; more?: boolean; n: number } | null>(null)

/** For what can be looked for but isn't one of the shapes below. */
export function useSetting<T extends HTMLElement = HTMLDivElement>(id?: string) {
  const jump = useContext(SetJump), ref = useRef<T>(null), [found, setFound] = useState(false)
  const n = id && jump?.id === id ? jump.n : null
  useEffect(() => {
    if (n === null) return
    setFound(true)
    // Once what it is folded in has opened.
    const show = setTimeout(() => ref.current?.scrollIntoView({ block: 'center' }), jump?.more ? 280 : 0), done = setTimeout(() => setFound(false), 2600)
    return () => { clearTimeout(show); clearTimeout(done) }
  }, [n]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, 'data-setting': id, 'data-found': found || undefined }
}

/** The icon the list has for the section being shown: its header has the same one. */
export const SetIcon = createContext<React.ReactNode>(null)

export function SetSection({ id, title, description, views, children }: {
  id: string; title: string; description?: React.ReactNode; children: React.ReactNode
  /** The section's parts (a small Segmented), across from its title. */
  views?: React.ReactNode
}) {
  const icon = useContext(SetIcon)
  return (
    <section className="set-section" id={`settings-${id}`} aria-labelledby={`settings-${id}-title`}>
      <header className="set-head">
        {icon && <span className="key-icon set-head-icon" aria-hidden="true">{icon}</span>}
        <div><h2 id={`settings-${id}-title`}>{title}</h2>{description && <p>{description}</p>}</div>
        {views && <div className="set-head-views">{views}</div>}
      </header>
      <div className="set-body">{children}</div>
    </section>
  )
}

/** A card of rows. A title above it names a second card in the same section ("Options", "Tasks"). */
export function SetGroup({ id, title, actions, children, label }: { /** To jump to. */ id?: string; title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; label?: string }) {
  return (
    <div className="set-group-wrap" {...useSetting(id)}>
      {(title || actions) && <div className="set-group-head">{title && <h3>{title}</h3>}{actions}</div>}
      <div className="set-group" role={label ? 'group' : undefined} aria-label={label}>{children}</div>
    </div>
  )
}

export function SetRow({ id, icon, title, hint, children, below, on, onReset, className }: {
  /** To jump to, from the search. */
  id?: string
  icon?: React.ReactNode; title: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode
  /** More of the row, under its text: a choice, a list of steps. */
  below?: React.ReactNode
  /** Something turned on (a connected service): while it is off its icon lies flat. */
  on?: boolean
  /** Puts it back to how it came. Only given while it is something else. */
  onReset?: () => unknown
  className?: string
}) {
  return (
    <div className={`set-row ${className ?? ''}`} data-on={on || undefined} data-icon={icon ? true : undefined} {...useSetting(id)}>
      {icon && <span className="key-icon set-icon" data-off={on === false || undefined} aria-hidden="true">{icon}</span>}
      <div className="set-text"><div className="set-title">{title}</div>{hint && <p className="set-hint">{hint}</p>}</div>
      {(children || onReset) && <div className="set-control">
        {onReset && <IconButton small className="set-reset" label={typeof title === 'string' ? `Reset ${title}` : 'Reset'} onClick={() => void onReset()}><RotateCcw size={13} /></IconButton>}
        {children}
      </div>}
      {below && <div className="set-below">{below}</div>}
    </div>
  )
}

/** The settings few people change, folded away under the others. */
export function SetMore({ count, children }: { count?: number; children: React.ReactNode }) {
  const jump = useContext(SetJump), [open, setOpen] = useState(!!jump?.more), id = React.useId()
  useEffect(() => { if (jump?.more) setOpen(true) }, [jump])
  return (
    <div className="set-rest">
      <button type="button" className="set-rest-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className="fold-chevron" aria-hidden="true" />More{!!count && <span>{count}</span>}
      </button>
      <Fold open={open} id={id}><div className="set-body">{children}</div></Fold>
    </div>
  )
}

/** A quiet line under a section's cards: a caveat, a way out. */
export const SetNote = ({ children }: { children: React.ReactNode }) => <p className="set-note">{children}</p>
