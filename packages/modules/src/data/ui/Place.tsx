import React, { createContext, useContext, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { ENGINES, usedBy, type DbServer } from '@devflow/core/databases/client'
import type { Project } from '@devflow/core/model/schemas'
import { serverPath } from '@devflow/kit/computer/shared'
import { projectHref } from '@devflow/kit/data/hooks'
import { Page } from '@devflow/kit/layout/Page'
import { href } from '@devflow/kit/routing/router'

/** The project a connection is opened in, or null on the pages of all databases, caches and storage. */
export const InProject = createContext<Project | null>(null)

/** Where a connection opened in a project is: inside its Data tab. */
export const projectServerPath = (project: Project, server: Pick<DbServer, 'id'>) => projectHref(project, `data/${server.id}`)

/** Where this connection is open, for every link in it, and what of it is seen there. */
export function usePlace(server: DbServer) {
  const project = useContext(InProject), used = project ? usedBy(server, project.id).filter(d => d !== null) : []
  return {
    path: project ? projectServerPath(project, server) : serverPath(server),
    /** The databases the project uses, when it isn't all of them. Nothing else of the server is shown then. */
    only: used.length ? used : null,
    /** Where to go when the open database is gone. */
    away: project && used.length ? projectHref(project, 'data') : project ? projectServerPath(project, server) : serverPath(server),
  }
}

const LISTS = { databases: 'Databases', caches: 'Caches', storage: 'Object storage' }

/** Around an open connection: a page of its own, or in a project one line under the project's tabs. */
export function ServerFrame({ server, meta, views, actions, children }: { server: DbServer; meta: ReactNode; views?: ReactNode; actions: ReactNode; children: ReactNode }) {
  const project = useContext(InProject), kind = ENGINES[server.engine].kind
  if (!project) return <Page title={server.name} crumbs={[{ label: LISTS[kind], href: href(kind) }]} meta={<span className="db-meta">{meta}</span>} views={views} actions={actions}>{children}</Page>
  return (
    <div className="stack">
      <header className="db-inside">
        <nav className="page-path" aria-label="Breadcrumbs"><a href={href(projectHref(project, 'data'))}>Connections</a><ChevronRight size={14} aria-hidden="true" /></nav>
        <h2>{server.name}</h2>
        <span className="db-meta">{meta}</span>
        <span className="page-spacer" />
        {views}
        <div className="db-inside-actions">{actions}</div>
      </header>
      {children}
    </div>
  )
}
