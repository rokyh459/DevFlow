import React, { useEffect, useState } from 'react'
import { Archive, Check, Database, FolderKanban, Plus, Zap } from 'lucide-react'
import { ENGINES, db, holdsDatabases, linkServers, peekServers, SERVERS_KEY, usedBy, type DbServer, type ServiceKind } from '../../core/databases/client'
import type { Project } from '../../core/model/schemas'
import { useProjects } from '../../app/hooks'
import { ProjectMark } from '../../app/Shell'
import { plural } from '../../app/format'
import { useUi } from '../../app/state'
import { openServerForm } from './ServerForm'
import { EngineMark, useKnownServers, useLoad, useServers } from './shared'
import { Button, Checkbox, Dropdown, EmptyState, Fold, SearchField, WindowForm, openWindow } from '../../ui'

/**
 * Which connections belong to which projects. Kept on the connection, so on this computer only, like the connection
 * itself: a project in the backup says nothing about them.
 */

/** How many databases, caches and storages a project has. Asks the helper for nothing: a project page is no reason to start it. */
export function useLinkedCount(projectId: string) {
  const [n, setN] = useState<number>()
  useEffect(() => {
    let here = true
    const read = () => void peekServers().then(list => { if (here) setN(list.flatMap(s => usedBy(s, projectId)).length) })
    read()
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => { here = false }
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && changes[SERVERS_KEY]) read() }
    chrome.storage.onChanged.addListener(listen)
    return () => { here = false; chrome.storage.onChanged.removeListener(listen) }
  }, [projectId])
  return n
}

export const serverAddress = (s: { host: string; port: number | null }) => `${/^(127\.0\.0\.1|::1)$/.test(s.host) ? 'localhost' : s.host}:${s.port ?? '—'}`
/** One that was never named is called “PostgreSQL on <a long address>”: the part of the address that tells it apart says more. */
const unnamed = (s: DbServer) => s.name === `${ENGINES[s.engine]?.label} on ${s.host}:${s.port}` && /^[^.:]+(\.[^.:]+){2,}$/.test(s.host) && !/^[\d.]+$/.test(s.host)
export const shownName = (s: DbServer) => (unnamed(s) ? s.host.split('.')[0] : s.name)
/** Where it is, without what `shownName` said already. */
export const shownPlace = (s: DbServer) => (s.engine === 'sqlite' ? s.host.split(/[\\/]/).pop()! : unnamed(s) ? s.host.split('.').slice(-2).join('.') : serverAddress(s))
const about = (s: DbServer) => `${ENGINES[s.engine].label} · ${shownPlace(s)}`

/** What can be connected new, in the words people know it by. */
export const NEW: { kind: ServiceKind; label: string; icon: React.ReactNode }[] = [
  { kind: 'databases', label: 'Database', icon: <Database size={14} /> },
  { kind: 'caches', label: 'Redis cache', icon: <Zap size={14} /> },
  { kind: 'storage', label: 'S3 storage', icon: <Archive size={14} /> },
]

async function change(link: Parameters<typeof linkServers>[0], unlink: Parameters<typeof linkServers>[0], text: string) {
  try { await linkServers(link, unlink); useUi.getState().toast({ text }); return true } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); return false }
}
/** The whole connection, or one `database` of those the project uses: with the last one the connection goes too. */
export const takeOut = (server: DbServer, project: Pick<Project, 'id' | 'name'>, database: string | null = null) => {
  const link = { server: server.id, project: project.id }, databases = database === null ? [] : usedBy(server, project.id).filter(d => d !== null && d !== database) as string[]
  return change(databases.length ? [{ ...link, databases }] : [], databases.length ? [] : [link], `Took “${database ?? server.name}” out of ${project.name}`)
}

interface Choice { id: string; name: string; /** The whole of it, for the tooltip. */ full?: string; about?: string; mark?: React.ReactNode; /** Shown under it while it is ticked. */ more?: React.ReactNode }
/** Tick what belongs; saved together. */
function Pick({ title, find, choices, start, changed = [], missing = [], save, none, foot, close }: { /** Under the list. */ foot?: React.ReactNode; /** Those whose `more` was changed. */ changed?: string[]; /** Those that can't be put in as they are: something has to be chosen first. */ missing?: string[]; title: string; find: string; choices: Choice[]; start: string[]; save: (added: string[], removed: string[]) => Promise<boolean>; none: React.ReactNode; close: () => void }) {
  // Only what was ticked or unticked here: `start` can grow meanwhile, when one is connected new.
  const [said, setSaid] = useState<Record<string, boolean>>({}), [text, setText] = useState(''), [busy, setBusy] = useState(false)
  const query = text.trim().toLowerCase(), list = choices.filter(c => `${c.name} ${c.full ?? ''} ${c.about ?? ''}`.toLowerCase().includes(query))
  const picked = new Set(choices.filter(c => said[c.id] ?? start.includes(c.id)).map(c => c.id))
  const added = choices.filter(c => picked.has(c.id) && !start.includes(c.id)).map(c => c.id), removed = choices.filter(c => !picked.has(c.id) && start.includes(c.id)).map(c => c.id)
  const toggle = (id: string, on: boolean) => setSaid(s => ({ ...s, [id]: on }))
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const done = await save(added, removed); setBusy(false); if (done) close() }
  return (
    <WindowForm title={title} onClose={close} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={(!added.length && !removed.length && !changed.some(id => picked.has(id))) || missing.some(id => picked.has(id) && (added.includes(id) || changed.includes(id)))}>Save</Button></>}>
      {!choices.length ? <>{none}{foot}</> : <div className="db-pick">
        {choices.length > 8 && <SearchField size="s" value={text} onChange={setText} placeholder={find} aria-label={find} />}
        {list.length ? <ul className="edge-y">{list.map(c => <li key={c.id} data-picked={(c.more && picked.has(c.id)) || undefined}>
          <div className="db-pick-row">{c.mark}<Checkbox label={<span title={c.full ?? c.name}>{c.name}</span>} description={c.about} checked={picked.has(c.id)} onChange={on => toggle(c.id, on)} /></div>
          {c.more && <Fold open={picked.has(c.id)}><div className="db-pick-more">{c.more}</div></Fold>}
        </li>)}</ul>
          : <EmptyState compact art="search" title={`Nothing matches “${text.trim()}”`} actions={<Button size="s" onClick={() => setText('')}>Clear the search</Button>} />}
        {foot}
      </div>}
    </WindowForm>
  )
}

/** Which databases of a server the project uses: only those are in it, never the whole server. The only one there is needs no choosing. */
function PickDatabases({ id, value, onChange }: { id: string; value: string[]; onChange: (databases: string[]) => void }) {
  const server = useServers()?.find(s => s.id === id)
  const { data, error } = useLoad(server ? `dbs:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}` : null, () => db.databases(server!))
  // One that was dropped stays in the list, so it can be unticked.
  const names = [...new Set([...(data ?? []).filter(d => !d.system).map(d => d.name), ...value])]
  const single = data && names.length === 1 && !value.length ? names[0] : null
  useEffect(() => { if (single) onChange([single]) }, [single])
  if (error && !names.length) return <p className="field-error" role="alert">Its databases can’t be read: {error.message}</p>
  if (!data && !names.length) return <p className="db-pick-wait" role="status">Reading its databases…</p>
  if (!names.length) return <p className="db-pick-wait">It has no databases yet.</p>
  // A few are all in view; many go in a list with a search.
  if (names.length > 8) return <Dropdown multiple size="s" label="Databases" value={value} onChange={onChange} placeholder="Choose a database" options={names.map(name => ({ value: name, label: name }))} />
  const chip = (label: string, on: boolean, press: () => void) => <button key={label} type="button" aria-pressed={on} title={label} onClick={press}>{on && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}<span>{label}</span></button>
  return (
    <>{!value.length && <p className="db-pick-wait">Choose the database this project uses</p>}
    <div className="db-chips" role="group" aria-label="Databases">
      {names.map(name => chip(name, value.includes(name), () => onChange(value.includes(name) ? value.filter(v => v !== name) : [...value, name])))}
    </div></>
  )
}

/** The saved connections, to put in a project or take out of it, and the way to connect another. `just`: one connection alone, to choose its databases. */
export const openPickServers = (project: Pick<Project, 'id' | 'name'>, just?: string) => openWindow(close => <PickServers project={project} just={just} close={close} />,
  { id: `db-pick:${project.id}${just ? `:${just}` : ''}`, icon: <FolderKanban size={16} /> })
function PickServers({ project, just, close }: { project: Pick<Project, 'id' | 'name'>; just?: string; close: () => void }) {
  const { known } = useKnownServers(), [said, setSaid] = useState<Record<string, string[]>>({})
  if (!known) return null
  const servers = known.filter(s => !just || s.id === just)
  const before = (s: DbServer) => s.only?.[project.id] ?? [], only = (s: DbServer) => said[s.id] ?? before(s)
  const changed = servers.filter(s => [...only(s)].sort().join('\n') !== [...before(s)].sort().join('\n')).map(s => s.id)
  const start = servers.filter(s => s.projects?.includes(project.id)).map(s => s.id)
  return <Pick title={`Data in ${project.name}`} find="Find a connection" close={close} start={start} changed={changed} missing={servers.filter(s => holdsDatabases(s.engine) && !only(s).length).map(s => s.id)}
    choices={[...servers].sort((a, b) => Object.keys(ENGINES).indexOf(a.engine) - Object.keys(ENGINES).indexOf(b.engine) || shownName(a).localeCompare(shownName(b))).map(s => ({
      id: s.id, name: shownName(s), full: s.name, about: about(s), mark: <EngineMark engine={s.engine} size="s" />,
      more: holdsDatabases(s.engine) && <PickDatabases id={s.id} value={only(s)} onChange={list => setSaid(o => ({ ...o, [s.id]: list }))} />,
    }))}
    none={<EmptyState compact art="link" title="Nothing is connected yet" />}
    foot={!just && <div className="db-pick-new" role="group" aria-label="Connect new">
      <span className="muted">Not here? Connect new</span>
      <div>{NEW.map(n => <Button key={n.kind} size="s" icon={<Plus size={13} />} onClick={() => openServerForm({ kind: n.kind, project: project.id })}>{n.label}</Button>)}</div>
    </div>}
    save={(added, removed) => change([...added, ...changed.filter(id => start.includes(id) && !removed.includes(id))].map(id => ({ server: id, project: project.id, databases: only(servers.find(s => s.id === id)!) })),
      removed.map(server => ({ server, project: project.id })), `Saved the data in ${project.name}`)} />
}

/** The projects a connection is in. */
export const openPickProjects = (server: DbServer) => openWindow(close => <PickProjects server={server} close={close} />, { id: `db-projects:${server.id}`, icon: <FolderKanban size={16} /> })
function PickProjects({ server, close }: { server: DbServer; close: () => void }) {
  const projects = useProjects()
  if (!projects) return null
  return <Pick title={`Projects with ${server.name}`} find="Find a project" close={close}
    choices={projects.map(p => ({ id: p.id, name: p.name, mark: <ProjectMark project={p} /> }))} start={server.projects ?? []} none={<EmptyState compact art="projects" title="No projects yet" />}
    save={(added, removed) => change(added.map(project => ({ server: server.id, project })), removed.map(project => ({ server: server.id, project })), `Saved the projects of “${server.name}”`)} />
}

/** On a card: the projects it is in. */
export function InProjects({ server }: { server: DbServer }) {
  const mine = useProjects()?.filter(p => server.projects?.includes(p.id))
  if (!mine?.length) return null
  return <span className="faint db-source" title={mine.map(p => [p.name, ...(server.only?.[p.id] ? [`(${server.only[p.id].join(', ')})`] : [])].join(' ')).join(', ')}><ProjectMark project={mine[0]} /><span>{mine.length > 1 ? plural(mine.length, 'project') : mine[0].name}</span></span>
}
