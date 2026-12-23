import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Boxes, Copy, ExternalLink, Play, ScrollText, Square, SquareTerminal } from 'lucide-react'
import { local, type LocalScript, type LocalService, type ScriptRun } from '../../core/local/client'
import { ago, plural } from '../../app/format'
import { Section } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Button, Card, EmptyState, Fold, FoldToggle, Ghost, IconButton, Pill, SearchField, WindowPanel, openWindow, useFolded, type Tone } from '../../ui'
import { useLoad } from '../databases/shared'
import { failed } from './actions'

/** Scripts that stay running are what this page is for: they come first, by the names they usually have. */
const SERVES = /^(dev|start|serve|watch|preview|storybook)([:.-]|$)/
const EVERY = 3000

/** What the project runs while it is worked on: its package.json scripts and the containers of its Compose file. */
export function Services({ folder }: { folder: string }) {
  const scripts = useLoad(`folder-scripts:${folder}`, () => local.scripts(folder)), compose = useLoad(`folder-compose:${folder}`, () => local.containers(folder))
  const [open, fold] = useFolded('folder-scripts', false), [text, setText] = useState('')
  // A server goes up, crashes or is stopped in a terminal without telling: looked at while the page is on screen.
  const reload = useRef(() => {}); reload.current = () => { scripts.reload(); compose.reload() }
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') reload.current() }, EVERY); return () => clearInterval(timer) }, [])
  const again = () => reload.current()
  if (scripts.error) return <EmptyState art="missing" title="The services can’t be shown" actions={<Button variant="primary" onClick={again}>Try again</Button>}>{scripts.error.message}</EmptyState>
  if (!scripts.data || !compose.data && !compose.error) return <Ghost><Section title="Scripts"><Card className="home-list"><div className="rows">{['dev', 'start', 'build'].map(name => <Script key={name} folder={folder} script={{ dir: '', name, package: null, command: 'one that runs the project', manager: 'npm', run: null }} again={again} />)}</div></Card></Section></Ghost>
  const query = text.trim().toLowerCase(), all = scripts.data, { file, services, error } = compose.data ?? { file: null, services: [], error: undefined }
  const main = all.filter(s => s.run?.running || SERVES.test(s.name)), rest = all.filter(s => !main.includes(s)), shown = rest.filter(s => `${s.name} ${s.dir} ${s.package ?? ''}`.toLowerCase().includes(query))
  // Nothing by those names: all of them are the main ones.
  const first = main.length ? main : rest.length <= 8 ? rest : [], others = first === rest ? [] : shown
  if (!all.length && !file) return <EmptyState art="search" title="Nothing to run here">DevFlow looks for scripts in package.json, here and in the packages of a workspace, and for a Compose file.</EmptyState>
  const rows = (list: LocalScript[]) => <Card className="home-list"><div className="rows">{list.map(s => <Script key={`${s.dir}:${s.name}`} folder={folder} script={s} again={again} />)}</div></Card>
  return (
    <>
      {all.length > 0 && <Section title="Scripts" count={all.length} hint="What you start here keeps running when you close the browser. DevFlow stops only what it started.">
        {first.length > 0 && rows(first)}
        {first !== rest && rest.length > 0 && <>
          <FoldToggle className="folder-rest" open={open} onToggle={fold} label={open ? 'Hide the other scripts' : 'Show the other scripts'}>{plural(rest.length, first.length ? 'more script' : 'script')}</FoldToggle>
          <Fold open={open}><div className="folder-more">
            {rest.length > 10 && <SearchField size="s" value={text} onChange={setText} placeholder="Find a script" aria-label="Find a script" />}
            {others.length ? rows(others) : <EmptyState compact art="search" title={`No script matches “${text.trim()}”`} actions={<Button size="s" onClick={() => setText('')}>Clear the search</Button>} />}
          </div></Fold>
        </>}
      </Section>}
      {file && <Section title="Containers" count={error ? undefined : services.length} hint={`From ${file}.`}>
        {error ? <EmptyState compact art="missing" title="The containers can’t be shown" actions={<Button size="s" onClick={compose.reload}>Try again</Button>}>{error}</EmptyState>
          : <Card className="home-list"><div className="rows">{services.map(s => <Container key={s.container ?? s.service} folder={folder} service={s} again={again} />)}</div></Card>}
      </Section>}
    </>
  )
}

export function runState(run: ScriptRun | null): { text: string; tone: Tone } | null {
  if (!run) return null
  if (run.running) return { text: 'Running', tone: 'green' }
  if (run.stopped || run.lost) return { text: 'Stopped', tone: undefined }
  return run.code === 0 ? { text: 'Done', tone: undefined } : { text: run.code === null ? 'Failed' : `Failed (${run.code})`, tone: 'red' }
}

/** Runs what a button asks for; the button waits, and the list is read again after. */
function useDo(again: () => void) {
  const [busy, setBusy] = useState(false)
  return [busy, async (work: () => Promise<unknown>) => { setBusy(true); try { await work() } catch (e) { failed(e) } finally { setBusy(false); again() } }] as const
}

const Ports = ({ ports }: { ports: number[] }) => <>{ports.map(p => <a key={p} className="folder-port" href={`http://localhost:${p}`} target="_blank" rel="noopener noreferrer" aria-label={`Open localhost:${p}`}>:{p}<ExternalLink size={12} aria-hidden="true" /></a>)}</>

function Row({ icon, name, about, title, state, since, ports, running, busy, onLog, onTurn }: { icon: React.ReactNode; name: string; about: string; title?: string; state: { text: string; tone: Tone } | null; since: string | null; ports: number[]; running: boolean; busy: boolean; onLog?: () => void; onTurn: () => void }) {
  return (
    <div className="row home-item service">
      <span className="home-sign" aria-hidden="true">{icon}</span>
      <div className="home-what"><span>{name}</span><span className="mono" title={title}>{about}</span></div>
      <div className="service-now">
        <Ports ports={ports} />
        {state && <Pill tone={state.tone} title={since ? `${running ? 'Since' : 'Ended'} ${ago(since)}` : undefined}>{state.text}</Pill>}
        {onLog && <IconButton small label={`Log of ${name}`} onClick={onLog}><ScrollText size={14} /></IconButton>}
        <Button size="s" loading={busy} icon={running ? <Square size={12} /> : <Play size={12} />} aria-label={`${running ? 'Stop' : 'Start'} ${name}`} onClick={onTurn}>{running ? 'Stop' : 'Start'}</Button>
      </div>
    </div>
  )
}

function Script({ folder, script: s, again }: { folder: string; script: LocalScript; again: () => void }) {
  const [busy, run] = useDo(again), running = !!s.run?.running, name = s.dir ? `${s.name} in ${s.dir}` : s.name
  return <Row icon={<SquareTerminal size={16} />} name={name} about={s.command} title={`${s.manager} run ${s.name}: ${s.command}`} state={runState(s.run)} since={s.run ? s.run.endedAt ?? s.run.startedAt : null} ports={s.run?.ports ?? []} running={running} busy={busy}
    onLog={s.run ? () => openLog(name, `${folder}:${s.dir}:${s.name}`, from => local.log(folder, s, from)) : undefined} onTurn={() => void run(() => (running ? local.stop(folder, s) : local.start(folder, s)))} />
}

function Container({ folder, service: s, again }: { folder: string; service: LocalService; again: () => void }) {
  const [busy, run] = useDo(again), name = s.service ?? s.container!
  const state = s.running ? (s.health === 'unhealthy' ? { text: 'Unhealthy', tone: 'red' as const } : s.health === 'starting' ? { text: 'Starting', tone: 'amber' as const } : { text: 'Running', tone: 'green' as const })
    : s.container ? (s.code ? { text: `Stopped (${s.code})`, tone: undefined } : { text: 'Stopped', tone: undefined }) : null
  return <Row icon={<Boxes size={16} />} name={name} about={s.image ?? 'Not made yet'} state={state} since={s.startedAt} ports={s.ports} running={s.running} busy={busy}
    onLog={s.container ? () => openLog(name, `${folder}:container:${name}`, () => local.containerLog(folder, name)) : undefined} onTurn={() => void run(() => local.container(folder, name, s.running ? 'stop' : 'start'))} />
}

/* ── The log, live ── */

type Read = (from?: number) => Promise<{ text: string; next?: number; startedAt: string | null; running: boolean }>
const openLog = (name: string, id: string, read: Read) => openWindow(() => <Log name={name} read={read} />, { id: `log:${id}`, icon: <ScrollText size={16} /> })
/** More than this and the page itself gets slow. */
const MAX_TEXT = 400_000

function Log({ name, read }: { name: string; read: Read }) {
  const [text, setText] = useState<string>(), [running, setRunning] = useState(true), [error, setError] = useState('')
  const box = useRef<HTMLPreElement>(null), follows = useRef(true)
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>, next: number | undefined, started: string | null | undefined
    const look = async () => {
      if (document.visibilityState === 'visible') try {
        let r = await read(next)
        // Started again since: that is another log.
        if (started !== undefined && r.startedAt !== started) { next = undefined; r = await read() }
        if (!live) return
        const goesOn = next !== undefined && r.next !== undefined
        setText(t => (goesOn ? (t ?? '') + r.text : r.text).slice(-MAX_TEXT))
        next = r.next; started = r.startedAt; setRunning(r.running); setError('')
      } catch (e) { if (live) setError((e as Error).message) }
      if (live) timer = setTimeout(look, 1000)
    }
    void look()
    return () => { live = false; clearTimeout(timer) }
  }, [])
  // Follows the end, until the person scrolls up to read.
  useLayoutEffect(() => { const el = box.current; if (el && follows.current) el.scrollTop = el.scrollHeight }, [text])
  const copy = () => navigator.clipboard.writeText(text ?? '').then(() => useUi.getState().toast({ text: 'Copied the log' }))
  return (
    <WindowPanel label={`Log of ${name}`} header={<><span className="detail-crumb">Log of {name}</span>{text !== undefined && <Pill tone={running ? 'green' : undefined}>{running ? 'Running' : 'Ended'}</Pill>}<IconButton small label="Copy the log" disabled={!text} onClick={copy}><Copy size={14} /></IconButton></>}>
      {error && <p className="notice red" role="alert"><span>{error}</span></p>}
      {text === '' ? <p className="muted">{running ? 'It hasn’t said anything yet.' : 'It said nothing.'}</p>
        : <pre ref={box} className="folder-log mono" tabIndex={0} aria-label={`What ${name} says`} onScroll={e => { const el = e.currentTarget; follows.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>{text}</pre>}
    </WindowPanel>
  )
}
