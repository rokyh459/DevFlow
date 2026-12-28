import { FileWarning, RefreshCw } from 'lucide-react'
import { plural } from '../../../../app/format'
import { useBusy } from '../../../../app/hooks'
import { Button } from '../../../../ui'
import { applyAll, declineNow } from './decide'
import { openReview } from './open'
import type { Looked } from './store'
import { applyWord, whatChanged } from './words'
import './sources.css'

/** Over a doc or a folder's docs: what changed in the file or folder it listens to. Nothing while nothing did. */
export function SourceBar({ at, onDetails }: { at: Looked | null | undefined; onDetails: () => void }) {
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
      <span className="source-bar-text"><strong>{!single ? `${plural(changes.length, 'file')} changed` : whatChanged(one)}</strong>{single && at.link.kind === 'folder' && ` · ${one.name}`}</span>
      <span className="source-bar-do">
        <Button size="s" variant="ghost" disabled={busy} onClick={() => run(() => declineNow(found, changes))}>{single ? 'Decline' : 'Decline all'}</Button>
        <Button size="s" variant={choose ? 'primary' : undefined} onClick={review}>Review</Button>
        {!choose && <Button size="s" variant="primary" loading={busy} onClick={() => run(async () => { if (await applyAll(found)) review() })}>{single ? applyWord(one) : 'Apply all'}</Button>}
      </span>
    </div>
  )
}
