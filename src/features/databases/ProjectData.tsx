import React, { useState } from 'react'
import { ChevronDown, ListChecks, Plus } from 'lucide-react'
import { ENGINES, isFound, unchosen, usedBy, type ServiceKind } from '../../core/databases/client'
import type { Project } from '../../core/model/schemas'
import { projectHref } from '../../app/hooks'
import { href, setParam, useRoute } from '../../app/router'
import { Section } from '../../app/Shell'
import { Button, ButtonLink, EmptyState, Ghost, InRow, Menu, Segmented } from '../../ui'
import { ApiTools, ProjectApi } from '../api/ApiClient'
import { CardGhosts, HelperSetup, OpenServer, ServerCard } from './Databases'
import { NEW, openPickServers } from './links'
import { useScan, useScanning } from './scan'
import { openServerForm } from './ServerForm'
import { Opening, useHelper, useKnownServers } from './shared'
import { InProject } from './Place'

const KINDS: { kind: ServiceKind; title: string }[] = [
  { kind: 'databases', title: 'Databases' },
  { kind: 'caches', title: 'Caches' },
  { kind: 'storage', title: 'Object storage' },
]

type View = 'connections' | 'api'
/** A project's Data tab: what it is connected to, and its API requests. */
export function ProjectData({ project }: { project: Project }) {
  const { path, params } = useRoute(), view: View = params.get('view') === 'api' ? 'api' : 'connections', { helper, check } = useHelper(), [row, setRow] = useState<HTMLElement | null>(null)
  if (helper.state !== 'ready' && helper.state !== 'checking') return <HelperSetup helper={helper} check={check} />
  if (path[3]) return <ProjectServer project={project} id={path[3]} ready={helper.state === 'ready'} />
  return (
    <div className="stack">
      <div className="api-tools"><Segmented<View> label="View" value={view} onChange={v => setParam('view', v === 'api' ? v : null)} options={[{ value: 'connections', label: 'Connections' }, { value: 'api', label: 'API' }]} />{view === 'api' && helper.state === 'ready' && <ApiTools projectId={project.id} />}{view === 'connections' && <div ref={setRow} className="db-project-bar" />}</div>
      {view === 'api' ? <ProjectApi projectId={project.id} ready={helper.state === 'ready'} /> : <Connections project={project} ready={helper.state === 'ready'} row={row} />}
    </div>
  )
}

/** The databases, caches and storage it uses, picked from what is connected or connected here. */
function Connections({ project, ready: helper, row }: { project: Project; ready: boolean; row: HTMLElement | null }) {
  const { servers: ready, known: servers } = useKnownServers(), scan = useScan()
  useScanning(helper)
  if (!servers) return <Ghost><CardGhosts kind="databases" /></Ghost>
  const mine = servers.flatMap(server => usedBy(server, project.id).map(database => ({ server, database })))
  const pick = <Button icon={<ListChecks size={14} />} variant={!mine.length && servers.length ? 'primary' : undefined} onClick={() => openPickServers(project)}>Pick from connected</Button>
  const connect = <Menu label="Connect new" placement="bottom-end" onPick={(kind: ServiceKind) => openServerForm({ kind, project: project.id })}
    items={NEW.map(n => ({ value: n.kind, label: n.label, icon: n.icon }))}
    trigger={p => <Button variant={mine.length || !servers.length ? 'primary' : undefined} icon={<Plus size={14} />} iconRight={<ChevronDown size={14} />} {...p}>Connect new</Button>} />
  if (!mine.length) return <EmptyState art="link" title="No data in this project yet" actions={<>{servers.length > 0 && pick}{connect}</>}>
    Add what this project uses. Kept on this computer only.
  </EmptyState>
  return (
    <Opening.Provider value={!ready}>
      <div className="stack">
        <InRow row={row}>{pick}{connect}</InRow>
        {KINDS.map(k => { const list = mine.filter(m => ENGINES[m.server.engine]?.kind === k.kind); return list.length > 0 && (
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
  const server = known.find(s => s.id === id && usedBy(s, project.id).length > 0)
  if (!server) return <EmptyState art="missing" title="This connection isn’t in this project" actions={<ButtonLink href={href(projectHref(project, 'data'))}>All connections</ButtonLink>}>It was taken out, or is on another computer.</EmptyState>
  if (unchosen(server, project.id)) return <EmptyState art="link" title="Which database does this project use?" actions={<><Button variant="primary" icon={<ListChecks size={14} />} onClick={() => openPickServers(project, server.id)}>Choose a database</Button><ButtonLink href={href(projectHref(project, 'data'))}>All connections</ButtonLink></>}>Only what you choose of “{server.name}” is shown here.</EmptyState>
  return <Opening.Provider value={!ready}><InProject.Provider value={project}><OpenServer key={server.id} server={server} /></InProject.Provider></Opening.Provider>
}
