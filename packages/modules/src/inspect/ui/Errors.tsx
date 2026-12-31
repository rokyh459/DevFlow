import React, { memo, useCallback, useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { bugText, type Problem } from '@devflow/core/bug/report'
import { firstLine, KIND, placeOf, type Broke } from '@devflow/core/inspect/problems'
import { Button, Checkbox, EmptyState, Fold, Segmented, SelectionDock } from '@devflow/ui'
import { Line } from './GroupRow'
import { keep, kindsNow, type Kind } from './keep'
import { hostOf, reload, useWatch } from './watch'

type Shown = 'all' | Problem['kind']

/** What broke in the page since it was opened beside this panel. */
export function Errors() {
  const { broke, url } = useWatch(), list = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<Shown>('all'), [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const clear = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((id: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next }), [])
  if (!broke.length) return <EmptyState art="done" title="No errors so far" actions={<Button icon={<RotateCw size={14} />} onClick={reload}>Reload the page</Button>}>Those from before this panel opened aren’t known.</EmptyState>
  const has = (Object.keys(KIND) as Problem['kind'][]).filter(k => broke.some(b => b.kind === k)), now = shown !== 'all' && has.includes(shown) ? shown : 'all'
  const rows = now === 'all' ? broke : broke.filter(b => b.kind === now), some = rows.filter(b => ticked.has(b.id)), kinds = kindsNow().filter(k => k.id !== 'doc')
  const make = (kind: Kind, list: Broke[]) => {
    clear()
    const text = bugText({ url, page: null, agent: navigator.userAgent, at: new Date(list[0].last).toISOString() }, { what: '', problems: list })
    void keep(kind, { title: list.length === 1 ? firstLine(list[0].text) : `Fix ${list.length} errors on ${hostOf(url)}`, text, url, labels: ['bug'] })
  }
  const pick = (value: Shown, label: string) => ({ value, label: `${label} ${value === 'all' ? broke.length : broke.filter(b => b.kind === value).length}` })
  return (
    <div className="ins">
      {has.length > 1 && <Segmented label="Show" size="s" value={now} onChange={v => { setShown(v); clear() }} options={[pick('all', 'All'), ...has.map(k => pick(k, KIND[k]))]} />}
      <div ref={list}>
        <ul className="ins-list">{rows.map(b => <Row key={b.id} broke={b} ticked={ticked.has(b.id)} onTick={kinds.length ? tick : undefined} />)}</ul>
      </div>
      <SelectionDock anchor={list} count={some.length} total={rows.length} noun={['error', 'errors']} rows={some} onClear={clear}
        actions={kinds.map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (list: Broke[]) => make(k.id, list) }))} />
    </div>
  )
}

const Row = memo(function Row({ broke: b, ticked, onTick }: { broke: Broke; ticked: boolean; onTick?: (id: string, on: boolean) => void }) {
  const [open, setOpen] = useState(false), title = firstLine(b.text)
  return (
    <li className="ins-row" data-ticked={ticked || undefined}>
      <div className="ins-line">
        {onTick && <Checkbox checked={ticked} aria-label={`Select ${title}`} onChange={on => onTick(b.id, on)} />}
        <Line open={open} onOpen={() => setOpen(!open)}>
          <span className="ins-name">{title}</span><span className="ins-note">{[placeOf(b.at), new Date(b.last).toLocaleTimeString()].filter(Boolean).join(' · ')}</span>
        </Line>
        {b.count > 1 && <span className="ins-sum"><strong>{b.count.toLocaleString()}</strong></span>}
      </div>
      <Fold open={open}><div className="ins-fix"><pre className="ins-body" tabIndex={0}>{[b.text, b.at].filter(Boolean).join('\n')}</pre></div></Fold>
    </li>
  )
})
