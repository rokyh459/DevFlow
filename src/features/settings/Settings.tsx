import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Github, GitBranch, Users, Bot, Palette, Database, Download, Upload, LogOut, UserPlus, Unplug, Copy, Briefcase, ExternalLink, ShieldAlert } from 'lucide-react'
import { db } from '../../database/db'
import { ROLES, ENTITY_META, ENTITY_TYPES } from '../../core/model/schemas'
import { connectGitHub, connectRepo, disconnectGitHub, disconnectRepo } from '../../core/sync/connect'
import { requestSync } from '../../core/sync/client'
import { RestGitHubClient } from '../../core/github/client'
import { getAuth, getSetting, setSetting } from '../../core/session'
import { Page, ago, useAuth } from '../../app/Shell'
import { act, useMembers, useWorkspace } from '../../app/hooks'
import { useUi, type Theme } from '../../app/state'
import { confirmAction } from '../../app/FormDialog'
import { Avatar, Button, ButtonLink, Field, Segmented, Select, Switch } from '../../ui'
import { AgentHowTo } from '../activity/Activity'
import { AgentConnect } from '../agents/AgentConnect'

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'

function Panel({ icon, title, description, children }: { icon: React.ReactNode; title: string; description: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card settings-panel">
      <header>
        <span className="settings-icon">{icon}</span>
        <div><h2>{title}</h2><p className="muted">{description}</p></div>
      </header>
      <div className="settings-body">{children}</div>
    </section>
  )
}

function SettingRow({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div><strong>{label}</strong>{hint && <p className="muted">{hint}</p>}</div>
      <div className="setting-control">{children}</div>
    </div>
  )
}

export function Settings() {
  return (
    <Page title="Settings">
      <GitHubPanel />
      <SyncPanel />
      <TeamPanel />
      <AgentsPanel />
      <WorkspacePanel />
      <AppearancePanel />
      <DataPanel />
    </Page>
  )
}

function GitHubPanel() {
  const auth = useAuth()
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useUi(s => s.toast)

  const connect = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const user = await connectGitHub(token)
      setToken('')
      toast({ text: `Connected as @${user.login}` })
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <Panel icon={<Github size={16} />} title="GitHub account" description="DevFlow uses a fine-grained token to back up to your repo and show linked code. It stays on this device and is never synced.">
      {auth ? (
        <SettingRow label={auth.name || auth.login} hint={`@${auth.login}`}>
          <Avatar login={auth.login} url={auth.avatarUrl} size="l" />
          <Button icon={<LogOut size={14} />} onClick={() => confirmAction('Disconnect GitHub?', 'Sync stops on this device until you connect again. Your data stays here and in the repo.', 'Disconnect', disconnectGitHub)}>Disconnect</Button>
        </SettingRow>
      ) : (
        <form className="token-form" onSubmit={connect}>
          <ol className="steps">
            <li><a href={TOKEN_URL} target="_blank" rel="noreferrer">Create a fine-grained token <ExternalLink size={11} /></a> with access to your data repo (and any code repos you link).</li>
            <li>Repository permissions: <strong>Contents: Read and write</strong>. Add <strong>Issues</strong> and <strong>Pull requests: Read</strong> to see code repos.</li>
            <li>Paste it here.</li>
          </ol>
          <Field label="Token" error={error}>
            <input className="input mono" type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" spellCheck={false} required />
          </Field>
          <div><Button type="submit" variant="primary" disabled={busy || !token}>{busy ? 'Checking…' : 'Connect GitHub'}</Button></div>
        </form>
      )}
    </Panel>
  )
}

function SyncPanel() {
  const ws = useUi(s => s.workspaceId)
  const workspace = useWorkspace()
  const auth = useAuth()
  const config = useLiveQuery(() => (ws ? db.syncConfig.get(ws) : undefined), [ws])
  const [repo, setRepo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useUi(s => s.toast)

  const connect = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ws || !auth) return
    setBusy(true); setError(null)
    try {
      const r = await connectRepo(ws, auth.token, repo)
      if (!r.private) toast({ text: `${r.owner}/${r.repo} is public: anyone can read this workspace’s data.`, tone: 'error' })
      const res = await requestSync(ws)
      if (!res.ok) setError(res.error)
      else toast({ text: `Connected. ${res.result.pulled ? `Pulled ${res.result.pulled} items. ` : ''}Pushed ${res.result.pushed} files.` })
      setRepo('')
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <Panel icon={<GitBranch size={16} />} title="Backup & sync" description={<>Back up <strong>{workspace?.name}</strong> to a GitHub repo as readable files: one per task, note or project. Teammates and agents who use the same repo share this workspace.</>}>
      {!auth ? <p className="muted">Connect your GitHub account above first.</p> : config ? (
        <>
          <SettingRow label={`${config.owner}/${config.repo}`} hint={config.lastSyncAt ? `Branch ${config.branch} · last synced ${ago(config.lastSyncAt)}` : `Branch ${config.branch} · not synced yet`}>
            <Button icon={<Unplug size={14} />} onClick={() => confirmAction('Disconnect this repo?', 'The workspace stops syncing. Nothing is deleted locally or in the repo.', 'Disconnect', () => disconnectRepo(config.workspaceId))}>Disconnect</Button>
          </SettingRow>
          <SettingRow label="Sync automatically" hint="A few seconds after you change something, and on a schedule to pull others’ changes.">
            <Select label="Pull interval" className="compact" value={String(config.intervalMinutes)} options={[{ value: '1', label: 'Every minute' }, { value: '5', label: 'Every 5 min' }, { value: '15', label: 'Every 15 min' }, { value: '60', label: 'Hourly' }]}
              onChange={v => v && db.syncConfig.update(config.workspaceId, { intervalMinutes: Number(v) })} />
            <Switch label="Sync automatically" checked={config.enabled} onChange={enabled => db.syncConfig.update(config.workspaceId, { enabled })} />
          </SettingRow>
        </>
      ) : (
        <form className="token-form" onSubmit={connect}>
          <Field label="Data repository" error={error} hint={<>Create an empty <strong>private</strong> repo (e.g. <span className="mono">devflow-data</span>), or use one a teammate already syncs to join their workspace.</>}>
            <input className="input mono" value={repo} onChange={e => setRepo(e.target.value)} placeholder="owner/devflow-data" required spellCheck={false} />
          </Field>
          <div><Button type="submit" variant="primary" disabled={busy || !repo}>{busy ? 'Connecting…' : 'Connect repo'}</Button></div>
        </form>
      )}
    </Panel>
  )
}

function TeamPanel() {
  const ws = useUi(s => s.workspaceId)
  const members = useMembers()
  const auth = useAuth()
  const config = useLiveQuery(() => (ws ? db.syncConfig.get(ws) : undefined), [ws])
  const [login, setLogin] = useState('')
  const me = members.find(m => m.login === auth?.login)
  const isAdmin = !members.length || me?.role === 'admin'

  const importCollaborators = async () => {
    const a = await getAuth()
    if (!a || !config) return
    const people = await new RestGitHubClient(a.token).listCollaborators({ owner: config.owner, repo: config.repo })
    for (const p of people) if (!members.some(m => m.login === p.login)) await act('member.set', { login: p.login, role: p.login === a.login ? 'admin' : 'member' }, { quiet: true })
    useUi.getState().toast({ text: people.length ? `Added ${people.length} collaborators` : 'No collaborators found (or the token can’t list them)' })
  }

  return (
    <Panel icon={<Users size={16} />} title="Team" description="People who share this workspace through its repo. Roles decide what they can do in DevFlow: viewers read, members edit, admins also manage the team.">
      {members.length > 0 && (
        <div className="rows">
          {members.map(m => (
            <div key={m.login} className="row">
              <Avatar login={m.login} url={m.avatarUrl} />
              <div className="row-main"><span className="row-title">@{m.login}</span>{m.login === auth?.login && <span className="key">you</span>}</div>
              <div className="row-meta">
                <Select label={`Role of ${m.login}`} className="compact" value={m.role} options={ROLES} onChange={v => v && act('member.set', { login: m.login, role: v })} />
                {isAdmin && m.login !== auth?.login && <Button small variant="quiet" onClick={() => act('member.remove', { login: m.login })}>Remove</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {isAdmin && (
        <form className="inline-form" onSubmit={e => { e.preventDefault(); if (login.trim()) act('member.set', { login: login.trim().replace(/^@/, ''), role: 'member' }).then(() => setLogin('')) }}>
          <input className="input" value={login} onChange={e => setLogin(e.target.value)} placeholder="GitHub username" aria-label="GitHub username to add" />
          <Button type="submit" icon={<UserPlus size={14} />}>Add member</Button>
          {config && <Button variant="quiet" onClick={importCollaborators}>Import repo collaborators</Button>}
        </form>
      )}
      {!members.length && <p className="muted">Just you so far. Add a teammate here, then give them write access to the data repo on GitHub.</p>}
      <p className="hint-line"><ShieldAlert size={13} /> Roles are enforced by DevFlow. Anyone with write access to the repo can still edit its files directly, and such edits are attributed in Activity.</p>
    </Panel>
  )
}

function AgentsPanel() {
  const [approval, setApproval] = useState(false)
  useEffect(() => { getSetting('agentApproval', false).then(setApproval) }, [])
  return (
    <Panel icon={<Bot size={16} />} title="AI agents" description="Agents can do anything you can. Each change they make is logged under Activity with Undo.">
      <AgentConnect />
      <SettingRow label="Approve destructive agent actions" hint="Deletes and member removals by agents wait in Activity until you approve them.">
        <Switch label="Approve destructive agent actions" checked={approval} onChange={v => { setApproval(v); setSetting('agentApproval', v) }} />
      </SettingRow>
      <AgentHowTo others />
    </Panel>
  )
}

function WorkspacePanel() {
  const workspace = useWorkspace()
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  useEffect(() => { if (workspace) { setName(workspace.name); setKey(workspace.key) } }, [workspace?.id, workspace?.name, workspace?.key])
  if (!workspace) return null
  const dirty = name !== workspace.name || key !== workspace.key
  return (
    <Panel icon={<Briefcase size={16} />} title="Workspace" description="The key prefixes every item’s short id, like DF-7K2Q.">
      <form className="grid-form" onSubmit={e => { e.preventDefault(); act('workspace.update', { name: name.trim(), key: key.trim().toUpperCase() }) }}>
        <Field label="Name"><input className="input" value={name} onChange={e => setName(e.target.value)} required /></Field>
        <Field label="Key" hint="1–5 letters or digits"><input className="input mono" value={key} onChange={e => setKey(e.target.value.toUpperCase())} maxLength={5} pattern="[A-Z][A-Z0-9]{0,4}" required /></Field>
        <div style={{ alignSelf: 'end' }}><Button type="submit" variant="primary" disabled={!dirty}>Save</Button></div>
      </form>
    </Panel>
  )
}

function AppearancePanel() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)
  return (
    <Panel icon={<Palette size={16} />} title="Appearance" description="Follows your system unless you choose.">
      <SettingRow label="Theme">
        <Segmented<Theme> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
      </SettingRow>
      <SettingRow label="Design system">
        <ButtonLink href="#/design" variant="secondary" size="s">See every component</ButtonLink>
      </SettingRow>
    </Panel>
  )
}

function DataPanel() {
  const ws = useUi(s => s.workspaceId)
  const workspace = useWorkspace()
  const exportJson = async () => {
    if (!ws) return
    const out: Record<string, unknown> = { format: 'devflow-export', version: 2, exportedAt: new Date().toISOString(), workspace }
    for (const t of ENTITY_TYPES) out[ENTITY_META[t].table] = await db.entityTable(t).where('workspaceId').equals(ws).toArray()
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `devflow-${workspace?.key ?? 'export'}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const toast = useUi(s => s.toast)
  const importJson = async (file: File | undefined) => {
    if (!file) return
    let data: unknown
    try { data = JSON.parse(await file.text()) } catch {
      toast({ text: `${file.name} isn’t valid JSON.`, tone: 'error' })
      return
    }
    await act('workspace.import', { data })
  }
  return (
    <Panel icon={<Database size={16} />} title="Data" description="Everything is stored in this browser first. The GitHub repo is the backup; this is a one-off copy.">
      <SettingRow label="Export workspace" hint="All records of this workspace as one JSON file.">
        <Button icon={<Download size={14} />} onClick={exportJson}>Export JSON</Button>
      </SettingRow>
      <SettingRow label="Import backup" hint="Adds records from an export (or a v0.1 backup) to this workspace. Newer copies win; nothing is deleted, and you can undo it.">
        <label className="btn file-btn">
          <Upload size={14} />Import JSON
          <input type="file" accept="application/json,.json" className="visually-hidden"
            onChange={e => { importJson(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </SettingRow>
    </Panel>
  )
}
