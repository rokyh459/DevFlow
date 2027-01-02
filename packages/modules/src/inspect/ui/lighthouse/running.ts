import { collect } from './runs'
import { create } from 'zustand'
import { DbError } from '@devflow/core/databases/client'
import { lighthouse } from '@devflow/core/inspect/lighthouse/client'
import type { Device, LighthouseResult, LighthouseState } from '@devflow/core/inspect/lighthouse/schema'

/** Lighthouse runs beside the browser and goes on without the panel, so what it is at is always asked for, never remembered. */
interface Running {
  /** null: not asked yet. */
  state: LighthouseState | null
  /** The helper isn't there, or is from before Lighthouse. */
  helper: 'missing' | 'old' | null
  busy: boolean; error: string | null; device: Device; result: LighthouseResult | null
  /** The run the helper doesn't keep any more. */
  gone: string | null
}
export const useLighthouse = create<Running>(() => ({ state: null, helper: null, busy: false, error: null, device: 'phone', result: null, gone: null }))
const set = useLighthouse.setState, now = useLighthouse.getState
const EVERY = 700

let timer: ReturnType<typeof setTimeout> | undefined
function take(state: LighthouseState) {
  const was = now().state
  set({ state, helper: null, ...(!was && state.job?.kind === 'run' ? { device: state.job.device } : {}) })
  void collect(state.job).catch(failed)
  clearTimeout(timer)
  if (state.job?.running) timer = setTimeout(() => void look(), EVERY)
}
const failed = (e: unknown) => {
  const code = e instanceof DbError ? e.code : 'failed'
  if (code === 'no-helper' || code === 'old-helper') set({ helper: code === 'no-helper' ? 'missing' : 'old' })
  else set({ error: (e as Error).message })
}
export const look = () => lighthouse.state().then(take).catch(failed)

/** Starting or stopping something: what went wrong before is forgotten. */
async function during(work: () => Promise<LighthouseState>) {
  if (now().busy) return
  set({ busy: true, error: null })
  try { take(await work()) } catch (e) { failed(e) } finally { set({ busy: false }) }
}
export const install = () => during(lighthouse.install)
export const run = (urls: string[], times: 1 | 3 = 1) => during(() => lighthouse.run(urls, now().device, times))
export const stop = () => during(lighthouse.stop)
export const setDevice = (device: Device) => set({ device })

/** Reads a result, unless another was asked for since. */
let asked: string | null = null
export async function openRun(id: string | null) {
  asked = id
  if (now().result?.id === id) return
  if (!id) return set({ result: null })
  try {
    const result = await lighthouse.read(id)
    if (asked === id) set({ result, gone: result ? null : id })
  } catch (e) { if (asked === id) failed(e) }
}
