import React, { useEffect, useState } from 'react'
import { Archive, Copy, Database, Download, FolderKanban, FolderMinus, KeyRound, ListChecks, Lock, MoreHorizontal, Pencil, Play, Plug, Plus, RefreshCw, RotateCw, Square, Trash2, TriangleAlert, Unplug, Zap, type LucideIcon } from 'lucide-react'
import { ENGINES, db, enginesOf, holdsDatabases, installCommand, isFound, redis, removeServer, s3, setScan, unchosen, type DbEngine, type DbServer, type FoundServer, type ServiceKind } from '../../core/databases/client'
import { confirmAction } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, useRoute } from '../../app/router'
import { useHoldSnapshot } from '../../app/snapshot'
import { useUi } from '../../app/state'
import { plural } from '../../app/format'
import { Button, ButtonLink, EmptyState, Fold, Ghost, readSeen, writeSeen, FoldToggle, IconButton, Menu, Pill, Segmented, cx, useFolded, useTicks } from '../../ui'
import type { Project } from '../../core/model/schemas'
import { openCredentials } from './Credentials'
import { InProjects, openPickProjects, openPickServers, serverAddress as address, shownName, shownPlace, takeOut } from './links'
import { MongoPage } from './Mongo'
import { RedisPage } from './Redis'
import { forgetRefused, scanNow, startContainer, useContainer, useScan, useScanning } from './scan'
import { openServerForm } from './ServerForm'
import { ServerPage } from './Server'
import { StoragePage } from './Storage'
import { EngineMark, change, refreshDb, serverPath, useHelper, useLoad, useKnownServers, Opening, type HelperState } from './shared'
import './databases.css'
import { projectServerPath } from './Place'

/**
 * #/databases, #/caches and #/storage: what this computer can reach of each kind, wherever it runs, and
 * #/<kind>/<server> to work in one. The helper does the connecting (core/databases/client.ts), and finds what runs here
 * (scan.ts).
 */
const KINDS: Record<ServiceKind, { title: string; icon: LucideIcon; noun: string; add: string; none: string; how: string }> = {
  databases: { title: 'Databases', icon: Database, noun: 'database', add: 'Add database', none: 'No databases yet', how: 'Local containers show up by themselves. Or add a URL or SQLite file.' },
  caches: { title: 'Caches', icon: Zap, noun: 'cache', add: 'Add cache', none: 'No caches yet', how: 'Local containers show up by themselves. Or add a URL.' },
  storage: { title: 'Object storage', icon: Archive, noun: 'storage', add: 'Add storage', none: 'No object storage yet', how: 'Local containers show up by themselves. Or add an endpoint and keys.' },
}
export const Databases = () => <Services kind="databases" />
export const Caches = () => <Services kind="caches" />
export const ObjectStorage = () => <Services kind="storage" />

function Services({ kind }: { kind: ServiceKind }) {
  const id = useRoute().path[1]
  const { helper, check } = useHelper()
  // Drawn at once from what is saved; read from once the passwords are opened.
  const { servers: ready, known: servers } = useKnownServers()
  const { title, icon } = KINDS[kind]
  useScanning(helper.state === 'ready')
  if (helper.state !== 'ready' && helper.state !== 'checking') return <Page title={title} icon={icon}><HelperSetup helper={helper} check={check} /></Page>
  // Each engine had a page of its own once: those addresses open the list.
  if (!id || Object.hasOwn(ENGINES, id)) return <Opening.Provider value={!ready}><Overview kind={kind} servers={servers?.filter(s => ENGINES[s.engine]?.kind === kind)} /></Opening.Provider>
  if (!servers) return <Page title={title} icon={icon}><Ghost><CardGhosts kind={kind} /></Ghost></Page>
  const server = servers.find(s => s.id === id)
  if (!server) return <Page title={title} icon={icon}><EmptyState art="missing" title="This connection isn’t here" actions={<ButtonLink href={href(kind)}>All {title.toLowerCase()}</ButtonLink>}>It was removed, or is on another computer.</EmptyState></Page>
  return <Opening.Provider value={!ready}><OpenServer key={server.id} server={server} /></Opening.Provider>
}

/** One connection, open. */
export function OpenServer({ server }: { server: DbServer }) {
  const View = server.engine === 'mongodb' ? MongoPage : server.engine === 'redis' ? RedisPage : server.engine === 's3' ? StoragePage : ServerPage
  return <View server={server} />
}

/** Connections still being looked up. */
export const CardGhosts = ({ kind }: { kind: ServiceKind }) => <div className="db-grid">{['one', 'another', 'the third'].map(name => <ServerCard key={name} server={{ id: name, name: `${name} server`, engine: enginesOf(kind)[0], host: '127.0.0.1', port: 5432, user: '', password: '', database: '', source: 'manual', createdAt: '' }} />)}</div>

function Overview({ kind, servers }: { kind: ServiceKind; servers: DbServer[] | undefined }) {
  const about = KINDS[kind]
  const scan = useScan()
  useHoldSnapshot(!scan.found && !scan.error)
  const [only, setOnly] = useState<'all' | DbEngine>('all')
  const [folded, fold] = useFolded(`db-stopped:${kind}`, false)
  const found = (scan.found ?? []).filter(f => ENGINES[f.engine]?.kind === kind)
  const unsaved = found.filter(f => !servers?.some(s => isFound(s, f)))
  const running = unsaved.filter(f => f.running && f.port), stopped = unsaved.filter(f => !f.running || !f.port)
  const engines = enginesOf(kind).filter(e => servers?.some(s => s.engine === e))
  // A handful is seen at a glance; the engines to pick from come with a long list.
  const many = (servers?.length ?? 0) > 9 && engines.length > 1
  const filter = many && engines.includes(only as DbEngine) ? only : 'all'
  const shown = servers?.filter(s => filter === 'all' || s.engine === filter)
  // Where they are, never how to sign in.
  const ticks = useTicks<DbServer>({ items: shown ?? [], idOf: s => s.id, noun: ['connection', 'connections'], name: about.title, table: { Name: s => s.name, Kind: s => ENGINES[s.engine].label, Address: s => (s.engine === 'sqlite' ? s.host : address(s)) } })
  const add = () => openServerForm({ open: true, kind })
  const again = () => { forgetRefused(); void scanNow(); refreshDb() }
  const auto = scan.settings?.auto ?? true
  const waiting = !servers || (!servers.length && !scan.found && !scan.error)
  return (
    <Page title={about.title} icon={about.icon} count={servers?.length}
      views={!!shown?.length && <>{ticks.all}{many && <Segmented size="s" label="Engine" value={filter} onChange={setOnly} options={[{ value: 'all', label: 'All' }, ...engines.map(e => ({ value: e, label: ENGINES[e].label }))]} />}</>}
      actions={<>
        <Menu label="Scanning" placement="bottom-end" onPick={(what: string) => { if (what === 'scan') again(); else void setScan({ auto: !auto }).then(again) }}
          items={[{ value: 'scan', label: 'Scan this computer again', icon: <RefreshCw size={14} /> },
            auto ? { value: 'auto', label: 'Stop connecting by itself', icon: <Unplug size={14} />, hint: 'on' } : { value: 'auto', label: 'Connect what is found', icon: <Plug size={14} />, hint: 'off' }]}
          trigger={p => <IconButton small label="Scanning" {...p}>{scan.asked ? <RefreshCw size={15} className="spin" /> : <MoreHorizontal size={15} />}</IconButton>} />
        <Button variant="primary" icon={<Plus size={14} />} aria-label={about.add} onClick={add}>Add</Button>
      </>}>
      {scan.error && <p className="notice amber" role="alert"><TriangleAlert size={15} /><span>The scan failed: {scan.error}</span></p>}
      <Ghost on={waiting}>{waiting ? <CardGhosts kind={kind} />
        : shown!.length > 0 ? <div className="stack"><div className="db-grid">{shown!.map(s => <ServerCard key={s.id} box={ticks.box(s)} server={s} found={found.find(f => isFound(s, f))} />)}</div>{ticks.dock}</div>
        : scan.found && <EmptyState art="link" title={about.none} actions={<Button icon={<Plus size={14} />} onClick={add}>{about.add}</Button>}>{about.how}</EmptyState>}</Ghost>
      {running.length > 0 && <section className="db-section" aria-labelledby="db-running">
        <h2 className="label" id="db-running">Found, not connected</h2>
        <ul className="db-found">{running.map(f => <FoundRow key={`${f.container ?? ''}:${f.port}`} found={f} />)}</ul>
      </section>}
      {stopped.length > 0 && <section className="db-stopped" aria-label="Stopped containers">
        <FoldToggle open={folded} onToggle={fold} label={folded ? 'Hide stopped containers' : 'Show stopped containers'} controls="db-stopped">{plural(stopped.length, 'stopped container')}</FoldToggle>
        <Fold open={folded} id="db-stopped"><ul className="db-found">{stopped.map(f => <FoundRow key={`${f.container ?? ''}:${f.port}`} found={f} />)}</ul></Fold>
      </section>}
    </Page>
  )
}

/** Why a server can't be reached, in a few words; the whole message is in the tooltip and on its page. */
const trouble = (message: string) => (/password authentication failed|access denied|needs a password|wrongpass|authentication failed|secret key|access key/i.test(message) ? 'Wrong sign-in'
  : /nothing is listening|no answer/i.test(message) ? 'Not running' : /does not exist|unknown database/i.test(message) ? 'Database not found' : 'Can’t connect')

const SOURCE = { docker: 'Docker', wamp: 'WampServer', port: 'On this computer', manual: null } as const
/** Whose it is, when that says something: “Docker” under every card doesn't. */
const owner = (s: DbServer, found?: FoundServer) => (s.source === 'docker' ? found?.project : s.source === 'wamp' ? SOURCE.wamp : null)

/** What is in a server, or in one of its databases, in a few words. */
async function contents(server: DbServer, database: string | null) {
  if (database !== null) return plural((await db.tables(server, database)).length, server.engine === 'mongodb' ? 'collection' : 'table')
  if (server.engine === 's3') return plural((await s3.buckets(server)).length, 'bucket')
  if (server.engine === 'redis') return plural(Object.values((await redis.info(server)).keys).reduce((a, b) => a + b, 0), 'key')
  return server.engine === 'sqlite' ? plural((await db.tables(server, 'main')).length, 'table') : plural((await db.databases(server)).filter(d => !d.system).length, 'database')
}

/** A saved connection: whether it answers now, and the way in. In a `project`, it can be taken out of it, and stands for one `database` when the project uses only that. */
export function ServerCard({ server, found, project, database = null, box: tick }: { /** The box that ticks it. */ box?: React.ReactNode; server: DbServer; found?: FoundServer; project?: Project; database?: string | null }) {
  const box = useContainer(server), stopped = box === 'stopped', choose = !!project && database === null && unchosen(server, project.id)
  const at = `${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`
  const status = useLoad(stopped ? null : `test:${at}`, () => db.test(server))
  const holds = useLoad(status.data && !choose ? `holds:${at}:${database ?? ''}` : null, () => contents(server, database))
  // A server that answers may still not have this database, or not open it.
  const error = status.error ?? (database !== null ? holds.error : null), name = database ?? shownName(server)
  const [busy, setBusy] = useState(false)
  const container = async (what: 'start' | 'stop' | 'restart') => {
    setBusy(true)
    if (what === 'start') await startContainer(server)
    else if (await change(() => db.docker(what, server.container!), { stop: 'Stopped ', restart: 'Restarted ' }[what] + server.container)) { forgetRefused(); await scanNow() }
    setBusy(false)
  }
  const pick = (what: string) => {
    if (what === 'credentials') openCredentials(server, database)
    if (what === 'edit') openServerForm({ server })
    if (what === 'projects') openPickProjects(server)
    if (what === 'databases') openPickServers(project!, server.id)
    if (what === 'out') void takeOut(server, project!, database)
    if (what === 'start' || what === 'stop' || what === 'restart') void container(what)
    if (what === 'remove') confirmAction(`Remove “${server.name}”?`, 'The server and its data stay.', 'Remove', async () => { await db.disconnect(server).catch(() => {}); await removeServer(server.id) })
  }
  // The last known one until it answers, so the line doesn't grow under the reader.
  const version = status.data ? status.data.version.split(/[\s-]/).find(w => /\d/.test(w))?.split('.')[0] : readSeen<string | undefined>(`db-version:${server.id}`, undefined)
  useEffect(() => { if (status.data) writeSeen(`db-version:${server.id}`, version ?? null) }, [status.data, version, server.id])
  const waiting = !stopped && !error && (!status.data || (!choose && !holds.data && !holds.error))
  const from = owner(server, found)
  return (
    <article className="item-card db-card">
      {choose ? <button type="button" className="stretched db-choose" aria-label={`Choose a database of ${name}`} onClick={() => openPickServers(project!, server.id)} />
        : <a className="stretched" href={href(project ? projectServerPath(project, server) : serverPath(server), database !== null ? { db: database } : undefined)} aria-label={`Open ${name}`} />}
      <header>
        {tick}
        <EngineMark engine={server.engine} />
        <div className="db-card-title">
          <h3 title={database ?? server.name}>{name}</h3>
          <p className="muted" title={status.data?.version}>{ENGINES[server.engine].label}{version ? ` ${version}` : ''} · {database !== null ? shownName(server) : server.engine === 'sqlite' ? server.host : shownPlace(server)}</p>
        </div>
        <Menu label={`Actions for ${name}`} placement="bottom-end" onPick={pick}
          items={[
            { value: 'credentials', label: 'View credentials', icon: <KeyRound size={14} /> },
            { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> },
            ...(project && holdsDatabases(server.engine) ? [{ value: 'databases', label: 'Choose databases…', icon: <ListChecks size={14} /> }] : []),
            { value: 'projects', label: 'Projects…', icon: <FolderKanban size={14} /> },
            ...(server.container ? ['divider' as const, ...(stopped ? [{ value: 'start', label: 'Start container', icon: <Play size={14} /> }] : [{ value: 'restart', label: 'Restart container', icon: <RotateCw size={14} /> }, { value: 'stop', label: 'Stop container', icon: <Square size={14} /> }])] : []),
            'divider' as const,
            ...(project ? [{ value: 'out', label: 'Take out of project', icon: <FolderMinus size={14} /> }] : []),
            { value: 'remove', label: project ? 'Remove connection' : 'Remove', icon: <Trash2 size={14} />, danger: true },
          ]}
          trigger={p => <IconButton small label={`Actions for ${name}`} className="db-card-menu" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </header>
      <footer className="db-card-foot">
        {stopped ? <span className="db-state amber">Container stopped</span>
          : <Ghost quiet on={waiting}>{error ? <span className="db-state red" title={error.message}>{box === 'off' ? 'Docker isn’t running' : box === 'gone' ? 'Container not found' : trouble(error.message)}</span>
            : choose && !waiting ? <span className="db-state amber">Choose a database</span> : <span className={cx('db-state', !waiting && 'green')}>{holds.data ?? (waiting ? '2 databases' : 'Connected')}</span>}</Ghost>}
        {server.readOnly && <span className="faint db-lock" title="Nothing can be changed through this connection"><Lock size={12} />Read-only</span>}
        {!project && <InProjects server={server} />}
        {from && !server.projects?.length && <span className="faint db-source" title={`Project ${from}`}><span>{from}</span></span>}
        {stopped && <Button size="s" className="db-raise" icon={<Play size={13} />} loading={busy} onClick={() => container('start')}>Start</Button>}
      </footer>
    </article>
  )
}

/** Something the scan found that isn't connected: it is stopped, or its sign-in isn't known. */
function FoundRow({ found }: { found: FoundServer }) {
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    if (await change(() => db.docker('start', found.container!), `Started ${found.container}`)) { forgetRefused(); await scanNow() }
    setBusy(false)
  }
  return (
    <li className="db-found-row">
      <EngineMark engine={found.engine} size="s" />
      <div className="db-found-text">
        <strong>{found.label}</strong>
        <span className="muted">{[ENGINES[found.engine].label + (/^\d+/.exec(found.version ?? '') ? ` ${/^\d+/.exec(found.version!)![0]}` : ''), found.project ?? (found.source === 'docker' ? null : SOURCE[found.source]), found.port ? `port ${found.port}` : 'no port published'].filter(Boolean).join(' · ')}</span>
      </div>
      {found.running && found.source === 'port' && <Pill tone="amber">Needs a sign-in</Pill>}
      <div className="db-found-actions">
        {!found.running && found.container && <Button size="s" variant="ghost" icon={<Play size={13} />} loading={busy} onClick={start}>Start</Button>}
        {found.running && found.port && <Button size="s" icon={<Plus size={13} />} onClick={() => openServerForm({ found })}>Connect</Button>}
      </div>
    </li>
  )
}

/** The app's latest release, when it is one that sets the helper up by itself and has something for this computer. */
const APP_WITH_HELPER = [0, 27]
const RELEASES = 'https://api.github.com/repos/rokyh459/DevFlow/releases/latest'
async function appRelease(): Promise<string | null | undefined> {
  if (!/Linux/.test(navigator.userAgent) || /Android/.test(navigator.userAgent)) return null // the only one with the helper so far
  const r = await fetch(RELEASES).then(r => (r.ok ? r.json() : null)).catch(() => null) as { tag_name: string; html_url: string; assets: { name: string }[] } | null
  if (!r) return undefined // not reached: what was known stays
  const [major = 0, minor = 0] = r.tag_name.replace(/^v/, '').split('.').map(Number)
  const enough = major > APP_WITH_HELPER[0] || (major === APP_WITH_HELPER[0] && minor >= APP_WITH_HELPER[1])
  return enough && r.assets.some(a => /\.(AppImage|deb|rpm)$/.test(a.name)) ? r.html_url : null
}

/** What GitHub said last, so the button is there from the start instead of moving the page when it comes. */
const RELEASE_KEY = 'devflow-app-release'

/** The helper isn't there, or is from before databases: how to get it, once per computer. */
export function HelperSetup({ helper, check }: { helper: HelperState; check: (fresh?: boolean) => Promise<void> }) {
  const [release, setRelease] = useState<string | null>(() => localStorage.getItem(RELEASE_KEY))
  const [busy, setBusy] = useState(false)
  const again = async () => { setBusy(true); await check(true); setBusy(false) }
  const command = installCommand('--no-claude'), app = document.documentElement.dataset.platform === 'desktop'
  useEffect(() => { if (!app) void appRelease().then(url => { if (url === undefined) return; setRelease(url); if (url) localStorage.setItem(RELEASE_KEY, url); else localStorage.removeItem(RELEASE_KEY) }) }, [app])
  const copy = () => navigator.clipboard.writeText(command).then(() => useUi.getState().toast({ text: 'Copied' }))
  return (
    <div className="db-setup">
      <EmptyState art="link" title={helper.state === 'old' ? 'Update DevFlow’s helper' : 'Connect DevFlow to this computer'}
        actions={<>
          {release && <Button variant="primary" icon={<Download size={14} />} onClick={() => window.open(release, '_blank', 'noopener')}>Get the desktop app</Button>}
          <Button icon={<RefreshCw size={14} />} loading={busy} onClick={again}>Check again</Button>
        </>}>
        Databases need a small helper on this computer. Your data stays here.
        {release && ' The desktop app includes it.'}
      </EmptyState>
      <ol className="agent-steps db-steps">
        <li><strong>{release ? 'Or run this in a terminal' : 'Run this in a terminal'}</strong>
          <p className="set-hint">Needs Node.js 22.13 or newer.</p>
          <div className="command"><code>{command}</code><Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={copy}>Copy</Button></div></li>
        <li><strong>Come back here</strong><p className="set-hint">DevFlow then finds your local databases.</p></li>
      </ol>
      {helper.state === 'broken' && <p className="notice red" role="alert"><Unplug size={15} /><span>{helper.message}</span></p>}
    </div>
  )
}

