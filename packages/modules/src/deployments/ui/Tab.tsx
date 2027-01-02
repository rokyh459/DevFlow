import { CircleX, Pencil, Plus, Rocket, Server, Unplug } from 'lucide-react'
import { checkText } from '@devflow/core/deployments/check'
import { failedOf } from '@devflow/core/deployments/history'
import { envFor } from '@devflow/core/deployments/places'
import { environmentsOf, type Env } from '@devflow/core/model/environments'
import type { Project } from '@devflow/core/model/schemas'
import { ago } from '@devflow/kit/data/format'
import { ListCard, ListItem } from '@devflow/kit/layout/lists'
import { openEnvironments } from '@devflow/kit/projects/Environments'
import { Slot } from '@devflow/kit/registry/slots'
import { setParam, useRoute } from '@devflow/kit/routing/router'
import { Button, Card, EmptyState, Ghost, Menu, readSeen } from '@devflow/ui'
import { NOTHING, seenKey, useChecks, useDeployments, type Deployments } from './data'
import { deployForm, fromGitHub, placeForm } from './forms'
import { EnvCards } from './EnvCards'
import { History } from './History'
import { PlaceCard } from './PlaceCard'
import './deployments.css'

/** #/projects/<id>/deployments: where the project runs, by environment. */
export function DeploymentsTab({ project }: { project: Project }) {
  const data = useDeployments(project)
  return <Ghost on={!data}><Shown project={project} data={data ?? readSeen(seenKey(project.id), NOTHING)} /></Ghost>
}

function Shown({ project, data }: { project: Project; data: Deployments }) {
  const asked = useRoute().params.get('env'), envs = environmentsOf(project), onGitHub = [...new Set([data.github, ...Object.values(data.github?.others ?? {})].flatMap(r => r?.environments ?? []))]
  // Without a choice, where something runs: Production before the others.
  const used = envs.filter(e => data.places.some(p => p.environment === e.id)), env = envs.find(e => e.id === asked) ?? used.at(-1) ?? envs.at(-1)!
  const places = data.places.filter(p => p.environment === env.id), history = data.history.filter(p => p.place.environment === env.id)
  const addPlace = () => placeForm(project, onGitHub, { environment: env.id })
  const checks = useChecks(places), down = places.flatMap(p => { const c = checks.of(p); return c && !c.ok ? [{ p, c }] : [] })
  const addDeploy = () => deployForm(project, [...places, ...data.places.filter(p => p.environment !== env.id)])
  const failed = places.flatMap(p => failedOf(history, p.id) ?? [])
  return (
    <div className="stack">
      <EnvCards envs={envs} env={env} data={data} checkOf={checks.of} onChange={id => setParam('env', id)} />
      <div className="toolbar deploy-bar">
        <h2>{env.name}</h2>
        <Button size="s" variant="quiet" icon={<Pencil size={14} />} aria-label="Edit the environments" onClick={() => openEnvironments(project)}>Environments</Button>
        {places.length > 0 && <Menu label="Add" placement="bottom-end" onPick={v => (v === 'place' ? addPlace() : addDeploy())}
          items={[{ value: 'place', label: 'Place', icon: <Server size={14} /> }, { value: 'deploy', label: 'Deploy', icon: <Rocket size={14} /> }]}
          trigger={p => <Button size="s" variant="primary" icon={<Plus size={14} />} {...p}>Add</Button>} />}
      </div>
      {data.github?.error && <p className="notice amber">GitHub couldn’t be read: {data.github.error}</p>}
      {failed.length + down.length > 0 && <ListCard title="Needs attention">{down.map(({ p, c }) => (
        <ListItem key={p.id} sign={<Unplug size={16} />} tone="red" title={`${p.name} doesn’t answer`} sub={checkText(c)} end={ago(c.since)} label={`Open ${p.name}`} to={p.url} />
      ))}{failed.map(p => (
        <ListItem key={p.id} sign={<CircleX size={16} />} tone="red" title={`The last deploy of ${p.place.name} failed`} sub={p.version}
          end={ago(p.at)} label={`Open ${p.version}`} to={p.url || undefined} />
      ))}</ListCard>}
      {places.length > 0 ? <div className="home-grid deploy-grid">
        <div className="stack"><div className="deploy-places">{places.map(p => <PlaceCard key={p.id} project={project} place={p} history={history} onGitHub={onGitHub}
          check={checks.of(p)} onAsk={checks.ask(p)} />)}</div></div>
        <div className="stack">{history.length > 0 && <History key={env.id} project={project} places={places} all={data.places} history={history} />}</div>
      </div> : <Nothing project={project} data={data} env={env} onAdd={addPlace} />}
      <Slot name="deployment" project={project} env={env.id} />
    </div>
  )
}

/** The repo's environments that nothing here is of yet are offered as they are, those that are of another one there. */
function Nothing({ project, data, env, onAdd }: { project: Project; data: Deployments; env: Env; onAdd: () => void }) {
  const envs = environmentsOf(project), isOf = (name: string) => (envFor(name, envs)?.id ?? env.id) === env.id
  const offered = (data.github?.environments ?? []).filter(e => isOf(e) && !data.places.some(p => p.github === e && !p.repo))
  return (
    <Card className="home-list deploy-none">
      <EmptyState art="offline" compact title={`Nothing runs in ${env.name} yet`} actions={<Button variant="primary" icon={<Plus size={14} />} onClick={onAdd}>Add a place</Button>} />
      {offered.length > 0 && <div className="rows">{offered.map(name => {
        const last = data.github?.items[name]?.[0]
        return <ListItem key={name} sign={<Rocket size={16} />} title={name} sub={['On GitHub', last?.version, last && ago(last.at)].filter(Boolean).join(' · ')} label={`Add ${name}`}
          end="Add" onOpen={() => placeForm(project, data.github!.environments, fromGitHub(project, name, last))} />
      })}</div>}</Card>
  )
}
