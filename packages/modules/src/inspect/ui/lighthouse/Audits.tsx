import React, { useCallback, useMemo, useRef, useState } from 'react'
import { foundText } from '@devflow/core/inspect/found'
import { groupOf, othersOf, problemsOf, type LighthouseProblem } from '@devflow/core/inspect/lighthouse/results'
import { since, type Run } from '@devflow/core/inspect/lighthouse/history'
import type { Category, LighthouseCheck, LighthouseResult } from '@devflow/core/inspect/lighthouse/schema'
import { Fold, SelectionDock } from '@devflow/ui'
import { hostOf, pageOf } from '../address'
import { FoundRow } from '../FoundRow'
import { Line } from '../parts'
import { copyRows, keep, kindsNow, type Kind } from '../keep'
import { copyFound } from '../save'
import { useWatch } from '../watch'
import { Changed } from './History'
import { Metrics, Scores } from './Scores'

const make = (kind: Kind, list: LighthouseProblem[], url: string) =>
  void keep(kind, { title: list.length === 1 ? list[0].title : `Fix ${list.length} problems on ${hostOf(url)}`, text: foundText(list, url), url })

/** One result: the scores, the numbers, what to fix, and what was fine. */
export function Audits({ result: r, runs, children }: { result: LighthouseResult; /** Of the same page, the newest first. */ runs: Run[]; /** Under the scores. */ children?: React.ReactNode }) {
  const here = useWatch(s => pageOf(s.url) === pageOf(r.url)), list = useRef<HTMLDivElement>(null)
  const [only, setOnly] = useState<Category | null>(null), [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const rows = useMemo(() => problemsOf(r, only ?? undefined), [r, only]), some = rows.filter(p => ticked.has(p.id))
  const clear = useCallback(() => setTicked(new Set()), [])
  const tick = useCallback((id: string, on: boolean) => setTicked(was => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next }), [])
  const n = runs.findIndex(x => x.id === r.id), run = runs[n], before = n < 0 ? undefined : runs[n + 1]
  const one = useCallback((kind: Kind, id: string) => make(kind, problemsOf(r).filter(p => p.id === id), r.url), [r])
  const note = (p: LighthouseProblem) => [!only && groupOf(p), p.saves].filter(Boolean).join(' · ') || undefined
  return <>
    <Scores scores={r.scores} up={before && since(run, before).scores} only={only} onPick={c => { setOnly(c); clear() }} />
    {!only && before && <Changed run={run} before={before} result={r} />}
    {!only && children}
    {(!only || only === 'performance') && <Metrics result={r} />}
    <div ref={list}>
      {rows.length ? <ul className="ins-list">{rows.map(p => (
        <FoundRow key={p.id} found={p} area={note(p)} ticked={ticked.has(p.id)} onTick={tick} onMake={one}
          page={here ? undefined : r.url} />))}</ul>
        : <p className="ins-more">Nothing to fix</p>}
    </div>
    <Others label="Test by hand" checks={othersOf(r, 'manual', only ?? undefined)} />
    <Others label="Passed" checks={othersOf(r, 'passed', only ?? undefined)} />
    <SelectionDock anchor={list} count={some.length} total={rows.length} noun={['row', 'rows']} rows={some} onClear={clear}
      actions={[copyRows<LighthouseProblem>(list => copyFound(list, r.url)), ...kindsNow().map(k => ({ id: k.id, label: k.label, icon: k.icon, run: (list: LighthouseProblem[]) => { clear(); make(k.id, list, r.url) } }))]} />
  </>
}

function Others({ label, checks }: { label: string; checks: LighthouseCheck[] }) {
  const [open, setOpen] = useState(false)
  if (!checks.length) return null
  return (
    <div className="ins-list">
      <div className="ins-line"><Line open={open} onOpen={() => setOpen(!open)} title={label} /><span className="ins-side"><strong>{checks.length}</strong></span></div>
      <Fold open={open}><ul className="lh-others">{checks.map(c => <li key={c.id}>{c.title.replace(/`/g, '')}</li>)}</ul></Fold>
    </div>
  )
}
