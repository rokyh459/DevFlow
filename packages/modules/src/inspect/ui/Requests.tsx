import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react'
import { CircleDot, RotateCw, Square } from 'lucide-react'
import { filterCalls, groupCalls, repeatedIds, time, totalsOf, type CallGroup, type Group, type Show, type Sort } from '@devflow/core/inspect/calls'
import { callsText } from '@devflow/core/inspect/report'
import { plural } from '@devflow/kit/data/format'
import { Button, Dropdown, EmptyState, SearchField, Segmented, SelectionDock } from '@devflow/ui'
import { GroupRow } from './GroupRow'
import { keep, kindsNow, type Kind } from './keep'
import { saveReport } from './save'
import { endCount, hostOf, inCount, reload, startCount, stopCount, useWatch } from './watch'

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
  const [show, setShow] = useState<Show>('all'), [find, setFind] = useState(''), [by, setBy] = useState<Group>('domain'), [sort, setSort] = useState<Sort>('count')
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set()), list = useRef<HTMLDivElement>(null)
  const given = useDeferredValue(all), words = useDeferredValue(find)
  const { calls, total, groups } = useMemo(() => {
    const calls = inCount(given, counting), again = repeatedIds(calls)
    return { calls, total: totalsOf(calls, again), groups: groupCalls(filterCalls(calls, { show, find: words, site }), by, sort, again) }
  }, [given, counting, show, words, site, by, sort])
  const rows = groups.filter(g => ticked.has(g.key)), clear = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((key: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(key); else next.delete(key); return next }), [])
  const titleOf = (some: CallGroup[]) => (some.length === 1 ? `Look at ${some[0].label}` : `Look at the requests of ${site}`)
  // The bar with this button would lie over the form.
  const make = (kind: Kind, some: CallGroup[]) => {
    clear()
    if (kind === 'doc') saveReport(some.flatMap(g => g.calls), url); else void keep(kind, { title: titleOf(some), text: callsText(some, url), url })
  }
  const kinds = kindsNow()
  const running = counting !== null && counting.to === null

  return (
    <div className="ins">
      <dl className="ins-totals" aria-label="Requests on this page">
        <div title="Embedded frames, workers and WebSockets aren’t counted"><dt>Requests</dt><dd>{total.count.toLocaleString()}</dd></div>
        <div data-tone={total.failed ? 'red' : undefined}><dt>Failed</dt><dd>{total.failed.toLocaleString()}</dd></div>
        <div data-tone={total.repeated ? 'amber' : undefined}><dt>Repeated</dt><dd>{total.repeated.toLocaleString()}</dd></div>
        <div><dt>Average</dt><dd>{time(total.ms)}</dd></div>
      </dl>
      {counting ? (
        <div className="ins-count" role="status" data-on={running || undefined}>
          <span>{running ? 'Use the page now' : 'In that action'} · <strong>{plural(calls.length, 'request')}</strong></span>
          {running ? <Button size="s" variant="primary" icon={<Square size={12} />} onClick={stopCount}>Stop</Button> : <Button size="s" onClick={endCount}>Show all</Button>}
        </div>
      ) : <Button className="ins-start" icon={<CircleDot size={14} />} onClick={startCount}>Count one action</Button>}

      <div className="ins-tools">
        <SearchField value={find} onChange={setFind} placeholder="Search requests" aria-label="Search requests" />
        <Segmented label="Show" size="s" value={show} options={SHOWN} onChange={setShow} />
        <div className="ins-order">
          <Dropdown size="s" variant="ghost" label="Group by" value={by} options={GROUPS} onChange={v => { if (v) { setBy(v); clear() } }} />
          <Dropdown size="s" variant="ghost" label="Sort by" value={sort} options={SORTS} onChange={v => { if (v) setSort(v) }} />
        </div>
      </div>

      <div ref={list}>
        {!calls.length ? (counting ? null : <EmptyState compact art="link" title="No requests yet" actions={<Button icon={<RotateCw size={14} />} onClick={reload}>Reload the page</Button>} />)
          : !groups.length ? <EmptyState compact art="search" title={find ? `No results for “${find}”` : 'None of these'}
            actions={<Button onClick={() => { setFind(''); setShow('all') }}>Show all</Button>} />
          : <ul className="ins-list">{groups.slice(0, ROWS).map(g => <GroupRow key={g.key} group={g} by={by} ticked={ticked.has(g.key)} onTick={kinds.length ? tick : undefined} />)}</ul>}
        {groups.length > ROWS && <p className="ins-more">and {(groups.length - ROWS).toLocaleString()} more</p>}
      </div>
      <SelectionDock anchor={list} count={rows.length} total={groups.length} noun={['row', 'rows']} rows={rows} onClear={clear}
        actions={kinds.map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (some: CallGroup[]) => make(k.id, some) }))} />
    </div>
  )
}
