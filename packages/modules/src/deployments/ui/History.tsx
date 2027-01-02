import { useState } from 'react'
import { Ban, CircleCheck, CircleX, LoaderCircle, Pencil, Trash2 } from 'lucide-react'
import type { DeployResult } from '@devflow/core/deployments/github'
import type { Past } from '@devflow/core/deployments/history'
import type { Place, Project } from '@devflow/core/model/schemas'
import { ago, personOf, useAccount } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { ListCard, ListItem } from '@devflow/kit/layout/lists'
import { Dropdown, IconButton } from '@devflow/ui'
import { deployForm } from './forms'

const SAYS: Record<DeployResult, { label: string; icon: React.ReactNode; tone?: 'red' | 'amber' }> = {
  succeeded: { label: 'Succeeded', icon: <CircleCheck size={16} /> }, failed: { label: 'Failed', icon: <CircleX size={16} />, tone: 'red' },
  running: { label: 'Running', icon: <LoaderCircle size={16} className="spin" />, tone: 'amber' }, cancelled: { label: 'Removed', icon: <Ban size={16} /> },
}

/** What was deployed in this environment, from GitHub and written down here. */
export function History({ project, places, all, history }: { project: Project; places: Place[]; /** Of every environment: a deploy may move. */ all: Place[]; history: Past[] }) {
  const [picked, setPicked] = useState<string | null>(null), one = places.some(p => p.id === picked) ? picked : null, me = useAccount()?.name
  const shown = one ? history.filter(p => p.place.id === one) : history
  return (
    <ListCard title="History" noun={['deploy', 'deploys']} actions={places.length > 1 && <Dropdown size="s" label="Place" value={one} allowEmpty="Everything" onChange={setPicked}
      options={places.map(p => ({ value: p.id, label: p.name }))} />}>
      {shown.map(p => {
        const says = SAYS[p.result], own = p.own, who = own ? personOf(own.createdBy, me) : p.who
        return <ListItem key={p.id} sign={says.icon} tone={says.tone} title={p.version} label={`${p.version}, ${says.label}`} to={p.url || undefined}
          sub={[says.label, places.length > 1 && !one && p.place.name, p.branch, who, p.note].filter(Boolean).join(' · ')}
          end={<>{own && <span className="row-actions"><IconButton small label={`Edit ${p.version}`} onClick={() => deployForm(project, all, own)}><Pencil size={14} /></IconButton>
            <IconButton small label={`Move ${p.version} to Trash`} onClick={() => void act('deploy.delete', { id: own.id })}><Trash2 size={14} /></IconButton></span>}{ago(p.at)}</>} />
      })}
    </ListCard>
  )
}
