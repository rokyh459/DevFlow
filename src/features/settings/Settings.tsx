import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, CircleDot, Download, ExternalLink, FileWarning, Github, History, LogOut, Palette, PanelLeft, Plug, RefreshCw, Settings as SettingsIcon, SunMoon, Trash2, TriangleAlert, X } from 'lucide-react'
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
import { SetGroup, SetNote, SetRow, SetSection } from './parts'

const SECTIONS = [
  { id: 'account', label: 'GitHub', icon: Github }, { id: 'connections', label: 'Google', icon: Plug }, { id: 'backup', label: 'Backup', icon: Archive },
  { id: 'agents', label: 'AI agents', icon: Bot }, { id: 'statuses', label: 'Statuses', icon: CircleDot }, { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'data', label: 'Your data', icon: Download },
] as const

/** #/settings/backup and the like scroll to that section. The list on the left follows the scroll. */
export function Settings() {
  const part = useRoute().path[1]
  const [current, setCurrent] = useState<string>(part ?? 'account')
  useEffect(() => {
    if (!part) return
    setCurrent(part)
    // The sections above it come in as their data loads: keep it in place until they have.
    let tries = 0
    const go = () => { document.getElementById(`settings-${part}`)?.scrollIntoView({ block: 'start' }); if (++tries < 8) timer = setTimeout(go, 150) }
    let timer = setTimeout(go, 0)
    const stop = () => { tries = 99 }
    addEventListener('wheel', stop, { once: true, passive: true }); addEventListener('touchstart', stop, { once: true, passive: true })
    return () => { clearTimeout(timer); removeEventListener('wheel', stop); removeEventListener('touchstart', stop) }
  }, [part])
  useEffect(() => {
    // The section under the top of the page is the current one; at the very end, the last.
    const main = document.querySelector('.set-main')
    let box = main?.parentElement ?? null
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    if (!box) return
    const scroller = box
    const follow = () => {
      const top = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.2
      const shown = SECTIONS.filter(x => document.getElementById(`settings-${x.id}`))
      const end = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4
      const at = end ? shown[shown.length - 1] : [...shown].reverse().find(x => document.getElementById(`settings-${x.id}`)!.getBoundingClientRect().top <= top) ?? shown[0]
      if (at) setCurrent(at.id)
    }
    follow()
    // Sections come in as their data loads, which moves the others: look again then too.
    const grown = new ResizeObserver(follow)
    if (main) grown.observe(main)
    scroller.addEventListener('scroll', follow, { passive: true })
    return () => { scroller.removeEventListener('scroll', follow); grown.disconnect() }
  }, [])
  return (
    <Page title="Settings" icon={SettingsIcon}>
      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <a key={id} href={href(`settings/${id}`)} aria-current={current === id ? 'true' : undefined}><Icon size={15} aria-hidden="true" />{label}</a>
          ))}
        </nav>
        <div className="set-main">
          <AccountPanel /><ConnectionsPanel /><BackupPanel /><AgentsPanel /><StatusesPanel /><AppearancePanel /><DataPanel />
        </div>
      </div>
    </Page>
  )
}

function AccountPanel() {
  const auth = useAuth()
  if (!auth) return null
  return (
    <SetSection id="account" title="GitHub" description="Your sign-in stays in this browser and is never backed up.">
      <SetGroup>
        <SetRow icon={<Avatar login={auth.login} url={auth.avatarUrl} />} title={auth.name || auth.login} hint={`@${auth.login} · ${auth.method === 'oauth' ? 'signed in with GitHub' : 'with a token you pasted'}`}>
          <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Sign out?', 'Backup stops and agents can’t use DevFlow until you sign in again. Everything stays in this browser and in the backup repo.', 'Sign out', () => setAuth(null))}>Sign out</Button>
        </SetRow>
      </SetGroup>
      {auth.method === 'oauth' && <SetNote>Missing a repo of an organisation? An owner may have to <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer">approve DevFlow</a> for it first.</SetNote>}
    </SetSection>
  )
}

function ConnectionsPanel() {
  return (
    <SetSection id="connections" title="Google" description="Use Drive, Docs, Calendar, Gmail, Photos, Contacts and Forms inside DevFlow. Agents can use them too, and ask before they change anything.">
      <Connections />
    </SetSection>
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
    <SetSection id="backup" title="Backup" description="Everything in DevFlow, as readable files in a private repo of yours. Sign in on another computer and it’s all there.">
      {config.paused === 'public' && <div className="notice red"><TriangleAlert size={15} /><div><strong>The backup repo is public, so nothing more is sent to it.</strong> Make it private under <a href={`${url}/settings`} target="_blank" rel="noreferrer">the repo’s settings</a>, then back up again. What was sent before may have been seen.</div></div>}
      {config.lastError && !config.paused && <div className="notice red"><TriangleAlert size={15} /><div><strong>The last backup failed.</strong> {config.lastError}</div></div>}
      <SetGroup>
        <SetRow icon={<Archive size={16} />} title={<a className="set-link mono" href={url} target="_blank" rel="noreferrer">{config.owner}/{config.repo}<ExternalLink size={12} /></a>}
          hint={config.lastSyncAt ? `Backed up ${ago(config.lastSyncAt)}. It happens by itself after every change.` : 'Not backed up yet.'}>
          <Button size="s" icon={<RefreshCw size={13} className={busy || running ? 'spin' : ''} />} disabled={busy || running} onClick={now}>Back up now</Button>
        </SetRow>
      </SetGroup>
      {conflicts.length > 0 && <SetGroup title={<>Changed in two places <span className="count">{conflicts.length}</span></>}>
        <SetRow title="This device’s version is in use" hint="Pick the one to keep." below={<div className="set-stack">{conflicts.map(c => <ConflictCard key={c.id} conflict={c} />)}</div>} />
      </SetGroup>}
      {rejected.length > 0 && <SetGroup title={<>Files DevFlow couldn’t read <span className="count">{rejected.length}</span></>}>
        {rejected.map(r => <SetRow key={r.id} icon={<FileWarning size={16} />} title={<span className="mono">{r.path}</span>} hint={`${ago(r.at)} · ${r.reason}`}
          below={<details className="fold"><summary className="link-btn">Show the file</summary><pre>{r.content.slice(0, 4000)}</pre></details>}>
          <Button size="s" variant="ghost" onClick={() => db.rejected.delete(r.id)}>Dismiss</Button>
        </SetRow>)}
      </SetGroup>}
    </SetSection>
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
    <SetSection id="agents" title="AI agents" description="Claude Code, Codex, Cursor and other MCP clients can do what you can in DevFlow. They ask before they change a project’s GitHub repo.">
      <AgentConnect />
      {grants.length > 0 && <SetGroup title="Allowed without asking">{grants.map(g => (
        <SetRow key={g.projectId + g.action} title={getRepoAction(g.action)?.title ?? g.action} hint={`${projects.find(p => p.id === g.projectId)?.name ?? g.repo} · ${Math.max(1, Math.ceil((g.until - now) / 60_000))} min left`}>
          <Button size="s" icon={<X size={13} />} onClick={() => revoke(g)}>Stop</Button>
        </SetRow>))}
      </SetGroup>}
      <SetNote>This covers DevFlow’s own tools. An agent that can run <code>git</code> or <code>gh</code> itself, or that controls your browser, doesn’t go through it.</SetNote>
    </SetSection>
  )
}

const StatusesPanel = () => (
  <SetSection id="statuses" title="Statuses" description="What a task or a project can be. Add your own under the built-in one it works like."><StatusSettings /></SetSection>
)

function AppearancePanel() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)
  return (
    <SetSection id="appearance" title="Appearance" description="How DevFlow looks in this browser.">
      <SetGroup>
        <SetRow icon={<SunMoon size={16} />} title="Theme" hint="Follows your system unless you choose.">
          <Segmented<Theme> size="s" label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
        </SetRow>
        <SetRow icon={<PanelLeft size={16} />} title="Sidebar" hint="Groups, order, names and what’s hidden.">
          <Button size="s" onClick={() => editSidebar()}>Edit sidebar</Button>
        </SetRow>
      </SetGroup>
    </SetSection>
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
    <SetSection id="data" title="Your data" description="Look back at what changed, or take a copy with you.">
      <SetGroup>
        <SetRow icon={<History size={16} />} title="Activity" hint="Every change, by you, agents and GitHub, with Undo."><ButtonLink size="s" href={href('activity')}>Open</ButtonLink></SetRow>
        <SetRow icon={<Trash2 size={16} />} title="Trash" hint="Deleted things stay until you empty it."><ButtonLink size="s" href={href('trash')}>Open</ButtonLink></SetRow>
        <SetRow icon={<Download size={16} />} title="Export" hint="Everything in one JSON file."><Button size="s" onClick={exportJson}>Export</Button></SetRow>
      </SetGroup>
    </SetSection>
  )
}
