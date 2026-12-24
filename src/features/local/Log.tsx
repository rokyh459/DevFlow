import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Copy, Eraser, Play, RotateCw, ScrollText, Square, WrapText } from 'lucide-react'
import { addText, kindOf, piecesOf, type Lines } from '../../core/local/lines'
import { useUi } from '../../app/state'
import { Button, Highlight, IconButton, Pill, SearchField, WindowPanel, openWindow } from '../../ui'
import type { LocalService, ScriptRun } from '../../core/local/client'
import { failed } from './actions'
import type { State } from './shared'

export type ReadLog = (from?: number) => Promise<{ text: string; next?: number; startedAt: string | null } & Now>
type Now = Pick<ScriptRun, 'running'> & Partial<Pick<ScriptRun, 'code' | 'stopped' | 'lost'> & Pick<LocalService, 'health'>>
/** Starts or stops what the log is of. */
export type Turn = (on: boolean) => Promise<unknown>
export const openLog = (name: string, id: string, read: ReadLog, say: (now: Now) => State | null, turn: Turn) => openWindow(() => <Log name={name} read={read} say={say} turn={turn} />, { id: `log:${id}`, icon: <ScrollText size={16} /> })

const WRAP = 'devflow_log_wrap'
const Line = memo(function Line({ text, find }: { text: string; find: string }) {
  return <span className="log-line" data-kind={kindOf(text)}>{piecesOf(text).map((p, i) => { const inner = <Highlight text={p.text} query={find} />; return p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{inner}</a> : p.time ? <span key={i} className="log-time">{inner}</span> : <React.Fragment key={i}>{inner}</React.Fragment> })}{'\n'}</span>
})

function Log({ name, read, say, turn }: { name: string; read: ReadLog; say: (now: Now) => State | null; turn: Turn }) {
  const [log, setLog] = useState<Lines | null>(null), [now, setNow] = useState<Now>({ running: true }), [error, setError] = useState(''), [busy, setBusy] = useState<'stop' | 'start' | 'again' | null>(null)
  const [find, setFind] = useState(''), [wrap, setWrap] = useState(() => localStorage.getItem(WRAP) !== 'off'), [from, setFrom] = useState(0), [away, setAway] = useState(false)
  const box = useRef<HTMLPreElement>(null), follows = useRef(true), look = useRef(() => {})
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>, next: number | undefined, started: string | null | undefined, last: string | undefined, turns = 0
    const go = async () => {
      const mine = ++turns
      clearTimeout(timer)
      if (document.visibilityState === 'visible') try {
        let r = await read(next), anew = false
        // Started again since: that is another log.
        if (started !== undefined && r.startedAt !== started) { anew = true; r = await read() }
        if (!live || mine !== turns) return
        const goesOn = !anew && next !== undefined && r.next !== undefined
        if (goesOn ? r.text : anew || r.text !== last) setLog(l => addText(goesOn ? l : null, r.text))
        if (anew) setFrom(0)
        last = r.text; next = r.next; started = r.startedAt; setNow(o => (['running', 'code', 'stopped', 'lost', 'health'] as const).every(k => o[k] === r[k]) ? o : r); setError('')
      } catch (e) { if (live) setError((e as Error).message) }
      if (live && mine === turns) timer = setTimeout(go, 1000)
    }
    look.current = () => void go()
    void go()
    return () => { live = false; clearTimeout(timer) }
  }, [])
  const words = find.trim(), { running } = now, state = say(now)
  // Blank lines in a row, and those it starts and ends with, only push the rest away.
  const shown = useMemo(() => {
    const all = (log?.list ?? []).map((text, i) => ({ n: log!.first + i, text })).filter(l => l.n >= from), has = words.toLowerCase()
    if (has) return all.filter(l => l.text.toLowerCase().includes(has))
    const out: typeof all = []
    for (const l of all) if (l.text.trim() || out.at(-1)?.text.trim()) out.push(l)
    while (out.length && !out.at(-1)!.text.trim()) out.pop()
    return out
  }, [log, from, words])
  const toEnd = () => { const el = box.current; follows.current = true; setAway(false); if (el) el.scrollTop = el.scrollHeight }
  // Follows the end, until the person scrolls up to read.
  useLayoutEffect(() => { const el = box.current; if (el && follows.current) el.scrollTop = el.scrollHeight }, [shown, wrap])
  // So does it when the window is made another size.
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => { if (follows.current) el.scrollTop = el.scrollHeight }); o.observe(el); return () => o.disconnect() }, [])
  const act = async (what: NonNullable<typeof busy>) => {
    setBusy(what)
    try { if (what !== 'start') await turn(false); if (what !== 'stop') await turn(true) } catch (e) { failed(e) } finally { setBusy(null); look.current() }
  }
  const text = log?.list.join('\n').trim() ?? ''
  const copy = () => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied the log' }))
  const nothing = !log ? 'Reading the log…' : words ? `No line has “${words}”.` : from ? 'Cleared. What it says from now on comes here.' : running ? 'It hasn’t said anything yet.' : 'It said nothing.'
  return (
    <WindowPanel label={`Log of ${name}`} bare width={760} height={480} tools={log && state && <Pill tone={state.tone}>{state.text}</Pill>}>
      <div className="log-tools">
        <SearchField size="s" value={find} onChange={setFind} placeholder="Find in the log" aria-label="Find in the log" />
        {words && <span className="faint" role="status">{shown.length === 1 ? '1 line' : `${shown.length} lines`}</span>}
        <span className="log-buttons">
          <IconButton small label={wrap ? 'Keep long lines on one line' : 'Wrap long lines'} data-on={wrap || undefined} onClick={() => { setWrap(!wrap); localStorage.setItem(WRAP, wrap ? 'off' : 'on') }}><WrapText size={14} /></IconButton>
          <IconButton small label="Clear what is shown" disabled={!shown.length || !!words} onClick={() => { setFrom(log!.first + log!.list.length - (log!.list.at(-1) ? 0 : 1)); toEnd() }}><Eraser size={14} /></IconButton>
          <IconButton small label="Copy the log" disabled={!text} onClick={copy}><Copy size={14} /></IconButton>
          {log && (running ? <><Button size="s" icon={<RotateCw size={12} />} loading={busy === 'again'} disabled={!!busy} onClick={() => void act('again')}>Restart</Button><Button size="s" icon={<Square size={12} />} loading={busy === 'stop'} disabled={!!busy} onClick={() => void act('stop')}>Stop</Button></>
            : <Button size="s" icon={<Play size={12} />} loading={busy === 'start' || busy === 'again'} disabled={!!busy} onClick={() => void act('start')}>Start</Button>)}
        </span>
      </div>
      {error && <p className="notice red log-error" role="alert"><span>{error}</span></p>}
      <div className="log-place">
        <pre ref={box} className="folder-log mono" tabIndex={0} data-wrap={wrap || undefined} aria-label={`What ${name} says`} onScroll={e => { const el = e.currentTarget, end = el.scrollHeight - el.scrollTop - el.clientHeight < 24; follows.current = end; setAway(!end) }}>
          {shown.length ? shown.map(l => <Line key={l.n} text={l.text} find={words} />) : <span className="log-none">{nothing}</span>}
        </pre>
        {away && <Button size="s" className="log-end" icon={<ArrowDown size={14} />} onClick={toEnd}>To the end</Button>}
      </div>
    </WindowPanel>
  )
}
