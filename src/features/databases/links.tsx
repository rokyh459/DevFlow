import React, { useEffect, useState } from 'react'
import { FolderKanban } from 'lucide-react'
import { ENGINES, linkServers, peekServers, SERVERS_KEY, type DbServer } from '../../core/databases/client'
import type { Project } from '../../core/model/schemas'
import { useProjects } from '../../app/hooks'
import { ProjectMark } from '../../app/Shell'
import { plural } from '../../app/format'
import { useUi } from '../../app/state'
import { Button, Checkbox, EmptyState, SearchField, WindowForm, openWindow } from '../../ui'

/**
 * Which connections belong to which projects. Kept on the connection, so on this computer only, like the connection
 * itself: a project in the backup says nothing about them.
 */

/** How many connections a project has. Asks the helper for nothing: a project page is no reason to start it. */
export function useLinkedCount(projectId: string) {
  const [n, setN] = useState<number>()
  useEffect(() => {
    let here = true
    const read = () => void peekServers().then(list => { if (here) setN(list.filter(s => s.projects?.includes(projectId)).length) })
    read()
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => { here = false }
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && changes[SERVERS_KEY]) read() }
    chrome.storage.onChanged.addListener(listen)
    return () => { here = false; chrome.storage.onChanged.removeListener(listen) }
  }, [projectId])
  return n
}

export const serverAddress = (s: { host: string; port: number | null }) => `${/^(127\.0\.0\.1|::1)$/.test(s.host) ? 'localhost' : s.host}:${s.port ?? '—'}`
const about = (s: DbServer) => `${ENGINES[s.engine].label} · ${s.engine === 'sqlite' ? s.host.split(/[\\/]/).pop() : serverAddress(s)}`

async function change(link: Parameters<typeof linkServers>[0], unlink: Parameters<typeof linkServers>[0], text: string) {
  try { await linkServers(link, unlink); useUi.getState().toast({ text }); return true } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); return false }
}
export const takeOut = (server: DbServer, project: Pick<Project, 'id' | 'name'>) => change([], [{ server: server.id, project: project.id }], `Took “${server.name}” out of ${project.name}`)

interface Choice { id: string; name: string; about?: string; mark?: React.ReactNode }
/** Tick what belongs; saved together. */
function Pick({ title, description, find, choices, start, save, none, close }: { title: string; description: string; find: string; choices: Choice[]; start: string[]; save: (added: string[], removed: string[]) => Promise<boolean>; none: React.ReactNode; close: () => void }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(start)), [text, setText] = useState(''), [busy, setBusy] = useState(false)
  const query = text.trim().toLowerCase(), list = choices.filter(c => `${c.name} ${c.about ?? ''}`.toLowerCase().includes(query))
  const added = choices.filter(c => picked.has(c.id) && !start.includes(c.id)).map(c => c.id), removed = choices.filter(c => !picked.has(c.id) && start.includes(c.id)).map(c => c.id)
  const toggle = (id: string, on: boolean) => { const next = new Set(picked); if (on) next.add(id); else next.delete(id); setPicked(next) }
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const done = await save(added, removed); setBusy(false); if (done) close() }
  return (
    <WindowForm title={title} description={description} onClose={close} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={!added.length && !removed.length}>Save</Button></>}>
      {!choices.length ? none : <div className="db-pick">
        {choices.length > 8 && <SearchField size="s" value={text} onChange={setText} placeholder={find} aria-label={find} />}
        {list.length ? <ul className="edge-y">{list.map(c => <li key={c.id}>{c.mark}<Checkbox label={<span title={c.name}>{c.name}</span>} description={c.about} checked={picked.has(c.id)} onChange={on => toggle(c.id, on)} /></li>)}</ul>
          : <EmptyState compact art="search" title={`Nothing matches “${text.trim()}”`} actions={<Button size="s" onClick={() => setText('')}>Clear the search</Button>} />}
      </div>}
    </WindowForm>
  )
}

/** The saved connections, to put in a project or take out of it. */
export const openPickServers = (project: Pick<Project, 'id' | 'name'>, servers: DbServer[], mark: (s: DbServer) => React.ReactNode) => openWindow(close => (
  <Pick title={`Data in ${project.name}`} description="Tick what this project uses. A connection can be in several projects." find="Find a connection" close={close}
    choices={[...servers].sort((a, b) => Object.keys(ENGINES).indexOf(a.engine) - Object.keys(ENGINES).indexOf(b.engine) || a.name.localeCompare(b.name)).map(s => ({ id: s.id, name: s.name, about: about(s), mark: mark(s) }))}
    start={servers.filter(s => s.projects?.includes(project.id)).map(s => s.id)} none={<EmptyState compact art="link" title="Nothing is connected yet">Close this and choose Connect new.</EmptyState>}
    save={(added, removed) => change(added.map(server => ({ server, project: project.id })), removed.map(server => ({ server, project: project.id })), `Saved the data in ${project.name}`)} />
), { id: `db-pick:${project.id}`, icon: <FolderKanban size={16} /> })

/** The projects a connection is in. */
export const openPickProjects = (server: DbServer) => openWindow(close => <PickProjects server={server} close={close} />, { id: `db-projects:${server.id}`, icon: <FolderKanban size={16} /> })
function PickProjects({ server, close }: { server: DbServer; close: () => void }) {
  const projects = useProjects()
  if (!projects) return null
  return <Pick title={`Projects with ${server.name}`} description="It shows on the Data tab of each one you tick." find="Find a project" close={close}
    choices={projects.map(p => ({ id: p.id, name: p.name, mark: <ProjectMark project={p} /> }))} start={server.projects ?? []} none={<EmptyState compact art="projects" title="No projects yet" />}
    save={(added, removed) => change(added.map(project => ({ server: server.id, project })), removed.map(project => ({ server: server.id, project })), `Saved the projects of “${server.name}”`)} />
}

/** On a card: the projects it is in. */
export function InProjects({ server }: { server: DbServer }) {
  const mine = useProjects()?.filter(p => server.projects?.includes(p.id))
  if (!mine?.length) return null
  return <span className="faint db-source" title={mine.map(p => p.name).join(', ')}><ProjectMark project={mine[0]} /><span>{mine.length > 1 ? plural(mine.length, 'project') : mine[0].name}</span></span>
}
