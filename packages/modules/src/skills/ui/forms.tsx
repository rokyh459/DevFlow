import React, { useState } from 'react'
import { BookPlus, FilePlus2, GraduationCap, Pencil } from 'lucide-react'
import { loadLibraries, loadLibrary, type Library, type Skill } from '@devflow/core/skills/library'
import { connectedRepos } from '@devflow/core/skills/prefs'
import { SKILL_NAME } from '@devflow/core/skills/layout'
import { Button, Dropdown, Field, Input, TextArea, WindowForm, openWindow } from '@devflow/ui'
import { act, repoAct } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import { navigate, setParam } from '@devflow/kit/routing/router'
import { RepoField } from '@devflow/kit/forms/RepoField'
import { copiesOf, readAgain, skillPath, useBranches, type ProjectCopies } from './shared'
import type { Project } from '@devflow/core/model/schemas'

/** A form's own sending: busy while it runs, and what went wrong said in the form, which stays open. */
function useSend(close: () => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const send = (run: () => Promise<string | void>) => async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { const wrong = await run(); if (wrong) setError(wrong); else close() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return { busy, send, notice: error && <p className="notice red" role="alert">{error}</p> }
}

export const connectSkills = (used: string[]) => { openWindow(close => <Connect used={used} close={close} />, { id: 'skills:connect', icon: <GraduationCap size={16} /> }) }
function Connect({ used, close }: { used: string[]; close: () => void }) {
  const [repo, setRepo] = useState<string | null>(null), [branch, setBranch] = useState<string | null>(null), branches = useBranches(repo)
  const { busy, send, notice } = useSend(close)
  return (
    <WindowForm title="Connect a skills repo" onSubmit={send(async () => {
      const library = await loadLibrary(repo!, branch)
      // An empty one of one's own is a place for the first skill; anybody else's is a mistake.
      if (!library.skills.length && (!library.canPush || library.problems.length)) return `No SKILL.md found in ${library.repo}.`
      await act('skills.connect', { repo: library.repo, branch }, { throws: true, quiet: true })
    })} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!repo} loading={busy}>Connect</Button></>}>
      <div className="form-grid">
        <RepoField used={used} value={repo} onChange={r => { setRepo(r); setBranch(null) }} />
        <Field label="Branch" hint="You can switch it later."><Dropdown label="Branch" value={branch} onChange={setBranch} allowEmpty="The default branch" disabled={!repo} searchable={(branches?.length ?? 0) > 8} options={(branches ?? []).map(b => ({ value: b, label: b }))} /></Field>
        <p className="field-hint">Agents follow skills, so connect only repos you trust.</p>
        {notice}
      </div>
    </WindowForm>
  )
}

export const addToProject = (library: Library, skill: Skill, projects: Project[], copies: ProjectCopies[] | undefined, pull: Asked) => {
  openWindow(close => <AddTo library={library} skill={skill} projects={projects} copies={copies} pull={pull} close={close} />, { id: `skills:add:${library.repo}:${skill.name}`, icon: <BookPlus size={16} /> })
}
/** The pull request that brings a skill to a project and isn't merged yet. */
type Asked = (project: Project, skill: string) => { number: number } | undefined
function AddTo({ library, skill, projects, copies, pull, close }: { library: Library; skill: Skill; projects: Project[]; copies: ProjectCopies[] | undefined; pull: Asked; close: () => void }) {
  const has = new Set(copiesOf(copies, library.repo, skill.name).map(c => c.project.id)), taken = (p: Project) => { const pr = pull(p, skill.name); return has.has(p.id) ? 'Has it already' : pr && `PR #${pr.number} is open` }, free = projects.filter(p => !taken(p))
  const [id, setId] = useState<string | null>(free.length === 1 ? free[0].id : null), repo = projects.find(p => p.id === id)?.repo
  const { busy, send, notice } = useSend(close)
  return (
    <WindowForm title={`Add ${skill.name} to a project`} onSubmit={send(async () => { if (!(await repoAct('skill.add', { projectId: id, skills: [`${library.repo}:${skill.name}`] }))) return 'It wasn’t added.'; readAgain() })}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!id} loading={busy}>Open a pull request</Button></>}>
      <div className="form-grid">
        <Field label="Project" required><Dropdown label="Project" value={id} onChange={setId} placeholder={projects.length ? 'Choose a project' : 'No project has a GitHub repo yet'} disabled={!projects.length}
          options={projects.map(p => ({ value: p.id, label: p.name, description: taken(p) ?? p.repo!, disabled: !!taken(p) }))} /></Field>
        <p className="field-hint">{repo ? `Opens a pull request in ${repo}.` : 'Opens a pull request in the project’s repo.'}</p>
        {notice}
      </div>
    </WindowForm>
  )
}

/** Asked for from anywhere: into a connected repo this account can change, or connect one first. */
export async function addSkill() {
  const used = (await connectedRepos()).map(r => r.fullName.toLowerCase())
  if (!used.length) return connectSkills(used)
  const mine = (await loadLibraries()).libraries.filter(l => l.canPush)
  if (mine.length) newSkill(mine)
  else useUi.getState().toast({ text: 'Your account can’t add skills to the connected repos.', action: { label: 'Connect another', run: () => connectSkills(used) } })
}
export const newSkill = (libraries: Library[]) => { openWindow(close => <NewSkill libraries={libraries} close={close} />, { id: 'skills:new', icon: <GraduationCap size={16} /> }) }
function NewSkill({ libraries, close }: { libraries: Library[]; close: () => void }) {
  const [repo, setRepo] = useState<string | null>(libraries[0]?.repo ?? null), [name, setName] = useState(''), [description, setDescription] = useState(''), [body, setBody] = useState('')
  const { busy, send, notice } = useSend(close)
  const bad = !!name && !SKILL_NAME.test(name)
  return (
    <WindowForm size="l" title="New skill" name={name} onSubmit={send(async () => { if (!(await repoAct('skill.create', { repo, name, description, body }))) return 'It wasn’t created.'; readAgain(); navigate(skillPath(repo!, name)) })}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!repo || !name || bad || !description.trim()} loading={busy}>Create and commit</Button></>}>
      <div className="form-grid">
        <Field label="Name" required className="half" hint={bad ? 'Letters, digits, - _ and . only.' : 'Also the name of its folder.'}><Input autoFocus className="mono" value={name} onChange={e => setName(e.target.value.trim())} placeholder="release-notes" spellCheck={false} /></Field>
        <Field label="Repo" required className="half"><Dropdown label="Repo" value={repo} onChange={setRepo} options={libraries.map(l => ({ value: l.repo, label: l.repo }))} /></Field>
        <Field label="Description" required hint="What it does, then “Use when …”."><TextArea rows={3} maxLength={1024} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <Field label="Instructions" hint="Optional"><TextArea className="gh-editor mono" rows={12} spellCheck={false} value={body} onChange={e => setBody(e.target.value)} placeholder={'# Release notes\n\n## Steps\n\n1. '} /></Field>
        {notice}
      </div>
    </WindowForm>
  )
}

export interface OpenFile { path: string; sha: string; text: string }
export const editSkillFile = (library: Library, skill: Skill, file: OpenFile | null) => {
  openWindow(close => <EditFile library={library} skill={skill} file={file} close={close} />, { id: `skills:edit:${library.repo}:${skill.name}:${file?.path ?? ''}`, icon: file ? <Pencil size={16} /> : <FilePlus2 size={16} /> })
}
function EditFile({ library, skill, file, close }: { library: Library; skill: Skill; file: OpenFile | null; close: () => void }) {
  const [path, setPath] = useState(file?.path ?? ''), [text, setText] = useState(file?.text ?? ''), [message, setMessage] = useState('')
  const { busy, send, notice } = useSend(close), said = file ? `update the ${skill.name} skill` : `add ${path || 'a file'} to the ${skill.name} skill`
  return (
    <WindowForm size="l" title={file ? `Edit ${file.path}` : `New file in ${skill.name}`} name={path} onSubmit={send(async () => {
      const content = !text || text.endsWith('\n') ? text : `${text}\n`
      if (!(await repoAct('skill.edit', { repo: library.repo, skill: skill.name, message: message.trim() || said, files: [{ path: path.trim(), content, was: file?.sha ?? null }] }))) return 'It wasn’t saved. Try again.'
      readAgain(); setParam('file', path.trim() === 'SKILL.md' ? null : path.trim())
    })} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!path.trim() || (!!file && text === file.text)} loading={busy}>Commit to {library.branch}</Button></>}>
      <div className="form-grid">
        {!file && <Field label="File" required><Input autoFocus className="mono" value={path} onChange={e => setPath(e.target.value)} placeholder="references/example.md" spellCheck={false} /></Field>}
        <Field label="Text"><TextArea className="gh-editor mono" rows={20} autoFocus={!!file} spellCheck={false} value={text} onChange={e => setText(e.target.value)} /></Field>
        <Field label="Commit message" hint={`Empty: “${said}”.`}><Input value={message} onChange={e => setMessage(e.target.value)} placeholder={said} /></Field>
        <p className="field-hint">Copies in projects don’t change.</p>
        {notice}
      </div>
    </WindowForm>
  )
}
