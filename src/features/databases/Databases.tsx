import { MongoPage } from './Mongo'
import React, { useState } from 'react'
import { Container, Copy, Database, MoreHorizontal, Pencil, Play, Plus, RefreshCw, Square, Trash2, TriangleAlert, Unplug } from 'lucide-react'
import { ENGINES, db, removeServer, sameServer, type DbEngine, type DbServer, type FoundServer } from '../../core/databases/client'
import { confirmAction } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { plural } from '../../app/format'
import { Button, ButtonLink, EmptyState, IconButton, Menu, Pill } from '../../ui'
import { openServerForm, saveFound } from './ServerForm'
import { ServerPage } from './Server'
import { EngineMark, change, refreshDb, useHelper, useLoad, useServers, type HelperState } from './shared'
import './databases.css'

/**
 * #/databases: the database servers on this computer, SQL databases and MongoDB, wherever they run (WampServer,
 * Docker, a service), and #/databases/<server> to work in one. The helper does the connecting (core/databases/client.ts).
 */
export function Databases() {
  const route = useRoute()
  const { helper, check } = useHelper()
  const servers = useServers()
  const id = route.path[1]
  const engine = Object.hasOwn(ENGINES, id) ? id as DbEngine : undefined
  const title = engine ? ENGINES[engine].label : 'Databases'
  if (helper.state !== 'ready') return <Page title={title} icon={Database}><HelperSetup helper={helper} check={check} /></Page>
  if (id && !engine) {
    const server = servers?.find(s => s.id === id)
    if (!servers) return null
    if (!server) return <Page title="Databases" icon={Database}><EmptyState art="missing" title="This server isn’t here" actions={<ButtonLink href={href('databases')}>All servers</ButtonLink>}>It was removed, or saved on another computer: servers stay on the computer they were added on.</EmptyState></Page>
    if (server.engine === 'mongodb') return <MongoPage key={server.id} server={server} />
    return <ServerPage key={server.id} server={server} />
  }
  return <Overview title={title} engine={engine} servers={engine ? servers?.filter(s => s.engine === engine) : servers} />
}

function Overview({ servers, engine, title }: { title: string; engine?: DbEngine; servers: DbServer[] | undefined }) {
  const manual = engine === 'sqlite' || engine === 'mongodb'
  const add = () => openServerForm({ open: true, engine })
  const action = engine === 'sqlite' ? 'Open file' : 'Add server'
  const found = useLoad('discover:' + title, async () => manual ? [] : (await db.discover()).filter(f => !engine || engine === f.engine))
  const unsaved = (found.data ?? []).filter(f => !servers?.some(s => sameServer(s, f) && (!f.container || !s.container || s.container === f.container)))
  const foundOf = (s: DbServer) => found.data?.find(f => (s.container ? f.container === s.container : sameServer(s, f)))
  const addAll = async () => {
    const running = unsaved.filter(f => f.running)
    for (const f of running) await saveFound(f)
    refreshDb()
    useUi.getState().toast({ text: `Added ${plural(running.length, 'server')}` })
  }
  return (
    <Page title={title} icon={Database} count={servers?.length}
      actions={<>
        <IconButton small label="Look for servers again" onClick={() => { found.reload(); refreshDb() }}><RefreshCw size={15} className={found.loading ? 'spin' : undefined} /></IconButton>
        <Button variant="primary" icon={<Plus size={14} />} onClick={add}>{action}</Button>
      </>}>
      {servers && servers.length > 0 && (
        <section className="db-section" aria-labelledby="db-saved">
          <h2 id="db-saved" className="label">Saved connections</h2>
          <div className="db-grid">{servers.map(s => <ServerCard key={s.id} server={s} found={foundOf(s)} />)}</div>
        </section>
      )}
      {servers && !servers.length && !unsaved.length && !found.loading && (
        <EmptyState art="link" title={engine ? 'No ' + title + ' connections yet' : 'No connections yet'} actions={<Button icon={<Plus size={14} />} onClick={add}>{action}</Button>}>
          {engine === 'sqlite' ? 'Open an existing SQLite file to browse tables, edit rows and run SQL.' : engine === 'mongodb' ? 'Connect to a MongoDB server to browse collections and edit documents.' : engine ? 'Add a server by host and port to browse databases and run SQL.' : 'Connect by host and port, or choose SQLite to open a local file.'}
        </EmptyState>
      )}
      {unsaved.length > 0 && (
        <section className="db-section" aria-labelledby="db-found">
          <div className="db-section-head">
            <h2 id="db-found" className="label">Found on this computer</h2>
            {!servers?.length && unsaved.filter(f => f.running).length > 1 && <Button size="s" variant="ghost" onClick={addAll}>Add all running</Button>}
          </div>
          <ul className="db-found">{unsaved.map(f => <FoundRow key={`${f.source}:${f.container ?? ''}:${f.port}`} found={f} />)}</ul>
        </section>
      )}
      {found.error && <p className="notice amber" role="alert"><TriangleAlert size={15} /><span>Couldn’t look for servers: {found.error.message}</span></p>}
    </Page>
  )
}

/** Why a server can't be reached, in a few words; the whole message is in the tooltip and on its page. */
const trouble = (message: string) => (/password authentication failed|access denied|needs a password/i.test(message) ? 'Wrong user or password'
  : /nothing is listening|no answer/i.test(message) ? 'Not running' : /does not exist|unknown database/i.test(message) ? 'Database not found' : 'Can’t connect')

const SOURCE = { docker: 'Docker', wamp: 'WampServer', port: 'On this computer', manual: null } as const
const address = (s: { host: string; port: number | null }) => `${s.host}:${s.port ?? '—'}`

/** A saved server: whether it answers now, and the way in. */
function ServerCard({ server, found }: { server: DbServer; found?: FoundServer }) {
  const stopped = server.container && found && !found.running
  const status = useLoad(stopped ? null : `test:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => db.test(server))
  const databases = useLoad(status.data ? `count:${server.id}` : null, () => db.databases(server))
  const shown = databases.data?.filter(d => !d.system).length
  const pick = (what: string) => {
    if (what === 'edit') openServerForm({ server })
    if (what === 'start' || what === 'stop') void change(() => db.docker(what, server.container!), what === 'start' ? `Started ${server.container}` : `Stopped ${server.container}`)
    if (what === 'remove') confirmAction(`Remove “${server.name}”?`, 'DevFlow forgets how to connect to it. The server and its databases stay as they are.', 'Remove', async () => { await db.disconnect(server).catch(() => {}); await removeServer(server.id) })
  }
  return (
    <article className="item-card db-card">
      <a className="stretched" href={href(`databases/${server.id}`)} aria-label={`Open ${server.name}`} />
      <header>
        <EngineMark engine={server.engine} />
        <div className="db-card-title">
          <h3>{server.name}</h3>
          <p className="muted">{ENGINES[server.engine].label}{status.data ? ` ${status.data.version.split(' ')[0].replace(/-MariaDB.*/i, '')}` : ''} · {server.engine === 'sqlite' ? server.host : address(server)}</p>
        </div>
        <Menu label={`Actions for ${server.name}`} placement="bottom-end" onPick={pick}
          items={[
            { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> },
            ...(server.container ? [found?.running ? { value: 'stop', label: `Stop ${server.container}`, icon: <Square size={14} /> } : { value: 'start', label: `Start ${server.container}`, icon: <Play size={14} /> }] : []),
            'divider' as const,
            { value: 'remove', label: 'Remove', icon: <Trash2 size={14} />, danger: true },
          ]}
          trigger={p => <IconButton small label={`Actions for ${server.name}`} className="db-card-menu" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </header>
      <footer className="db-card-foot">
        {stopped ? <span className="db-state amber">Container stopped</span>
          : status.loading && !status.data ? <span className="db-state">Connecting…</span>
            : status.error ? <span className="db-state red" title={status.error.message}>{trouble(status.error.message)}</span>
              : <span className="db-state green">{shown === undefined ? 'Connected' : plural(shown, 'database')}</span>}
        {SOURCE[server.source] && <span className="faint db-source">{server.source === 'docker' ? <><Container size={12} />{server.container}</> : SOURCE[server.source]}</span>}
        {stopped && <Button size="s" className="db-raise" icon={<Play size={13} />} onClick={() => pick('start')}>Start</Button>}
      </footer>
    </article>
  )
}

/** A server the helper found that isn't saved yet: one click to add it. */
function FoundRow({ found }: { found: FoundServer }) {
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    await change(() => db.docker('start', found.container!), `Started ${found.container}`)
    setBusy(false)
  }
  return (
    <li className="db-found-row">
      <EngineMark engine={found.engine} size="s" />
      <div className="db-found-text">
        <strong>{found.label}</strong>
        <span className="muted">{[ENGINES[found.engine].label + (found.version ? ` ${found.version}` : ''), SOURCE[found.source], found.port ? `port ${found.port}` : 'no port published'].filter(Boolean).join(' · ')}</span>
      </div>
      {found.running ? <Pill tone="green">Running</Pill> : <Pill outline>Stopped</Pill>}
      <div className="db-found-actions">
        {!found.running && found.container && <Button size="s" variant="ghost" icon={<Play size={13} />} loading={busy} onClick={start}>Start</Button>}
        <Button size="s" icon={<Plus size={13} />} onClick={() => openServerForm({ found, open: true })}>Add</Button>
      </div>
    </li>
  )
}

/** The helper isn't there, or is from before databases: how to get it, once per computer. */
function HelperSetup({ helper, check }: { helper: HelperState; check: (fresh?: boolean) => Promise<void> }) {
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined
  const command = `node packages/devflow-chrome-mcp/bin/devflow-mcp.js install --no-claude${id ? ` --extension-id ${id}` : ''}`
  const copy = () => navigator.clipboard.writeText(command).then(() => useUi.getState().toast({ text: 'Copied' }))
  if (helper.state === 'checking') return <div className="db-setup" aria-busy="true"><p className="muted"><RefreshCw size={14} className="spin" /> Looking for DevFlow’s helper…</p></div>
  const desktop = helper.state === 'missing' && /can’t start/.test(helper.message)
  return (
    <div className="db-setup">
      <EmptyState art="link" title={helper.state === 'old' ? 'Update DevFlow’s helper' : desktop ? 'Databases work in the Chrome extension' : 'Connect DevFlow to this computer'}
        actions={!desktop && <Button icon={<RefreshCw size={14} />} onClick={() => check(true)}>Check again</Button>}>
        {desktop ? 'The desktop app can’t reach databases yet. Open DevFlow in Chrome, with its helper installed.'
          : 'A browser can’t open a connection to a database, so a small helper does it on this computer. It is the same one that connects your AI agents, and it never sends your data anywhere else.'}
      </EmptyState>
      {!desktop && (
        <ol className="agent-steps db-steps">
          <li><strong>{helper.state === 'old' ? 'Run the installer again' : 'Run the installer in a terminal'}</strong>
            <p className="set-hint">From the DevFlow project folder, run npm ci --prefix packages/devflow-chrome-mcp first. Use Node.js 22.13 or newer for SQLite.</p>
            <div className="command"><code>{command}</code><Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={copy}>Copy</Button></div></li>
          <li><strong>Press Check again</strong><p className="set-hint">DevFlow then looks for the servers running here: WampServer, XAMPP, Docker containers and services.</p></li>
        </ol>
      )}
      {helper.state === 'broken' && <p className="notice red" role="alert"><Unplug size={15} /><span>{helper.message}</span></p>}
    </div>
  )
}

