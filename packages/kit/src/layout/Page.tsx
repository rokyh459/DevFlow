import React, { type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Menu as MenuIcon, type LucideIcon } from 'lucide-react'
import { IconButton } from '@devflow/ui'
import { useProjects } from '../data/hooks'
import { APPROVALS, NAV, navPath, SETTINGS } from '../routing/nav'
import { goBack, useBack } from '../routing/router'
import { useUi } from '../data/state'
import { onPhone } from '../routing/surface'
import { PhoneLead, PhoneSettings } from './PhoneHead'

/** Every page's header: one slim line with the icon (or a path), the title, its views and compact actions. */
export function Page({ title, icon: Icon, subtitle, crumbs, actions, views, count, meta, tabs, children, narrow, hero }: {
  title: ReactNode; icon?: LucideIcon; subtitle?: ReactNode; crumbs?: { label: string; href: string }[]; actions?: ReactNode
  /** The page's views (a small Segmented), at the right, before the actions. */
  views?: ReactNode
  count?: number
  /** Short inline facts after the title. */
  meta?: ReactNode
  /** A row of tabs under the header. */
  tabs?: ReactNode
  children: ReactNode
  /** Reading and forms: a readable column instead of the full width. */
  narrow?: boolean
  /** On the phone: what stands on the dark top, over the page's sheet. */
  hero?: ReactNode
}) {
  const setNav = useUi(s => s.setNav)
  return (
    <div className={`page ${narrow ? 'narrow' : ''}`}>
      <div className="page-top sticky-head">
        <header className="page-head" data-tabs={tabs ? true : undefined}>
          {onPhone() ? <PhoneLead /> : <IconButton small label="Open navigation" className="menu-toggle" onClick={() => setNav(true)}><MenuIcon size={16} /></IconButton>}
          {!onPhone() && <BackButton />}
          {crumbs && !onPhone() ? (
            <nav className="page-path" aria-label="Breadcrumbs">
              {crumbs.map(c => <React.Fragment key={c.href}><a href={c.href}>{c.label}</a><ChevronRight size={14} aria-hidden="true" /></React.Fragment>)}
            </nav>
          ) : Icon && <Icon size={17} strokeWidth={1.8} className="page-icon" aria-hidden="true" />}
          <h1>{title}</h1>
          {count !== undefined && <span className="page-count" aria-label={`${count} items`}>{count}</span>}
          {meta && <span className="page-meta">{meta}</span>}
          <span className="page-spacer" />
          {views && <div className="page-views">{views}</div>}
          {views && actions && <span className="page-sep" aria-hidden="true" />}
          {actions && <div className="page-actions">{actions}</div>}
          {onPhone() && <PhoneSettings />}
          {subtitle && <div className="page-sub">{subtitle}</div>}
        </header>
        {tabs}
      </div>
      {onPhone() ? <>{hero}<div className="phone-sheet">{children}</div></> : children}
    </div>
  )
}

/** Back to the page this tab was on before, named in its tooltip; not there when this tab started here. */
function BackButton() {
  const back = useBack()
  const projects = useProjects()
  if (!back) return null
  const [section, id] = back.path
  const name = section === 'projects' && id ? projects?.find(p => p.id === id)?.name
    : [...NAV, APPROVALS, SETTINGS].find(n => n.path === navPath(back.path))?.label
  return (
    <IconButton small label={name ? `Back to ${name}` : 'Back'} variant="secondary" className="page-back" tooltipSide="bottom" onClick={goBack}>
      <ChevronLeft size={17} strokeWidth={2.25} />
    </IconButton>
  )
}
