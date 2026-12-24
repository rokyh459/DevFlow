import React, { useState } from 'react'
import { Archive, ChevronDown, Database, ListChecks, Plus, Zap } from 'lucide-react'
import { ENGINES, isFound, type ServiceKind } from '../../core/databases/client'
import type { Project } from '../../core/model/schemas'
import { setParam, useRoute } from '../../app/router'
import { Section } from '../../app/Shell'
import { Button, EmptyState, Ghost, InRow, Menu, Segmented } from '../../ui'
import { ApiTools, ProjectApi } from '../api/ApiClient'
import { CardGhosts, HelperSetup, ServerCard } from './Databases'
import { openPickServers } from './links'
import { useScan, useScanning } from './scan'
import { openServerForm } from './ServerForm'
import { EngineMark, Opening, useHelper, useKnownServers } from './shared'

const KINDS: { kind: ServiceKind; title: string; add: string; icon: React.ReactNode }[] = [
  { kind: 'databases', title: 'Databases', add: 'Database', icon: <Database size={14} /> },
  { kind: 'caches', title: 'Caches', add: 'Cache', icon: <Zap size={14} /> },
  { kind: 'storage', title: 'Object storage', add: 'Object storage', icon: <Archive size={14} /> },
]

type View = 'connections' | 'api'
/** A project's Data tab: what it is connected to, and its API requests. */
export function ProjectData({ project }: { project: Project }) {
  const view: View = useRoute().params.get('view') === 'api' ? 'api' : 'connections', { helper, check } = useHelper(), [row, setRow] = useState<HTMLElement | null>(null)
  if (helper.state !== 'ready' && helper.state !== 'checking') return <HelperSetup helper={helper} check={check} />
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
  const mine = servers.filter(s => s.projects?.includes(project.id))
  const pick = <Button icon={<ListChecks size={14} />} variant={!mine.length && servers.length ? 'primary' : undefined} onClick={() => openPickServers(project, servers, s => <EngineMark engine={s.engine} size="s" />)}>Pick from connected</Button>
  const connect = <Menu label="Connect new" placement="bottom-end" onPick={(kind: ServiceKind) => openServerForm({ kind, project: project.id })}
    items={KINDS.map(k => ({ value: k.kind, label: k.add, icon: k.icon }))}
    trigger={p => <Button variant={mine.length || !servers.length ? 'primary' : undefined} icon={<Plus size={14} />} iconRight={<ChevronDown size={14} />} {...p}>Connect new</Button>} />
  if (!mine.length) return <EmptyState art="link" title="No data in this project yet" actions={<>{servers.length > 0 && pick}{connect}</>}>
    Put the databases, caches and object storage it uses here, to open them from the project. They stay on this computer and aren’t in your backup.
  </EmptyState>
  return (
    <Opening.Provider value={!ready}>
      <div className="stack">
        <InRow row={row}>{pick}{connect}</InRow>
        {KINDS.map(k => { const list = mine.filter(s => ENGINES[s.engine]?.kind === k.kind); return list.length > 0 && (
          <Section key={k.kind} title={k.title} count={list.length}><div className="db-grid">{list.map(s => <ServerCard key={s.id} server={s} found={scan.found?.find(f => isFound(s, f))} project={project} />)}</div></Section>) })}
      </div>
    </Opening.Provider>
  )
}
