import type { ReactNode } from 'react'

/** A titled part of a page. */
export function Section({ title, count, actions, children, hint }: { title: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode; hint?: ReactNode }) {
  const heading = <h2>{title}{count !== undefined && <span className="count">{count}</span>}</h2>
  return (
    <section className="section">
      <div className="section-head">{hint ? <div className="section-title">{heading}<p className="section-hint">{hint}</p></div> : heading}{actions && <div className="section-actions">{actions}</div>}</div>
      {children}
    </section>
  )
}
