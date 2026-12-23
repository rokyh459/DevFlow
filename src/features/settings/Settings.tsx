import React, { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bell, Boxes, Bot, ChevronRight, CircleDot, Download, ExternalLink, FileWarning, MonitorSmartphone, Smartphone, Github, HardDrive, History, LogOut, Palette, PanelLeft, Plug, RefreshCw, Settings as SettingsIcon, SunMoon, Timer, Trash2, TriangleAlert, X, Upload } from 'lucide-react'
import { db, type Conflict } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord } from '../../core/model/schemas'
import { getRepoAction, listGrants, setGrants, type Grant } from '../../core/actions/repoActions'
import { resolveConflict } from '../../core/sync/engine'
import { WORKSPACE_BRANCH } from '../../core/sync/backup'
import { getSyncMinutes, setSyncMinutes, SYNC_CHOICES } from '../../core/sync/schedule'
import { inTime, syncNow } from '../../app/syncNow'
import { setAuth } from '../../core/session'
import { PHONE_SETTINGS, SETTINGS_SECTIONS } from '../../app/nav'
import { onPhone } from '../../app/surface'
import { Page, useBackup } from '../../app/Shell'
import { openDownload } from '../../app/DownloadForm'
import { ago, download, plural, useAuth, useLinkNow, useNow, useSharedWith } from '../../app/format'
import { act, useBusy, useMedia, useProjects } from '../../app/hooks'
import { useUi, type Theme } from '../../app/state'
import { confirmAction, openForm } from '../../app/FormDialog'
import { missingFrom, readExport } from '../../core/actions/importData'
import { getTrashDays, setTrashDays, TRASH_CHOICES } from '../../core/storage/trash'
import { href, useRoute } from '../../app/router'
import { editSidebar } from '../../app/SidebarNav'
import { Avatar, Button, ButtonLink, Segmented, Select } from '../../ui'
import { StatusSettings } from '../statuses/StatusSettings'
import { AgentConnect } from '../agents/AgentConnect'
import { Connections } from './Connections'
import { NotificationSettings } from './Notifications'
import { Storage } from './Storage'
import { RecentBackups, WaitingList } from './BackupLists'
import { changeBackupRepo } from './changeBackupRepo'
import { ShortcutsPanel } from './Shortcuts'
import { SetGroup, SetNote, SetRow, SetSection } from './parts'
import { WorkspacePanel } from './Workspace'
import { RoutinePanel } from './Routine'
import { ThisPhonePanel } from './ThisPhone'

const PHONE_SECTION = { id: 'phone', label: 'On this phone', icon: Smartphone }
const PANELS: Record<typeof SETTINGS_SECTIONS[number]['id'], () => React.ReactNode> = {
  workspace: WorkspacePanel, account: AccountPanel, connections: ConnectionsPanel, notifications: NotificationsPanel, routine: RoutinePanel, backup: BackupPanel, storage: StoragePanel,
  agents: AgentsPanel, statuses: StatusesPanel, appearance: AppearancePanel, shortcuts: ShortcutsPanel, data: DataPanel,
}

/** One section at a time: #/settings/backup and the like, the list of sections beside it. */
export function Settings() {
  const part = useRoute().path[1]
  // A phone's width (the side panel): settings the way a phone has them, a list of sections, each a page of its own.
  const phone = useMedia('(max-width: 40rem)')
  const chosen = SETTINGS_SECTIONS.find(x => x.id === part)
  const current = chosen?.id ?? 'account'
  const Panel = PANELS[current]
  const main = useRef<HTMLDivElement>(null)

  // Another section starts at its top.
  useEffect(() => {
    let box = main.current?.parentElement ?? null
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    box?.scrollTo({ top: 0 })
  }, [current])

  if (onPhone() && part === PHONE_SECTION.id) return (
    <Page title={PHONE_SECTION.label} crumbs={[{ label: 'Settings', href: href('settings') }]}><div className="set-main set-alone" ref={main}><ThisPhonePanel /></div></Page>
  )
  if (phone && !chosen) return (
    <Page title="Settings" icon={SettingsIcon}>
      <nav className="set-list" aria-label="Settings sections">
        {[...(onPhone() ? [PHONE_SECTION] : []), ...SETTINGS_SECTIONS.filter(x => !onPhone() || PHONE_SETTINGS.includes(x.id))].map(({ id, label, icon: Icon }) => (
          <a key={id} href={href(`settings/${id}`)}><span className="set-icon" aria-hidden="true"><Icon size={16} /></span><span className="set-list-label">{label}</span><ChevronRight size={16} className="set-list-go" aria-hidden="true" /></a>
        ))}
      </nav>
    </Page>
  )
  if (phone) return (
    <Page title={SETTINGS_SECTIONS.find(x => x.id === current)!.label} crumbs={[{ label: 'Settings', href: href('settings') }]}>
      <div className="set-main set-alone" ref={main}><Panel /></div>
    </Page>
  )

  return (
    <Page title="Settings" icon={SettingsIcon}>
      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => (
            <a key={id} href={href(`settings/${id}`)} aria-current={current === id ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{label}</a>
          ))}
        </nav>
        <div className="set-main" ref={main}><Panel /></div>
      </div>
    </Page>
  )
}

function AccountPanel() {
  const auth = useAuth()
  const shared = useSharedWith()
  const { waiting } = useBackup()
  if (!auth) return null
  return (
    <SetSection id="account" title="GitHub" description={shared ? `Your sign-in stays on this computer, shared with ${shared}, and is never backed up.` : `Your sign-in stays ${onPhone() ? 'on this phone' : 'in this browser'} and is never backed up.`}>
      <SetGroup>
        <SetRow icon={<Avatar login={auth.login} url={auth.avatarUrl} />} title={auth.name || auth.login} hint={`@${auth.login} · ${auth.method === 'oauth' ? 'signed in with GitHub' : 'with a token you pasted'}`}>
          <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Sign out?', `${shared ? `This signs out ${shared} too. ` : ''}Backup stops and agents can’t use DevFlow until you sign in again. Everything stays on this ${onPhone() ? 'phone' : 'computer'} and in the backup repo.${waiting ? ' Some changes aren’t backed up yet: they are sent once you sign in again.' : ''} To use another account beside this one, make a workspace for it instead.`, 'Sign out', () => setAuth(null))}>Sign out</Button>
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

function NotificationsPanel() {
  return <SetSection id="notifications" title="Notifications" description={onPhone() ? 'What DevFlow tells you about, and how: a popup, or only listed under Notifications.' : 'What DevFlow tells you about, from itself, GitHub and Google, and how: a popup, or only in the list behind the bell.'}>
    <NotificationSettings />
  </SetSection>
}

function BackupPanel() {
  const config = useLiveQuery(() => db.backup.get('backup'), [])
  const conflicts = useLiveQuery(() => db.conflicts.toArray(), []) ?? []
  const rejected = useLiveQuery(() => db.rejected.toArray(), []) ?? []
  const { running, waiting, nextAt } = useBackup()
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => { getSyncMinutes().then(setMinutes) }, [])
  const [busy, run] = useBusy()
  if (!config) return null
  const url = `https://github.com/${config.owner}/${config.repo}`
  /** On a branch of a repo it shares with other workspaces. */
  const shared = config.branch.startsWith(WORKSPACE_BRANCH)
  return (
    <SetSection id="backup" title="Backup" description="Everything in DevFlow, as readable files in a private repo of yours. Sign in on another computer and it’s all there.">
      {config.paused === 'public' && <div className="notice red"><TriangleAlert size={15} /><div><strong>The backup repo is public, so nothing more is sent to it.</strong> Make it private under <a href={`${url}/settings`} target="_blank" rel="noreferrer">the repo’s settings</a>, then back up again. What was sent before may have been seen.</div></div>}
      {config.lastError && !config.paused && <div className="notice red"><TriangleAlert size={15} /><div><strong>The last backup failed.</strong> {config.lastError} Nothing on this {onPhone() ? 'phone' : 'computer'} is lost.<div className="notice-actions"><Button size="s" disabled={busy || running} onClick={() => run(syncNow)}>Try again</Button><Button size="s" variant="ghost" disabled={busy || running} onClick={() => run(changeBackupRepo)}>Change repo</Button></div></div></div>}
      <SetGroup>
        <SetRow icon={<Archive size={16} />} title={<a className="set-link mono" href={shared ? `${url}/tree/${config.branch}` : url} target="_blank" rel="noreferrer">{config.owner}/{config.repo}<ExternalLink size={12} /></a>}
          hint={`${shared ? `On its own branch, ${config.branch}. ` : ''}${config.lastSyncAt ? `Backed up ${ago(config.lastSyncAt)}. ${waiting ? `Changes are waiting${nextAt === null ? '' : `, next sync ${inTime(nextAt)}`}.` : 'Nothing is waiting.'}` : 'Not backed up yet.'}`}>
          <Button size="s" variant="ghost" disabled={busy || running} onClick={() => run(changeBackupRepo)}>Change</Button>
          <Button size="s" icon={<RefreshCw size={13} className={busy || running ? 'spin' : ''} />} disabled={busy || running} onClick={() => run(syncNow)}>Sync now</Button>
        </SetRow>
        {minutes !== null && <SetRow icon={<Timer size={16} />} title="Sync every" hint={onPhone() ? 'Only when something changed. Also when you open and leave the app. While it is closed Android decides, about every 15 minutes at most.' : 'Only when something changed. Also when Chrome opens, and when you close DevFlow or Chrome.'}>
          <Select size="s" searchable={false} label="Sync every" value={String(minutes)} options={SYNC_CHOICES.map(m => ({ value: String(m), label: m === 0 ? 'Every change' : m < 60 ? `${m} minutes` : m === 1440 ? 'Day' : plural(m / 60, 'hour') }))}
            onChange={v => { if (v === null) return; setMinutes(Number(v)); void setSyncMinutes(Number(v)) }} />
        </SetRow>}
      </SetGroup>
      <LinkedRow />
      <WaitingList waiting={waiting} nextAt={nextAt} />
      {conflicts.length > 0 && <SetGroup title={<>Changed in two places <span className="count">{conflicts.length}</span></>}>
        <SetRow title="This device’s version is in use" hint="Pick the one to keep." below={<div className="set-stack">{conflicts.map(c => <ConflictCard key={c.id} conflict={c} />)}</div>} />
      </SetGroup>}
      {rejected.length > 0 && <SetGroup title={<>Files DevFlow couldn’t read <span className="count">{rejected.length}</span></>}>
        {rejected.map(r => <SetRow key={r.id} icon={<FileWarning size={16} />} title={<span className="mono">{r.path}</span>} hint={`${ago(r.at)} · ${r.reason}`}
          below={<details className="fold"><summary className="link-btn">Show the file</summary><pre>{r.content.slice(0, 4000)}</pre></details>}>
          <Button size="s" variant="ghost" onClick={() => db.rejected.delete(r.id)}>Dismiss</Button>
        </SetRow>)}
      </SetGroup>}
      <RecentBackups config={config} />
    </SetSection>
  )
}

/** The other DevFlow on this computer: there at all, and in step. In the extension only once the app has been there. */
function LinkedRow() {
  const now = useLinkNow()
  const met = useSharedWith()
  const inApp = document.documentElement.dataset.platform === 'desktop'
  if (!inApp && !met && !now) return null
  const hint = now === 'on' ? 'Connected. A change in one shows up in the other right away, without GitHub. While both are open, the app does the backups.'
    : now === 'old' ? `${inApp ? 'The extension' : 'The app'} is another version, so only sign-ins are shared. Update both to the same one.`
      : inApp ? 'Not connected. Open Chrome, and reload the extension if it was just updated.' : 'Not open. It gets your changes as soon as it is.'
  return <SetGroup title="On this computer"><SetRow on={now === 'on'} icon={<MonitorSmartphone size={16} />} title={inApp ? 'Chrome extension' : 'Desktop app'} hint={hint} /></SetGroup>
}

function StoragePanel() {
  return <SetSection id="storage" title="Storage" description="How much space DevFlow takes, and how much is left, on this computer, in your GitHub backup and in Google."><Storage /></SetSection>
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

function StatusesPanel() {
  return <SetSection id="statuses" title="Statuses" description="What a task or a project can be. Add your own under the built-in one it works like."><StatusSettings /></SetSection>
}

function AppearancePanel() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)
  return (
    <SetSection id="appearance" title="Appearance" description={onPhone() ? 'How DevFlow looks on this phone.' : 'How DevFlow looks in this browser.'}>
      <SetGroup>
        <SetRow icon={<SunMoon size={16} />} title="Theme" hint="Follows your system unless you choose.">
          <Segmented<Theme> size="s" label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
        </SetRow>
        {!onPhone() && <SetRow icon={<PanelLeft size={16} />} title="Sidebar" hint="Groups, order, names and what’s hidden.">
          <Button size="s" onClick={() => editSidebar()}>Edit sidebar</Button>
        </SetRow>}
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
  const picker = useRef<HTMLInputElement>(null)
  const importJson = async (file: File) => {
    const toast = useUi.getState().toast
    try {
      const data = readExport(await file.text()), { records, count, here } = await missingFrom(data)
      const broken = data.broken ? ` ${plural(data.broken, 'entry', 'entries')} can’t be read and ${data.broken === 1 ? 'is' : 'are'} left out.` : ''
      if (!count) return toast({ text: `Everything in ${file.name} is here already.${broken}` })
      openForm({ title: `Import ${file.name}?`, fields: [], submitLabel: `Add ${plural(count, 'item')}`, icon: <Upload size={16} />,
        description: `It has ${plural(count, 'item')} that ${count === 1 ? 'isn’t' : 'aren’t'} here. ${here ? `${plural(here, 'other')} ${here === 1 ? 'is' : 'are'} here already and won’t change.` : 'Nothing you have now changes.'}${broken}`,
        onSubmit: async () => { await act('data.import', { records, files: data.files }, { throws: true }) } })
    } catch (e) { toast({ text: (e as Error).message, tone: 'error' }) }
  }
  const trashDays = useLiveQuery(getTrashDays, []), [picked, setPicked] = useState<number | null>(null), days = picked ?? trashDays ?? 0
  return (
    <SetSection id="data" title="Your data" description="Look back at what changed, or take a copy with you.">
      <SetGroup>
        <SetRow icon={<History size={16} />} title="Activity" hint="Every change, by you, agents and GitHub, with Undo."><ButtonLink size="s" href={href('activity')}>Open</ButtonLink></SetRow>
        <SetRow icon={<Trash2 size={16} />} title="Trash" hint={days ? `Deleted things are gone for good after ${days} days.` : 'Deleted things stay until you empty it.'}>
          <Select size="s" className="toolbar-pick" label="Empty Trash by itself" value={String(days)} options={TRASH_CHOICES.map(d => ({ value: String(d), label: d ? `Clear after ${d} days` : 'Keep until emptied' }))} onChange={v => { const d = Number(v ?? 0); setPicked(d); void setTrashDays(d) }} /><ButtonLink size="s" href={href('trash')}>Open</ButtonLink></SetRow>
        <SetRow icon={<Download size={16} />} title="Download files" hint="Projects, notes, docs and more, as files you can open anywhere."><Button size="s" onClick={() => void openDownload()}>Download…</Button></SetRow>
        <SetRow icon={<Archive size={16} />} title="Export" hint="Everything in one JSON file, to import again later."><Button size="s" onClick={exportJson}>Export</Button></SetRow>
        <SetRow icon={<Upload size={16} />} title="Import" hint="Adds what an exported file has and this workspace doesn’t.">
          <Button size="s" onClick={() => picker.current?.click()}>Import</Button>
          <input ref={picker} type="file" accept="application/json,.json" hidden aria-label="Exported file" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f) }} />
        </SetRow>
      </SetGroup>
    </SetSection>
  )
}
