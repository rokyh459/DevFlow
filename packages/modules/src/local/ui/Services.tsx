import React, { useState } from 'react'
import { Boxes, Database, ExternalLink, Play, ScrollText, Square, SquareTerminal } from 'lucide-react'
import { local, type LocalCompose, type LocalScript, type LocalService, type ScriptRef } from '@devflow/core/local/client'
import { allUp, SERVES } from '@devflow/core/local/work'
import { ago, plural } from '@devflow/kit/data/format'
import { href } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Card, EmptyState, Fold, FoldToggle, Ghost, IconButton, Pill, useFolded, Paged } from '@devflow/ui'
import { kindOn } from '@devflow/kit/computer/scan'
import { serverPath, useKnownServers, type useLoad } from '@devflow/kit/computer/shared'
import { failed } from './actions'
import { openLog } from './Log'
import { useWork } from './work'
import { containerState, Part, runState, type State } from './shared'

type Loaded<T> = ReturnType<typeof useLoad<T>>

/** What the project runs while it is worked on: its package.json scripts and the containers of its Compose file. */
export function Services({ folder, scripts, compose, find, clear }: { folder: string; scripts: Loaded<LocalScript[]>; compose: Loaded<LocalCompose>; find: string; clear: () => void }) {
  const [open, fold] = useFolded('folder-scripts', false)
  const again = () => { scripts.reload(); compose.reload() }
  if (scripts.error) return <EmptyState art="missing" title="The services can’t be shown" actions={<Button variant="primary" onClick={again}>Try again</Button>}>{scripts.error.message}</EmptyState>
  if (!scripts.data || !compose.data && !compose.error) return <Ghost><Part title="Scripts" alone><Card className="home-list"><div className="rows">{['dev', 'start', 'build'].map(name => <Script key={name} folder={folder} script={{ dir: '', name, package: null, command: 'one that runs the project', manager: 'npm', run: null }} again={again} />)}</div></Card></Part></Ghost>
  const query = find.trim().toLowerCase(), all = scripts.data, { file, services, error } = compose.data ?? { file: null, services: [], error: undefined }
  // Scripts that stay running are what this page is for: they come first.
  const main = all.filter(s => s.run?.running || SERVES.test(s.name)), rest = all.filter(s => !main.includes(s))
  // Nothing by those names: all of them are the main ones.
  const first = main.length ? main : rest.length <= 8 ? rest : []
  if (!all.length && !file) return <EmptyState art="search" title="Nothing to run here">No scripts in package.json and no Compose file.</EmptyState>
  const rows = (list: LocalScript[]) => <Card className="home-list"><Paged items={list} size={10} noun={['script', 'scripts']}>{page => <div className="rows">
    {page.map(s => <Script key={`${s.dir}:${s.name}`} folder={folder} script={s} again={again} />)}
  </div>}</Paged></Card>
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
      {file && <Part title="Containers" count={error ? undefined : services.length} alone={!all.length} actions={!error && <Every folder={folder} compose={compose.data!} again={again} />}>
        {error ? <EmptyState compact art="missing" title="The containers can’t be shown" actions={<Button size="s" onClick={compose.reload}>Try again</Button>}>{error}</EmptyState>
          : <Card className="home-list"><Paged items={services} size={10} noun={['container', 'containers']}>{page => <div className="rows">
            {page.map(s => <Container key={s.container ?? s.service} folder={folder} service={s} again={again} />)}
          </div>}</Paged></Card>}
      </Part>}
    </>
  )
}

/** All the containers at once, beside their heading. */
function Every({ folder, compose, again }: { folder: string; compose: LocalCompose; again: () => void }) {
  const [busy, run] = useDo(again), [asked, setAsked] = useState(true), { file, services, up } = compose, starting = !!up?.running, on = services.some(s => s.running), all = services.every(s => s.running)
  // Said until they run after all, however that came about.
  // Start work says how it goes on the card above, and has the way out: not a second time here.
  const work = useWork(s => s[folder]), held = !!work && !work.error
  const failed = !work && !!up && !starting && !up.stopped && up.code !== 0 && !allUp(compose)
  const turn = (to: boolean) => local.compose(folder, to ? 'start' : 'stop'), press = (to: boolean) => { setAsked(to); void run(() => turn(to)) }
  if (held) return <Button size="s" icon={<Play size={12} />} disabled>Start all</Button>
  return (
    <>
      {starting ? <Pill tone="amber">Starting</Pill> : failed && <Pill tone="red">Couldn’t start</Pill>}
      {(starting || failed) && <IconButton small label="Log of starting the containers" onClick={() => openUpLog(folder, file!, up!, again)}><ScrollText size={14} /></IconButton>}
      {(on || starting) && <Button size="s" icon={<Square size={12} />} loading={busy && !asked} disabled={busy} onClick={() => press(false)}>Stop all</Button>}
      {!starting && !all && <Button size="s" icon={<Play size={12} />} loading={busy && asked} disabled={busy} onClick={() => press(true)}>Start all</Button>}
    </>
  )
}
export const openUpLog = (folder: string, file: string, up: ScriptRef, again: () => void) => openLog(file, `${folder}:compose`, from => local.log(folder, up, from), runState, on => local.compose(folder, on ? 'start' : 'stop').finally(again))
export const openScriptLog = (folder: string, s: ScriptRef, again: () => void) => openLog(nameOf(s), `${folder}:${s.dir}:${s.name}`, from => local.log(folder, s, from), runState, on => (on ? local.start(folder, s) : local.stop(folder, s)).finally(again))
const nameOf = (s: ScriptRef) => (s.dir ? `${s.name} in ${s.dir}` : s.name)

/** Runs what a button asks for; the button waits, and the list is read again after. */
function useDo(again: () => void) {
  const [busy, setBusy] = useState(false)
  return [busy, async (work: () => Promise<unknown>) => { setBusy(true); try { await work() } catch (e) { failed(e) } finally { setBusy(false); again() } }] as const
}

/** `plain`: what answers there is no web page. */
const Ports = ({ ports, plain }: { ports: number[]; plain?: boolean }) => <>{ports.map(p => plain ? <span key={p} className="folder-port" data-plain title={`Port ${p} on this computer`}>:{p}</span> : <a key={p} className="folder-port" href={`http://localhost:${p}`} target="_blank" rel="noopener noreferrer" aria-label={`Open localhost:${p}`}>:{p}<ExternalLink size={12} aria-hidden="true" /></a>)}</>

function Row({ icon, name, more, about, title, state, since, ports, running, busy, onLog, onTurn }: { icon: React.ReactNode; name: string; /** Another way in. */ more?: React.ReactNode; about: string; title?: string; state: State | null; since: string | null; ports: number[]; running: boolean; busy: boolean; onLog?: () => void; onTurn: () => void }) {
  return (
    <div className="row home-item service">
      <span className="key-icon home-sign" aria-hidden="true">{icon}</span>
      <div className="home-what"><span>{name}</span><span className="mono" title={title}>{about}</span></div>
      <div className="service-now">
        {more}
        <Ports ports={ports} plain={!!more} />
        {state && <Pill tone={state.tone} title={since ? `${running ? 'Since' : 'Ended'} ${ago(since)}` : undefined}>{state.text}</Pill>}
        {onLog && <IconButton small label={`Log of ${name}`} onClick={onLog}><ScrollText size={14} /></IconButton>}
        <Button size="s" loading={busy} icon={running ? <Square size={12} /> : <Play size={12} />} aria-label={`${running ? 'Stop' : 'Start'} ${name}`} onClick={onTurn}>{running ? 'Stop' : 'Start'}</Button>
      </div>
    </div>
  )
}

function Script({ folder, script: s, again }: { folder: string; script: LocalScript; again: () => void }) {
  const [busy, run] = useDo(again), running = !!s.run?.running, name = nameOf(s)
  return <Row icon={<SquareTerminal size={16} />} name={name} about={s.command} title={`${s.manager} run ${s.name}: ${s.command}`} state={runState(s.run)} since={s.run ? s.run.endedAt ?? s.run.startedAt : null} ports={s.run?.ports ?? []} running={running} busy={busy}
    onLog={s.run ? () => openScriptLog(folder, s, again) : undefined} onTurn={() => void run(() => (running ? local.stop(folder, s) : local.start(folder, s)))} />
}

function Container({ folder, service: s, again }: { folder: string; service: LocalService; again: () => void }) {
  const [busy, run] = useDo(again), name = s.service ?? s.container!
  const state = s.container ? containerState(s) : null
  // What is in it, once the scan has connected it.
  const server = useKnownServers().known?.find(d => d.container && d.container === s.container)
  return <Row icon={<Boxes size={16} />} name={name} more={server && kindOn(server.engine) && s.running && <ButtonLink size="s" icon={<Database size={12} />} href={href(serverPath(server))} aria-label={`Open the data in ${name}`}>Open data</ButtonLink>} about={s.image ?? 'Not made yet'} state={state} since={s.startedAt} ports={s.ports} running={s.running} busy={busy}
    onLog={s.container ? () => openLog(name, `${folder}:container:${name}`, () => local.containerLog(folder, name), containerState, on => local.container(folder, name, on ? 'start' : 'stop').finally(again)) : undefined} onTurn={() => void run(() => local.container(folder, name, s.running ? 'stop' : 'start'))} />
}
