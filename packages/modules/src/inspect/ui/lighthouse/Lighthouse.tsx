import React, { useEffect } from 'react'
import { CircleAlert, Monitor, Smartphone } from 'lucide-react'
import { sentTo } from '@devflow/core/inspect/lighthouse/results'
import type { Device, Job } from '@devflow/core/inspect/lighthouse/schema'
import { HelperSetup } from '@devflow/kit/computer/HelperSetup'
import { useHelper } from '@devflow/kit/computer/shared'
import { ago } from '@devflow/kit/data/format'
import { href, navigate, useRoute } from '@devflow/kit/routing/router'
import { Button, EmptyState, Segmented } from '@devflow/ui'
import { pageOf } from '../address'
import { useWatch } from '../watch'
import { Audits } from './Audits'
import { History } from './History'
import { Pages } from './Pages'
import { useRuns } from './runs'
import { Scores } from './Scores'
import { install, look, openRun, run, setDevice, stop, useLighthouse } from './running'
import './lighthouse.css'

/** What it is at, in a few words. */
function step(job: Job) {
  if (job.kind === 'install') return 'Getting Lighthouse'
  const page = job.urls.length > 1 && `Page ${Math.min(job.done.length + 1, job.urls.length)} of ${job.urls.length}`, turn = job.times > 1 && `Run ${job.turn} of ${job.times}`
  return [page, turn].filter(Boolean).join(' · ') || 'Loading the page as a new visitor'
}
const Busy = ({ job }: { job: Job }) => (
  <div className="lh-busy" role="status"><span className="spinner" aria-hidden="true" /><span>{step(job)}</span><Button size="s" onClick={() => void stop()}>Cancel</Button></div>
)

const Devices = ({ device, onPick }: { device: Device; onPick: (d: Device) => void }) => (
  <Segmented label="Device" size="s" value={device} onChange={onPick}
    options={[{ value: 'phone', label: 'Phone', icon: <Smartphone size={14} /> }, { value: 'computer', label: 'Computer', icon: <Monitor size={14} /> }]} />
)

/** Google's Lighthouse for the page in the tab: it needs the helper, and is fetched once. */
export function Lighthouse() {
  const { helper, check } = useHelper(), { state, helper: lacks } = useLighthouse()
  useEffect(() => { if (helper.state === 'ready') void look() }, [helper.state])
  if (helper.state === 'checking') return null
  if (helper.state !== 'ready') return <HelperSetup helper={helper} check={check} why="Lighthouse needs" />
  if (lacks) return <HelperSetup helper={{ state: lacks, message: 'The DevFlow helper is out of date.' }} why="Lighthouse needs" check={async fresh => { await check(fresh); await look() }} />
  if (!state) return null
  return <div className="ins lh">{state.installed ? <Here /> : <Get />}</div>
}

const Wrong = ({ text }: { text: string }) => <p className="notice red" role="alert"><CircleAlert size={16} /><span>{text}</span></p>

function Get() {
  const { state, error, busy } = useLighthouse(), job = state!.job
  if (state!.node) return <EmptyState art="missing" title="Node.js is too old">Lighthouse needs version 22.19 or newer. This computer has {state!.node}.</EmptyState>
  const wrong = error ?? (job?.kind === 'install' && !job.running ? job.error : null)
  return <>
    {wrong && <Wrong text={wrong} />}
    {job?.running ? <Busy job={job} /> : (
      <EmptyState art="approvals" title="Get Lighthouse" actions={<Button variant="primary" loading={busy} onClick={() => void install()}>Get Lighthouse · 94 MB</Button>}>
        Google’s scores for speed, accessibility, best practices and SEO, with what to fix.
      </EmptyState>
    )}
  </>
}

/** The newest run of the page in the tab, or the run in the address, which can be of another page. */
function Here() {
  const url = useWatch(s => s.url), { path, params } = useRoute(), { state, error, busy, device: chosen, result, gone } = useLighthouse(), job = state!.job
  const asked = path[2] && path[2] !== 'pages' ? path[2] : null
  const open = result && result.id === asked ? result : null, about = open?.url ?? url, device = open?.device ?? chosen
  const runs = useRuns(about, device), id = asked ?? runs?.[0]?.id ?? null, tab = params.get('tab') ?? ''
  const to = (run?: string) => href(run ? `inspect/lighthouse/${run}` : 'inspect/lighthouse', { tab })
  useEffect(() => { void openRun(id) }, [id])
  const wrong = error ?? (job?.kind === 'run' && !job.running ? job.error : null), now = <>{job?.running && <Busy job={job} />}{wrong && <Wrong text={wrong} />}</>
  if (path[2] === 'pages') return <Pages to={to}>{now}</Pages>
  if (!runs) return null
  const shown = result && result.id === id ? result : null, moved = shown && sentTo(shown), kept = runs.find(r => r.id === id), at = shown?.at ?? kept?.at, away = pageOf(about) !== pageOf(url)
  const again = () => { setDevice(device); if (!away) navigate('inspect/lighthouse', { tab }); void run([about]) }
  const start = <Button variant="primary" size={id || job?.running ? 's' : 'm'} loading={busy} disabled={job?.running} onClick={again}>{id ? 'Run again' : 'Run'}</Button>
  const history = <History runs={runs} shown={id} to={to} />
  const pick = (d: Device) => { setDevice(d); if (asked) navigate('inspect/lighthouse', { tab }) }
  return <>
    <div className="lh-top"><Devices device={device} onPick={pick} />{at && <span className="ins-note">{ago(at)}</span>}{(id || job?.running) && start}</div>
    {now}
    {away && <p className="ins-address">{pageOf(about)}</p>}
    {asked && kept && asked !== runs[0].id && <p className="notice"><CircleAlert size={16} /><span>An earlier run. <a href={to(away ? runs[0].id : undefined)}>Show the latest</a></span></p>}
    {moved && <p className="notice amber"><CircleAlert size={16} /><span>It was sent to {moved}. Lighthouse isn’t signed in, so this is about that page.</span></p>}
    {shown ? <Audits key={shown.id} result={shown} runs={runs}>{history}</Audits>
      : kept && gone === id ? <><Scores scores={kept.scores} only={null} /><p className="ins-more">Only the scores of this run are kept.</p>{history}</>
      : asked && gone === asked ? <EmptyState art="missing" title="This run isn’t kept any more" />
      : !job?.running && !id && <EmptyState art="approvals" title="Run Lighthouse on this page" actions={start}>It opens the page as a new visitor, who isn’t signed in.</EmptyState>}
  </>
}
