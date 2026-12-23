import { listWorkspaces } from '../core/workspace/registry'
import { currentWorkspace, withWorkspace } from '../core/workspace/scope'

/** A piece of work in every workspace in turn, open or not; a failure in one doesn't keep it from the others. */
export async function inEach(fn: () => Promise<unknown>) {
  for (const w of await listWorkspaces()) await withWorkspace(w.id, fn).catch(e => console.warn(`[DevFlow] ${w.name}:`, (e as Error).message))
}
/** A timer that, when it goes off, works in the workspace it was set in. */
const timers = new Map<string, ReturnType<typeof setTimeout>>()
export function later(name: string, delay: number | null, fn: () => Promise<unknown>) {
  const ws = currentWorkspace()
  const key = `${name}:${ws}`
  const old = timers.get(key)
  if (old) clearTimeout(old)
  timers.delete(key)
  if (delay === null) return
  timers.set(key, setTimeout(async () => {
    timers.delete(key)
    if (!(await listWorkspaces()).some(w => w.id === ws)) return // deleted meanwhile
    void withWorkspace(ws, fn).catch(e => console.warn(`[DevFlow] ${name}:`, (e as Error).message)) }, delay))
}
