import { useEffect, useRef, useState } from 'react'
import { Download, FileInput, Play } from 'lucide-react'
import { readRows } from '@devflow/core/api/data'
import { draftOf, foldersOf } from '@devflow/core/api/request'
import { runRequest, type Outcome } from '@devflow/core/api/run'
import type { ApiRequest, Collection } from '@devflow/core/model/schemas'
import { download, plural } from '@devflow/kit/data/format'
import { useRecords } from '@devflow/kit/data/hooks'
import { Button, Checkbox, EmptyState, Field, IconButton, NumberField, Pill, WindowPanel, openWindow } from '@devflow/ui'
import { Answer, toneOf } from '../Answer'
import { Method } from '../Sidebar'
import { allIn } from '../tree'

/* ── Running a collection ── */

export const openRunner = (folder: Collection) => openWindow(<Runner folder={folder} />, { id: `api-run-${folder.id}`, icon: <Play size={16} /> })
interface Ran { key: number; turn: number; request: ApiRequest; outcome: Outcome }
const MAX_STEPS = 5000
function Runner({ folder }: { folder: Collection }) {
  const folders = useRecords('collection') ?? [], every = useRecords('request') ?? [], list = allIn(folder.id, folders, every).filter(r => !/^wss?:/i.test(r.url))
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()), [times, setTimes] = useState(1), [wait, setWait] = useState(0), [halt, setHalt] = useState(false), [data, setData] = useState<{ name: string; rows: Record<string, string>[] } | null>(null), [error, setError] = useState('')
  const [ran, setRan] = useState<Ran[]>([]), [busy, setBusy] = useState(false), [shown, setShown] = useState<number | null>(null), [onlyBad, setOnlyBad] = useState(false), stop = useRef(false), file = useRef<HTMLInputElement>(null)
  useEffect(() => () => { stop.current = true }, [])
  const chosen = list.filter(r => !off.has(r.id)), rounds = data ? data.rows.length : times, bad = (o: Outcome) => !!o.error || o.tests.some(t => !t.ok), tests = ran.flatMap(r => r.outcome.tests), failed = tests.filter(t => !t.ok).length + ran.filter(r => r.outcome.error).length
  const start = async () => {
    stop.current = false; setRan([]); setShown(null); setBusy(true)
    let steps = 0
    try {
      for (let turn = 0; turn < rounds; turn++) for (let i = 0; i < chosen.length;) {
        if (stop.current) return
        // A script can go back to a request before it, for ever.
        if (++steps > MAX_STEPS) { setError(`Stopped after ${MAX_STEPS} requests.`); return }
        const r = chosen[i], outcome = await runRequest(draftOf(r), { name: r.title, id: r.id, folders: foldersOf(r.collectionId, folders), data: data?.rows[turn], iteration: turn, iterations: rounds })
        if (stop.current && !outcome.answer) return
        // The body of thousands of answers is too much to keep.
        const key = steps, slim = outcome.answer && { ...outcome, answer: { ...outcome.answer, base64: undefined, text: outcome.answer.text?.slice(0, 20_000) } }
        setRan(l => [...l, { key, turn, request: r, outcome: slim ?? outcome }])
        if (halt && bad(outcome)) return
        if (outcome.next === null) break
        const to = outcome.next === undefined ? -1 : chosen.findIndex(x => x.title === outcome.next || x.id === outcome.next)
        i = to >= 0 ? to : i + 1
        if (wait) await new Promise(ok => setTimeout(ok, wait))
      }
    } finally { setBusy(false) }
  }
  const save = () => download(`${folder.title.replace(/[^\w.-]+/g, '-')}-run.json`, JSON.stringify({ collection: folder.title, at: new Date().toISOString(), requests: ran.length, tests: tests.length, failed, results: ran.map(r => ({ round: r.turn + 1, request: r.request.title, method: r.request.method, url: r.outcome.wire?.url.split('?')[0] ?? r.request.url, status: r.outcome.answer?.status ?? null, ms: r.outcome.answer?.ms ?? null, error: r.outcome.error ?? null, tests: r.outcome.tests })) }, null, 2), 'application/json')
  const rows = ran.filter(r => !onlyBad || bad(r.outcome)), total = ran.reduce((n, r) => n + (r.outcome.answer?.ms ?? 0), 0)
  return <WindowPanel label={`Run ${folder.title}`} width={720} footer={list.length > 0 && <>
    <div className="api-run-go">{(busy || ran.length > 0) && <span role="status" className="muted">{busy ? `${ran.length} of ${chosen.length * rounds}` : `${plural(ran.length, 'request')} in ${total < 1000 ? `${total} ms` : `${(total / 1000).toFixed(1)} s`}`}</span>}
        {ran.length > 0 && <><Pill tone={failed ? 'red' : 'green'}>{failed ? `${failed} failed` : tests.length ? `${plural(tests.length, 'test')} passed` : 'All answered'}</Pill>{!busy && <IconButton small label="Download the results" onClick={save}><Download size={14} /></IconButton>}</>}</div>
    {busy ? <Button onClick={() => { stop.current = true }}>Stop</Button> : <Button variant="primary" icon={<Play size={14} />} disabled={!chosen.length} onClick={() => { setError(''); void start() }}>{ran.length ? 'Run again' : `Run ${plural(chosen.length, 'request')}`}</Button>}
  </>}>
    <div className="form-grid">
      {!list.length ? <EmptyState compact art="link" title="Nothing to run">There are no saved requests in {folder.title}.</EmptyState> : <>
      <ul className="api-run-list">{list.map(r => <li key={r.id}><Checkbox checked={!off.has(r.id)} disabled={busy} aria-label={`Run ${r.title}`} onChange={on => setOff(s => { const n = new Set(s); if (on) n.delete(r.id); else n.add(r.id); return n })} /><Method method={r.method} /><span>{r.title}</span></li>)}</ul>
      <Field label="Rounds" className="half api-top" hint={data ? `One for each row of ${data.name}` : undefined}><NumberField value={rounds} min={1} max={1000} disabled={!!data || busy} onChange={v => setTimes(v ?? 1)} /></Field>
      <Field label="Wait between requests" className="half api-top"><NumberField unit="ms" value={wait} min={0} max={60000} step={100} disabled={busy} onChange={v => setWait(v ?? 0)} /></Field>
      <div className="api-pairs-end">{data ? <><span className="api-pick-name">{data.name}</span><Button size="s" variant="ghost" disabled={busy} onClick={() => setData(null)}>Remove</Button></> : <Button size="s" icon={<FileInput size={14} />} disabled={busy} onClick={() => file.current?.click()}>Data from a CSV or JSON file</Button>}
        <Checkbox label="Stop when something fails" checked={halt} disabled={busy} onChange={setHalt} />
        <input ref={file} type="file" hidden aria-label="Data for the run" accept=".csv,.json" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then(t => { try { setData({ name: f.name, rows: readRows(t) }); setError('') } catch (x) { setError((x as Error).message) } }) }} /></div>
      {error && <p className="notice red" role="alert"><span>{error}</span></p>}
      {failed > 0 && <Checkbox label="Only what failed" checked={onlyBad} onChange={setOnlyBad} />}
      {rows.length > 0 && <ul className="api-ran" aria-label="Results">{rows.map((r, i) => { const o = r.outcome, wrong = o.tests.filter(t => !t.ok).length; return <li key={r.key}>
        {rounds > 1 && rows[i - 1]?.turn !== r.turn && <h3>Round {r.turn + 1}</h3>}
        <button type="button" aria-expanded={shown === r.key} onClick={() => setShown(shown === r.key ? null : r.key)}><Method method={r.request.method} /><span className="api-row-name">{r.request.title}</span>{o.tests.length > 0 && <span className={wrong ? 'api-bad' : 'faint'}>{o.tests.length - wrong}/{o.tests.length} tests</span>}{o.answer ? <><Pill tone={toneOf(o.answer.status)}>{o.answer.status}</Pill><span className="faint">{o.answer.ms} ms</span></> : <Pill tone={o.skipped ? undefined : 'red'}>{o.skipped ? 'Skipped' : 'Failed'}</Pill>}</button>
        {shown === r.key && <Answer result={o} busy={false} />}
      </li> })}</ul>}
      </>}
    </div>
  </WindowPanel>
}
