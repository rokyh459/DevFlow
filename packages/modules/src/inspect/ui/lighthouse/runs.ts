import { lighthouse } from '@devflow/core/inspect/lighthouse/client'
import { addRun, runOf, type Run, type Runs } from '@devflow/core/inspect/lighthouse/history'
import type { Device, Job } from '@devflow/core/inspect/lighthouse/schema'
import { useStored } from '@devflow/kit/data/format'
import { hostOf, pageOf } from '../address'
import { keepPages } from './pagesRun'

/** The runs of each page, on this computer only. */
const KEY = 'inspect.lighthouse'
const all = async () => ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as Runs
const keyOf = (url: string, device: Device) => `${device} ${pageOf(url)}`
let turn: Promise<unknown> = Promise.resolve()
const change = (to: (was: Runs) => Runs) => {
  const next = turn.then(async () => chrome.storage.local.set({ [KEY]: to(await all()) }))
  turn = next.catch(() => {})
  return next
}

const NONE: Run[] = []
/** Undefined while loading. */
export function useRuns(url: string, device: Device): Run[] | undefined {
  const runs = useStored(all, key => key === KEY)
  return runs && (runs[keyOf(url, device)] ?? NONE)
}
export const forgetRuns = (host: string) => change(was => Object.fromEntries(Object.entries(was).filter(([key]) => hostOf(key.slice(key.indexOf(' ') + 1)) !== host)))

/** Keeps what Lighthouse has done, also while no panel was open. Each once. */
const seen = new Set<string>()
export async function collect(job: Job | null) {
  if (job?.kind !== 'run') return
  if (job.urls.length > 1) await keepPages(job)
  for (const { id, url } of job.done) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    const result = await lighthouse.read(id).catch(e => { seen.delete(id); throw e })
    if (result) await change(was => addRun(was, keyOf(url, result.device), runOf(result)))
  }
}
