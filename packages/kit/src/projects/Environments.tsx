import React, { useEffect, useState } from 'react'
import { ListTree, Plus, X } from 'lucide-react'
import { environmentsOf, MOST_ENVS, type Env } from '@devflow/core/model/environments'
import { newId } from '@devflow/core/model/ids'
import type { Project } from '@devflow/core/model/schemas'
import { Button, Field, IconButton, Input, openWindow, WindowForm } from '@devflow/ui'
import { act } from '../data/hooks'
import { every } from '../registry/registry'
import './environments.css'

/** Where a project runs. Its places and its credentials go by the same list. */
export const openEnvironments = (project: Project) =>
  openWindow(close => <Environments project={project} close={close} />, { id: `environments:${project.id}`, icon: <ListTree size={16} /> })

function Environments({ project, close }: { project: Project; close: () => void }) {
  const [list, setList] = useState<Env[]>(() => [...environmentsOf(project)]), [busy, setBusy] = useState(false), names = list.filter(e => e.name.trim())
  // What is in use can't go. What nobody can say yet can: it is kept aside until they can.
  const [uses, setUses] = useState<(string[] | 'unknown')[] | null>(null), [before] = useState(list)
  useEffect(() => { void Promise.all(every('environmentUse').map(u => u.used(project.id))).then(setUses) }, [project.id])
  const used = new Set(uses?.flatMap(u => (u === 'unknown' ? [] : u)))
  const aside = () => {
    const gone = uses?.includes('unknown') ? before.filter(e => !names.some(n => n.id === e.id)) : []
    return [...project.environments?.filter(e => e.removed) ?? [], ...gone.map(e => ({ ...e, removed: true as const }))]
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    if (await act('project.environments', { id: project.id, environments: [...names, ...aside()].slice(0, MOST_ENVS * 2) }, { quiet: true })) close()
    else setBusy(false)
  }
  return (
    <WindowForm title="Environments" onSubmit={e => void save(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={!names.length}>Save</Button></>}>
      {list.map((env, i) => (
        <div key={env.id} className="env-row"><Field label={`Environment ${i + 1}`}><Input maxLength={40} value={env.name}
          onChange={e => setList(list.map(x => (x.id === env.id ? { ...x, name: e.target.value } : x)))} /></Field>
          {used.has(env.id) ? <span className="env-used">In use</span>
            : <IconButton label={`Remove ${env.name}`} disabled={!uses || list.length < 2} onClick={() => setList(list.filter(x => x.id !== env.id))}><X size={14} /></IconButton>}</div>
      ))}
      {list.length < MOST_ENVS && <div><Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => setList([...list, { id: newId(), name: '' }])}>Add one</Button></div>}
    </WindowForm>
  )
}
