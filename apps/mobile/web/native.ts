/**
 * The way to the Kotlin side (Bridge.kt): `DevFlowNative`, which Android gives to this app's own pages only. A call has
 * an id and gets one answer; what Kotlin tells by itself comes as an event.
 */
import { event } from '@devflow/core/platform/parts'

interface Port { postMessage(text: string): void; onmessage: ((e: MessageEvent<string>) => void) | null }
type Heard = { id: number; result?: unknown; error?: string } | { event: string; data: unknown }

const port = (globalThis as unknown as { DevFlowNative?: Port }).DevFlowNative
if (!port) throw new Error('DevFlow’s Android side isn’t there. This page only works in the app; its WebView may be too old.')

const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
const events = new Map<string, ReturnType<typeof event<(data: unknown) => void>>>()
let calls = 0

port.onmessage = e => {
  const m = JSON.parse(e.data) as Heard
  if ('event' in m) { events.get(m.event)?.fire(m.data); return }
  const w = waiting.get(m.id)
  waiting.delete(m.id)
  if (m.error !== undefined) w?.reject(new Error(m.error))
  else w?.resolve(m.result)
}

export function call<T = void>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = ++calls
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: v => resolve(v as T), reject })
    port!.postMessage(JSON.stringify({ id, command, args }))
  })
}
export function hear<T>(name: string, fn: (data: T) => void) {
  if (!events.has(name)) events.set(name, event())
  events.get(name)!.addListener(fn as (data: unknown) => void)
}
