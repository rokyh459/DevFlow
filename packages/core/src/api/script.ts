import runtime from './scriptRuntime.js?raw'
import type { ApiAnswer } from './client'

export interface TestResult { name: string; ok: boolean; error: string | null; skipped: boolean }
export interface Log { level: 'log' | 'warn' | 'error'; text: string }
export interface Change { scope: 'environment' | 'globals' | 'collection'; name: string; value: string | null }
export interface ScriptInput {
  code: string
  about: { eventName: 'prerequest' | 'test'; iteration: number; iterationCount: number; requestName: string; requestId: string }
  vars: { environment: Record<string, string>; environmentName: string; globals: Record<string, string>; collection: Record<string, string>; data: Record<string, string>; local: Record<string, string> }
  request: { method: string; url: string; headers: [string, string][]; body: string }
  response?: Pick<ApiAnswer, 'status' | 'statusText' | 'headers' | 'ms' | 'size' | 'text'>
  cookies: Record<string, string>
}
export interface ScriptOutput {
  tests: TestResult[]; changes: Change[]; local: Record<string, string>; /** Where a run goes on: null ends it, undefined is simply the next one. */ next?: string | null
  skipped?: boolean; error: string | null; request: Pick<ScriptInput['request'], 'url' | 'headers' | 'body'>
}
type Ask = { method: string; url: string; headers: [string, string][]; body?: string }
const LIMIT = 60_000

/**
 * Runs a script in a worker of the sandbox page: another origin, with none of DevFlow in reach. An extension's own pages may not
 * run code from text. `send` is for its pm.sendRequest. One that never ends is stopped.
 */
export function runScript(input: ScriptInput, say: (l: Log) => void, send: (r: Ask) => Promise<unknown>): Promise<ScriptOutput> {
  return new Promise(done => {
    const frame = document.createElement('iframe')
    frame.hidden = true; frame.src = 'sandbox.html'; frame.title = 'Script'
    frame.setAttribute('sandbox', 'allow-scripts')
    const tell = (m: unknown) => frame.contentWindow?.postMessage(m, '*')
    const end = (o: ScriptOutput) => { clearTimeout(timer); removeEventListener('message', hear); frame.remove(); done(o) }
    const none = (error: string): ScriptOutput => ({ tests: [], changes: [], local: input.vars.local, error, request: input.request })
    const timer = setTimeout(() => end(none(`The script didn’t end within ${LIMIT / 1000} seconds.`)), LIMIT)
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return
      if (e.data?.type === 'devflow-sandbox-ready') return tell({ type: 'devflow-worker', source: runtime, first: input })
      if (e.data?.type !== 'devflow-worker-says') return
      const m = e.data.data
      if (m.type === 'log') say({ level: m.level, text: m.text })
      else if (m.type === 'send') void send(m.request).then(answer => tell({ type: 'devflow-worker-tell', data: { id: m.id, answer } }), (x: Error) => tell({ type: 'devflow-worker-tell', data: { id: m.id, error: x.message } }))
      else if (m.type === 'done') end(m)
      else if (m.type === 'broken') end(none(m.error))
    }
    addEventListener('message', hear)
    document.body.append(frame)
  })
}
