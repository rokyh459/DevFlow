import { ChevronDown, FileWarning, RefreshCw } from 'lucide-react'
import { plural } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { Button, Menu } from '@devflow/ui'
import { isFolder, type Checked } from '../../sources/check'
import { applyAll, declineNow } from './decide'
import { openReview } from './open'
import type { Looked } from './store'
import { whatChanged } from '../../sources/words'
import { applyWord } from './words'
import './sources.css'

/** Over a doc or a folder's docs: what changed in the file or folder it listens to. Nothing while nothing did. */
export function SourceBar({ at, name, onDetails }: { at: Looked | null | undefined; /** Where it isn’t what is open. */ name?: string; onDetails?: () => void }) {
  const [busy, run] = useBusy()
  if (!at) return null
  if (at.error) return (
    <div className="notice amber source-bar" role="status"><FileWarning size={15} aria-hidden="true" />
      <span className="source-bar-text">{at.error}</span>
      <span className="source-bar-do"><Button size="s" onClick={onDetails}>Choose where it is</Button></span>
    </div>
  )
  const found = at.found, changes = found?.changes ?? []
  if (!found || !changes.length) return null
  const [one] = changes, single = changes.length === 1, choose = changes.every(c => c.side === 'both')
  const review = () => openReview(at.link.link, single ? one.path : undefined)
  return (
    <div className="notice source-bar" role="status"><RefreshCw size={15} aria-hidden="true" />
      <span className="source-bar-text">{name && `${name}: `}<strong>{!single ? `${plural(changes.length, 'file')} changed` : whatChanged(one)}</strong>{single && one.name !== name && at.link.kind === 'folder' && ` · ${one.name}`}</span>
      <span className="source-bar-do">
        <Button size="s" variant="ghost" disabled={busy} onClick={() => run(() => declineNow(found, changes))}>{single ? 'Decline' : 'Decline all'}</Button>
        <Button size="s" variant={choose ? 'primary' : undefined} onClick={review}>Review</Button>
        {!choose && <Button size="s" variant="primary" loading={busy} onClick={() => run(async () => { if (await applyAll(found)) review() })}>{single ? applyWord(one) : 'Apply all'}</Button>}
      </span>
    </div>
  )
}

const nameOf = ({ record }: Checked) => (isFolder(record) ? record.name : record.title)
/** Over a list of docs: everything in it that waits to be synced. */
export function WaitingBar({ looked, here }: { looked: ReadonlyMap<string, Looked> | undefined; here: (projectId: string | null) => boolean }) {
  const waiting = [...looked?.values() ?? []].filter(at => at.found?.changes.length && here(at.found.record.projectId))
  if (!waiting.length) return null
  if (waiting.length === 1) return <SourceBar at={waiting[0]} name={nameOf(waiting[0].found!)} />
  const names = waiting.slice(0, 2).map(at => nameOf(at.found!)).join(', '), more = waiting.length - 2
  return (
    <div className="notice source-bar" role="status"><RefreshCw size={15} aria-hidden="true" />
      <span className="source-bar-text"><strong>{plural(waiting.reduce((n, at) => n + at.found!.changes.length, 0), 'file')} changed</strong> · {names}{more > 0 && ` and ${more} more`}</span>
      <span className="source-bar-do">
        <Menu label="Review" placement="bottom-end" onPick={(link: string) => openReview(link)}
          items={waiting.map(at => ({ value: at.link.link, label: nameOf(at.found!), hint: at.found!.changes.length }))}
          trigger={t => <Button {...t} size="s" variant="primary">Review<ChevronDown size={13} /></Button>} />
      </span>
    </div>
  )
}
