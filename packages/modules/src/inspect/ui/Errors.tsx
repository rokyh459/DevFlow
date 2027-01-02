import React, { memo, useCallback, useRef, useState } from 'react'
import { Eraser, RotateCw } from 'lucide-react'
import type { Problem } from '@devflow/core/bug/report'
import { firstLine, KIND, placeOf, type Broke } from '@devflow/core/inspect/problems'
import { plural } from '@devflow/kit/data/format'
import { Button, EmptyState, IconButton, Segmented, SelectionDock } from '@devflow/ui'
import { copyRows, keep, kindsNow, type Kind } from './keep'
import { Code, Head, Make, Row } from './parts'
import { copyErrors, errorsText } from './save'
import { setView, useView } from './view'
import { clearErrors, hostOf, reload, useWatch } from './watch'

const timeOf = (b: Broke) => new Date(b.last).toLocaleTimeString()
function make(kind: Kind, list: Broke[]) {
  const { url } = useWatch.getState()
  void keep(kind, { title: list.length === 1 ? firstLine(list[0].text) : `Fix ${list.length} errors on ${hostOf(url)}`, text: errorsText(list, url), url, labels: ['bug'] })
}

/** What broke in the page since it was opened beside this panel. */
export function Errors() {
  const broke = useWatch(s => s.broke), shown = useView(s => s.kind), list = useRef<HTMLDivElement>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const clear = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((id: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next }), [])
  if (!broke.length) return (
    <EmptyState art="done" title="No errors so far" actions={<Button icon={<RotateCw size={14} />} onClick={reload}>Reload the page</Button>}>
      Those from before this panel opened aren’t known.</EmptyState>
  )
  const has = (Object.keys(KIND) as Problem['kind'][]).filter(k => broke.some(b => b.kind === k)), now = shown !== 'all' && has.includes(shown) ? shown : 'all'
  const rows = now === 'all' ? broke : broke.filter(b => b.kind === now), some = rows.filter(b => ticked.has(b.id)), kinds = kindsNow(['task', 'note'])
  const pick = (value: typeof shown, label: string) => ({ value, label: `${label} ${value === 'all' ? broke.length : broke.filter(b => b.kind === value).length}` })
  return (
    <div className="ins">
      <Head title={plural(broke.length, 'error')} note={`Last at ${timeOf(broke[0])}`}>
        <IconButton small label="Clear the list" onClick={() => { clear(); clearErrors() }}><Eraser size={14} /></IconButton>
      </Head>
      {has.length > 1 && <Segmented label="Show" size="s" value={now} onChange={kind => { setView({ kind }); clear() }} options={[pick('all', 'All'), ...has.map(k => pick(k, KIND[k]))]} />}
      <div ref={list}>
        <ul className="ins-list">{rows.map(b => <ErrorRow key={b.id} broke={b} ticked={ticked.has(b.id)} onTick={tick} />)}</ul>
      </div>
      <SelectionDock anchor={list} count={some.length} total={rows.length} noun={['error', 'errors']} rows={some} onClear={clear}
        actions={[
          copyRows<Broke>(list => copyErrors(list, useWatch.getState().url)), ...kinds.map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (list: Broke[]) => { clear(); make(k.id, list) } })),
        ]} />
    </div>
  )
}

const ErrorRow = memo(function ErrorRow({ broke: b, ticked, onTick }: { broke: Broke; ticked: boolean; onTick?: (id: string, on: boolean) => void }) {
  const [open, setOpen] = useState(false), note = [placeOf(b.at), timeOf(b)].filter(Boolean).join(' · ')
  return (
    <Row id={b.id} name={firstLine(b.text)} note={note} side={b.count > 1 && <strong>{b.count.toLocaleString()}×</strong>} ticked={ticked} onTick={onTick}
      open={open} onOpen={() => setOpen(!open)}>
      <div className="ins-fix"><Code text={[b.text, b.at].filter(Boolean).join('\n')} what="the error" /><Make run={kind => make(kind, [b])} copy={() => copyErrors([b], useWatch.getState().url)} /></div>
    </Row>
  )
})
