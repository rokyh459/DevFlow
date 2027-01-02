import { useMemo, useState } from 'react'
import { FileInput, FileOutput, Plus } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import type { Kind } from '@devflow/core/secrets/entry'
import { KIND, OF_PROJECT } from '@devflow/core/secrets/kinds'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { Button, Card, CardHeader, EmptyState, Ghost, Menu, SearchField } from '@devflow/ui'
import { Closed, LateOnes } from '../Closed'
import { useGate, usePasswords, type Item, type PasswordData } from '../data'
import { openEntry } from '../EntryForm'
import { KIND_ICON } from '../kinds'
import { wordsOf } from '../List'
import { openUnlock } from '../Locked'
import { Begin, openSetUp } from '../SetUp'
import { AgentsSwitch } from './Agents'
import { ComingUp } from './ComingUp'
import { ofProject } from './data'
import { Elsewhere } from './Elsewhere'
import { openEnvIn } from './EnvIn'
import { openEnvOut } from './EnvOut'
import { Groups, SetCount } from './Groups'
import { Costs } from './Service'
import '../passwords.css'

/** Under what runs there: what the chosen environment of a project needs to run, and where it comes from. Only this part is locked with Passwords. */
export function ProjectCredentials({ project, env }: { project: Project; env: string }) {
  const gate = useGate(), data = usePasswords()
  // Another page may have it open, and says so in a moment: most often none has, so it is locked until then.
  useHoldSnapshot(gate === 'loading')
  // What is in it is private, and not in the picture a reload starts with. That there is a card, and whether it is locked, is.
  return <section className="pw">{gate === 'open' ? <Ghost on={!data}>
    {data ? <Credentials data={data} project={project} envId={env} /> : <Card className="deploy-side"><CardHeader title="Credentials" /></Card>}</Ghost>
    : <Card className="deploy-side"><CardHeader title="Credentials" />
      {gate === 'new' ? <EmptyState art="locked" title="No credentials yet" actions={<Begin quiet onReady={openSetUp} />} />
        : <EmptyState art="locked" title="Locked" actions={<Button onClick={openUnlock}>Unlock</Button>} />}</Card>}</section>
}

/** From how many on they can be searched. */
const MANY = 8

function Credentials({ data, project, envId }: { data: PasswordData; project: Project; envId: string }) {
  const all = useMemo(() => ofProject(data, project.id), [data, project.id]), env = all.envs.find(e => e.id === envId) ?? all.envs[0]
  const isHere = (i: Item) => all.where.get(i.id)!.some(e => e.id === env.id), many = all.all.length >= MANY
  const [text, setText] = useState(''), words = many ? text.trim().toLowerCase().split(/\s+/).filter(Boolean) : []
  const match = all.all.filter(i => words.every(w => wordsOf(i).includes(w))), found = match.filter(isHere)
  // A key is where it gets a value. Anything else starts in the environment that is on screen.
  const add = (kind: Kind) => openEntry(undefined, { kind, fields: KIND[kind].envs || all.envs.length < 2 ? {} : { environment: env.id } }, project.id)
  return (
    <>
      <div className="pw" data-private><Closed closed={data.closed} /><LateOnes late={data.late} /></div>
      <Card className="deploy-side">
        <CardHeader title="Credentials" actions={<>
          <span className="pw-facts" data-private><Costs services={all.services.filter(isHere)} /><SetCount items={all.keys.filter(isHere)} env={env} /></span>
          {many && <span className="pw-find" data-private><SearchField size="s" value={text} onChange={setText} placeholder="Find…"
            aria-label="Find a credential" /></span>}
          <Menu label=".env" placement="bottom-end" onPick={v => (v === 'in' ? openEnvIn : openEnvOut)(project.id, env.id)} trigger={p => <Button size="s" variant="quiet" {...p}>.env</Button>}
            items={[{ value: 'in', label: 'Import', icon: <FileInput size={14} /> }, { value: 'out', label: 'Export', icon: <FileOutput size={14} />, disabled: !all.keys.length }]} />
          <Menu label="Kind" placement="bottom-end" onPick={add} trigger={p => <Button size="s" icon={<Plus size={14} />} {...p}>Add</Button>}
            items={OF_PROJECT.map(value => { const Icon = KIND_ICON[value]; return { value, label: KIND[value].label, icon: <Icon size={14} /> } })} /></>} />
        <div className="pw-side" data-private>
          {found.length > 0 && <Groups items={found} env={env} all={all} />}
          {!found.length && (words.length ? !match.length && <EmptyState art="search" title={`Nothing found for “${text.trim()}”`}
            actions={<Button size="s" onClick={() => setText('')}>Show all</Button>} />
            : <EmptyState art="locked" title={all.all.length ? `No credentials in ${env.name} yet` : 'No credentials yet'} />)}
          <Elsewhere key={env.id} items={match.filter(i => !isHere(i))} env={env} all={all} searched={words.length > 0} />
          <AgentsSwitch data={data} projectId={project.id} />
        </div>
      </Card>
      {!words.length && <div className="pw" data-private><ComingUp items={found} env={env.id} /></div>}
    </>
  )
}
