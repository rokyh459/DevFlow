import React, { useEffect, useRef, useState } from 'react'
import { Boxes, ExternalLink, Play, ScrollText, Square, SquareTerminal } from 'lucide-react'
import { local, type LocalCompose, type LocalScript, type LocalService } from '../../core/local/client'
import { ago, plural } from '../../app/format'
import { Button, Card, EmptyState, Fold, FoldToggle, Ghost, IconButton, Pill, useFolded } from '../../ui'
import type { useLoad } from '../databases/shared'
import { failed } from './actions'
import { openLog } from './Log'
import { containerState, Part, runState, type State } from './shared'

type Loaded<T> = ReturnType<typeof useLoad<T>>

/** Scripts that stay running are what this page is for: they come first, by the names they usually have. */
const SERVES = /^(dev|start|serve|watch|preview|storybook)([:.-]|$)/
const EVERY = 3000

/** What the project runs while it is worked on: its package.json scripts and the containers of its Compose file. */
export function Services({ folder, scripts, compose, find, clear }: { folder: string; scripts: Loaded<LocalScript[]>; compose: Loaded<LocalCompose>; find: string; clear: () => void }) {
  const [open, fold] = useFolded('folder-scripts', false)
  // A server goes up, crashes or is stopped in a terminal without telling: looked at while the page is on screen.
  const reload = useRef(() => {}); reload.current = () => { scripts.reload(); compose.reload() }
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') reload.current() }, EVERY); return () => clearInterval(timer) }, [])
  const again = () => reload.current()
  if (scripts.error) return <EmptyState art="missing" title="The services can’t be shown" actions={<Button variant="primary" onClick={again}>Try again</Button>}>{scripts.error.message}</EmptyState>
  if (!scripts.data || !compose.data && !compose.error) return <Ghost><Part title="Scripts" alone><Card className="home-list"><div className="rows">{['dev', 'start', 'build'].map(name => <Script key={name} folder={folder} script={{ dir: '', name, package: null, command: 'one that runs the project', manager: 'npm', run: null }} again={again} />)}</div></Card></Part></Ghost>
  const query = find.trim().toLowerCase(), all = scripts.data, { file, services, error } = compose.data ?? { file: null, services: [], error: undefined }
  const main = all.filter(s => s.run?.running || SERVES.test(s.name)), rest = all.filter(s => !main.includes(s))
  // Nothing by those names: all of them are the main ones.
  const first = main.length ? main : rest.length <= 8 ? rest : []
  if (!all.length && !file) return <EmptyState art="search" title="Nothing to run here">DevFlow looks for scripts in package.json, here and in the packages of a workspace, and for a Compose file.</EmptyState>
  const rows = (list: LocalScript[]) => <Card className="home-list"><div className="rows">{list.map(s => <Script key={`${s.dir}:${s.name}`} folder={folder} script={s} again={again} />)}</div></Card>
  if (query) {
    const has = (...words: (string | null)[]) => words.join(' ').toLowerCase().includes(query), found = [...main, ...rest].filter(s => has(s.name, s.dir, s.package))
    return found.length ? <Part title="Scripts" alone>{rows(found)}</Part> : <EmptyState compact art="search" title={`No script matches “${find.trim()}”`} actions={<Button size="s" onClick={clear}>Clear the search</Button>} />
  }
  return (
    <>
      {all.length > 0 && <Part title="Scripts" count={all.length} alone={!file}>
        {first.length > 0 && rows(first)}
        {first !== rest && rest.length > 0 && <>
          <FoldToggle className="folder-rest" open={open} onToggle={fold} label={open ? 'Hide the other scripts' : 'Show the other scripts'}>{plural(rest.length, first.length ? 'more script' : 'script')}</FoldToggle>
          <Fold open={open}><div className="folder-more">{rows(rest)}</div></Fold>
        </>}
      </Part>}
      {file && <Part title="Containers" count={error ? undefined : services.length} alone={!all.length}>
        {error ? <EmptyState compact art="missing" title="The containers can’t be shown" actions={<Button size="s" onClick={compose.reload}>Try again</Button>}>{error}</EmptyState>
          : <Card className="home-list"><div className="rows">{services.map(s => <Container key={s.container ?? s.service} folder={folder} service={s} again={again} />)}</div></Card>}
      </Part>}
    </>
  )
}

/** Runs what a button asks for; the button waits, and the list is read again after. */
function useDo(again: () => void) {
  const [busy, setBusy] = useState(false)
  return [busy, async (work: () => Promise<unknown>) => { setBusy(true); try { await work() } catch (e) { failed(e) } finally { setBusy(false); again() } }] as const
}

const Ports = ({ ports }: { ports: number[] }) => <>{ports.map(p => <a key={p} className="folder-port" href={`http://localhost:${p}`} target="_blank" rel="noopener noreferrer" aria-label={`Open localhost:${p}`}>:{p}<ExternalLink size={12} aria-hidden="true" /></a>)}</>

function Row({ icon, name, about, title, state, since, ports, running, busy, onLog, onTurn }: { icon: React.ReactNode; name: string; about: string; title?: string; state: State | null; since: string | null; ports: number[]; running: boolean; busy: boolean; onLog?: () => void; onTurn: () => void }) {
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
    onLog={s.run ? () => openLog(name, `${folder}:${s.dir}:${s.name}`, from => local.log(folder, s, from), runState, on => (on ? local.start(folder, s) : local.stop(folder, s)).finally(again)) : undefined} onTurn={() => void run(() => (running ? local.stop(folder, s) : local.start(folder, s)))} />
}

function Container({ folder, service: s, again }: { folder: string; service: LocalService; again: () => void }) {
  const [busy, run] = useDo(again), name = s.service ?? s.container!
  const state = s.container ? containerState(s) : null
  return <Row icon={<Boxes size={16} />} name={name} about={s.image ?? 'Not made yet'} state={state} since={s.startedAt} ports={s.ports} running={s.running} busy={busy}
    onLog={s.container ? () => openLog(name, `${folder}:container:${name}`, () => local.containerLog(folder, name), containerState, on => local.container(folder, name, on ? 'start' : 'stop').finally(again)) : undefined} onTurn={() => void run(() => local.container(folder, name, s.running ? 'stop' : 'start'))} />
}
