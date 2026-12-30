import React from 'react'

/*
 * The one shape every part of Settings has: a section (title, one line about it), then cards of rows. A row is
 * an icon, a name with one muted line under it, and its controls on the right; what belongs to the row but
 * needs more room (a choice for agents, the steps to set something up) goes under it, in the text's column.
 */

export function SetSection({ id, title, description, children }: { id: string; title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="set-section" id={`settings-${id}`} aria-labelledby={`settings-${id}-title`}>
      <header className="set-head"><h2 id={`settings-${id}-title`}>{title}</h2>{description && <p>{description}</p>}</header>
      <div className="set-body">{children}</div>
    </section>
  )
}

/** A card of rows. A title above it names a second card in the same section ("Options", "Tasks"). */
export function SetGroup({ title, actions, children, label }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; label?: string }) {
  return (
    <div className="set-group-wrap">
      {(title || actions) && <div className="set-group-head">{title && <h3>{title}</h3>}{actions}</div>}
      <div className="set-group" role={label ? 'group' : undefined} aria-label={label}>{children}</div>
    </div>
  )
}

export function SetRow({ icon, title, hint, children, below, on, className }: {
  icon?: React.ReactNode; title: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode
  /** More of the row, under its text: a choice, a list of steps. */
  below?: React.ReactNode
  /** Something turned on (a connected service): while it is off its icon lies flat. */
  on?: boolean
  className?: string
}) {
  return (
    <div className={`set-row ${className ?? ''}`} data-on={on || undefined} data-icon={icon ? true : undefined}>
      {icon && <span className="key-icon set-icon" data-off={on === false || undefined} aria-hidden="true">{icon}</span>}
      <div className="set-text"><div className="set-title">{title}</div>{hint && <p className="set-hint">{hint}</p>}</div>
      {children && <div className="set-control">{children}</div>}
      {below && <div className="set-below">{below}</div>}
    </div>
  )
}

/** A quiet line under a section's cards: a caveat, a way out. */
export const SetNote = ({ children }: { children: React.ReactNode }) => <p className="set-note">{children}</p>
