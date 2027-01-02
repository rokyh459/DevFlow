import { useEffect, useRef, useState } from 'react'
import { plural } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { Button, EmptyState, WindowForm } from '@devflow/ui'
import type { Decision } from '../../sources/apply'
import { recordOf, type SourceChange } from '../../sources/check'
import { viewOf, type ChangeView } from '../../sources/view'
import { whatChanged } from '../../sources/words'
import { ChangeBody } from './ChangeBody'
import { applyAll, applyNow, declineNow } from './decide'
import { useLooked, useSources } from './store'
import { applyWord } from './words'
import './sources.css'

/** Everything that changed, one file at a time: what is different, and yes or no to it. */
export function Review({ link, first, close }: { link: string; first?: string; close: () => void }) {
  const [project, setProject] = useState<string | null>()
  useEffect(() => { void recordOf(link).then(r => setProject(r?.projectId ?? '')) }, [link])
  return project === undefined ? <WindowForm title="Changes" onClose={close}><p className="muted">Reading…</p></WindowForm> : <Files link={link} first={first} project={project} close={close} />
}

function Files({ link, first, project, close }: { link: string; first?: string; project: string | null; close: () => void }) {
  useSources(project)
  const at = useLooked(s => s.looked?.get(link)), found = at?.found, changes = found?.changes ?? []
  const [open, setOpen] = useState(first), [busy, run] = useBusy()
  const current = changes.find(c => c.path === open) ?? changes[0]
  // The last one was decided: there is nothing more to do here.
  const had = useRef(false)
  useEffect(() => { if (changes.length) had.current = true; else if (had.current && found) close() }, [changes.length, !!found])
  const name = found ? ('name' in found.record ? found.record.name : found.record.title) : ''
  if (!found || !current) return (
    <WindowForm title="Changes" onClose={close} footer={<Button variant="primary" onClick={close}>Done</Button>}>
      {at?.error ? <EmptyState compact art="missing" title="It can’t be read">{at.error}</EmptyState> : <EmptyState compact art="clear" title="Nothing to decide" />}
    </WindowForm>
  )
  const many = changes.length > 1
  return (
    <WindowForm title={`Changes to “${name}”`} size="xl" onClose={close} footer={many ? <>
      <Button variant="ghost" disabled={busy} onClick={() => run(() => declineNow(found, changes))}>Decline all</Button>
      <Button loading={busy} onClick={() => run(() => applyAll(found))}>Apply all {changes.length}</Button></> : undefined}>
      <div className="source-review" data-many={many || undefined}>
        {many && <nav className="source-files edge-y" aria-label={plural(changes.length, 'file')}><ul>{changes.map(c => (
          <li key={c.path}><button type="button" aria-current={c === current || undefined} onClick={() => setOpen(c.path)}>
            <strong>{c.path}</strong><span>{whatChanged(c)}</span></button></li>))}</ul></nav>}
        <OneFile key={`${current.path}:${current.disk}:${current.app}`} link={link} change={current} busy={busy}
          onDecline={() => run(() => declineNow(found, [current]))} onApply={d => run(() => applyNow(found, [d]))} />
      </div>
    </WindowForm>
  )
}

function OneFile({ link, change, busy, onDecline, onApply }: { link: string; change: SourceChange; busy: boolean; onDecline: () => void; onApply: (d: Decision) => void }) {
  const [view, setView] = useState<ChangeView>(), [error, setError] = useState(''), [text, setText] = useState<string | null>(null)
  useEffect(() => { let live = true; viewOf(link, change).then(v => { if (live) setView(v) }, e => { if (live) setError((e as Error).message) }); return () => { live = false } }, [])
  const both = change.side === 'both', merged = view?.kind === 'text' ? view.merged : undefined
  const take = (t: 'disk' | 'app' | 'both') => onApply({ change, take: t })
  return (
    <section className="source-one" aria-label={change.name}>
      <header><div><h3>{change.name}</h3><p>{merged !== undefined ? 'Changed on both sides, in different places. Put together, it looks like this.' : `${whatChanged(change)}.`}</p></div></header>
      <div className="source-body">{error ? <p className="notice amber">{error}</p> : view ? <ChangeBody view={view} change={change} onText={setText} /> : <p className="muted">Reading…</p>}</div>
      <div className="source-do">
        <Button variant="ghost" disabled={busy} onClick={onDecline}>Decline</Button>
        {!both ? <Button variant="primary" disabled={busy || !view} onClick={() => take(change.side === 'in' ? 'disk' : 'app')}>{applyWord(change)}</Button>
          : merged !== undefined ? <Button variant="primary" disabled={busy} onClick={() => onApply({ change, take: 'text', text: merged })}>Apply to both</Button>
            : view?.kind === 'pieces' ? <Button variant="primary" disabled={busy || text === null} onClick={() => onApply({ change, take: 'text', text: text! })}>Apply to both</Button>
              : view && <>
                {change.disk !== null && <Button disabled={busy} onClick={() => take('both')}>Keep both</Button>}
                <Button disabled={busy} onClick={() => take('disk')}>{change.disk === null ? 'Move to Trash' : 'Use this computer’s'}</Button>
                <Button variant={change.disk === null ? 'primary' : undefined} disabled={busy} onClick={() => take('app')}>Use DevFlow’s</Button></>}
      </div>
    </section>
  )
}
