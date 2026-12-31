import React from 'react'

export function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="ds-section" aria-labelledby={id}>
      <header className="ds-head">
        <h2 id={id}>{title}</h2>
        <p className="muted">{description}</p>
      </header>
      {children}
    </section>
  )
}

export const PROJECTS = ['DevFlow v2', 'Billing service', 'Personal site', 'Mobile app', 'Docs site', 'Design system', 'Data pipeline', 'Marketing site', 'Internal tools', 'Analytics']
