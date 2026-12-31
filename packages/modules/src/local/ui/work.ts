import { create } from 'zustand'
import { loadServers } from '@devflow/core/databases/client'
import { local, type ScriptRef } from '@devflow/core/local/client'
import { allUp, notReady, workScript } from '@devflow/core/local/work'
import { scanNow, untilOpen } from '@devflow/kit/computer/scan'
import { failed, openIn } from './actions'

/**
 * Start work: the containers, then what is in them ready to be used, then the dev script, then the site and the editor.
 * Kept here and not in the page, so it goes on while the person looks at something else in DevFlow.
 */
export type Step = 'containers' | 'ready' | 'script'
export interface Work { steps: Step[]; at: Step; /** What it waits for. */ note: string; script: ScriptRef | null; error?: string }
export const useWork = create<Record<string, Work | undefined>>(() => ({}))
const set = (folder: string, work: Work | undefined) => useWork.setState({ [folder]: work })

const key = (folder: string) => `devflow:work-script:${folder}`
export const chosenScript = (folder: string) => localStorage.getItem(key(folder))
export const chooseScript = (folder: string, script: string) => localStorage.setItem(key(folder), script)

class Cancelled extends Error {}
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
/** How long to wait for health checks, and for a script to say where its site is. Fetching images has no limit: it can be cancelled. */
const HEALTH = 120_000, SITE = 60_000

export async function startWork(folder: string) {
  if (useWork.getState()[folder] && !useWork.getState()[folder]!.error) return
  let work: Work = { steps: [], at: 'containers', note: '', script: null }
  const live = () => { if (useWork.getState()[folder] !== work) throw new Cancelled() }
  const go = (change: Partial<Work>) => { live(); set(folder, work = { ...work, ...change }) }
  set(folder, work)
  try {
    const [found, scripts] = await Promise.all([local.containers(folder), local.scripts(folder)]), script = workScript(scripts, chosenScript(folder))
    go({ script, steps: [...(found.file ? ['containers', 'ready'] as const : []), ...(script ? ['script'] as const : [])], at: found.file ? 'containers' : 'script', note: found.file ? 'Starting. The first time takes longer.' : '' })
    if (found.file) await containers(folder, found.error ? undefined : allUp(found), go, live)
    const site = script && await serve(folder, script, go, live)
    live()
    set(folder, undefined)
    // A new window from a page that nobody just clicked in would be blocked.
    if (site) { const url = `http://localhost:${site}`; if (chrome.tabs?.create) await chrome.tabs.create({ url }); else window.open(url, '_blank', 'noopener') }
    if ((await local.apps()).editors.length) await openIn(folder, 'editor')
  } catch (e) {
    if (!(e instanceof Cancelled) && useWork.getState()[folder] === work) {
      // Before its steps are known there is no line to say it on.
      if (work.steps.length) set(folder, { ...work, error: (e as Error).message }); else { set(folder, undefined); failed(e) }
    }
  }
}

async function containers(folder: string, up: boolean | undefined, go: (change: Partial<Work>) => void, live: () => void) {
  if (!up) {
    await local.compose(folder, 'start').catch(e => { if (!/running already/.test((e as Error).message)) throw e })
    for (;;) {
      const now = await local.containers(folder)
      live()
      if (now.up?.running) { await wait(700); continue }
      if (now.error) throw new Error(now.error)
      if (now.up && now.up.code !== 0) throw new Error(now.up.stopped ? 'Starting the containers was stopped.' : 'The containers couldn’t start. See the log.')
      break
    }
  }
  go({ at: 'ready', note: '' })
  for (const end = Date.now() + HEALTH; ;) {
    const now = await local.containers(folder), left = notReady(now)
    if (now.error) throw new Error(now.error)
    if (left && 'error' in left) throw new Error(left.error)
    if (!left) {
      // Connected, and in the project's Data, before anything uses them. One without a health check is asked itself.
      await scanNow(false, true)
      const names = now.services.filter(s => s.running).map(s => s.container), mine = (await loadServers()).filter(s => s.container && names.includes(s.container))
      if (mine.length) go({ note: `Waiting for ${mine.map(s => now.services.find(c => c.container === s.container)?.service ?? s.name).join(', ')}` })
      await Promise.all(mine.map(s => untilOpen(s, 30)))
      return
    }
    if (Date.now() > end) throw new Error(`${left.wait.join(', ')} took too long to be ready.`)
    go({ note: `Waiting for ${left.wait.join(', ')}` })
    await wait(1000)
  }
}

/** Runs the script and gives the port of its site, or null when it names none. */
async function serve(folder: string, script: ScriptRef, go: (change: Partial<Work>) => void, live: () => void) {
  go({ at: 'script', note: 'Waiting for its address' })
  const look = async () => (await local.scripts(folder)).find(s => s.dir === script.dir && s.name === script.name)?.run
  if (!(await look())?.running) { live(); await local.start(folder, script) }
  for (const end = Date.now() + SITE; Date.now() < end; await wait(500)) {
    const run = await look()
    live()
    if (!run?.running) throw new Error(run?.code ? `${script.name} failed (${run.code}). The log says why.` : `${script.name} ended by itself.`)
    if (run.ports.length) return run.ports[0]
  }
  return null
}

/** Goes no further. What runs already goes on; only fetching and starting containers is broken off. */
export async function cancelWork(folder: string) {
  const work = useWork.getState()[folder]
  set(folder, undefined)
  if (work?.at !== 'containers' || work.error) return
  try { const { up } = await local.containers(folder); if (up?.running) await local.stop(folder, up) } catch (e) { failed(e) }
}
/** The dev script and the containers. What is in them stays. */
export async function stopWork(folder: string, script: ScriptRef | null) {
  set(folder, undefined)
  // Asked here, not taken from the page: it may not know of the containers yet, and they would be left running.
  const containers = async () => { if ((await local.containers(folder)).file) await local.compose(folder, 'stop') }
  const ended = await Promise.allSettled([script && local.stop(folder, script), containers()])
  for (const e of ended) if (e.status === 'rejected') failed(e.reason)
}
