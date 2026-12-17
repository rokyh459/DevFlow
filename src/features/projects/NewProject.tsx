import React, { useEffect, useState } from 'react'
import { CircleDashed, CircleDot, FolderPlus, GitBranch, Github, Lock } from 'lucide-react'
import { github, parseRepo } from '../../core/github/client'
import { refreshRepo } from '../../core/github/automation'
import { db } from '../../database/db'
import { keyFromName } from '../../core/model/ids'
import type { Project } from '../../core/model/schemas'
import type { Issue } from '../../core/github/repo'
import { Button, Checkbox, Dropdown, Field, Input, RadioGroup, ScrollArea, WindowForm, openWindow, windowKind } from '../../ui'
import { act, actMany, projectHref, repoAct, useBusy, useRecords } from '../../app/hooks'
import { plural, useAuth } from '../../app/format'
import { navigate } from '../../app/router'

const icon = <FolderPlus size={16} />
export const newProject = () => newProjectFrom()
const createWindow = windowKind('new-project', (repo: string | null) => ({ content: close => <CreateDialog repo={repo ?? undefined} close={close} />, id: `new-project:${repo ?? ''}`, icon }))
export const newProjectFrom = (repo?: string) => { createWindow(repo ?? null) }
export const connectRepo = (project: Project) => { openWindow(close => <ConnectDialog project={project} close={close} />, { id: `connect:${project.id}`, icon: <Github size={16} /> }) }

type RepoItem = Awaited<ReturnType<Awaited<ReturnType<typeof github>>['listRepos']>>[number]

/** Your repos, most recently pushed first; or type any owner/name. */
function RepoField({ value, onChange }: { value: string | null; onChange: (repo: string | null) => void }) {
  const [repos, setRepos] = useState<RepoItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const used = useRecords('project')?.map(p => p.repo?.toLowerCase()) ?? []
  useEffect(() => { github().then(g => g.listRepos()).then(setRepos, e => setError((e as Error).message)) }, [])
  if (typed !== null || error) {
    return (
      <Field label="Repository" required hint={error ? `Your repos couldn’t be listed: ${error}` : undefined}
        aside={!error && <button type="button" className="link-btn" onClick={() => { setTyped(null); onChange(null) }}>Choose from your repos</button>}>
        <Input autoFocus={typed !== null} value={typed ?? value ?? ''} placeholder="owner/name or a GitHub address" spellCheck={false}
          onChange={e => { setTyped(e.target.value); onChange(parseRepo(e.target.value)) }} />
      </Field>
    )
  }
  const options = (repos ?? []).map(r => ({ value: r.fullName, label: r.fullName, icon: r.private ? <Lock size={13} /> : <GitBranch size={13} />, description: used.includes(r.fullName.toLowerCase()) ? 'Already connected' : r.description?.slice(0, 80) || undefined, disabled: used.includes(r.fullName.toLowerCase()) }))
  return (
    <Field label="Repository" required aside={<button type="button" className="link-btn" onClick={() => setTyped('')}>Not in the list?</button>}>
      <Dropdown value={value} options={value && !options.some(o => o.value === value) ? [{ value, label: value }, ...options] : options} onChange={onChange} searchable searchPlaceholder="Find a repo…"
        placeholder={repos ? 'Choose a repo' : 'Loading your repos…'} label="Repository" emptyText={repos ? 'No repo matches' : 'Loading your repos…'} />
    </Field>
  )
}

/** Reads the repo once, then offers its open issues as tasks. */
async function afterConnect(id: string) {
  const project = (await db.projects.get(id))!
  if (!project.repo) return
  const snap = await refreshRepo(project)
  const linked = new Set((await db.tasks.where('projectId').equals(id).toArray()).flatMap(t => t.links.filter(l => l.kind === 'issue').map(l => l.ref)))
  const issues = snap.issues.filter(i => i.state === 'open' && !linked.has(String(i.number)))
  if (issues.length) openWindow(close => <ImportDialog project={project} issues={issues} close={close} />, { id: `import:${id}`, icon: <CircleDot size={16} /> })
}

function CreateDialog({ repo: given, close }: { repo?: string; close: () => void }) {
  const [where, setWhere] = useState<'existing' | 'new' | 'none'>('existing')
  const [repo, setRepo] = useState<string | null>(given ?? null)
  const [name, setName] = useState(given?.split('/')[1] ?? '')
  const [goal, setGoal] = useState('')
  const [key, setKey] = useState('')
  const [named, setNamed] = useState(false)
  const [busy, run] = useBusy()
  const auth = useAuth()
  const autoKey = keyFromName(name || 'Project')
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
    <WindowForm size="l" name={name} title="New project" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || (where === 'existing' && !repo)}>Create project</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Where’s the code?" variant="cards" columns={3} value={where} onChange={setWhere} options={[
          { value: 'existing', label: 'A repo I have', description: 'Pick it from GitHub', icon: <Github size={16} /> },
          { value: 'new', label: 'A new repo', description: 'Made for you, private', icon: <FolderPlus size={16} /> },
          { value: 'none', label: 'No repo yet', description: 'Connect one later', icon: <CircleDashed size={16} /> },
        ]} />
        {/* Always one row here, the same height for each choice, so the dialog doesn't jump when it changes. */}
        {where === 'existing' ? <RepoField value={repo} onChange={r => { setRepo(r); if (r && !named) setName(r.split('/')[1]) }} />
          : where === 'new' ? (
            <Field label="Repository">
              <output className="control repo-preview">
                <span className="repo-path">{auth?.login}/{slug ? <strong>{slug}</strong> : 'your-project'}</span>
                <span className="repo-private"><Lock size={13} aria-hidden="true" />Private</span>
              </output>
            </Field>
          ) : <p className="repo-none">Tasks, notes and docs all work without one. Issues and pull requests appear once you connect a repo.</p>}
        <div className="project-identity">
          <Field label="Name" required><Input value={name} placeholder="What you call it" onChange={e => { setName(e.target.value); setNamed(true) }} /></Field>
          <Field label="Key" info={<>Tasks become {key || autoKey}-1. It can’t change later.</>}><Input className="mono" value={key} placeholder={autoKey} maxLength={5} onChange={e => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></Field>
        </div>
        <Field label="Goal" info="Agents read this first."><Input value={goal} onChange={e => setGoal(e.target.value)} placeholder="In one sentence, what is true when it has succeeded?" /></Field>
      </div>
    </WindowForm>
  )
}

function ConnectDialog({ project, close }: { project: Project; close: () => void }) {
  const [where, setWhere] = useState<'existing' | 'new'>('existing')
  const [repo, setRepo] = useState<string | null>(null)
  const [name, setName] = useState(project.name.toLowerCase().replace(/[^\w.-]+/g, '-'))
  const [busy, run] = useBusy()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const ok = where === 'existing' ? await act('project.update', { id: project.id, repo }) : await repoAct('repo.create', { projectId: project.id, name, private: true, description: project.goal })
      if (ok) { close(); await afterConnect(project.id) }
    })
  }
  return (
    <WindowForm title={`Connect ${project.name} to GitHub`} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={where === 'existing' ? !repo : !name}>{where === 'existing' ? 'Connect repo' : 'Create repo'}</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Repo" hideLegend variant="cards" columns={2} value={where} onChange={setWhere} options={[{ value: 'existing', label: 'A repo I have' }, { value: 'new', label: 'A new private repo' }]} />
        {where === 'existing' ? <RepoField value={repo} onChange={setRepo} />
          : <Field label="Repo name"><Input value={name} onChange={e => setName(e.target.value.replace(/[^\w.-]+/g, '-'))} /></Field>}
      </div>
    </WindowForm>
  )
}

/** Which of the repo's open issues become tasks. */
function ImportDialog({ project, issues, close }: { project: Project; issues: Issue[]; close: () => void }) {
  const [picked, setPicked] = useState(() => new Set(issues.map(i => i.number)))
  const [busy, run] = useBusy()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      await actMany('task.create', issues.filter(i => picked.has(i.number)).map(i => issueTask(project, i)), n => `Added ${plural(n, 'task')} from issues`)
      close()
    })
  }
  return (
    <WindowForm title="Make tasks from open issues?" description={`${project.repo} has ${plural(issues.length, 'open issue')}. Each task stays linked to its issue and is done when the issue is closed.`} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Not now</Button><Button type="submit" variant="primary" loading={busy} disabled={!picked.size}>{picked.size ? `Add ${plural(picked.size, 'task')}` : 'Add tasks'}</Button></>}>
      <Checkbox checked={picked.size === issues.length} indeterminate={picked.size > 0 && picked.size < issues.length} label="All of them" onChange={all => setPicked(new Set(all ? issues.map(i => i.number) : []))} />
      <ScrollArea className="import-list" innerClassName="import-list-inner">
        {issues.map(i => <Checkbox key={i.number} checked={picked.has(i.number)} label={<><span className="key">#{i.number}</span> {i.title}</>}
          onChange={on => setPicked(s => { const n = new Set(s); if (on) n.add(i.number); else n.delete(i.number); return n })} />)}
      </ScrollArea>
    </WindowForm>
  )
}
export const issueTask = (project: Project, i: Issue) => ({
  projectId: project.id, title: i.title, description: i.body, labels: i.labels.map(l => l.name), links: [{ kind: 'issue', repo: project.repo, ref: String(i.number) }],
})
