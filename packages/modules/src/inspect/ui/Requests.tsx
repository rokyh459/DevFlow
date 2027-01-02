import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react'
import { CircleDot, Eraser, RotateCw, Square } from 'lucide-react'
import { filterCalls, groupCalls, repeatedIds, slow, time, totalsOf, type CallGroup, type Group, type Show, type Sort } from '@devflow/core/inspect/calls'
import { callsText } from '@devflow/core/inspect/report'
import { plural } from '@devflow/kit/data/format'
import { Button, Dropdown, EmptyState, IconButton, SearchField, Segmented, SelectionDock } from '@devflow/ui'
import { GroupRow } from './GroupRow'
import { copyRows, keep, kindsNow, type Kind } from './keep'
import { Head } from './parts'
import { copyCalls, saveReport } from './save'
import { setView, useView } from './view'
import { clear, endCount, hostOf, inCount, reload, startCount, stopCount, useWatch } from './watch'

const SHOWN: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'failed', label: 'Failed' }, { value: 'slow', label: 'Slow' },
  { value: 'repeated', label: 'Repeated' }, { value: 'site', label: 'This site' }, { value: 'others', label: 'Other sites' },
]
const GROUPS: { value: Group; label: string }[] = [
  { value: 'domain', label: 'By domain' }, { value: 'endpoint', label: 'By endpoint' }, { value: 'status', label: 'By status' }, { value: 'none', label: 'One by one' },
]
const SORTS: { value: Sort; label: string }[] = [
  { value: 'count', label: 'Most calls' }, { value: 'time', label: 'Slowest' }, { value: 'size', label: 'Largest' },
  { value: 'failed', label: 'Most failed' }, { value: 'newest', label: 'Newest' },
]
/** A list this long is searched or filtered, not read. */
const ROWS = 100

/** What a page asks for: counted, in groups, and made into tasks. */
export function Requests() {
  const { calls: all, counting, url } = useWatch(), site = hostOf(url)
  const { show, find, by, sort } = useView()
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set()), list = useRef<HTMLDivElement>(null)
  const given = useDeferredValue(all), words = useDeferredValue(find)
  const { calls, total, late, groups } = useMemo(() => {
    const calls = inCount(given, counting), again = repeatedIds(calls)
    return { calls, total: totalsOf(calls, again), late: calls.filter(slow).length, groups: groupCalls(filterCalls(calls, { show, find: words, site }), by, sort, again) }
  }, [given, counting, show, words, site, by, sort])
  const rows = groups.filter(g => ticked.has(g.key)), untick = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((key: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(key); else next.delete(key); return next }), [])
  const titleOf = (some: CallGroup[]) => (some.length === 1 ? `Look at ${some[0].label}` : `Look at the requests of ${site}`)
  // The bar with this button would lie over the form.
  const make = (kind: Kind, some: CallGroup[]) => {
    untick()
    if (kind === 'doc') saveReport(some.flatMap(g => g.calls), url); else void keep(kind, { title: titleOf(some), text: callsText(some, url), url })
  }
  const kinds = kindsNow()
  const running = counting !== null && counting.to === null
  const many: Partial<Record<Show, { n: number; tone: string }>> = {
    failed: { n: total.failed, tone: 'red' }, slow: { n: late, tone: 'amber' }, repeated: { n: total.repeated, tone: 'amber' },
  }
  const options = SHOWN.map(({ value, label }) => {
    const some = many[value]
    return { value, label: some?.n ? <>{label} <span className="ins-n" data-tone={some.tone}>{some.n.toLocaleString()}</span></> : label }
  })

  return (
    <div className="ins">
      <Head live={!!counting} recording={running} title={plural(calls.length, 'request')}
        note={running ? 'Use the page now' : counting ? 'Of what you recorded' : total.ms !== null && `${time(total.ms)} on average`}>
        {running ? <Button size="s" variant="primary" icon={<Square size={12} />} onClick={stopCount}>Stop</Button> : counting ? <Button size="s" onClick={endCount}>Show all</Button> : <>
          {calls.length > 0 && <IconButton small label="Clear the list" onClick={() => { untick(); clear() }}><Eraser size={14} /></IconButton>}
          <Button size="s" icon={<CircleDot size={14} />} onClick={startCount}>Record an action</Button></>}
      </Head>
      <Segmented label="Show" size="s" value={show} options={options} onChange={show => { setView({ show }); untick() }} />
      <div className="ins-tools">
        <SearchField size="s" value={find} onChange={find => setView({ find })} placeholder="Search requests" aria-label="Search requests" />
        <div className="ins-order">
          <Dropdown size="s" variant="ghost" label="Group by" value={by} options={GROUPS} onChange={by => { if (by) { setView({ by }); untick() } }} />
          <Dropdown size="s" variant="ghost" label="Sort by" value={sort} options={SORTS} onChange={sort => { if (sort) setView({ sort }) }} />
        </div>
      </div>

      <div ref={list}>
        {!calls.length ? (counting ? null : <EmptyState compact art="link" title="No requests yet" actions={<Button icon={<RotateCw size={14} />} onClick={reload}>Reload the page</Button>} />)
          : !groups.length ? <EmptyState compact art="search" title={find ? `No results for “${find}”` : 'None of these'}
            actions={<Button onClick={() => setView({ find: '', show: 'all' })}>Show all</Button>} />
          : <ul className="ins-list">{groups.slice(0, ROWS).map(g => <GroupRow key={g.key} group={g} by={by} ticked={ticked.has(g.key)} onTick={tick} />)}</ul>}
        {groups.length > ROWS && <p className="ins-more">and {(groups.length - ROWS).toLocaleString()} more</p>}
      </div>
      <SelectionDock anchor={list} count={rows.length} total={groups.length} noun={['row', 'rows']} rows={rows} onClear={untick}
        actions={[copyRows<CallGroup>(some => copyCalls(some, url)), ...kinds.map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (some: CallGroup[]) => make(k.id, some) }))]} />
    </div>
  )
}
