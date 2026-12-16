import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, CircleDot, Download, ExternalLink, FileWarning, Github, LogOut, Palette, PanelLeft, Plug, RefreshCw, Settings as SettingsIcon, Trash2, TriangleAlert, X } from 'lucide-react'
import { db, type Conflict } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord } from '../../core/model/schemas'
import { getRepoAction, listGrants, setGrants, type Grant } from '../../core/actions/repoActions'
import { resolveConflict } from '../../core/sync/engine'
import { requestBackup } from '../../core/sync/backup'
import { setAuth } from '../../core/session'
import { Page, useBackup } from '../../app/Shell'
import { ago, download, plural, useAuth, useNow } from '../../app/format'
import { useBusy, useProjects } from '../../app/hooks'
import { useUi, type Theme } from '../../app/state'
import { confirmAction } from '../../app/FormDialog'
import { href, useRoute } from '../../app/router'
import { editSidebar } from '../../app/SidebarNav'
import { Avatar, Button, ButtonLink, Segmented } from '../../ui'
import { StatusSettings } from '../statuses/StatusSettings'
import { AgentConnect } from '../agents/AgentConnect'
import { Connections } from './Connections'

function Panel({ id, icon, title, description, children }: { id: string; icon: React.ReactNode; title: string; description: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card settings-panel" id={`settings-${id}`} aria-label={title}>
      <header><span className="settings-icon">{icon}</span><div><h2>{title}</h2><p className="muted">{description}</p></div></header>
      <div className="settings-body">{children}</div>
    </section>
  )
}
const SettingRow = ({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) => (
  <div className="setting-row"><div><strong>{label}</strong>{hint && <p className="muted">{hint}</p>}</div><div className="setting-control">{children}</div></div>
)

/** #/settings/backup and the like scroll to that panel. */
export function Settings() {
  const part = useRoute().path[1]
  useEffect(() => { if (part) document.getElementById(`settings-${part}`)?.scrollIntoView({ block: 'start' }) }, [part])
  return (
    <Page title="Settings" icon={SettingsIcon}>
      <div className="settings-grid">
        <div><AccountPanel /><ConnectionsPanel /><BackupPanel /><DataPanel /></div>
        <div><AgentsPanel /><StatusesPanel /><AppearancePanel /></div>
      </div>
    </Page>
  )
}

function AccountPanel() {
  const auth = useAuth()
  if (!auth) return null
  return (
    <Panel id="account" icon={<Github size={16} />} title="GitHub" description="Your sign-in stays in this browser and is never backed up.">
      <SettingRow label={auth.name || auth.login} hint={`@${auth.login}, ${auth.method === 'oauth' ? 'signed in with GitHub' : 'with a token you pasted'}`}>
        <Avatar login={auth.login} url={auth.avatarUrl} size="l" />
        <Button icon={<LogOut size={14} />} onClick={() => confirmAction('Sign out?', 'Backup stops and agents can’t use DevFlow until you sign in again. Everything stays in this browser and in the backup repo.', 'Sign out', () => setAuth(null))}>Sign out</Button>
      </SettingRow>
      {auth.method === 'oauth' && <p className="hint-line"><span>Missing a repo of an organisation? An owner may have to <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer">approve DevFlow</a> for it first.</span></p>}
    </Panel>
  )
}

function ConnectionsPanel() {
  return (
    <Panel id="connections" icon={<Plug size={16} />} title="Connections" description="Connect Google services one by one or all at once. You and your agents can use them; agents ask before changing anything.">
      <Connections />
    </Panel>
  )
}

function BackupPanel() {
  const config = useLiveQuery(() => db.backup.get('backup'), [])
  const conflicts = useLiveQuery(() => db.conflicts.toArray(), []) ?? []
  const rejected = useLiveQuery(() => db.rejected.toArray(), []) ?? []
  const { running } = useBackup()
  const [busy, run] = useBusy()
  const now = () => run(async () => {
    const r = await requestBackup()
    if (!r.ok) throw new Error(r.error)
    useUi.getState().toast({ text: r.result.pushed || r.result.pulled ? `Backed up: ${plural(r.result.pushed, 'file')} sent, ${r.result.pulled} received` : 'Everything is already backed up' })
  })
  if (!config) return null
  const url = `https://github.com/${config.owner}/${config.repo}`
  return (
    <Panel id="backup" icon={<Archive size={16} />} title="Backup" description="Everything in DevFlow, as readable files in a private repo of yours. Sign in on another computer and it’s all there.">
      <SettingRow label={<a className="mono" href={url} target="_blank" rel="noreferrer">{config.owner}/{config.repo}<ExternalLink size={12} /></a>} hint={config.lastSyncAt ? `Last backed up ${ago(config.lastSyncAt)}. Happens by itself after every change.` : 'Not backed up yet'}>
        <Button icon={<RefreshCw size={14} className={busy || running ? 'spin' : ''} />} disabled={busy || running} onClick={now}>Back up now</Button>
      </SettingRow>
      {config.paused === 'public' && <div className="notice red"><TriangleAlert size={15} /><div><strong>The backup repo is public, so nothing more is sent to it.</strong> Make it private under <a href={`${url}/settings`} target="_blank" rel="noreferrer">the repo’s settings</a>, then back up again. What was sent before may have been seen.</div></div>}
      {config.lastError && !config.paused && <div className="notice red"><TriangleAlert size={15} /><div><strong>The last backup failed.</strong> {config.lastError}</div></div>}
      {conflicts.length > 0 && <div className="sub"><h3>Changed in two places <span className="count">{conflicts.length}</span></h3><p className="muted">This device’s version is in use. Pick the one to keep.</p>{conflicts.map(c => <ConflictCard key={c.id} conflict={c} />)}</div>}
      {rejected.length > 0 && <div className="sub"><h3>Files DevFlow couldn’t read <span className="count">{rejected.length}</span></h3>
        <div className="rows">{rejected.map(r => <details key={r.id} className="fold"><summary className="row"><FileWarning size={14} className="late" /><div className="row-main"><span className="row-title mono">{r.path}</span></div><div className="row-meta"><span>{ago(r.at)}</span></div></summary>
          <div className="fold-body"><p>{r.reason}</p><pre>{r.content.slice(0, 4000)}</pre><Button small onClick={() => db.rejected.delete(r.id)}>Dismiss</Button></div></details>)}</div></div>}
    </Panel>
  )
}

function ConflictCard({ conflict: c }: { conflict: Conflict }) {
  const record = useLiveQuery(() => db.entityTable(c.type).get(c.recordId), [c.recordId]) as EntityRecord | undefined
  const [, run] = useBusy()
  const show = (v: unknown) => (typeof v === 'string' ? v || '(empty)' : JSON.stringify(v, null, 1))
  return (
    <div className="conflict">
      <p><strong>{String((record as any)?.[ENTITY_META[c.type].titleField] ?? ENTITY_META[c.type].label)}</strong> <span className="muted">{c.field}</span></p>
      <div className="conflict-sides">
        <div><span className="muted">This device</span><pre>{show(c.local)}</pre><Button small onClick={() => run(() => resolveConflict(c.id, 'local'))}>Keep this</Button></div>
        <div><span className="muted">The backup</span><pre>{show(c.remote)}</pre><Button small onClick={() => run(() => resolveConflict(c.id, 'remote'))}>Use this</Button></div>
      </div>
    </div>
  )
}

function AgentsPanel() {
  const projects = useProjects() ?? []
  const [grants, setList] = useState<Grant[]>([])
  const now = useNow(20_000)
  useEffect(() => { listGrants().then(setList) }, [now])
  const revoke = async (g: Grant) => {
    await setGrants((await listGrants()).filter(x => !(x.projectId === g.projectId && x.repo === g.repo && x.action === g.action)))
    setList(await listGrants())
  }
  return (
    <Panel id="agents" icon={<Bot size={16} />} title="AI agents" description="Claude Code, Codex, Cursor or any MCP client can do what you can in DevFlow. Before changing a project’s GitHub repo, they ask you.">
      <AgentConnect />
      {grants.length > 0 && <div className="sub"><h3>Allowed without asking</h3><div className="rows">{grants.map(g => (
        <div key={g.projectId + g.action} className="row"><div className="row-main"><span className="row-title">{getRepoAction(g.action)?.title ?? g.action}</span><span className="faint">{projects.find(p => p.id === g.projectId)?.name ?? g.repo}</span></div>
          <div className="row-meta"><span>{Math.max(1, Math.ceil((g.until - now) / 60_000))} min left</span><Button small icon={<X size={12} />} onClick={() => revoke(g)}>Stop</Button></div></div>))}</div></div>}
      <p className="hint-line"><span>This covers DevFlow’s own tools. An agent that can run <code>git</code> or <code>gh</code> itself, or that controls your browser, doesn’t go through it.</span></p>
    </Panel>
  )
}

const StatusesPanel = () => (
  <Panel id="statuses" icon={<CircleDot size={16} />} title="Statuses" description="What a task or a project can be. Add your own next to the built-in ones."><StatusSettings /></Panel>
)

function AppearancePanel() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)
  return (
    <Panel id="appearance" icon={<Palette size={16} />} title="Appearance" description="Follows your system unless you choose.">
      <SettingRow label="Theme"><Segmented<Theme> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></SettingRow>
      <SettingRow label="Sidebar" hint="Groups, order, names and what’s hidden, in this browser."><Button icon={<PanelLeft size={14} />} onClick={() => editSidebar()}>Edit sidebar</Button></SettingRow>
    </Panel>
  )
}

function DataPanel() {
  const exportJson = async () => {
    const out: Record<string, unknown> = { format: 'devflow-export', version: 3, exportedAt: new Date().toISOString() }
    for (const t of ENTITY_TYPES) out[ENTITY_META[t].table] = await db.entityTable(t).toArray()
    out.files = await db.files.toArray()
    download(`devflow-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out, null, 2), 'application/json')
  }
  return (
    <Panel id="data" icon={<Download size={16} />} title="Your data" description="Look back at what changed, or take a copy with you.">
      <SettingRow label="Activity" hint="Every change, by you, agents and GitHub, with Undo."><ButtonLink href={href('activity')}>Open</ButtonLink></SettingRow>
      <SettingRow label="Trash" hint="Deleted things stay until you empty it."><ButtonLink href={href('trash')} icon={<Trash2 size={14} />}>Open</ButtonLink></SettingRow>
      <SettingRow label="Export" hint="Everything in one JSON file."><Button icon={<Download size={14} />} onClick={exportJson}>Export</Button></SettingRow>
    </Panel>
  )
}
