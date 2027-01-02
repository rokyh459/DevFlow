import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link2, RotateCw } from 'lucide-react'
import { AREA, BY_HAND, countOf, foundText, LINKS, type Area, type Found } from '@devflow/core/inspect/found'
import type { Measure } from '@devflow/core/inspect/speed'
import { ago, plural } from '@devflow/kit/data/format'
import { Button, Checkbox, EmptyState, Segmented, SelectionDock } from '@devflow/ui'
import { check, checkLinks, openResult, tickHand, useCheck } from './checking'
import { FoundRow } from './FoundRow'
import { copyRows, keep, kindsNow, type Kind } from './keep'
import { Head } from './parts'
import { copyFound, saveCheck } from './save'
import type { LinksChecked } from './site'
import { setView, useView } from './view'
import { hostOf, useWatch } from './watch'

type Shown = 'all' | Area
function make(kind: Kind, list: Found[]) {
  const { url } = useWatch.getState()
  if (kind === 'doc') return saveCheck(list, url, useCheck.getState().hand)
  void keep(kind, { title: list.length === 1 ? list[0].title : `Fix ${list.length} problems on ${hostOf(url)}`, text: foundText(list, url), url })
}
const makeOne = (kind: Kind, id: string) => make(kind, (useCheck.getState().found ?? []).filter(f => f.id === id))
export const sum = (list: readonly Found[]) => list.reduce((n, f) => n + countOf(f), 0)

const countOfLinks = (found: Found[]) => found.find(f => f.id === LINKS)?.places.length ?? 0
const told = ({ all, tried, silent }: LinksChecked, broken: number) =>
  [all > tried ? `First ${tried} of ${all} links` : plural(tried, 'link'), `${broken} broken`, silent > 0 && `${silent} didn’t answer`].filter(Boolean).join(' · ')

const TONE = { 3: 'red', 2: 'amber', 1: undefined }
const Speed = ({ numbers }: { numbers: Measure[] | null }) => (numbers
  ? <dl className="ins-totals" aria-label="Speed">{numbers.map(m => <div key={m.label} data-tone={m.weight ? TONE[m.weight] : undefined}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}</dl>
  : <p className="ins-more">Not measured. Keep the page in view, reload it and check again.</p>)

const ByHand = ({ hand }: { hand: string[] }) => (
  <section className="ins-hand" aria-label="Test by hand">
    <h2>Test by hand</h2><p>Automatic checks find only part of the accessibility problems.</p>
    {BY_HAND.map(b => <Checkbox key={b.id} label={b.title} description={b.how} checked={hand.includes(b.id)} onChange={on => void tickHand(b.id, on)} />)}
  </section>
)

/** What is wrong with the page, for people and for search engines, and how to fix it. */
export function Check() {
  const url = useWatch(s => s.url), { busy, error, found, change, last, hand, speed, links } = useCheck()
  const shown = useView(s => s.area), [ticked, setTicked] = useState<ReadonlySet<string>>(new Set()), list = useRef<HTMLDivElement>(null)
  useEffect(() => { void openResult(url) }, [url])
  const clear = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((id: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next }), [])
  const run = () => { clear(); void check() }
  const wrong = error && <p className="notice red" role="alert">It couldn’t be checked. {error} <Button size="s" onClick={run}>Try again</Button></p>
  if (!found) return (
    <div className="ins">
      {wrong || <EmptyState art="approvals" title="Check this page" actions={<Button variant="primary" loading={busy === 'page'} onClick={run}>Check</Button>}>
        {last ? `${plural(last.count, 'problem')}, ${ago(new Date(last.at).toISOString())}` : 'Accessibility (WCAG 2.1 AA, ADA), SEO, speed and safety'}
      </EmptyState>}
      <ByHand hand={hand} />
    </div>
  )
  const of = (area: Area) => found.filter(f => f.area === area), rows = shown === 'all' ? found : of(shown), some = found.filter(f => ticked.has(f.id)), kinds = kindsNow()
  const pick = (value: Shown, label: string, own: Found[]) => ({ value, label: `${label} ${sum(own)}` })
  return (
    <div className="ins">
      {wrong}
      <Head live title={sum(found) ? plural(sum(found), 'problem') : 'Nothing found automatically'} note={change && `${change.fixed} fixed · ${change.left} left · ${change.fresh} new`}>
        <Button size="s" icon={<RotateCw size={14} />} loading={busy === 'page'} onClick={run}>Check again</Button>
      </Head>
      <Segmented label="Show" size="s" value={shown} onChange={area => { setView({ area }); clear() }}
        options={[pick('all', 'All', found), ...(Object.keys(AREA) as Area[]).map(a => pick(a, AREA[a], of(a)))]} />
      {shown === 'speed' && <Speed numbers={speed} />}
      <div ref={list}>
        {rows.length ? <ul className="ins-list">{rows.map(f => (
          <FoundRow key={f.id} found={f} area={shown === 'all' ? AREA[f.area] : undefined} ticked={ticked.has(f.id)} onTick={tick} onMake={makeOne} />))}</ul>
          : (found.length > 0 && (shown !== 'speed' || speed)) && <p className="ins-more">Nothing found automatically</p>}
      </div>
      {(shown === 'all' || shown === 'seo') && <div className="ins-links">
        <Button size="s" icon={<Link2 size={14} />} loading={busy === 'links'} onClick={() => void checkLinks()}>Check links</Button>
        {links && <span role="status">{told(links, countOfLinks(found))}</span>}
      </div>}
      {(shown === 'all' || shown === 'access') && <ByHand hand={hand} />}
      <SelectionDock anchor={list} count={some.length} total={rows.length} noun={['row', 'rows']} rows={some} onClear={clear}
        actions={[copyRows<Found>(list => copyFound(list, url)), ...kinds.map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (list: Found[]) => { clear(); make(k.id, list) } }))]} />
    </div>
  )
}
