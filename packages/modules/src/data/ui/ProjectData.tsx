import React from 'react'
import { ChevronDown, ListChecks, Plus } from 'lucide-react'
import { ENGINES, isFound, unchosen, usedBy, type ServiceKind } from '@devflow/core/databases/client'
import type { ProjectDataProps } from '@devflow/kit/registry/parts'
import { isOn } from '@devflow/core/modules/flags'
import { Section } from '@devflow/kit/layout/Section'
import { Button, ButtonLink, EmptyState, Ghost, InRow, Menu } from '@devflow/ui'
import { CardGhosts, OpenServer, ServerCard } from './Databases'
import { NEW, openPickServers } from './links'
import { useScan, useScanning } from '@devflow/kit/computer/scan'
import { openServerForm } from './ServerForm'
import { Opening, useKnownServers } from '@devflow/kit/computer/shared'
import { InProject } from './Place'
import type { Project } from '@devflow/core/model/schemas'
import { projectHref } from '@devflow/kit/data/hooks'
import { href } from '@devflow/kit/routing/router'

const KINDS: { kind: ServiceKind; title: string }[] = [
  { kind: 'databases', title: 'Databases' },
  { kind: 'caches', title: 'Caches' },
  { kind: 'storage', title: 'Object storage' },
]

/** In a project's Data tab: the databases, caches and storage it uses, picked from what is connected or connected here. */
export function ProjectConnections({ project, ready: helper, row }: ProjectDataProps) {
  const { servers: ready, known } = useKnownServers(), scan = useScan()
  useScanning(helper)
  if (!known) return <Ghost><CardGhosts kind="databases" /></Ghost>
  const kinds = KINDS.filter(k => isOn(`data.${k.kind}`)), servers = known.filter(s => isOn(`data.${ENGINES[s.engine]?.kind}`)), mine = servers.flatMap(server => usedBy(server, project.id).map(database => ({ server, database })))
  const pick = <Button icon={<ListChecks size={14} />} variant={!mine.length && servers.length ? 'primary' : undefined} onClick={() => openPickServers(project)}>Pick from connected</Button>
  const connect = <Menu label="Connect new" placement="bottom-end" onPick={(kind: ServiceKind) => openServerForm({ kind, project: project.id })}
    items={NEW.filter(n => isOn(`data.${n.kind}`)).map(n => ({ value: n.kind, label: n.label, icon: n.icon }))}
    trigger={p => <Button variant={mine.length || !servers.length ? 'primary' : undefined} icon={<Plus size={14} />} iconRight={<ChevronDown size={14} />} {...p}>Connect new</Button>} />
  if (!mine.length) return <EmptyState art="link" title="No data in this project yet" actions={<>{servers.length > 0 && pick}{connect}</>}>
    Add what this project uses. Kept on this computer only.
  </EmptyState>
  return (
    <Opening.Provider value={!ready}>
      <div className="stack">
        <InRow row={row}>{pick}{connect}</InRow>
        {kinds.map(k => { const list = mine.filter(m => ENGINES[m.server.engine]?.kind === k.kind); return list.length > 0 && (
          <Section key={k.kind} title={k.title} count={list.length}><div className="db-grid">{list.map(({ server, database }) => <ServerCard key={`${server.id}:${database ?? ''}`} server={server} database={database} found={scan.found?.find(f => isFound(server, f))} project={project} />)}</div></Section>) })}
      </div>
    </Opening.Provider>
  )
}

/** One of them, open in the project: its tabs stay, and only what the project uses is there. */
export function ProjectServer({ project, id, ready: helper }: { project: Project; id: string; ready: boolean }) {
  const { servers: ready, known } = useKnownServers()
  useScanning(helper)
  if (!known) return <Ghost><CardGhosts kind="databases" /></Ghost>
  const server = known.find(s => s.id === id && usedBy(s, project.id).length > 0 && isOn(`data.${ENGINES[s.engine]?.kind}`))
  if (!server) return <EmptyState art="missing" title="This connection isn’t in this project" actions={<ButtonLink href={href(projectHref(project, 'data'))}>All connections</ButtonLink>}>It was taken out, or is on another computer.</EmptyState>
  if (unchosen(server, project.id)) return <EmptyState art="link" title="Which database does this project use?" actions={<>
    <Button variant="primary" icon={<ListChecks size={14} />} onClick={() => openPickServers(project, server.id)}>Choose a database</Button>
    <ButtonLink href={href(projectHref(project, 'data'))}>All connections</ButtonLink></>} />
  return <Opening.Provider value={!ready}><InProject.Provider value={project}><OpenServer key={server.id} server={server} /></InProject.Provider></Opening.Provider>
}
