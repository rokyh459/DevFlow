import { isOn } from '@devflow/core/modules/flags'
import React, { useState } from 'react'
import { CircleDashed, CircleDot, FolderPlus, Github, Lock } from 'lucide-react'
import { refreshRepo } from '@devflow/core/github/automation'
import type { Issue } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { db } from '@devflow/core/database/db'
import { act, actMany, repoAct, useBusy, useRecords } from '@devflow/kit/data/hooks'
import { plural, useAuth } from '@devflow/kit/data/format'
import { Button, Checkbox, Field, Fold, Input, RadioGroup, ScrollArea, WindowForm, openWindow } from '@devflow/ui'
import type { ProjectCode, ProjectCodeProps } from '@devflow/kit/registry/parts'
import { RepoField } from '@devflow/kit/forms/RepoField'

export const connectRepo = (project: Project) => { openWindow(close => <ConnectDialog project={project} close={close} />, { id: `connect:${project.id}`, icon: <Github size={16} /> }) }

/** Reads the repo once, then offers its open issues as tasks. */
async function afterConnect(id: string) {
  const project = (await db.projects.get(id))!
  if (!project.repo) return
  const snap = await refreshRepo(project)
  const linked = new Set((await db.tasks.where('projectId').equals(id).toArray()).flatMap(t => t.links.filter(l => l.kind === 'issue' && l.repo.toLowerCase() === project.repo!.toLowerCase()).map(l => l.ref)))
  const issues = snap.issues.filter(i => i.state === 'open' && !linked.has(String(i.number)))
  if (issues.length && isOn('tasks')) openWindow(close => <ImportDialog project={project} issues={issues} close={close} />, { id: `import:${id}`, icon: <CircleDot size={16} /> })
}

const useProjectRepos = () => useRecords('project')?.flatMap(p => (p.repo ? [p.repo.toLowerCase()] : [])) ?? []

/** Asked in the form of a new project. */
export function WhereTheCodeIs({ value: { where, repo }, slug, onChange }: ProjectCodeProps) {
  const used = useProjectRepos(), auth = useAuth()
  // The field that is closing stays what it was until it's gone.
  const [shown, setShown] = useState(where)
  if (where !== 'none' && where !== shown) setShown(where)
  return (
    <div className="where-code">
      <RadioGroup legend="Where’s the code?" variant="cards" columns={3} value={where} onChange={where => onChange({ where, repo })} options={[
        { value: 'existing', label: 'A repo I have', icon: <Github size={16} /> },
        { value: 'new', label: 'A new repo', icon: <FolderPlus size={16} /> },
        { value: 'none', label: 'No repo yet', icon: <CircleDashed size={16} /> },
      ]} />
      <Fold open={where !== 'none'}>
        <div className="where-repo">
          {shown === 'existing' ? <RepoField used={used} value={repo} onChange={repo => onChange({ where, repo })} />
            : shown === 'new' && (
              <Field label="Repository">
                <output className="control repo-preview">
                  <span className="repo-path">{auth?.login}/{slug ? <strong>{slug}</strong> : 'your-project'}</span>
                  <span className="repo-private"><Lock size={13} aria-hidden="true" />Private</span>
                </output>
              </Field>
            )}
        </div>
      </Fold>
    </div>
  )
}

/** The project exists from here on; a repo that can't be made or read is reported, not undone. */
export async function projectMade(project: Project, { where }: ProjectCode, slug: string) {
  if (where === 'new') await repoAct('repo.create', { projectId: project.id, name: slug, private: true, description: project.goal })
  if (where !== 'none') await afterConnect(project.id)
}

/** The project's first repo, or another in place of the one it has. */
function ConnectDialog({ project, close }: { project: Project; close: () => void }) {
  const used = useProjectRepos()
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
    <WindowForm title={project.repo ? 'Connect a different repo' : `Connect ${project.name} to GitHub`} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={where === 'existing' ? !repo : !name}>{where === 'existing' ? 'Connect repo' : 'Create repo'}</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Repo" hideLegend variant="cards" columns={2} value={where} onChange={setWhere} options={[{ value: 'existing', label: 'A repo I have' }, { value: 'new', label: 'A new private repo' }]} />
        {where === 'existing' ? <RepoField used={used} value={repo} onChange={setRepo} />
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
    <WindowForm title="Make tasks from open issues?" onSubmit={submit}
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
