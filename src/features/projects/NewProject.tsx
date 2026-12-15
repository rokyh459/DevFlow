import React, { useEffect, useState } from 'react'
import { create } from 'zustand'
import { GitBranch, Lock } from 'lucide-react'
import { github, parseRepo } from '../../core/github/client'
import { refreshRepo } from '../../core/github/automation'
import { db } from '../../database/db'
import { keyFromName } from '../../core/model/ids'
import type { Project } from '../../core/model/schemas'
import type { Issue } from '../../core/github/repo'
import { Button, Checkbox, Dropdown, Field, Input, Modal, RadioGroup, ScrollArea } from '../../ui'
import { act, actMany, projectHref, repoAct, useBusy, useRecords } from '../../app/hooks'
import { plural } from '../../app/format'
import { navigate } from '../../app/router'

interface Dialogs { creating: { repo?: string } | null; importing: { project: Project; issues: Issue[] } | null; connecting: Project | null }
const useDialogs = create<Dialogs>(() => ({ creating: null, importing: null, connecting: null }))
export const newProject = () => useDialogs.setState({ creating: {} })
export const newProjectFrom = (repo: string) => useDialogs.setState({ creating: { repo } })
export const connectRepo = (project: Project) => useDialogs.setState({ connecting: project })

type RepoItem = Awaited<ReturnType<Awaited<ReturnType<typeof github>>['listRepos']>>[number]

/** Your repos, most recently pushed first; or type any owner/name. */
export function RepoPicker({ value, onChange }: { value: string | null; onChange: (repo: string | null) => void }) {
  const [repos, setRepos] = useState<RepoItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const used = useRecords('project')?.map(p => p.repo?.toLowerCase()) ?? []
  useEffect(() => { github().then(g => g.listRepos()).then(setRepos, e => setError((e as Error).message)) }, [])
  if (typed !== null || error) {
    return (
      <div className="repo-typed">
        <Input autoFocus={typed !== null} value={typed ?? value ?? ''} placeholder="owner/name or a GitHub address" aria-label="Repository" spellCheck={false}
          onChange={e => { setTyped(e.target.value); onChange(parseRepo(e.target.value)) }} />
        {!error && <button type="button" className="link-btn" onClick={() => { setTyped(null); onChange(null) }}>Choose from your repos</button>}
        {error && <p className="faint">Your repos couldn’t be listed: {error}</p>}
      </div>
    )
  }
  const options = (repos ?? []).map(r => ({ value: r.fullName, label: r.fullName, icon: r.private ? <Lock size={13} /> : <GitBranch size={13} />, description: used.includes(r.fullName.toLowerCase()) ? 'Already connected' : r.description?.slice(0, 80) || undefined, disabled: used.includes(r.fullName.toLowerCase()) }))
  return (
    <div className="repo-typed">
      <Dropdown value={value} options={value && !options.some(o => o.value === value) ? [{ value, label: value }, ...options] : options} onChange={onChange} searchable searchPlaceholder="Find a repo…"
        placeholder={repos ? 'Choose a repo' : 'Loading your repos…'} label="Repository" emptyText="No repo matches" />
      <button type="button" className="link-btn" onClick={() => setTyped('')}>It isn’t in the list</button>
    </div>
  )
}

export function NewProjectHost() {
  const { creating, importing, connecting } = useDialogs()
  return (
    <>
      {creating && <CreateDialog repo={creating.repo} />}
      {connecting && <ConnectDialog project={connecting} />}
      {importing && <ImportDialog {...importing} />}
    </>
  )
}

/** Reads the repo once, then offers its open issues as tasks. */
async function afterConnect(id: string) {
  const project = (await db.projects.get(id))!
  if (!project.repo) return
  const snap = await refreshRepo(project)
  const linked = new Set((await db.tasks.where('projectId').equals(id).toArray()).flatMap(t => t.links.filter(l => l.kind === 'issue').map(l => l.ref)))
  const issues = snap.issues.filter(i => i.state === 'open' && !linked.has(String(i.number)))
  if (issues.length) useDialogs.setState({ importing: { project, issues } })
}

function CreateDialog({ repo: given }: { repo?: string }) {
  const [where, setWhere] = useState<'existing' | 'new' | 'none'>('existing')
  const [repo, setRepo] = useState<string | null>(given ?? null)
  const [name, setName] = useState(given?.split('/')[1] ?? '')
  const [goal, setGoal] = useState('')
  const [key, setKey] = useState('')
  const [named, setNamed] = useState(false)
  const [busy, run] = useBusy()
  const close = () => useDialogs.setState({ creating: null })
  const slug = name.trim().toLowerCase().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const made = await act<Project>('project.create', { name: name.trim(), goal: goal.trim(), ...(key ? { key } : {}), repo: where === 'existing' ? repo : null }, { quiet: true })
      if (!made) return
      // The project exists from here on; a repo that can't be made or read is reported, not undone.
      close()
      navigate(projectHref(made))
      if (where === 'new') await repoAct('repo.create', { projectId: made.id, name: slug, private: true, description: goal.trim() })
      if (where !== 'none') await afterConnect(made.id)
    })
  }
  return (
    <Modal open onClose={close} size="l" title="New project" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || (where === 'existing' && !repo)}>Create project</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Code" variant="cards" columns={3} value={where} onChange={setWhere} options={[
          { value: 'existing', label: 'A repo I have', description: 'Issues, PRs and commits show up here' },
          { value: 'new', label: 'A new repo', description: 'Created private on GitHub' },
          { value: 'none', label: 'No repo yet', description: 'Connect one whenever you like' },
        ]} />
        {where === 'existing' && <Field label="Repository"><RepoPicker value={repo} onChange={r => { setRepo(r); if (r && !named) setName(r.split('/')[1]) }} /></Field>}
        <Field label="Name" required hint={where === 'new' && slug ? <>The repo will be called <strong>{slug}</strong>.</> : undefined}><Input value={name} autoFocus={where !== 'existing'} onChange={e => { setName(e.target.value); setNamed(true) }} /></Field>
        <Field label="Goal" hint="What is true when it has succeeded? Agents read this first."><Input value={goal} onChange={e => setGoal(e.target.value)} placeholder="One sentence" /></Field>
        <Field label="Key" hint="Starts every task’s number and branch, and can’t change later." className="half"><Input className="mono" value={key} placeholder={keyFromName(name || 'Project')} maxLength={5} onChange={e => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></Field>
      </div>
    </Modal>
  )
}

function ConnectDialog({ project }: { project: Project }) {
  const [where, setWhere] = useState<'existing' | 'new'>('existing')
  const [repo, setRepo] = useState<string | null>(null)
  const [name, setName] = useState(project.name.toLowerCase().replace(/[^\w.-]+/g, '-'))
  const [busy, run] = useBusy()
  const close = () => useDialogs.setState({ connecting: null })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const ok = where === 'existing' ? await act('project.update', { id: project.id, repo }) : await repoAct('repo.create', { projectId: project.id, name, private: true, description: project.goal })
      if (ok) { close(); await afterConnect(project.id) }
    })
  }
  return (
    <Modal open onClose={close} title={`Connect ${project.name} to GitHub`} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={where === 'existing' ? !repo : !name}>{where === 'existing' ? 'Connect repo' : 'Create repo'}</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Repo" hideLegend variant="cards" columns={2} value={where} onChange={setWhere} options={[{ value: 'existing', label: 'A repo I have' }, { value: 'new', label: 'A new private repo' }]} />
        {where === 'existing' ? <Field label="Repository"><RepoPicker value={repo} onChange={setRepo} /></Field>
          : <Field label="Repo name"><Input value={name} onChange={e => setName(e.target.value.replace(/[^\w.-]+/g, '-'))} /></Field>}
      </div>
    </Modal>
  )
}

/** Which of the repo's open issues become tasks. */
function ImportDialog({ project, issues }: { project: Project; issues: Issue[] }) {
  const [picked, setPicked] = useState(() => new Set(issues.map(i => i.number)))
  const [busy, run] = useBusy()
  const close = () => useDialogs.setState({ importing: null })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      await actMany('task.create', issues.filter(i => picked.has(i.number)).map(i => issueTask(project, i)), n => `Added ${plural(n, 'task')} from issues`)
      close()
    })
  }
  return (
    <Modal open onClose={close} title="Make tasks from open issues?" description={`${project.repo} has ${plural(issues.length, 'open issue')}. Each task stays linked to its issue and is done when the issue is closed.`} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Not now</Button><Button type="submit" variant="primary" loading={busy} disabled={!picked.size}>{picked.size ? `Add ${plural(picked.size, 'task')}` : 'Add tasks'}</Button></>}>
      <Checkbox checked={picked.size === issues.length} indeterminate={picked.size > 0 && picked.size < issues.length} label="All of them" onChange={all => setPicked(new Set(all ? issues.map(i => i.number) : []))} />
      <ScrollArea className="import-list" innerClassName="import-list-inner">
        {issues.map(i => <Checkbox key={i.number} checked={picked.has(i.number)} label={<><span className="key">#{i.number}</span> {i.title}</>}
          onChange={on => setPicked(s => { const n = new Set(s); if (on) n.add(i.number); else n.delete(i.number); return n })} />)}
      </ScrollArea>
    </Modal>
  )
}
export const issueTask = (project: Project, i: Issue) => ({
  projectId: project.id, title: i.title, description: i.body, labels: i.labels.map(l => l.name), links: [{ kind: 'issue', repo: project.repo, ref: String(i.number) }],
})
