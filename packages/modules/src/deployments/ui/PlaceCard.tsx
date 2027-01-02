import { Copy, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { checkText, type Check } from '@devflow/core/deployments/check'
import { failedOf, liveOf, type Past } from '@devflow/core/deployments/history'
import type { Place, Project } from '@devflow/core/model/schemas'
import { ago } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { Markdown } from '@devflow/ui/Markdown'
import { Button, Card, CardHeader, Fold, FoldToggle, IconButton, Menu, Pill, useFolded } from '@devflow/ui'
import { placeForm } from './forms'

/** One thing that runs in the environment: where, from which branch, and what is live. */
export function PlaceCard({ project, place, history, onGitHub, check, onAsk }: {
  project: Project; place: Place; history: Past[]; onGitHub: readonly string[]; check?: Check
  /** Lets DevFlow ask this address, when it may not yet. */
  onAsk?: () => void
}) {
  const live = liveOf(history, place.id), failed = failedOf(history, place.id), [open, toggle] = useFolded(`deploy-how:${place.id}`, false)
  const edit = () => placeForm(project, onGitHub, place)
  return (
    <Card className="deploy-place" data-testid="place">
      <CardHeader title={place.name} actions={<>
        {check && <Pill tone={check.ok ? 'green' : 'red'}>{checkText(check)}</Pill>}
        {failed && <Pill tone="red">Deploy failed</Pill>}
        <Menu label={`Actions of ${place.name}`} placement="bottom-end" onPick={v => (v === 'edit' ? edit() : act('place.delete', { id: place.id }))}
          items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, 'divider', { value: 'delete', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
          trigger={p => <IconButton small label={`Actions of ${place.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} /></>} />
      <dl className="facts">
        <dt>Live</dt><dd>{live ? <><strong>{live.version}</strong> <span className="muted">{ago(live.at)}</span></> : <span className="muted">Nothing yet</span>}</dd>
        {place.url && <><dt>Address</dt><dd><a href={place.url} target="_blank" rel="noopener noreferrer">{place.url.replace(/^https?:\/\/|\/$/g, '')}</a>
          {onAsk && <Button size="s" className="deploy-ask" onClick={onAsk}>Check</Button>}</dd></>}
        {place.platform && <><dt>Platform</dt><dd>{place.platform}</dd></>}
        {place.repo && <><dt>Repo</dt><dd><a href={`https://github.com/${place.repo}`} target="_blank" rel="noopener noreferrer">{place.repo}</a></dd></>}
        {place.branch && <><dt>Branch</dt><dd className="mono">{place.branch}</dd></>}
      </dl>
      {place.how.trim() && <div className="deploy-how">
        <FoldToggle across open={open} onToggle={toggle} label={`How to deploy ${place.name}`} controls={`how-${place.id}`}>How to deploy</FoldToggle>
        <Fold open={open} id={`how-${place.id}`}><div className="deploy-steps"><Markdown source={place.how} />
          <Button size="s" icon={<Copy size={14} />} onClick={() => void copyText(place.how, 'Copied how to deploy')}>Copy</Button></div></Fold></div>}
    </Card>
  )
}
