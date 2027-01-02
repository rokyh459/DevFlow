import React, { useState } from 'react'
import { FolderPlus, } from 'lucide-react'
import { keyFromName } from '@devflow/core/model/ids'
import type { Project } from '@devflow/core/model/schemas'
import { Button, Field, Input, WindowForm, windowKind } from '@devflow/ui'
import { LogoField } from '@devflow/kit/forms/LogoField'
import { ProjectMark } from '@devflow/kit/forms/options'
import { act, projectHref, useBusy, } from '@devflow/kit/data/hooks'
import { navigate } from '@devflow/kit/routing/router'
import type { ProjectCode } from '@devflow/kit/registry/parts'
import { lazyOf, ready } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'

const icon = <FolderPlus size={16} />
export const newProject = () => void newProjectFrom()
const createWindow = windowKind('new-project', (repo: string | null) => ({ content: close => <CreateDialog repo={repo ?? undefined} close={close} />, id: `new-project:${repo ?? ''}`, icon }))
export const newProjectFrom = async (repo?: string) => { await ready([...every('projectCode'), ...every('projectFolder')]); createWindow(repo ?? null) }

function CreateDialog({ repo: given, close }: { repo?: string; close: () => void }) {
  const source = every('projectCode')[0], Ask = source && lazyOf(source.load)
  const place = every('projectFolder')[0], AskFolder = place && lazyOf(place.load)
  const [code, setCode] = useState<ProjectCode>({ where: source ? 'existing' : 'none', repo: given ?? null })
  const [name, setName] = useState(given?.split('/')[1] ?? '')
  const [goal, setGoal] = useState('')
  const [key, setKey] = useState('')
  const [logo, setLogo] = useState('')
  const [folder, setFolder] = useState('')
  const [wrong, setWrong] = useState('')
  const [named, setNamed] = useState(false)
  const [busy, run] = useBusy()
  const autoKey = keyFromName(name || 'Project')
  const slug = name.trim().toLowerCase().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const path = place ? folder.trim() : ''
      if (path) try { await place.check(path) } catch (e) { setWrong((e as Error).message); return }
      const made = await act('project.create', { name: name.trim(), goal: goal.trim(), logo: logo || null, ...(key ? { key } : {}), repo: code.where === 'existing' ? code.repo : null }, { quiet: true })
      if (!made) return
      close()
      navigate(projectHref(made))
      if (path) await place.link(made, path)
      await source?.made(made, code, slug)
    })
  }
  return (
    <WindowForm size="l" name={name} title="New project" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || (code.where === 'existing' && !code.repo)}>Create project</Button></>}>
      <div className="form-grid">
        {Ask && <React.Suspense fallback={null}><Ask value={code} slug={slug} onChange={c => { setCode(c); if (c.repo && !named) setName(c.repo.split('/')[1]) }} /></React.Suspense>}
        <div className="project-identity">
          <LogoField value={logo} onChange={setLogo} preview={<ProjectMark size="m" project={{ key: key || autoKey, color: null, logo }} />} />
          <Field label="Name" required><Input value={name} placeholder="What you call it" onChange={e => { setName(e.target.value); setNamed(true) }} /></Field>
          <Field label="Key" info={<>Tasks become {key || autoKey}-1. It can’t change later.</>}><Input className="mono" value={key} placeholder={autoKey} maxLength={5} onChange={e => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></Field>
        </div>
        <Field label="Goal" info="Agents read this first."><Input value={goal} onChange={e => setGoal(e.target.value)} placeholder="What should it achieve?" /></Field>
        {AskFolder && <React.Suspense fallback={null}><AskFolder value={folder} error={wrong || undefined} onChange={path => { setFolder(path); setWrong('') }} /></React.Suspense>}
      </div>
    </WindowForm>
  )
}
